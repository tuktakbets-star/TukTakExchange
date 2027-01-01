import React, { useState, useEffect, useCallback } from 'react';
import { supabaseService, where, select } from '../../lib/supabaseService';
import { useTranslation } from 'react-i18next';
import { Mail, Phone, Calendar, Shield, ShieldAlert, AlertTriangle, X, Search, UserPlus, Edit2, Ban, CheckCircle2, Wallet, MoreVertical, Users, Trash2, ShieldCheck, ArrowLeft, Loader2, Lock, Unlock } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmModal } from '@/components/ConfirmModal';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger 
} from '@/components/ui/dropdown-menu';
import {
  resolveUserCountry,
  formatCurrencyAmount,
  SENDER_COUNTRIES,
  PAYOUT_CURRENCIES,
  getCountryByCodeOrName
} from '@/lib/currencyConfig';
import { useUsdRates } from '@/hooks/useUsdRates';

export default function AdminUsers() {
  const { t } = useTranslation();
  const { convert } = useUsdRates();
  const [users, setUsers] = useState<any[]>([]);
  const [wallets, setWallets] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [selectedKYC, setSelectedKYC] = useState<any>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'view' | 'edit' | 'add' | 'balance' | 'kyc_review'>('view');
  const [loading, setLoading] = useState(true);
  const [loadingUserDetails, setLoadingUserDetails] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState<any>(null);
  const [overrideCountryCode, setOverrideCountryCode] = useState<string>('SA');
  const [savingCountry, setSavingCountry] = useState(false);

  const loadUsersAndWallets = useCallback(async (isInitial = false) => {
    try {
      const { data: sessionData } = await supabaseService.client.auth.getSession();
      const accessToken = sessionData?.session?.access_token;

      if (accessToken) {
        const resp = await fetch('/api/admin/users-list', {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (resp.ok) {
          const json = await resp.json();
          if (json?.success && Array.isArray(json.users)) {
            setUsers(json.users);
            if (Array.isArray(json.wallets)) setWallets(json.wallets);
            if (isInitial) setLoading(false);
            return;
          }
        }
      }

      // Lightweight client-side fallback (explicit columns without base64 blobs)
      const [lightUsers, lightWallets] = await Promise.all([
        supabaseService.getCollection('users', [
          select('uid,email,display_name,phone_number,account_number,role,kyc_status,created_at,kyc_country_code:kyc_data->>countryCode,kyc_country_code_alt:kyc_data->>country_code,kyc_country:kyc_data->>country,kyc_currency:kyc_data->>currency')
        ]),
        supabaseService.getCollection('wallets', [
          select('id,uid,currency,balance,pending_locked')
        ]),
      ]);

      setUsers(
        (lightUsers || []).map((u: any) => {
          const cc = u.kycCountryCode || u.kycCountryCodeAlt || u.countryCode;
          const cn = u.kycCountry || u.country;
          const cu = u.kycCurrency || u.currency;
          return {
            ...u,
            ...(cc ? { countryCode: cc } : {}),
            ...(cn ? { country: cn } : {}),
            ...(cu ? { currency: cu } : {}),
            ...(cc || cn || cu ? { kycData: { countryCode: cc, country: cn, currency: cu } } : {}),
          };
        })
      );
      setWallets(lightWallets || []);
    } catch (err) {
      console.warn('Error loading lightweight users list:', err);
    } finally {
      if (isInitial) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsersAndWallets(true);

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        loadUsersAndWallets(false);
      }, 450);
    };

    const channel = (supabaseService.client as any)
      .channel(`admin_users_light:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallets' }, scheduleRefresh)
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      (supabaseService.client as any).removeChannel(channel);
    };
  }, [loadUsersAndWallets]);

  const handleOpenViewUser = async (user: any, userWallets: any[]) => {
    setSelectedUser(user);
    const rc = resolveUserCountry(user, userWallets);
    setOverrideCountryCode(rc.code);
    setModalMode('view');
    setIsModalOpen(true);
    setLoadingUserDetails(true);
    try {
      const { data: fullUser } = await supabaseService.getDocument('users', user.uid);
      if (fullUser) {
        const mergedKycData = {
          ...(fullUser.kycData || fullUser.kyc_data || {}),
          ...(user.kycData || {}),
        };
        const merged = {
          ...user,
          ...fullUser,
          kycData: mergedKycData,
        };
        setSelectedUser(merged);
        setOverrideCountryCode(resolveUserCountry(merged, userWallets).code);
      }
    } catch (err) {
      console.warn('Failed to fetch full user details:', err);
    } finally {
      setLoadingUserDetails(false);
    }
  };

  const handleReviewKYC = async (user: any) => {
    const loadingToast = toast.loading('Loading KYC documents...');
    try {
      const [userSubmissions, fullUserRes] = await Promise.all([
        supabaseService.getCollection('kyc_submissions', [where('uid', '==', user.uid)]),
        supabaseService.getDocument('users', user.uid),
      ]);
      const fullUser = fullUserRes?.data ? { ...user, ...fullUserRes.data } : user;
      const kyc = (userSubmissions || []).find(
        (k: any) => k.status === 'pending' || k.status === 'submitted' || k.status === 'none'
      ) || (userSubmissions || [])[0];

      toast.dismiss(loadingToast);

      if (kyc && (kyc.passport_url || kyc.passportImage || kyc.passportUrl)) {
        setSelectedUser(fullUser);
        setSelectedKYC({
          ...kyc,
          passportUrl: kyc.passport_url || kyc.passportUrl || kyc.passportImage,
          selfieUrl: kyc.selfie_url || kyc.selfieUrl || kyc.selfieImage
        });
        setModalMode('kyc_review');
        setIsModalOpen(true);
      } else if (fullUser.kyc_data || fullUser.kycData) {
        setSelectedUser(fullUser);
        const kycData = fullUser.kyc_data || fullUser.kycData;
        setSelectedKYC({
          id: fullUser.uid,
          uid: fullUser.uid,
          passportUrl: kycData.passport_url || kycData.passportUrl || kycData.passportImage || fullUser.passport_image || fullUser.passportImage,
          selfieUrl: kycData.selfie_url || kycData.selfieUrl || kycData.selfieImage || fullUser.selfie_image || fullUser.selfieImage,
          status: fullUser.kyc_status || fullUser.kycStatus || 'pending',
          userName: fullUser.display_name || fullUser.displayName,
          userEmail: fullUser.email
        });
        setModalMode('kyc_review');
        setIsModalOpen(true);
      } else if (fullUser.passport_image || fullUser.passportImage || fullUser.selfie_image || fullUser.selfieImage) {
        setSelectedUser(fullUser);
        setSelectedKYC({
          id: fullUser.uid,
          uid: fullUser.uid,
          passportUrl: fullUser.passport_image || fullUser.passportImage,
          selfieUrl: fullUser.selfie_image || fullUser.selfieImage,
          status: fullUser.kyc_status || fullUser.kycStatus || 'pending',
          userName: fullUser.display_name || fullUser.displayName,
          userEmail: fullUser.email
        });
        setModalMode('kyc_review');
        setIsModalOpen(true);
      } else {
        toast.error('No KYC submission documents found for this user');
      }
    } catch (err) {
      toast.dismiss(loadingToast);
      toast.error('Failed to load KYC documents');
    }
  };

  const syncUserKycSubmissions = async (userId: string, status: string, extraFields: Record<string, any> = {}) => {
    try {
      const subs = await supabaseService.getCollection('kyc_submissions', [
        where('uid', '==', userId),
      ]);
      const targets = (subs || []).filter((s: any) => s?.id && s.status !== status);
      await Promise.all(
        targets.map((s: any) =>
          supabaseService.updateDocument('kyc_submissions', s.id, {
            status,
            ...extraFields,
          })
        )
      );
    } catch {
      // ignore if user has no kyc_submissions rows
    }
  };

  const handleApproveKYC = async (kycId: string, userId: string) => {
    try {
      const nowIso = new Date().toISOString();
      if (kycId && kycId !== userId) {
        await supabaseService.updateDocument('kyc_submissions', kycId, { status: 'verified', verified_at: nowIso });
      }
      await syncUserKycSubmissions(userId, 'verified', { verified_at: nowIso });
      await supabaseService.updateDocument('users', userId, { kyc_status: 'verified' });
      toast.success('KYC Approved');
      setIsModalOpen(false);
    } catch (error) {
      toast.error('Approval failed');
    }
  };

  const handleRejectKYC = async (kycId: string, userId: string) => {
    try {
      const nowIso = new Date().toISOString();
      if (kycId && kycId !== userId) {
        await supabaseService.updateDocument('kyc_submissions', kycId, { status: 'rejected', rejected_at: nowIso });
      }
      await syncUserKycSubmissions(userId, 'rejected', { rejected_at: nowIso });
      await supabaseService.updateDocument('users', userId, { kyc_status: 'rejected' });
      toast.success('KYC Rejected');
      setIsModalOpen(false);
    } catch (error) {
      toast.error('Rejection failed');
    }
  };

  const handleDeleteUser = async (user: any) => {
    setConfirmConfig({
      title: 'Delete User Account',
      description: 'Are you sure you want to PERMANENTLY delete this user? This action will remove all profile data, wallets, transactions, and KYC records. This CANNOT be undone.',
      variant: 'danger',
      onConfirm: async () => {
        const loadingToast = toast.loading('Deleting user data...');
        try {
          // 1. Delete associated wallets
          const userWallets = wallets.filter(w => w.uid === user.uid);
          await Promise.all(userWallets.map(w => supabaseService.deleteDocument('wallets', w.id)));

          // 2. Delete KYC Submissions
          const kycData = await supabaseService.getCollection('kyc_submissions', [
            where('uid', '==', user.uid)
          ]);
          await Promise.all(kycData.map(k => supabaseService.deleteDocument('kyc_submissions', k.id)));

          // 3. Delete Transactions
          const transactionsData = await supabaseService.getCollection('transactions', [
            where('uid', '==', user.uid)
          ]);
          await Promise.all(transactionsData.map(t => supabaseService.deleteDocument('transactions', t.id)));

          // 4. Delete Notifications
          const notificationsData = await supabaseService.getCollection('notifications', [
            where('uid', '==', user.uid)
          ]);
          await Promise.all(notificationsData.map(n => supabaseService.deleteDocument('notifications', n.id)));

          // 5. Delete from users table last
          await supabaseService.deleteDocument('users', user.uid);

          toast.dismiss(loadingToast);
          toast.success('User and all associated data deleted successfully.');
        } catch (error) {
          toast.dismiss(loadingToast);
          console.error("Delete operation failed:", error);
          toast.error('Failed to delete user fully');
        }
      }
    });
    setIsConfirmOpen(true);
  };

  const handleBanUnban = async (user: any) => {
    setConfirmConfig({
      title: user.status === 'banned' ? t('unban_user') : t('ban_user'),
      description: user.status === 'banned' ? t('unban_confirm_msg') : t('ban_confirm_msg'),
      variant: user.status === 'banned' ? 'primary' : 'danger',
      onConfirm: async () => {
        try {
          const newStatus = user.status === 'banned' ? 'active' : 'banned';
          await supabaseService.updateDocument('users', user.uid, { status: newStatus });
          toast.success(t('completed'));
        } catch (error) {
          toast.error(t('operation_failed'));
        }
      }
    });
    setIsConfirmOpen(true);
  };

  const handleUnlockWallet = (wallet: any) => {
    const lockedAmt = Number(wallet?.pendingLocked ?? wallet?.pending_locked ?? 0);
    if (!wallet?.id || lockedAmt <= 0) return;

    setConfirmConfig({
      title: `Unlock ${wallet.currency} Balance`,
      description: `Are you sure you want to release ${formatCurrencyAmount(lockedAmt, wallet.currency)} ${wallet.currency} from locked status back to available balance? Only do this if there is no active pending order for this amount.`,
      variant: 'primary',
      onConfirm: async () => {
        try {
          const res = await supabaseService.updateDocument('wallets', wallet.id, {
            pending_locked: 0,
            updated_at: new Date().toISOString(),
          });
          if (!res.success) {
            throw new Error(res.error?.message || 'Failed to unlock balance');
          }
          setWallets((prev) =>
            prev.map((item) =>
              item.id === wallet.id ? { ...item, pendingLocked: 0, pending_locked: 0 } : item
            )
          );
          toast.success(`Unlocked ${formatCurrencyAmount(lockedAmt, wallet.currency)} ${wallet.currency}`);
        } catch (err: any) {
          toast.error(err?.message || 'Could not unlock balance');
        }
      },
    });
    setIsConfirmOpen(true);
  };

  const handleUpdateBalance = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const amount = parseFloat(formData.get('amount') as string);
    const currency = formData.get('currency') as string;
    const type = formData.get('type') as string; // 'add' or 'set'

    try {
      const walletId = `${selectedUser.uid}_${currency}`;
      const wallet = wallets.find(w => w.id === walletId);
      const currentBalance = Number(wallet?.balance) || 0;
      const newBalance = type === 'add' ? currentBalance + amount : amount;

      await supabaseService.setDocument('wallets', walletId, {
        uid: selectedUser.uid,
        currency,
        balance: newBalance,
        updated_at: new Date().toISOString()
      });

      // Log the manual adjustment
      await supabaseService.addDocument('transactions', {
        uid: selectedUser.uid,
        type: 'adjustment',
        amount,
        currency,
        status: 'completed',
        created_at: new Date().toISOString(),
        description: t('manual_balance_adjustment_desc', { type: type === 'add' ? t('addition') : t('update') })
      });

      toast.success(t('completed'));
      setIsModalOpen(false);
    } catch (error) {
      toast.error(t('operation_failed'));
    }
  };

  const handleUpdateKYC = async (user: any, status: string) => {
    try {
      const nowIso = new Date().toISOString();
      await supabaseService.updateDocument('users', user.uid, { kyc_status: status });
      const extra: Record<string, any> =
        status === 'verified'
          ? { verified_at: nowIso }
          : status === 'rejected'
            ? { rejected_at: nowIso }
            : {};
      await syncUserKycSubmissions(user.uid, status, extra);
      toast.success(t('kyc_status_updated', { status }));
    } catch (error) {
      toast.error(t('kyc_update_failed'));
    }
  };

  const handleOverrideCountry = async () => {
    if (!selectedUser) return;
    const countryMeta = getCountryByCodeOrName(overrideCountryCode);
    if (!countryMeta) {
      toast.error('Please select a valid country');
      return;
    }
    setSavingCountry(true);
    try {
      const existingKycData =
        (selectedUser.kycData && typeof selectedUser.kycData === 'object' ? selectedUser.kycData : null) ||
        (selectedUser.kyc_data && typeof selectedUser.kyc_data === 'object' ? selectedUser.kyc_data : null) ||
        {};

      let mergedKycData: any = {
        ...existingKycData,
        countryCode: countryMeta.code,
        country: countryMeta.name,
        currency: countryMeta.currency,
        countryLocked: true,
        countryUpdatedAt: new Date().toISOString(),
      };

      let saved = false;
      try {
        const { data: sessionData } = await supabaseService.client.auth.getSession();
        const accessToken = sessionData?.session?.access_token;
        if (accessToken) {
          const resp = await fetch('/api/admin/override-country', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              targetUid: selectedUser.uid,
              countryCode: countryMeta.code,
              country: countryMeta.name,
              currency: countryMeta.currency,
            }),
          });
          if (resp.ok) {
            const json = await resp.json();
            if (json?.success) {
              saved = true;
              if (json.kycData) mergedKycData = json.kycData;
            }
          }
        }
      } catch (apiErr) {
        console.warn('Server override-country fallback to client update:', apiErr);
      }

      if (!saved) {
        const res = await supabaseService.updateDocument('users', selectedUser.uid, {
          kycData: mergedKycData,
          country_code: countryMeta.code,
          country: countryMeta.name,
          currency: countryMeta.currency,
        });
        if (!res.success) {
          throw new Error(res.error?.message || 'Failed to update user country');
        }
      }

      const targetWalletId = `${selectedUser.uid}_${countryMeta.currency}`;
      const exists = wallets.find(w => w.id === targetWalletId);
      if (!exists) {
        await supabaseService.setDocument('wallets', targetWalletId, {
          uid: selectedUser.uid,
          currency: countryMeta.currency,
          balance: 0,
          pending_locked: 0,
          updated_at: new Date().toISOString()
        });
      }

      const updatedUser = {
        ...selectedUser,
        countryCode: countryMeta.code,
        country_code: countryMeta.code,
        country: countryMeta.name,
        currency: countryMeta.currency,
        countryLocked: true,
        kycData: mergedKycData,
      };
      setSelectedUser(updatedUser);
      setUsers((prev) => prev.map((u) => (u.uid === selectedUser.uid ? { ...u, ...updatedUser } : u)));
      setOverrideCountryCode(countryMeta.code);
      toast.success(`User country updated to ${countryMeta.name} (${countryMeta.currency})`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update user country');
    } finally {
      setSavingCountry(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const email = formData.get('email') as string;
    const displayName = formData.get('displayName') as string;
    const password = formData.get('password') as string;
    const role = formData.get('role') as string;

    try {
      // Note: In a real app, you'd use Firebase Admin SDK to create the user in Auth
      // Here we just create the profile document
      const uid = `manual_${Date.now()}`;
      await supabaseService.setDocument('users', uid, {
        uid,
        email,
        displayName,
        role,
        status: 'active',
        kycStatus: 'none',
        createdAt: new Date().toISOString()
      });
      toast.success(t('user_created_auth_note'));
      setIsModalOpen(false);
    } catch (error) {
      toast.error(t('user_create_failed'));
    }
  };

  const filteredUsers = users.filter(u => 
    u.displayName?.toLowerCase().includes(searchQuery.toLowerCase()) || 
    u.email?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    u.uid?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold">{t('totalUsers')}</h1>
          <p className="text-slate-400 mt-1">{t('realTimeStats')}</p>
        </div>
        <Button 
          variant="confirm"
          className="h-12 px-6 rounded-2xl shadow-lg shadow-green-600/20"
          onClick={() => {
            setModalMode('add');
            setIsModalOpen(true);
          }}
        >
          <UserPlus className="w-5 h-5 mr-2" />
          {t('register')}
        </Button>
      </div>

      <Card className="glass-dark border-white/5 rounded-[2.5rem] overflow-hidden">
        <div className="p-8 border-b border-white/5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <h3 className="text-xl font-display font-bold">{t('totalUsers')}</h3>
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <Input 
              placeholder={t('search')} 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-11 bg-white/5 border-white/10 w-full md:w-96 h-11 rounded-2xl" 
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="text-slate-500 text-[10px] uppercase tracking-[0.2em] border-b border-white/5">
                <th className="px-8 py-5">{t('totalUsers')}</th>
                <th className="px-8 py-5">{t('type')} / {t('status')}</th>
                <th className="px-8 py-5">{t('totalBalance')}</th>
                <th className="px-8 py-5">{t('kyc_status')}</th>
                <th className="px-8 py-5 text-right">{t('quickActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-8 py-14 text-center text-slate-400">
                    <div className="flex items-center justify-center gap-3">
                      <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                      <span className="text-sm font-medium">{t('loading', 'Loading users...')}</span>
                    </div>
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-8 py-14 text-center text-slate-500 text-sm">
                    {t('no_users_found', 'No users found')}
                  </td>
                </tr>
              ) : null}
              <AnimatePresence mode="popLayout">
                {!loading && filteredUsers.map((user) => {
                  const userWallets = wallets.filter(w => w.uid === user.uid);
                  const userCountry = resolveUserCountry(user, userWallets);
                  const activeWallet = userWallets.find(w => w.currency === userCountry.currency);
                  const bal = Number(activeWallet?.balance || 0);
                  const usdBal = convert(bal, userCountry.currency, 'USD');
                  return (
                    <motion.tr 
                      key={user.uid}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="hover:bg-white/5 transition-colors group"
                    >
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center font-bold text-slate-400 border border-white/5">
                            {user.displayName?.charAt(0)}
                          </div>
                          <div>
                            <p className="font-bold text-sm">{user.displayName || t('unknown')}</p>
                            <p className="text-[10px] text-slate-500">{user.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-8 py-6">
                        <div className="flex flex-col gap-1">
                          <Badge variant="outline" className={cn(
                            "w-fit text-[10px] uppercase tracking-wider",
                            user.role === 'admin' ? "border-red-500/50 text-red-500 bg-red-500/5" : "border-blue-500/50 text-blue-500 bg-blue-500/5"
                          )}>
                            {user.role === 'admin' ? t('admin') : t('user')}
                          </Badge>
                          <Badge className={cn(
                            "w-fit text-[10px] uppercase tracking-wider",
                            user.status === 'banned' ? "bg-red-600" : "bg-green-600"
                          )}>
                            {user.status === 'banned' ? t('banned') : t('active')}
                          </Badge>
                        </div>
                      </td>
                      <td className="px-8 py-6">
                        <p className="font-display font-bold text-lg">{formatCurrencyAmount(bal, userCountry.currency)} {userCountry.currency}</p>
                        <p className="text-[10px] text-slate-400 flex items-center gap-1.5">
                          <span>{userCountry.flag} {userCountry.name}</span>
                          <span>•</span>
                          <span>≈ {usdBal.toFixed(2)} TC</span>
                        </p>
                      </td>
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-2">
                          <select 
                            value={user.kycStatus || 'none'} 
                            onChange={(e) => handleUpdateKYC(user, e.target.value)}
                            className={cn(
                              "rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider bg-transparent border outline-none cursor-pointer transition-all",
                              user.kycStatus === 'verified' ? "border-green-500/50 text-green-500 hover:bg-green-500/10" :
                              (user.kycStatus === 'pending' || user.kycStatus === 'submitted') ? "border-yellow-500/50 text-yellow-500 hover:bg-yellow-500/10" :
                              user.kycStatus === 'rejected' ? "border-red-500/50 text-red-500 hover:bg-red-500/10" :
                              "border-slate-700 text-slate-500 hover:bg-white/5"
                            )}
                          >
                            <option value="none">{t('none')}</option>
                            <option value="pending">{t('pending')}</option>
                            <option value="submitted">{t('submitted')}</option>
                            <option value="verified">{t('verified')}</option>
                            <option value="rejected">{t('rejected')}</option>
                          </select>
                          {(user.kycStatus === 'pending' || user.kycStatus === 'submitted') && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 w-7 p-0 rounded-full bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500/20"
                              onClick={() => handleReviewKYC(user)}
                            >
                              <ShieldCheck className="w-4 h-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                      <td className="px-8 py-6 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            className={cn(
                              buttonVariants({ variant: "ghost", size: "icon" }),
                              "text-slate-400 hover:text-white rounded-xl"
                            )}
                          >
                            <MoreVertical className="w-5 h-5" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="bg-slate-900 border-white/10 text-slate-200 w-48 p-2 rounded-2xl">
                            <DropdownMenuItem onClick={() => handleOpenViewUser(user, userWallets)} className="rounded-xl cursor-pointer focus:bg-white/5">
                              <Users className="w-4 h-4 mr-2" /> {t('viewAll')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => {
                              setSelectedUser(user);
                              setModalMode('balance');
                              setIsModalOpen(true);
                            }} className="rounded-xl cursor-pointer focus:bg-white/5">
                              <Wallet className="w-4 h-4 mr-2" /> {t('totalBalance')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleBanUnban(user)} className={cn(
                              "rounded-xl cursor-pointer focus:bg-red-500/10",
                              user.status === 'banned' ? "text-green-400" : "text-red-400"
                            )}>
                              <Ban className="w-4 h-4 mr-2" /> {user.status === 'banned' ? t('active') : t('reject')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleDeleteUser(user)} className="rounded-xl cursor-pointer focus:bg-red-500/10 text-red-500">
                              <Trash2 className="w-4 h-4 mr-2" /> {t('delete')}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </motion.tr>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modals */}
      <AnimatePresence>
        {isModalOpen && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto"
            onClick={() => setIsModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="w-full max-w-lg my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <Card className="bg-slate-900 border-white/10 rounded-[2.5rem] overflow-hidden shadow-2xl max-h-[90vh] flex flex-col">
                <div className="px-8 py-6 border-b border-white/5 flex justify-between items-center shrink-0 bg-slate-900/95 backdrop-blur-md">
                  <div className="flex items-center gap-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-9 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300"
                      onClick={() => setIsModalOpen(false)}
                    >
                      <ArrowLeft className="w-4 h-4 mr-1.5" />
                      {t('back', 'Back')}
                    </Button>
                    <h2 className="text-xl font-display font-bold capitalize">
                      {modalMode === 'view' ? t('user_profile') : 
                       modalMode === 'balance' ? t('update_balance') : 
                       modalMode === 'kyc_review' ? 'Verify KYC Document' :
                       modalMode === 'add' ? t('add_new_user') : t('edit_user')}
                    </h2>
                  </div>
                  <Button variant="ghost" size="icon" className="rounded-full" onClick={() => setIsModalOpen(false)}>
                    <X className="w-5 h-5" />
                  </Button>
                </div>
                <div className="p-8 overflow-y-auto flex-1">

                  {modalMode === 'kyc_review' && selectedKYC && (
                    <div className="space-y-6">
                      <div className="bg-white/5 p-4 rounded-2xl border border-white/5">
                        <p className="text-xs text-slate-500 uppercase font-bold tracking-widest mb-1">User Info</p>
                        <p className="font-bold text-lg">{selectedKYC.userName}</p>
                        <p className="text-sm text-slate-400">{selectedKYC.userEmail}</p>
                      </div>

                      <div className="bg-yellow-500/10 border border-yellow-500/20 p-4 rounded-2xl">
                        <p className="text-xs text-yellow-500 uppercase font-bold tracking-widest mb-1">Passport Number to Verify</p>
                        <p className="text-2xl font-display font-bold text-yellow-500">
                          {selectedKYC.passportNumber || selectedUser.passportNumber || "No Number Found"}
                        </p>
                        <p className="text-[10px] text-yellow-500/60 mt-1 italic">Compare this number with the number visible on the passport image below.</p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className="text-[10px] uppercase tracking-widest text-slate-500">Passport Document</Label>
                          <div className="aspect-[4/3] bg-black/40 rounded-2xl overflow-hidden border border-white/10 group relative">
                            <img 
                              src={selectedKYC.passportUrl} 
                              alt="Passport" 
                              className="w-full h-full object-contain cursor-zoom-in"
                              onClick={() => window.open(selectedKYC.passportUrl, '_blank')}
                              referrerPolicy="no-referrer"
                            />
                            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity pointer-events-none">
                              <p className="text-xs font-bold">Click to Expand</p>
                            </div>
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label className="text-[10px] uppercase tracking-widest text-slate-500">Live Selfie</Label>
                          <div className="aspect-[4/3] bg-black/40 rounded-2xl overflow-hidden border border-white/10 group relative">
                            <img 
                              src={selectedKYC.selfieUrl} 
                              alt="Selfie" 
                              className="w-full h-full object-contain cursor-zoom-in"
                              onClick={() => window.open(selectedKYC.selfieUrl, '_blank')}
                              referrerPolicy="no-referrer"
                            />
                            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity pointer-events-none">
                              <p className="text-xs font-bold">Click to Expand</p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex gap-4 pt-4">
                        <Button 
                          className="flex-1 h-12 rounded-xl bg-red-500 hover:bg-red-600 font-bold"
                          onClick={() => handleRejectKYC(selectedKYC.id, selectedKYC.uid)}
                        >
                          Reject
                        </Button>
                        <Button 
                          className="flex-2 h-12 rounded-xl bg-green-500 hover:bg-green-600 font-bold"
                          onClick={() => handleApproveKYC(selectedKYC.id, selectedKYC.uid)}
                        >
                          Approve KYC
                        </Button>
                      </div>
                    </div>
                  )}

                  {modalMode === 'view' && selectedUser && (
                    <div className="space-y-8">
                      <div className="flex items-center gap-6 p-6 bg-white/5 rounded-3xl border border-white/5">
                        <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-red-600 to-orange-600 flex items-center justify-center text-white text-3xl font-bold shadow-xl shadow-red-600/20">
                          {selectedUser.displayName?.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-2xl font-display font-bold truncate">{selectedUser.displayName}</p>
                          <p className="text-slate-400 truncate">{selectedUser.email}</p>
                          <div className="flex gap-2 mt-2">
                            <Badge className="bg-red-600/20 text-red-500 border-none">{selectedUser.role}</Badge>
                            <Badge className="bg-green-600/20 text-green-500 border-none">{selectedUser.status}</Badge>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="p-5 bg-white/5 rounded-3xl border border-white/5">
                          <div className="flex items-center gap-2 text-slate-500 mb-2">
                            <Mail className="w-3 h-3" />
                            <span className="text-[10px] uppercase font-bold tracking-widest">{t('email')}</span>
                          </div>
                          <p className="text-sm font-medium truncate">{selectedUser.email}</p>
                        </div>
                        <div className="p-5 bg-white/5 rounded-3xl border border-white/5">
                          <div className="flex items-center gap-2 text-slate-500 mb-2">
                            <Phone className="w-3 h-3" />
                            <span className="text-[10px] uppercase font-bold tracking-widest">{t('phone_number')}</span>
                          </div>
                          <p className="text-sm font-medium">{selectedUser.phoneNumber || t('not_provided')}</p>
                        </div>
                        <div className="p-5 bg-white/5 rounded-3xl border border-white/5">
                          <div className="flex items-center gap-2 text-slate-500 mb-2">
                            <Calendar className="w-3 h-3" />
                            <span className="text-[10px] uppercase font-bold tracking-widest">{t('joined')}</span>
                          </div>
                          <p className="text-sm font-medium">{new Date(selectedUser.createdAt).toLocaleDateString()}</p>
                        </div>
                        <div className="p-5 bg-white/5 rounded-3xl border border-white/5">
                          <div className="flex items-center gap-2 text-slate-500 mb-2">
                            <Shield className="w-3 h-3" />
                            <span className="text-[10px] uppercase font-bold tracking-widest">{t('kyc_status')}</span>
                          </div>
                          <p className="text-sm font-medium capitalize">{selectedUser.kycStatus || t('none')}</p>
                        </div>
                      </div>

                      <div className="p-6 bg-white/5 rounded-3xl border border-white/5">
                        <h4 className="text-sm font-bold text-slate-400 mb-4 uppercase tracking-widest">{t('kyc_documents')}</h4>
                        {loadingUserDetails ? (
                          <div className="flex items-center justify-center gap-2 py-6 text-slate-400 text-sm">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Loading KYC documents...</span>
                          </div>
                        ) : (() => {
                          const passportImg = selectedUser.kycData?.passportUrl || selectedUser.kycData?.passport_url || selectedUser.kycData?.passportImage || selectedUser.passportImage || selectedUser.passport_image;
                          const selfieImg = selectedUser.kycData?.selfieUrl || selectedUser.kycData?.selfie_url || selectedUser.kycData?.selfieImage || selectedUser.selfieImage || selectedUser.selfie_image;
                          if (!passportImg && !selfieImg) {
                            return <p className="text-center text-slate-600 text-sm italic py-4">No KYC documents uploaded yet.</p>;
                          }
                          return (
                            <div className="grid grid-cols-2 gap-4">
                              <div className="space-y-2">
                                <p className="text-[10px] text-slate-500 uppercase font-bold tracking-widest">Passport Copy</p>
                                <div className="aspect-video bg-black/20 rounded-xl overflow-hidden border border-white/5">
                                  {passportImg ? (
                                    <img 
                                      src={passportImg} 
                                      alt="Passport" 
                                      className="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform"
                                      onClick={() => window.open(passportImg, '_blank')}
                                      referrerPolicy="no-referrer"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-600">N/A</div>
                                  )}
                                </div>
                              </div>
                              <div className="space-y-2">
                                <p className="text-[10px] text-slate-500 uppercase font-bold tracking-widest">Selfie</p>
                                <div className="aspect-video bg-black/20 rounded-xl overflow-hidden border border-white/5">
                                  {selfieImg ? (
                                    <img 
                                      src={selfieImg} 
                                      alt="Selfie" 
                                      className="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform"
                                      onClick={() => window.open(selfieImg, '_blank')}
                                      referrerPolicy="no-referrer"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-600">N/A</div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      <div className="p-6 bg-white/5 rounded-3xl border border-white/5 space-y-4">
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-bold text-slate-400 uppercase tracking-widest">
                            Registered Country & Wallet Currency
                          </h4>
                          <Badge className="bg-blue-500/10 text-blue-400 border border-blue-500/20 text-[10px] font-bold">
                            {resolveUserCountry(selectedUser, wallets.filter(w => w.uid === selectedUser.uid)).flag}{' '}
                            {resolveUserCountry(selectedUser, wallets.filter(w => w.uid === selectedUser.uid)).name} (
                            {resolveUserCountry(selectedUser, wallets.filter(w => w.uid === selectedUser.uid)).currency})
                          </Badge>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-3">
                          <select
                            value={overrideCountryCode}
                            onChange={(e) => setOverrideCountryCode(e.target.value)}
                            className="flex-1 h-11 bg-slate-900 border border-white/10 rounded-xl px-4 text-sm text-white outline-none focus:ring-2 focus:ring-blue-500/30"
                          >
                            {SENDER_COUNTRIES.map((c) => (
                              <option key={c.code} value={c.code} className="bg-slate-900 text-white">
                                {c.flag} {c.name} ({c.currency})
                              </option>
                            ))}
                          </select>
                          <Button
                            type="button"
                            onClick={handleOverrideCountry}
                            disabled={savingCountry}
                            className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold"
                          >
                            {savingCountry ? 'Saving...' : 'Override Country'}
                          </Button>
                        </div>
                      </div>

                      <div className="p-6 bg-white/5 rounded-3xl border border-white/5">
                        <h4 className="text-sm font-bold text-slate-400 mb-4 uppercase tracking-widest">{t('wallet_balances')}</h4>
                        <div className="space-y-3">
                          {wallets.filter(w => w.uid === selectedUser.uid).map(w => {
                            const lockedAmt = Number(w.pendingLocked ?? w.pending_locked ?? 0);
                            const availableAmt = Math.max(0, Number(w.balance || 0) - lockedAmt);
                            return (
                              <div key={w.id} className="p-3 bg-white/5 rounded-xl space-y-2">
                                <div className="flex justify-between items-center">
                                  <div>
                                    <span className="font-bold text-slate-300">{w.currency}</span>
                                    {lockedAmt > 0 && (
                                      <p className="text-[11px] text-slate-400">
                                        Available: {formatCurrencyAmount(availableAmt, w.currency)} {w.currency}
                                      </p>
                                    )}
                                  </div>
                                  <span className="font-display font-bold text-lg">{formatCurrencyAmount(w.balance, w.currency)} {w.currency}</span>
                                </div>
                                {lockedAmt > 0 && (
                                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                                      <Lock className="w-3.5 h-3.5" />
                                      Locked: {formatCurrencyAmount(lockedAmt, w.currency)} {w.currency}
                                    </span>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => handleUnlockWallet(w)}
                                      className="h-7 px-3 text-xs rounded-lg border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                                    >
                                      <Unlock className="w-3 h-3 mr-1" />
                                      Unlock Balance
                                    </Button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          {wallets.filter(w => w.uid === selectedUser.uid).length === 0 && (
                            <p className="text-center text-slate-600 text-sm italic py-4">{t('no_active_wallets')}</p>
                          )}
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        className="w-full h-12 rounded-2xl border-white/10 bg-white/5 hover:bg-white/10 text-white font-bold"
                        onClick={() => setIsModalOpen(false)}
                      >
                        <ArrowLeft className="w-4 h-4 mr-2" />
                        {t('back', 'Back')}
                      </Button>
                    </div>
                  )}

                  {modalMode === 'balance' && selectedUser && (
                    <form key={selectedUser.uid} onSubmit={handleUpdateBalance} className="space-y-6">
                      <div className="p-4 bg-red-600/10 border border-red-600/20 rounded-2xl flex items-center gap-3">
                        <ShieldAlert className="w-5 h-5 text-red-500" />
                        <p className="text-xs text-red-400">{t('manual_balance_update_warning')}</p>
                      </div>
                      {wallets
                        .filter((w) => w.uid === selectedUser.uid && Number(w.pendingLocked ?? w.pending_locked ?? 0) > 0)
                        .map((w) => {
                          const lockedAmt = Number(w.pendingLocked ?? w.pending_locked ?? 0);
                          return (
                            <div
                              key={w.id}
                              className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-between gap-3"
                            >
                              <div className="text-xs text-amber-300">
                                <span className="font-bold">Locked ({w.currency}):</span>{' '}
                                {formatCurrencyAmount(lockedAmt, w.currency)} {w.currency}
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleUnlockWallet(w)}
                                className="h-8 px-3 text-xs rounded-xl border-amber-500/40 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 shrink-0"
                              >
                                <Unlock className="w-3.5 h-3.5 mr-1.5" />
                                Unlock
                              </Button>
                            </div>
                          );
                        })}
                      <div className="space-y-2">
                        <Label>{t('currency')}</Label>
                        <select
                          name="currency"
                          defaultValue={resolveUserCountry(selectedUser, wallets.filter(w => w.uid === selectedUser.uid)).currency}
                          className="w-full h-12 bg-slate-900 border border-white/10 rounded-xl px-4 text-white outline-none focus:ring-2 focus:ring-red-500/20"
                        >
                          {SENDER_COUNTRIES.map((c) => (
                            <option key={c.code} value={c.currency} className="bg-slate-900 text-white">
                              {c.flag} {c.currency} — {c.name}
                            </option>
                          ))}
                          <option value="USD" className="bg-slate-900 text-white">🪙 TC (Tuktak Coin)</option>
                          {PAYOUT_CURRENCIES.map((p) => (
                            <option key={p.code} value={p.code} className="bg-slate-900 text-white">
                              {p.flag} {p.code} — {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <Label>{t('update_type')}</Label>
                        <select name="type" className="w-full h-12 bg-slate-900 border border-white/10 rounded-xl px-4 text-white outline-none focus:ring-2 focus:ring-red-500/20">
                          <option value="add" className="bg-slate-900 text-white">{t('add_to_current_balance')}</option>
                          <option value="set" className="bg-slate-900 text-white">{t('set_absolute_balance')}</option>
                        </select>
                      </div>
                      <div className="space-y-2">
                        <Label>{t('amount')}</Label>
                        <Input name="amount" type="number" step="any" required className="h-12 bg-white/5 border-white/10 rounded-xl" />
                      </div>
                      <Button type="submit" variant="send" className="w-full h-14 font-bold rounded-2xl">{t('update_balance_now')}</Button>
                    </form>
                  )}

                  {modalMode === 'add' && (
                    <form onSubmit={handleAddUser} className="space-y-6">
                      <div className="space-y-2">
                        <Label>{t('fullName')}</Label>
                        <Input name="displayName" required className="h-12 bg-white/5 border-white/10 rounded-xl" />
                      </div>
                      <div className="space-y-2">
                        <Label>{t('email')}</Label>
                        <Input name="email" type="email" required className="h-12 bg-white/5 border-white/10 rounded-xl" />
                      </div>
                      <div className="space-y-2">
                        <Label>{t('password')}</Label>
                        <Input name="password" type="password" required className="h-12 bg-white/5 border-white/10 rounded-xl" />
                      </div>
                      <div className="space-y-2">
                        <Label>{t('user_role')}</Label>
                        <select name="role" className="w-full h-12 bg-white/5 border border-white/10 rounded-xl px-4 text-white outline-none focus:ring-2 focus:ring-red-500/20">
                          <option value="user">{t('regular_user')}</option>
                          <option value="admin">{t('system_administrator')}</option>
                        </select>
                      </div>
                      <Button type="submit" variant="confirm" className="w-full h-14 font-bold rounded-2xl">{t('create_user_profile')}</Button>
                    </form>
                  )}
                </div>
              </Card>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={confirmConfig?.onConfirm || (() => {})}
        title={confirmConfig?.title || ''}
        description={confirmConfig?.description || ''}
        variant={confirmConfig?.variant}
      />
    </div>
  );
}
