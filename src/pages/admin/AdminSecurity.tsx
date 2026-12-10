import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Database,
  Download,
  RefreshCw,
  Lock,
  Unlock,
  Search,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  HardDrive,
  Send,
  RotateCcw,
  Activity,
  Ban,
  FileJson,
  FileSpreadsheet,
  Globe,
  Clock,
  UserCheck,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

interface BlockedIpEntry {
  ip: string;
  reason: string;
  blockedAt: string;
  expiresAt: number | null;
  hits: number;
}

interface SecurityEvent {
  id: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'critical';
  category: string;
  ip: string;
  path: string;
  message: string;
}

interface SecurityTelemetry {
  reqsLastMin: number;
  rateLimitsLastMin: number;
  errors5xxLastMin: number;
  totalRequestsServed: number;
  totalBlockedRequests: number;
  activeBlockedIps: BlockedIpEntry[];
  emergencyLockdown: boolean;
  lockdownReason: string;
  lockdownActivatedAt: string | null;
  lastAnomalyReason: string | null;
  lastAnomalyAt: string | null;
  recentEvents: SecurityEvent[];
}

interface VaultSnapshotSummary {
  id: string;
  createdAt: string;
  reason: string;
  triggerType: 'scheduled' | 'manual' | 'anomaly' | 'pre_crash' | 'lockdown';
  stats: {
    userCount: number;
    walletCount: number;
    pendingTxCount: number;
    totalBalanceByCurrency: Record<string, number>;
  };
  integrityValid: boolean;
  sha256: string;
  storageLocations: {
    localVault: boolean;
    cloudArchive: boolean;
    offsitePush: boolean;
    offsiteError?: string;
  };
}

interface VaultUserRecord {
  uid: string;
  registrationNumber: string;
  phoneNumber: string;
  email: string;
  displayName: string;
  passportNumber: string;
  country: string;
  currency: string;
  kycStatus: string;
  status: string;
  primaryBalance: number;
  lastAmount: number;
  lastCurrency: string;
  lastTransactionId: string | null;
  lastTransactionType: string | null;
  lastTransactionStatus: string | null;
  lastTransactionAt: string | null;
  wallets: Array<{ walletId: string; currency: string; balance: number; pendingLocked: number }>;
}

interface IntegrityAuditReport {
  checkedAt: string;
  status: 'healthy' | 'warning' | 'critical';
  snapshotId: string | null;
  liveUserCount: number;
  vaultUserCount: number;
  issues: Array<{
    severity: 'warning' | 'critical';
    type: string;
    uid?: string;
    email?: string;
    message: string;
  }>;
}

interface BackupStatus {
  hasBackup: boolean;
  latestSnapshotId: string | null;
  latestBackupAt: string | null;
  latestReason: string | null;
  latestIntegrityValid: boolean;
  sha256: string | null;
  stats: VaultSnapshotSummary['stats'] | null;
  storageLocations: VaultSnapshotSummary['storageLocations'];
  webhookConfigured?: boolean;
  lastOffsitePushAt?: string | null;
  autoBackupIntervalMinutes: number;
  snapshotCountOnDisk: number;
}

type ConfirmRestoreState =
  | {
      open: true;
      mode: 'user' | 'pending_transactions' | 'rates_and_settings' | 'full_wallets';
      title: string;
      description: string;
      targetUid?: string;
    }
  | { open: false };

export default function AdminSecurity() {
  const [loading, setLoading] = useState(true);
  const [telemetry, setTelemetry] = useState<SecurityTelemetry | null>(null);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [snapshots, setSnapshots] = useState<VaultSnapshotSummary[]>([]);
  const [lastAudit, setLastAudit] = useState<IntegrityAuditReport | null>(null);

  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>('latest');
  const [searchQuery, setSearchQuery] = useState('');
  const [snapshotUsers, setSnapshotUsers] = useState<VaultUserRecord[]>([]);
  const [totalMatchingUsers, setTotalMatchingUsers] = useState(0);
  const [snapshotPendingCount, setSnapshotPendingCount] = useState(0);
  const [snapshotLoading, setSnapshotLoading] = useState(false);

  const [lockdownReasonInput, setLockdownReasonInput] = useState(
    'নিরাপত্তা ও ডাটা রক্ষণাবেক্ষণের জন্য সাইট সাময়িকভাবে বিরতিতে আছে। আপনার ব্যালেন্স সম্পূর্ণ সুরক্ষিত রয়েছে।'
  );
  const [manualBlockIp, setManualBlockIp] = useState('');
  const [manualBlockReason, setManualBlockReason] = useState('');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<ConfirmRestoreState>({ open: false });

  const getAuthToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || '';
  }, []);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const token = await getAuthToken();
      if (!token) throw new Error('Admin session expired. Please sign in again.');
      const headers = new Headers(init.headers || {});
      headers.set('Authorization', `Bearer ${token}`);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...init, headers });
      return res;
    },
    [getAuthToken]
  );

  const loadOverview = useCallback(async () => {
    try {
      const res = await authFetch('/api/admin/security/overview');
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load security overview');
      }
      setTelemetry(data.telemetry);
      setBackupStatus(data.backupStatus);
      setSnapshots(data.snapshots || []);
      setLastAudit(data.lastAudit || null);
      if (data.telemetry?.lockdownReason) {
        setLockdownReasonInput(data.telemetry.lockdownReason);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Security telemetry load failed');
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  const loadSnapshotContents = useCallback(
    async (snapId: string, queryText: string) => {
      setSnapshotLoading(true);
      try {
        const params = new URLSearchParams({ id: snapId || 'latest', q: queryText.trim() });
        const res = await authFetch(`/api/admin/security/snapshots?${params.toString()}`);
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Failed to inspect snapshot');
        }
        setSnapshotUsers(data.users || []);
        setTotalMatchingUsers(data.totalMatchingUsers || 0);
        setSnapshotPendingCount((data.pendingTransactions || []).length);
      } catch (err: any) {
        toast.error(err?.message || 'Could not load snapshot users');
      } finally {
        setSnapshotLoading(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadSnapshotContents(selectedSnapshotId, searchQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [selectedSnapshotId, searchQuery, loadSnapshotContents]);

  const handleBackupNow = async (pushOffsite: boolean) => {
    setBusyAction(pushOffsite ? 'backup_offsite' : 'backup_local');
    try {
      const res = await authFetch('/api/admin/security/backup', {
        method: 'POST',
        body: JSON.stringify({
          reason: pushOffsite
            ? 'Manual full backup + off-site Telegram/Webhook mirror'
            : 'Manual vault snapshot by Admin',
          pushOffsite,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Backup failed');
      if (pushOffsite) {
        if (data.offsitePush && !data.offsiteError) {
          toast.success(`Backup ${data.snapshotId} saved & pushed to Google Drive / Telegram!`);
        } else if (data.offsitePush && data.offsiteError) {
          toast.warning(`Webhook/Drive saved (${data.snapshotId}), note: ${data.offsiteError}`);
        } else {
          toast.error(`Local/Cloud saved, but Off-Site Push failed: ${data.offsiteError || 'Check Webhook/Telegram config'}`);
        }
      } else {
        toast.success(`Backup ${data.snapshotId} created successfully!`);
      }
      setBusyAction(null);
      void Promise.all([loadOverview(), loadSnapshotContents(selectedSnapshotId, searchQuery)]);
    } catch (err: any) {
      toast.error(err?.message || 'Backup error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleLockdown = async (enable: boolean) => {
    setBusyAction('lockdown');
    try {
      const res = await authFetch('/api/admin/security/lockdown', {
        method: 'POST',
        body: JSON.stringify({
          enabled: enable,
          reason: lockdownReasonInput,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Lockdown toggle failed');
      toast[enable ? 'warning' : 'success'](
        enable
          ? 'Emergency Lockdown Activated — Emergency backup saved & public writes paused.'
          : 'Emergency Lockdown Disabled — Site is back online.'
      );
      await loadOverview();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to toggle lockdown');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunAudit = async () => {
    setBusyAction('audit');
    try {
      const res = await authFetch('/api/admin/security/audit', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Audit failed');
      setLastAudit(data.report);
      if (data.report.status === 'healthy') {
        toast.success('Financial integrity verified: 0 issues detected.');
      } else {
        toast.warning(`Integrity audit found ${data.report.issues.length} issue(s). Review below.`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Integrity audit failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadSnapshot = async (format: 'json' | 'csv') => {
    const snapId = selectedSnapshotId === 'latest' ? backupStatus?.latestSnapshotId || 'latest' : selectedSnapshotId;
    setBusyAction(`download_${format}`);
    try {
      const res = await authFetch(`/api/admin/security/snapshots/${encodeURIComponent(snapId)}/download?format=${format}`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Download failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${snapId}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${snapId}.${format}`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to download backup');
    } finally {
      setBusyAction(null);
    }
  };

  const handleIpAction = async (ip: string, action: 'block' | 'unblock', reason?: string) => {
    if (!ip.trim()) {
      toast.error('Please enter an IP address');
      return;
    }
    setBusyAction(`ip_${ip}`);
    try {
      const res = await authFetch('/api/admin/security/unblock-ip', {
        method: 'POST',
        body: JSON.stringify({ ip: ip.trim(), action, reason }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'IP action failed');
      setTelemetry(data.telemetry);
      if (action === 'block') {
        setManualBlockIp('');
        setManualBlockReason('');
        toast.warning(`IP ${ip} blocked`);
      } else {
        toast.success(`IP ${ip} unblocked`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'IP update failed');
    } finally {
      setBusyAction(null);
    }
  };

  const executeRestore = async () => {
    if (!confirmRestore.open) return;
    const snapId = selectedSnapshotId === 'latest' ? backupStatus?.latestSnapshotId || 'latest' : selectedSnapshotId;
    setBusyAction('restore');
    try {
      const res = await authFetch('/api/admin/security/restore', {
        method: 'POST',
        body: JSON.stringify({
          snapshotId: snapId,
          mode: confirmRestore.mode,
          targetUid: confirmRestore.targetUid,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Restore failed');
      toast.success(data.message || 'Recovery completed successfully!');
      setConfirmRestore({ open: false });
      await loadOverview();
    } catch (err: any) {
      toast.error(err?.message || 'Restore operation failed');
    } finally {
      setBusyAction(null);
    }
  };

  const formatTime = (iso?: string | null) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-400">
        <RefreshCw className="w-8 h-8 animate-spin text-amber-400" />
        <p className="text-sm font-medium">Loading Security & Disaster Recovery Vault...</p>
      </div>
    );
  }

  const isLockedDown = Boolean(telemetry?.emergencyLockdown);
  const auditStatus = lastAudit?.status || 'healthy';

  return (
    <div className="space-y-6 pb-16">
      {/* Header + Top Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <ShieldAlert className="w-6 h-6 text-amber-400" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-white">
                Security Shield & Recovery Vault
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                DDoS & Rate Limiting, Financial Integrity Guard, Pre-Crash Auto-Backup & 1-Click Recovery
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            onClick={() => void loadOverview()}
            disabled={busyAction !== null}
            className="border-white/10 bg-slate-900 hover:bg-slate-800 text-slate-200 rounded-xl"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
            Refresh
          </Button>

          <Button
            onClick={() => void handleBackupNow(false)}
            disabled={busyAction !== null}
            className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl"
          >
            <Database className="w-4 h-4 mr-2" />
            {busyAction === 'backup_local' ? 'Backing up...' : 'Backup Now'}
          </Button>

          <Button
            onClick={() => void handleBackupNow(true)}
            disabled={busyAction !== null}
            className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl"
          >
            <Send className="w-4 h-4 mr-2" />
            {busyAction === 'backup_offsite' ? 'Sending...' : 'Push Off-Site Vault'}
          </Button>

          <Button
            onClick={() => void handleRunAudit()}
            disabled={busyAction !== null}
            className="bg-amber-600 hover:bg-amber-700 text-white rounded-xl"
          >
            <ShieldCheck className="w-4 h-4 mr-2" />
            {busyAction === 'audit' ? 'Auditing...' : 'Verify Financial Integrity'}
          </Button>
        </div>
      </div>

      {/* Emergency Lockdown / Freeze Banner */}
      <Card
        className={`border rounded-2xl ${
          isLockedDown
            ? 'bg-red-950/40 border-red-500/40'
            : 'bg-slate-900/70 border-white/10'
        }`}
      >
        <CardContent className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2.5">
              {isLockedDown ? (
                <Lock className="w-5 h-5 text-red-400" />
              ) : (
                <Unlock className="w-5 h-5 text-emerald-400" />
              )}
              <span className="font-bold text-base text-white">
                {isLockedDown
                  ? 'EMERGENCY LOCKDOWN ACTIVE — Public Writes & Orders Frozen'
                  : 'Emergency Kill Switch & Maintenance Mode'}
              </span>
              <Badge
                className={
                  isLockedDown
                    ? 'bg-red-500/20 text-red-300 border-red-500/30'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                }
              >
                {isLockedDown ? 'FROZEN' : 'NORMAL TRAFFIC'}
              </Badge>
            </div>
            <p className="text-xs text-slate-400">
              হ্যাক বা ক্রাশের সন্দেহ হলে ১-ক্লিকে পুরো সাইট ফ্রিজ করুন — আপনার অ্যাডমিন প্যানেল খোলা থাকবে এবং তাৎক্ষণিক জরুরি ব্যাকআপ সংরক্ষিত হবে।
            </p>
            <Input
              value={lockdownReasonInput}
              onChange={(e) => setLockdownReasonInput(e.target.value)}
              placeholder="Maintenance / Freeze message shown to users..."
              className="bg-slate-950/70 border-white/10 text-sm max-w-2xl"
            />
          </div>

          <div className="shrink-0">
            {isLockedDown ? (
              <Button
                onClick={() => void handleToggleLockdown(false)}
                disabled={busyAction !== null}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl h-11 px-6"
              >
                <Unlock className="w-4 h-4 mr-2" />
                Resume Normal Site
              </Button>
            ) : (
              <Button
                onClick={() => void handleToggleLockdown(true)}
                disabled={busyAction !== null}
                variant="destructive"
                className="bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl h-11 px-6"
              >
                <Lock className="w-4 h-4 mr-2" />
                Activate Emergency Freeze
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 4 Telemetry & Multi-Location Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="bg-slate-900/70 border-white/10 rounded-2xl">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Traffic & Rate Limit
              </span>
              <Activity className="w-4 h-4 text-blue-400" />
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-black text-white">{telemetry?.reqsLastMin ?? 0}</span>
              <span className="text-xs text-slate-400">req / min</span>
            </div>
            <div className="mt-2 text-xs text-slate-400 flex items-center justify-between">
              <span>Rate-limited (1m): {telemetry?.rateLimitsLastMin ?? 0}</span>
              <span>Total served: {telemetry?.totalRequestsServed ?? 0}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/70 border-white/10 rounded-2xl">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                DDoS & Attack Shield
              </span>
              <Ban className="w-4 h-4 text-red-400" />
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-black text-white">
                {telemetry?.activeBlockedIps?.length ?? 0}
              </span>
              <span className="text-xs text-slate-400">blocked IPs</span>
            </div>
            <div className="mt-2 text-xs text-slate-400 flex items-center justify-between">
              <span>Blocked hits: {telemetry?.totalBlockedRequests ?? 0}</span>
              <span>5xx (1m): {telemetry?.errors5xxLastMin ?? 0}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/70 border-white/10 rounded-2xl">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Multi-Location Vault
              </span>
              <Database className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge
                className={
                  backupStatus?.storageLocations?.localVault
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-800 text-slate-400'
                }
              >
                <HardDrive className="w-3 h-3 mr-1" /> Disk Vault
              </Badge>
              <Badge
                className={
                  backupStatus?.storageLocations?.cloudArchive
                    ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                    : 'bg-slate-800 text-slate-400'
                }
              >
                <Cloud className="w-3 h-3 mr-1" /> Cloud Archive
              </Badge>
              <Badge
                className={
                  backupStatus?.storageLocations?.offsitePush
                    ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                    : 'bg-slate-800 text-slate-400'
                }
              >
                <Send className="w-3 h-3 mr-1" /> Off-Site
              </Badge>
            </div>
            <div className="mt-2.5 text-xs text-slate-400 flex items-center justify-between">
              <span>Auto: every {backupStatus?.autoBackupIntervalMinutes || 10}m</span>
              <span>Last: {formatTime(backupStatus?.latestBackupAt)}</span>
            </div>
            {backupStatus?.storageLocations?.offsiteError && (
              <p className="mt-1.5 text-[11px] text-amber-300 break-words">
                Off-site note: {backupStatus.storageLocations.offsiteError}
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="bg-slate-900/70 border-white/10 rounded-2xl">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Financial Integrity
              </span>
              {auditStatus === 'healthy' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-400" />
              )}
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span
                className={`text-2xl font-black uppercase ${
                  auditStatus === 'healthy'
                    ? 'text-emerald-400'
                    : auditStatus === 'warning'
                    ? 'text-amber-400'
                    : 'text-red-400'
                }`}
              >
                {auditStatus}
              </span>
              <span className="text-xs text-slate-400">
                {backupStatus?.latestIntegrityValid ? 'SHA-256 Verified' : 'Pending Check'}
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-400">
              Saved Users: {backupStatus?.stats?.userCount ?? 0} | Pending Tx:{' '}
              {backupStatus?.stats?.pendingTxCount ?? 0}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Integrity Issues Alert if any */}
      {lastAudit && lastAudit.issues.length > 0 && (
        <Card className="bg-amber-950/30 border-amber-500/40 rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-base text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5" />
              Integrity Audit Detected {lastAudit.issues.length} Issue(s) ({formatTime(lastAudit.checkedAt)})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {lastAudit.issues.map((issue, idx) => (
              <div
                key={`${issue.type}-${idx}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-slate-950/70 border border-amber-500/20 text-xs"
              >
                <div className="text-slate-200">
                  <Badge className="mr-2 bg-red-500/20 text-red-300 border-red-500/30">
                    {issue.severity}
                  </Badge>
                  {issue.message}
                </div>
                {issue.uid && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setConfirmRestore({
                        open: true,
                        mode: 'user',
                        targetUid: issue.uid,
                        title: 'Restore Affected User From Vault',
                        description: `Restore profile, passport number, and wallet balances for ${issue.email || issue.uid} from the selected vault snapshot?`,
                      })
                    }
                    className="border-amber-500/30 text-amber-300 hover:bg-amber-500/10 shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Restore User
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Vault Snapshot Inspector & 1-Click Recovery */}
      <Card className="bg-slate-900/70 border-white/10 rounded-2xl">
        <CardHeader className="border-b border-white/5 pb-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <CardTitle className="text-lg text-white flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-blue-400" />
                User Protection Vault (Registration No, Passport No, Last Amount & Recovery)
              </CardTitle>
              <p className="text-xs text-slate-400 mt-1">
                প্রতিটি স্ন্যাপশটে ব্যবহারকারীর রেজিস্ট্রেশন নম্বর, পাসপোর্ট নম্বর, বর্তমান ব্যালেন্স এবং শেষ লেনদেনের পরিমাণ আলাদাভাবে সংরক্ষিত থাকে।
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleDownloadSnapshot('json')}
                disabled={busyAction !== null}
                className="border-white/10 bg-slate-950 text-slate-200 hover:bg-slate-800 rounded-xl"
              >
                <FileJson className="w-4 h-4 mr-1.5 text-blue-400" />
                Download JSON
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleDownloadSnapshot('csv')}
                disabled={busyAction !== null}
                className="border-white/10 bg-slate-950 text-slate-200 hover:bg-slate-800 rounded-xl"
              >
                <FileSpreadsheet className="w-4 h-4 mr-1.5 text-emerald-400" />
                Download Excel CSV
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-5 space-y-5">
          {/* Snapshot Selector, Search & Batch Recovery */}
          <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
            <div className="flex flex-col sm:flex-row gap-3 flex-1">
              <select
                value={selectedSnapshotId}
                onChange={(e) => setSelectedSnapshotId(e.target.value)}
                className="h-10 px-3 rounded-xl bg-slate-950 border border-white/10 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="latest">Latest Snapshot ({backupStatus?.latestSnapshotId || 'None'})</option>
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {s.triggerType.toUpperCase()} ({s.stats.userCount} users, {formatTime(s.createdAt)})
                  </option>
                ))}
              </select>

              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Reg No, Passport No, Phone, Email..."
                  className="pl-9 bg-slate-950 border-white/10 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setConfirmRestore({
                    open: true,
                    mode: 'pending_transactions',
                    title: 'Recover Missing Pending Transactions',
                    description: `Restore up to ${snapshotPendingCount} pending deposit/exchange/withdraw orders from this snapshot that are missing in the live database? Existing orders will not be duplicated.`,
                  })
                }
                className="border-blue-500/30 text-blue-300 hover:bg-blue-500/10 rounded-xl"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                Recover Pending ({snapshotPendingCount})
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setConfirmRestore({
                    open: true,
                    mode: 'rates_and_settings',
                    title: 'Restore Exchange Rates & Settings',
                    description: 'Restore saved currency exchange rates and payment settings from the selected snapshot?',
                  })
                }
                className="border-amber-500/30 text-amber-300 hover:bg-amber-500/10 rounded-xl"
              >
                <Download className="w-3.5 h-3.5 mr-1.5" />
                Restore Rates/Settings
              </Button>

              <Button
                size="sm"
                variant="destructive"
                onClick={() =>
                  setConfirmRestore({
                    open: true,
                    mode: 'full_wallets',
                    title: 'Restore ALL User Wallet Balances',
                    description:
                      'CRITICAL RECOVERY: This will reset EVERY user wallet balance in the live database to the exact amounts saved in the selected vault snapshot. Only use after a hack or data corruption incident.',
                  })
                }
                className="bg-red-600/80 hover:bg-red-600 text-white rounded-xl"
              >
                <AlertTriangle className="w-3.5 h-3.5 mr-1.5" />
                Restore All Wallets
              </Button>
            </div>
          </div>

          {/* Saved User Rows Table */}
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Reg / Account No</th>
                  <th className="py-3 px-4">User & Phone</th>
                  <th className="py-3 px-4">Passport No</th>
                  <th className="py-3 px-4">Saved Balance</th>
                  <th className="py-3 px-4">Last Tx Amount</th>
                  <th className="py-3 px-4 text-right">Recovery</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 bg-slate-900/40">
                {snapshotLoading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      Loading snapshot records...
                    </td>
                  </tr>
                ) : snapshotUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No matching users found in this snapshot.
                    </td>
                  </tr>
                ) : (
                  snapshotUsers.map((u) => (
                    <tr key={u.uid} className="hover:bg-white/5 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-blue-300">
                        {u.registrationNumber || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white">{u.displayName || 'User'}</div>
                        <div className="text-slate-400">{u.phoneNumber || '—'}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-amber-300">
                        {u.passportNumber || '—'}
                      </td>
                      <td className="py-3 px-4 font-bold text-emerald-400">
                        {Number(u.primaryBalance || 0).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        {u.currency || 'USD'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-200">
                          {Number(u.lastAmount || 0).toLocaleString()} {u.lastCurrency || u.currency || ''}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {u.lastTransactionType ? `${u.lastTransactionType} • ${u.lastTransactionStatus}` : 'No tx yet'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setConfirmRestore({
                              open: true,
                              mode: 'user',
                              targetUid: u.uid,
                              title: `Restore ${u.displayName || u.email}`,
                              description: `Restore Registration No (${u.registrationNumber || 'N/A'}), Passport No (${u.passportNumber || 'N/A'}), and Balance (${u.primaryBalance} ${u.currency}) from this vault snapshot?`,
                            })
                          }
                          className="border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 rounded-lg h-8 text-xs"
                        >
                          <RotateCcw className="w-3 h-3 mr-1" /> Restore
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {totalMatchingUsers > snapshotUsers.length && (
            <p className="text-xs text-slate-500">
              Showing {snapshotUsers.length} of {totalMatchingUsers} matching users. Use search or CSV export to view all.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Bottom 2-Column Grid: IP Firewall + Recent Security Events & Cloudflare Guide */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Blocked IPs & Firewall Controls */}
        <Card className="bg-slate-900/70 border-white/10 rounded-2xl">
          <CardHeader className="border-b border-white/5 pb-3">
            <CardTitle className="text-base text-white flex items-center gap-2">
              <Ban className="w-4 h-4 text-red-400" />
              IP Firewall & Auto-Ban List
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                value={manualBlockIp}
                onChange={(e) => setManualBlockIp(e.target.value)}
                placeholder="IP address (e.g. 192.0.2.1)"
                className="bg-slate-950 border-white/10 text-xs"
              />
              <Input
                value={manualBlockReason}
                onChange={(e) => setManualBlockReason(e.target.value)}
                placeholder="Reason (optional)"
                className="bg-slate-950 border-white/10 text-xs"
              />
              <Button
                size="sm"
                variant="destructive"
                onClick={() => void handleIpAction(manualBlockIp, 'block', manualBlockReason)}
                disabled={busyAction !== null}
                className="shrink-0"
              >
                Block IP
              </Button>
            </div>

            {(!telemetry?.activeBlockedIps || telemetry.activeBlockedIps.length === 0) ? (
              <div className="p-6 text-center rounded-xl bg-slate-950/60 border border-white/5 text-xs text-slate-400">
                No IPs currently blocked. Automatic DDoS burst shield & brute-force lockouts are monitoring traffic.
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {telemetry.activeBlockedIps.map((entry) => (
                  <div
                    key={entry.ip}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950/70 border border-red-500/20 text-xs"
                  >
                    <div>
                      <div className="font-mono font-bold text-red-300">{entry.ip}</div>
                      <div className="text-slate-400">{entry.reason}</div>
                      <div className="text-[11px] text-slate-500">
                        Blocked at {formatTime(entry.blockedAt)} • Hits: {entry.hits}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleIpAction(entry.ip, 'unblock')}
                      className="border-white/10 text-slate-200 hover:bg-slate-800 shrink-0"
                    >
                      Unblock
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Live Security Events & Cloudflare Edge DDoS Note */}
        <div className="space-y-6">
          <Card className="bg-slate-900/70 border-white/10 rounded-2xl">
            <CardHeader className="border-b border-white/5 pb-3">
              <CardTitle className="text-base text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-400" />
                Recent Security & Vault Events
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              {(!telemetry?.recentEvents || telemetry.recentEvents.length === 0) ? (
                <div className="p-4 text-center text-xs text-slate-500">No security events recorded yet.</div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {telemetry.recentEvents.slice(0, 20).map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 rounded-xl bg-slate-950/70 border border-white/5 text-xs flex items-start justify-between gap-2"
                    >
                      <div>
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase mr-2 ${
                            ev.severity === 'critical'
                              ? 'bg-red-500/20 text-red-300'
                              : ev.severity === 'warning'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-blue-500/20 text-blue-300'
                          }`}
                        >
                          {ev.category}
                        </span>
                        <span className="text-slate-200">{ev.message}</span>
                      </div>
                      <span className="text-[10px] text-slate-500 shrink-0">{formatTime(ev.timestamp)}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="bg-blue-950/25 border-blue-500/25 rounded-2xl">
            <CardContent className="p-4 flex items-start gap-3">
              <Globe className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-300 space-y-1">
                <div className="font-bold text-white">Network-Level DDoS Protection Tip (Cloudflare Edge)</div>
                <p className="text-slate-400 leading-relaxed">
                  অ্যাপ্লিকেশন-লেভেল Rate Limiting, Burst Flood Shield, SQL/XSS Block এবং Pre-Crash Vault ইতিমধ্যেই সক্রিয় আছে।
                  তবে বিশাল Botnet/Volumetric DDoS আক্রমণ সার্ভারের বাইরেই আটকাতে আপনার কাস্টম ডোমেইনটি{' '}
                  <strong className="text-blue-300">Cloudflare (Free/Pro Proxy + WAF + Under Attack Mode)</strong> এর মাধ্যমে কানেক্ট করুন।
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Confirmation Dialog for Restore Operations */}
      <Dialog
        open={confirmRestore.open}
        onOpenChange={(open) => {
          if (!open) setConfirmRestore({ open: false });
        }}
      >
        <DialogContent className="bg-slate-900 border-white/10 text-white">
          <DialogHeader>
            <DialogTitle>{confirmRestore.open ? confirmRestore.title : ''}</DialogTitle>
            <DialogDescription className="text-slate-400 pt-2">
              {confirmRestore.open ? confirmRestore.description : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setConfirmRestore({ open: false })}
              className="border-white/10 bg-slate-950 text-slate-200"
            >
              Cancel
            </Button>
            <Button
              onClick={() => void executeRestore()}
              disabled={busyAction === 'restore'}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {busyAction === 'restore' ? 'Restoring...' : 'Confirm & Restore'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
