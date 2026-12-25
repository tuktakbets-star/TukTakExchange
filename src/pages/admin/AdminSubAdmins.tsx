import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  UserPlus, 
  Search, 
  Filter, 
  MoreVertical, 
  ShieldCheck, 
  Wallet, 
  Ban, 
  History, 
  ChevronRight,
  Eye,
  User,
  Key,
  Mail,
  Phone,
  Calculator,
  Trash2,
  Save,
  Copy,
  CheckCheck,
  Globe2,
  Coins
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter 
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { supabaseService, orderBy } from '@/lib/supabaseService';
import bcrypt from 'bcryptjs';
import { useUsdRates } from '@/hooks/useUsdRates';
import {
  SENDER_COUNTRIES,
  PAYOUT_CURRENCIES,
  OPERATOR_COUNTRY_OPTIONS,
  formatCurrencyAmount,
  roundByCurrency,
  isAllCountriesValue,
  normalizeCountryIdentity,
  getCountryByCodeOrName,
} from '@/lib/currencyConfig';
import { ImageViewer } from '@/components/ImageViewer';

export default function AdminSubAdmins() {
  const { convert, usdRates } = useUsdRates();
  const [searchTerm, setSearchTerm] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [isRequestDetailsModalOpen, setIsRequestDetailsModalOpen] = useState(false);
  const [isAdminBankModalOpen, setIsAdminBankModalOpen] = useState(false);
  const [isCommissionModalOpen, setIsCommissionModalOpen] = useState(false);
  const [isWithdrawRateModalOpen, setIsWithdrawRateModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [subAdminToDelete, setSubAdminToDelete] = useState<any>(null);
  const [selectedSubAdmin, setSelectedSubAdmin] = useState<any>(null);
  const [editingCommissions, setEditingCommissions] = useState<any>({});
  const [editingCountry, setEditingCountry] = useState<string>('');
  const [selectedRequest, setSelectedRequest] = useState<any>(null);
  const [editingServices, setEditingServices] = useState<string[] | null>(null);
  const [withdrawRates, setWithdrawRates] = useState<Record<string, { rateToBdt: number; currency: string; updatedAt?: string }>>({});
  const [editingWithdrawRates, setEditingWithdrawRates] = useState<Record<string, string>>({});
  const [adminBankSettings, setAdminBankSettings] = useState<any>({
    bankName: '',
    accountNumber: '',
    accountHolder: '',
    instructions: ''
  });
  const [history, setHistory] = useState<any[]>([]);
  const [depositAmount, setDepositAmount] = useState('');
  const [ledgerBalances, setLedgerBalances] = useState<Record<string, number>>({});
  const [newSubAdmin, setNewSubAdmin] = useState({
    fullName: '',
    username: '',
    password: '',
    email: '',
    phone: '',
    passportPhoto: '',
    currentCountry: '',
    balanceType: 'USD', // Internally USD = 1 TC; always displayed as TC
    allowedServices: ['add_money', 'cash_in', 'exchange', 'withdraw', 'recharge']
  });
  const [loading, setLoading] = useState(false);
  const [subAdmins, setSubAdmins] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'operators' | 'requests'>('operators');
  const [viewerSrc, setViewerSrc] = useState<string | null>(null);
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const [proofImgError, setProofImgError] = useState(false);

  const openInAppImage = (src?: string | null) => {
    const clean = String(src || '').trim();
    if (!clean) return;
    setViewerSrc(clean);
    setIsViewerOpen(true);
  };

  const parseJsonObject = (val: any): Record<string, any> => {
    if (!val) return {};
    if (typeof val === 'object') return val;
    if (typeof val === 'string') {
      try {
        const parsed = JSON.parse(val);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        return {};
      }
    }
    return {};
  };

  const formatDateSafe = (val: any): string => {
    if (!val) return 'N/A';
    try {
      const d = new Date(val);
      return Number.isNaN(d.getTime()) ? 'N/A' : d.toLocaleString();
    } catch {
      return 'N/A';
    }
  };

  const toTcAmount = (amount: any, curr?: string | null): number => {
    const num = Number(amount || 0);
    if (!Number.isFinite(num)) return 0;
    const code = String(curr || 'USD').trim().toUpperCase();
    if (!code || code === 'USD' || code === 'TC' || code === 'USDT') return num;
    return convert(num, code, 'USD');
  };

  const formatTcBalance = (amount: any, curr?: string | null): string => {
    const tcVal = toTcAmount(amount, curr);
    return `${tcVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`;
  };

  const formatAmountLabel = (amount: any, curr?: string | null): string => {
    return formatTcBalance(amount, curr);
  };

  const formatCountryLabel = (rawCountry?: string | null): string => {
    const clean = String(rawCountry || '').trim();
    if (!clean) return '';
    if (isAllCountriesValue(clean)) return 'All Countries';
    return normalizeCountryIdentity(clean)?.label || clean;
  };

  useEffect(() => {
    fetchSubAdmins();
    fetchRequests();
    fetchAdminBankSettings();

    // Subscribe to transactions to calculate real-time ledger balances for all operators
    const unsubLedger = supabaseService.subscribeToCollection('sub_admin_wallet_transactions', [], (data) => {
      const creditTypes = ['credit', 'deposit', 'refill', 'adjustment_add', 'bonus', 'commission'];
      const debitTypes = ['debit', 'withdraw', 'adjustment_sub', 'fee'];
      
      const balances: Record<string, number> = {};
      
      (data || []).forEach(tx => {
        const saId = tx.sub_admin_id || tx.subAdminId;
        if (!saId) return;
        
        if (!balances[saId]) balances[saId] = 0;
        
        const amount = Number(tx.amount || 0);
        if (creditTypes.includes(tx.type)) {
          balances[saId] += amount;
        } else if (debitTypes.includes(tx.type)) {
          balances[saId] -= amount;
        }
      });
      
      setLedgerBalances(balances);
    });

    return () => {
      unsubLedger();
    };
  }, []);

  const fetchAdminBankSettings = async () => {
    const data = await supabaseService.getCollection('admin_settings', []);
    const settings = data?.find((s: any) => s.key === 'sub_admin_refill_bank');
    if (settings) {
      setAdminBankSettings(settings.value);
    }
    const rateSettings = data?.find((s: any) => s.key === 'operator_withdraw_rates');
    if (rateSettings?.value && typeof rateSettings.value === 'object') {
      setWithdrawRates(rateSettings.value);
    }
  };

  const getCurrencyForCountryOption = (code: string): string => {
    const match = getCountryByCodeOrName(code);
    if (match?.currency) return match.currency;
    if (code === 'BD') return 'BDT';
    if (code === 'IN') return 'INR';
    if (code === 'PK') return 'PKR';
    if (code === 'NP') return 'NPR';
    return 'USD';
  };

  const openWithdrawRateModal = () => {
    const initial: Record<string, string> = {};
    OPERATOR_COUNTRY_OPTIONS.forEach((c) => {
      const existing = withdrawRates[c.code]?.rateToBdt;
      initial[c.code] = existing && existing > 0 ? String(existing) : '';
    });
    initial['USD'] = withdrawRates['USD']?.rateToBdt ? String(withdrawRates['USD'].rateToBdt) : '';
    setEditingWithdrawRates(initial);
    setIsWithdrawRateModalOpen(true);
  };

  const handleSaveWithdrawRates = async () => {
    setLoading(true);
    try {
      const now = new Date().toISOString();
      const payload: Record<string, { rateToBdt: number; currency: string; updatedAt: string }> = {};
      OPERATOR_COUNTRY_OPTIONS.forEach((c) => {
        const val = Number(editingWithdrawRates[c.code] || 0);
        if (Number.isFinite(val) && val > 0) {
          payload[c.code] = { rateToBdt: val, currency: getCurrencyForCountryOption(c.code), updatedAt: now };
        }
      });
      const usdVal = Number(editingWithdrawRates['USD'] || 0);
      if (Number.isFinite(usdVal) && usdVal > 0) {
        payload['USD'] = { rateToBdt: usdVal, currency: 'USD', updatedAt: now };
      }

      const data = await supabaseService.getCollection('admin_settings', []);
      const existing = data?.find((s: any) => s.key === 'operator_withdraw_rates');
      if (existing) {
        await supabaseService.updateDocument('admin_settings', existing.id, {
          value: payload,
          updated_at: now,
        });
      } else {
        await supabaseService.addDocument('admin_settings', {
          key: 'operator_withdraw_rates',
          value: payload,
          updated_at: now,
        });
      }
      setWithdrawRates(payload);
      toast.success('Country-based Operator Withdraw TK Rates saved!');
      setIsWithdrawRateModalOpen(false);
    } catch {
      toast.error('Failed to save withdraw rates');
    } finally {
      setLoading(false);
    }
  };

  const getRequestWithdrawRateInfo = (req: any): { rate: number; bdtAmount: number; curr: string; country: string } => {
    const curr = String(req?.balanceType || req?.balance_type || 'USD').toUpperCase();
    const savedInfo = parseJsonObject(req?.adminBankInfo || req?.admin_bank_info);
    const country = String(req?.country || savedInfo?.operator_country || '').trim();
    const amt = Number(req?.amount || 0);
    const savedRate = Number(savedInfo?.withdraw_rate_bdt || 0);
    if (savedRate > 0) {
      return {
        rate: savedRate,
        bdtAmount: Math.round(amt * savedRate * 100) / 100,
        curr,
        country,
      };
    }
    const norm = normalizeCountryIdentity(country);
    if (norm && withdrawRates[norm.key]?.rateToBdt > 0) {
      const r = Number(withdrawRates[norm.key].rateToBdt);
      return { rate: r, bdtAmount: Math.round(amt * r * 100) / 100, curr, country: norm.label };
    }
    const byCurr = (Object.entries(withdrawRates) as [string, any][]).find(
      ([k, v]) => (v?.currency || '').toUpperCase() === curr || k.toUpperCase() === curr
    );
    if (byCurr && Number(byCurr[1]?.rateToBdt) > 0) {
      const r = Number(byCurr[1].rateToBdt);
      return { rate: r, bdtAmount: Math.round(amt * r * 100) / 100, curr, country };
    }
    return { rate: 0, bdtAmount: 0, curr, country };
  };

  const handleSaveAdminBank = async () => {
    setLoading(true);
    try {
      const data = await supabaseService.getCollection('admin_settings', []);
      const existing = data?.find((s: any) => s.key === 'sub_admin_refill_bank');
      
      if (existing) {
        await supabaseService.updateDocument('admin_settings', existing.id, { 
          value: adminBankSettings,
          updated_at: new Date().toISOString()
        });
      } else {
        await supabaseService.addDocument('admin_settings', { 
          key: 'sub_admin_refill_bank', 
          value: adminBankSettings,
          updated_at: new Date().toISOString()
        });
      }
      toast.success('Refill bank settings updated');
      setIsAdminBankModalOpen(false);
    } catch (error) {
      toast.error('Failed to save settings');
    } finally {
      setLoading(false);
    }
  };

  const fetchRequests = async () => {
    const data = await supabaseService.getCollection('operator_balance_requests', [orderBy('created_at', 'desc')]);
    setRequests(data || []);
  };

  const fetchSubAdmins = async () => {
    const data = await supabaseService.getCollection('sub_admins');
    setSubAdmins(data || []);
  };

  const fetchHistory = async (subAdminId: string) => {
    const data = await supabaseService.getCollection('sub_admin_wallet_transactions', [
      orderBy('created_at', 'desc')
    ]);
    // Filter locally since getCollection might not support complex queries easily in this setup
    setHistory(data?.filter((t: any) => t.subAdminId === subAdminId) || []);
  };

  const handleToggleStatus = async (sub: any) => {
    const newStatus = sub.status === 'active' ? 'banned' : 'active';
    setLoading(true);
    try {
      await supabaseService.updateDocument('sub_admins', sub.id, { status: newStatus });
      toast.success(`Sub Admin ${sub.username} is now ${newStatus}`);
      fetchSubAdmins();
    } catch (error) {
      toast.error('Failed to update status');
    } finally {
      setLoading(false);
    }
  };

   const handleUpdateCommissions = async () => {
    if (!selectedSubAdmin) return;
    setLoading(true);
    try {
      // Force all keys to be snake_case for DB storage to be consistent
      const commissionsToSave: any = {};
      Object.keys(editingCommissions).forEach(k => {
        const snakeKey = k.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
        commissionsToSave[snakeKey] = editingCommissions[k];
      });

      const res = await supabaseService.updateDocument('sub_admins', selectedSubAdmin.id, {
        service_commissions: commissionsToSave,
        serviceCommissions: commissionsToSave,
        updated_at: new Date().toISOString()
      });
      
      if (res.success) {
        toast.success('Service commissions updated');
        setIsCommissionModalOpen(false);
        fetchSubAdmins();
      }
    } catch (error) {
      toast.error('Failed to update commissions');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateServices = async (subId: string, services: string[]) => {
    try {
      await supabaseService.updateDocument('sub_admins', subId, { 
        allowed_services: services,
        allowedServices: services,
        updated_at: new Date().toISOString()
      });
      toast.success('Services updated successfully');
      fetchSubAdmins();
      // Update selected sub admin state to reflect changes in modal
      setSelectedSubAdmin((prev: any) => ({ ...prev, allowed_services: services, allowedServices: services }));
    } catch (error) {
      toast.error('Failed to update services');
    }
  };

  const handleUpdateCountry = async (subId: string, country: string) => {
    const cleanCountry = String(country || '').trim();
    if (!cleanCountry) {
      toast.error('Please select a Current Country first.');
      return;
    }
    setLoading(true);
    try {
      const res = await supabaseService.updateDocument('sub_admins', subId, {
        current_country: cleanCountry,
        updated_at: new Date().toISOString(),
      });
      if (res.success === false) {
        toast.error('Failed to update Current Country');
        return;
      }
      setSelectedSubAdmin((prev: any) =>
        prev ? { ...prev, current_country: cleanCountry, currentCountry: cleanCountry } : prev
      );
      setSubAdmins((prev) =>
        prev.map((s) =>
          s.id === subId ? { ...s, current_country: cleanCountry, currentCountry: cleanCountry } : s
        )
      );
      toast.success(`Current Country updated to ${cleanCountry}`);
    } catch (error) {
      toast.error('Failed to update Current Country');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSubAdmin = async () => {
    if (!subAdminToDelete?.id) return;
    setLoading(true);
    try {
      await supabaseService.deleteDocument('sub_admins', String(subAdminToDelete.id));
      setSubAdmins((prev) => prev.filter((s) => String(s.id) !== String(subAdminToDelete.id)));
      toast.success(`Sub Admin @${subAdminToDelete.username} deleted`);
      setIsDeleteModalOpen(false);
      if (selectedSubAdmin?.id === subAdminToDelete.id) {
        setIsDetailsModalOpen(false);
        setSelectedSubAdmin(null);
      }
      setSubAdminToDelete(null);
    } catch (error) {
      toast.error('Failed to delete Sub Admin');
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubAdmin.fullName || !newSubAdmin.username || !newSubAdmin.password) {
      toast.error('Required fields missing');
      return;
    }
    setLoading(true);
    try {
      // Hashing password
      const hashedPassword = await bcrypt.hash(newSubAdmin.password, 10);
      
      const payload = {
        full_name: newSubAdmin.fullName,
        username: newSubAdmin.username.toLowerCase().trim(),
        password: hashedPassword,
        email: newSubAdmin.email,
        phone: newSubAdmin.phone,
        passport_photo: newSubAdmin.passportPhoto,
        current_country: newSubAdmin.currentCountry,
        balance_type: 'USD', // Stored as USD (1:1 TC)
        allowed_services: newSubAdmin.allowedServices,
        allowedServices: newSubAdmin.allowedServices,
        service_commissions: {
          add_money: { type: 'percent', value: 0 },
          cash_in: { type: 'percent', value: 0 },
          exchange: { type: 'percent', value: 0 },
          withdraw: { type: 'percent', value: 0 },
          recharge: { type: 'percent', value: 0 }
        },
        serviceCommissions: {
          add_money: { type: 'percent', value: 0 },
          cash_in: { type: 'percent', value: 0 },
          exchange: { type: 'percent', value: 0 },
          withdraw: { type: 'percent', value: 0 },
          recharge: { type: 'percent', value: 0 }
        },
        wallet_balance: 0,
        status: 'active',
        is_online: false,
        created_at: new Date().toISOString()
      };

      const id = await supabaseService.addDocument('sub_admins', payload);
      
      if (id) {
        toast.success(`Sub Admin ${newSubAdmin.fullName} created successfully`);
        setIsAddModalOpen(false);
        setNewSubAdmin({ 
          fullName: '', 
          username: '', 
          password: '', 
          email: '', 
          phone: '', 
          passportPhoto: '', 
          currentCountry: '', 
          balanceType: 'USD',
          allowedServices: ['add_money', 'cash_in', 'exchange', 'withdraw', 'recharge']
        });
        fetchSubAdmins();
      }
    } catch (error) {
      toast.error('Failed to create account');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleService = (service: string) => {
    setNewSubAdmin(prev => {
      const allowed = [...prev.allowedServices];
      if (allowed.includes(service)) {
        return { ...prev, allowedServices: allowed.filter(s => s !== service) };
      } else {
        return { ...prev, allowedServices: [...allowed, service] };
      }
    });
  };

  const handleDeposit = async () => {
    if (!selectedSubAdmin || !depositAmount || isNaN(Number(depositAmount))) {
      toast.error('Please enter a valid amount');
      return;
    }

    setLoading(true);
    try {
      const tcAmount = Number(depositAmount);
      const ledger = await supabaseService.getOperatorLedgerBalance(selectedSubAdmin.id, usdRates);
      const saCurr = String(ledger.opCurr || selectedSubAdmin.balanceType || selectedSubAdmin.balance_type || 'USD').toUpperCase();
      const currentBalance = ledger.hasLedger ? ledger.totalBalance : Number(selectedSubAdmin.walletBalance ?? selectedSubAdmin.wallet_balance ?? 0);
      const deltaInSaCurr = saCurr === 'USD' || saCurr === 'TC' ? tcAmount : roundByCurrency(convert(tcAmount, 'USD', saCurr), saCurr);
      const newBalance = roundByCurrency(currentBalance + deltaInSaCurr, saCurr);

      // 1. Update sub admin balance
      await supabaseService.updateDocument('sub_admins', selectedSubAdmin.id, {
        walletBalance: newBalance,
        wallet_balance: newBalance,
        ...(saCurr === 'VND' ? { vndBalance: newBalance, vnd_balance: newBalance } : {}),
        updated_at: new Date().toISOString()
      });

      // 2. Record transaction
      await supabaseService.addDocument('sub_admin_wallet_transactions', {
        sub_admin_id: selectedSubAdmin.id,
        type: 'deposit',
        amount: deltaInSaCurr,
        currency: saCurr,
        reason: `Admin top-up (${tcAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC)`,
        balance_after: newBalance,
        created_at: new Date().toISOString()
      });

      toast.success(`${tcAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC added to ${selectedSubAdmin.username}'s wallet`);
      setIsWalletModalOpen(false);
      setDepositAmount('');
      fetchSubAdmins();
    } catch (error) {
      toast.error('Failed to update wallet');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestAction = async (request: any, action: 'approved' | 'rejected') => {
    setLoading(true);
    try {
      const subAdminId = request.subAdminId || request.sub_admin_id;
      
      if (!subAdminId) {
        toast.error('Invalid request: Missing Operator ID');
        setLoading(false);
        return;
      }

      // Fetch sub admin directly to avoid "not found" due to stale or filtered state
      const { data: subAdmin } = await supabaseService.getDocument('sub_admins', subAdminId);
      
      if (!subAdmin && action === 'approved') {
        toast.error('Operator record not found in system');
        setLoading(false);
        return;
      }

      const rawAmount = Number(request.amount || 0);
      const ledger = await supabaseService.getOperatorLedgerBalance(subAdminId, usdRates);
      const saCurr = String(ledger.opCurr || subAdmin?.balanceType || subAdmin?.balance_type || 'USD').toUpperCase();
      const reqCurr = String(request.balanceType || request.balance_type || saCurr).toUpperCase();
      const convertedAmount = roundByCurrency(convert(rawAmount, reqCurr, saCurr), saCurr);
      let newBalance = ledger.hasLedger ? ledger.totalBalance : Number(subAdmin?.walletBalance ?? subAdmin?.wallet_balance ?? 0);
      
      if (action === 'approved') {
        if (request.type === 'refill') {
          newBalance = roundByCurrency(newBalance + convertedAmount, saCurr);
        } else if (request.type === 'withdraw') {
          if (newBalance < convertedAmount) {
            toast.error('Operator has insufficient balance to withdraw');
            setLoading(false);
            return;
          }
          newBalance = roundByCurrency(newBalance - convertedAmount, saCurr);
        }

        // 1. Update sub admin balance
        await supabaseService.updateDocument('sub_admins', subAdminId, {
          walletBalance: newBalance,
          wallet_balance: newBalance,
          ...(saCurr === 'VND' ? { vndBalance: newBalance, vnd_balance: newBalance } : {}),
          updatedAt: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });

        // 2. Record transaction with proof_url and extra metadata
        await supabaseService.addDocument('sub_admin_wallet_transactions', {
          sub_admin_id: subAdminId,
          type: request.type === 'refill' ? 'credit' : 'debit',
          amount: convertedAmount,
          currency: saCurr,
          reason: `${request.type === 'refill' ? 'Refill' : 'Withdrawal'} approved (${formatCurrencyAmount(rawAmount, reqCurr)} ${reqCurr}): ${request.accountType || ''} ${request.withdrawalAccountNumber || ''}`,
          balance_after: newBalance,
          proof_url: request.proofUrl || request.proof_url || '',
          metadata: {
            account_type: request.accountType || request.account_type,
            account_name: request.withdrawalAccountName || request.withdrawal_account_name,
            account_number: request.withdrawalAccountNumber || request.withdrawal_account_number,
            tx_id: request.txId || request.tx_id,
            country: request.country,
            balance_type: reqCurr
          },
          created_at: new Date().toISOString()
        });
      }

      // 3. Update request status
      await supabaseService.updateDocument('operator_balance_requests', request.id, {
        status: action,
        updated_at: new Date().toISOString()
      });

      toast.success(`Request ${action} successfully`);
      fetchRequests();
      fetchSubAdmins();
    } catch (error) {
      toast.error('Action failed');
    } finally {
      setLoading(false);
    }
  };

  const filteredSubAdmins = subAdmins.filter(s => 
    (s.full_name || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
    (s.username || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-black tracking-tight text-white line-clamp-1">Sub Admin Management</h1>
          <p className="text-slate-500 mt-1 font-medium text-sm">Create and oversee your team of operators.</p>
        </div>
        <Button 
          onClick={() => setIsAddModalOpen(true)}
          className="h-12 bg-red-600 hover:bg-red-500 text-white rounded-2xl font-bold px-6 shadow-xl shadow-red-600/20"
        >
          <UserPlus className="w-5 h-5 mr-2" />
          Create New Sub Admin
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[
          { label: 'Total Operators', value: subAdmins.length, icon: User, color: 'blue' },
          { label: 'Total Team Balance (TC)', value: `${subAdmins.reduce((acc, curr) => {
            const docBalance = curr.walletBalance ?? curr.wallet_balance ?? curr.vndBalance ?? curr.vnd_balance ?? 0;
            const ledgerBalance = ledgerBalances[curr.id];
            const balance = (ledgerBalance && ledgerBalance !== 0) ? ledgerBalance : docBalance;
            const saCurr = curr.balanceType || curr.balance_type || 'VND';
            return acc + convert(Number(balance), saCurr, 'USD');
          }, 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`, icon: Wallet, color: 'green' },
          { label: 'Currently Active', value: subAdmins.filter(s => s.status === 'active').length, icon: ShieldCheck, color: 'cyan' },
        ].map((stat, i) => (
          <div key={i} className="p-8 bg-[#161b22] border border-white/5 rounded-[2.5rem] relative overflow-hidden group">
             <div className="absolute top-0 right-0 w-24 h-24 bg-white/5 blur-3xl rounded-full" />
             <div className="flex items-center gap-4">
                <div className={cn(
                  "w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg transition-transform group-hover:scale-110 duration-500",
                  stat.color === 'blue' ? "bg-blue-600/20 text-blue-400" :
                  stat.color === 'green' ? "bg-green-600/20 text-green-400" :
                  "bg-cyan-600/20 text-cyan-400"
                )}>
                   <stat.icon className="w-6 h-6" />
                </div>
                <div>
                   <p className="text-xs font-bold text-slate-500 uppercase tracking-widest">{stat.label}</p>
                   <h3 className="text-2xl font-black text-white">{stat.value}</h3>
                </div>
             </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-white/5 gap-8">
        <button 
          onClick={() => setActiveTab('operators')}
          className={cn(
            "pb-4 text-[10px] font-black uppercase tracking-[0.2em] transition-all relative",
            activeTab === 'operators' ? "text-blue-500" : "text-slate-500 hover:text-white"
          )}
        >
          Team Operators
          {activeTab === 'operators' && <motion.div layoutId="tab" className="absolute bottom-0 inset-x-0 h-0.5 bg-blue-500" />}
        </button>
        <button 
          onClick={() => setActiveTab('requests')}
          className={cn(
            "pb-4 text-[10px] font-black uppercase tracking-[0.2em] transition-all relative",
            activeTab === 'requests' ? "text-red-500" : "text-slate-500 hover:text-white"
          )}
        >
          Refill / Withdraw Requests
          {activeTab === 'requests' && <motion.div layoutId="tab" className="absolute bottom-0 inset-x-0 h-0.5 bg-red-500" />}
          {requests.filter(r => r.status === 'pending').length > 0 && (
            <span className="absolute -top-2 -right-4 w-4 h-4 bg-red-600 text-white text-[8px] rounded-full flex items-center justify-center animate-pulse">
              {requests.filter(r => r.status === 'pending').length}
            </span>
          )}
        </button>

        <div className="flex items-center gap-2 ml-auto">
          <Button
            onClick={openWithdrawRateModal}
            variant="ghost"
            className="pb-4 h-auto text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400 hover:text-emerald-300 hover:bg-transparent inline-flex items-center gap-1.5"
          >
            <Coins className="w-3.5 h-3.5" />
            Withdraw TK Rates
          </Button>
          {activeTab === 'requests' && (
            <Button 
              onClick={() => setIsAdminBankModalOpen(true)}
              variant="ghost"
              className="pb-4 h-auto text-[10px] font-black uppercase tracking-[0.2em] text-amber-500 hover:text-amber-400 hover:bg-transparent"
            >
              Refill Bank Settings
            </Button>
          )}
        </div>
      </div>

      {activeTab === 'operators' ? (
        <div className="space-y-8">
          {/* Filters */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <Input 
                placeholder="Search by name, username..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-12 bg-white/5 border-white/10 pl-12 rounded-2xl"
              />
            </div>
          </div>

          {/* Table */}
          <div className="bg-[#161b22] border border-white/5 rounded-[2.5rem] overflow-hidden shadow-2xl">
             <div className="overflow-x-auto">
                <table className="w-full text-left">
                   <thead>
                     <tr className="border-b border-white/5">
                        <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Operator Info</th>
                        <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Wallet Balance</th>
                        <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest text-center">Status</th>
                        <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest text-center">Online</th>
                        <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest text-right">Actions</th>
                     </tr>
                   </thead>
                   <tbody className="divide-y divide-white/5">
                      {filteredSubAdmins.map((sub) => (
                        <tr key={sub.id} className="hover:bg-white/[0.02] transition-colors group">
                           <td className="px-8 py-6">
                              <div className="flex items-center gap-4">
                                 <div className="w-12 h-12 rounded-2xl bg-slate-800 flex items-center justify-center font-black text-blue-500 border border-white/10 uppercase shadow-lg group-hover:scale-105 transition-transform">
                                    {(sub.username || 'U')[0]}
                                 </div>
                                 <div className="flex flex-col">
                                    <span className="text-sm font-bold text-white tracking-tight">{sub.fullName || sub.full_name}</span>
                                    <span className="text-xs font-bold text-slate-600 mt-0.5 italic">@{sub.username}</span>
                                    {(() => {
                                      const rawCountry = sub.currentCountry || sub.current_country || '';
                                      const isAllCountry = isAllCountriesValue(rawCountry);
                                      const normalizedCountry = formatCountryLabel(rawCountry);
                                      const svcList = sub.allowedServices || sub.allowed_services || [];
                                      const svcCount = Array.isArray(svcList) ? svcList.length : 0;
                                      return (
                                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                          {normalizedCountry && (
                                            <span className={cn(
                                              "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold",
                                              isAllCountry
                                                ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                                                : "bg-blue-500/10 text-blue-400 border-blue-500/20"
                                            )}>
                                              <Globe2 className="w-2.5 h-2.5" />
                                              {normalizedCountry}
                                            </span>
                                          )}
                                          <span className={cn(
                                            "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold",
                                            svcCount >= 5
                                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                              : "bg-amber-500/10 text-amber-400 border-amber-500/20"
                                          )}>
                                            <CheckCheck className="w-2.5 h-2.5" />
                                            {svcCount >= 5 ? 'All Services (5/5)' : `${svcCount}/5 Services`}
                                          </span>
                                        </div>
                                      );
                                    })()}
                                 </div>
                              </div>
                           </td>
                           <td className="px-8 py-6">
                              {(() => {
                                const saCurr = sub.balanceType || sub.balance_type || 'USD';
                                const bal = sub.walletBalance ?? sub.wallet_balance ?? sub.vndBalance ?? sub.vnd_balance ?? 0;
                                return (
                                  <div>
                                    <span className="text-lg font-black text-white">{formatTcBalance(bal, saCurr)}</span>
                                    <p className="text-[10px] text-amber-400/80 font-bold uppercase tracking-wider">TC Wallet</p>
                                  </div>
                                );
                              })()}
                           </td>
                           <td className="px-8 py-6 text-center">
                              <span className={cn(
                                "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border",
                                sub.status === 'active' ? "bg-green-500/10 text-green-500 border-green-500/20" :
                                sub.status === 'inactive' ? "bg-slate-500/10 text-slate-500 border-slate-500/20" :
                                "bg-red-500/10 text-red-500 border-red-500/20"
                              )}>
                                 {sub.status}
                              </span>
                           </td>
                           <td className="px-8 py-6">
                              <div className="flex items-center justify-center">
                                 <div className={cn(
                                   "w-2.5 h-2.5 rounded-full ring-4 shadow-lg",
                                   sub.isOnline ? "bg-green-500 ring-green-500/10 animate-pulse" : "bg-slate-800 ring-transparent"
                                 )} />
                              </div>
                           </td>
                           <td className="px-8 py-6 text-right">
                              <div className="flex items-center justify-end gap-2">
                                 <Button 
                                    onClick={() => {
                                      setSelectedSubAdmin(sub);
                                      setEditingServices(null);
                                      setEditingCountry(sub.current_country || sub.currentCountry || '');
                                      setIsDetailsModalOpen(true);
                                    }}
                                    variant="dark" 
                                    className="h-9 w-9 p-0 rounded-xl hover:bg-blue-600/10 hover:text-blue-500 group-hover:ring-1 ring-blue-500/20"
                                    title="View / Edit Sub Admin"
                                 >
                                    <Eye className="w-4 h-4" />
                                 </Button>
                                 <Button 
                                    onClick={() => {
                                      setSelectedSubAdmin(sub);
                                      const defaults: any = {
                                        add_money: { type: 'percent', value: 0 },
                                        cash_in: { type: 'percent', value: 0 },
                                        exchange: { type: 'percent', value: 0 },
                                        withdraw: { type: 'percent', value: 0 },
                                        recharge: { type: 'percent', value: 0 }
                                      };
                                      const rawComms = sub.service_commissions || sub.serviceCommissions || {};
                                      const normalizedComms: any = {};
                                      // map ANY camelCase keys back to snake_case for editing
                                      Object.keys(rawComms).forEach(k => {
                                        const snakeKey = k.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
                                        normalizedComms[snakeKey] = rawComms[k];
                                      });

                                      setEditingCommissions({
                                        ...defaults,
                                        ...normalizedComms
                                      });
                                      setIsCommissionModalOpen(true);
                                    }}
                                    variant="dark" 
                                    className="h-9 w-9 p-0 rounded-xl hover:bg-red-600/10 hover:text-red-500 group-hover:ring-1 ring-red-500/20"
                                    title="Manage Commissions"
                                 >
                                    <Calculator className="w-4 h-4" />
                                 </Button>
                                 <Button 
                                    onClick={() => {
                                      setSelectedSubAdmin(sub);
                                      setIsWalletModalOpen(true);
                                    }}
                                    variant="dark" 
                                    className="h-9 w-9 p-0 rounded-xl hover:bg-green-600/10 hover:text-green-500 group-hover:ring-1 ring-green-500/20"
                                 >
                                    <Wallet className="w-4 h-4" />
                                 </Button>
                                 <Button 
                                    onClick={() => handleToggleStatus(sub)}
                                    variant="dark" 
                                    className={cn(
                                       "h-9 w-9 p-0 rounded-xl group-hover:ring-1",
                                       sub.status === 'banned' 
                                          ? "hover:bg-green-600/10 hover:text-green-500 ring-green-500/20" 
                                          : "hover:bg-red-600/10 hover:text-red-500 ring-red-500/20"
                                    )}
                                 >
                                    <Ban className="w-4 h-4" />
                                 </Button>
                                 <Button 
                                    onClick={() => {
                                      setSelectedSubAdmin(sub);
                                      fetchHistory(sub.id);
                                      setIsHistoryModalOpen(true);
                                    }}
                                    variant="dark" 
                                    className="h-9 w-9 p-0 rounded-xl hover:bg-amber-600/10 hover:text-amber-500 group-hover:ring-1 ring-amber-500/20"
                                    title="Wallet History"
                                 >
                                    <History className="w-4 h-4" />
                                 </Button>
                                 <Button 
                                    onClick={() => {
                                      setSubAdminToDelete(sub);
                                      setIsDeleteModalOpen(true);
                                    }}
                                    variant="dark" 
                                    className="h-9 w-9 p-0 rounded-xl hover:bg-red-600/15 hover:text-red-500 group-hover:ring-1 ring-red-500/20"
                                    title="Delete Sub Admin"
                                 >
                                    <Trash2 className="w-4 h-4" />
                                 </Button>
                              </div>
                           </td>
                        </tr>
                      ))}
                   </tbody>
                </table>
             </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-[#161b22] border border-white/5 rounded-[2.5rem] overflow-hidden shadow-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-white/5">
                    <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest font-black italic">Operator</th>
                    <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest font-black italic">Type</th>
                    <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest font-black italic">Amount</th>
                    <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest font-black italic text-center">Proof</th>
                    <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest font-black italic text-center">Status</th>
                    <th className="px-8 py-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest font-black italic text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {requests.map((req) => {
                    const reqCurr = String(req.balanceType || req.balance_type || 'USD').toUpperCase();
                    const reqMethod = req.accountType || req.account_type || '';
                    const reqAccNum = req.withdrawalAccountNumber || req.withdrawal_account_number || '';
                    const reqProof = req.proofUrl || req.proof_url || '';
                    const rateInfo = req.type === 'withdraw' ? getRequestWithdrawRateInfo(req) : null;
                    return (
                    <tr key={req.id} className="hover:bg-white/[0.02] transition-colors font-medium">
                      <td className="px-6 py-5">
                        <div className="flex flex-col">
                          <span className="text-sm font-black text-white">@{req.username}</span>
                          {req.country && (
                            <span className="text-[10px] font-bold text-blue-400 mt-0.5">
                              {isAllCountriesValue(req.country) ? '🌐 All Countries' : `🌍 ${req.country}`}
                            </span>
                          )}
                          <span className="text-[10px] font-bold text-slate-600 mt-0.5">{formatDateSafe(req.createdAt || req.created_at)}</span>
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex flex-col items-start gap-1">
                          <span className={cn(
                            "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border",
                            req.type === 'refill' ? "bg-green-500/10 text-green-500 border-green-500/20" : "bg-red-500/10 text-red-500 border-red-500/20"
                          )}>
                            {req.type}
                          </span>
                          {req.type === 'withdraw' && (reqMethod || reqAccNum) && (
                            <span className="text-[10px] text-slate-400 font-mono">
                              {reqMethod}{reqAccNum ? ` • ${reqAccNum}` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex flex-col">
                          <span className="text-lg font-black text-white">{formatAmountLabel(req.amount, reqCurr)}</span>
                          {rateInfo && rateInfo.rate > 0 && (
                            <span className="text-[11px] font-bold text-emerald-400">
                              ৳{rateInfo.bdtAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} BDT (1={rateInfo.rate}৳)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-5 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {reqProof && (
                            <button
                              type="button"
                              onClick={() => openInAppImage(reqProof)}
                              className="p-2 inline-flex items-center justify-center bg-white/5 rounded-xl hover:bg-white/10 transition-all"
                              title="View Proof"
                            >
                              <Eye className="w-4 h-4 text-blue-500" />
                            </button>
                          )}
                          <Button
                            type="button"
                            onClick={() => {
                              setProofImgError(false);
                              setSelectedRequest(req);
                              setIsRequestDetailsModalOpen(true);
                            }}
                            variant="ghost"
                            className="px-3 py-1.5 h-auto inline-flex items-center gap-1.5 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all"
                          >
                             <Eye className="w-3.5 h-3.5" /> Details
                          </Button>
                        </div>
                      </td>
                      <td className="px-8 py-6 text-center">
                        <span className={cn(
                          "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border",
                          req.status === 'pending' ? "bg-amber-500/10 text-amber-500 border-amber-500/20 animate-pulse" :
                          req.status === 'approved' ? "bg-green-500/10 text-green-500 border-green-500/20" :
                          "bg-red-500/10 text-red-500 border-red-500/20"
                        )}>
                          {req.status}
                        </span>
                      </td>
                      <td className="px-8 py-6 text-right">
                        {req.status === 'pending' && (
                          <div className="flex items-center justify-end gap-2">
                            <Button 
                              onClick={() => handleRequestAction(req, 'approved')}
                              className="h-10 bg-green-600 hover:bg-green-500 text-white rounded-xl font-bold px-4"
                            >
                              Approve
                            </Button>
                            <Button 
                              onClick={() => handleRequestAction(req, 'rejected')}
                              variant="ghost" 
                              className="h-10 bg-red-600/10 hover:bg-red-600 text-red-500 hover:text-white rounded-xl font-bold px-4"
                            >
                              Reject
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                  {requests.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-8 py-20 text-center text-slate-500 font-bold italic uppercase tracking-widest">
                         No balance requests found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add Sub Admin Modal */}
      <Dialog open={isAddModalOpen} onOpenChange={setIsAddModalOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto bg-slate-900 border-slate-800 text-white rounded-[2.5rem] p-0 shadow-[0_0_80px_rgba(239,68,68,0.1)]">
           <div className="p-8 bg-gradient-to-br from-red-600/20 to-orange-600/20 border-b border-white/5 relative">
              <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 blur-3xl rounded-full translate-x-16 -translate-y-16" />
              <DialogTitle className="text-2xl font-display font-black tracking-tight">Create New Sub Admin</DialogTitle>
              <p className="text-sm text-red-500/80 font-bold mt-1 uppercase tracking-widest">Assign operational authority</p>
           </div>
           
           <form onSubmit={handleCreate} className="p-8 space-y-6">
              <div className="grid grid-cols-2 gap-6">
                 <div className="space-y-2">
                    <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Full Name</Label>
                    <Input 
                      placeholder="e.g. John Doe"
                      value={newSubAdmin.fullName}
                      onChange={(e) => setNewSubAdmin({...newSubAdmin, fullName: e.target.value})}
                      className="bg-white/5 border-white/10 h-12 rounded-2xl px-5 text-sm font-medium focus:ring-red-500 transition-all shadow-inner"
                    />
                 </div>
                 <div className="space-y-2">
                    <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Username</Label>
                    <Input 
                      placeholder="unique_username"
                      value={newSubAdmin.username}
                      onChange={(e) => setNewSubAdmin({...newSubAdmin, username: e.target.value})}
                      className="bg-white/5 border-white/10 h-12 rounded-2xl px-5 text-sm font-medium focus:ring-red-500 transition-all shadow-inner"
                    />
                 </div>
              </div>

              <div className="space-y-2">
                 <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Password</Label>
                 <div className="relative">
                    <Input 
                      type="password"
                      placeholder="••••••••"
                      value={newSubAdmin.password}
                      onChange={(e) => setNewSubAdmin({...newSubAdmin, password: e.target.value})}
                      className="bg-white/5 border-white/10 h-12 rounded-2xl px-12 text-sm font-medium focus:ring-red-500 transition-all"
                    />
                    <Key className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                 </div>
              </div>

              <div className="grid grid-cols-2 gap-6">
                 <div className="space-y-2">
                    <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Email (Contact)</Label>
                    <Input 
                      type="email"
                      placeholder="operator@system.com"
                      value={newSubAdmin.email}
                      onChange={(e) => setNewSubAdmin({...newSubAdmin, email: e.target.value})}
                      className="bg-white/5 border-white/10 h-12 rounded-2xl px-5 text-sm font-medium focus:ring-red-500 transition-all"
                    />
                 </div>
                 <div className="space-y-2">
                    <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Phone Number</Label>
                    <Input 
                      placeholder="+880..."
                      value={newSubAdmin.phone}
                      onChange={(e) => setNewSubAdmin({...newSubAdmin, phone: e.target.value})}
                      className="bg-white/5 border-white/10 h-12 rounded-2xl px-5 text-sm font-medium focus:ring-red-500 transition-all"
                    />
                 </div>
              </div>

              <div className="grid grid-cols-2 gap-6">
                 <div className="space-y-2">
                    <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Passport Photo URL</Label>
                    <Input 
                      placeholder="https://..."
                      value={newSubAdmin.passportPhoto}
                      onChange={(e) => setNewSubAdmin({...newSubAdmin, passportPhoto: e.target.value})}
                      className="bg-white/5 border-white/10 h-12 rounded-2xl px-5 text-sm font-medium focus:ring-red-500 transition-all px-5"
                    />
                 </div>
                 <div className="space-y-2">
                    <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Current Country</Label>
                    <select
                      value={newSubAdmin.currentCountry}
                      onChange={(e) => {
                        const selectedName = e.target.value;
                        if (selectedName === 'ALL') {
                          setNewSubAdmin({
                            ...newSubAdmin,
                            currentCountry: 'ALL',
                            balanceType: 'USD',
                          });
                          return;
                        }
                        const matched = OPERATOR_COUNTRY_OPTIONS.find((c) => c.name === selectedName);
                        setNewSubAdmin({
                          ...newSubAdmin,
                          currentCountry: matched ? matched.name : selectedName,
                          balanceType: 'USD',
                        });
                      }}
                      className="w-full bg-slate-900 border border-white/10 h-12 rounded-2xl px-5 text-sm font-medium text-white focus:ring-red-500 transition-all"
                    >
                      <option value="" className="bg-slate-900 text-slate-400">Select Country...</option>
                      <option value="ALL" className="bg-slate-900 text-cyan-300 font-bold">
                        🌐 All Countries (Global Operator)
                      </option>
                      {OPERATOR_COUNTRY_OPTIONS.map((c) => (
                        <option key={c.code} value={c.name} className="bg-slate-900 text-white">
                          {c.flag} {c.name}
                        </option>
                      ))}
                    </select>
                    {isAllCountriesValue(newSubAdmin.currentCountry) && (
                      <p className="text-[10px] font-bold text-cyan-300 ml-1">
                        🌐 এই অপারেটর সব দেশের অর্ডার গ্রহণ করতে পারবে।
                      </p>
                    )}
                 </div>
              </div>

              <div className="space-y-2">
                 <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Balance Type</Label>
                 <div className="w-full bg-amber-500/10 border border-amber-500/25 h-12 rounded-2xl px-5 flex items-center justify-between">
                   <span className="text-sm font-black text-amber-300">🪙 TC (Tuktak Coin)</span>
                   <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Fixed for all operators</span>
                 </div>
               </div>

               <div className="space-y-4 pt-2">
                 <div className="flex items-center justify-between gap-2">
                   <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Allowed Services ({newSubAdmin.allowedServices.length}/5)</Label>
                   <div className="flex items-center gap-2">
                     <button
                       type="button"
                       onClick={() => setNewSubAdmin(prev => ({
                         ...prev,
                         allowedServices: ['add_money', 'cash_in', 'exchange', 'withdraw', 'recharge']
                       }))}
                       className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-black uppercase tracking-wider text-emerald-400 hover:bg-emerald-500/25"
                     >
                       Select All
                     </button>
                     <button
                       type="button"
                       onClick={() => setNewSubAdmin(prev => ({ ...prev, allowedServices: [] }))}
                       className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[9px] font-black uppercase tracking-wider text-slate-400 hover:bg-white/10"
                     >
                       Clear
                     </button>
                   </div>
                 </div>
                 <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                   {[
                     { id: 'add_money', label: 'Add Money' },
                     { id: 'cash_in', label: 'Cash In' },
                     { id: 'exchange', label: 'Exchange' },
                     { id: 'withdraw', label: 'Withdraw' },
                     { id: 'recharge', label: 'Recharge' }
                   ].map((service) => (
                     <button
                       key={service.id}
                       type="button"
                       onClick={() => handleToggleService(service.id)}
                       className={cn(
                         "px-4 py-3 rounded-xl border text-[10px] font-bold uppercase tracking-widest transition-all",
                         newSubAdmin.allowedServices.includes(service.id)
                           ? "bg-blue-600/20 border-blue-500 text-blue-400 shadow-[0_0_20px_rgba(59,130,246,0.1)]"
                           : "bg-white/5 border-white/10 text-slate-500 hover:border-white/20 whitespace-nowrap"
                       )}
                     >
                       {service.label}
                     </button>
                   ))}
                 </div>
              </div>

              <DialogFooter className="pt-8">
                 <Button type="button" variant="ghost" onClick={() => setIsAddModalOpen(false)} className="h-14 flex-1 rounded-2xl font-bold">Cancel</Button>
                 <Button 
                  type="submit"
                  disabled={loading}
                  className="h-14 flex-[2] bg-red-600 hover:bg-red-500 text-white rounded-2xl font-bold shadow-xl shadow-red-600/20 active:scale-95 transition-all"
                 >
                    {loading ? 'Creating Account Pool...' : 'Authorize Sub Admin Access'}
                 </Button>
              </DialogFooter>
           </form>
        </DialogContent>
      </Dialog>

      {/* Wallet Deposit Modal */}
      <Dialog open={isWalletModalOpen} onOpenChange={setIsWalletModalOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white rounded-[2.5rem] p-0 overflow-hidden shadow-[0_0_80px_rgba(34,197,94,0.1)]">
           <div className="p-8 bg-gradient-to-br from-green-600/20 to-emerald-600/20 border-b border-white/5">
              <DialogTitle className="text-2xl font-display font-black tracking-tight">Load Operator Wallet</DialogTitle>
              <p className="text-sm text-green-500/80 font-bold mt-1 uppercase tracking-widest">Adding funds to @{selectedSubAdmin?.username}</p>
           </div>
           
           <div className="p-8 space-y-6">
              <div className="p-6 bg-white/5 rounded-2xl border border-white/10 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Current Balance</p>
                  <p className="text-xl font-black text-white mt-1">
                    {formatTcBalance(
                      selectedSubAdmin?.walletBalance ?? selectedSubAdmin?.wallet_balance ?? selectedSubAdmin?.vndBalance ?? selectedSubAdmin?.vnd_balance ?? 0,
                      selectedSubAdmin?.balanceType || selectedSubAdmin?.balance_type || 'USD'
                    )}
                  </p>
                </div>
                <div className="w-12 h-12 bg-green-600/20 rounded-xl flex items-center justify-center">
                  <Wallet className="w-6 h-6 text-green-500" />
                </div>
              </div>

               <div className="space-y-2">
                 <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
                   Deposit Amount (TC)
                 </Label>
                 <Input 
                   type="number"
                   placeholder="Enter amount eg. 5000"
                   value={depositAmount}
                   onChange={(e) => setDepositAmount(e.target.value)}
                   className="bg-white/5 border-white/10 h-14 rounded-2xl px-6 text-lg font-black focus:ring-green-500 transition-all shadow-inner"
                 />
              </div>

              <DialogFooter className="pt-4">
                 <Button type="button" variant="ghost" onClick={() => setIsWalletModalOpen(false)} className="h-14 flex-1 rounded-2xl font-bold">Cancel</Button>
                 <Button 
                  onClick={handleDeposit}
                  disabled={loading}
                  className="h-14 flex-[2] bg-green-600 hover:bg-green-500 text-white rounded-2xl font-bold shadow-xl shadow-green-600/20 active:scale-95 transition-all"
                 >
                    {loading ? 'Processing...' : 'Confirm Load Wallet'}
                 </Button>
              </DialogFooter>
           </div>
        </DialogContent>
      </Dialog>

      {/* Details & Services Modal */}
      <Dialog open={isDetailsModalOpen} onOpenChange={setIsDetailsModalOpen}>
        <DialogContent className="max-w-2xl bg-slate-900 border-slate-800 text-white rounded-[2.5rem] p-0 overflow-hidden shadow-2xl">
           <div className="p-8 bg-gradient-to-br from-blue-600/20 to-indigo-600/20 border-b border-white/5 relative">
              <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 blur-3xl rounded-full translate-x-16 -translate-y-16" />
              <DialogTitle className="text-2xl font-display font-black tracking-tight">{selectedSubAdmin?.fullName}</DialogTitle>
              <p className="text-sm text-blue-500/80 font-bold mt-1 uppercase tracking-widest">Operator Identity & Permission Pool</p>
           </div>
           
           <div className="p-8 space-y-8 max-h-[70vh] overflow-y-auto custom-scrollbar">
              {/* Profile Overview */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                 <div className="space-y-4">
                    <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-1">
                       <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Username</p>
                       <p className="text-sm font-bold text-white">@{selectedSubAdmin?.username}</p>
                    </div>
                    <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-1">
                       <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Email Address</p>
                       <p className="text-sm font-bold text-white">{selectedSubAdmin?.email || 'N/A'}</p>
                    </div>
                    <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-1">
                       <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Phone Number</p>
                       <p className="text-sm font-bold text-white">{selectedSubAdmin?.phone || 'N/A'}</p>
                    </div>
                 </div>
                 <div className="space-y-4">
                    <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-2">
                       <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Current Country (Editable)</p>
                       <div className="flex items-center gap-2">
                         <select
                           value={editingCountry}
                           onChange={(e) => setEditingCountry(e.target.value)}
                           className="flex-1 bg-slate-950 border border-white/10 h-10 rounded-xl px-3 text-xs font-bold text-white focus:ring-blue-500 outline-none"
                         >
                           <option value="" className="bg-slate-900 text-slate-400">Select Country...</option>
                           <option value="ALL" className="bg-slate-900 text-cyan-300 font-bold">
                             🌐 All Countries (Global)
                           </option>
                           {editingCountry &&
                             !isAllCountriesValue(editingCountry) &&
                             !OPERATOR_COUNTRY_OPTIONS.some(
                               (c) => c.name.toLowerCase() === editingCountry.toLowerCase()
                             ) && (
                               <option value={editingCountry} className="bg-slate-900 text-white">
                                 {editingCountry} (Current)
                               </option>
                             )}
                           {OPERATOR_COUNTRY_OPTIONS.map((c) => (
                             <option key={c.code} value={c.name} className="bg-slate-900 text-white">
                               {c.flag} {c.name}
                             </option>
                           ))}
                         </select>
                         <Button
                           type="button"
                           onClick={() => selectedSubAdmin?.id && handleUpdateCountry(selectedSubAdmin.id, editingCountry)}
                           disabled={
                             loading ||
                             !editingCountry ||
                             editingCountry === (selectedSubAdmin?.current_country || selectedSubAdmin?.currentCountry || '')
                           }
                           className="h-10 px-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-xl text-xs font-bold shrink-0"
                         >
                           <Save className="w-3.5 h-3.5 mr-1" />
                           Save
                         </Button>
                       </div>
                    </div>
                    <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-1">
                       <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Passport / NID Photo</p>
                       {selectedSubAdmin?.passport_photo ? (
                          <button
                            type="button"
                            onClick={() => openInAppImage(selectedSubAdmin.passport_photo)}
                            className="text-xs font-bold text-blue-400 hover:underline flex items-center gap-1 mt-1"
                          >
                             View Document <ChevronRight className="w-3 h-3" />
                          </button>
                       ) : (
                          <p className="text-xs text-slate-500 italic mt-1">No document uploaded</p>
                       )}
                    </div>
                    <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-1">
                       <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Current Status</p>
                       <p className={cn(
                          "text-[10px] font-black uppercase tracking-widest mt-1",
                          selectedSubAdmin?.status === 'active' ? "text-green-500" : "text-red-500"
                       )}>
                          {selectedSubAdmin?.status}
                       </p>
                    </div>
                 </div>
              </div>

              {/* Service Management */}
              <div className="space-y-4">
                 <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-bold text-slate-400 uppercase tracking-widest">Active Services (Management)</Label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingServices(['add_money', 'cash_in', 'exchange', 'withdraw', 'recharge'])}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-black uppercase tracking-wider text-emerald-400 hover:bg-emerald-500/25"
                      >
                        Enable All (5)
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingServices([])}
                        className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[9px] font-black uppercase tracking-wider text-slate-400 hover:bg-white/10"
                      >
                        Disable All
                      </button>
                    </div>
                 </div>
                 <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {[
                      { id: 'add_money', label: 'Add Money' },
                      { id: 'cash_in', label: 'Cash In' },
                      { id: 'exchange', label: 'Exchange' },
                      { id: 'withdraw', label: 'Withdraw' },
                      { id: 'recharge', label: 'Recharge' }
                    ].map((service) => {
                      const userServices = selectedSubAdmin?.allowedServices || selectedSubAdmin?.allowed_services || [];
                      const isAllowed = (editingServices !== null ? editingServices : userServices).includes(service.id);
                      return (
                        <button
                          key={service.id}
                          type="button"
                          onClick={() => {
                            const current = editingServices !== null ? editingServices : userServices;
                            const next = isAllowed 
                              ? current.filter((s: string) => s !== service.id)
                              : [...current, service.id];
                            setEditingServices(next);
                          }}
                          className={cn(
                            "px-4 py-4 rounded-2xl border text-[10px] font-black uppercase tracking-[0.1em] transition-all text-center flex flex-col items-center justify-center gap-2 min-h-[80px]",
                            isAllowed
                              ? "bg-green-600 border-green-400 text-white shadow-[0_15px_40px_rgba(34,197,94,0.3)] ring-4 ring-green-600/10 scale-[1.02] z-10"
                              : "bg-slate-950/40 border-white/5 text-slate-600 grayscale opacity-40 hover:opacity-100 hover:grayscale-0 hover:bg-white/5 hover:border-white/10"
                          )}
                        >
                          <span className={cn(
                             "w-6 h-6 rounded-full flex items-center justify-center mb-1",
                             isAllowed ? "bg-white/20" : "bg-white/5"
                          )}>
                             {isAllowed ? <ShieldCheck className="w-4 h-4 text-white" /> : <div className="w-1.5 h-1.5 bg-slate-700 rounded-full" />}
                          </span>
                          {service.label}
                          {isAllowed && (
                            <span className="absolute top-2 right-2 px-1.5 py-0.5 bg-green-500 rounded text-[6px] font-black text-white">ACTIVE</span>
                          )}
                        </button>
                      );
                    })}
                 </div>
                 {editingServices !== null && (
                   <Button 
                     onClick={() => {
                       handleUpdateServices(selectedSubAdmin.id, editingServices);
                       setEditingServices(null);
                     }}
                     className="w-full h-14 bg-green-600 hover:bg-green-500 text-white rounded-2xl font-black uppercase tracking-widest shadow-xl shadow-green-600/20 animate-in fade-in slide-in-from-bottom-2"
                   >
                     Apply Service Changes
                   </Button>
                 )}
              </div>
           </div>

           <div className="p-8 border-t border-white/5 bg-slate-950/50 flex gap-3">
              <Button 
                type="button"
                onClick={() => {
                  if (!selectedSubAdmin) return;
                  setSubAdminToDelete(selectedSubAdmin);
                  setIsDeleteModalOpen(true);
                }}
                className="h-12 px-5 bg-red-600/15 hover:bg-red-600 text-red-400 hover:text-white border border-red-500/30 rounded-2xl font-bold flex items-center gap-2 transition-all"
              >
                 <Trash2 className="w-4 h-4" />
                 Delete Sub Admin
              </Button>
              <Button 
                onClick={() => setIsDetailsModalOpen(false)}
                className="flex-1 h-12 bg-slate-800 hover:bg-slate-700 text-white rounded-2xl font-bold"
              >
                 Close Overview
              </Button>
           </div>
        </DialogContent>
      </Dialog>

      {/* Transaction History Modal */}
      <Dialog open={isHistoryModalOpen} onOpenChange={setIsHistoryModalOpen}>
        <DialogContent className="max-w-2xl bg-slate-900 border-slate-800 text-white rounded-[2.5rem] p-0 overflow-hidden shadow-2xl">
           <div className="p-8 bg-gradient-to-br from-amber-600/20 to-orange-600/20 border-b border-white/5 relative">
              <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 blur-3xl rounded-full translate-x-16 -translate-y-16" />
              <DialogTitle className="text-2xl font-display font-black tracking-tight">Wallet Ledger History</DialogTitle>
              <p className="text-sm text-amber-500/80 font-bold mt-1 uppercase tracking-widest">@{selectedSubAdmin?.username}'s Activity Logs</p>
           </div>
           
           <div className="p-0 max-h-[60vh] overflow-y-auto custom-scrollbar">
              <table className="w-full text-left">
                 <thead className="sticky top-0 bg-slate-900 border-b border-white/5">
                    <tr>
                       <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest italic">Date / Time</th>
                       <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest italic">Type</th>
                       <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest italic font-black">Amount</th>
                       <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest italic">Reason</th>
                    </tr>
                 </thead>
                 <tbody className="divide-y divide-white/5">
                    {history.map((tx) => (
                       <tr key={tx.id} className="hover:bg-white/[0.02]">
                          <td className="px-6 py-4">
                             <p className="text-[10px] font-bold text-slate-400">{new Date(tx.createdAt).toLocaleString()}</p>
                          </td>
                          <td className="px-6 py-4">
                             <span className={cn(
                                "px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest",
                                tx.type === 'deposit' || tx.type === 'credit' ? "bg-green-500/20 text-green-500" : "bg-red-500/20 text-red-500"
                             )}>
                                {tx.type}
                             </span>
                          </td>
                          <td className="px-6 py-4">
                             <p className={cn(
                                "text-sm font-black italic",
                                tx.type === 'deposit' || tx.type === 'credit' ? "text-green-500" : "text-red-500"
                             )}>
                                {tx.type === 'deposit' || tx.type === 'credit' ? '+' : '-'}{tx.amount.toLocaleString()}
                             </p>
                          </td>
                          <td className="px-6 py-4">
                             <p className="text-xs text-slate-500 line-clamp-1 truncate max-w-[150px]">{tx.reason}</p>
                          </td>
                       </tr>
                    ))}
                    {history.length === 0 && (
                       <tr>
                          <td colSpan={4} className="px-6 py-12 text-center text-slate-600 italic uppercase font-black text-[10px] tracking-widest">
                             No transaction history found.
                          </td>
                       </tr>
                    )}
                 </tbody>
              </table>
           </div>

           <div className="p-6 border-t border-white/5 bg-slate-950/50">
              <Button 
                onClick={() => setIsHistoryModalOpen(false)}
                className="w-full h-12 bg-slate-800 hover:bg-slate-700 text-white rounded-2xl font-bold"
              >
                 Return to Management
              </Button>
           </div>
        </DialogContent>
      </Dialog>
      {/* Admin Bank Settings for Sub Admin Refill */}
      <Dialog open={isAdminBankModalOpen} onOpenChange={setIsAdminBankModalOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white rounded-[2.5rem] p-0 overflow-hidden shadow-2xl">
           <div className="p-8 bg-gradient-to-br from-amber-600/20 to-orange-600/20 border-b border-white/5 relative">
              <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 blur-3xl rounded-full translate-x-16 -translate-y-16" />
              <DialogTitle className="text-2xl font-display font-black tracking-tight">Refill Payment Bank</DialogTitle>
              <p className="text-sm text-amber-500/80 font-bold mt-1 uppercase tracking-widest">Where operators send money for refill</p>
           </div>
           
           <div className="p-8 space-y-4">
              <div className="space-y-2">
                 <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Bank Name</Label>
                 <Input 
                   placeholder="e.g. Bkash (Personal)"
                   value={adminBankSettings.bankName}
                   onChange={(e) => setAdminBankSettings({...adminBankSettings, bankName: e.target.value})}
                   className="bg-white/5 border-white/10 h-12 rounded-2xl px-5"
                 />
              </div>
              <div className="space-y-2">
                 <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Account Number</Label>
                 <Input 
                   placeholder="017..."
                   value={adminBankSettings.accountNumber}
                   onChange={(e) => setAdminBankSettings({...adminBankSettings, accountNumber: e.target.value})}
                   className="bg-white/5 border-white/10 h-12 rounded-2xl px-5"
                 />
              </div>
              <div className="space-y-2">
                 <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Account Holder Name</Label>
                 <Input 
                   placeholder="Admin Name"
                   value={adminBankSettings.accountHolder}
                   onChange={(e) => setAdminBankSettings({...adminBankSettings, accountHolder: e.target.value})}
                   className="bg-white/5 border-white/10 h-12 rounded-2xl px-5"
                 />
              </div>
              <div className="space-y-2">
                 <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Instructions (Optional)</Label>
                 <textarea 
                   placeholder="e.g. Send money and upload screenshot"
                   value={adminBankSettings.instructions}
                   onChange={(e) => setAdminBankSettings({...adminBankSettings, instructions: e.target.value})}
                   className="w-full bg-white/5 border border-white/10 rounded-2xl p-4 text-sm min-h-[100px] focus:ring-amber-500 transition-all outline-none"
                 />
              </div>

              <DialogFooter className="pt-4">
                 <Button type="button" variant="ghost" onClick={() => setIsAdminBankModalOpen(false)} className="h-12 flex-1 rounded-xl">Cancel</Button>
                 <Button 
                   onClick={handleSaveAdminBank}
                   disabled={loading}
                   className="h-12 flex-[2] bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-bold"
                 >
                    {loading ? 'Saving...' : 'Update Settings'}
                 </Button>
              </DialogFooter>
           </div>
        </DialogContent>
      </Dialog>

      {/* Request Details Modal */}
      <Dialog open={isRequestDetailsModalOpen} onOpenChange={setIsRequestDetailsModalOpen}>
        <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto bg-slate-900 border-slate-800 text-white rounded-[2.5rem] p-0 shadow-2xl">
           {(() => {
             const req = selectedRequest;
             if (!req) {
               return (
                 <div className="p-8 text-center">
                   <DialogTitle className="text-lg font-bold text-white">Request Details</DialogTitle>
                   <p className="text-xs text-slate-400 mt-2">No request selected.</p>
                 </div>
               );
             }
             const opId = req.subAdminId || req.sub_admin_id;
             const opRecord = subAdmins.find((s) => String(s.id) === String(opId));
             const savedInfo = parseJsonObject(req.adminBankInfo || req.admin_bank_info);
             const reqCurr = String(req.balanceType || req.balance_type || opRecord?.balanceType || opRecord?.balance_type || 'USD').toUpperCase();
             const reqMethod = req.accountType || req.account_type || 'N/A';
             const reqAccName = req.withdrawalAccountName || req.withdrawal_account_name || 'N/A';
             const reqAccNum = req.withdrawalAccountNumber || req.withdrawal_account_number || 'N/A';
             const reqTxId = req.txId || req.tx_id || '';
             const reqProof = req.proofUrl || req.proof_url || '';
             const reqDate = req.createdAt || req.created_at;
             const rawReqCountry = req.country || savedInfo?.operator_country || opRecord?.currentCountry || opRecord?.current_country || '';
             const reqCountry = formatCountryLabel(rawReqCountry) || 'N/A';
             const opBal = Number(opRecord?.walletBalance ?? opRecord?.wallet_balance ?? opRecord?.vndBalance ?? opRecord?.vnd_balance ?? 0);
             const opCurr = String(opRecord?.balanceType || opRecord?.balance_type || reqCurr).toUpperCase();
             const rateInfo = req.type === 'withdraw' ? getRequestWithdrawRateInfo(req) : null;

             return (
               <>
                 <div className={cn(
                   "p-7 border-b border-white/5 relative",
                   req.type === 'refill' ? "bg-gradient-to-br from-green-600/20 to-emerald-600/20" : "bg-gradient-to-br from-red-600/20 to-pink-600/20"
                 )}>
                    <DialogTitle className="text-2xl font-display font-black tracking-tight">{String(req.type || '').toUpperCase()} Request Details</DialogTitle>
                    <p className={cn(
                      "text-xs font-bold mt-1 uppercase tracking-widest",
                      req.type === 'refill' ? "text-green-400" : "text-red-400"
                    )}>
                      Operator: {opRecord?.fullName || opRecord?.full_name || savedInfo?.operator_full_name || ''} (@{req.username}) • ID #{String(req.id || '').slice(0, 8)}
                    </p>
                 </div>
                 
                 <div className="p-7 space-y-5">
                    {/* Amount & Status */}
                    <div className="grid grid-cols-2 gap-3">
                       <div className="p-4 bg-white/5 rounded-2xl border border-white/10">
                          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Requested Amount</p>
                          <p className="text-xl font-black text-white mt-0.5">{formatAmountLabel(req.amount, reqCurr)}</p>
                       </div>
                       <div className="p-4 bg-white/5 rounded-2xl border border-white/10">
                          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Status</p>
                          <p className={cn(
                            "text-sm font-black uppercase tracking-widest mt-1",
                            req.status === 'pending' ? "text-amber-400" :
                            req.status === 'approved' ? "text-green-400" : "text-red-400"
                          )}>{req.status}</p>
                       </div>
                    </div>

                    {/* Country-based BDT Payout Calculation for Withdraw */}
                    {req.type === 'withdraw' && (
                      <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-emerald-200 font-bold">TK Rate ({reqCountry})</span>
                          <span className="text-white font-mono font-black">
                            {rateInfo && rateInfo.rate > 0
                              ? `1 TC = ৳${rateInfo.rate}`
                              : 'Not Configured'}
                          </span>
                        </div>
                        <div className="flex justify-between items-center pt-2 border-t border-emerald-500/20">
                          <span className="text-xs text-emerald-300 font-bold">Total Payout (৳ BDT)</span>
                          <span className="text-lg font-black text-emerald-400">
                            {rateInfo && rateInfo.rate > 0
                              ? `৳${rateInfo.bdtAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} BDT`
                              : 'Set rate in Withdraw TK Rates'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Operator Profile Summary */}
                    <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-2.5 text-xs">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Operator Information</p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-slate-500 text-[10px] uppercase">Full Name</p>
                          <p className="font-bold text-white">{opRecord?.fullName || opRecord?.full_name || savedInfo?.operator_full_name || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-500 text-[10px] uppercase">Country</p>
                          <p className="font-bold text-blue-300">{reqCountry}</p>
                        </div>
                        <div>
                          <p className="text-slate-500 text-[10px] uppercase">Phone</p>
                          <p className="font-bold text-white font-mono">{opRecord?.phone || savedInfo?.operator_phone || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-500 text-[10px] uppercase">Current Balance</p>
                          <p className="font-bold text-amber-300">{formatAmountLabel(opBal, opCurr)}</p>
                        </div>
                        {opRecord?.email && (
                          <div className="col-span-2">
                            <p className="text-slate-500 text-[10px] uppercase">Email</p>
                            <p className="font-bold text-slate-200 break-all">{opRecord.email}</p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Withdrawal Account Details */}
                    {req.type === 'withdraw' && (
                      <div className="space-y-2">
                         <Label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Withdrawal Account Details</Label>
                         <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                            <div className="flex justify-between items-center border-b border-white/5 pb-2">
                              <span className="text-xs text-slate-500">Payment Method</span>
                              <span className="text-sm font-black text-white">{reqMethod}</span>
                            </div>
                            <div className="flex justify-between items-center border-b border-white/5 pb-2">
                              <span className="text-xs text-slate-500">Account Holder</span>
                              <span className="text-sm font-bold text-white">{reqAccName}</span>
                            </div>
                            <div className="flex justify-between items-center bg-blue-600/10 p-3 rounded-xl border border-blue-500/20 gap-2">
                              <div className="min-w-0">
                                <span className="text-[10px] text-blue-300 uppercase block">Account Number</span>
                                <span className="text-sm font-black text-blue-400 select-all break-all">{reqAccNum}</span>
                              </div>
                              {reqAccNum && reqAccNum !== 'N/A' && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    navigator.clipboard.writeText(String(reqAccNum));
                                    toast.success('Account number copied');
                                  }}
                                  className="h-8 px-2.5 bg-blue-500/20 hover:bg-blue-500/30 text-blue-200 rounded-lg shrink-0"
                                >
                                  <Copy className="w-3.5 h-3.5 mr-1" /> Copy
                                </Button>
                              )}
                            </div>
                         </div>
                      </div>
                    )}

                    {reqTxId && (
                      <div className="p-4 bg-white/5 rounded-2xl border border-white/10 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Transaction / Ref ID</p>
                          <p className="text-sm font-black text-white mt-0.5 select-all break-all">{reqTxId}</p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            navigator.clipboard.writeText(String(reqTxId));
                            toast.success('Ref ID copied');
                          }}
                          className="h-8 px-2.5 bg-white/10 hover:bg-white/20 text-white rounded-lg shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    )}

                    {reqProof && (
                      <div className="space-y-2">
                        <Label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Attached Photo / Proof</Label>
                        <button
                          type="button"
                          onClick={() => openInAppImage(reqProof)}
                          className="w-full aspect-video bg-white/5 rounded-2xl border border-white/10 overflow-hidden group relative block"
                        >
                          {!proofImgError ? (
                            <img
                              src={reqProof}
                              alt="Proof"
                              onError={() => setProofImgError(true)}
                              className="w-full h-full object-contain bg-black/40"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs font-bold gap-1">
                              <span>Preview load করা যায়নি</span>
                              <span className="text-[10px] text-blue-400">Tap করে পুনরায় দেখুন</span>
                            </div>
                          )}
                          <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white font-bold gap-2">
                            <Eye className="w-5 h-5" /> View Full Size
                          </span>
                        </button>
                      </div>
                    )}

                    <div className="p-4 bg-white/5 rounded-2xl border border-white/10">
                      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Requested Date</p>
                      <p className="text-xs text-slate-300 font-bold mt-1">{formatDateSafe(reqDate)}</p>
                    </div>

                    {req.status === 'pending' ? (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <Button 
                          onClick={() => {
                            handleRequestAction(req, 'approved');
                            setIsRequestDetailsModalOpen(false);
                          }}
                          className="h-12 bg-green-600 hover:bg-green-500 text-white rounded-2xl font-bold"
                        >
                          Approve Request
                        </Button>
                        <Button 
                          onClick={() => {
                            handleRequestAction(req, 'rejected');
                            setIsRequestDetailsModalOpen(false);
                          }}
                          variant="ghost" 
                          className="h-12 bg-red-600/10 hover:bg-red-600 text-red-500 hover:text-white rounded-2xl font-bold"
                        >
                          Reject Request
                        </Button>
                      </div>
                    ) : (
                      <Button 
                        onClick={() => setIsRequestDetailsModalOpen(false)}
                        className="w-full h-12 bg-slate-800 hover:bg-slate-700 text-white rounded-2xl font-bold"
                      >
                        Close Details
                      </Button>
                    )}
                 </div>
               </>
             );
           })()}
        </DialogContent>
      </Dialog>

      {/* Country-Based Operator Withdraw TK Rates Modal */}
      <Dialog open={isWithdrawRateModalOpen} onOpenChange={setIsWithdrawRateModalOpen}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto bg-slate-900 border-slate-800 text-white rounded-[2.5rem] p-0 shadow-2xl">
           <div className="p-7 bg-gradient-to-br from-emerald-600/20 to-teal-600/20 border-b border-white/5 relative">
              <DialogTitle className="text-2xl font-display font-black tracking-tight flex items-center gap-2">
                <Coins className="w-6 h-6 text-emerald-400" />
                Operator Withdraw TK Rates
              </DialogTitle>
              <p className="text-xs text-emerald-300/90 font-bold mt-1">
                প্রতিটি দেশের অপারেটরের Withdraw-এর জন্য 1 স্থানীয় কারেন্সি / 1 TC সমান কত টাকা (৳ BDT) হবে সেট করুন।
              </p>
           </div>

           <div className="p-7 space-y-3">
              {/* TC Global Rate */}
              <div className="p-4 bg-amber-500/10 border border-amber-500/25 rounded-2xl flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-black text-white">🪙 TC (Tuktak Coin)</p>
                  <p className="text-[10px] text-amber-300 font-bold">1 TC সমান কত টাকা (৳ BDT)</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400 font-bold">৳</span>
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="e.g. 122"
                    value={editingWithdrawRates['USD'] ?? ''}
                    onChange={(e) => setEditingWithdrawRates((prev) => ({ ...prev, USD: e.target.value }))}
                    className="w-32 h-10 bg-slate-950 border-white/15 rounded-xl text-right font-mono font-bold text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {OPERATOR_COUNTRY_OPTIONS.map((c) => {
                  const curr = getCurrencyForCountryOption(c.code);
                  return (
                    <div
                      key={c.code}
                      className="p-3.5 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {c.flag} {c.name}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono">1 {curr} = ? ৳ BDT</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] text-slate-500 font-bold">৳</span>
                        <Input
                          type="number"
                          step="any"
                          min="0"
                          placeholder="0.00"
                          value={editingWithdrawRates[c.code] ?? ''}
                          onChange={(e) =>
                            setEditingWithdrawRates((prev) => ({ ...prev, [c.code]: e.target.value }))
                          }
                          className="w-24 h-9 bg-slate-950 border-white/15 rounded-xl text-right font-mono text-xs font-bold text-white"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
           </div>

           <div className="p-6 border-t border-white/5 bg-slate-950/60 flex gap-3 sticky bottom-0">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setIsWithdrawRateModalOpen(false)}
                className="flex-1 h-12 rounded-2xl font-bold"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleSaveWithdrawRates}
                disabled={loading}
                className="flex-[2] h-12 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-bold shadow-xl shadow-emerald-600/20"
              >
                {loading ? 'Saving...' : 'Save Withdraw TK Rates'}
              </Button>
           </div>
        </DialogContent>
      </Dialog>

      {/* Service Commissions Modal */}
      <Dialog open={isCommissionModalOpen} onOpenChange={setIsCommissionModalOpen}>
        <DialogContent className="max-w-2xl bg-slate-900 border-slate-800 text-white rounded-[2.5rem] p-0 overflow-hidden shadow-2xl">
           <div className="p-8 bg-gradient-to-br from-red-600/20 to-pink-600/20 border-b border-white/5 relative">
              <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 blur-3xl rounded-full translate-x-16 -translate-y-16" />
              <DialogTitle className="text-2xl font-display font-black tracking-tight">Service Commissions</DialogTitle>
              <p className="text-sm text-red-500/80 font-bold mt-1 uppercase tracking-widest">Set profit rates for @{selectedSubAdmin?.username}</p>
           </div>
           
           <div className="p-8 space-y-6 max-h-[60vh] overflow-y-auto custom-scrollbar">
              <div className="grid grid-cols-1 gap-6">
                 {[
                   { id: 'add_money', label: 'Add Money' },
                   { id: 'cash_in', label: 'Cash In' },
                   { id: 'exchange', label: 'Exchange' },
                   { id: 'withdraw', label: 'Withdraw' },
                   { id: 'recharge', label: 'Recharge' }
                 ].filter(s => (selectedSubAdmin?.allowed_services || selectedSubAdmin?.allowedServices || []).includes(s.id))
                  .map((service) => (
                   <div key={service.id} className="p-6 bg-white/5 rounded-2xl border border-white/10 space-y-4">
                      <div className="flex items-center justify-between">
                         <Label className="text-xs font-black uppercase tracking-widest text-slate-300">{service.label}</Label>
                         <div className="flex bg-slate-950 rounded-xl p-1 gap-1">
                            <button 
                              type="button"
                              onClick={() => setEditingCommissions({
                                ...editingCommissions,
                                [service.id]: { ...editingCommissions[service.id], type: 'percent' }
                              })}
                              className={cn(
                                "px-3 py-1 rounded-lg text-[8px] font-black uppercase transition-all",
                                editingCommissions[service.id]?.type === 'percent' ? "bg-red-600 text-white" : "text-slate-500 hover:text-white"
                              )}
                            >
                               Percent (%)
                            </button>
                            <button 
                              type="button"
                              onClick={() => setEditingCommissions({
                                ...editingCommissions,
                                [service.id]: { ...editingCommissions[service.id], type: 'fixed' }
                              })}
                              className={cn(
                                "px-3 py-1 rounded-lg text-[8px] font-black uppercase transition-all",
                                editingCommissions[service.id]?.type === 'fixed' ? "bg-red-600 text-white" : "text-slate-500 hover:text-white"
                              )}
                            >
                               Fixed
                            </button>
                         </div>
                      </div>
                      <div className="relative">
                         <Input 
                            type="number"
                            value={editingCommissions[service.id]?.value}
                            onChange={(e) => setEditingCommissions({
                              ...editingCommissions,
                              [service.id]: { ...editingCommissions[service.id], value: Number(e.target.value) }
                            })}
                            className="h-12 bg-white/5 border-white/10 rounded-xl px-5 font-black text-white"
                            placeholder="0"
                         />
                         <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-black text-slate-600">
                            {editingCommissions[service.id]?.type === 'percent' ? '%' : 'TC'}
                         </span>
                      </div>
                   </div>
                 ))}
              </div>
           </div>

           <div className="p-8 border-t border-white/5 bg-slate-950/50 flex gap-4">
              <Button 
                onClick={() => setIsCommissionModalOpen(false)}
                className="flex-1 h-12 bg-slate-800 hover:bg-slate-700 text-white rounded-2xl font-bold"
              >
                 Cancel
              </Button>
              <Button 
                onClick={handleUpdateCommissions}
                disabled={loading}
                className="flex-[2] h-12 bg-red-600 hover:bg-red-500 text-white rounded-2xl font-bold shadow-xl shadow-red-600/20"
              >
                 {loading ? 'Saving Rates...' : 'Save Commissions'}
              </Button>
           </div>
        </DialogContent>
      </Dialog>

      {/* Delete Sub Admin Confirmation Modal */}
      <Dialog open={isDeleteModalOpen} onOpenChange={setIsDeleteModalOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white rounded-[2rem] p-8">
          <div className="text-center space-y-4">
            <div className="w-16 h-16 bg-red-600/20 rounded-2xl flex items-center justify-center mx-auto">
              <Trash2 className="w-8 h-8 text-red-500" />
            </div>
            <DialogTitle className="text-2xl font-display font-black tracking-tight">Delete Sub Admin?</DialogTitle>
            <p className="text-sm text-slate-400">
              Are you sure you want to permanently delete{' '}
              <span className="text-white font-bold">
                {subAdminToDelete?.fullName || subAdminToDelete?.full_name || 'this operator'}
              </span>{' '}
              (<span className="text-red-400 font-mono">@{subAdminToDelete?.username}</span>)? This action cannot be undone.
            </p>
          </div>
          <DialogFooter className="flex gap-3 mt-6">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setIsDeleteModalOpen(false);
                setSubAdminToDelete(null);
              }}
              className="h-12 flex-1 rounded-xl font-bold"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleDeleteSubAdmin}
              disabled={loading}
              className="h-12 flex-1 bg-red-600 hover:bg-red-500 text-white rounded-xl font-bold"
            >
              {loading ? 'Deleting...' : 'Yes, Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImageViewer
        isOpen={isViewerOpen}
        onClose={() => setIsViewerOpen(false)}
        src={viewerSrc}
        alt="Document / Proof Preview"
      />
    </div>
  );
}
