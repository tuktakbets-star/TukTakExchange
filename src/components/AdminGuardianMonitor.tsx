import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldAlert,
  BellOff,
  Send,
  Activity,
  ExternalLink,
  AlertTriangle,
  Volume2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabaseService, where, orderBy, limit } from '@/lib/supabaseService';
import { supabase } from '@/lib/supabase';
import {
  bindAudioUnlockOnce,
  playWarningBeep,
  startEmergencySiren,
  stopEmergencySiren,
} from '@/lib/ringtone';
import { showPhoneAlertNotification } from '@/lib/phoneAlerts';
import { toast } from 'sonner';

export type GuardianSeverity = 'healthy' | 'warning' | 'critical';

export interface GuardianCheckItem {
  id: string;
  label: string;
  status: GuardianSeverity;
  value: string;
  detail: string;
  advice?: string;
  route?: string;
  checkedAt: string;
}

export interface GuardianAlert {
  id: string;
  key: string;
  severity: 'warning' | 'critical';
  title: string;
  message: string;
  advice: string;
  route?: string;
  timestamp: string;
  acknowledged: boolean;
}

interface GuardianSettings {
  autoRing: boolean;
  telegramEmergency: boolean;
  soundOnWarning: boolean;
}

interface GuardianContextValue {
  overallStatus: GuardianSeverity;
  checks: GuardianCheckItem[];
  alerts: GuardianAlert[];
  isScanning: boolean;
  lastScanAt: string | null;
  nextScanInSec: number;
  activeRingAlert: GuardianAlert | null;
  settings: GuardianSettings;
  updateSettings: (patch: Partial<GuardianSettings>) => void;
  runScan: (manual?: boolean) => Promise<void>;
  acknowledgeAlert: (id: string) => void;
  clearAlerts: () => void;
  dismissRing: () => void;
  triggerTestRing: () => void;
  sendTelegramAlert: (alert: GuardianAlert) => Promise<boolean>;
}

const SETTINGS_KEY = 'tuktak_admin_guardian_settings_v1';
const ALERTS_KEY = 'tuktak_admin_guardian_alerts_v1';
const AI_CHAT_KEY = 'tuktak_guardian_ai_chat_v1';
const SCAN_INTERVAL_MS = 60_000;
const ALERT_COOLDOWN_MS = 10 * 60 * 1000;

function pushProactiveAiMessage(alert: GuardianAlert, opts?: { offerDbDiagnostic?: boolean; route?: string; actionLabel?: string }) {
  try {
    const raw = localStorage.getItem(AI_CHAT_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];
    const icon = alert.severity === 'critical' ? '🚨' : '⚠️';
    const msg = {
      id: `auto_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'assistant',
      text: `${icon} [স্বয়ংক্রিয় স্ক্যান] ${alert.title}\n${alert.message}\nকরণীয়: ${alert.advice}`,
      spokenSummary: `${alert.title}। ${alert.message}`,
      urgency: alert.severity,
      offerDbDiagnostic: Boolean(opts?.offerDbDiagnostic),
      suggestedAction:
        opts?.route && opts?.actionLabel
          ? { label: opts.actionLabel, route: opts.route }
          : null,
      timestamp: alert.timestamp,
      proactive: true,
    };
    const next = [...safeList.slice(-39), msg];
    localStorage.setItem(AI_CHAT_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('tuktak:guardian-ai-alert', { detail: msg }));
  } catch {}
}

const defaultSettings: GuardianSettings = {
  autoRing: true,
  telegramEmergency: true,
  soundOnWarning: true,
};

function readSettings(): GuardianSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...defaultSettings, ...JSON.parse(raw) };
  } catch {}
  return defaultSettings;
}

function readAlerts(): GuardianAlert[] {
  try {
    const raw = localStorage.getItem(ALERTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.slice(0, 40);
    }
  } catch {}
  return [];
}

const AdminGuardianContext = createContext<GuardianContextValue | null>(null);

export function useAdminGuardian() {
  const ctx = useContext(AdminGuardianContext);
  if (!ctx) {
    throw new Error('useAdminGuardian must be used inside AdminGuardianProvider');
  }
  return ctx;
}

export function AdminGuardianProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [checks, setChecks] = useState<GuardianCheckItem[]>([]);
  const [alerts, setAlerts] = useState<GuardianAlert[]>(() => readAlerts());
  const [isScanning, setIsScanning] = useState(false);
  const [lastScanAt, setLastScanAt] = useState<string | null>(null);
  const [nextScanInSec, setNextScanInSec] = useState<number>(Math.round(SCAN_INTERVAL_MS / 1000));
  const [activeRingAlert, setActiveRingAlert] = useState<GuardianAlert | null>(null);
  const [settings, setSettings] = useState<GuardianSettings>(() => readSettings());

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const scanningRef = useRef(false);
  const serverFailStreakRef = useRef(0);
  const dbFailStreakRef = useRef(0);
  const lastAlertTimeRef = useRef<Record<string, number>>({});
  const telegramSentRef = useRef<Record<string, number>>({});
  const nextScanAtRef = useRef<number>(Date.now() + SCAN_INTERVAL_MS);

  useEffect(() => {
    try {
      localStorage.setItem(ALERTS_KEY, JSON.stringify(alerts.slice(0, 40)));
    } catch {}
  }, [alerts]);

  const updateSettings = useCallback((patch: Partial<GuardianSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {}
      if (patch.autoRing === false) {
        stopEmergencySiren();
      }
      return next;
    });
  }, []);

  const sendTelegramAlert = useCallback(async (alert: GuardianAlert): Promise<boolean> => {
    try {
      const res = await supabaseService.sendTelegramNotification({
        id: alert.id,
        eventType: 'system_alert',
        type: 'system_alert',
        severity: alert.severity,
        title: alert.title,
        message: alert.message,
        advice: alert.advice,
        skipDedupe: true,
      });
      if (!res?.success && res?.error) {
        console.warn('[Guardian Telegram]', res.error);
      }
      return Boolean(res?.success);
    } catch {
      return false;
    }
  }, []);

  const emitIssue = useCallback(
    (
      issue: Omit<GuardianAlert, 'id' | 'timestamp' | 'acknowledged'> & {
        offerDbDiagnostic?: boolean;
        actionLabel?: string;
      },
      force = false
    ) => {
      const now = Date.now();
      const last = lastAlertTimeRef.current[issue.key] || 0;
      if (!force && now - last < ALERT_COOLDOWN_MS) return;
      lastAlertTimeRef.current[issue.key] = now;

      const { offerDbDiagnostic, actionLabel, ...alertCore } = issue;
      const alert: GuardianAlert = {
        ...alertCore,
        id: `ga_${now}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date(now).toISOString(),
        acknowledged: false,
      };

      setAlerts((prev) => [alert, ...prev].slice(0, 40));

      // Proactively post into Guardian Personal AI Assistant chat so admin sees it automatically!
      if (!issue.key.startsWith('test_ring')) {
        pushProactiveAiMessage(alert, {
          offerDbDiagnostic: Boolean(offerDbDiagnostic),
          route: issue.route,
          actionLabel: actionLabel || (issue.route ? 'সমস্যা দেখুন' : undefined),
        });
      }

      // Save into notifications feed for admin visibility
      if (!issue.key.startsWith('test_ring')) {
        void supabaseService
          .addDocument('notifications', {
            uid: 'admin',
            title: `${issue.severity === 'critical' ? '🚨 ' : '⚠️ '}${issue.title}`,
            message: `${issue.message} — করণীয়: ${issue.advice}`,
            type: 'system',
            read: false,
            created_at: alert.timestamp,
          })
          .catch(() => {});
      }

      if (issue.severity === 'critical') {
        setActiveRingAlert(alert);
        if (settingsRef.current.autoRing) {
          startEmergencySiren();
        }
        void showPhoneAlertNotification({
          title: `🚨 জরুরি অ্যালার্ট: ${issue.title}`,
          body: `${issue.message} • করণীয়: ${issue.advice}`,
          tag: `guardian-${issue.key}`,
          url: issue.route || '/admin-dashboard/guardian',
          requireInteraction: true,
        });
        toast.error(`🚨 ${issue.title}`, {
          description: issue.message,
          duration: 10000,
        });

        // Auto-push Telegram emergency alert with cooldown
        if (
          settingsRef.current.telegramEmergency &&
          !issue.key.startsWith('test_ring') &&
          now - (telegramSentRef.current[issue.key] || 0) >= ALERT_COOLDOWN_MS
        ) {
          telegramSentRef.current[issue.key] = now;
          void sendTelegramAlert(alert);
        }
      } else {
        if (settingsRef.current.soundOnWarning) {
          playWarningBeep();
        }
        toast.warning(`⚠️ ${issue.title}`, {
          description: issue.message,
          duration: 6000,
        });
      }
    },
    [sendTelegramAlert]
  );

  const runScan = useCallback(
    async (manual = false) => {
      if (scanningRef.current) return;
      scanningRef.current = true;
      setIsScanning(true);

      const nowIso = new Date().toISOString();
      const nextChecks: GuardianCheckItem[] = [];

      try {
        // 1. Server Status & Lockdown Check
        let systemData: any = null;
        let serverOk = false;
        const t0 = Date.now();
        try {
          const ctrl = new AbortController();
          const timeoutId = setTimeout(() => ctrl.abort(), 6500);
          const res = await fetch('/api/system/status', { signal: ctrl.signal, cache: 'no-store' });
          clearTimeout(timeoutId);
          if (res.ok) {
            systemData = await res.json();
            serverOk = true;
            serverFailStreakRef.current = 0;
          } else {
            serverFailStreakRef.current += 1;
          }
        } catch {
          serverFailStreakRef.current += 1;
        }
        const latencyMs = Date.now() - t0;

        if (serverOk) {
          const isLockdown = Boolean(systemData?.emergencyLockdown);
          const backupHealthy = systemData?.backupHealthy !== false;

          nextChecks.push({
            id: 'server',
            label: 'Server & Website',
            status: isLockdown ? 'critical' : latencyMs > 3000 ? 'warning' : 'healthy',
            value: isLockdown ? 'LOCKDOWN' : `${latencyMs} ms`,
            detail: isLockdown
              ? systemData?.lockdownReason || 'সিস্টেম জরুরি লকডাউন মোডে আছে।'
              : latencyMs > 3000
                ? 'সার্ভার সাড়া দিতে দেরি হচ্ছে।'
                : 'সার্ভার স্বাভাবিকভাবে চালু আছে।',
            advice: isLockdown
              ? 'Security & Vault পেজে গিয়ে লকডাউন কারণ যাচাই করুন এবং নিরাপদ মনে হলে আনলক করুন।'
              : undefined,
            route: '/admin-dashboard/security',
            checkedAt: nowIso,
          });

          if (isLockdown) {
            emitIssue({
              key: 'emergency_lockdown',
              severity: 'critical',
              title: 'ইমার্জেন্সি লকডাউন চালু হয়েছে!',
              message: systemData?.lockdownReason || 'সিস্টেম স্বয়ংক্রিয়ভাবে লকডাউন মোডে চলে গেছে।',
              advice: 'Security & Vault পেজে ঢুকে দ্রুত লগ দেখুন ও পরিস্থিতি স্বাভাবিক হলে লকডাউন বন্ধ করুন।',
              route: '/admin-dashboard/security',
            });
          }

          nextChecks.push({
            id: 'backup',
            label: 'Vault Backup',
            status: backupHealthy ? 'healthy' : 'warning',
            value: backupHealthy ? 'Healthy' : 'Needs Check',
            detail: backupHealthy
              ? 'ব্যাকআপ সিস্টেম সচল আছে।'
              : 'সর্বশেষ ব্যাকআপ হেলদি নয় — নতুন ব্যাকআপ নেওয়া উচিত।',
            advice: backupHealthy ? undefined : 'Security & Vault পেজে গিয়ে এখনই Manual Backup নিন।',
            route: '/admin-dashboard/security',
            checkedAt: nowIso,
          });

          if (!backupHealthy) {
            emitIssue({
              key: 'backup_unhealthy',
              severity: 'warning',
              title: 'ব্যাকআপ স্বাস্থ্য ঝুঁকিতে',
              message: 'সাম্প্রতিক ব্যাকআপ ভেরিফাই করা যায়নি বা পাওয়া যায়নি।',
              advice: 'Security & Vault পেজ থেকে একটি নতুন ব্যাকআপ তৈরি করুন।',
              route: '/admin-dashboard/security',
            });
          }
        } else {
          const isCritical = manual || serverFailStreakRef.current >= 2;
          nextChecks.push({
            id: 'server',
            label: 'Server & Website',
            status: isCritical ? 'critical' : 'warning',
            value: 'Unreachable',
            detail: `সার্ভার থেকে রেসপন্স পাওয়া যাচ্ছে না (${serverFailStreakRef.current} বার ব্যর্থ)।`,
            advice: 'ইন্টারনেট কানেকশন, Vercel বা সার্ভার স্ট্যাটাস চেক করুন এবং প্রয়োজনে সার্ভার রিস্টার্ট দিন।',
            route: '/admin-dashboard/guardian',
            checkedAt: nowIso,
          });
          if (serverFailStreakRef.current >= 2) {
            emitIssue({
              key: 'server_down',
              severity: 'critical',
              title: 'সাইট/সার্ভার ডাউন বা ক্র্যাশ আশঙ্কা!',
              message: `পরপর ${serverFailStreakRef.current} বার সার্ভার চেক ব্যর্থ হয়েছে।`,
              advice: 'তাৎক্ষণিকভাবে হোস্টিং/সার্ভার লগ চেক করুন এবং প্রয়োজনে রিস্টার্ট করুন।',
              route: '/admin-dashboard/guardian',
            });
          }
        }

        // 2. Security & Hack Attempt Telemetry (via admin-only endpoint if available)
        try {
          const { data: sess } = await supabase.auth.getSession();
          const token = sess?.session?.access_token;
          if (token) {
            const secRes = await fetch('/api/admin/security/overview', {
              headers: { Authorization: `Bearer ${token}` },
              cache: 'no-store',
            });
            if (secRes.ok) {
              const secJson = await secRes.json();
              const tel = secJson?.telemetry || secJson;
              const errors5xx = Number(tel?.errors5xxLastMin || 0);
              const rateLimits = Number(tel?.rateLimitsLastMin || 0);
              const blockedCount = Array.isArray(tel?.activeBlockedIps) ? tel.activeBlockedIps.length : 0;
              const anomaly = tel?.lastAnomalyReason;

              const secStatus: GuardianSeverity =
                errors5xx >= 3 || (anomaly && tel?.emergencyLockdown)
                  ? 'critical'
                  : errors5xx > 0 || rateLimits >= 8 || blockedCount > 0
                    ? 'warning'
                    : 'healthy';

              nextChecks.push({
                id: 'security',
                label: 'Security & Threat Shield',
                status: secStatus,
                value:
                  secStatus === 'healthy'
                    ? 'Protected'
                    : `${blockedCount} IP • ${errors5xx} Err`,
                detail:
                  errors5xx >= 3
                    ? `গত ১ মিনিটে ${errors5xx}টি সার্ভার এরর (5xx) হয়েছে!`
                    : blockedCount > 0
                      ? `${blockedCount}টি সন্দেহজনক IP ব্লক করা আছে।`
                      : rateLimits >= 8
                        ? `অতিরিক্ত রিকোয়েস্ট আটকানো হয়েছে (${rateLimits}/min)।`
                        : 'কোনো হ্যাক বা অ্যাটাকের লক্ষণ নেই।',
                advice:
                  secStatus === 'healthy'
                    ? undefined
                    : 'Security & Vault পেজে গিয়ে Recent Events ও Blocked IPs পরীক্ষা করুন।',
                route: '/admin-dashboard/security',
                checkedAt: nowIso,
              });

              if (errors5xx >= 3) {
                emitIssue({
                  key: 'errors_5xx_spike',
                  severity: 'critical',
                  title: 'সার্ভারে একাধিক ক্র্যাশ/এরর (5xx)!',
                  message: `গত ১ মিনিটে ${errors5xx} বার সার্ভার এরর হয়েছে।`,
                  advice: 'Security & Vault পেজের লগ পরীক্ষা করুন ও প্রয়োজনে লকডাউন বা সার্ভার রিস্টার্ট করুন।',
                  route: '/admin-dashboard/security',
                });
              } else if (rateLimits >= 12) {
                emitIssue({
                  key: 'attack_rate_limit',
                  severity: 'critical',
                  title: 'সন্দেহজনক বট/হ্যাক অ্যাটাক শনাক্ত!',
                  message: `গত ১ মিনিটে ${rateLimits}টি অতিরিক্ত রিকোয়েস্ট ব্লক হয়েছে।`,
                  advice: 'Security & Vault পেজে গিয়ে সন্দেহজনক IP চেক করুন এবং প্রয়োজনে Emergency Lockdown চালু করুন।',
                  route: '/admin-dashboard/security',
                });
              }
            }
          }
        } catch {}

        // 3. Database Health & Live Operational Checks
        let dbOk = false;
        let stuckCount = 0;
        let disputeCount = 0;
        try {
          const recentTxs = await supabaseService.getCollection('transactions', [
            orderBy('created_at', 'desc'),
            limit(60),
          ]);
          dbOk = Array.isArray(recentTxs);
          dbFailStreakRef.current = 0;

          const nowMs = Date.now();
          for (const tx of recentTxs || []) {
            const st = String(tx?.status || '').toLowerCase();
            if (st === 'disputed') disputeCount += 1;
            if (st === 'pending' || st === 'waiting_payment_info') {
              const assigned = tx?.assigned_sub_admin_id || tx?.assignedSubAdminId;
              const createdMs = new Date(tx?.created_at || tx?.createdAt || 0).getTime();
              if (!assigned && createdMs > 0 && nowMs - createdMs >= 15 * 60 * 1000) {
                stuckCount += 1;
              }
            }
          }
        } catch {
          dbFailStreakRef.current += 1;
        }

        nextChecks.push({
          id: 'database',
          label: 'Database (Supabase)',
          status: dbOk ? 'healthy' : dbFailStreakRef.current >= 2 ? 'critical' : 'warning',
          value: dbOk ? 'Connected' : 'Error',
          detail: dbOk
            ? 'ডাটাবেস সঠিকভাবে কাজ করছে।'
            : `ডাটাবেস কানেকশন ব্যর্থ (${dbFailStreakRef.current} বার)।`,
          advice: dbOk ? undefined : 'Supabase ড্যাশবোর্ড এবং API কী/নেটওয়ার্ক স্ট্যাটাস চেক করুন।',
          route: '/admin-dashboard',
          checkedAt: nowIso,
        });

        if (!dbOk && dbFailStreakRef.current >= 2) {
          emitIssue({
            key: 'database_down',
            severity: 'critical',
            title: 'ডাটাবেস কানেকশন বিচ্ছিন্ন!',
            message: 'অর্ডার ও ব্যালেন্স ডাটাবেস থেকে ডাটা লোড হচ্ছে না।',
            advice: 'দ্রুত Supabase স্ট্যাটাস ও ইন্টারনেট সংযোগ পরীক্ষা করুন।',
            route: '/admin-dashboard/security',
          });
        }

        nextChecks.push({
          id: 'orders',
          label: 'Stuck Orders',
          status: stuckCount > 0 ? 'warning' : 'healthy',
          value: stuckCount > 0 ? `${stuckCount} Stuck` : 'Clear',
          detail:
            stuckCount > 0
              ? `${stuckCount}টি অর্ডার ১৫ মিনিটের বেশি সময় ধরে কেউ নেয়নি।`
              : 'কোনো আটকে থাকা অর্ডার নেই।',
          advice:
            stuckCount > 0
              ? 'Deposits / Exchange / Withdraw পেজে গিয়ে অর্ডারগুলো অপারেটরকে অ্যাসাইন করুন বা নিজে প্রসেস করুন।'
              : undefined,
          route: '/admin-dashboard/deposits',
          checkedAt: nowIso,
        });

        if (stuckCount > 0) {
          emitIssue({
            key: 'stuck_orders',
            severity: 'warning',
            title: `${stuckCount}টি অর্ডার আটকে আছে`,
            message: `${stuckCount}টি অর্ডার ১৫ মিনিটের বেশি সময় ধরে অ্যাক্সেপ্ট হয়নি।`,
            advice: 'সংশ্লিষ্ট অর্ডার পেজে গিয়ে দ্রুত প্রসেস বা অপারেটরকে নির্দেশ দিন।',
            route: '/admin-dashboard/deposits',
          });
        }

        nextChecks.push({
          id: 'disputes',
          label: 'Open Disputes',
          status: disputeCount > 0 ? 'warning' : 'healthy',
          value: disputeCount > 0 ? `${disputeCount} Open` : '0 Open',
          detail:
            disputeCount > 0
              ? `${disputeCount}টি ডিসপিউট/অ্যাপিলে অ্যাডমিনের সিদ্ধান্ত দরকার।`
              : 'কোনো খোলা ডিসপিউট নেই।',
          advice: disputeCount > 0 ? 'Disputes পেজে গিয়ে অভিযোগগুলো দ্রুত সমাধান করুন।' : undefined,
          route: '/admin-dashboard/disputes',
          checkedAt: nowIso,
        });

        // 4. Operators & Locked Accounts
        try {
          const ops = await supabaseService.getCollection('sub_admins', []);
          const lockedOps = (ops || []).filter(
            (o: any) => String(o?.status || '').toLowerCase() !== 'active'
          );
          nextChecks.push({
            id: 'operators',
            label: 'Operators Health',
            status: lockedOps.length > 0 ? 'warning' : 'healthy',
            value: lockedOps.length > 0 ? `${lockedOps.length} Locked` : `${(ops || []).length} Active`,
            detail:
              lockedOps.length > 0
                ? `${lockedOps.length} জন অপারেটরের অ্যাকাউন্ট লক/সাসপেন্ড অবস্থায় আছে।`
                : 'সব অপারেটর সক্রিয় আছে।',
            advice:
              lockedOps.length > 0
                ? 'Sub Admins পেজে গিয়ে লক হওয়া অপারেটরের ব্যালেন্স রিফিল ও স্ট্যাটাস যাচাই করুন।'
                : undefined,
            route: '/admin-dashboard/sub-admins',
            checkedAt: nowIso,
          });
        } catch {}

        // 5. Pending KYC Backlog (cross-checked against users.kyc_status so already-verified users don't show falsely)
        try {
          const [kycRows, userRows] = await Promise.all([
            supabaseService.getCollection('kyc_submissions', [
              where('status', '==', 'pending'),
            ]),
            supabaseService.getCollection('users', []),
          ]);
          const userMap = new Map<string, string>();
          (userRows || []).forEach((u: any) => {
            if (u?.uid) userMap.set(String(u.uid), String(u.kyc_status || 'none').toLowerCase());
          });
          const rawPending = Array.isArray(kycRows) ? kycRows : [];
          let realPendingKyc = 0;
          let stalePendingKyc = 0;
          rawPending.forEach((k: any) => {
            const uStatus = userMap.get(String(k?.uid || ''));
            if (userMap.size > 0 && (!uStatus || uStatus === 'verified' || uStatus === 'rejected')) {
              stalePendingKyc += 1;
            } else {
              realPendingKyc += 1;
            }
          });
          nextChecks.push({
            id: 'kyc',
            label: 'KYC Queue',
            status: realPendingKyc >= 5 ? 'warning' : 'healthy',
            value:
              stalePendingKyc > 0 && realPendingKyc === 0
                ? '0 Pending'
                : `${realPendingKyc} Pending`,
            detail:
              realPendingKyc > 0
                ? `${realPendingKyc} জন ইউজার KYC অ্যাপ্রুভালের অপেক্ষায় আছে।${stalePendingKyc > 0 ? ` (${stalePendingKyc}টি পুরোনো রেকর্ড সিঙ্ক বাকি)` : ''}`
                : stalePendingKyc > 0
                  ? `সব ইউজার ভেরিফাইড, তবে ${stalePendingKyc}টি পুরোনো KYC রেকর্ড সিঙ্ক করা বাকি।`
                  : 'কোনো পেন্ডিং KYC নেই।',
            advice:
              realPendingKyc > 0
                ? 'KYC ভেরিফাই না হওয়া পর্যন্ত ইউজার সার্ভিস ব্যবহার করতে পারবে না—Users পেজ থেকে রিভিউ করুন।'
                : stalePendingKyc > 0
                  ? 'উপরের "KYC সিঙ্ক" বাটনে চাপলে পুরোনো রেকর্ডগুলো সাথে সাথে ঠিক হয়ে যাবে।'
                  : undefined,
            route: '/admin-dashboard/users',
            checkedAt: nowIso,
          });
        } catch {}

        // 6. Server-side Full DB Snapshot Health Check (catches hidden table errors, missing service key, stale KYC!)
        try {
          const { data: sess } = await supabase.auth.getSession();
          const token = sess?.session?.access_token;
          if (token) {
            const snapRes = await fetch('/api/support-ai', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ mode: 'guardian', action: 'snapshot' }),
              cache: 'no-store',
            });
            if (snapRes.ok) {
              const snapJson = await snapRes.json();
              const snap = snapJson?.snapshot;
              if (snap && snap.dbHealthy === false) {
                const errTables = Array.isArray(snap.dbErrors) ? snap.dbErrors.join(', ') : 'Unknown';
                const errDetail = Array.isArray(snap.dbErrorDetails) && snap.dbErrorDetails[0]
                  ? `${snap.dbErrorDetails[0].table}: ${snap.dbErrorDetails[0].message}`
                  : `টেবিল এরর: ${errTables}`;
                nextChecks.push({
                  id: 'server_db_audit',
                  label: 'Server DB Audit',
                  status: 'warning',
                  value: `${snap.dbErrors?.length || 1} Error`,
                  detail: errDetail,
                  advice: 'চ্যাটে "ডাটাবেস ডায়াগনস্টিক চালান" অথবা উপরে "DB চেক / সমাধান" বাটনে ক্লিক করুন।',
                  route: '/admin-dashboard/guardian',
                  checkedAt: nowIso,
                });
                emitIssue({
                  key: `server_db_err_${errTables}`,
                  severity: 'warning',
                  title: `ডাটাবেস টেবিল এরর শনাক্ত (${errTables})`,
                  message: errDetail,
                  advice: 'নিচের "ডাটাবেস ডায়াগনস্টিক চালান" বাটনে চাপ দিয়ে আসল কারণ ও সমাধান দেখুন।',
                  route: '/admin-dashboard/guardian',
                  actionLabel: 'Guardian খুলুন',
                  offerDbDiagnostic: true,
                });
              } else if (snap && Number(snap.kyc?.stalePendingCount || 0) > 0) {
                const staleCnt = Number(snap.kyc.stalePendingCount);
                emitIssue({
                  key: 'stale_kyc_mismatch',
                  severity: 'warning',
                  title: `${staleCnt}টি পুরোনো KYC রেকর্ড সিঙ্ক বাকি`,
                  message: `ইউজাররা ইতিমধ্যে ভেরিফাইড/রিজেক্টেড বা মুছে গেছে, কিন্তু kyc_submissions টেবিলে ${staleCnt}টি পুরোনো pending রেকর্ড রয়ে গেছে।`,
                  advice: 'Guardian পেজের উপরে "KYC সিঙ্ক করুন" বাটনে ক্লিক করলেই সাথে সাথে ঠিক হয়ে যাবে।',
                  route: '/admin-dashboard/guardian',
                  actionLabel: 'KYC সিঙ্ক পেজে যান',
                });
              }
            }
          }
        } catch {}

        // 7. Telegram Bot Health Check (proactively detects broken token / chat ID)
        try {
          const tgCtrl = new AbortController();
          const tgTimer = setTimeout(() => tgCtrl.abort(), 6000);
          const tgRes = await fetch('/api/telegram-status', { signal: tgCtrl.signal, cache: 'no-store' });
          clearTimeout(tgTimer);
          const tgJson = await tgRes.json().catch(() => null);
          const botOk = Boolean(tgRes.ok && tgJson?.bot && String(tgJson.bot).includes('Connected'));
          const chatOk = tgJson?.chat_ok !== false;
          const tgHealthy = botOk && chatOk;

          const botUsername = tgJson?.bot_details?.username ? `@${tgJson.bot_details.username}` : '';
          const failedList: string[] = Array.isArray(tgJson?.failed_candidates) ? tgJson.failed_candidates : [];
          const tokenSourceInfo = failedList.length > 0
            ? failedList.join(' | ')
            : tgJson?.token_source
              ? `${tgJson.token_source}${tgJson?.token_prefix ? ` (${tgJson.token_prefix}...)` : ''}: ${tgJson?.bot_error || tgJson?.chat_error || 'Error'}`
              : '';
          const tgErrorDetail = tokenSourceInfo
            || tgJson?.bot_error
            || tgJson?.chat_error
            || tgJson?.error
            || 'Telegram বট টোকেন বা চ্যাট আইডি যাচাই করুন।';

          nextChecks.push({
            id: 'telegram',
            label: 'Telegram Bot Alerts',
            status: tgHealthy ? 'healthy' : 'warning',
            value: tgHealthy ? 'Connected' : botOk ? 'Chat Error' : 'Bot Error',
            detail: tgHealthy
              ? `জরুরি Telegram অ্যালার্ট সচল আছে${botUsername ? ` (${botUsername})` : ''}।`
              : tgErrorDetail,
            advice: tgHealthy
              ? undefined
              : 'এই সার্ভারের Secrets/Env Vars (AI Studio Preview হলে AI Studio Secrets, আর লাইভ সাইট হলে Vercel Env Vars)-এ পুরোনো TUKTAK_TELEGRAM_BOT_TOKEN মুছে সঠিক TELEGRAM_BOT_TOKEN সেট করুন।',
            route: '/admin-dashboard/settings',
            checkedAt: nowIso,
          });

          if (!tgHealthy) {
            emitIssue({
              key: 'telegram_bot_error',
              severity: 'warning',
              title: 'Telegram অ্যালার্ট বট সমস্যা!',
              message: tgErrorDetail,
              advice: 'এই সার্ভারের Secrets/Env Vars-এ পুরোনো TUKTAK_TELEGRAM_BOT_TOKEN মুছে সঠিক TELEGRAM_BOT_TOKEN সেট করুন এবং পেজ রিফ্রেশ করুন।',
              route: '/admin-dashboard/settings',
              actionLabel: 'Settings খুলুন',
            });
          } else {
            // Auto-resolve old unacknowledged Telegram error alerts once connection is healthy
            setAlerts((prev) =>
              prev.some((a) => !a.acknowledged && /Telegram অ্যালার্ট বট সমস্যা/i.test(a.title))
                ? prev.map((a) =>
                    /Telegram অ্যালার্ট বট সমস্যা/i.test(a.title)
                      ? { ...a, acknowledged: true }
                      : a
                  )
                : prev
            );
          }
        } catch {
          nextChecks.push({
            id: 'telegram',
            label: 'Telegram Bot Alerts',
            status: 'warning',
            value: 'Check Failed',
            detail: 'Telegram স্ট্যাটাস চেক করা যায়নি।',
            advice: 'ইন্টারনেট বা সার্ভার সংযোগ চেক করুন।',
            route: '/admin-dashboard/settings',
            checkedAt: nowIso,
          });
        }

        setChecks(nextChecks);
        setLastScanAt(nowIso);
        nextScanAtRef.current = Date.now() + SCAN_INTERVAL_MS;
        setNextScanInSec(Math.round(SCAN_INTERVAL_MS / 1000));

        if (manual) {
          const hasCrit = nextChecks.some((c) => c.status === 'critical');
          const hasWarn = nextChecks.some((c) => c.status === 'warning');
          if (hasCrit) toast.error('স্ক্যান সম্পন্ন: জরুরি সমস্যা পাওয়া গেছে!');
          else if (hasWarn) toast.warning('স্ক্যান সম্পন্ন: কিছু সতর্কতা পাওয়া গেছে।');
          else toast.success('স্ক্যান সম্পন্ন: সব কিছু একদম ঠিক আছে!');
        }
      } finally {
        scanningRef.current = false;
        setIsScanning(false);
      }
    },
    [emitIssue]
  );

  useEffect(() => {
    bindAudioUnlockOnce();
    const first = setTimeout(() => void runScan(false), 1200);
    const interval = setInterval(() => {
      void runScan(false);
    }, SCAN_INTERVAL_MS);
    const countdownTimer = setInterval(() => {
      const rem = Math.max(0, Math.ceil((nextScanAtRef.current - Date.now()) / 1000));
      setNextScanInSec(rem);
    }, 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void runScan(false);
      }
    };

    // Capture real runtime JS/Promise errors automatically (skip noisy HMR/ResizeObserver warnings)
    const isNoise = (msg: string) =>
      /ResizeObserver|WebSocket|HMR|Script error\.|Loading chunk|AbortError/i.test(msg);

    const onWindowError = (ev: ErrorEvent) => {
      const msg = String(ev?.message || '').trim();
      if (!msg || isNoise(msg)) return;
      emitIssue({
        key: `runtime_${msg.slice(0, 40)}`,
        severity: 'warning',
        title: 'অ্যাপে রানটাইম এরর শনাক্ত হয়েছে',
        message: msg.slice(0, 180),
        advice: 'পেজটি রিফ্রেশ করে দেখুন এবং বারবার হলে সংশ্লিষ্ট পেজের লগ পরীক্ষা করুন।',
        route: '/admin-dashboard/guardian',
        actionLabel: 'Guardian খুলুন',
      });
    };

    const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev?.reason;
      const msg = String(reason?.message || reason || '').trim();
      if (!msg || isNoise(msg)) return;
      emitIssue({
        key: `promise_${msg.slice(0, 40)}`,
        severity: 'warning',
        title: 'অ্যাপে অপ্রত্যাশিত এরর (API/Promise)',
        message: msg.slice(0, 180),
        advice: 'ডাটাবেস ডায়াগনস্টিক চালিয়ে সংযোগ ও সার্ভার স্ট্যাটাস যাচাই করুন।',
        route: '/admin-dashboard/guardian',
        offerDbDiagnostic: true,
        actionLabel: 'Guardian খুলুন',
      });
    };

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);

    return () => {
      clearTimeout(first);
      clearInterval(interval);
      clearInterval(countdownTimer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
      stopEmergencySiren();
    };
  }, [emitIssue, runScan]);

  const dismissRing = useCallback(() => {
    stopEmergencySiren();
    setActiveRingAlert((prev) => {
      if (prev) {
        setAlerts((list) =>
          list.map((a) => (a.id === prev.id ? { ...a, acknowledged: true } : a))
        );
      }
      return null;
    });
  }, []);

  const acknowledgeAlert = useCallback((id: string) => {
    setAlerts((list) => list.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)));
    setActiveRingAlert((prev) => {
      if (prev?.id === id) {
        stopEmergencySiren();
        return null;
      }
      return prev;
    });
  }, []);

  const clearAlerts = useCallback(() => {
    stopEmergencySiren();
    setActiveRingAlert(null);
    setAlerts([]);
  }, []);

  const triggerTestRing = useCallback(() => {
    emitIssue(
      {
        key: `test_ring_${Date.now()}`,
        severity: 'critical',
        title: 'টেস্ট ইমার্জেন্সি রিং (Guardian Active)',
        message: 'আপনার Admin Guardian অ্যাসিস্ট্যান্ট ঠিকমতো কাজ করছে। কোনো ক্র্যাশ বা হ্যাক হলে ঠিক এভাবেই রিং বাজবে।',
        advice: 'নিচের "রিং বন্ধ করুন" বাটনে ক্লিক করে সাইরেন থামান।',
        route: '/admin-dashboard/guardian',
      },
      true
    );
  }, [emitIssue]);

  const overallStatus: GuardianSeverity = checks.some((c) => c.status === 'critical')
    ? 'critical'
    : checks.some((c) => c.status === 'warning')
      ? 'warning'
      : 'healthy';

  return (
    <AdminGuardianContext.Provider
      value={{
        overallStatus,
        checks,
        alerts,
        isScanning,
        lastScanAt,
        nextScanInSec,
        activeRingAlert,
        settings,
        updateSettings,
        runScan,
        acknowledgeAlert,
        clearAlerts,
        dismissRing,
        triggerTestRing,
        sendTelegramAlert,
      }}
    >
      {children}

      {/* Full-Attention Emergency Ring Overlay */}
      {activeRingAlert && (
        <div className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="max-w-lg w-full rounded-[2rem] bg-slate-950 border-2 border-red-500/80 shadow-[0_0_80px_rgba(239,68,68,0.45)] p-6 sm:p-8 space-y-5 text-center relative overflow-hidden">
            <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-red-600 via-amber-400 to-red-600 animate-pulse" />

            <div className="w-20 h-20 mx-auto rounded-2xl bg-red-500/20 border border-red-500/50 flex items-center justify-center text-red-400 animate-bounce">
              <ShieldAlert className="w-10 h-10" />
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 text-[11px] font-black uppercase tracking-widest">
                <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                Emergency Guardian Ring
              </div>
              <h2 className="text-xl sm:text-2xl font-display font-black text-white leading-tight">
                {activeRingAlert.title}
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                {activeRingAlert.message}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-left space-y-1">
              <p className="text-[11px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                এখন আপনার করণীয়
              </p>
              <p className="text-xs text-amber-100 leading-relaxed">{activeRingAlert.advice}</p>
            </div>

            <div className="flex flex-col gap-2.5 pt-1">
              <Button
                type="button"
                onClick={dismissRing}
                className="w-full h-13 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-black text-base shadow-lg shadow-red-600/30"
              >
                <BellOff className="w-5 h-5 mr-2" />
                রিং বন্ধ করুন (Acknowledge)
              </Button>
              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const target = activeRingAlert.route || '/admin-dashboard/guardian';
                    dismissRing();
                    navigate(target);
                  }}
                  className="h-11 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white text-xs font-bold"
                >
                  <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                  সমস্যা দেখুন
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    const ok = await sendTelegramAlert(activeRingAlert);
                    if (ok) toast.success('Telegram-এ ইমার্জেন্সি মেসেজ পাঠানো হয়েছে!');
                    else toast.error('Telegram পাঠানো যায়নি (বট সেটিংস চেক করুন)।');
                  }}
                  className="h-11 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-cyan-300 text-xs font-bold"
                >
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  Telegram অ্যালার্ট
                </Button>
              </div>
              <button
                type="button"
                onClick={() => {
                  dismissRing();
                  navigate('/admin-dashboard/guardian');
                }}
                className="inline-flex items-center justify-center gap-1.5 text-[11px] text-slate-400 hover:text-white pt-1"
              >
                <Activity className="w-3.5 h-3.5" />
                Guardian Assistant প্যানেল খুলুন
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminGuardianContext.Provider>
  );
}
