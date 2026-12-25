import React, { useState, useEffect } from 'react';
import { Outlet, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  LayoutDashboard, 
  ClipboardList, 
  MessageSquare, 
  History, 
  Wallet, 
  UserCircle, 
  LogOut, 
  Menu, 
  X,
  BadgeDollarSign,
  ChevronRight,
  Bell,
  Search,
  MessageCircle,
  BellRing,
  Power,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { supabaseService, where, orderBy, limit } from '@/lib/supabaseService';
import { convertViaUsd, DEFAULT_USD_RATES, formatCurrencyAmount } from '@/lib/currencyConfig';
import SupportRingOverlay from '@/components/SupportRingOverlay';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { clearOperatorSession, hydrateOperatorSession } from '@/lib/operatorSession';
import {
  getPhoneNotificationPermission,
  requestPhoneNotificationPermission,
  showPhoneAlertNotification,
} from '@/lib/phoneAlerts';
import { bindAudioUnlockOnce } from '@/lib/ringtone';
import {
  getOrderCreatedMs,
  mapOrderServiceType,
  triggerIncomingOrderAlert,
  triggerUnclaimedOrderReminder,
} from '@/lib/orderAlerts';
import {
  getOrCreateDeviceId,
  heartbeatOperatorDevice,
  manageOperatorDevice,
} from '@/lib/deviceTracker';
import { onDeviceControlSignal } from '@/lib/liveBus';

export default function OperatorLayout() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [countsByType, setCountsByType] = useState<Record<string, number>>({});
  const [operator, setOperator] = useState<any>(null);
  const [ledgerBalance, setLedgerBalance] = useState<number | null>(null);
  const [expandedItems, setExpandedItems] = useState<string[]>(['/operator/orders']);
  const location = useLocation();
  const navigate = useNavigate();
  const hydrated = hydrateOperatorSession();
  const operatorSession = hydrated || JSON.parse(sessionStorage.getItem('operator_session') || '{}');
  const [notifPerm, setNotifPerm] = useState<string>(() => getPhoneNotificationPermission());
  const seenPendingOrderIdsRef = React.useRef<Set<string> | null>(null);
  const publicOrdersRef = React.useRef<any[]>([]);
  const lastRemindedMapRef = React.useRef<Record<string, number>>({});
  const operatorAllowedRef = React.useRef<string[]>([]);

  useEffect(() => {
    operatorAllowedRef.current = Array.isArray(operator?.allowedServices)
      ? operator.allowedServices
      : Array.isArray(operator?.allowed_services)
        ? operator.allowed_services
        : Array.isArray(operatorSession?.allowedServices)
          ? operatorSession.allowedServices
          : [];
  }, [operator, operatorSession?.allowedServices]);

  useEffect(() => {
    if (!operatorSession.id) return;
    bindAudioUnlockOnce();

    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.href = '/operator-manifest.webmanifest';
    }
    document.title = 'TukTak Operator';

    const myDeviceId = getOrCreateDeviceId();
    let cancelled = false;
    let hbInFlight = false;
    let kickingOut = false;

    const forceKickOut = (msg: string) => {
      if (kickingOut || cancelled) return;
      kickingOut = true;
      clearOperatorSession();
      toast.error(msg);
      window.location.replace('/overview');
    };

    // Real-time check & heartbeat for operator device session (kicks out instantaneously if revoked/blocked remotely)
    const runDeviceHeartbeat = async () => {
      if (cancelled || kickingOut || hbInFlight) return;
      if (!operatorSession.sessionToken) return;
      hbInFlight = true;
      try {
        const res = await heartbeatOperatorDevice(operatorSession.id, operatorSession.sessionToken);
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          const msg =
            res.data?.code === 'DEVICE_BLOCKED'
              ? 'এই ডিভাইসটি ব্লক করা হয়েছে।'
              : res.data?.error || 'অন্য ডিভাইস থেকে এই সেশনটি লগআউট করা হয়েছে।';
          forceKickOut(msg);
        }
      } finally {
        hbInFlight = false;
      }
    };

    void runDeviceHeartbeat();
    const unsubDeviceBus = onDeviceControlSignal((signal) => {
      if (signal.scope !== 'operator' || String(signal.ownerId) !== String(operatorSession.id)) return;
      const targetsMe =
        signal.action === 'logout_all' ||
        (signal.action === 'logout_others' && signal.actorDeviceId !== myDeviceId) ||
        signal.targetDeviceId === myDeviceId;
      if (targetsMe) {
        void runDeviceHeartbeat();
      }
    });

    const hbInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runDeviceHeartbeat();
      }
    }, 30_000);
    const onFocus = () => void runDeviceHeartbeat();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runDeviceHeartbeat();
      }
    };
    const onPageShow = () => void runDeviceHeartbeat();
    const onOnline = () => void runDeviceHeartbeat();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', onOnline);

    const unsub = supabaseService.subscribeToDocument('sub_admins', operatorSession.id, (data) => {
      if (data) {
        setOperator(data);
        if (data.status && data.status !== 'active') {
          forceKickOut('অ্যাকাউন্ট সাসপেন্ড করা হয়েছে।');
        }
      }
    });

    const unsubLedger = supabaseService.subscribeToCollection('sub_admin_wallet_transactions', [
      where('sub_admin_id', '==', operatorSession.id && !isNaN(Number(operatorSession.id)) ? Number(operatorSession.id) : operatorSession.id)
    ], (data) => {
      if (!Array.isArray(data) || data.length === 0) {
        setLedgerBalance(null);
        return;
      }
      const creditTypes = ['credit', 'deposit', 'refill', 'adjustment_add', 'bonus', 'commission'];
      const debitTypes = ['debit', 'withdraw', 'adjustment_sub', 'fee'];
      const fallbackCurr = String(operator?.balanceType || operator?.balance_type || 'USD').toUpperCase();
      const toTc = (amt: number, curr?: string | null) => {
        const code = String(curr || fallbackCurr || 'USD').toUpperCase();
        if (!code || code === 'USD' || code === 'TC' || code === 'USDT') return Number(amt || 0);
        return convertViaUsd(Number(amt || 0), code, 'USD', DEFAULT_USD_RATES);
      };
      const credit = data.filter(tx => creditTypes.includes(String(tx.type || '').toLowerCase())).reduce((acc, tx) => acc + toTc(Number(tx.amount || 0), tx.currency), 0);
      const debit = data.filter(tx => debitTypes.includes(String(tx.type || '').toLowerCase())).reduce((acc, tx) => acc + toTc(Number(tx.amount || 0), tx.currency), 0);
      setLedgerBalance(credit - debit);
    });

    const unsubNotifications = supabaseService.subscribeToCollection('notifications', [
      where('sub_admin_id', '==', operatorSession.id),
      where('read', '==', false)
    ], (data) => {
      setUnreadMessages(data.length);
    });

    const processOrders = (data: any[]) => {
      if (!Array.isArray(data)) return;
      const session = hydrateOperatorSession() || operatorSession;
      const allowed = operatorAllowedRef.current;

      const publicOrders = data.filter(o => {
        const s = (o.status || '').toLowerCase().trim();
        const saId = o.assigned_sub_admin_id || o.assignedSubAdminId;
        if ((s !== 'pending' && s !== 'waiting_payment_info') || saId) return false;
        const mapped = mapOrderServiceType(o.type);
        return !allowed.length || allowed.includes(mapped);
      });

      const myOrders = data.filter(o => {
        const s = (o.status || '').toLowerCase().trim();
        const saId = o.assigned_sub_admin_id || o.assignedSubAdminId;
        const isActiveStatus = ['accepted', 'processing', 'holding', 'waiting_confirmation', 'mark_as_paid', 'disputed', 'waiting_user_payment'].includes(s);
        return isActiveStatus && String(saId) === String(session.id);
      });

      const currentPendingIds = new Set<string>();
      const newlyArrived: any[] = [];
      publicOrders.forEach((o) => {
        if (!o?.id) return;
        const idStr = String(o.id);
        currentPendingIds.add(idStr);
        if (seenPendingOrderIdsRef.current && !seenPendingOrderIdsRef.current.has(idStr)) {
          newlyArrived.push(o);
        }
      });

      if (seenPendingOrderIdsRef.current === null) {
        seenPendingOrderIdsRef.current = currentPendingIds;
      } else {
        newlyArrived.slice(0, 3).forEach((order) => {
          triggerIncomingOrderAlert({
            order,
            role: 'operator',
            onOpen: (targetPath) => navigate(targetPath),
          });
        });
        currentPendingIds.forEach((id) => seenPendingOrderIdsRef.current!.add(id));
      }

      publicOrdersRef.current = publicOrders;

      // Prune reminder and seen timestamps for orders that were accepted or closed
      // so if a Withdraw/Exchange order is auto-released after 15m, operator apps alert again
      Object.keys(lastRemindedMapRef.current).forEach((id) => {
        if (!currentPendingIds.has(id)) {
          delete lastRemindedMapRef.current[id];
        }
      });
      if (seenPendingOrderIdsRef.current) {
        const seenSet = seenPendingOrderIdsRef.current;
        Array.from(seenSet).forEach((id) => {
          const idStr = String(id);
          if (!currentPendingIds.has(idStr)) {
            seenSet.delete(idStr);
          }
        });
      }

      const allActive = [...publicOrders, ...myOrders];
      setPendingOrdersCount(allActive.length);

      const counts: Record<string, number> = {};
      allActive.forEach(o => {
        const mappedType = mapOrderServiceType(o.type);
        if (mappedType) {
          counts[mappedType] = (counts[mappedType] || 0) + 1;
        }
      });
      setCountsByType(counts);
    };

    const REMINDER_INTERVAL_MS = 5 * 60 * 1000;
    const MAX_REMINDER_AGE_MS = 24 * 60 * 60 * 1000;
    let lastTelegramPing = 0;

    const checkUnclaimedReminders = () => {
      if (cancelled) return;
      const now = Date.now();
      let sentMobile = 0;

      for (const order of publicOrdersRef.current) {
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
            role: 'operator',
            waitingMinutes: Math.floor(ageMs / 60000),
            onOpen: (targetPath) => navigate(targetPath),
          });
        }
      }

      // Ping backend reminder/auto-release route every 60s when tab is active so 5-min alerts & 15-min Withdraw/Exchange auto-release run reliably
      if (document.visibilityState === 'visible' && now - lastTelegramPing >= 60_000) {
        lastTelegramPing = now;
        void fetch('/api/telegram-remind', { method: 'POST' }).catch(() => {});
      }
    };

    const remindInterval = window.setInterval(checkUnclaimedReminders, 30_000);

    const orderConstraints = [orderBy('created_at', 'desc'), limit(60)];
    const unsubOrders = supabaseService.subscribeToCollection('transactions', orderConstraints, processOrders);

    return () => {
      cancelled = true;
      window.clearInterval(hbInterval);
      window.clearInterval(remindInterval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', onOnline);
      unsubDeviceBus();
      unsub();
      unsubLedger();
      unsubNotifications();
      unsubOrders();
    };
  }, [operatorSession.id, operatorSession.sessionToken, navigate]);

  const allowedServices = operator?.allowedServices || [];

  const menuItems = [
    { icon: LayoutDashboard, label: 'Dashboard', path: '/operator/dashboard' },
    { 
      icon: ClipboardList, 
      label: 'Orders', 
      path: '/operator/orders', 
      badge: pendingOrdersCount,
      subItems: [
        { label: 'Add Money', path: '/operator/orders/add-money', serviceId: 'add_money', badge: countsByType['add_money'] },
        { label: 'Cash In', path: '/operator/orders/cash-in', serviceId: 'cash_in', badge: countsByType['cash_in'] },
        { label: 'Exchange', path: '/operator/orders/exchange', serviceId: 'exchange', badge: countsByType['exchange'] },
        { label: 'Withdraw', path: '/operator/orders/withdraw', serviceId: 'withdraw', badge: countsByType['withdraw'] },
        { label: 'Recharge', path: '/operator/orders/recharge', serviceId: 'recharge', badge: countsByType['recharge'] },
      ].filter(sub => !allowedServices.length || allowedServices.includes(sub.serviceId))
    },
    { icon: MessageSquare, label: 'Messages', path: '/operator/messages', badge: unreadMessages },
    { icon: History, label: 'My History', path: '/operator/history' },
    { icon: Wallet, label: 'My Wallet', path: '/operator/wallet' },
    { icon: UserCircle, label: 'My Profile', path: '/operator/profile' },
  ].filter(item => {
    // If it has subItems and all are filtered out, hide the main item
    if (item.subItems && item.subItems.length === 0) return false;
    return true;
  });

  const isOperatorOnline = operator?.is_online ?? operator?.isOnline ?? true;

  const handleToggleDuty = async () => {
    if (!operatorSession.id) return;
    const nextOnline = !isOperatorOnline;
    try {
      await supabaseService.updateDocument('sub_admins', operatorSession.id, {
        is_online: nextOnline,
        updated_at: new Date().toISOString(),
      });
      toast.success(nextOnline ? 'আপনি এখন On Duty (অনলাইন)' : 'আপনি এখন Offline');
    } catch {
      toast.error('ডাটা আপডেট করা যায়নি');
    }
  };

  const handleEnablePhoneAlerts = async () => {
    const res = await requestPhoneNotificationPermission();
    setNotifPerm(res);
    if (res === 'granted') {
      toast.success('ফোন নোটিফিকেশন ও রিং অ্যালার্ট চালু হয়েছে!');
      void showPhoneAlertNotification({
        title: 'TukTak Operator অ্যালার্ট চালু',
        body: 'এখন টেলিগ্রাম ছাড়াই নতুন রিং ও অর্ডার সরাসরি আপনার ফোনে আসবে।',
        tag: 'operator_alert_test',
        url: '/operator/dashboard',
        requireInteraction: false,
      });
    } else if (res === 'denied') {
      toast.error('ব্রাউজার সেটিংস থেকে Notification Allow করুন');
    }
  };

  const handleLogout = async () => {
    if (operatorSession?.id) {
      if (operatorSession.sessionToken) {
        await manageOperatorDevice(operatorSession.id, operatorSession.sessionToken, 'logout').catch(() => {});
      }
      try {
        await supabaseService.updateDocument('sub_admins', operatorSession.id, {
          is_online: false,
          updated_at: new Date().toISOString(),
        });
      } catch {}
    }
    clearOperatorSession();
    toast.success('Logged out successfully');
    navigate('/secure-operator-portal-742');
  };

  const isActive = (path: string) => {
    if (path === '/operator/dashboard') return location.pathname === path;
    return location.pathname === path || location.pathname.startsWith(path + '/');
  };

  const toggleExpand = (path: string) => {
    setExpandedItems(prev => 
      prev.includes(path) ? prev.filter(p => p !== path) : [...prev, path]
    );
  };

  const isExpanded = (path: string) => expandedItems.includes(path);
  const opCurrency = String(operator?.balanceType || operator?.balance_type || 'USD').toUpperCase();
  const rawOpBalance = operator?.walletBalance ?? operator?.wallet_balance ?? 0;
  const currentOpBalanceTc = ledgerBalance !== null
    ? ledgerBalance
    : (opCurrency === 'USD' || opCurrency === 'TC' || opCurrency === 'USDT'
      ? Number(rawOpBalance || 0)
      : convertViaUsd(Number(rawOpBalance || 0), opCurrency, 'USD', DEFAULT_USD_RATES));

  if (!operatorSession?.id) {
    return <Navigate to="/overview" replace />;
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white flex">
      {/* Sidebar - Desktop */}
      <aside className="hidden lg:flex w-72 flex-col fixed inset-y-0 left-0 bg-[#0d1117] border-r border-white/5 z-40">
        <div className="p-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-600/20">
              <BadgeDollarSign className="text-white w-6 h-6" />
            </div>
            <div className="flex flex-col">
              <span className="text-xl font-display font-black tracking-tighter cursor-pointer" onClick={() => navigate('/operator/dashboard')}>
                Tuktak<span className="text-blue-500">Ex</span>
              </span>
              <span className="text-[8px] font-bold text-slate-500 uppercase tracking-widest leading-none mt-1">
                Operator Panel
              </span>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-4 py-4 space-y-2 overflow-y-auto custom-scrollbar">
          {menuItems.map((item) => {
            const active = isActive(item.path);
            const expanded = isExpanded(item.path);

            return (
              <div key={item.path}>
                <div
                  onClick={() => {
                    if (item.subItems) {
                      toggleExpand(item.path);
                    } else {
                      navigate(item.path);
                    }
                  }}
                  className={cn(
                    "flex items-center justify-between px-4 py-3.5 rounded-2xl transition-all duration-300 group cursor-pointer",
                    active 
                      ? "bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-lg shadow-blue-600/20" 
                      : "text-slate-400 hover:bg-white/5 hover:text-white"
                  )}
                >
                    <div className="flex items-center gap-3">
                      <item.icon className={cn("w-5 h-5", active ? "text-white" : item.badge && item.badge > 0 ? "text-red-500 animate-pulse" : "text-slate-500 group-hover:text-blue-400")} />
                      <span className={cn("font-bold text-sm tracking-tight", (item.badge && item.badge > 0 && !active) ? "text-red-500" : "")}>{item.label}</span>
                    </div>
                        <div className="flex items-center gap-2">
                          {item.badge && item.badge > 0 && (
                            <div className="flex items-center gap-1.5 bg-red-700 border-2 border-white/40 px-3 py-1 rounded-full animate-[bounce_0.8s_infinite] shadow-[0_0_30px_rgba(239,68,68,1)] ring-4 ring-red-600/30">
                              <div className="w-2 h-2 bg-white rounded-full animate-ping shadow-[0_0_15px_white]" />
                              <span className="text-white text-[13px] font-black uppercase italic tracking-tighter">
                                {item.badge} NEW
                              </span>
                            </div>
                          )}
                          {item.subItems && (
                            <ChevronRight className={cn("w-4 h-4 transition-transform duration-300", expanded && "rotate-90")} />
                          )}
                        </div>
                </div>
                
                <AnimatePresence>
                  {item.subItems && expanded && (
                    <motion.div 
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="mt-2 ml-4 space-y-1 overflow-hidden"
                    >
                      {item.subItems.map((sub) => (
                        <Link
                          key={sub.path}
                          to={sub.path}
                          className={cn(
                            "flex items-center justify-between px-8 py-3 rounded-xl text-xs font-black transition-all relative overflow-hidden group/sub",
                            location.pathname === sub.path 
                              ? "text-blue-400 bg-blue-400/10" 
                              : sub.badge > 0 
                                ? "text-white bg-red-600/20 ring-1 ring-red-500/50"
                                : "text-slate-500 hover:text-slate-200",
                            sub.badge > 0 && "animate-[pulse_1s_infinite] shadow-[0_0_20px_rgba(220,38,38,0.2)]"
                          )}
                        >
                          <div className="flex items-center gap-3">
                            {sub.badge > 0 && (
                              <div className="w-2.5 h-2.5 bg-red-500 rounded-full animate-ping shadow-[0_0_15px_rgba(239,68,68,1)] border border-white" />
                            )}
                            <span className={cn(sub.badge > 0 ? "text-red-500 scale-110" : "")}>{sub.label}</span>
                          </div>
                          {sub.badge > 0 && (
                            <div className="flex items-center gap-1.5 bg-red-600 border border-white/30 px-3 py-1 rounded-full shadow-[0_0_20px_rgba(220,38,38,0.8)] animate-[bounce_1s_infinite]">
                              <span className="text-white text-[11px] font-black italic tracking-tighter shadow-sm">
                                {sub.badge} NEW
                              </span>
                            </div>
                          )}
                        </Link>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/5">
          <div className="p-4 bg-white/5 rounded-2xl mb-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center border border-white/10 uppercase font-black text-blue-500 text-sm">
                {operator?.username?.[0] || 'OP'}
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-sm font-bold truncate">{operator?.fullName || operator?.username || 'Operator'}</span>
                <button
                  type="button"
                  onClick={() => void handleToggleDuty()}
                  className={cn(
                    "mt-1 inline-flex items-center gap-1.5 text-[10px] font-bold w-fit px-2 py-0.5 rounded-md border transition",
                    isOperatorOnline
                      ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/30"
                      : "text-slate-400 bg-white/5 border-white/10"
                  )}
                >
                  <span className={cn("w-1.5 h-1.5 rounded-full", isOperatorOnline ? "bg-emerald-400 animate-pulse" : "bg-slate-500")} />
                  <span>{isOperatorOnline ? 'On Duty (অনলাইন)' : 'Offline'}</span>
                </button>
              </div>
            </div>
            <div className="pt-3 border-t border-white/5">
               <p className="text-[9px] font-bold text-slate-500 uppercase tracking-widest mb-1">Wallet Balance</p>
               <p className="text-sm font-black text-white">{formatCurrencyAmount(currentOpBalanceTc, 'USD')}</p>
            </div>
          </div>
          <Button
            onClick={handleLogout}
            variant="ghost"
            className="w-full h-12 rounded-xl text-slate-500 hover:text-red-400 hover:bg-red-400/10 transition-all font-bold gap-3"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 lg:ml-72 min-h-screen max-w-full overflow-x-hidden">
        {/* Header - Desktop */}
        <header className="sticky top-0 z-30 h-20 bg-[#0d1117]/80 backdrop-blur-xl border-b border-white/5 px-8 hidden lg:flex items-center justify-between">
          <div className="relative w-96">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input 
              type="text" 
              placeholder="Search orders, users, phone..."
              className="w-full h-11 bg-white/5 border-white/10 pl-12 rounded-xl text-sm font-medium focus:ring-blue-500 focus:border-blue-500 transition-all"
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void handleToggleDuty()}
              className={cn(
                "h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition",
                isOperatorOnline
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                  : "bg-white/5 border-white/10 text-slate-400"
              )}
              title="Toggle On Duty / Offline"
            >
              <Power className="w-3.5 h-3.5" />
              <span>{isOperatorOnline ? 'On Duty' : 'Offline'}</span>
            </button>
            {notifPerm === 'default' && (
              <button
                type="button"
                onClick={() => void handleEnablePhoneAlerts()}
                className="h-10 px-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-amber-500/25 transition"
              >
                <BellRing className="w-3.5 h-3.5 animate-pulse" />
                <span>ফোন অ্যালার্ট চালু</span>
              </button>
            )}
            <PWAInstallButton label="App ইনস্টল" compact alwaysShowGuide />
            <button 
              onClick={() => navigate('/operator/messages')}
              className="relative w-11 h-11 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center hover:bg-blue-600/10 transition-all group"
            >
              <Bell className="w-5 h-5 text-slate-400 group-hover:text-blue-400" />
              {unreadMessages > 0 && (
                <span className="absolute top-2 right-2 w-2 h-2 bg-red-500 rounded-full border-2 border-[#0d1117] animate-pulse" />
              )}
            </button>
            <button 
              onClick={() => navigate('/operator/messages')}
              className="relative w-11 h-11 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center hover:bg-blue-600/10 transition-all group"
            >
              <MessageCircle className="w-5 h-5 text-slate-400 group-hover:text-blue-400" />
              <span className="absolute top-2 right-2 w-2 h-2 bg-blue-500 rounded-full border-2 border-[#0d1117]" />
            </button>
            <div className="h-8 w-[1px] bg-white/5 mx-2" />
            <div className="text-right">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none mb-1">TC Balance</p>
              <p className="text-lg font-black text-blue-500 leading-none">
                {formatCurrencyAmount(currentOpBalanceTc, 'USD')}
              </p>
            </div>
          </div>
        </header>

        {/* Mobile Nav */}
        <header className="lg:hidden h-16 bg-[#0d1117]/95 backdrop-blur-md border-b border-white/5 px-3 flex items-center justify-between gap-2 sticky top-0 z-50 w-full max-w-full overflow-hidden">
          <div className="flex items-center gap-1.5 min-w-0 shrink">
            <button onClick={() => setIsMobileMenuOpen(true)} className="p-2 -ml-1 shrink-0 rounded-lg hover:bg-white/5">
              <Menu className="w-5 h-5 text-slate-300" />
            </button>
            <span className="font-display font-black text-base sm:text-lg tracking-tighter truncate cursor-pointer" onClick={() => navigate('/operator/dashboard')}>
              Tuktak<span className="text-blue-500">Ex</span>
            </span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {operator && (
              <div className="flex flex-col items-end max-w-[115px] sm:max-w-[150px]">
                <span className="text-[8px] font-bold text-slate-500 uppercase tracking-widest leading-none mb-0.5">TC Wallet</span>
                <span className="text-[11px] sm:text-xs font-black text-blue-400 truncate max-w-full tabular-nums">
                  {formatCurrencyAmount(currentOpBalanceTc, 'USD')}
                </span>
              </div>
            )}
            <PWAInstallButton label="App" compact />
            <button onClick={() => navigate('/operator/messages')} className="p-1.5 relative shrink-0 rounded-lg hover:bg-white/5">
              <Bell className="w-4 h-4 sm:w-5 sm:h-5 text-slate-300" />
              {unreadMessages > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full border border-slate-900" />
              )}
            </button>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-800 border border-white/10 flex items-center justify-center text-[10px] font-black text-blue-400 uppercase shrink-0">
              {operator?.username?.[0] || 'O'}
            </div>
          </div>
        </header>

        {/* Content Area */}
        <div className="p-3 sm:p-6 lg:p-8 min-w-0 max-w-full overflow-x-hidden">
          <Outlet />
        </div>
      </main>

      {/* Mobile Menu Overlay */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[60] lg:hidden"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed inset-y-0 left-0 w-[84vw] max-w-80 bg-[#0d1117] z-[70] lg:hidden p-5 flex flex-col border-r border-white/10"
            >
              <div className="flex items-center justify-between mb-10">
                <span className="text-xl font-display font-black tracking-tighter">
                  Tuktak<span className="text-blue-500">Ex</span>
                </span>
                <button onClick={() => setIsMobileMenuOpen(false)}>
                  <X className="w-6 h-6 text-slate-500" />
                </button>
              </div>

              <nav className="flex-1 space-y-2 overflow-y-auto">
                {menuItems.map((item) => {
                  const active = isActive(item.path);
                  const expanded = isExpanded(item.path);
                  
                  return (
                    <div key={item.path}>
                      <div
                        onClick={() => {
                          if (item.subItems) {
                            toggleExpand(item.path);
                          } else {
                            navigate(item.path);
                            setIsMobileMenuOpen(false);
                          }
                        }}
                        className={cn(
                          "flex items-center justify-between px-4 py-4 rounded-2xl transition-all",
                          active 
                            ? "bg-gradient-to-r from-blue-600 to-purple-600 text-white" 
                            : "text-slate-400"
                        )}
                      >
                        <div className="flex items-center gap-4">
                          <item.icon className={cn("w-5 h-5", (item.badge && item.badge > 0 && !active) ? "text-red-500 animate-pulse" : "")} />
                          <span className={cn("font-bold", (item.badge && item.badge > 0 && !active) ? "text-red-500" : "")}>{item.label}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {item.badge && item.badge > 0 && (
                            <div className="flex items-center gap-1.5 bg-red-600 border-2 border-white/40 px-2.5 py-0.5 rounded-full animate-[bounce_1s_infinite] shadow-[0_0_20px_rgba(220,38,38,0.8)] ring-4 ring-red-600/30">
                               <div className="w-1.5 h-1.5 bg-white rounded-full animate-ping shadow-[0_0_10px_white]" />
                               <span className="text-white text-[12px] font-black italic tracking-tighter">
                                 {item.badge}
                               </span>
                            </div>
                          )}
                          {item.subItems && <ChevronRight className={cn("w-4 h-4 transition-transform", expanded && "rotate-90")} />}
                        </div>
                      </div>
                      
                      <AnimatePresence>
                        {item.subItems && expanded && (
                          <motion.div 
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="mt-2 ml-6 space-y-2 overflow-hidden"
                          >
                            {item.subItems.map((sub) => (
                                <Link
                                  key={sub.path}
                                  to={sub.path}
                                  onClick={() => setIsMobileMenuOpen(false)}
                                  className={cn(
                                    "flex items-center justify-between px-6 py-3 rounded-xl text-sm font-black transition-all",
                                    location.pathname === sub.path 
                                      ? "text-blue-400 bg-blue-400/10" 
                                      : sub.badge > 0 
                                        ? "bg-red-600/20 text-white ring-1 ring-red-500/50" 
                                        : "text-slate-500"
                                  )}
                                >
                                  <div className="flex items-center gap-2">
                                    {sub.badge > 0 && (
                                      <div className="w-2 h-2 bg-red-600 rounded-full animate-ping" />
                                    )}
                                    <span className={cn(sub.badge > 0 ? "text-red-500" : "")}>{sub.label}</span>
                                  </div>
                                  {sub.badge > 0 && (
                                    <div className="flex items-center gap-1.5 bg-red-600 border border-white/20 px-2.5 py-1 rounded-full shadow-[0_0_20px_rgba(220,38,38,0.5)] animate-bounce">
                                      <div className="w-1.5 h-1.5 bg-white rounded-full animate-ping" />
                                      <span className="text-white text-[9px] font-black italic">
                                        {sub.badge} NEW
                                      </span>
                                    </div>
                                  )}
                                </Link>
                            ))}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </nav>

              <div className="pt-6 border-t border-white/5 space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleDuty()}
                    className={cn(
                      "flex-1 py-2.5 px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5",
                      isOperatorOnline
                        ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                        : "bg-white/5 border-white/10 text-slate-400"
                    )}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{isOperatorOnline ? 'On Duty' : 'Offline'}</span>
                  </button>
                  {notifPerm !== 'granted' && (
                    <button
                      type="button"
                      onClick={() => void handleEnablePhoneAlerts()}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <BellRing className="w-3.5 h-3.5" />
                      <span>ফোন অ্যালার্ট</span>
                    </button>
                  )}
                </div>
                <PWAInstallButton
                  label="Operator App ইনস্টল করুন"
                  alwaysShowGuide
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600/20 border border-emerald-500/35 text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-2"
                />
                <div className="p-4 bg-white/5 rounded-2xl flex items-center gap-3">
                   <div className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center border border-white/10 uppercase font-black text-blue-500 text-sm">
                     {operator?.username?.[0] || 'OP'}
                   </div>
                   <div>
                     <p className="font-bold text-sm">{operator?.username || 'Operator'}</p>
                     <p className={cn("text-xs font-bold", isOperatorOnline ? "text-green-500" : "text-slate-400")}>
                       {isOperatorOnline ? 'On Duty (Online)' : 'Offline'}
                     </p>
                   </div>
                </div>
                <Button onClick={() => void handleLogout()} variant="ghost" className="w-full text-red-400 font-bold">Logout</Button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {operatorSession?.id && (
        <SupportRingOverlay
          viewerRole="operator"
          operatorId={String(operatorSession.id)}
          operatorUsername={String(operatorSession.username || '')}
          allowedServices={allowedServices}
        />
      )}
    </div>
  );
}
