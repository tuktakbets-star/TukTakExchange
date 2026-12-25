import React, { useEffect, useState, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  Clock,
  CheckCircle2,
  CreditCard,
  TrendingUp,
  ArrowUpRight,
  ArrowDownLeft,
  FileText,
  Zap,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { supabaseService, where, orderBy, limit } from '@/lib/supabaseService';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { convertViaUsd, formatCurrencyAmount, formatOrderTcValue } from '@/lib/currencyConfig';
import { useUsdRates } from '@/hooks/useUsdRates';
import { hydrateOperatorSession } from '@/lib/operatorSession';

interface DashboardCachePayload {
  operator: any;
  recentOrders: any[];
  activeConversations: any[];
  walletFlow: { credit: number; debit: number; hasLedger?: boolean };
  counts: {
    pendingPublicCount: number;
    myClaimedCount: number;
    processingMe: number;
    waitingMe: number;
  };
  cachedAt: number;
}

const getCacheKey = (operatorId: string | number) => `tuktak_op_dash_v1_${operatorId}`;

const getStatusBadgeClass = (status: string, assignedId: any) => {
  if (status === 'pending' && !assignedId) {
    return 'bg-amber-500/10 text-amber-400 border border-amber-500/25';
  }
  if (status === 'pending' && assignedId) {
    return 'bg-orange-500/10 text-orange-400 border border-orange-500/25';
  }
  if (status === 'accepted') return 'bg-blue-500/10 text-blue-400 border border-blue-500/25';
  if (status === 'processing') return 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/25';
  if (status === 'waiting_confirmation' || status === 'mark_as_paid') {
    return 'bg-purple-500/10 text-purple-400 border border-purple-500/25';
  }
  if (status === 'disputed') return 'bg-rose-500/10 text-rose-400 border border-rose-500/25';
  return 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25';
};

export default function OperatorDashboard() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [operator, setOperator] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [activeConversations, setActiveConversations] = useState<any[]>([]);
  const [counts, setCounts] = useState({
    pendingPublicCount: 0,
    myClaimedCount: 0,
    processingMe: 0,
    waitingMe: 0,
  });
  const [walletFlow, setWalletFlow] = useState<{ credit: number; debit: number; hasLedger?: boolean }>({ credit: 0, debit: 0, hasLedger: false });
  const [hasNewActivity, setHasNewActivity] = useState(false);
  const { usdRates } = useUsdRates();

  const lastSeenOrderIdRef = useRef<string | null>(null);
  const initializedOrdersRef = useRef(false);
  const fetchInFlightRef = useRef(false);

  const getOperatorId = useCallback((): string | number | null => {
    const hydrated = hydrateOperatorSession();
    if (hydrated?.id) return hydrated.id;
    try {
      const sessionStr = sessionStorage.getItem('operator_session');
      if (!sessionStr) return null;
      const parsed = JSON.parse(sessionStr);
      return parsed?.id ?? null;
    } catch {
      return null;
    }
  }, []);

  const applyOrdersSnapshot = useCallback(
    (opData: any, allOrders: any[]) => {
      const allowedServices = opData?.allowedServices || opData?.allowed_services || [];
      const isAllowed = (type: string) =>
        !allowedServices.length || allowedServices.includes(type?.toLowerCase());

      const list = allOrders || [];
      const filteredOrders = list.filter((order) => {
        const saId = order.assigned_sub_admin_id || order.assignedSubAdminId;
        const isPendingPublic = order.status === 'pending' && !saId;
        return String(saId) === String(opData?.id) || (isPendingPublic && isAllowed(order.type));
      });

      const convos = list.filter((tx) => {
        const saId = tx.assigned_sub_admin_id || tx.assignedSubAdminId;
        return (
          String(saId) === String(opData?.id) &&
          ['accepted', 'processing', 'paid', 'waiting_confirmation', 'mark_as_paid', 'disputed'].includes(
            tx.status
          )
        );
      });

      const myAssignments = list.filter(
        (o) => String(o.assigned_sub_admin_id || o.assignedSubAdminId) === String(opData?.id)
      );

      const nextCounts = {
        pendingPublicCount: list.filter(
          (o) =>
            o.status === 'pending' &&
            !(o.assigned_sub_admin_id || o.assignedSubAdminId) &&
            isAllowed(o.type)
        ).length,
        myClaimedCount: myAssignments.filter((o) => o.status === 'pending').length,
        processingMe: myAssignments.filter((o) => o.status === 'accepted' || o.status === 'processing')
          .length,
        waitingMe: myAssignments.filter(
          (o) => o.status === 'waiting_confirmation' || o.status === 'mark_as_paid'
        ).length,
      };

      const topRecent = filteredOrders.slice(0, 10);
      setRecentOrders(topRecent);
      setActiveConversations(convos.slice(0, 9));
      setCounts(nextCounts);

      return { topRecent, convos: convos.slice(0, 9), nextCounts };
    },
    []
  );

  const fetchData = useCallback(
    async (silent = false) => {
      const opId = getOperatorId();
      if (!opId) {
        setLoading(false);
        return;
      }
      if (fetchInFlightRef.current) return;
      fetchInFlightRef.current = true;
      if (silent) setRefreshing(true);

      try {
        // Fetch operator profile, recent orders, and FULL wallet ledger in parallel (single source of truth matching Header & Wallet)
        const [opRes, allRelevantOrders, walletTx] = await Promise.all([
          supabaseService.getDocument('sub_admins', opId),
          supabaseService.getCollection('transactions', [orderBy('created_at', 'desc'), limit(60)]),
          supabaseService.getCollection('sub_admin_wallet_transactions', [
            where('sub_admin_id', '==', !isNaN(Number(opId)) ? Number(opId) : opId),
          ]),
        ]);

        const opData = opRes?.data;
        if (opData) {
          setOperator(opData);
          const { topRecent, convos, nextCounts } = applyOrdersSnapshot(
            opData,
            allRelevantOrders || []
          );

          const fallbackCurr = String(opData?.balanceType || opData?.balance_type || 'USD').toUpperCase();
          const creditTypes = new Set(['deposit', 'credit', 'refill', 'adjustment_add', 'bonus', 'commission']);
          const debitTypes = new Set(['debit', 'withdraw', 'adjustment_sub', 'fee']);
          const rows = Array.isArray(walletTx) ? walletTx : [];
          const flow = rows.reduce(
            (acc, tx) => {
              const tKey = String(tx.type || '').toLowerCase();
              const amt = Number(tx.amount || 0);
              const rowCurr = String(tx.currency || fallbackCurr).toUpperCase();
              const tcAmt = (rowCurr === 'USD' || rowCurr === 'TC' || rowCurr === 'USDT')
                ? amt
                : convertViaUsd(amt, rowCurr, 'USD', usdRates);
              if (creditTypes.has(tKey)) acc.credit += tcAmt;
              if (debitTypes.has(tKey)) acc.debit += tcAmt;
              return acc;
            },
            { credit: 0, debit: 0, hasLedger: rows.length > 0 }
          );
          setWalletFlow(flow);

          const pendingPublic = (allRelevantOrders || []).filter((o) => {
            const saId = o.assigned_sub_admin_id || o.assignedSubAdminId;
            return o.status === 'pending' && !saId;
          });
          if (pendingPublic[0]?.id && !lastSeenOrderIdRef.current) {
            lastSeenOrderIdRef.current = pendingPublic[0].id;
          }
          initializedOrdersRef.current = true;

          // Cache snapshot for instant paint on next visit
          try {
            const cachePayload: DashboardCachePayload = {
              operator: opData,
              recentOrders: topRecent,
              activeConversations: convos,
              walletFlow: flow,
              counts: nextCounts,
              cachedAt: Date.now(),
            };
            localStorage.setItem(getCacheKey(opId), JSON.stringify(cachePayload));
          } catch {}
        }
      } catch (err) {
        console.error('Operator dashboard load error:', err);
      } finally {
        fetchInFlightRef.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [applyOrdersSnapshot, getOperatorId, usdRates]
  );

  // Instant cache hydration + background parallel fetch
  useEffect(() => {
    const opId = getOperatorId();
    if (opId) {
      try {
        const raw = localStorage.getItem(getCacheKey(opId));
        if (raw) {
          const cached = JSON.parse(raw) as DashboardCachePayload;
          if (cached?.operator) {
            setOperator(cached.operator);
            setRecentOrders(cached.recentOrders || []);
            setActiveConversations(cached.activeConversations || []);
            setWalletFlow(cached.walletFlow || { credit: 0, debit: 0 });
            if (cached.counts) setCounts(cached.counts);
            setLoading(false);
          }
        }
      } catch {}
    }
    void fetchData(false);
  }, [fetchData, getOperatorId]);

  // Realtime new-order watcher (does NOT trigger duplicate fetch on initial mount)
  useEffect(() => {
    if (!operator?.id) return;

    const unsubscribe = supabaseService.subscribeToCollection(
      'transactions',
      [orderBy('created_at', 'desc'), limit(30)],
      (allOrders) => {
        if (!allOrders) return;
        const allowedServices = operator.allowedServices || operator.allowed_services || [];
        const isAllowed = (type: string) =>
          !allowedServices.length || allowedServices.includes(type?.toLowerCase());

        const pendingPublic = allOrders.filter((order) => {
          const saId = order.assigned_sub_admin_id || order.assignedSubAdminId;
          const st = String(order.status || '').toLowerCase().trim();
          return (st === 'pending' || st === 'waiting_payment_info') && !saId && isAllowed(order.type);
        });

        setCounts((prev) => ({
          ...prev,
          pendingPublicCount: pendingPublic.length,
        }));

        if (!initializedOrdersRef.current) {
          initializedOrdersRef.current = true;
          lastSeenOrderIdRef.current = pendingPublic[0]?.id || null;
          return;
        }

        if (pendingPublic.length > 0) {
          const latestOrder = pendingPublic[0];
          if (latestOrder.id !== lastSeenOrderIdRef.current) {
            lastSeenOrderIdRef.current = latestOrder.id;
            setHasNewActivity(true);
            toast.success(`New ${latestOrder.type?.replace(/_/g, ' ')} order available!`, {
              description: `Order #${latestOrder.id?.slice(0, 8)} • ${formatCurrencyAmount(
                latestOrder.amount || 0,
                latestOrder.currency || 'USD'
              )} ${latestOrder.currency || ''}`,
              duration: 8000,
              action: {
                label: 'View',
                onClick: () => navigate('/operator/orders/exchange'),
              },
              icon: <Zap className="w-4 h-4 text-amber-400" />,
            });
            void fetchData(true);
          }
        }
      }
    );

    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchData(true);
      }
    };
    window.addEventListener('focus', refreshIfVisible);

    const unsubLedgerDash = supabaseService.subscribeToCollection(
      'sub_admin_wallet_transactions',
      [where('sub_admin_id', '==', !isNaN(Number(operator.id)) ? Number(operator.id) : operator.id)],
      (rows) => {
        if (!Array.isArray(rows)) return;
        const fallbackCurr = String(operator?.balanceType || operator?.balance_type || 'USD').toUpperCase();
        const creditTypes = new Set(['deposit', 'credit', 'refill', 'adjustment_add', 'bonus', 'commission']);
        const debitTypes = new Set(['debit', 'withdraw', 'adjustment_sub', 'fee']);
        const flow = rows.reduce(
          (acc, tx) => {
            const tKey = String(tx.type || '').toLowerCase();
            const amt = Number(tx.amount || 0);
            const rowCurr = String(tx.currency || fallbackCurr).toUpperCase();
            const tcAmt = (rowCurr === 'USD' || rowCurr === 'TC' || rowCurr === 'USDT')
              ? amt
              : convertViaUsd(amt, rowCurr, 'USD', usdRates);
            if (creditTypes.has(tKey)) acc.credit += tcAmt;
            if (debitTypes.has(tKey)) acc.debit += tcAmt;
            return acc;
          },
          { credit: 0, debit: 0, hasLedger: rows.length > 0 }
        );
        setWalletFlow(flow);
      }
    );

    return () => {
      window.removeEventListener('focus', refreshIfVisible);
      unsubscribe();
      unsubLedgerDash();
    };
  }, [operator?.id, fetchData, navigate, usdRates]);

  const opCurrency = String(operator?.balanceType || operator?.balance_type || 'USD').toUpperCase();
  const rawBalance = Number(operator?.walletBalance ?? operator?.wallet_balance ?? 0);
  const toTcDash = (val: number) =>
    opCurrency === 'USD' || opCurrency === 'TC' || opCurrency === 'USDT'
      ? Number(val || 0)
      : convertViaUsd(Number(val || 0), opCurrency, 'USD', usdRates);
  const currentBalance = walletFlow.hasLedger
    ? walletFlow.credit - walletFlow.debit
    : toTcDash(rawBalance);
  const allowedServices = operator?.allowedServices || operator?.allowed_services || [];
  const canAccess = (type: string) => !allowedServices.length || allowedServices.includes(type);

  const navigateBestOrderList = () => {
    const orderTypes = ['add_money', 'withdraw', 'exchange', 'recharge', 'cash_in'];
    const bestService = orderTypes.find((type) => canAccess(type));
    if (bestService) {
      navigate(`/operator/orders/${bestService.replace('_', '-')}`);
    } else {
      navigate('/operator/history');
    }
  };

  const statCards = [
    {
      label: t('available_public'),
      value: counts.pendingPublicCount.toString(),
      icon: Clock,
      accent: 'amber',
      sub: t('click_to_claim'),
      highlight: counts.pendingPublicCount > 0,
      onClick: navigateBestOrderList,
    },
    {
      label: t('claimed_private'),
      value: counts.myClaimedCount.toString(),
      icon: FileText,
      accent: 'orange',
      sub: t('awaiting_accept'),
      highlight: false,
      onClick: navigateBestOrderList,
    },
    {
      label: t('my_active_works'),
      value: counts.processingMe.toString(),
      icon: Zap,
      accent: 'blue',
      sub: t('processing_accepted'),
      highlight: false,
      onClick: navigateBestOrderList,
    },
    {
      label: t('waiting_confirm'),
      value: counts.waitingMe.toString(),
      icon: CheckCircle2,
      accent: 'purple',
      sub: t('awaiting_user'),
      highlight: false,
      onClick: () => navigate('/operator/history'),
    },
  ];

  if (loading) {
    return (
      <div className="space-y-4 sm:space-y-6 animate-pulse w-full max-w-full overflow-hidden">
        <div className="h-10 w-56 bg-white/5 rounded-xl" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-white/5 rounded-2xl border border-white/5" />
          ))}
        </div>
        <div className="h-44 bg-blue-600/15 rounded-3xl border border-blue-500/20" />
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-white/5 rounded-2xl border border-white/5" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-full min-w-0 space-y-5 sm:space-y-7 pb-6">
      {/* Page Title */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-display font-black tracking-tight text-white break-words">
            {t('operator_dashboard_title')}
          </h1>
          <p className="text-slate-400 mt-0.5 font-medium uppercase text-[9px] sm:text-[10px] tracking-[0.16em]">
            {t('operator_welcome_msg')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasNewActivity && (
            <button
              type="button"
              onClick={() => {
                setHasNewActivity(false);
                navigateBestOrderList();
              }}
              className="flex items-center gap-1.5 bg-red-600/15 border border-red-500/30 px-3 py-1.5 rounded-xl animate-pulse"
            >
              <span className="w-2 h-2 bg-red-500 rounded-full" />
              <span className="text-[10px] font-black text-red-400 uppercase tracking-wider">
                {t('new_order_alert')}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchData(true)}
            className="h-9 px-3 rounded-xl bg-white/5 border border-white/10 hover:border-blue-500/40 text-slate-300 hover:text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin text-blue-400')} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Quick Shortcuts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4 min-w-0">
        {canAccess('add_money') && (
          <button
            onClick={() => navigate('/operator/orders/add-money')}
            className="min-w-0 p-3 sm:p-4 bg-[#111827]/90 border border-emerald-500/20 rounded-2xl flex flex-col items-center gap-2 hover:bg-emerald-500/10 hover:border-emerald-500/40 transition-all group"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 bg-emerald-600/90 rounded-xl flex items-center justify-center text-white shadow-lg shadow-emerald-600/20 group-active:scale-95 transition-transform">
              <Zap className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <span className="text-[10px] sm:text-xs font-bold text-slate-200 truncate max-w-full">
              {t('addMoney')}
            </span>
          </button>
        )}
        {canAccess('withdraw') && (
          <button
            onClick={() => navigate('/operator/orders/withdraw')}
            className="min-w-0 p-3 sm:p-4 bg-[#111827]/90 border border-purple-500/20 rounded-2xl flex flex-col items-center gap-2 hover:bg-purple-500/10 hover:border-purple-500/40 transition-all group"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 bg-purple-600/90 rounded-xl flex items-center justify-center text-white shadow-lg shadow-purple-600/20 group-active:scale-95 transition-transform">
              <CreditCard className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <span className="text-[10px] sm:text-xs font-bold text-slate-200 truncate max-w-full">
              {t('withdraw')}
            </span>
          </button>
        )}
        {canAccess('exchange') && (
          <button
            onClick={() => navigate('/operator/orders/exchange')}
            className="min-w-0 p-3 sm:p-4 bg-[#111827]/90 border border-blue-500/20 rounded-2xl flex flex-col items-center gap-2 hover:bg-blue-500/10 hover:border-blue-500/40 transition-all group"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 bg-blue-600/90 rounded-xl flex items-center justify-center text-white shadow-lg shadow-blue-600/20 group-active:scale-95 transition-transform">
              <ArrowUpRight className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </div>
            <span className="text-[10px] sm:text-xs font-bold text-slate-200 truncate max-w-full">
              {t('exchangeMoney')}
            </span>
          </button>
        )}
        <button
          onClick={() => navigate('/operator/messages')}
          className="min-w-0 p-3 sm:p-4 bg-[#111827]/90 border border-amber-500/20 rounded-2xl flex flex-col items-center gap-2 hover:bg-amber-500/10 hover:border-amber-500/40 transition-all group relative"
        >
          {activeConversations.length > 0 && (
            <span className="absolute top-2.5 right-2.5 w-2 h-2 bg-red-500 rounded-full animate-ping" />
          )}
          <div className="w-9 h-9 sm:w-10 sm:h-10 bg-amber-500/90 rounded-xl flex items-center justify-center text-white shadow-lg shadow-amber-500/20 group-active:scale-95 transition-transform">
            <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
          </div>
          <span className="text-[10px] sm:text-xs font-bold text-slate-200 truncate max-w-full">
            {t('support_chat')}
          </span>
        </button>
      </div>

      {/* Today's Wallet Flow Card */}
      <div className="w-full min-w-0 bg-gradient-to-br from-[#0f244d] via-[#101c3a] to-[#0a1124] rounded-3xl p-4 sm:p-7 text-white relative overflow-hidden border border-blue-500/25 shadow-xl shadow-blue-950/40">
        <div className="absolute top-0 right-0 w-52 h-52 bg-blue-500/20 blur-[90px] rounded-full pointer-events-none" />
        <div className="relative z-10 space-y-4 sm:space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 bg-blue-500/20 rounded-xl flex items-center justify-center border border-blue-400/25 shrink-0">
                <Clock className="w-4 h-4 text-blue-300" />
              </div>
              <span className="text-[10px] sm:text-xs font-black uppercase tracking-[0.14em] text-blue-200/90 truncate">
                {t('today_wallet_flow')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/operator/wallet')}
              className="text-[10px] font-bold text-blue-300 hover:text-white inline-flex items-center gap-1 shrink-0"
            >
              <span>Wallet</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">
              {t('current_total_balance') === 'current_total_balance'
                ? 'Current Working Balance (TC)'
                : t('current_total_balance')}
            </p>
            <p className={cn(
              "text-2xl sm:text-3xl font-display font-black tracking-tight tabular-nums break-words",
              currentBalance < 0 ? "text-rose-400" : "text-white"
            )}>
              {formatCurrencyAmount(currentBalance, 'USD')}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 pt-1">
            <div className="min-w-0 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-3 sm:p-4">
              <div className="flex items-center gap-1.5 text-emerald-300 mb-1">
                <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[10px] font-bold truncate">{t('total_credit')}</span>
              </div>
              <p className="text-sm sm:text-lg font-black text-emerald-400 tabular-nums truncate">
                +{formatCurrencyAmount(walletFlow.credit, 'USD')}
              </p>
            </div>

            <div className="min-w-0 bg-rose-500/10 border border-rose-500/20 rounded-2xl p-3 sm:p-4">
              <div className="flex items-center gap-1.5 text-rose-300 mb-1">
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[10px] font-bold truncate">{t('total_debit')}</span>
              </div>
              <p className="text-sm sm:text-lg font-black text-rose-400 tabular-nums truncate">
                -{formatCurrencyAmount(walletFlow.debit, 'USD')}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4 min-w-0">
        {statCards.map((stat, idx) => (
          <motion.button
            type="button"
            key={idx}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.05 }}
            onClick={stat.onClick}
            className={cn(
              'text-left min-w-0 p-3.5 sm:p-5 bg-[#111827]/95 border border-white/10 rounded-2xl sm:rounded-3xl hover:border-blue-500/40 transition-all overflow-hidden flex flex-col justify-between gap-3',
              stat.highlight && 'ring-1 ring-amber-500/60 border-amber-500/40'
            )}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <div
                className={cn(
                  'w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0',
                  stat.accent === 'blue'
                    ? 'bg-blue-500/15 text-blue-400'
                    : stat.accent === 'amber'
                    ? 'bg-amber-500/15 text-amber-400'
                    : stat.accent === 'orange'
                    ? 'bg-orange-500/15 text-orange-400'
                    : 'bg-purple-500/15 text-purple-400'
                )}
              >
                <stat.icon className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
            </div>

            <div className="min-w-0">
              <p className="text-slate-400 text-[10px] font-bold leading-snug line-clamp-2">
                {stat.label}
              </p>
              <h3 className="text-xl sm:text-2xl font-black text-white tabular-nums mt-0.5">
                {stat.value}
              </h3>
              <p className="text-[9px] sm:text-[10px] text-slate-500 truncate mt-1">{stat.sub}</p>
            </div>
          </motion.button>
        ))}
      </div>

      {/* Active Order Chats */}
      {activeConversations.length > 0 && (
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-bold text-blue-400 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span>
                {t('active_order_chats')} ({activeConversations.length})
              </span>
            </h2>
            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">
              {t('recent_communication')}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 min-w-0">
            {activeConversations.map((item) => (
              <div
                key={item.id}
                onClick={() => navigate(`/operator/appeal/${item.id}`)}
                className="min-w-0 p-4 border rounded-2xl transition-all cursor-pointer bg-blue-500/5 border-blue-500/20 hover:bg-blue-500/10"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-wider text-blue-400/70 font-mono">
                      #{item.id?.slice(0, 8)}
                    </p>
                    <h4 className="font-bold text-white truncate mt-0.5">
                      {item.userName || item.name || 'Client'}
                    </h4>
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <Badge
                    variant="outline"
                    className="text-[10px] font-bold border-0 bg-blue-500/15 text-blue-300 tabular-nums"
                  >
                    {formatCurrencyAmount(item.amount || item.totalAmount || 0, item.currency || 'USD')}{' '}
                    {item.currency || ''} • = {formatOrderTcValue(item, usdRates)}
                  </Badge>
                  <span
                    className={cn(
                      'text-[9px] font-black uppercase px-2 py-0.5 rounded-md',
                      getStatusBadgeClass(
                        item.status,
                        item.assigned_sub_admin_id || item.assignedSubAdminId
                      )
                    )}
                  >
                    {item.status?.replace(/_/g, ' ')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Assignments + Performance Rank */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-7 min-w-0">
        {/* Recent Assignments */}
        <div className="lg:col-span-2 min-w-0 space-y-3 sm:space-y-4">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <h2 className="text-base sm:text-xl font-bold font-display tracking-tight flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 sm:w-5 sm:h-5 text-blue-500 shrink-0" />
              <span className="truncate">{t('recent_assignments')}</span>
            </h2>
            <button
              onClick={() => navigate('/operator/history')}
              className="text-xs font-bold text-blue-400 hover:underline shrink-0"
            >
              {t('view_all_orders')}
            </button>
          </div>

          {/* Mobile Card List (no horizontal overflow!) */}
          <div className="md:hidden space-y-2.5 min-w-0">
            {recentOrders.length > 0 ? (
              recentOrders.map((row, i) => {
                const assignedId = row.assigned_sub_admin_id || row.assignedSubAdminId;
                const statusLabel =
                  row.status === 'pending' && assignedId
                    ? t('assigned')
                    : row.status?.replace(/_/g, ' ') || 'N/A';
                return (
                  <div
                    key={row.id || i}
                    className="min-w-0 bg-[#111827]/95 border border-white/10 rounded-2xl p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="text-blue-400 font-bold font-mono text-xs truncate">
                        #{row.id?.slice(0, 8) || 'N/A'}
                      </span>
                      <span
                        className={cn(
                          'px-2.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider shrink-0',
                          getStatusBadgeClass(row.status, assignedId)
                        )}
                      >
                        {statusLabel}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {row.userName || row.uid?.slice(0, 8) || 'User'}
                        </p>
                        <p className="text-[11px] text-slate-400 capitalize truncate">
                          {row.type?.replace(/_/g, ' ') || 'N/A'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-black text-white tabular-nums">
                          {formatCurrencyAmount(row.totalAmount || row.amount || 0, row.currency || 'USD')}{' '}
                          <span className="text-[10px] text-slate-400">{row.currency || ''}</span>
                        </p>
                        <p className="text-[10px] font-bold text-amber-400 tabular-nums">
                          = {formatOrderTcValue(row, usdRates)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-white/5">
                      {(row.status === 'accepted' ||
                        row.status === 'paid' ||
                        row.status === 'processing' ||
                        row.status === 'disputed') && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-3 text-[11px] font-bold text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 rounded-xl border border-blue-500/20"
                          onClick={() => navigate(`/operator/appeal/${row.id}`)}
                        >
                          <MessageSquare className="w-3.5 h-3.5 mr-1.5" />
                          Chat
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-3 text-[11px] font-bold text-slate-200 bg-white/5 hover:bg-white/10 rounded-xl border border-white/10 ml-auto"
                        onClick={() => navigate('/operator/history')}
                      >
                        {t('view_details')}
                      </Button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="bg-[#111827]/95 border border-white/10 rounded-2xl p-8 text-center text-xs text-slate-500 italic">
                {t('no_assigned_orders')}
              </div>
            )}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block bg-[#111827]/95 border border-white/10 rounded-3xl overflow-hidden min-w-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-white/5">
                    <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">
                      {t('order_id')}
                    </th>
                    <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">
                      {t('type')}
                    </th>
                    <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">
                      {t('user')}
                    </th>
                    <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">
                      {t('amount')}
                    </th>
                    <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">
                      {t('status')}
                    </th>
                    <th className="px-5 py-3.5 text-[10px] font-bold text-slate-500 uppercase tracking-widest text-right whitespace-nowrap">
                      {t('action')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-medium text-xs sm:text-sm">
                  {recentOrders.length > 0 ? (
                    recentOrders.map((row, i) => {
                      const assignedId = row.assigned_sub_admin_id || row.assignedSubAdminId;
                      return (
                        <tr key={row.id || i} className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-5 py-3.5 text-blue-400 font-bold font-mono whitespace-nowrap">
                            #{row.id?.slice(0, 8) || 'N/A'}
                          </td>
                          <td className="px-5 py-3.5 capitalize whitespace-nowrap">
                            {row.type?.replace(/_/g, ' ') || 'N/A'}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              <span className="text-slate-200 font-bold truncate max-w-[130px]">
                                {row.userName || row.uid?.slice(0, 8) || 'User'}
                              </span>
                              {(row.status === 'accepted' ||
                                row.status === 'paid' ||
                                row.status === 'processing') && (
                                <button
                                  onClick={() => navigate(`/operator/appeal/${row.id}`)}
                                  className="p-1.5 hover:bg-blue-500/20 rounded-md text-blue-400 transition-colors"
                                >
                                  <MessageSquare className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-white font-black whitespace-nowrap tabular-nums">
                            <div>
                              {formatCurrencyAmount(row.totalAmount || row.amount || 0, row.currency || 'USD')}{' '}
                              {row.currency || ''}
                            </div>
                            <div className="text-[10px] font-bold text-amber-400 tabular-nums">
                              = {formatOrderTcValue(row, usdRates)}
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={cn(
                                'px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider inline-block whitespace-nowrap',
                                getStatusBadgeClass(row.status, assignedId)
                              )}
                            >
                              {row.status === 'pending' && assignedId
                                ? t('assigned')
                                : row.status?.replace(/_/g, ' ') || 'N/A'}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 px-3 text-[11px] font-bold text-blue-400 bg-blue-500/10 hover:bg-blue-500 hover:text-white rounded-xl border border-blue-500/20 transition-all"
                              onClick={() => navigate('/operator/history')}
                            >
                              {t('view_details')}
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-slate-500 italic">
                        {t('no_assigned_orders')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Performance Rank Card */}
        <div className="min-w-0 space-y-3 sm:space-y-4">
          <h2 className="text-base sm:text-xl font-bold font-display tracking-tight flex items-center gap-2 min-w-0">
            <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-purple-400 shrink-0" />
            <span className="truncate">{t('performance_rank')}</span>
          </h2>
          <div className="w-full min-w-0 p-5 sm:p-7 bg-gradient-to-br from-blue-600/20 via-[#111827] to-purple-600/20 border border-white/10 rounded-3xl text-center relative overflow-hidden">
            <div className="absolute -top-12 -right-12 w-32 h-32 bg-blue-500/20 blur-3xl rounded-full pointer-events-none" />
            <div className="relative z-10 space-y-4 min-w-0">
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-white/10 rounded-full flex items-center justify-center mx-auto border border-white/20 shadow-xl backdrop-blur-md">
                <span className="text-2xl sm:text-3xl font-black text-white">#04</span>
              </div>
              <div className="min-w-0">
                <h3 className="text-lg sm:text-xl font-bold tracking-tight text-white break-words">
                  {t('top_operator_pool')}
                </h3>
                <p className="text-xs text-slate-300/80 font-medium leading-relaxed mt-1.5 break-words">
                  {t('maintain_accuracy_msg')}
                </p>
              </div>
              <div className="pt-2 grid grid-cols-2 gap-2.5 sm:gap-3 min-w-0">
                <div className="min-w-0 bg-black/30 p-3 rounded-2xl border border-white/10">
                  <p className="text-[10px] font-bold text-slate-400 truncate mb-1">
                    {t('response_time')}
                  </p>
                  <p className="text-base font-black text-blue-400 tabular-nums">1.2m</p>
                </div>
                <div className="min-w-0 bg-black/30 p-3 rounded-2xl border border-white/10">
                  <p className="text-[10px] font-bold text-slate-400 truncate mb-1">
                    {t('accuracy')}
                  </p>
                  <p className="text-base font-black text-purple-400 tabular-nums">99.2%</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
