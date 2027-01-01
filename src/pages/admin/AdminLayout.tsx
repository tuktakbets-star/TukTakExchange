import React, { useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import { 
  LayoutDashboard, 
  Wallet, 
  Send, 
  ArrowUpRight, 
  Zap, 
  Users, 
  TrendingUp, 
  Bell, 
  MessageSquare, 
  AlertTriangle,
  LogOut,
  Menu,
  X,
  Search,
  ChevronRight,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  History,
  BellRing,
  Globe,
  Activity,
  Sparkles,
  Settings as SettingsIcon
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabaseService, select, where, orderBy, limit } from '../../lib/supabaseService';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { useUsdRates } from '@/hooks/useUsdRates';
import SupportRingOverlay from '@/components/SupportRingOverlay';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { bindAudioUnlockOnce } from '@/lib/ringtone';
import { getPhoneNotificationPermission, requestPhoneNotificationPermission } from '@/lib/phoneAlerts';
import {
  getOrderCreatedMs,
  mapOrderServiceType,
  triggerIncomingOrderAlert,
  triggerUnclaimedOrderReminder,
} from '@/lib/orderAlerts';
import { toast } from 'sonner';
import { AdminGuardianProvider, useAdminGuardian } from '@/components/AdminGuardianMonitor';
import { GuardianAiAssistant } from '@/components/GuardianAiAssistant';

function GuardianStatusPill({ onClick }: { onClick: () => void }) {
  const { overallStatus, checks, alerts } = useAdminGuardian();
  const issueCount = checks.filter((c) => c.status !== 'healthy').length;
  const unreadCount = alerts.filter((a) => !a.acknowledged).length;
  const badgeCount = unreadCount || issueCount;

  if (overallStatus === 'critical') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="flex items-center gap-2 px-4 py-2 bg-red-500/20 hover:bg-red-500/30 border border-red-500/60 rounded-2xl transition animate-pulse"
        title="জরুরি সমস্যা শনাক্ত হয়েছে — Guardian খুলুন"
      >
        <div className="w-2.5 h-2.5 bg-red-500 rounded-full" />
        <span className="text-[10px] font-black text-red-300 uppercase tracking-widest">
          CRITICAL{badgeCount > 0 ? ` (${badgeCount})` : '!'}
        </span>
      </button>
    );
  }

  if (overallStatus === 'warning') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="flex items-center gap-2 px-4 py-2 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 rounded-2xl transition"
        title="সতর্কতা আছে — Guardian খুলুন"
      >
        <div className="w-2 h-2 bg-amber-400 rounded-full animate-pulse" />
        <span className="text-[10px] font-black text-amber-300 uppercase tracking-widest">
          {badgeCount > 0 ? `${badgeCount} Warning` : 'Warning'}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-emerald-500/10 border border-white/10 hover:border-emerald-500/30 rounded-2xl transition"
      title="Guardian মনিটর খুলুন"
    >
      <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
        System Online
      </span>
    </button>
  );
}

function GuardianMobileButton({ onClick }: { onClick: () => void }) {
  const { overallStatus, checks, alerts } = useAdminGuardian();
  const issueCount = checks.filter((c) => c.status !== 'healthy').length;
  const unreadCount = alerts.filter((a) => !a.acknowledged).length;
  const count = unreadCount || issueCount;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'relative h-9 w-9 rounded-xl flex items-center justify-center border transition shrink-0',
        overallStatus === 'critical'
          ? 'bg-red-500/25 border-red-500/60 text-red-300 animate-pulse'
          : overallStatus === 'warning'
            ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
            : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
      )}
      aria-label="Guardian Assistant"
      title="Guardian Assistant"
    >
      <Activity className="w-4 h-4" />
      {count > 0 && (
        <span
          className={cn(
            'absolute -top-1 -right-1 min-w-[16px] h-4 px-1 text-white text-[9px] font-black rounded-full flex items-center justify-center',
            overallStatus === 'critical' ? 'bg-red-500' : 'bg-amber-500'
          )}
        >
          {count > 9 ? '9+' : count}
        </span>
      )}
    </button>
  );
}

function GuardianSidebarItem({
  isActive,
  onNavigate,
}: {
  isActive: boolean;
  onNavigate: () => void;
}) {
  const { overallStatus, checks, alerts } = useAdminGuardian();
  const issueCount = checks.filter((c) => c.status !== 'healthy').length;
  const unreadCount = alerts.filter((a) => !a.acknowledged).length;
  const badge = unreadCount || issueCount;

  const iconColor =
    isActive
      ? 'text-white'
      : overallStatus === 'critical'
        ? 'text-red-400 animate-pulse'
        : overallStatus === 'warning'
          ? 'text-amber-400'
          : 'text-emerald-400';

  const badgeBg =
    overallStatus === 'critical'
      ? 'bg-red-500 animate-pulse'
      : overallStatus === 'warning'
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  return (
    <Link
      to="/admin-dashboard/guardian"
      onClick={onNavigate}
      className={cn(
        'flex items-center justify-between px-4 py-3.5 rounded-2xl transition-all group',
        isActive
          ? 'bg-red-600 text-white shadow-lg shadow-red-600/20'
          : overallStatus === 'critical'
            ? 'bg-red-500/10 text-red-200 border border-red-500/30 hover:bg-red-500/20'
            : 'text-slate-400 hover:bg-white/5 hover:text-white'
      )}
    >
      <div className="flex items-center gap-4">
        <Activity className={cn('w-5 h-5 shrink-0', iconColor)} />
        <span className="font-bold text-sm tracking-tight">Guardian</span>
      </div>
      {badge > 0 ? (
        <span className={cn('px-2 py-0.5 text-white text-[10px] font-black rounded-full', badgeBg)}>
          {badge > 9 ? '9+' : badge}
        </span>
      ) : (
        isActive && <ChevronRight className="w-4 h-4 opacity-50" />
      )}
    </Link>
  );
}

function GuardianFloatingAssistant({ hidden }: { hidden: boolean }) {
  const { overallStatus } = useAdminGuardian();
  const [open, setOpen] = useState(false);

  if (hidden && !open) return null;

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn(
            'fixed bottom-5 right-5 z-[70] h-14 px-4 rounded-full shadow-2xl border flex items-center gap-2 font-bold text-xs text-white transition hover:scale-105 active:scale-95',
            overallStatus === 'critical'
              ? 'bg-red-600 border-red-400/70 shadow-red-600/40 animate-pulse'
              : 'bg-gradient-to-r from-indigo-600 to-cyan-600 border-cyan-400/40 shadow-indigo-600/40'
          )}
          title="Guardian AI-এর সাথে লাইভ কথা বলুন"
        >
          <Sparkles className="w-4 h-4" />
          <span className="hidden sm:inline">Guardian AI</span>
        </button>
      )}

      <AnimatePresence>
        {open && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[80]"
            />
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              transition={{ type: 'spring', damping: 24, stiffness: 260 }}
              className="fixed bottom-0 right-0 sm:bottom-5 sm:right-5 z-[85] w-full sm:w-[430px] h-[82vh] sm:h-[620px] sm:max-h-[85vh] bg-slate-950 border border-indigo-500/35 sm:rounded-3xl rounded-t-3xl overflow-hidden shadow-2xl flex flex-col"
            >
              <div className="flex-1 min-h-0">
                <GuardianAiAssistant
                  compact
                  onNavigateDone={() => setOpen(false)}
                  onClose={() => setOpen(false)}
                />
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

export default function AdminLayout() {
  const { t } = useTranslation();
  const { profile, isAdmin, logout } = useAuth();
  const { convert } = useUsdRates();
  const location = useLocation();
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [pendingKYCCount, setPendingKYCCount] = useState(0);
  const [pendingCounts, setPendingCounts] = useState<Record<string, number>>({});
  const [totalPendingOrders, setTotalPendingOrders] = useState(0);
  const [adminWallets, setAdminWallets] = useState<any[]>([]);
  const [notifPerm, setNotifPerm] = useState<string>(() => getPhoneNotificationPermission());
  const seenOrderIdsRef = React.useRef<Set<string> | null>(null);
  const unassignedOrdersRef = React.useRef<any[]>([]);
  const lastRemindedMapRef = React.useRef<Record<string, number>>({});

  React.useEffect(() => {
    bindAudioUnlockOnce();

    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.href = '/admin-manifest.webmanifest';
    }
    const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleIcon) {
      appleIcon.href = '/admin-apple-touch-icon.png';
    }
    const appTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (appTitle) {
      appTitle.content = 'TukTak Admin';
    }
    document.title = 'TukTak Admin';

    const processTransactions = (data: any[]) => {
      if (!Array.isArray(data)) return;
      const activeStatuses = new Set(['pending', 'accepted', 'processing', 'waiting_confirmation', 'mark_as_paid']);
      const counts: Record<string, number> = {};
      const currentPendingIds = new Set<string>();
      const newlyArrived: any[] = [];

      data.forEach((tx: any) => {
        const status = String(tx?.status || '').toLowerCase().trim();
        const key = mapOrderServiceType(tx?.type);
        if (activeStatuses.has(status)) {
          counts[key] = (counts[key] || 0) + 1;
        }
        if ((status === 'pending' || status === 'waiting_payment_info') && tx?.id) {
          const txId = String(tx.id);
          currentPendingIds.add(txId);
          if (seenOrderIdsRef.current && !seenOrderIdsRef.current.has(txId)) {
            newlyArrived.push(tx);
          }
        }
      });

      if (seenOrderIdsRef.current === null) {
        seenOrderIdsRef.current = currentPendingIds;
      } else {
        newlyArrived.slice(0, 3).forEach((order) => {
          triggerIncomingOrderAlert({
            order,
            role: 'admin',
            onOpen: (targetPath) => navigate(targetPath),
          });
        });
        currentPendingIds.forEach((id) => seenOrderIdsRef.current!.add(id));
      }

      const currentUnassignedIds = new Set<string>();
      unassignedOrdersRef.current = data.filter((tx: any) => {
        const status = String(tx?.status || '').toLowerCase().trim();
        const saId = tx?.assigned_sub_admin_id || tx?.assignedSubAdminId;
        const isUnclaimed = (status === 'pending' || status === 'waiting_payment_info') && !saId && Boolean(tx?.id);
        if (isUnclaimed) currentUnassignedIds.add(String(tx.id));
        return isUnclaimed;
      });
      Object.keys(lastRemindedMapRef.current).forEach((id) => {
        if (!currentUnassignedIds.has(id)) {
          delete lastRemindedMapRef.current[id];
        }
      });

      setPendingCounts(counts);
      setTotalPendingOrders(currentPendingIds.size);
    };

    const REMINDER_INTERVAL_MS = 5 * 60 * 1000;
    const MAX_REMINDER_AGE_MS = 24 * 60 * 60 * 1000;
    let lastTelegramPing = 0;

    const checkUnclaimedReminders = () => {
      const now = Date.now();
      let sentMobile = 0;

      for (const order of unassignedOrdersRef.current) {
        if (!order?.id || sentMobile >= 2) continue;
        const idStr = String(order.id);
        const createdMs = getOrderCreatedMs(order);
        if (!createdMs) continue;
        const ageMs = now - createdMs;
        if (ageMs < REMINDER_INTERVAL_MS || ageMs > MAX_REMINDER_AGE_MS) continue;
        const lastReminded = lastRemindedMapRef.current[idStr] || 0;
        if (now - lastReminded >= REMINDER_INTERVAL_MS) {
          lastRemindedMapRef.current[idStr] = now;
          sentMobile += 1;
          triggerUnclaimedOrderReminder({
            order,
            role: 'admin',
            waitingMinutes: Math.floor(ageMs / 60000),
            onOpen: (targetPath) => navigate(targetPath),
          });
        }
      }

      if (document.visibilityState === 'visible' && now - lastTelegramPing >= 60_000) {
        lastTelegramPing = now;
        void fetch('/api/telegram-remind', { method: 'POST' }).catch(() => {});
      }
    };

    const remindInterval = window.setInterval(checkUnclaimedReminders, 30_000);

    let kycUsersMap: Record<string, string> = {};
    let kycRowsCache: any[] = [];
    const recomputeKycBadge = () => {
      const hasUsers = Object.keys(kycUsersMap).length > 0;
      const realPending = kycRowsCache.filter((k: any) => {
        const st = String(k.status || '').toLowerCase();
        if (st !== 'pending' && st !== 'submitted') return false;
        if (!hasUsers) return true;
        const userSt = kycUsersMap[String(k.uid || '')];
        if (!userSt) return false;
        return userSt !== 'verified' && userSt !== 'rejected';
      }).length;
      setPendingKYCCount(realPending);
    };

    const unsubUsersKyc = supabaseService.subscribeToCollection('users', [select('uid, kyc_status')], (data) => {
      const next: Record<string, string> = {};
      (data || []).forEach((u: any) => {
        if (u?.uid) next[String(u.uid)] = String(u.kyc_status || 'none').toLowerCase();
      });
      kycUsersMap = next;
      recomputeKycBadge();
    });

    const unsubKYC = supabaseService.subscribeToCollection('kyc_submissions', [select('id, uid, status')], (data) => {
      kycRowsCache = Array.isArray(data) ? data : [];
      recomputeKycBadge();
    });

    const txConstraints = [orderBy('created_at', 'desc'), limit(60)];
    const unsubTX = supabaseService.subscribeToCollection('transactions', txConstraints, processTransactions);

    let unsubWallets: any = null;
    if (profile?.uid) {
      unsubWallets = supabaseService.subscribeToCollection('wallets', [where('uid', '==', profile.uid)], (data) => {
        setAdminWallets(data || []);
      });
    }

    return () => {
      window.clearInterval(remindInterval);
      unsubUsersKyc();
      unsubKYC();
      unsubTX();
      if (unsubWallets) unsubWallets();
    };
  }, [profile?.uid, navigate]);

  const handleEnableAdminAlerts = async () => {
    const res = await requestPhoneNotificationPermission();
    setNotifPerm(res);
    if (res === 'granted') {
      toast.success('অ্যাডমিন অর্ডার নোটিফিকেশন চালু হয়েছে!');
    } else if (res === 'denied') {
      toast.error('ব্রাউজার সেটিংস থেকে Notification Allow করুন');
    }
  };

  const adminBalanceUsd = React.useMemo(() => {
    return adminWallets.reduce((acc, w) => acc + convert(Number(w.balance) || 0, w.currency || 'USD', 'USD'), 0);
  }, [adminWallets, convert]);

  const pendingDepositsCount = (pendingCounts['add_money'] || 0) + (pendingCounts['cash_in'] || 0);
  const pendingTotalAlerts = totalPendingOrders + pendingKYCCount;

  const menuItems = [
    { id: 'dashboard', label: t('dashboard'), icon: LayoutDashboard, path: '/admin-dashboard' },
    { id: 'deposits', label: t('deposits'), icon: Wallet, path: '/admin-dashboard/deposits', badge: pendingDepositsCount > 0 ? pendingDepositsCount : null },
    { id: 'send-money', label: t('sendMoney'), icon: Send, path: '/admin-dashboard/send-money', badge: pendingCounts['send_money'] > 0 ? pendingCounts['send_money'] : null },
    { id: 'exchange', label: 'Exchanges', icon: RefreshCw, path: '/admin-dashboard/exchange', badge: pendingCounts['exchange'] > 0 ? pendingCounts['exchange'] : null },
    { id: 'withdraw', label: t('withdraw'), icon: ArrowUpRight, path: '/admin-dashboard/withdraw', badge: pendingCounts['withdraw'] > 0 ? pendingCounts['withdraw'] : null },
    { id: 'recharge', label: t('recharge'), icon: Zap, path: '/admin-dashboard/recharge', badge: pendingCounts['recharge'] > 0 ? pendingCounts['recharge'] : null },
    { id: 'sub-admins', label: 'Sub Admins', icon: ShieldCheck, path: '/admin-dashboard/sub-admins' },
    { id: 'sub-admin-logs', label: 'Operator Logs', icon: History, path: '/admin-dashboard/sub-admin-logs' },
    { id: 'users', label: t('users'), icon: Users, path: '/admin-dashboard/users', badge: pendingKYCCount > 0 ? pendingKYCCount : null },
    { id: 'visitors', label: 'Visitors', icon: Globe, path: '/admin-dashboard/visitors' },
    { id: 'rates', label: t('rates'), icon: TrendingUp, path: '/admin-dashboard/rates' },
    { id: 'notifications', label: t('notifications'), icon: Bell, path: '/admin-dashboard/notifications', badge: totalPendingOrders > 0 ? totalPendingOrders : null },
    { id: 'messages', label: t('messages'), icon: MessageSquare, path: '/admin-dashboard/messages' },
    { id: 'disputes', label: t('disputes'), icon: AlertTriangle, path: '/admin-dashboard/disputes', color: 'text-red-500' },
    { id: 'security', label: 'Security & Vault', icon: ShieldAlert, path: '/admin-dashboard/security', color: 'text-amber-400' },
    { id: 'settings', label: t('settings'), icon: SettingsIcon, path: '/admin-dashboard/settings' },
  ];

  if (!isAdmin) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">Access Denied</div>;
  }

  return (
    <AdminGuardianProvider>
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col lg:flex-row h-screen overflow-hidden">
      {/* Mobile Top Bar */}
      <header className="lg:hidden h-16 bg-slate-900 border-b border-white/5 px-4 flex items-center justify-between z-50 shrink-0">
        <div className="flex items-center gap-3">
          <Button 
            variant="ghost" 
            size="icon" 
            className="text-slate-400"
            onClick={() => setIsSidebarOpen(true)}
          >
            <Menu className="w-6 h-6" />
          </Button>
          <span className="font-display font-bold text-lg tracking-tight">Tuktak Admin</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex flex-col items-end mr-1 max-w-[110px]">
            <span className="text-[8px] font-black text-slate-500 uppercase tracking-widest leading-none mb-0.5">Balance</span>
            <span className="text-xs font-black text-red-500 truncate max-w-full tabular-nums">{adminBalanceUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC</span>
          </div>
          <PWAInstallButton
            label="App"
            compact
            alwaysShowGuide
            guideAppName="TukTak Admin"
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold px-2.5 py-1.5 text-[11px] transition shadow-lg shadow-red-600/20 whitespace-nowrap"
          />
          <GuardianMobileButton onClick={() => navigate('/admin-dashboard/guardian')} />
          <Button variant="ghost" size="icon" className="relative text-slate-400 h-9 w-9" onClick={() => navigate('/admin-dashboard/notifications')}>
            <Bell className="w-5 h-5" />
            {pendingTotalAlerts > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-red-500 text-white text-[9px] font-black rounded-full flex items-center justify-center">
                {pendingTotalAlerts > 9 ? '9+' : pendingTotalAlerts}
              </span>
            )}
          </Button>
          <div className="w-8 h-8 rounded-full bg-slate-800 border border-white/10 flex items-center justify-center text-xs font-bold text-red-500 shrink-0" onClick={() => navigate('/admin-dashboard/settings')}>
            {profile?.displayName?.[0] || 'A'}
          </div>
        </div>
      </header>

      {/* Sidebar Overlay and Side Nav */}
      <AnimatePresence>
        {isSidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsSidebarOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[55] lg:hidden"
            />
            <motion.aside 
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed lg:static inset-y-0 left-0 z-[60] w-72 bg-slate-900 border-r border-white/5 flex flex-col h-full"
            >
              <div className="p-6 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-gradient-to-br from-red-600 to-orange-600 rounded-xl flex items-center justify-center shadow-lg shadow-red-600/20">
                    <span className="font-display font-bold text-xl">T</span>
                  </div>
                  <span className="font-display font-bold text-xl tracking-tight">{t('adminPortal')}</span>
                </div>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="text-slate-400 hover:text-white lg:hidden"
                  onClick={() => setIsSidebarOpen(false)}
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>

              <nav className="flex-1 px-4 py-4 space-y-1 overflow-y-auto custom-scrollbar">
                {menuItems.map((item) => {
                  const isActive = location.pathname === item.path;
                  return (
                    <React.Fragment key={item.id}>
                      <Link
                        to={item.path}
                        onClick={() => {
                          if (window.innerWidth < 1024) setIsSidebarOpen(false);
                        }}
                        className={cn(
                          "flex items-center justify-between px-4 py-3.5 rounded-2xl transition-all group",
                          isActive 
                            ? "bg-red-600 text-white shadow-lg shadow-red-600/20" 
                            : "text-slate-400 hover:bg-white/5 hover:text-white"
                        )}
                      >
                        <div className="flex items-center gap-4">
                          <item.icon className={cn("w-5 h-5 shrink-0", isActive ? "text-white" : "group-hover:text-red-500", item.color)} />
                          <span className="font-bold text-sm tracking-tight">{item.label}</span>
                        </div>
                        {item.badge && (
                          <span className="px-2 py-0.5 bg-red-500 text-white text-[10px] font-black rounded-full">
                            {item.badge}
                          </span>
                        )}
                        {!item.badge && isActive && <ChevronRight className="w-4 h-4 opacity-50" />}
                      </Link>
                      {item.id === 'dashboard' && (
                        <GuardianSidebarItem
                          isActive={location.pathname === '/admin-dashboard/guardian'}
                          onNavigate={() => {
                            if (window.innerWidth < 1024) setIsSidebarOpen(false);
                          }}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </nav>

              <div className="p-4 border-t border-white/5 space-y-2.5">
                <PWAInstallButton
                  label="Admin App ইনস্টল করুন"
                  alwaysShowGuide
                  guideAppName="TukTak Admin"
                  className="w-full py-2.5 px-3 rounded-2xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/35 text-red-300 text-xs font-bold inline-flex items-center justify-center gap-2 transition"
                />
                <Button 
                  variant="ghost" 
                  className="w-full justify-start text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-2xl h-12"
                  onClick={() => {
                    logout();
                    navigate('/overview');
                  }}
                >
                  <LogOut className="w-4 h-4 mr-3" />
                  <span className="font-bold">{t('logout')}</span>
                </Button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 transition-all duration-300 relative overflow-hidden bg-slate-950">
        {/* Desktop Header */}
        <header className="hidden lg:flex h-20 items-center justify-between px-10 border-b border-white/5 bg-slate-900/50 backdrop-blur-xl shrink-0">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" className="text-slate-400 hover:text-white" onClick={() => setIsSidebarOpen(!isSidebarOpen)}>
               <Menu className="w-5 h-5" />
            </Button>
            <div className="relative group w-96">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 group-focus-within:text-red-500 transition-colors" />
              <Input 
                placeholder={t('search_placeholder', 'Search everything...')} 
                className="pl-11 bg-white/5 border-white/10 h-11 rounded-2xl focus:ring-red-500/20 focus:border-red-500/50 transition-all" 
              />
            </div>
          </div>
          
          <div className="flex items-center gap-4">
            <PWAInstallButton
              label="Admin App ইনস্টল"
              compact
              alwaysShowGuide
              guideAppName="TukTak Admin"
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold px-3.5 py-2 text-xs transition shadow-lg shadow-red-600/20 whitespace-nowrap"
            />
            <GuardianStatusPill onClick={() => navigate('/admin-dashboard/guardian')} />
            
            <div className="flex items-center gap-4">
              <div className="text-right">
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest leading-none mb-1">Wallet Balance</p>
                <p className="text-lg font-black text-red-500 leading-none">{adminBalanceUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC</p>
              </div>
              <div className="h-8 w-[1px] bg-white/10 mx-2" />
              {notifPerm !== 'granted' && (
                <button
                  type="button"
                  onClick={() => void handleEnableAdminAlerts()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 font-bold px-3 py-2 text-xs hover:bg-amber-500/25 transition whitespace-nowrap"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>অ্যালার্ট চালু</span>
                </button>
              )}
              <Button 
                variant="ghost" 
                size="icon" 
                className="relative text-slate-400 hover:text-white hover:bg-white/5 rounded-xl h-11 w-11"
                onClick={() => navigate('/admin-dashboard/notifications')}
              >
                <Bell className="w-5 h-5" />
                {pendingTotalAlerts > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center border-2 border-slate-950">
                    {pendingTotalAlerts > 9 ? '9+' : pendingTotalAlerts}
                  </span>
                )}
              </Button>
              <Button 
                variant="ghost" 
                size="icon" 
                className="text-slate-400 hover:text-white hover:bg-white/5 rounded-xl h-11 w-11"
                onClick={() => navigate('/admin-dashboard/settings')}
              >
                <SettingsIcon className="w-5 h-5" />
              </Button>
              <div className="h-8 w-[1px] bg-white/10" />
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-sm font-bold text-white leading-none mb-1">{profile?.displayName || 'Admin'}</p>
                  <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest leading-none">{t('superAdmin')}</p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-red-600 to-orange-600 p-[1px]">
                  <div className="w-full h-full bg-slate-900 rounded-[11px] flex items-center justify-center">
                    <span className="font-bold text-red-500">{profile?.displayName?.[0] || 'A'}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Content with constrained width for readability */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-10">
          <div className="max-w-7xl mx-auto">
            <Outlet />
          </div>
        </div>
      </main>

      <GuardianFloatingAssistant hidden={location.pathname === '/admin-dashboard/guardian'} />
      <SupportRingOverlay viewerRole="admin" />
    </div>
    </AdminGuardianProvider>
  );
}
