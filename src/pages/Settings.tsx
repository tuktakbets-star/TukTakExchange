import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import {
  Bell,
  Lock,
  Globe,
  Moon,
  Shield,
  ShieldCheck,
  Smartphone,
  Laptop,
  ChevronRight,
  LogOut,
  CreditCard,
  Eye,
  EyeOff,
  Copy,
  Check,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  AlertTriangle,
  RefreshCw,
  Plus,
  Trash2,
  KeyRound,
  Ban,
  ShieldOff
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { supabase } from '../lib/supabase';
import { supabaseService, where, orderBy, limit } from '../lib/supabaseService';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SENDER_COUNTRIES } from '../lib/currencyConfig';
import {
  TrackedDeviceRecord,
  formatRelativeDeviceTime,
  getOrCreateSessionId,
  listUserDevices,
  manageUserDevice,
  registerUserDevice,
} from '../lib/deviceTracker';

interface ParsedDevice {
  browser: string;
  os: string;
  isMobile: boolean;
  label: string;
}

function parseUserAgent(uaRaw?: string, platformRaw?: string): ParsedDevice {
  const ua = String(uaRaw || '');
  const platform = String(platformRaw || '');

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone (iOS)';
  else if (/iPad/i.test(ua)) os = 'iPadOS';
  else if (/Windows/i.test(ua) || /Win/i.test(platform)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua) || /Mac/i.test(platform)) os = 'macOS';
  else if (/Linux/i.test(ua) || /Linux/i.test(platform)) os = 'Linux';
  else if (platform) os = platform;

  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  return {
    browser,
    os,
    isMobile,
    label: `${browser} • ${os}`,
  };
}

function formatDateTime(value?: string): string {
  if (!value) return 'এখন সক্রিয়';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'এখন সক্রিয়';
  return date.toLocaleString('bn-BD', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function Settings() {
  const { t, i18n } = useTranslation();
  const { user, profile, approveLoginRequest, rejectLoginRequest } = useAuth();

  const [notifications, setNotifications] = useState(profile?.notificationsEnabled !== false);
  const [twoFactor, setTwoFactor] = useState(Boolean(profile?.twoFactorEnabled));
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  // Real Supabase MFA (TOTP) state
  const [verifiedTotpFactorId, setVerifiedTotpFactorId] = useState<string | null>(null);
  const [mfaChecking, setMfaChecking] = useState(false);

  // 2FA Setup Modal State
  const [showTwoFactorModal, setShowTwoFactorModal] = useState(false);
  const [twoFactorStep, setTwoFactorStep] = useState<'loading' | 'qr' | 'unavailable'>('loading');
  const [enrollingFactorId, setEnrollingFactorId] = useState<string | null>(null);
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [totpSecret, setTotpSecret] = useState<string>('');
  const [totpCode, setTotpCode] = useState<string>('');
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null);
  const [isVerifying2FA, setIsVerifying2FA] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Disable 2FA Confirm Modal
  const [showDisable2FAModal, setShowDisable2FAModal] = useState(false);
  const [isDisabling2FA, setIsDisabling2FA] = useState(false);

  // Device Management Modal State
  const [showDevicesModal, setShowDevicesModal] = useState(false);
  const [loginRequests, setLoginRequests] = useState<any[]>([]);
  const [trackedDevices, setTrackedDevices] = useState<TrackedDeviceRecord[]>([]);
  const [deviceActionId, setDeviceActionId] = useState<string | null>(null);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [signingOutOthers, setSigningOutOthers] = useState(false);
  const [signingOutAll, setSigningOutAll] = useState(false);
  const [processingReqId, setProcessingReqId] = useState<string | null>(null);

  // Password Change State
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // Payment Methods State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [newBankName, setNewBankName] = useState('');
  const [newAccountNumber, setNewAccountNumber] = useState('');
  const [newCountry, setNewCountry] = useState('Bangladesh');
  const [isAddingPayment, setIsAddingPayment] = useState(false);

  // Sync toggles when profile finishes loading or updates remotely
  useEffect(() => {
    if (profile) {
      setNotifications(profile.notificationsEnabled !== false);
      setTwoFactor(Boolean(profile.twoFactorEnabled));
    }
  }, [profile?.uid, profile?.notificationsEnabled, profile?.twoFactorEnabled]);

  const isOAuthOnly = useMemo(() => {
    if (!user) return false;
    const hasEmailIdentity = user.identities?.some((id) => id.provider === 'email');
    return !hasEmailIdentity && user.app_metadata?.provider === 'google';
  }, [user]);

  const countryOptions = useMemo(() => {
    const names = new Set<string>(['Bangladesh', 'India', 'Pakistan', 'Nepal']);
    SENDER_COUNTRIES.forEach((c) => names.add(c.name));
    names.add('Global');
    return Array.from(names);
  }, []);

  const currentDevice = useMemo(() => {
    if (typeof navigator === 'undefined') {
      return { browser: 'Browser', os: 'Device', isMobile: false, label: 'Current Device' };
    }
    return parseUserAgent(navigator.userAgent, navigator.platform);
  }, []);

  const localSessionId = useMemo(() => {
    try {
      return sessionStorage.getItem('sessionId') || '';
    } catch {
      return '';
    }
  }, []);

  const refreshMfaStatus = useCallback(async () => {
    if (!user) return;
    setMfaChecking(true);
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error || !data) {
        setVerifiedTotpFactorId(null);
        return;
      }
      const verified = data.totp?.find((f) => f.status === 'verified') || null;
      setVerifiedTotpFactorId(verified?.id || null);
      if (verified && !profile?.twoFactorEnabled && profile?.uid) {
        setTwoFactor(true);
      }
    } catch {
      setVerifiedTotpFactorId(null);
    } finally {
      setMfaChecking(false);
    }
  }, [user, profile?.uid, profile?.twoFactorEnabled]);

  useEffect(() => {
    refreshMfaStatus();
  }, [refreshMfaStatus]);

  const fetchLoginRequests = useCallback(async () => {
    setLoadingDevices(true);
    try {
      const { data: sessData } = await supabase.auth.getSession();
      const accessToken = sessData?.session?.access_token;
      if (accessToken) {
        // Ensure current device is registered with latest IP & PWA state, then list all tracked devices
        const regRes = await registerUserDevice(accessToken);
        if (regRes.data?.ok && Array.isArray(regRes.data.devices)) {
          setTrackedDevices(regRes.data.devices);
        } else {
          const listRes = await listUserDevices(accessToken);
          if (listRes.data?.ok && Array.isArray(listRes.data.devices)) {
            setTrackedDevices(listRes.data.devices);
          }
        }
      }

      if (profile?.uid && !supabaseService.isTableMissing('login_requests')) {
        const rows = await supabaseService.getCollection('login_requests', [
          where('uid', '==', profile.uid),
          orderBy('created_at', 'desc'),
          limit(15),
        ]);
        setLoginRequests(Array.isArray(rows) ? rows : []);
      } else {
        setLoginRequests([]);
      }
    } catch {
      setLoginRequests([]);
    } finally {
      setLoadingDevices(false);
    }
  }, [profile?.uid]);

  useEffect(() => {
    if (showDevicesModal) {
      fetchLoginRequests();
    }
  }, [showDevicesModal, fetchLoginRequests]);

  const pendingRequests = useMemo(
    () => loginRequests.filter((r) => r.status === 'pending'),
    [loginRequests]
  );

  // --- 2FA Setup / Disable Handlers ---
  const cleanupUnverifiedEnrollment = async () => {
    try {
      if (enrollingFactorId) {
        await supabase.auth.mfa.unenroll({ factorId: enrollingFactorId }).catch(() => {});
      }
    } catch {
      // Ignore cleanup errors
    }
    setEnrollingFactorId(null);
    setQrCodeUrl('');
    setTotpSecret('');
    setTotpCode('');
    setTwoFactorError(null);
  };

  const startTwoFactorEnrollment = async () => {
    setShowTwoFactorModal(true);
    setTwoFactorStep('loading');
    setTwoFactorError(null);
    setTotpCode('');
    setQrCodeUrl('');
    setTotpSecret('');
    setEnrollingFactorId(null);

    try {
      const { data: factorsData } = await supabase.auth.mfa.listFactors();
      if (factorsData?.totp?.length) {
        const alreadyVerified = factorsData.totp.find((f) => f.status === 'verified');
        if (alreadyVerified) {
          setVerifiedTotpFactorId(alreadyVerified.id);
          if (profile?.uid) {
            await supabaseService.updateDocument('users', profile.uid, {
              twoFactorEnabled: true,
            });
          }
          setTwoFactor(true);
          setShowTwoFactorModal(false);
          toast.success('টু-ফ্যাক্টর অথেনটিকেশন ইতিমধ্যেই চালু আছে।');
          return;
        }
        // Remove stale unverified factors so re-enrollment succeeds cleanly
        for (const stale of factorsData.totp.filter((f) => f.status !== 'verified')) {
          await supabase.auth.mfa.unenroll({ factorId: stale.id }).catch(() => {});
        }
      }

      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `TukTak-${Date.now().toString(36)}`,
      });

      if (error || !data?.totp?.qr_code) {
        throw error || new Error('TOTP MFA is unavailable');
      }

      setEnrollingFactorId(data.id);
      setQrCodeUrl(data.totp.qr_code);
      setTotpSecret(data.totp.secret || '');
      setTwoFactorStep('qr');
    } catch (err: any) {
      const rawMsg = String(err?.message || '').trim();
      setTwoFactorError(
        rawMsg.toLowerCase().includes('disabled') || rawMsg.toLowerCase().includes('not enabled')
          ? 'অথেনটিকেটর অ্যাপ (TOTP) এই সার্ভারে এখনো সক্রিয় করা হয়নি। তবে আপনি নিচে থেকে অ্যাপ লগইন প্রোটেকশন চালু রাখতে পারবেন।'
          : rawMsg || 'এই মুহূর্তে QR কোড তৈরি করা যায়নি। আপনি অ্যাপ লগইন প্রোটেকশন চালু রাখতে পারেন।'
      );
      setTwoFactorStep('unavailable');
    }
  };

  const handleVerifyTwoFactorCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = totpCode.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setTwoFactorError('অনুগ্রহ করে ৬ সংখ্যার সঠিক কোড লিখুন।');
      return;
    }
    if (!enrollingFactorId) return;

    setIsVerifying2FA(true);
    setTwoFactorError(null);
    try {
      const { data: challengeData, error: challengeErr } = await supabase.auth.mfa.challenge({
        factorId: enrollingFactorId,
      });
      if (challengeErr || !challengeData?.id) throw challengeErr || new Error('Challenge failed');

      const { error: verifyErr } = await supabase.auth.mfa.verify({
        factorId: enrollingFactorId,
        challengeId: challengeData.id,
        code: cleanCode,
      });
      if (verifyErr) throw verifyErr;

      if (profile?.uid) {
        await supabaseService.updateDocument('users', profile.uid, {
          twoFactorEnabled: true,
        });
      }

      setVerifiedTotpFactorId(enrollingFactorId);
      setEnrollingFactorId(null);
      setTwoFactor(true);
      setShowTwoFactorModal(false);
      setTotpCode('');
      toast.success('টু-ফ্যাক্টর অথেনটিকেশন (TOTP) সফলভাবে চালু হয়েছে।');
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('invalid') || msg.includes('code')) {
        setTwoFactorError('কোডটি সঠিক নয়। আপনার অথেনটিকেটর অ্যাপের নতুন ৬ সংখ্যার কোড দিন।');
      } else {
        setTwoFactorError(err?.message || 'ভেরিফিকেশন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
      }
    } finally {
      setIsVerifying2FA(false);
    }
  };

  const handleEnableInAppProtection = async () => {
    if (!profile?.uid) return;
    setIsVerifying2FA(true);
    try {
      const res = await supabaseService.updateDocument('users', profile.uid, {
        twoFactorEnabled: true,
      });
      if (!res?.success) throw new Error('Update failed');
      setTwoFactor(true);
      setShowTwoFactorModal(false);
      toast.success('অ্যাপ লগইন প্রোটেকশন চালু হয়েছে।');
    } catch {
      toast.error(t('settings_update_failed'));
    } finally {
      setIsVerifying2FA(false);
    }
  };

  const handleConfirmDisableTwoFactor = async () => {
    setIsDisabling2FA(true);
    try {
      if (verifiedTotpFactorId) {
        const { error: unenrollErr } = await supabase.auth.mfa.unenroll({
          factorId: verifiedTotpFactorId,
        });
        if (unenrollErr) {
          const msg = String(unenrollErr.message || '').toLowerCase();
          if (msg.includes('aal2')) {
            toast.error('TOTP বন্ধ করতে আগে লগআউট করে ৬ সংখ্যার কোড দিয়ে আবার লগইন করুন।');
            return;
          }
          throw unenrollErr;
        }
        setVerifiedTotpFactorId(null);
      }

      if (profile?.uid) {
        await supabaseService.updateDocument('users', profile.uid, {
          twoFactorEnabled: false,
        });
      }

      setTwoFactor(false);
      setShowDisable2FAModal(false);
      toast.success('টু-ফ্যাক্টর অথেনটিকেশন বন্ধ করা হয়েছে।');
    } catch (err: any) {
      toast.error(err?.message || t('settings_update_failed'));
    } finally {
      setIsDisabling2FA(false);
    }
  };

  const handleToggleTwoFactor = (checked: boolean) => {
    if (checked) {
      startTwoFactorEnrollment();
    } else {
      setShowDisable2FAModal(true);
    }
  };

  const handleCopySecret = async () => {
    if (!totpSecret) return;
    try {
      await navigator.clipboard.writeText(totpSecret);
      setCopiedSecret(true);
      toast.success('সিক্রেট কী কপি হয়েছে');
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      toast.error('কপি করা যায়নি');
    }
  };

  // --- Notifications Handler ---
  const handleToggleNotifications = async (checked: boolean) => {
    setNotifications(checked);

    if (checked && typeof window !== 'undefined' && 'Notification' in window) {
      try {
        if (Notification.permission === 'default') {
          const permission = await Notification.requestPermission();
          setNotifPermission(permission);
          if (permission === 'denied') {
            toast.info('ব্রাউজারে নোটিফিকেশন ব্লক আছে — অ্যাপের ভেতরের অ্যালার্ট চালু থাকবে।');
          }
        } else {
          setNotifPermission(Notification.permission);
        }
      } catch {
        // Ignore browser notification permission errors
      }
    }

    if (profile?.uid) {
      try {
        const res = await supabaseService.updateDocument('users', profile.uid, {
          notificationsEnabled: checked,
        });
        if (!res?.success) throw new Error('Update failed');
        toast.success(
          checked ? 'নোটিফিকেশন চালু করা হয়েছে।' : 'নোটিফিকেশন বন্ধ করা হয়েছে।'
        );
      } catch {
        toast.error(t('settings_update_failed'));
        setNotifications(!checked);
      }
    }
  };

  // --- Device Management Handlers ---
  const handleApproveRequest = async (requestId: string) => {
    setProcessingReqId(requestId);
    try {
      await approveLoginRequest(requestId);
      toast.success('নতুন ডিভাইসের লগইন অনুমোদন করা হয়েছে।');
    } catch {
      toast.error('অনুমোদন করা যায়নি।');
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleRejectRequest = async (requestId: string) => {
    setProcessingReqId(requestId);
    try {
      await rejectLoginRequest(requestId);
      setLoginRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: 'rejected' } : r))
      );
      toast.success('লগইন অনুরোধ বাতিল করা হয়েছে।');
    } catch {
      toast.error('বাতিল করা যায়নি।');
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleDeviceAction = async (
    targetDeviceId: string,
    action: 'logout' | 'block' | 'unblock' | 'remove'
  ) => {
    setDeviceActionId(`${targetDeviceId}:${action}`);
    try {
      const { data: sessData } = await supabase.auth.getSession();
      const accessToken = sessData?.session?.access_token;
      if (!accessToken) throw new Error('সেশন পাওয়া যায়নি');
      const res = await manageUserDevice(accessToken, action, targetDeviceId, profile?.uid);
      if (!res.data?.ok) throw new Error(res.data?.error || 'অপারেশন ব্যর্থ হয়েছে');
      if (Array.isArray(res.data.devices)) {
        setTrackedDevices(res.data.devices);
      }
      if (action === 'logout') toast.success('ডিভাইসটি সফলভাবে লগআউট করা হয়েছে।');
      else if (action === 'block') toast.success('ডিভাইসটি ব্লক করা হয়েছে। এটি আর লগইন করতে পারবে না।');
      else if (action === 'unblock') toast.success('ডিভাইসটি আনব্লক করা হয়েছে।');
      else toast.success('ডিভাইসের তথ্য মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      toast.error(err?.message || 'অপারেশন সম্পন্ন করা যায়নি।');
    } finally {
      setDeviceActionId(null);
    }
  };

  const handleSignOutOtherDevices = async () => {
    if (!profile?.uid) return;
    setSigningOutOthers(true);
    try {
      const activeSessionId = localSessionId || getOrCreateSessionId();
      const { data: sessData } = await supabase.auth.getSession();
      const accessToken = sessData?.session?.access_token;

      if (accessToken) {
        const res = await manageUserDevice(accessToken, 'logout_others', undefined, profile?.uid);
        if (res.data?.ok && Array.isArray(res.data.devices)) {
          setTrackedDevices(res.data.devices);
        }
      }

      await supabase.auth.signOut({ scope: 'others' }).catch(() => {});

      await supabaseService.updateDocument('users', profile.uid, {
        currentSessionId: activeSessionId,
        sessionStatus: 'active',
        lastActiveAt: new Date().toISOString(),
      });

      if (!supabaseService.isTableMissing('login_requests') && pendingRequests.length > 0) {
        await Promise.all(
          pendingRequests.map((req) =>
            supabaseService
              .updateDocument('login_requests', req.id, { status: 'rejected' })
              .catch(() => {})
          )
        );
      }

      await fetchLoginRequests();
      toast.success('অন্য সকল ডিভাইস থেকে লগআউট সম্পন্ন হয়েছে।');
    } catch {
      toast.error('অন্য ডিভাইস থেকে লগআউট করা যায়নি।');
    } finally {
      setSigningOutOthers(false);
    }
  };

  const handleLogoutAllDevices = async () => {
    setSigningOutAll(true);
    try {
      const { data: sessData } = await supabase.auth.getSession();
      const accessToken = sessData?.session?.access_token;
      if (accessToken) {
        await manageUserDevice(accessToken, 'logout_all', undefined, profile?.uid).catch(() => {});
      }
      await supabase.auth.signOut({ scope: 'global' });
      localStorage.removeItem('user');
      localStorage.removeItem('token');
      sessionStorage.removeItem('sessionId');
      toast.success('সকল ডিভাইস থেকে লগআউট সম্পন্ন হয়েছে।');
      window.location.href = '/overview';
    } catch {
      toast.error('লগআউট করা যায়নি। আবার চেষ্টা করুন।');
      setSigningOutAll(false);
    }
  };

  // --- Password Change Handler (verifies currentPassword first) ---
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (isOAuthOnly) {
      setPasswordError('এই অ্যাকাউন্টটি Google দিয়ে খোলা। পাসওয়ার্ড পরিবর্তনের প্রয়োজন নেই।');
      return;
    }

    if (!currentPassword) {
      setPasswordError('অনুগ্রহ করে আপনার বর্তমান পাসওয়ার্ড লিখুন।');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।');
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError('নতুন পাসওয়ার্ডটি বর্তমান পাসওয়ার্ডের থেকে আলাদা হতে হবে।');
      return;
    }

    const emailToVerify = profile?.email || user?.email || '';
    if (!emailToVerify) {
      setPasswordError('অ্যাকাউন্টের ইমেইল পাওয়া যায়নি।');
      return;
    }

    setIsUpdatingPassword(true);
    try {
      // Verify current password without overwriting current MFA (aal2) session first
      let verified = false;
      try {
        const resp = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: emailToVerify, password: currentPassword }),
        });
        if (resp.ok) {
          const json = await resp.json().catch(() => null);
          if (json?.ok) {
            verified = true;
          } else {
            throw new Error('বর্তমান পাসওয়ার্ডটি সঠিক নয়।');
          }
        } else if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
          throw new Error('বর্তমান পাসওয়ার্ডটি সঠিক নয়।');
        }
      } catch (verifyErr: any) {
        if (verifyErr?.message === 'বর্তমান পাসওয়ার্ডটি সঠিক নয়।') {
          throw verifyErr;
        }
        // Fallback only if server route is unreachable
      }

      if (!verified) {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: emailToVerify,
          password: currentPassword,
        });
        if (signInErr) {
          throw new Error('বর্তমান পাসওয়ার্ডটি সঠিক নয়।');
        }
      }

      const { error } = await supabaseService.updatePassword(newPassword);
      if (error) throw error;

      toast.success('পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।');
      setShowPasswordModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordError(null);
    } catch (error: any) {
      const msg = error?.message || 'পাসওয়ার্ড পরিবর্তন করা যায়নি।';
      setPasswordError(msg);
      toast.error(msg);
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // --- Payment Methods Handlers ---
  const handleAddPaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBankName.trim() || !newAccountNumber.trim()) {
      toast.error('অনুগ্রহ করে ব্যাংক/ওয়ালেট নাম ও একাউন্ট নম্বর দিন।');
      return;
    }

    setIsAddingPayment(true);
    try {
      const currentMethods = profile?.paymentMethods || [];
      const newMethod = {
        id: Math.random().toString(36).slice(2, 11),
        bankName: newBankName.trim(),
        accountNumber: newAccountNumber.trim(),
        country: newCountry,
        createdAt: new Date().toISOString(),
      };

      const res = await supabaseService.updateDocument('users', profile?.uid!, {
        paymentMethods: [...currentMethods, newMethod],
      });
      if (!res?.success) throw new Error('Save failed');

      toast.success('পেমেন্ট মাধ্যম যোগ করা হয়েছে।');
      setNewBankName('');
      setNewAccountNumber('');
      setShowPaymentModal(false);
    } catch {
      toast.error('পেমেন্ট মাধ্যম যোগ করা যায়নি।');
    } finally {
      setIsAddingPayment(false);
    }
  };

  const removePaymentMethod = async (id: string) => {
    try {
      const currentMethods = profile?.paymentMethods || [];
      const filtered = currentMethods.filter((m: any) => m.id !== id);
      const res = await supabaseService.updateDocument('users', profile?.uid!, {
        paymentMethods: filtered,
      });
      if (!res?.success) throw new Error('Delete failed');
      toast.success('পেমেন্ট মাধ্যম মুছে ফেলা হয়েছে।');
    } catch {
      toast.error('পেমেন্ট মাধ্যম মোছা যায়নি।');
    }
  };

  const twoFactorActive = twoFactor || Boolean(verifiedTotpFactorId);

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-display font-bold mb-1.5">{t('settings')}</h1>
        <p className="text-sm text-slate-400">{t('settings_desc')}</p>
      </div>

      <div className="grid gap-5">
        {/* Account Section */}
        <Card className="glass-dark border-white/10 rounded-3xl overflow-hidden">
          <CardHeader className="border-b border-white/5 pb-4">
            <CardTitle className="text-lg font-display font-bold">{t('account_info')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0 divide-y divide-white/5">
            <button
              type="button"
              className="w-full p-5 sm:p-6 flex items-center justify-between gap-3 text-left hover:bg-white/5 transition-colors group"
              onClick={() => {
                setPasswordError(null);
                setShowPasswordModal(true);
              }}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-xl bg-blue-500/15 border border-blue-500/20 flex items-center justify-center text-blue-400">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-white truncate">{t('password')}</p>
                  <p className="text-xs text-slate-400">
                    {isOAuthOnly
                      ? 'Google অ্যাকাউন্টের মাধ্যমে লগইন করা আছে'
                      : t('password_last_changed')}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 shrink-0 text-slate-500 group-hover:text-white transition-colors" />
            </button>

            <button
              type="button"
              className="w-full p-5 sm:p-6 flex items-center justify-between gap-3 text-left hover:bg-white/5 transition-colors group"
              onClick={() => setShowPaymentModal(true)}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-xl bg-purple-500/15 border border-purple-500/20 flex items-center justify-center text-purple-400">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-white truncate">{t('payment_methods')}</p>
                  <p className="text-xs text-slate-400">
                    {profile?.paymentMethods?.length
                      ? `${profile.paymentMethods.length}টি সংরক্ষিত মাধ্যম`
                      : t('payment_methods_desc')}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 shrink-0 text-slate-500 group-hover:text-white transition-colors" />
            </button>
          </CardContent>
        </Card>

        {/* Security & Privacy Section */}
        <Card className="glass-dark border-white/10 rounded-3xl overflow-hidden">
          <CardHeader className="border-b border-white/5 pb-4">
            <CardTitle className="text-lg font-display font-bold">{t('security_privacy')}</CardTitle>
          </CardHeader>
          <CardContent className="p-5 sm:p-6 space-y-5">
            {/* Compact Security Status Strip */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3 min-w-0">
                <p className="text-[11px] text-slate-400 truncate">2FA নিরাপত্তা</p>
                <p
                  className={cn(
                    'text-xs sm:text-sm font-bold mt-1 flex items-center gap-1.5',
                    twoFactorActive ? 'text-emerald-400' : 'text-amber-400'
                  )}
                >
                  <span
                    className={cn(
                      'w-2 h-2 rounded-full shrink-0',
                      twoFactorActive ? 'bg-emerald-400' : 'bg-amber-400'
                    )}
                  />
                  <span className="truncate">
                    {verifiedTotpFactorId ? 'TOTP চালু' : twoFactorActive ? 'সুরক্ষিত' : 'বন্ধ'}
                  </span>
                </p>
              </div>
              <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3 min-w-0">
                <p className="text-[11px] text-slate-400 truncate">ডিভাইস সেশন</p>
                <p className="text-xs sm:text-sm font-bold mt-1 text-cyan-400 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-cyan-400 shrink-0" />
                  <span className="truncate">সক্রিয়</span>
                </p>
              </div>
              <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3 min-w-0">
                <p className="text-[11px] text-slate-400 truncate">নোটিফিকেশন</p>
                <p
                  className={cn(
                    'text-xs sm:text-sm font-bold mt-1 flex items-center gap-1.5',
                    notifications ? 'text-emerald-400' : 'text-slate-400'
                  )}
                >
                  <span
                    className={cn(
                      'w-2 h-2 rounded-full shrink-0',
                      notifications ? 'bg-emerald-400' : 'bg-slate-500'
                    )}
                  />
                  <span className="truncate">{notifications ? 'চালু' : 'বন্ধ'}</span>
                </p>
              </div>
            </div>

            <div className="h-px bg-white/5" />

            {/* Two-Factor Authentication Row */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div
                  className={cn(
                    'w-10 h-10 shrink-0 rounded-xl border flex items-center justify-center',
                    twoFactorActive
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                      : 'bg-emerald-500/10 border-emerald-500/15 text-emerald-500/80'
                  )}
                >
                  {twoFactorActive ? <ShieldCheck className="w-5 h-5" /> : <Shield className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-white leading-snug">{t('two_factor_auth')}</p>
                    <Badge
                      variant="outline"
                      className={cn(
                        'text-[10px] px-2 py-0 h-5 whitespace-nowrap shrink-0',
                        twoFactorActive
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/15 bg-white/5 text-slate-400'
                      )}
                    >
                      {verifiedTotpFactorId ? 'TOTP চালু' : twoFactorActive ? 'চালু' : 'বন্ধ'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    {verifiedTotpFactorId
                      ? 'Google Authenticator / Authy অ্যাপ দিয়ে সুরক্ষিত'
                      : twoFactorActive
                      ? 'নতুন ডিভাইস লগইনে অতিরিক্ত সুরক্ষা সক্রিয় আছে'
                      : t('two_factor_auth_desc')}
                  </p>
                </div>
              </div>
              <Switch
                checked={twoFactorActive}
                disabled={mfaChecking}
                onCheckedChange={handleToggleTwoFactor}
                aria-label={t('two_factor_auth')}
              />
            </div>

            <div className="h-px bg-white/5" />

            {/* Device Management Row */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-xl bg-cyan-500/15 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-white leading-snug">{t('device_management')}</p>
                  <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    {t('device_management_desc')}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowDevicesModal(true)}
                className="shrink-0 whitespace-nowrap border-cyan-500/30 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 hover:text-white rounded-xl h-9 px-3.5 font-semibold"
              >
                {t('manage')}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Preferences Section */}
        <Card className="glass-dark border-white/10 rounded-3xl overflow-hidden">
          <CardHeader className="border-b border-white/5 pb-4">
            <CardTitle className="text-lg font-display font-bold">{t('preferences')}</CardTitle>
          </CardHeader>
          <CardContent className="p-5 sm:p-6 space-y-5">
            {/* Push Notifications */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-xl bg-amber-500/15 border border-amber-500/20 flex items-center justify-center text-amber-400">
                  <Bell className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-white leading-snug">{t('push_notifications')}</p>
                    {notifPermission === 'denied' && notifications && (
                      <Badge
                        variant="outline"
                        className="text-[10px] px-2 py-0 h-5 border-amber-500/40 bg-amber-500/10 text-amber-300 whitespace-nowrap shrink-0"
                      >
                        ব্রাউজারে ব্লক
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    {t('push_notifications_desc')}
                  </p>
                </div>
              </div>
              <Switch
                checked={notifications}
                onCheckedChange={handleToggleNotifications}
                aria-label={t('push_notifications')}
              />
            </div>

            <div className="h-px bg-white/5" />

            {/* Language */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-xl bg-orange-500/15 border border-orange-500/20 flex items-center justify-center text-orange-400">
                  <Globe className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-white leading-snug">{t('language')}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{t('choose_language')}</p>
                </div>
              </div>
              <Select value={i18n.language} onValueChange={(val) => i18n.changeLanguage(val)}>
                <SelectTrigger className="w-28 sm:w-32 shrink-0 bg-white/5 border-white/15 text-white rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-slate-900 border-slate-800 text-white">
                  <SelectItem value="en">English</SelectItem>
                  <SelectItem value="bn">বাংলা</SelectItem>
                  <SelectItem value="hi">हिन्दी</SelectItem>
                  <SelectItem value="ne">नेपाली</SelectItem>
                  <SelectItem value="ur">اردو</SelectItem>
                  <SelectItem value="ta">தமிழ்</SelectItem>
                  <SelectItem value="vi">Tiếng Việt</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="h-px bg-white/5" />

            {/* Appearance */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-xl bg-slate-500/15 border border-white/10 flex items-center justify-center text-slate-300">
                  <Moon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-white leading-snug">{t('appearance')}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{t('appearance_desc')}</p>
                </div>
              </div>
              <Badge
                variant="outline"
                className="border-white/15 bg-white/5 text-slate-300 whitespace-nowrap shrink-0"
              >
                {t('dark_only')}
              </Badge>
            </div>
          </CardContent>
        </Card>

        {/* Logout All Devices Button */}
        <div className="pt-2">
          <Button
            type="button"
            variant="ghost"
            disabled={signingOutAll}
            className="w-full h-14 rounded-2xl border border-red-500/25 bg-red-500/5 text-red-400 hover:bg-red-500/15 hover:text-red-300 font-bold"
            onClick={handleLogoutAllDevices}
          >
            {signingOutAll ? (
              <Loader2 className="w-5 h-5 mr-2 animate-spin" />
            ) : (
              <LogOut className="w-5 h-5 mr-2" />
            )}
            {t('logout_all_devices')}
          </Button>
        </div>
      </div>

      {/* 2FA Setup Modal */}
      <Dialog
        open={showTwoFactorModal}
        onOpenChange={(open) => {
          if (!open) {
            cleanupUnverifiedEnrollment();
          }
          setShowTwoFactorModal(open);
        }}
      >
        <DialogContent className="bg-slate-950 border border-white/10 text-white rounded-3xl max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              টু-ফ্যাক্টর অথেনটিকেশন সেটআপ
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              Google Authenticator বা Authy অ্যাপ দিয়ে আপনার অ্যাকাউন্ট সুরক্ষিত করুন।
            </DialogDescription>
          </DialogHeader>

          {twoFactorStep === 'loading' && (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-300 text-sm">
              <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
              <p>নিরাপত্তা কী তৈরি হচ্ছে...</p>
            </div>
          )}

          {twoFactorStep === 'qr' && (
            <form onSubmit={handleVerifyTwoFactorCode} className="space-y-4">
              <div className="flex flex-col items-center gap-3 bg-white/[0.03] border border-white/10 rounded-2xl p-4">
                <div className="bg-white p-3 rounded-2xl shadow-lg">
                  <img
                    src={qrCodeUrl}
                    alt="2FA QR Code"
                    className="w-44 h-44 object-contain"
                  />
                </div>
                <p className="text-xs text-slate-400 text-center">
                  আপনার অথেনটিকেটর অ্যাপে QR কোডটি স্ক্যান করুন অথবা নিচের কী কপি করে যোগ করুন।
                </p>
                {totpSecret && (
                  <div className="w-full flex items-center gap-2 bg-slate-900 border border-white/10 rounded-xl px-3 py-2">
                    <KeyRound className="w-4 h-4 text-emerald-400 shrink-0" />
                    <code className="text-xs font-mono text-slate-200 truncate flex-1 select-all">
                      {totpSecret}
                    </code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={handleCopySecret}
                      className="h-7 w-7 text-slate-300 hover:text-white shrink-0"
                    >
                      {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="totpCode">৬ সংখ্যার ভেরিফিকেশন কোড</Label>
                <Input
                  id="totpCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  className="bg-white/5 border-white/15 h-12 text-center text-lg font-mono tracking-[0.4em] text-white"
                />
              </div>

              {twoFactorError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{twoFactorError}</span>
                </div>
              )}

              <DialogFooter className="gap-2 sm:gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="text-slate-400 hover:text-white"
                  onClick={() => {
                    cleanupUnverifiedEnrollment();
                    setShowTwoFactorModal(false);
                  }}
                >
                  বাতিল
                </Button>
                <Button
                  type="submit"
                  disabled={isVerifying2FA || totpCode.length !== 6}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                >
                  {isVerifying2FA && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  যাচাই ও চালু করুন
                </Button>
              </DialogFooter>
            </form>
          )}

          {twoFactorStep === 'unavailable' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 leading-relaxed flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <span>{twoFactorError}</span>
              </div>
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-1.5">
                <p className="text-sm font-bold text-white">অ্যাপ লগইন প্রোটেকশন</p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  এটি চালু থাকলে অন্য কোনো ডিভাইস থেকে লগইনের চেষ্টা করলে আপনার বর্তমান ডিভাইসে অনুমোদন চাইবে।
                </p>
              </div>
              <DialogFooter className="gap-2 sm:gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="text-slate-400 hover:text-white"
                  onClick={() => setShowTwoFactorModal(false)}
                >
                  বন্ধ করুন
                </Button>
                <Button
                  type="button"
                  disabled={isVerifying2FA}
                  onClick={handleEnableInAppProtection}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                >
                  {isVerifying2FA && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  প্রোটেকশন চালু করুন
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Disable 2FA Confirmation Modal */}
      <Dialog open={showDisable2FAModal} onOpenChange={setShowDisable2FAModal}>
        <DialogContent className="bg-slate-950 border border-white/10 text-white rounded-3xl max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-300">
              <AlertTriangle className="w-5 h-5" />
              2FA বন্ধ করবেন?
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              টু-ফ্যাক্টর অথেনটিকেশন বন্ধ করলে আপনার অ্যাকাউন্টের অতিরিক্ত নিরাপত্তা স্তর সরিয়ে দেওয়া হবে।
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              className="text-slate-300 hover:text-white"
              onClick={() => setShowDisable2FAModal(false)}
            >
              থাক, চালু রাখুন
            </Button>
            <Button
              type="button"
              disabled={isDisabling2FA}
              onClick={handleConfirmDisableTwoFactor}
              className="bg-red-600 hover:bg-red-500 text-white font-bold"
            >
              {isDisabling2FA && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              হ্যাঁ, বন্ধ করুন
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Device Management Modal */}
      <Dialog open={showDevicesModal} onOpenChange={setShowDevicesModal}>
        <DialogContent className="bg-slate-950 border border-white/10 text-white rounded-3xl max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between gap-2 pr-6">
              <DialogTitle className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-cyan-400" />
                ডিভাইস ম্যানেজমেন্ট
              </DialogTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={loadingDevices}
                onClick={fetchLoginRequests}
                className="h-8 w-8 text-slate-400 hover:text-white"
                title="রিফ্রেশ"
              >
                <RefreshCw className={cn('w-4 h-4', loadingDevices && 'animate-spin')} />
              </Button>
            </div>
            <DialogDescription className="text-slate-400">
              আপনার বর্তমান সেশন এবং লগইন অনুরোধগুলো এখান থেকে নিয়ন্ত্রণ করুন।
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            {/* Current Device */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                বর্তমান ডিভাইস
              </p>
              <div className="p-4 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 shrink-0 rounded-xl bg-cyan-500/20 flex items-center justify-center text-cyan-300">
                    {currentDevice.isMobile ? (
                      <Smartphone className="w-5 h-5" />
                    ) : (
                      <Laptop className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-white truncate">{currentDevice.label}</p>
                    <p className="text-xs text-slate-400 truncate">
                      সেশন: {localSessionId ? `#${localSessionId.slice(0, 6)}` : 'এই ডিভাইস'} •{' '}
                      {formatDateTime(profile?.lastActiveAt)}
                    </p>
                  </div>
                </div>
                <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0 whitespace-nowrap">
                  সক্রিয়
                </Badge>
              </div>
            </div>

            {/* Pending Login Requests */}
            {pendingRequests.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  অপেক্ষমাণ লগইন অনুরোধ ({pendingRequests.length})
                </p>
                <div className="space-y-2.5">
                  {pendingRequests.map((req) => {
                    const info = parseUserAgent(
                      req.device_info?.userAgent,
                      req.device_info?.platform
                    );
                    const isBusy = processingReqId === req.id;
                    return (
                      <div
                        key={req.id}
                        className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 space-y-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-white truncate">{info.label}</p>
                            <p className="text-xs text-slate-400">
                              {formatDateTime(req.created_at || req.device_info?.timestamp)}
                            </p>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleApproveRequest(req.id)}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                          >
                            <CheckCircle2 className="w-4 h-4 mr-1.5" />
                            অনুমোদন
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => handleRejectRequest(req.id)}
                            className="border-red-500/40 text-red-300 hover:bg-red-500/15"
                          >
                            <XCircle className="w-4 h-4 mr-1.5" />
                            বাতিল
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* All Detected & Recent Devices */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  সব লগইন ডিভাইস ({trackedDevices.filter((d) => !d.isCurrent).length})
                </p>
              </div>
              {loadingDevices && trackedDevices.length === 0 ? (
                <div className="py-6 flex items-center justify-center text-slate-400 text-xs gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  ডিভাইস তালিকা লোড হচ্ছে...
                </div>
              ) : trackedDevices.filter((d) => !d.isCurrent).length === 0 ? (
                <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 text-center text-xs text-slate-400">
                  এখনো অন্য কোনো ডিভাইস শনাক্ত হয়নি। অন্য ফোন বা ব্রাউজার থেকে লগইন করলে এখানে দেখা যাবে এবং লগআউট বা ব্লক করতে পারবেন।
                </div>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {trackedDevices
                    .filter((d) => !d.isCurrent)
                    .map((dev) => {
                      const isActive = dev.status === 'active';
                      const isBlocked = dev.status === 'blocked';
                      const isBusyLogout = deviceActionId === `${dev.deviceId}:logout`;
                      const isBusyBlock =
                        deviceActionId === `${dev.deviceId}:block` ||
                        deviceActionId === `${dev.deviceId}:unblock`;
                      const isBusyRemove = deviceActionId === `${dev.deviceId}:remove`;

                      return (
                        <div
                          key={dev.deviceId}
                          className={cn(
                            'p-3.5 rounded-2xl border space-y-3',
                            isBlocked
                              ? 'bg-red-500/10 border-red-500/25'
                              : isActive
                                ? 'bg-white/[0.04] border-emerald-500/25'
                                : 'bg-white/[0.02] border-white/10'
                          )}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={cn(
                                  'w-9 h-9 rounded-xl flex items-center justify-center shrink-0',
                                  isBlocked
                                    ? 'bg-red-500/20 text-red-300'
                                    : isActive
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'bg-white/5 text-slate-400'
                                )}
                              >
                                {dev.isMobile ? (
                                  <Smartphone className="w-4 h-4" />
                                ) : (
                                  <Laptop className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-white truncate">
                                  {dev.label}
                                </p>
                                <p className="text-[11px] text-slate-400 truncate">
                                  IP: {dev.ip || 'Unknown'} • {formatRelativeDeviceTime(dev.lastActiveAt)}
                                </p>
                              </div>
                            </div>
                            <Badge
                              variant="outline"
                              className={cn(
                                'text-[10px] shrink-0 whitespace-nowrap',
                                isBlocked
                                  ? 'border-red-500/35 bg-red-500/15 text-red-300'
                                  : isActive
                                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                    : 'border-white/15 bg-white/5 text-slate-400'
                              )}
                            >
                              {isBlocked ? 'ব্লকড' : isActive ? 'সক্রিয়' : 'লগআউট'}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {isActive && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={Boolean(deviceActionId)}
                                onClick={() => void handleDeviceAction(dev.deviceId, 'logout')}
                                className="h-8 flex-1 min-w-[100px] text-[11px] font-bold border-amber-500/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                              >
                                {isBusyLogout ? (
                                  <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                                ) : (
                                  <LogOut className="w-3.5 h-3.5 mr-1" />
                                )}
                                লগআউট
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={Boolean(deviceActionId)}
                              onClick={() =>
                                void handleDeviceAction(
                                  dev.deviceId,
                                  isBlocked ? 'unblock' : 'block'
                                )
                              }
                              className={cn(
                                'h-8 flex-1 min-w-[100px] text-[11px] font-bold',
                                isBlocked
                                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                                  : 'border-red-500/35 bg-red-500/10 text-red-200 hover:bg-red-500/20'
                              )}
                            >
                              {isBusyBlock ? (
                                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                              ) : isBlocked ? (
                                <ShieldOff className="w-3.5 h-3.5 mr-1" />
                              ) : (
                                <Ban className="w-3.5 h-3.5 mr-1" />
                              )}
                              {isBlocked ? 'আনব্লক' : 'ব্লক'}
                            </Button>
                            {!isActive && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                disabled={Boolean(deviceActionId)}
                                onClick={() => void handleDeviceAction(dev.deviceId, 'remove')}
                                className="h-8 w-8 text-slate-400 hover:text-red-300 hover:bg-red-500/10 shrink-0"
                                title="তালিকা থেকে মুছুন"
                              >
                                {isBusyRemove ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            <div className="h-px bg-white/5" />

            {/* Session Actions */}
            <div className="grid gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={signingOutOthers}
                onClick={handleSignOutOtherDevices}
                className="w-full h-11 rounded-xl border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 font-semibold"
              >
                {signingOutOthers && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                অন্য ডিভাইস থেকে লগআউট করুন
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={signingOutAll}
                onClick={handleLogoutAllDevices}
                className="w-full h-11 rounded-xl border border-red-500/25 text-red-400 hover:bg-red-500/10 font-semibold"
              >
                {signingOutAll ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <LogOut className="w-4 h-4 mr-2" />
                )}
                সব ডিভাইস থেকে লগআউট
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Password Change Modal */}
      <Dialog
        open={showPasswordModal}
        onOpenChange={(open) => {
          setShowPasswordModal(open);
          if (!open) {
            setPasswordError(null);
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
          }
        }}
      >
        <DialogContent className="bg-slate-950 border border-white/10 text-white rounded-3xl max-w-md">
          <DialogHeader>
            <DialogTitle>{t('update_password') || 'পাসওয়ার্ড পরিবর্তন'}</DialogTitle>
            <DialogDescription className="text-slate-400">
              {isOAuthOnly
                ? 'এই অ্যাকাউন্টটি Google Sign-In দিয়ে যুক্ত।'
                : 'বর্তমান পাসওয়ার্ড যাচাই করে নতুন পাসওয়ার্ড সেট করুন।'}
            </DialogDescription>
          </DialogHeader>

          {isOAuthOnly ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-200 leading-relaxed">
                আপনি Google অ্যাকাউন্ট দিয়ে লগইন করেছেন, তাই এখানে আলাদা পাসওয়ার্ড পরিবর্তন করার প্রয়োজন নেই। Google অ্যাকাউন্টের সিকিউরিটি সেটিংস থেকে পাসওয়ার্ড পরিচালনা করুন।
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  onClick={() => setShowPasswordModal(false)}
                  className="w-full bg-white/10 hover:bg-white/20 text-white"
                >
                  ঠিক আছে
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleUpdatePassword} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="currentPassword">
                  {t('current_password') || 'বর্তমান পাসওয়ার্ড'}
                </Label>
                <div className="relative">
                  <Input
                    id="currentPassword"
                    type={showCurrentPwd ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    className="bg-white/5 border-white/15 pr-10 h-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    {showCurrentPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="newPassword">{t('new_password') || 'নতুন পাসওয়ার্ড'}</Label>
                <div className="relative">
                  <Input
                    id="newPassword"
                    type={showNewPwd ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    minLength={6}
                    className="bg-white/5 border-white/15 pr-10 h-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    {showNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirmPassword">
                  {t('confirm_password') || 'নতুন পাসওয়ার্ড নিশ্চিত করুন'}
                </Label>
                <div className="relative">
                  <Input
                    id="confirmPassword"
                    type={showConfirmPwd ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    minLength={6}
                    className="bg-white/5 border-white/15 pr-10 h-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    {showConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {passwordError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{passwordError}</span>
                </div>
              )}

              <DialogFooter>
                <Button
                  type="submit"
                  disabled={isUpdatingPassword}
                  className="w-full h-11 bg-brand-blue hover:bg-blue-500 text-white font-bold"
                >
                  {isUpdatingPassword && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  {isUpdatingPassword
                    ? t('updating') || 'আপডেট হচ্ছে...'
                    : t('update_password') || 'পাসওয়ার্ড আপডেট করুন'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Payment Methods Modal */}
      <Dialog open={showPaymentModal} onOpenChange={setShowPaymentModal}>
        <DialogContent className="bg-slate-950 border border-white/10 text-white rounded-3xl max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('payment_methods')}</DialogTitle>
            <DialogDescription className="text-slate-400">
              {t('payment_methods_desc')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            <div className="space-y-3">
              {profile?.paymentMethods?.map((method: any) => (
                <div
                  key={method.id}
                  className="p-4 bg-white/5 rounded-2xl border border-white/10 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 shrink-0 bg-purple-500/15 rounded-lg flex items-center justify-center">
                      <CreditCard className="w-5 h-5 text-purple-400" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-sm truncate">{method.bankName}</p>
                        <Badge
                          variant="outline"
                          className="text-[10px] py-0 h-4 border-white/15 shrink-0 whitespace-nowrap"
                        >
                          {method.country || 'N/A'}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-400 truncate">{method.accountNumber}</p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-slate-400 hover:text-red-400 shrink-0"
                    onClick={() => removePaymentMethod(method.id)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
              {(!profile?.paymentMethods || profile.paymentMethods.length === 0) && (
                <p className="text-center text-xs text-slate-500 py-4 italic">
                  {t('no_payment_methods') || 'এখনো কোনো পেমেন্ট মাধ্যম যোগ করা হয়নি।'}
                </p>
              )}
            </div>

            <div className="h-px bg-white/5" />

            <form onSubmit={handleAddPaymentMethod} className="space-y-4">
              <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
                {t('add_new_method') || 'নতুন মাধ্যম যোগ করুন'}
              </p>

              <div className="space-y-2">
                <Label className="text-xs">{t('country') || 'দেশ'}</Label>
                <Select value={newCountry} onValueChange={setNewCountry}>
                  <SelectTrigger className="bg-white/5 border-white/15 h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-900 border-slate-800 text-white">
                    {countryOptions.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-xs">{t('bank_name') || 'ব্যাংক / ওয়ালেট নাম'}</Label>
                <Input
                  value={newBankName}
                  onChange={(e) => setNewBankName(e.target.value)}
                  placeholder="যেমন: Al Rajhi Bank / bKash / STC Pay"
                  className="bg-white/5 border-white/15 h-11"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs">{t('account_number')}</Label>
                <Input
                  value={newAccountNumber}
                  onChange={(e) => setNewAccountNumber(e.target.value)}
                  placeholder="1234567890"
                  className="bg-white/5 border-white/15 h-11"
                />
              </div>
              <Button
                type="submit"
                disabled={isAddingPayment}
                className="w-full h-11 bg-white/10 hover:bg-white/20 text-white font-semibold"
              >
                {isAddingPayment ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4 mr-2" />
                )}
                {t('add_method') || 'মাধ্যম যোগ করুন'}
              </Button>
            </form>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

