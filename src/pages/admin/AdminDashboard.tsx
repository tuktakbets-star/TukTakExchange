import React, { useState, useEffect, useMemo } from 'react';
import { supabaseService, select } from '../../lib/supabaseService';
import { useTranslation } from 'react-i18next';
import { 
  Users, 
  Wallet, 
  Send, 
  ArrowUpRight, 
  Zap, 
  TrendingUp, 
  AlertTriangle,
  MessageSquare,
  Bell,
  Heart,
  ArrowDownLeft,
  ArrowRight,
  ShieldCheck,
  RefreshCw
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useUsdRates } from '@/hooks/useUsdRates';
import { formatCurrencyAmount } from '@/lib/currencyConfig';

export default function AdminDashboard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { convert } = useUsdRates();
  const [walletsList, setWalletsList] = useState<any[]>([]);
  const [subAdminsList, setSubAdminsList] = useState<any[]>([]);
  const [txList, setTxList] = useState<any[]>([]);
  const [stats, setStats] = useState({
    users: 0,
    pendingDeposits: 0,
    pendingSends: 0,
    pendingWithdraws: 0,
    pendingRecharges: 0,
    pendingExchanges: 0,
    pendingKYC: 0,
    disputes: 0,
    messages: 0,
    notifications: 0,
    rates: [] as any[]
  });
  const [pendingKYCList, setPendingKYCList] = useState<any[]>([]);
  const [recentActivity, setRecentActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let userKycMap: Record<string, string> = {};
    let latestKycRows: any[] = [];

    const recomputePendingKyc = () => {
      const hasUsersLoaded = Object.keys(userKycMap).length > 0;
      const pending = latestKycRows.filter((k: any) => {
        const st = String(k.status || '').toLowerCase();
        if (st !== 'pending' && st !== 'submitted') return false;
        if (!hasUsersLoaded) return true;
        const userStatus = userKycMap[String(k.uid || '')];
        if (!userStatus) return false; // orphaned submission from deleted user
        return userStatus !== 'verified' && userStatus !== 'rejected';
      });
      setStats(prev => ({ ...prev, pendingKYC: pending.length }));
      setPendingKYCList(pending.slice(0, 5));
    };

    const unsubUsers = supabaseService.subscribeToCollection('users', [select('uid, kyc_status')], (data) => {
      const nextMap: Record<string, string> = {};
      (data || []).forEach((u: any) => {
        if (u?.uid) nextMap[String(u.uid)] = String(u.kyc_status || 'none').toLowerCase();
      });
      userKycMap = nextMap;
      setStats(prev => ({ ...prev, users: data.length }));
      recomputePendingKyc();
    });

    const unsubWallets = supabaseService.subscribeToCollection('wallets', [select('id, currency, balance')], (walletsData) => {
      setWalletsList(walletsData || []);
      supabaseService.getCollection('sub_admins', [select('id, wallet_balance, balance_type')]).then(subAdminsData => {
        setSubAdminsList(subAdminsData || []);
      });
    });

    const unsubTX = supabaseService.subscribeToCollection('transactions', [select('id, type, status, amount, currency, created_at')], (data) => {
      setTxList(data || []);
      const activeStatuses = ['pending', 'accepted', 'processing', 'waiting_confirmation', 'mark_as_paid'];
      const pendingD = data.filter((tx: any) => (tx.type === 'deposit' || tx.type === 'cash_in' || tx.type === 'add_money') && activeStatuses.includes(tx.status)).length;
      const pendingS = data.filter((tx: any) => tx.type === 'send' && activeStatuses.includes(tx.status)).length;
      const pendingW = data.filter((tx: any) => tx.type === 'withdraw' && activeStatuses.includes(tx.status)).length;
      const pendingR = data.filter((tx: any) => tx.type === 'recharge' && activeStatuses.includes(tx.status)).length;
      const pendingE = data.filter((tx: any) => tx.type === 'exchange' && activeStatuses.includes(tx.status)).length;
      const disputes = data.filter((tx: any) => tx.status === 'disputed').length;

      setStats(prev => ({ 
        ...prev, 
        pendingDeposits: pendingD,
        pendingSends: pendingS,
        pendingWithdraws: pendingW,
        pendingRecharges: pendingR,
        pendingExchanges: pendingE,
        disputes
      }));
      setRecentActivity(
        data.sort((a, b) => new Date(b.created_at || b.createdAt || 0).getTime() - new Date(a.created_at || a.createdAt || 0).getTime())
        .slice(0, 8).map(tx => ({
          ...tx,
          amount: Number(tx.amount) || 0
        }))
      );
    });

    const unsubRates = supabaseService.subscribeToCollection('rates', [], (data) => {
      setStats(prev => ({ ...prev, rates: data }));
    });

    const unsubMessages = supabaseService.subscribeToCollection('chats', [select('id')], (data) => {
      setStats(prev => ({ ...prev, messages: data.length }));
    });

    const unsubNotifications = supabaseService.subscribeToCollection('notifications', [select('id')], (data) => {
      setStats(prev => ({ ...prev, notifications: data.length }));
    });

    const unsubKYC = supabaseService.subscribeToCollection('kyc_submissions', [select('id, uid, status, user_name, user_email, submitted_at')], (data) => {
      latestKycRows = Array.isArray(data) ? data : [];
      recomputePendingKyc();
    });

    setLoading(false);
    return () => {
      unsubUsers();
      unsubWallets();
      unsubTX();
      unsubRates();
      unsubMessages();
      unsubNotifications();
      unsubKYC();
    };
  }, []);

  const totalBalanceUsd = useMemo(() => {
    const userTotal = walletsList.reduce((acc, curr) => {
      return acc + convert(Number(curr.balance) || 0, curr.currency || 'USD', 'USD');
    }, 0);
    const subAdminTotal = subAdminsList.reduce((acc, curr) => {
      const balance = curr.walletBalance ?? curr.wallet_balance ?? curr.vndBalance ?? curr.vnd_balance ?? 0;
      const saCurr = curr.balanceType || curr.balance_type || 'VND';
      return acc + convert(Number(balance) || 0, saCurr, 'USD');
    }, 0);
    return userTotal + subAdminTotal;
  }, [walletsList, subAdminsList, convert]);

  const { todayVolumeUsd, donationsUsd } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const vol = txList
      .filter((tx: any) => (tx.status === 'completed' || tx.status === 'approved') && new Date(tx.created_at || tx.createdAt) >= today)
      .reduce((acc, curr) => acc + convert(Number(curr.amount) || 0, curr.currency || 'USD', 'USD'), 0);
    const don = txList
      .filter((tx: any) => tx.type === 'donation')
      .reduce((acc, curr) => acc + convert(Number(curr.amount) || 0, curr.currency || 'USD', 'USD'), 0);
    return { todayVolumeUsd: vol, donationsUsd: don };
  }, [txList, convert]);

  const statCards = [
    { label: t('totalUsers'), value: stats.users, icon: Users, color: 'text-blue-500', bg: 'bg-blue-500/10', path: '/admin-dashboard/users' },
    { label: t('totalBalance'), value: `${totalBalanceUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`, icon: Wallet, color: 'text-emerald-500', bg: 'bg-emerald-500/10', path: '/admin-dashboard/users' },
    { label: t('today_volume', "Today's Volume"), value: `${todayVolumeUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`, icon: TrendingUp, color: 'text-blue-400', bg: 'bg-blue-400/10', path: '/admin-dashboard' },
    { label: t('pendingDeposits'), value: stats.pendingDeposits, icon: ArrowDownLeft, color: 'text-yellow-500', bg: 'bg-yellow-500/10', path: '/admin-dashboard/deposits' },
    { label: t('pendingSends'), value: stats.pendingSends, icon: Send, color: 'text-purple-500', bg: 'bg-purple-500/10', path: '/admin-dashboard/send-money' },
    { label: t('pendingWithdraws'), value: stats.pendingWithdraws, icon: ArrowUpRight, color: 'text-orange-500', bg: 'bg-orange-500/10', path: '/admin-dashboard/withdraw' },
    { label: t('pendingRecharges'), value: stats.pendingRecharges, icon: Zap, color: 'text-cyan-500', bg: 'bg-cyan-500/10', path: '/admin-dashboard/recharge' },
    { label: 'Pending Exchanges', value: stats.pendingExchanges, icon: RefreshCw, color: 'text-orange-400', bg: 'bg-orange-400/10', path: '/admin-dashboard/exchange' },
    { label: 'Pending KYC', value: stats.pendingKYC, icon: ShieldCheck, color: 'text-rose-500', bg: 'bg-rose-500/10', path: '/admin-dashboard/users' },
    { label: t('totalDonations'), value: `${donationsUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`, icon: Heart, color: 'text-pink-500', bg: 'bg-pink-500/10', path: '/admin-dashboard' },
    { label: t('reports_disputes'), value: stats.disputes, icon: AlertTriangle, color: 'text-red-500', bg: 'bg-red-500/10', path: '/admin-dashboard/disputes' },
    { label: t('messages'), value: stats.messages, icon: MessageSquare, color: 'text-indigo-500', bg: 'bg-indigo-500/10', path: '/admin-dashboard/messages' },
    { label: t('notifications'), value: stats.notifications, icon: Bell, color: 'text-amber-500', bg: 'bg-amber-500/10', path: '/admin-dashboard/notifications' },
  ];

  return (
    <div className="space-y-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold">{t('systemOverview')}</h1>
          <p className="text-slate-400 mt-1">{t('realTimeStats')}</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-4 py-2 bg-green-500/10 border border-green-500/20 rounded-full text-green-500 text-xs font-bold uppercase tracking-wider">
            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
            {t('systemLive')}
          </div>
          <Button variant="confirm" className="rounded-xl">
            {t('download_report')}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6">
        {statCards.map((card, idx) => (
          <motion.div
            key={idx}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.05 }}
            onClick={() => navigate(card.path)}
            className="cursor-pointer group"
          >
            <Card className="glass-dark border-white/5 rounded-[2rem] hover:border-white/10 transition-all duration-300 group-hover:-translate-y-1">
              <CardContent className="p-6">
                <div className={cn("w-12 h-12 rounded-2xl flex items-center justify-center mb-4 transition-transform group-hover:scale-110", card.bg)}>
                  <card.icon className={cn("w-6 h-6", card.color)} />
                </div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">{card.label}</p>
                <p className="text-2xl font-display font-bold truncate">{card.value}</p>
              </CardContent>
            </Card>
          </motion.div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        <Card className="lg:col-span-2 glass-dark border-white/5 rounded-[2.5rem] p-8">
          <div className="flex items-center justify-between mb-8">
            <h3 className="text-xl font-display font-bold">Recent Activity</h3>
            <Button variant="ghost" className="text-slate-400 hover:text-white" onClick={() => navigate('/admin-dashboard/deposits')}>View All</Button>
          </div>
          <div className="space-y-4">
            {recentActivity.length === 0 ? (
              <div className="text-center py-12 text-slate-500">No recent activity</div>
            ) : (
              recentActivity.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between p-4 bg-white/5 rounded-2xl border border-white/5 hover:border-white/10 transition-colors group">
                  <div className="flex items-center gap-4">
                    <div className={cn(
                      "w-12 h-12 rounded-xl flex items-center justify-center",
                      tx.status === 'completed' ? "bg-green-500/10 text-green-500" :
                      tx.status === 'pending' ? "bg-yellow-500/10 text-yellow-500" :
                      "bg-blue-500/10 text-blue-500"
                    )}>
                      {tx.type === 'withdraw' ? <ArrowUpRight className="w-6 h-6" /> : <ArrowDownLeft className="w-6 h-6" />}
                    </div>
                    <div>
                      <p className="font-bold capitalize">{tx.type.replace('_', ' ')}</p>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest font-mono">#{tx.id.slice(0, 8)}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-sm">{formatCurrencyAmount(tx.amount, tx.currency || 'USD')} {tx.currency || ''}</p>
                    <p className="text-[10px] text-slate-500">{new Date(tx.createdAt || tx.created_at).toLocaleTimeString()}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8">
          <div className="flex items-center justify-between mb-8">
            <h3 className="text-xl font-display font-bold">Pending KYC Applications</h3>
            <Button variant="ghost" className="text-slate-400 hover:text-white" onClick={() => navigate('/admin-dashboard/users')}>View All</Button>
          </div>
          <div className="space-y-4">
            {pendingKYCList.length === 0 ? (
              <div className="text-center py-12 text-slate-500">No pending KYC applications</div>
            ) : (
              pendingKYCList.map((kyc) => (
                <div key={kyc.id} className="flex items-center justify-between p-4 bg-white/5 rounded-2xl border border-white/5 hover:border-white/10 transition-colors group">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
                      <ShieldCheck className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="font-bold">{kyc.userName || 'Anonymous'}</p>
                      <p className="text-xs text-slate-500 uppercase tracking-widest">{kyc.userEmail}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="text-[10px] text-slate-500 hidden sm:block">
                      {kyc.submittedAt ? new Date(kyc.submittedAt).toLocaleString() : 'N/A'}
                    </p>
                    <Button 
                      size="sm" 
                      variant="confirm" 
                      className="rounded-xl h-9 px-4"
                      onClick={() => navigate('/admin-dashboard/users')}
                    >
                      Review
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8">
          <h3 className="text-xl font-display font-bold mb-8">{t('rates')}</h3>
          <div className="space-y-6">
            {stats.rates.map((rate, idx) => (
              <div key={idx} className="flex items-center justify-between p-5 bg-white/5 rounded-2xl border border-white/5">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 bg-red-600/10 rounded-xl flex items-center justify-center font-bold text-red-500 text-xs">{rate.base === 'USD' || !rate.base ? 'TC' : rate.base}</div>
                  <ArrowRight className="w-4 h-4 text-slate-600" />
                  <div className="w-10 h-10 bg-purple-500/10 rounded-xl flex items-center justify-center font-bold text-purple-500 text-xs">{rate.target}</div>
                </div>
                <div className="text-right">
                  <p className="font-display font-bold text-lg">{rate.rate}</p>
                  <p className="text-[10px] text-slate-500 uppercase tracking-widest">{t('updatedToday')}</p>
                </div>
              </div>
            ))}
            <Button 
              variant="next"
              className="w-full h-14 rounded-2xl font-bold"
              onClick={() => navigate('/admin-dashboard/rates')}
            >
              {t('manageRates')}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
