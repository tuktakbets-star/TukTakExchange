import React, { useState, useEffect } from 'react';
import { supabaseService } from '../../lib/supabaseService';
import { useTranslation } from 'react-i18next';
import { 
  Wallet, 
  Search, 
  ExternalLink, 
  CheckCircle2, 
  XCircle, 
  Upload, 
  Plus,
  QrCode,
  Building2,
  Info,
  Trash2,
  Building,
  Clock
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ConfirmModal } from '@/components/ConfirmModal';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea.tsx';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter 
} from '@/components/ui/dialog';
import { useUsdRates } from '@/hooks/useUsdRates';
import { formatCurrencyAmount, SENDER_COUNTRIES } from '@/lib/currencyConfig';

function cleanMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (url.includes('/uploads/')) {
    const parts = url.split('/uploads/');
    return `/uploads/${parts[parts.length - 1]}`;
  }
  if (url.startsWith('http://') && window.location.protocol === 'https:') {
    return url.replace('http://', 'https://');
  }
  return url;
}

export default function AdminDeposits() {
  const { t } = useTranslation();
  const { usdRates, convert } = useUsdRates();
  const [requests, setRequests] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [wallets, setWallets] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'add_money' | 'cash_in'>('add_money');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState<string | null>(null);
  const [selectedSetupCountry, setSelectedSetupCountry] = useState('BDT');
  const [selectedAddMoneyCountry, setSelectedAddMoneyCountry] = useState('SAR');
  const [addMoneySettings, setAddMoneySettings] = useState<any>(null);
  const [cashInSettings, setCashInSettings] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [localQrFile, setLocalQrFile] = useState<File | null>(null);
  const [localQrPreview, setLocalQrPreview] = useState<string | null>(null);
  const [bankList, setBankList] = useState<any[]>([]);
  const [bankFiles, setBankFiles] = useState<Map<string, File>>(new Map()); // Use string ID
  const [bankPreviews, setBankPreviews] = useState<Map<string, string>>(new Map()); // Use string ID
  const [addMoneySystemType, setAddMoneySystemType] = useState<'system1' | 'system2'>('system1');

  // System 2 state variables
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [isPaymentInfoModalOpen, setIsPaymentInfoModalOpen] = useState(false);
  const [adminBankName, setAdminBankName] = useState('');
  const [adminAccountHolder, setAdminAccountHolder] = useState('');
  const [adminAccountNumber, setAdminAccountNumber] = useState('');
  const [adminTransactionMessage, setAdminTransactionMessage] = useState('');
  const [adminPaymentQrFile, setAdminPaymentQrFile] = useState<File | null>(null);
  const [adminPaymentQrPreview, setAdminPaymentQrPreview] = useState<string | null>(null);
  const [configuredBanks, setConfiguredBanks] = useState<any[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (addMoneySettings?.value?.systemType) {
      setAddMoneySystemType(addMoneySettings.value.systemType);
    }
  }, [addMoneySettings]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedProof, setSelectedProof] = useState<string | null>(null);
  
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState<any>(null);

  useEffect(() => {
    const unsubTX = supabaseService.subscribeToCollection('transactions', [], (data) => {
      setRequests(data.filter((tx: any) => {
        const type = tx.type?.toLowerCase();
        return type === 'deposit' || type === 'cash_in' || type === 'add_money' || type === 'cashin';
      }));
    });
    const unsubUsers = supabaseService.subscribeToCollection('users', [], (data) => {
      setUsers(data);
    });
    const unsubWallets = supabaseService.subscribeToCollection('wallets', [], (data) => setWallets(data));
    const unsubSettings = supabaseService.subscribeToCollection('admin_settings', [], (data) => {
      const amInfo = data.find((s: any) => s.key === 'add_money_settings');
      const ciInfo = data.find((s: any) => s.key === 'cash_in_settings');
      if (amInfo) {
        setAddMoneySettings(amInfo);
        if (amInfo.value && amInfo.value.banks) {
          setConfiguredBanks(amInfo.value.banks);
        }
      }
      if (ciInfo) setCashInSettings(ciInfo);
    });

    setLoading(false);
    return () => {
      unsubTX();
      unsubUsers();
      unsubWallets();
      unsubSettings();
    };
  }, []);

  useEffect(() => {
    let banks = [];
    if (activeTab === 'add_money') {
      const countryBanks = addMoneySettings?.value?.countries?.[selectedAddMoneyCountry]?.banks;
      const legacyBanks = selectedAddMoneyCountry === 'VND' ? (addMoneySettings?.value?.banks || []) : [];
      banks = countryBanks || legacyBanks || [];
    } else {
      banks = cashInSettings?.value?.countries?.[selectedSetupCountry]?.banks || [];
    }
    // Ensure all banks have a stable ID for react state management
    setBankList(banks.map((b: any) => ({ ...b, id: b.id || Math.random().toString(36).substr(2, 9) })));
  }, [activeTab, selectedSetupCountry, selectedAddMoneyCountry, addMoneySettings, cashInSettings]);

  const addBankRow = () => {
    const newId = Math.random().toString(36).substr(2, 9);
    setBankList([...bankList, { id: newId, bankName: '', accountNumber: '', accountHolder: '', active: false, qrUrl: '' }]);
  };

  const removeBankRow = (id: string) => {
    setBankList(bankList.filter(b => b.id !== id));
    setBankFiles(prev => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
    setBankPreviews(prev => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  };

  const updateBankRow = (id: string, field: string, value: any) => {
    const newBanks = [...bankList];
    const index = newBanks.findIndex(b => b.id === id);
    if (index === -1) return;

    if (field === 'active' && value === true) {
      // Toggle all others to false
      newBanks.forEach(b => b.active = b.id === id);
    } else {
      newBanks[index] = { ...newBanks[index], [field]: value };
    }
    setBankList(newBanks);
  };

  const handleBankQrUpload = (id: string, file: File) => {
    setBankFiles(prev => new Map(prev).set(id, file));
    const reader = new FileReader();
    reader.onload = (e) => {
      setBankPreviews(prev => new Map(prev).set(id, e.target?.result as string));
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    setLocalQrFile(null);
    setLocalQrPreview(null);
  }, [activeTab]);

  const handleUpdateSettings = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const currentSettings = activeTab === 'add_money' ? addMoneySettings : cashInSettings;
    const settingsKey = activeTab === 'add_money' ? 'add_money_settings' : 'cash_in_settings';
    
    setIsUploading(true);
    try {
      // 1. Upload individual bank QR codes
      const updatedBanks = await Promise.all(bankList.map(async (bank) => {
        const file = bankFiles.get(bank.id);
        if (file) {
          const url = await supabaseService.uploadFile(file);
          return { ...bank, qrUrl: url };
        }
        return bank;
      }));

      // 2. Filter valid banks
      const banks = updatedBanks.filter(b => b.bankName && b.accountNumber);

      // 3. Upload video tutorial file if present
      let finalVideoUrl = formData.get('howToPayVideoUrl') as string;
      if (videoFile) {
        const uploadedUrl = await supabaseService.uploadFile(videoFile);
        if (uploadedUrl) {
          finalVideoUrl = uploadedUrl;
        }
      }

      let value = { ...currentSettings?.value };
      const parsedTimeout = Number(formData.get('agentAcceptTimeoutSec'));
      const agentAcceptTimeoutSec = Number.isFinite(parsedTimeout)
        ? Math.max(60, Math.min(600, Math.round(parsedTimeout)))
        : (Number(currentSettings?.value?.agentAcceptTimeoutSec) || 180);

      if (activeTab === 'add_money') {
        const newCountries = {
          ...(value.countries || {}),
          [selectedAddMoneyCountry]: {
            banks,
            updatedAt: new Date().toISOString()
          }
        };
        value = {
          ...value,
          countries: newCountries,
          ...(selectedAddMoneyCountry === 'VND' ? { banks } : {}),
          instructions: formData.get('instructions'),
          terms: formData.get('terms'),
          howToPayVideoUrl: finalVideoUrl,
          agentAcceptTimeoutSec,
          systemType: addMoneySystemType
        };
        // Use the active bank's QR as the main QR if one is active
        const activeBank = banks.find(b => b.active);
        if (activeBank && selectedAddMoneyCountry === 'VND') value.qrCode = activeBank.qrUrl;
      } else {
        const countryKey = selectedSetupCountry;
        const rate = parseFloat(formData.get('rate') as string) || 0;
        
        const newRates = { ...(value.rates || {}), [countryKey]: rate };
        const newCountries = { 
          ...(value.countries || {}), 
          [countryKey]: { 
            banks,
            updatedAt: new Date().toISOString()
          } 
        };

        value = {
          ...value,
          instructions: formData.get('instructions'),
          terms: formData.get('terms'),
          howToPayVideoUrl: finalVideoUrl,
          agentAcceptTimeoutSec,
          rates: newRates,
          countries: newCountries
        };
        
        const activeBank = banks.find(b => b.active);
        if (activeBank) value.qrCode = activeBank.qrUrl;
      }

      if (currentSettings) {
        const res = await supabaseService.updateDocument('admin_settings', currentSettings.id, { key: settingsKey, value, updated_at: new Date().toISOString() });
        if (!res.success) {
          toast.error(res.error?.message || 'Failed to save settings in database.');
          return;
        }
      } else {
        const docId = await supabaseService.addDocument('admin_settings', { key: settingsKey, value, updated_at: new Date().toISOString() });
        if (!docId) {
          toast.error('Failed to save settings in database.');
          return;
        }
      }
      
      // Clear local file states
      setBankFiles(new Map());
      setBankPreviews(new Map());
      setVideoFile(null);
      setVideoPreview(null);
      
      toast.success(`Settings updated successfully for ${activeTab === 'add_money' ? selectedAddMoneyCountry : selectedSetupCountry}`);
    } catch (error: any) {
      console.error(error);
      toast.error('Failed to update settings: ' + (error?.message || String(error)));
    } finally {
      setIsUploading(false);
    }
  };

  const getConfiguredBanksForOrder = (tx: any) => {
    const curr = String(tx?.currency || '').toUpperCase();
    const countryBanks = addMoneySettings?.value?.countries?.[curr]?.banks;
    if (Array.isArray(countryBanks) && countryBanks.length > 0) return countryBanks;
    const allCountryBanks = Object.values(addMoneySettings?.value?.countries || {}).flatMap((c: any) => c?.banks || []);
    if (allCountryBanks.length > 0) return allCountryBanks;
    return addMoneySettings?.value?.banks || [];
  };

  const handleSelectPreconfiguredBank = (bankId: string) => {
    const bank = configuredBanks.find(b => b.id === bankId);
    if (bank) {
      setAdminBankName(bank.bankName || '');
      setAdminAccountHolder(bank.accountHolder || '');
      setAdminAccountNumber(bank.accountNumber || '');
      setAdminPaymentQrPreview(bank.qrUrl || '');
    }
  };

  const handleSubmitPaymentInfo = async () => {
    if (!selectedOrder) return;
    if (!adminBankName || !adminAccountHolder || !adminAccountNumber) {
      toast.error('Please fill in bank name, account holder, and account number!');
      return;
    }

    setIsSubmitting(true);
    toast.loading('Submitting payment instructions...', { id: 'provide-payment-info' });

    try {
      let qrUrl = adminPaymentQrPreview || '';
      if (adminPaymentQrFile) {
        qrUrl = await supabaseService.uploadFile(adminPaymentQrFile);
      }

      const updateData = {
        status: 'waiting_user_payment',
        admin_bank_name: adminBankName,
        admin_account_holder: adminAccountHolder,
        admin_account_number: adminAccountNumber,
        admin_transaction_message: adminTransactionMessage,
        admin_payment_qr: qrUrl,
        payment_info_provided_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      const res = await supabaseService.updateDocument('transactions', selectedOrder.id, updateData);
      
      if (res.success) {
        toast.success('Payment details provided. Awaiting customer deposit!', { id: 'provide-payment-info' });
        setIsPaymentInfoModalOpen(false);
      } else {
        toast.error('Failed to submit details.', { id: 'provide-payment-info' });
      }
    } catch (err: any) {
      toast.error('Error: ' + err.message, { id: 'provide-payment-info' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAccept = async (tx: any) => {
    try {
      let targetStatus = 'accepted';
      if (tx.method === 'ADD_MONEY_S2') {
        targetStatus = 'waiting_payment_info';
      }
      
      await supabaseService.updateDocument('transactions', tx.id, { 
        status: targetStatus,
        updated_at: new Date().toISOString()
      });
      
      if (targetStatus === 'waiting_payment_info') {
        toast.success('Required: Please select Set Bank Info to provide payment instructions.');
        setSelectedOrder(tx);
        setConfiguredBanks(getConfiguredBanksForOrder(tx));
        setAdminBankName('');
        setAdminAccountHolder('');
        setAdminAccountNumber('');
        setAdminTransactionMessage('');
        setAdminPaymentQrPreview('');
        setAdminPaymentQrFile(null);
        setIsPaymentInfoModalOpen(true);
      } else {
        toast.success('Order Accepted - You have claimed this task.');
      }
    } catch (error) {
      toast.error('Failed to accept order');
    }
  };

  const handleApprove = async (tx: any) => {
    setConfirmConfig({
      title: t('approve_deposit'),
      description: t('approve_deposit_confirm_msg'),
      onConfirm: async () => {
        try {
          await supabaseService.updateWalletBalance(tx.uid, tx.currency, Number(tx.amount), 0);

          await supabaseService.updateDocument('transactions', tx.id, { 
            status: 'completed', 
            updated_at: new Date().toISOString() 
          });

          await supabaseService.addDocument('notifications', {
            uid: tx.uid,
            title: 'Deposit Approved',
            message: `Your deposit of ${tx.amount} ${tx.currency} has been approved.`,
            type: 'transaction',
            tx_id: tx.id,
            read: false,
            created_at: new Date().toISOString()
          });

          toast.success(t('completed'));
        } catch (error) {
          toast.error(t('operation_failed'));
        }
      }
    });
    setIsConfirmOpen(true);
  };

  const handleReject = async (tx: any) => {
    // For rejection, we'll just use a simple confirm for now to avoid prompt()
    setConfirmConfig({
      title: t('reject_deposit'),
      description: t('reject_deposit_confirm_msg'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          await supabaseService.updateDocument('transactions', tx.id, { 
            status: 'failed', 
            rejection_reason: 'Invalid payment proof',
            updated_at: new Date().toISOString() 
          });

          await supabaseService.addDocument('notifications', {
            uid: tx.uid,
            title: 'Deposit Rejected',
            message: `Your deposit request was rejected. Reason: Invalid payment proof`,
            type: 'transaction',
            tx_id: tx.id,
            read: false,
            created_at: new Date().toISOString()
          });

          toast.success(t('completed'));
        } catch (error) {
          toast.error(t('operation_failed'));
        }
      }
    });
    setIsConfirmOpen(true);
  };

  const filteredRequests = [...requests]
    .sort((a, b) => {
      const timeB = new Date(b.createdAt || b.created_at || b.created_at || 0).getTime() || 0;
      const timeA = new Date(a.createdAt || a.created_at || a.created_at || 0).getTime() || 0;
      return timeB - timeA;
    })
    .filter(req => {
      const user = users.find(u => u.uid === req.uid);
      const typeLower = req.type?.toLowerCase() || '';
      const matchesTab = activeTab === 'add_money' 
        ? (typeLower === 'deposit' || typeLower === 'add_money') 
        : (typeLower === 'cash_in' || typeLower === 'cashin');
      
      if (!searchQuery) return matchesTab;

      const searchLower = searchQuery.toLowerCase();
      const matchesSearch = (user?.displayName?.toLowerCase().includes(searchLower)) || 
                           (user?.uid?.toLowerCase().includes(searchLower)) ||
                           (user?.email?.toLowerCase().includes(searchLower)) ||
                           (req.id?.toLowerCase().includes(searchLower));
      
      return matchesTab && matchesSearch;
    });

  const currentSettings = activeTab === 'add_money' ? addMoneySettings : cashInSettings;

  return (
    <div className="space-y-10">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h1 className="text-3xl font-display font-bold">Deposit Management</h1>
          <p className="text-slate-400 mt-1">Manage Multi-Country Local Bank / Mobile Wallet Add Money and Cash In requests.</p>
        </div>

        <div className="flex p-1 bg-white/5 rounded-2xl border border-white/5">
          <button
            onClick={() => setActiveTab('add_money')}
            className={cn(
              "px-6 py-2.5 rounded-xl text-sm font-bold transition-all",
              activeTab === 'add_money' ? "bg-red-600 text-white shadow-lg shadow-red-600/20" : "text-slate-400 hover:text-white"
            )}
          >
            Add Money (Local Banks)
          </button>
          <button
            onClick={() => setActiveTab('cash_in')}
            className={cn(
              "px-6 py-2.5 rounded-xl text-sm font-bold transition-all",
              activeTab === 'cash_in' ? "bg-red-600 text-white shadow-lg shadow-red-600/20" : "text-slate-400 hover:text-white"
            )}
          >
            Cash In (Payout Countries)
          </button>
        </div>
      </div>

      {/* Admin Settings Section */}
      <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-red-600/10 rounded-xl flex items-center justify-center text-red-500">
              <Building2 className="w-5 h-5" />
            </div>
            <h3 className="text-xl font-display font-bold">
              {activeTab === 'add_money'
                ? `Add Money Setup — ${selectedAddMoneyCountry} Local Bank / Mobile Wallet`
                : 'Cash In Setup (Multiple Countries)'}
            </h3>
          </div>

          {activeTab === 'add_money' ? (
            <div className="flex flex-wrap gap-1.5 p-1.5 bg-white/5 rounded-2xl border border-white/5">
              {SENDER_COUNTRIES.map(c => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setSelectedAddMoneyCountry(c.currency)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5",
                    selectedAddMoneyCountry === c.currency
                      ? "bg-red-600 text-white shadow-lg shadow-red-600/20"
                      : "text-slate-400 hover:text-white hover:bg-white/5"
                  )}
                >
                  <span>{c.flag}</span>
                  <span>{c.currency}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex gap-2 p-1 bg-white/5 rounded-xl border border-white/5">
              {['BDT', 'INR', 'PKR', 'NPR'].map(curr => (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setSelectedSetupCountry(curr)}
                  className={cn(
                    "px-4 py-1.5 rounded-lg text-xs font-bold transition-all",
                    selectedSetupCountry === curr ? "bg-red-600 text-white" : "text-slate-400 hover:text-white"
                  )}
                >
                  {curr}
                </button>
              ))}
            </div>
          )}
        </div>
        
        <form key={`${activeTab}-${activeTab === 'add_money' ? selectedAddMoneyCountry : selectedSetupCountry}-${currentSettings?.id}`} onSubmit={handleUpdateSettings} className="grid md:grid-cols-4 gap-8">
          <div className="space-y-4 md:col-span-3">
            <div className="flex items-center justify-between mb-4">
              <div>
                <Label className="text-lg font-display font-bold block">
                  {activeTab === 'add_money'
                    ? `${selectedAddMoneyCountry} Bank & Mobile Wallet Accounts`
                    : 'Bank Account Settings'}
                </Label>
                <p className="text-xs text-slate-500">
                  {activeTab === 'add_money'
                    ? `Users in ${SENDER_COUNTRIES.find(c => c.currency === selectedAddMoneyCountry)?.name || selectedAddMoneyCountry} will see active ${selectedAddMoneyCountry} accounts here when depositing.`
                    : 'Configure receiving accounts for this section. Only one account can be active at a time.'}
                </p>
              </div>
              <Button 
                type="button" 
                variant="outline" 
                size="sm" 
                onClick={addBankRow}
                className="h-10 px-4 rounded-xl border-white/10 hover:bg-white/5 flex items-center gap-2 font-bold"
              >
                <Plus className="w-4 h-4" />
                Add New Bank / Wallet
              </Button>
            </div>

            {activeTab === 'cash_in' && (
              <div className="p-4 bg-red-500/5 border border-red-500/10 rounded-2xl mb-6 space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-[10px] uppercase text-red-400 font-bold tracking-widest block">
                    Cash In TC Override Rate ({selectedSetupCountry})
                  </Label>
                  <span className="text-[11px] font-mono text-emerald-400">
                    Hub Live: 1 TC = {(usdRates[selectedSetupCountry] || 0).toLocaleString()} {selectedSetupCountry}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex-1 relative">
                     <Input 
                      name="rate" 
                      type="number"
                      step="0.00000001"
                      defaultValue={currentSettings?.value?.rates?.[selectedSetupCountry]}
                      placeholder={`Leave blank to use hub rate (${usdRates[selectedSetupCountry] || ''})`} 
                      className="bg-white/5 border-white/10 h-12 rounded-xl pl-36" 
                    />
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-xs">1 TC = ? {selectedSetupCountry}</span>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 overflow-y-auto pr-2 custom-scrollbar max-h-[600px]">
              {bankList.length === 0 ? (
                <div className="md:col-span-2 text-center py-12 rounded-[2.5rem] border border-dashed border-white/10 bg-white/5">
                  <div className="w-16 h-16 bg-white/5 rounded-2xl flex items-center justify-center mx-auto mb-4">
                    <Building2 className="w-8 h-8 text-slate-500" />
                  </div>
                  <p className="text-slate-400 font-medium">No banks added yet</p>
                  <p className="text-slate-600 text-sm mt-1">Click the button above to add your first receiving account.</p>
                </div>
              ) : (
                bankList.map((bank) => (
                  <Card key={bank.id} className={cn(
                    "relative group overflow-hidden border transition-all duration-300 rounded-[2rem]",
                    bank.active ? "bg-red-600/5 border-red-600/20" : "bg-white/5 border-white/10"
                  )}>
                    {/* Bank Header with Switch */}
                    <div className={cn(
                      "flex items-center justify-between p-5 border-b",
                      bank.active ? "bg-red-600/10 border-red-600/10" : "bg-white/5 border-white/5"
                    )}>
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "w-10 h-10 rounded-xl flex items-center justify-center",
                          bank.active ? "bg-red-600 text-white shadow-lg shadow-red-600/20" : "bg-white/5 text-slate-400"
                        )}>
                          <Building2 className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-bold text-slate-400 uppercase tracking-widest block leading-none mb-1">Account Pool</span>
                          <h4 className="font-bold text-sm leading-none">{bank.bankName || 'New Account'}</h4>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-3 bg-black/20 py-2 px-3 rounded-xl border border-white/5 shadow-inner">
                          <span className={cn("text-[10px] font-black uppercase tracking-widest transition-colors", bank.active ? "text-green-500" : "text-slate-500")}>
                            {bank.active ? 'ACTIVE (ON)' : 'DISABLED'}
                          </span>
                          <Switch 
                            checked={bank.active}
                            onCheckedChange={(checked) => updateBankRow(bank.id, 'active', checked)}
                            className="data-[state=checked]:bg-green-500"
                          />
                        </div>
                        <Button 
                          type="button"
                          variant="ghost" 
                          size="icon" 
                          onClick={() => removeBankRow(bank.id)}
                          className="h-10 w-10 text-red-500 hover:bg-red-500/10 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <Trash2 className="w-5 h-5" />
                        </Button>
                      </div>
                    </div>

                    <div className="p-6 space-y-6">
                      {/* Photo Section */}
                      <div className="flex items-start gap-4">
                        <div className="flex-1 space-y-2">
                           <Label className="text-[10px] uppercase text-slate-500 font-bold tracking-widest">QR Code Photo</Label>
                           <div className="flex items-center gap-3">
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => document.getElementById(`bank-qr-${bank.id}`)?.click()}
                                className="h-12 px-4 rounded-xl border-white/10 hover:bg-white/5 flex items-center gap-3 flex-1"
                              >
                                <Upload className="w-4 h-4" />
                                <span className="text-xs">{bankFiles.get(bank.id) ? 'Photo Updated' : bank.qrUrl ? 'Change Photo' : 'Upload Photo'}</span>
                              </Button>
                              <input 
                                id={`bank-qr-${bank.id}`}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) handleBankQrUpload(bank.id, file);
                                }}
                              />
                           </div>
                        </div>

                        {(bankPreviews.get(bank.id) || bank.qrUrl) && (
                          <div className="w-20 h-20 bg-slate-950 rounded-xl border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                            <img 
                              src={bankPreviews.get(bank.id) || bank.qrUrl} 
                              alt="QR" 
                              className="w-full h-full object-contain p-2"
                              referrerPolicy="no-referrer"
                            />
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-4">
                        <div className="space-y-1.5">
                          <Label className="text-[10px] uppercase text-slate-500 font-bold tracking-widest">Bank/Wallet Name</Label>
                          <Input 
                            value={bank.bankName}
                            onChange={(e) => updateBankRow(bank.id, 'bankName', e.target.value)}
                            placeholder="e.g. Vietcombank / bKash" 
                            className="bg-white/5 border-white/10 h-12 rounded-xl text-sm" 
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[10px] uppercase text-slate-500 font-bold tracking-widest">Account Holder</Label>
                          <Input 
                            value={bank.accountHolder}
                            onChange={(e) => updateBankRow(bank.id, 'accountHolder', e.target.value)}
                            placeholder="Full Name" 
                            className="bg-white/5 border-white/10 h-12 rounded-xl text-sm" 
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[10px] uppercase text-slate-500 font-bold tracking-widest">Account Number / Phone</Label>
                          <Input 
                            value={bank.accountNumber}
                            onChange={(e) => updateBankRow(bank.id, 'accountNumber', e.target.value)}
                            placeholder="0123456789" 
                            className="bg-white/5 border-white/10 h-12 rounded-xl text-sm font-mono" 
                          />
                        </div>
                      </div>
                    </div>
                  </Card>
                ))
              )}
            </div>
            
            {activeTab === 'add_money' && (
              <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3 mt-4 text-left">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <Label className="text-sm font-bold text-white flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-cyan-400" />
                      Add Money Operating System
                    </Label>
                    <p className="text-[11px] text-slate-400 mt-0.5">Select the transactional system flow logic for deposit requests.</p>
                  </div>
                  <div className="flex gap-1.5 p-1 bg-black/30 rounded-xl border border-white/5 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setAddMoneySystemType('system1')}
                      className={cn(
                        "px-3 py-1.5 rounded-lg text-xs font-bold transition-all",
                        addMoneySystemType === 'system1' 
                          ? "bg-blue-600 text-white shadow-md shadow-blue-600/20" 
                          : "text-slate-400 hover:text-slate-200"
                      )}
                    >
                      System 1 (Standard)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddMoneySystemType('system2')}
                      className={cn(
                        "px-3 py-1.5 rounded-lg text-xs font-bold transition-all",
                        addMoneySystemType === 'system2' 
                          ? "bg-cyan-600 text-white shadow-md shadow-cyan-600/20" 
                          : "text-slate-400 hover:text-slate-200"
                      )}
                    >
                      System 2 (Two-Step Interactive)
                    </button>
                  </div>
                </div>
                {addMoneySystemType === 'system2' && (
                  <div className="p-2.5 bg-[#eab308]/10 border border-yellow-500/20 rounded-xl text-[10px] text-yellow-500 leading-normal font-semibold uppercase italic">
                    ⚠️ System 2 Flow: User Request Amount → Warnings → Waiting Admin payment info → User submits payment Receipt → Admin/Operator Manual Release.
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2 mt-4">
              <Label className="flex items-center gap-2">
                <Info className="w-4 h-4 text-slate-500" />
                Deposit Instructions
              </Label>
              <Textarea 
                name="instructions" 
                defaultValue={currentSettings?.value?.instructions}
                placeholder="Enter step by step instructions..." 
                className="w-full bg-white/5 border-white/10 rounded-2xl p-4 min-h-[80px] text-sm" 
              />
            </div>

            <div className="space-y-2 p-5 bg-white/5 border border-white/10 rounded-2xl">
              <Label htmlFor="agentAcceptTimeoutSec" className="text-sky-400 font-bold block">
                Agent Accept Countdown Timer (Seconds)
              </Label>
              <Input
                id="agentAcceptTimeoutSec"
                name="agentAcceptTimeoutSec"
                type="number"
                min={60}
                max={600}
                step={10}
                defaultValue={currentSettings?.value?.agentAcceptTimeoutSec || 180}
                placeholder="180"
                className="w-full max-w-xs bg-white/5 border-white/10 h-12 rounded-xl px-4 text-sm font-semibold"
              />
              <p className="text-xs text-slate-400">
                Waiting countdown shown to users while an operator or admin accepts the order (60–600 seconds, default 180 = 3 minutes).
              </p>
            </div>

            <div className="space-y-3 p-5 bg-white/5 border border-white/10 rounded-2xl">
              <Label className="flex items-center gap-2 text-cyan-400 font-bold">
                <Info className="w-4 h-4" />
                How to Pay Video (Upload video file directly OR enter YouTube link)
              </Label>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-[11px] text-slate-400 uppercase tracking-wider">Option A: Link / YouTube URL</Label>
                  <Input 
                    name="howToPayVideoUrl" 
                    defaultValue={currentSettings?.value?.howToPayVideoUrl || ''}
                    placeholder="e.g. https://www.youtube.com/embed/dQw4w9WgXcQ" 
                    className="w-full bg-white/5 border-white/10 h-12 rounded-xl px-4 text-sm font-semibold" 
                  />
                </div>
                
                <div className="space-y-2">
                  <Label className="text-[11px] text-slate-400 uppercase tracking-wider">Option B: Direct Video File Upload</Label>
                  <div className="flex gap-2">
                    <Button 
                      type="button"
                      variant="outline"
                      className="h-12 rounded-xl bg-white/5 border-white/10 text-xs flex-1 flex gap-2 items-center text-slate-200"
                      onClick={() => document.getElementById('admin-video-upload')?.click()}
                    >
                      <Upload className="w-4 h-4 text-cyan-400" />
                      {videoFile ? 'Change Video File' : 'Choose Video File'}
                    </Button>
                    <input 
                      type="file" 
                      id="admin-video-upload" 
                      accept="video/*" 
                      className="hidden" 
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setVideoFile(file);
                          setVideoPreview(URL.createObjectURL(file));
                        }
                      }}
                    />
                    {(videoFile || currentSettings?.value?.howToPayVideoUrl) && (
                      <Button 
                        type="button"
                        variant="destructive"
                        className="h-12 w-12 rounded-xl p-0 flex items-center justify-center bg-red-500/10 hover:bg-red-500/20 text-red-500 border border-red-500/20"
                        onClick={() => {
                          setVideoFile(null);
                          setVideoPreview(null);
                          const input = document.getElementsByName('howToPayVideoUrl')[0] as HTMLInputElement;
                          if (input) input.value = '';
                        }}
                        title="Clear video"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {/* Video Player Preview */}
              {(videoPreview || (currentSettings?.value?.howToPayVideoUrl && !videoFile)) && (
                <div className="mt-4 pt-4 border-t border-white/5 space-y-2">
                  <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest block">Video Player Preview:</span>
                  <div className="aspect-video w-full rounded-xl overflow-hidden bg-black border border-white/10 relative">
                    {videoFile ? (
                      <video 
                        src={videoPreview || undefined} 
                        controls 
                        className="w-full h-full object-contain"
                      />
                    ) : currentSettings?.value?.howToPayVideoUrl?.includes('youtube.com') || currentSettings?.value?.howToPayVideoUrl?.includes('youtu.be') ? (
                      <iframe 
                        src={currentSettings.value.howToPayVideoUrl.includes('watch?v=') 
                          ? `https://www.youtube.com/embed/${currentSettings.value.howToPayVideoUrl.split('v=')[1]?.split('&')[0]}` 
                          : currentSettings.value.howToPayVideoUrl
                        } 
                        className="w-full h-full animate-fade-in" 
                        allowFullScreen
                      />
                    ) : (
                      <video 
                        src={cleanMediaUrl(currentSettings?.value?.howToPayVideoUrl)} 
                        controls 
                        className="w-full h-full object-contain"
                        key={cleanMediaUrl(currentSettings?.value?.howToPayVideoUrl)}
                      />
                    )}
                  </div>
                </div>
              )}
              
              <p className="text-[10px] text-slate-500 italic pl-1">
                Upload a direct MP4/web video file, or enter an embeddable YouTube video URL.
              </p>
            </div>

            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-red-400">
                <Info className="w-4 h-4" />
                Terms & Conditions
              </Label>
              <Textarea 
                name="terms" 
                defaultValue={currentSettings?.value?.terms}
                placeholder="Enter rules, limits, etc..." 
                className="w-full bg-white/5 border-white/10 rounded-2xl p-4 min-h-[80px] text-sm" 
              />
            </div>
          </div>

          <div className="flex flex-col justify-end">
            <Button type="submit" variant="send" disabled={isUploading} className="w-full h-14 font-bold rounded-2xl">
              {isUploading ? 'Uploading...' : 'Save All Settings'}
            </Button>
            <p className="text-[10px] text-slate-500 mt-2 text-center">Settings updated for {activeTab === 'cash_in' ? selectedSetupCountry : selectedAddMoneyCountry}.</p>
          </div>
        </form>
      </Card>

      {/* Request List Section */}
      <Card className="glass-dark border-white/5 rounded-[2.5rem] overflow-hidden">
        <div className="p-8 border-b border-white/5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <h3 className="text-xl font-display font-bold">
            {activeTab === 'add_money' ? 'Add Money History' : 'Cash In History'}
          </h3>
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <Input 
              placeholder={t('search')} 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-11 bg-white/5 border-white/10 w-full md:w-80 h-11 rounded-2xl" 
            />
          </div>
        </div>

        {/* Desktop View */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="text-slate-500 text-[10px] uppercase tracking-[0.2em] border-b border-white/5">
                <th className="px-8 py-5">{t('totalUsers')}</th>
                <th className="px-8 py-5">{t('amount')}</th>
                <th className="px-8 py-5">{t('type')}</th>
                <th className="px-8 py-5">{t('confirmTransfer')}</th>
                <th className="px-8 py-5">{t('date')}</th>
                <th className="px-8 py-5">{t('status')}</th>
                <th className="px-8 py-5 text-right">{t('quickActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              <AnimatePresence mode="popLayout">
                {filteredRequests.map((tx) => {
                  const user = users.find(u => u.uid === tx.uid);
                  return (
                    <motion.tr 
                      key={tx.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="hover:bg-white/5 transition-colors group"
                    >
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center font-bold text-slate-400">
                            {user?.displayName?.charAt(0)}
                          </div>
                          <div>
                            <p className="font-bold text-sm">{user?.displayName || t('unknown')}</p>
                            <p className="text-[10px] text-slate-500 font-mono">{(tx.uid || '').slice(0, 12)}...</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-8 py-6">
                        <p className="font-display font-bold text-lg">{formatCurrencyAmount(tx.amount, tx.currency || 'USD')}</p>
                        <p className="text-[10px] text-slate-500 uppercase tracking-widest">
                          {tx.currency === 'USD' ? 'TC' : (tx.currency || 'TC')} • ≈ {convert(Number(tx.amount || 0), tx.currency || 'USD', 'USD').toFixed(2)} TC
                        </p>
                      </td>
                      <td className="px-8 py-6">
                        <Badge variant="outline" className="border-white/10 bg-white/5 capitalize text-[10px]">
                          {tx.method || tx.type || 'deposit'}
                        </Badge>
                      </td>
                      <td className="px-8 py-6">
                        {tx.proofUrl ? (
                          <Button 
                            variant="ghost" 
                            className="text-red-500 hover:text-red-400 text-xs font-bold p-0 h-auto"
                            onClick={() => {
                              setSelectedProof(tx.proofUrl);
                              setIsModalOpen(true);
                            }}
                          >
                            <ExternalLink className="w-4 h-4 mr-2" />
                            {t('view_proof')}
                          </Button>
                        ) : (
                          <span className="text-slate-600 text-xs italic">{t('no_proof')}</span>
                        )}
                      </td>
                      <td className="px-8 py-6">
                        <p className="text-xs text-slate-400">{new Date(tx.createdAt || tx.created_at || Date.now()).toLocaleDateString()}</p>
                        <p className="text-[10px] text-slate-500">{new Date(tx.createdAt || tx.created_at || Date.now()).toLocaleTimeString()}</p>
                      </td>
                      <td className="px-8 py-6">
                        <Badge className={cn(
                          "rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider",
                          tx.status === 'completed' || tx.status === 'approved' ? "bg-green-500/10 text-green-500 border border-green-500/20" :
                          tx.status === 'pending' ? "bg-yellow-500/10 text-yellow-500 border border-yellow-500/20" :
                          tx.status === 'accepted' || tx.status === 'processing' ? "bg-blue-500/10 text-blue-500 border border-blue-500/20" :
                          tx.status === 'waiting_payment_info' ? "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20" :
                          tx.status === 'waiting_user_payment' ? "bg-indigo-500/10 text-indigo-400 border border-indigo-500/20" :
                          tx.status === 'rejected' ? "bg-red-500/10 text-red-500 border border-red-500/20" :
                          "bg-slate-500/10 text-slate-400 border border-slate-500/20"
                        )}>
                          {tx.status}
                        </Badge>
                      </td>
                      <td className="px-8 py-6 text-right">
                        <div className="flex justify-end gap-2">
                          {(tx.status === 'pending' || tx.status === 'waiting_payment_info' || tx.status === 'waiting_user_payment') && (
                            <>
                              {tx.status === 'waiting_payment_info' ? (
                                <Button 
                                  size="sm" 
                                  className="bg-cyan-600 hover:bg-cyan-500 h-9 px-4 rounded-xl text-white animate-pulse font-bold text-xs"
                                  onClick={() => {
                                    setSelectedOrder(tx);
                                    setConfiguredBanks(getConfiguredBanksForOrder(tx));
                                    setAdminBankName('');
                                    setAdminAccountHolder('');
                                    setAdminAccountNumber('');
                                    setAdminTransactionMessage('');
                                    setAdminPaymentQrPreview('');
                                    setAdminPaymentQrFile(null);
                                    setIsPaymentInfoModalOpen(true);
                                  }}
                                >
                                  Set Bank Info
                                </Button>
                              ) : tx.status === 'waiting_user_payment' ? (
                                <span className="text-xs font-semibold text-amber-500 italic block mr-2 animate-pulse mt-1.5">Awaiting User...</span>
                              ) : (
                                <Button 
                                  size="sm" 
                                  className="bg-brand-blue hover:bg-blue-500 h-9 px-4 rounded-xl text-white"
                                  onClick={() => handleAccept(tx)}
                                >
                                  {t('accept')}
                                </Button>
                              )}
                              <Button 
                                size="sm" 
                                className="h-9 px-4 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500/20 border border-red-500/20"
                                onClick={() => handleReject(tx)}
                              >
                                <XCircle className="w-4 h-4 mr-2" />
                                {t('reject')}
                              </Button>
                            </>
                          )}
                          {(tx.status === 'accepted' || tx.status === 'processing') && (
                            <>
                              <Button 
                                size="sm" 
                                className="h-9 px-4 rounded-xl bg-green-600 hover:bg-green-500 text-white font-bold"
                                onClick={() => handleApprove(tx)}
                              >
                                <CheckCircle2 className="w-4 h-4 mr-2" />
                                {t('approve')}
                              </Button>
                              <Button 
                                size="sm" 
                                className="h-9 px-4 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500/20 border border-red-500/20"
                                onClick={() => handleReject(tx)}
                              >
                                <XCircle className="w-4 h-4 mr-2" />
                                {t('reject')}
                              </Button>
                            </>
                          )}
                          {(tx.status === 'completed' || tx.status === 'approved') && (
                            <span className="text-slate-600 text-xs italic">{t('completed')}</span>
                          )}
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
          {filteredRequests.length === 0 && (
            <div className="py-20 text-center flex flex-col items-center justify-center">
              <div className="w-20 h-20 bg-white/5 rounded-[2rem] flex items-center justify-center mb-4">
                <Wallet className="w-10 h-10 text-slate-700" />
              </div>
              <h3 className="text-xl font-bold text-slate-400">No Deposit Requests</h3>
              <p className="text-sm text-slate-600 mt-2">Any Add Money or Cash In requests will appear here.</p>
            </div>
          )}
        </div>

        {/* Mobile View */}
        <div className="lg:hidden p-4 space-y-4">
          <AnimatePresence mode="popLayout">
            {filteredRequests.map((tx) => {
              const user = users.find(u => u.uid === tx.uid);
              return (
                <motion.div 
                  key={tx.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="bg-white/5 border border-white/10 rounded-3xl p-6 space-y-6"
                >
                  <div className="flex justify-between items-start">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center font-bold text-slate-400">
                        {user?.displayName?.charAt(0)}
                      </div>
                      <div>
                        <p className="font-bold text-sm tracking-tight">{user?.displayName || 'Unknown'}</p>
                        <p className="text-[10px] text-slate-500 font-mono">#{(tx.id || '').slice(0, 8)}</p>
                      </div>
                    </div>
                    <Badge className={cn(
                      "rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider",
                      tx.status === 'completed' || tx.status === 'approved' ? "bg-green-500/10 text-green-500 border border-green-500/20" :
                      tx.status === 'pending' ? "bg-yellow-500/10 text-yellow-500 border border-yellow-500/20" :
                      tx.status === 'accepted' || tx.status === 'processing' ? "bg-blue-500/10 text-blue-500 border border-blue-500/20" :
                      tx.status === 'waiting_payment_info' ? "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20" :
                      tx.status === 'waiting_user_payment' ? "bg-indigo-500/10 text-indigo-400 border border-indigo-500/20" :
                      tx.status === 'rejected' ? "bg-red-500/10 text-red-500 border border-red-500/20" :
                      "bg-slate-500/10 text-slate-400 border border-slate-500/20"
                    )}>
                      {tx.status}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-4 border-y border-white/5 py-4">
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Amount</p>
                      <p className="text-lg font-bold">{formatCurrencyAmount(tx.amount, tx.currency || 'USD')}</p>
                      <p className="text-[10px] text-slate-500 uppercase">
                        {tx.currency === 'USD' ? 'TC' : (tx.currency || 'TC')} • ≈ {convert(Number(tx.amount || 0), tx.currency || 'USD', 'USD').toFixed(2)} TC
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Method</p>
                      <Badge variant="outline" className="border-white/10 bg-white/5 capitalize text-[10px]">
                        {tx.method || tx.type || 'deposit'}
                      </Badge>
                      <p className="text-[10px] text-slate-500 mt-2">{new Date(tx.createdAt || tx.created_at || Date.now()).toLocaleDateString()}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    {tx.proofUrl ? (
                      <Button 
                        variant="ghost" 
                        className="text-red-500 text-[10px] font-bold uppercase p-0 h-auto"
                        onClick={() => {
                          setSelectedProof(tx.proofUrl);
                          setIsModalOpen(true);
                        }}
                      >
                        <ExternalLink className="w-4 h-4 mr-2" />
                        View Proof
                      </Button>
                    ) : (
                      <span className="text-slate-600 text-[10px] italic">No proof</span>
                    )}
                  </div>

                  {['pending', 'waiting_payment_info', 'waiting_user_payment'].includes(tx.status?.toLowerCase().trim()) && (
                    <div className="pt-2 flex gap-2">
                      {tx.status === 'waiting_payment_info' ? (
                        <Button 
                          className="flex-1 bg-cyan-600 hover:bg-cyan-500 text-white h-11 rounded-2xl font-bold text-xs animate-pulse"
                          onClick={() => {
                            setSelectedOrder(tx);
                            setConfiguredBanks(getConfiguredBanksForOrder(tx));
                            setAdminBankName('');
                            setAdminAccountHolder('');
                            setAdminAccountNumber('');
                            setAdminTransactionMessage('');
                            setAdminPaymentQrPreview('');
                            setAdminPaymentQrFile(null);
                            setIsPaymentInfoModalOpen(true);
                          }}
                        >
                          Convert & Set Bank
                        </Button>
                      ) : tx.status === 'waiting_user_payment' ? (
                        <div className="flex-1 flex items-center justify-center bg-amber-500/10 border border-amber-500/20 text-amber-500 h-11 rounded-2xl text-[11px] font-semibold animate-pulse italic">
                          Awaiting User...
                        </div>
                      ) : (
                        <Button 
                          className="flex-1 bg-brand-blue hover:bg-blue-500 text-white h-11 rounded-2xl font-bold text-xs"
                          onClick={() => handleAccept(tx)}
                        >
                          Accept Task
                        </Button>
                      )}
                      <Button 
                        variant="ghost" 
                        className="flex-1 text-red-500 bg-red-500/5 hover:bg-red-500/10 h-11 rounded-2xl font-bold text-xs border border-red-500/20"
                        onClick={() => handleReject(tx)}
                      >
                        Reject
                      </Button>
                    </div>
                  )}

                  {['accepted', 'processing'].includes(tx.status?.toLowerCase().trim()) && (
                    <div className="pt-2 flex gap-2">
                      <Button 
                        className="flex-1 bg-green-650 hover:bg-green-600 text-white h-11 rounded-2xl font-bold text-xs"
                        onClick={() => handleApprove(tx)}
                      >
                        Approve / Release
                      </Button>
                      <Button 
                        variant="ghost" 
                        className="flex-1 text-red-500 bg-red-500/5 hover:bg-red-500/10 h-11 rounded-2xl font-bold text-xs border border-red-500/20"
                        onClick={() => handleReject(tx)}
                      >
                        Reject
                      </Button>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </Card>

      {/* Proof Modal */}
      <AnimatePresence>
        {isModalOpen && selectedProof && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative max-w-4xl w-full max-h-[90vh] flex flex-col"
            >
              <Button 
                variant="ghost" 
                size="icon" 
                className="absolute -top-12 right-0 text-white hover:bg-white/10 rounded-full"
                onClick={() => {
                  setIsModalOpen(false);
                  setSelectedProof(null);
                }}
              >
                <XCircle className="w-8 h-8" />
              </Button>
              <div className="bg-slate-900 rounded-[2.5rem] overflow-hidden border border-white/10 p-4">
                <img 
                  src={selectedProof} 
                  alt="Payment Proof" 
                  className="w-full h-full object-contain rounded-2xl" 
                  referrerPolicy="no-referrer"
                />
              </div>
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

      {/* System 2 - Set Payment Info Dialog */}
      <Dialog open={isPaymentInfoModalOpen} onOpenChange={setIsPaymentInfoModalOpen}>
        <DialogContent className="max-w-md bg-[#0F141C] border border-white/10 text-white rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <Building className="w-5 h-5 text-cyan-400" />
              Submit Payment Instructions
            </DialogTitle>
            <p className="text-slate-400 text-xs">
              Provide the account or payment destination details so the client knows where to transfer the money.
            </p>
          </DialogHeader>

          <div className="space-y-4 my-4 text-left">
            {configuredBanks && configuredBanks.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Select From Configured Banks</label>
                <select
                  onChange={(e) => handleSelectPreconfiguredBank(e.target.value)}
                  className="w-full h-11 bg-white/5 border border-white/10 px-4 rounded-xl text-xs font-semibold focus:ring-1 focus:ring-cyan-500"
                  defaultValue=""
                >
                  <option value="" className="bg-[#0F141C] text-slate-400">-- Choose Preconfigured Bank --</option>
                  {configuredBanks.map((b: any) => (
                    <option key={b.id || b.bankName} value={b.id} className="bg-[#0F141C] text-white">
                      {b.bankName} - {b.accountNumber} ({b.accountHolder})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Bank / Wallet Name</label>
              <Input
                placeholder="e.g. Bkash, Nagad, City Bank"
                value={adminBankName}
                onChange={(e) => setAdminBankName(e.target.value)}
                className="h-11 bg-white/5 border-white/10 text-slate-100 rounded-xl text-xs font-semibold focus:ring-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Account Holder Name</label>
              <Input
                placeholder="e.g. John Doe"
                value={adminAccountHolder}
                onChange={(e) => setAdminAccountHolder(e.target.value)}
                className="h-11 bg-white/5 border-white/10 text-slate-100 rounded-xl text-xs font-semibold focus:ring-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Account Number / ID</label>
              <Input
                placeholder="e.g. 01712345678"
                value={adminAccountNumber}
                onChange={(e) => setAdminAccountNumber(e.target.value)}
                className="h-11 bg-white/5 border-white/10 text-slate-100 rounded-xl text-xs font-semibold focus:ring-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Transaction Ref Message / Remittance Alert (Optional)</label>
              <Input
                placeholder="e.g. Enter your system ID as reference message"
                value={adminTransactionMessage}
                onChange={(e) => setAdminTransactionMessage(e.target.value)}
                className="h-11 bg-white/5 border-white/10 text-slate-100 rounded-xl text-xs font-semibold focus:ring-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Dynamic QR Code (Optional)</label>
              <div className="flex gap-3 items-center">
                {adminPaymentQrPreview && (
                  <img
                    src={adminPaymentQrPreview}
                    alt="Bank QR Preview"
                    className="w-12 h-12 rounded-lg object-cover border border-white/10"
                    referrerPolicy="no-referrer"
                  />
                )}
                <input
                  type="file"
                  accept="image/*"
                  id="admin-qr-file-upload-dialog"
                  className="hidden"
                  onChange={(e) => {
                     const file = e.target.files?.[0];
                     if (file) {
                       setAdminPaymentQrFile(file);
                       setAdminPaymentQrPreview(URL.createObjectURL(file));
                     }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => document.getElementById('admin-qr-file-upload-dialog')?.click()}
                  className="h-10 text-xs border-dashed border-white/10 hover:border-cyan-500 transition-all text-slate-400 font-semibold"
                >
                  Upload Custom QR
                </Button>
              </div>
            </div>
          </div>

          <DialogFooter className="flex gap-2">
            <Button variant="ghost" className="rounded-xl h-12 flex-1" onClick={() => setIsPaymentInfoModalOpen(false)}>Cancel</Button>
            <Button
              onClick={handleSubmitPaymentInfo}
              disabled={isSubmitting}
              className="h-12 flex-1 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold shadow-lg shadow-cyan-600/10"
            >
              {isSubmitting ? 'Submitting...' : 'Submit details'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
