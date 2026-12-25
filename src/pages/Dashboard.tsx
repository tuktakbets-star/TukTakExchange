import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useUsdRates } from '../hooks/useUsdRates';
import {
  formatCurrencyAmount,
  PAYOUT_CURRENCIES,
  roundByCurrency,
} from '../lib/currencyConfig';
import { supabaseService, where, orderBy, limit } from '../lib/supabaseService';
import { motion, AnimatePresence } from 'framer-motion';

const ACTIVE_ORDER_STATUSES = [
  'pending',
  'accepted',
  'processing',
  'paid',
  'waiting_confirmation',
  'mark_as_paid',
  'disputed',
  'waiting_payment_info',
  'waiting_user_payment',
];

const isOrderActive = (tx: any): boolean => {
  const st = String(tx?.status || '').trim().toLowerCase();
  return ACTIVE_ORDER_STATUSES.includes(st);
};
import {
  ArrowUpRight,
  ArrowDownLeft,
  ArrowDownToLine,
  Send,
  CreditCard,
  ArrowRightLeft,
  History,
  Eye,
  EyeOff,
  RefreshCw,
  Zap,
  Info,
  Clock,
  AlertTriangle,
  ChevronRight,
  ShieldCheck
} from 'lucide-react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from 'recharts';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';

export default function Dashboard() {
  const { user, profile, userCountry, userCurrency, nationalityCurrency } = useAuth();
  const { usdRates, convert, crossRate, localToUsd, usdToLocal } = useUsdRates();
  const { t, i18n } = useTranslation();
  const [wallets, setWallets] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [activeTransactions, setActiveTransactions] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showBalance, setShowBalance] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [calcAmount, setCalcAmount] = useState('100');
  const [calcTarget, setCalcTarget] = useState(nationalityCurrency || 'BDT');
  const [selectedTransaction, setSelectedTransaction] = useState<any>(null);

  const navigate = useNavigate();

  useEffect(() => {
    if (nationalityCurrency) {
      setCalcTarget(nationalityCurrency);
    }
  }, [nationalityCurrency]);

  useEffect(() => {
    const defaultLocal = roundByCurrency(usdToLocal(40, userCurrency), userCurrency);
    if (defaultLocal > 0) {
      setCalcAmount(String(defaultLocal));
    }
  }, [userCurrency]);

  const fetchDashboardData = useCallback(async (forceFresh = true) => {
    if (!profile?.uid) return;
    // Automatically expire timed-out waiting_user_payment orders even if user hasn't opened them
    await supabaseService.expireStaleUserPaymentOrders(profile.uid);

    const [activeData, txData, walletData, notifData] = await Promise.all([
      supabaseService.getCollection(
        'transactions',
        [
          where('uid', '==', profile.uid),
          where('status', 'in', ACTIVE_ORDER_STATUSES),
          orderBy('createdAt', 'desc'),
        ],
        forceFresh
      ),
      supabaseService.getCollection(
        'transactions',
        [
          where('uid', '==', profile.uid),
          orderBy('createdAt', 'desc'),
          limit(5),
        ],
        forceFresh
      ),
      forceFresh
        ? supabaseService.getCollection('wallets', [where('uid', '==', profile.uid)], true)
        : Promise.resolve(null),
      forceFresh
        ? supabaseService.getCollection('notifications', [where('uid', '==', profile.uid), orderBy('createdAt', 'desc'), limit(5)], true)
        : Promise.resolve(null),
    ]);

    setActiveTransactions((activeData || []).filter(isOrderActive));
    setTransactions(txData || []);
    if (walletData) setWallets(walletData);
    if (notifData) setNotifications(notifData);
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile?.uid) return;

    fetchDashboardData(true);
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        fetchDashboardData(true);
      }
    }, 12000);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchDashboardData(true);
      }
    };
    const onFocus = () => fetchDashboardData(true);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);

    const unsubWallets = supabaseService.subscribeToCollection(
      'wallets',
      [where('uid', '==', profile.uid)],
      (data) => setWallets(data)
    );

    const unsubTransactions = supabaseService.subscribeToCollection(
      'transactions',
      [where('uid', '==', profile.uid), orderBy('createdAt', 'desc'), limit(5)],
      (data) => setTransactions(data)
    );

    const unsubActive = supabaseService.subscribeToCollection(
      'transactions',
      [
        where('uid', '==', profile.uid),
        where('status', 'in', ACTIVE_ORDER_STATUSES),
        orderBy('createdAt', 'desc')
      ],
      (data) => setActiveTransactions((data || []).filter(isOrderActive))
    );

    const unsubNotifications = supabaseService.subscribeToCollection(
      'notifications',
      [where('uid', '==', profile.uid), orderBy('createdAt', 'desc'), limit(5)],
      (data) => setNotifications(data)
    );

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      unsubWallets();
      unsubTransactions();
      unsubActive();
      unsubNotifications();
    };
  }, [profile?.uid, fetchDashboardData]);

  const handleNotificationClick = async (notif: any) => {
    if (!notif.read) {
      await supabaseService.updateDocument('notifications', notif.id, { read: true });
    }

    if (notif.txId) {
      const tx = transactions.find((item) => item.id === notif.txId);
      if (tx) {
        handleTransactionClick(tx);
      } else {
        const { data: fetchedTx } = await supabaseService.getDocument('transactions', notif.txId);
        if (fetchedTx) handleTransactionClick({ id: notif.txId, ...fetchedTx });
      }
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await fetchDashboardData(true);
    } finally {
      setTimeout(() => setIsRefreshing(false), 400);
    }
  };

  const calculatorTargets = useMemo(
    () => [
      ...PAYOUT_CURRENCIES.map((p) => p.code),
      'USD',
    ],
    []
  );

  const directCrossRate = crossRate(userCurrency, calcTarget);
  const inverseCrossRate = crossRate(calcTarget, userCurrency);
  const numericCalcAmount = parseFloat(calcAmount) || 0;
  const calcResult = convert(numericCalcAmount, userCurrency, calcTarget);
  const calcUsdEquiv = localToUsd(numericCalcAmount, userCurrency);

  const primaryWallet = wallets.find((w) => w.currency === userCurrency);
  const localBalance = Number(primaryWallet?.balance || 0);
  const localUsdEquiv = localToUsd(localBalance, userCurrency);

  const handleTransactionClick = (tx: any) => {
    if (isOrderActive(tx)) {
      navigate(`/waiting/${tx.id}`);
    } else {
      setSelectedTransaction(tx);
    }
  };

  const chartData = useMemo(() => {
    const days = [t('sun'), t('mon'), t('tue'), t('wed'), t('thu'), t('fri'), t('sat')];
    const last7Days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - i);
      return {
        day: days[d.getDay()],
        date: d.toLocaleDateString(),
        timestamp: d.getTime(),
        value: localBalance
      };
    }).reverse();

    if (transactions.length === 0) {
      return last7Days.map((d) => ({ name: d.day, value: localBalance }));
    }

    let currentBalance = localBalance;
    const result = [...last7Days].reverse().map((d, idx) => {
      if (idx === 0) {
        return { name: d.day, value: currentBalance };
      }

      const prevDay = last7Days[last7Days.length - idx];
      const dayTx = transactions.filter((tx) => {
        const txDate = new Date(tx.createdAt).getTime();
        return txDate <= prevDay.timestamp && txDate > d.timestamp;
      });

      const dayImpact = dayTx.reduce((acc, tx) => {
        const txCurrency = tx.currency || userCurrency;
        const amount = txCurrency === userCurrency ? Number(tx.amount || 0) : convert(Number(tx.amount || 0), txCurrency, userCurrency);
        return acc + (tx.type === 'deposit' || tx.type === 'receive' || tx.type === 'add_money' || tx.type === 'cash_in' ? amount : -amount);
      }, 0);

      currentBalance -= dayImpact;
      return { name: d.day, value: Math.max(0, currentBalance) };
    });

    return result.reverse();
  }, [transactions, localBalance, userCurrency, convert, t]);

  const firstName = (profile?.displayName || '').trim().split(/\s+/)[0];

  const quickActions = [
    { icon: CreditCard, label: t('addMoney'), iconClass: 'text-blue-300 bg-blue-500/15 border-blue-400/25', path: '/add-money' },
    { icon: ArrowDownToLine, label: t('cashIn'), iconClass: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/25', path: '/cash-in' },
    { icon: ArrowRightLeft, label: t('exchangeMoney'), iconClass: 'text-indigo-300 bg-indigo-500/15 border-indigo-400/25', path: '/exchange' },
    { icon: Send, label: t('sendMoney'), iconClass: 'text-sky-300 bg-sky-500/15 border-sky-400/25', path: '/send' },
    { icon: Zap, label: t('recharge'), iconClass: 'text-amber-300 bg-amber-500/15 border-amber-400/25', path: '/recharge' },
    { icon: ArrowUpRight, label: t('withdraw'), iconClass: 'text-rose-300 bg-rose-500/15 border-rose-400/25', path: '/wallet?action=withdraw' },
  ];

  return (
    <div className="space-y-6 sm:space-y-7 pb-24 lg:pb-10">
      {/* Header Welcome Zone */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1">
        <div>
          <p className="text-xs font-medium text-slate-400">
            {firstName
              ? i18n.language === 'bn'
                ? `স্বাগতম, ${firstName}`
                : `Welcome back, ${firstName}`
              : 'Private Global Remittance'}
          </p>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-display font-bold tracking-tight text-white mt-0.5 [text-wrap:balance]">
            Tuktak <span className="text-blue-400">Exchange</span>
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <Link to="/send" className="hidden sm:block">
            <Button
              type="button"
              className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4 mr-2" />
              {t('sendMoney')}
            </Button>
          </Link>
        </div>
      </header>

      {/* Active Pending Actions */}
      <AnimatePresence>
        {activeTransactions.length > 0 && (
          <motion.section
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="space-y-3 overflow-hidden"
          >
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {t('active_transactions')}
              </h2>
              <span className="text-xs text-amber-300/90 tabular-nums">
                {activeTransactions.length} {t('pending')}
              </span>
            </div>
            <div className="grid gap-2.5">
              {activeTransactions.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => navigate(`/waiting/${tx.id}`)}
                  className="w-full text-left p-4 rounded-2xl bg-amber-500/[0.08] hover:bg-amber-500/[0.12] border border-amber-500/25 backdrop-blur-xl transition-colors flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 shrink-0 rounded-xl bg-amber-500/15 flex items-center justify-center text-amber-300">
                      <Clock className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        {tx.type === 'exchange' ? t('currency_exchange') : String(tx.type || '').toUpperCase()}
                      </p>
                      <p className="text-xs text-slate-300 truncate mt-0.5">
                        {tx.status === 'waiting_payment_info' ? (i18n.language === 'bn' ? 'অপারেটর পেমেন্ট মেথড সেট আপ করছে' : 'Operator setting up payment method') :
                          tx.status === 'waiting_user_payment' ? (i18n.language === 'bn' ? 'টাকা ট্রান্সফার করুন এবং স্ক্রিনশট দিন' : 'Transfer money & upload screenshot') :
                          (tx.status === 'paid' || tx.status === 'waiting_confirmation' || tx.status === 'mark_as_paid') ? t('status_action_required') :
                          (tx.status === 'accepted' || tx.status === 'processing') ? t('status_agent_assigned') :
                          tx.status === 'disputed' ? t('status_under_investigation') : t('status_awaiting_agent')}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-amber-300 shrink-0 whitespace-nowrap flex items-center">
                    {t('viewStatus') || 'View'}
                    <ChevronRight className="w-4 h-4 ml-0.5" />
                  </span>
                </button>
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* 1. Quick Actions (Refined Frosted Glass Grid) */}
      <section className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 sm:gap-3.5">
        {quickActions.map((action) => (
          <Link key={action.path} to={action.path} className="group block">
            <div className="h-full min-h-[96px] rounded-2xl bg-slate-900/60 hover:bg-slate-800/75 backdrop-blur-xl border border-white/10 hover:border-white/20 p-3.5 flex flex-col items-center justify-center gap-2.5 transition-all duration-200 active:scale-[0.97]">
              <div className={cn('w-11 h-11 rounded-xl border flex items-center justify-center transition-transform duration-200 group-hover:-translate-y-0.5', action.iconClass)}>
                <action.icon className="w-5 h-5" />
              </div>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-200 group-hover:text-white text-center leading-tight line-clamp-1">
                {action.label}
              </span>
            </div>
          </Link>
        ))}
      </section>

      {/* 2. Primary Balance Card */}
      <section>
        <Card className="bg-slate-900/65 backdrop-blur-2xl border-white/10 rounded-3xl overflow-hidden flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-lg leading-none">{userCountry.flag}</span>
              <CardTitle className="text-slate-300 font-medium text-xs sm:text-sm truncate">
                {t('totalBalance')} ({userCurrency}) · {userCountry.name}
              </CardTitle>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleRefresh}
                aria-label="Refresh balance"
                className={cn('text-slate-400 hover:text-white h-9 w-9 rounded-xl', isRefreshing && 'animate-spin')}
              >
                <RefreshCw className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setShowBalance((v) => !v)}
                aria-label={showBalance ? 'Hide balance' : 'Show balance'}
                className="text-slate-400 hover:text-white h-9 w-9 rounded-xl"
              >
                {showBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </Button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold text-white tabular-nums tracking-tight">
                  {showBalance ? formatCurrencyAmount(localBalance, userCurrency) : '••••••••'}
                </h2>
                <p className="text-xs text-slate-400 mt-1.5 font-mono tabular-nums">
                  {showBalance
                    ? `≈ ${localUsdEquiv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`
                    : 'Tuktak Coin (TC)'}
                </p>
              </div>

              <div className="flex items-center gap-3 self-start sm:self-center text-left sm:text-right border-t sm:border-t-0 sm:border-l border-white/10 pt-3 sm:pt-0 sm:pl-4">
                <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
                <div>
                  <p className="text-[11px] text-slate-400">{t('account_number')}</p>
                  <p className="text-sm font-mono font-semibold text-white tabular-nums">
                    {profile?.phoneNumber || 'Not Set'}
                  </p>
                </div>
              </div>
            </div>

            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="dashboardBalanceFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#ffffff0d" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 12 }} dy={8} />
                  <YAxis hide />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '12px',
                      color: '#fff',
                    }}
                    itemStyle={{ color: '#fff' }}
                  />
                  <Area type="monotone" dataKey="value" stroke="#60a5fa" strokeWidth={2.5} fillOpacity={1} fill="url(#dashboardBalanceFill)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 3. Live Exchange Rate Calculator */}
      <Card className="bg-slate-900/65 backdrop-blur-2xl border-white/10 rounded-3xl p-5 sm:p-7">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 bg-blue-500/15 border border-blue-400/20 rounded-xl flex items-center justify-center shrink-0">
            <ArrowRightLeft className="w-5 h-5 text-blue-300" />
          </div>
          <div>
            <h3 className="text-lg sm:text-xl font-display font-bold text-white">{t('calculator')}</h3>
            <p className="text-xs text-slate-400">লাইভ রেটে দ্রুত হিসাব করুন</p>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-400">
              {t('amount')} ({userCurrency})
            </label>
            <div className="relative">
              <Input
                type="number"
                step="any"
                value={calcAmount}
                onChange={(e) => setCalcAmount(e.target.value)}
                className="bg-white/[0.04] border-white/15 h-14 rounded-2xl text-xl font-mono font-bold text-white pr-16 tabular-nums"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                {userCurrency}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-400">{t('rates')}</label>
            <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {calculatorTargets.map((targetCode) => (
                <button
                  key={targetCode}
                  type="button"
                  onClick={() => setCalcTarget(targetCode)}
                  className={cn(
                    'min-w-[72px] h-14 rounded-2xl font-semibold text-sm transition-colors border shrink-0 px-3 whitespace-nowrap',
                    calcTarget === targetCode
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                  )}
                >
                  {targetCode === 'USD' ? 'TC' : targetCode}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5 p-5 rounded-2xl bg-slate-950/60 border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-400 mb-1">{t('estimated_result')}</p>
            <p className="text-2xl sm:text-3xl font-mono font-bold text-white tabular-nums">
              {calcResult.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
              {calcTarget === 'USD' ? 'TC' : calcTarget}
            </p>
            <p className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
              Tuktak Coin Base: {calcUsdEquiv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC
            </p>
          </div>
          <div className="md:text-right border-t md:border-t-0 border-white/10 pt-3 md:pt-0">
            <p className="text-xs text-slate-400 mb-1">{t('current_rate')}</p>
            <p className="text-sm font-semibold text-blue-300 font-mono tabular-nums">
              {directCrossRate >= 1
                ? `1 ${userCurrency} = ${directCrossRate.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${calcTarget === 'USD' ? 'TC' : calcTarget}`
                : inverseCrossRate > 0
                ? `1 ${calcTarget === 'USD' ? 'TC' : calcTarget} = ${inverseCrossRate.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${userCurrency}`
                : t('rate_not_set')}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
              1 TC = {(usdRates[userCurrency] || 0).toLocaleString()} {userCurrency} · 1 TC = {(usdRates[calcTarget] || 0).toLocaleString()} {calcTarget === 'USD' ? 'TC' : calcTarget}
            </p>
          </div>
        </div>
      </Card>

      {/* 4. Notifications Section */}
      {notifications.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-lg sm:text-xl font-display font-bold text-white">{t('notifications')}</h3>
            <span className="text-xs font-medium text-blue-300 tabular-nums">
              {notifications.filter((n) => !n.read).length} {t('new_notif')}
            </span>
          </div>
          <div className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-white/10 divide-y divide-white/5 overflow-hidden">
            {notifications.map((notif) => (
              <button
                key={notif.id}
                type="button"
                onClick={() => handleNotificationClick(notif)}
                className={cn(
                  'w-full text-left p-4 transition-colors flex gap-3.5 items-start hover:bg-white/[0.04]',
                  notif.read ? 'opacity-70' : 'bg-blue-500/[0.05]'
                )}
              >
                <div className={cn(
                  'w-9 h-9 rounded-xl flex items-center justify-center shrink-0',
                  notif.type === 'transaction' ? 'bg-blue-500/15 text-blue-300' : 'bg-indigo-500/15 text-indigo-300'
                )}>
                  {notif.type === 'transaction' ? <Zap className="w-4 h-4" /> : <Info className="w-4 h-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-start gap-2">
                    <h4 className="font-semibold text-sm text-white truncate">{notif.title}</h4>
                    <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                      {new Date(notif.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 line-clamp-2 mt-0.5">{notif.message}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 5. Recent Transactions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-lg sm:text-xl font-display font-bold text-white">{t('recentTransactions')}</h3>
          <Link to="/wallet">
            <Button variant="ghost" size="sm" className="text-blue-300 hover:text-white font-semibold whitespace-nowrap">
              {t('view_all_history')}
            </Button>
          </Link>
        </div>

        <div className="rounded-3xl bg-slate-900/65 backdrop-blur-2xl border border-white/10 divide-y divide-white/5 overflow-hidden">
          {transactions.length > 0 ? transactions.map((tx, idx) => {
            const isIncoming = tx.type === 'deposit' || tx.type === 'receive' || tx.type === 'add_money' || tx.type === 'cash_in';
            const statusText =
              tx.status === 'accepted' || tx.status === 'processing'
                ? 'Agent Assigned'
                : tx.status === 'waiting_confirmation' || tx.status === 'mark_as_paid'
                ? 'Agent Paid'
                : String(tx.status || '').replace('_', ' ');

            return (
              <div
                key={tx.id || idx}
                onClick={() => handleTransactionClick(tx)}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:p-5 hover:bg-white/[0.03] transition-colors gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className={cn(
                    'w-10 h-10 rounded-xl flex items-center justify-center shrink-0',
                    isIncoming ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                  )}>
                    {isIncoming ? <ArrowDownLeft className="w-5 h-5" /> : <ArrowUpRight className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-white truncate">
                      {tx.type === 'receive' ? tx.senderName || 'Tuktak User' : tx.receiverName || 'System'}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                      <span className="tabular-nums">{new Date(tx.createdAt).toLocaleDateString()}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{tx.type}</span>
                      <span aria-hidden="true">·</span>
                      <span className={cn(
                        'capitalize font-medium',
                        tx.status === 'completed' || tx.status === 'approved' ? 'text-emerald-400' :
                        tx.status === 'pending' ? 'text-amber-300' :
                        tx.status === 'accepted' || tx.status === 'processing' ? 'text-blue-300' : 'text-slate-300'
                      )}>
                        {statusText}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="sm:text-right">
                    <p className={cn(
                      'font-mono font-bold text-base tabular-nums',
                      isIncoming ? 'text-emerald-400' : 'text-white'
                    )}>
                      {isIncoming ? '+' : '-'} {Number(tx.amount || 0).toLocaleString()} {tx.currency}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {t('fee')}: {formatCurrencyAmount(tx.fee || tx.commission_amount || tx.commissionAmount || 0, tx.currency || userCurrency)}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-500 shrink-0 hidden sm:block" />
                </div>
              </div>
            );
          }) : (
            <div className="text-center py-14 px-4 space-y-3">
              <History className="w-12 h-12 text-slate-600 mx-auto" />
              <p className="text-slate-400 text-sm font-medium">{t('noTransactions')}</p>
              <Link to="/send">
                <Button size="sm" className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl h-9 px-4">
                  {t('sendMoney')}
                </Button>
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Transaction Detail Modal */}
      <AnimatePresence>
        {selectedTransaction && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedTransaction(null)}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-md"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              className="relative w-full max-w-md bg-slate-900 border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl overflow-hidden"
            >
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-lg font-display font-bold text-white">{t('transactionDetails')}</h2>
                <Button variant="ghost" size="icon" onClick={() => setSelectedTransaction(null)} className="text-slate-400 hover:text-white">
                  <EyeOff className="w-5 h-5" />
                </Button>
              </div>

              <div className="space-y-5">
                <div className="flex flex-col items-center text-center p-5 bg-white/[0.04] rounded-2xl border border-white/10">
                  <div className={cn(
                    'w-14 h-14 rounded-2xl flex items-center justify-center mb-3',
                    selectedTransaction.type === 'deposit' || selectedTransaction.type === 'receive' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                  )}>
                    {selectedTransaction.type === 'deposit' || selectedTransaction.type === 'receive' ? <ArrowDownLeft className="w-7 h-7" /> : <ArrowUpRight className="w-7 h-7" />}
                  </div>
                  <h3 className="text-2xl font-mono font-bold tabular-nums text-white">
                    {selectedTransaction.type === 'deposit' || selectedTransaction.type === 'receive' ? '+' : '-'} {Number(selectedTransaction.amount || 0).toLocaleString()} {selectedTransaction.currency}
                  </h3>
                  <p className={cn(
                    'mt-1.5 text-xs font-semibold capitalize',
                    selectedTransaction.status === 'completed' ? 'text-emerald-400' :
                    selectedTransaction.status === 'pending' ? 'text-amber-300' : 'text-rose-400'
                  )}>
                    {selectedTransaction.status}
                  </p>
                </div>

                <div className="space-y-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">{t('transactionId')}</span>
                    <span className="font-mono text-white">#{selectedTransaction.id?.substring(0, 12)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">{t('date')}</span>
                    <span className="text-white tabular-nums">{new Date(selectedTransaction.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">{t('type')}</span>
                    <span className="text-white capitalize">{selectedTransaction.type}</span>
                  </div>
                  {selectedTransaction.receiverInfo && selectedTransaction.receiverInfo.bankName && (
                    <div className="pt-3 border-t border-white/10 space-y-2.5">
                      <p className="text-xs font-semibold text-slate-400">{t('receiver_details')}</p>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">{t('name')}</span>
                        <span className="text-white">{selectedTransaction.receiverInfo.name}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">{t('bank')}</span>
                        <span className="text-white">{selectedTransaction.receiverInfo.bankName}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">{t('account')}</span>
                        <span className="font-mono text-white">{selectedTransaction.receiverInfo.accountNumber}</span>
                      </div>
                    </div>
                  )}
                </div>

                <Button
                  type="button"
                  onClick={() => setSelectedTransaction(null)}
                  className="w-full h-11 bg-white/10 hover:bg-white/20 text-white rounded-xl font-semibold"
                >
                  {t('close')}
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

