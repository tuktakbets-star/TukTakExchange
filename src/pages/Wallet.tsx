import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useUsdRates } from '../hooks/useUsdRates';
import {
  formatCurrencyAmount,
  getCurrencyDecimals,
} from '../lib/currencyConfig';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { supabaseService, where, orderBy } from '../lib/supabaseService';
import { QRScanner } from '../components/QRScanner';
import { calculateServiceFee } from '../lib/feeUtils';
import { 
  Plus, 
  ArrowUpRight, 
  ArrowDownLeft, 
  Wallet as WalletIcon, 
  History,
  Filter,
  Download,
  Search,
  Upload,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Eye,
  FileText,
  QrCode,
  Building2,
  Lock,
  ChevronRight,
  Clock,
  Camera,
  User,
  Calculator
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogTrigger,
  DialogFooter
} from '@/components/ui/dialog';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';

import { TransactionDetailsModal } from '../components/TransactionDetailsModal';

export default function Wallet() {
  const { t } = useTranslation();
  const { profile, userCountry, userCurrency } = useAuth();
  const { usdRates, localToUsd, usdToLocal } = useUsdRates();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [wallets, setWallets] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [activeTransactions, setActiveTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  // Dialog Open States
  const [isDepositOpen, setIsDepositOpen] = useState(false);
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  
  // Form states
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(userCurrency);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [pendingIncoming, setPendingIncoming] = useState<any[]>([]);
  const [adminSettings, setAdminSettings] = useState<any>(null);
  const [addMoneySettings, setAddMoneySettings] = useState<any>(null);

  // Withdrawal Detailed States
  const [withdrawBankName, setWithdrawBankName] = useState('');
  const [withdrawCountry, setWithdrawCountry] = useState(userCountry.name);
  const [withdrawAccountName, setWithdrawAccountName] = useState('');
  const [withdrawAccountNumber, setWithdrawAccountNumber] = useState('');
  const [isQRScannerOpen, setIsQRScannerOpen] = useState(false);

  // Multi-step states
  const [depositStep, setDepositStep] = useState(1);
  const [withdrawStep, setWithdrawStep] = useState(1);
  const [withdrawBank, setWithdrawBank] = useState('');
  const [withdrawAccount, setWithdrawAccount] = useState('');
  const [withdrawPassword, setWithdrawPassword] = useState('');
  const [isConfirmingReceive, setIsConfirmingReceive] = useState(false);
  const [selectedTxForConfirm, setSelectedTxForConfirm] = useState<any>(null);
  const [receivePassword, setReceivePassword] = useState('');
  const [showReceiveDialog, setShowReceiveDialog] = useState(false);
  const [withdrawFee, setWithdrawFee] = useState(0);

  useEffect(() => {
    setCurrency(userCurrency);
    setWithdrawCountry(userCountry.name);
  }, [userCurrency, userCountry.name]);

  useEffect(() => {
    const amountNum = Number(amount) || 0;
    const tiers = adminSettings?.serviceFees?.withdraw || [];
    const calculatedFee = calculateServiceFee(amountNum, tiers, userCurrency, usdRates);
    setWithdrawFee(calculatedFee);
  }, [amount, adminSettings, userCurrency, usdRates]);

  useEffect(() => {
    if (!profile?.uid) return;

    const unsubWallets = supabaseService.subscribeToCollection(
      'wallets',
      [where('uid', '==', profile.uid)],
      (data) => setWallets(data)
    );

    const unsubTransactions = supabaseService.subscribeToCollection(
      'transactions',
      [where('uid', '==', profile.uid)],
      (data) => {
        // Client side sorting to handle both createdAt and created_at
        const sorted = [...data].sort((a, b) => {
          const dateA = new Date(a.created_at || a.createdAt).getTime();
          const dateB = new Date(b.created_at || b.createdAt).getTime();
          return dateB - dateA;
        });
        setTransactions(sorted);
      }
    );

    const unsubActive = supabaseService.subscribeToCollection(
      'transactions',
      [
        where('uid', '==', profile.uid), 
        where('status', 'in', ['pending', 'accepted', 'processing', 'paid', 'waiting_confirmation', 'mark_as_paid', 'disputed'])
      ],
      (data) => setActiveTransactions(data)
    );

    const unsubIncoming = supabaseService.subscribeToCollection(
      'transactions',
      [where('receiverInfo.email', '==', profile.email), where('status', '==', 'pending')],
      (data) => setPendingIncoming(data)
    );

    const unsubSettings = supabaseService.subscribeToCollection('admin_settings', [], (data) => {
      const globalSettings = data.find((s: any) => s.key === 'global_settings');
      const amSettings = data.find((s: any) => s.key === 'add_money_settings');
      if (globalSettings) setAdminSettings(globalSettings.value);
      if (amSettings) setAddMoneySettings(amSettings.value);
    });

    setLoading(false);
    return () => {
      unsubWallets();
      unsubTransactions();
      unsubActive();
      unsubIncoming();
      unsubSettings();
    };
  }, [profile?.uid, profile?.email]);

  useEffect(() => {
    const action = searchParams.get('action');
    if (action === 'deposit') {
      setIsDepositOpen(true);
      // Remove param after opening
      setSearchParams({}, { replace: true });
    } else if (action === 'withdraw') {
      setIsWithdrawOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const handleDeposit = async () => {
    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }

    if (!proofFile) {
      toast.error('Please upload payment proof');
      return;
    }

    setIsSubmitting(true);
    try {
      const realProofUrl = await supabaseService.uploadFile(proofFile);
      const localAmount = Number(amount);
      const tcAmount = localToUsd(localAmount, userCurrency);
      const tx = {
        uid: profile?.uid,
        user_name: profile?.full_name || profile?.displayName || "Customer",
        full_name: profile?.full_name || profile?.displayName || "Customer",
        type: 'deposit',
        status: 'pending',
        amount: localAmount,
        currency: userCurrency,
        usdAmount: tcAmount,
        exchangeRate: usdRates[userCurrency] || 1,
        country: userCountry.name,
        method: 'LOCAL_BANK',
        createdAt: new Date().toISOString(),
        description: `Deposit ${formatCurrencyAmount(localAmount, userCurrency)} via ${userCountry.name} Bank / Mobile Wallet`,
        proofUrl: realProofUrl
      };
      const docId = await supabaseService.addDocument('transactions', tx);
      
      toast.success('Deposit request submitted!');
      navigate(`/waiting/${docId}`);
    } catch (error) {
      console.error(error);
      toast.error('Failed to submit deposit request');
    } finally {
      setIsSubmitting(false);
    }
  };

  const minWithdrawLocal = usdToLocal(8, userCurrency); // 8 TC minimum

  const getLocalDepositBanks = () => {
    const countryBankMap: Record<string, string> = {
      SAR: 'saudiBanks',
      AED: 'uaeBanks',
      VND: 'vietnamBanks',
      KWD: 'kuwaitBanks',
      JOD: 'jordanBanks',
      BND: 'bruneiBanks',
      AZN: 'azerbaijanBanks',
      MDL: 'moldovaBanks',
      BAM: 'bosniaBanks',
      OMR: 'omanBanks',
      KGS: 'kyrgyzstanBanks',
    };
    const gsKey = countryBankMap[userCurrency];
    const fromAddMoneyCountry = (addMoneySettings?.countries?.[userCurrency]?.banks || []).filter((b: any) => b.active);
    if (fromAddMoneyCountry.length > 0) return fromAddMoneyCountry;

    const fromGlobalCountry = gsKey ? (adminSettings?.[gsKey] || []).filter((b: any) => b.active) : [];
    if (fromGlobalCountry.length > 0) return fromGlobalCountry;

    if (userCurrency === 'VND') {
      const legacyAddMoney = (addMoneySettings?.banks || []).filter((b: any) => b.active);
      if (legacyAddMoney.length > 0) return legacyAddMoney;
    }
    return [];
  };

  const handleWithdraw = async () => {
    if (!amount || isNaN(Number(amount)) || Number(amount) < minWithdrawLocal) {
      toast.error(`Minimum Withdrawal amount is ${formatCurrencyAmount(minWithdrawLocal, userCurrency)} (8 TC)`);
      return;
    }

    const wallet = wallets.find(w => w.currency === userCurrency);
    if (!wallet || wallet.balance < Number(amount) + Number(withdrawFee)) {
      toast.error('Insufficient balance to cover withdrawal amount and fee');
      return;
    }

    if (!profile?.uid || !profile?.email) {
      toast.error('You must be logged in to create a transaction.');
      return;
    }

    if (!withdrawPassword) {
      toast.error('Please enter your password');
      return;
    }

    setIsSubmitting(true);
    setIsSubmitting(true);
    try {
      // 1. Verify Password first
      const { error: authError } = await supabaseService.signIn(profile.email, withdrawPassword);
      if (authError) {
        toast.error('Incorrect password. Please try again.');
        setIsSubmitting(false);
        return;
      }

      const spendable = (wallet?.balance || 0) - (wallet?.pendingLocked || 0);
      
      if (spendable < Number(amount) + Number(withdrawFee)) {
        toast.error('Insufficient available balance (some funds are pending)');
        setIsSubmitting(false);
        return;
      }

      const tx = {
        uid: profile?.uid,
        user_name: profile?.full_name || profile?.displayName || "Customer",
        type: 'withdraw',
        status: 'pending',
        amount: Number(amount),
        currency: userCurrency,
        usdAmount: localToUsd(Number(amount), userCurrency),
        country: withdrawCountry,
        fee: Number(withdrawFee),
        total_to_deduct: Number(amount) + Number(withdrawFee),
        createdAt: new Date().toISOString(),
        description: `Withdraw ${formatCurrencyAmount(Number(amount), userCurrency)} to ${withdrawBankName}`,
        bank_info: {
          bankName: withdrawBankName,
          accountNumber: withdrawAccountNumber,
          accountName: withdrawAccountName,
          country: withdrawCountry
        }
      };

      // 1. Create Transaction
      const docId = await supabaseService.addDocument('transactions', tx);

      // 2. Lock Balance (Hidden Deduction)
      await supabaseService.updateWalletBalance(profile?.uid!, userCurrency, 0, Number(amount) + Number(withdrawFee));

      toast.success('Withdrawal request submitted!');
      navigate(`/waiting/${docId}`);
    } catch (error) {
      console.error(error);
      toast.error('Failed to submit withdrawal request');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQRScan = (data: string) => {
    // Basic parser: Expects BankName|AccountNumber|AccountName or similar
    // Or just a raw string that we might try to guess
    const parts = data.split('|');
    if (parts.length >= 3) {
      setWithdrawBankName(parts[0]);
      setWithdrawAccountNumber(parts[1]);
      setWithdrawAccountName(parts[2]);
      toast.success('QR Data parsed successfully!');
    } else {
      // If simple data, set it to account number
      setWithdrawAccountNumber(data);
      toast.info('QR Data added to account number field');
    }
  };

  const handleConfirmReceive = async () => {
    if (!selectedTxForConfirm || !profile?.email) return;

    if (!receivePassword) {
      toast.error('Please enter your password to confirm');
      return;
    }

    setIsConfirmingReceive(true);
    try {
      // 1. Verify Password
      const { error: authError } = await supabaseService.signIn(profile.email, receivePassword);
      if (authError) {
        toast.error('Incorrect password. Please try again.');
        setIsConfirmingReceive(false);
        return;
      }

      const tx = selectedTxForConfirm;
      await supabaseService.updateDocument('transactions', tx.id, { status: 'completed' });
      
      // Process Sub-Admin Commission
      await supabaseService.processSubAdminCommission(tx);
      
      const walletId = `${profile?.uid}_${tx.targetCurrency || tx.currency}`;
      const wallet = wallets.find(w => w.currency === (tx.targetCurrency || tx.currency));
      
      const currentBalance = wallet?.balance || 0;
      const newBalance = currentBalance + (tx.targetAmount || tx.amount);

      await supabaseService.setDocument('wallets', walletId, {
        uid: profile?.uid,
        currency: tx.targetCurrency || tx.currency,
        balance: newBalance,
        updatedAt: new Date().toISOString()
      });

      setShowReceiveDialog(false);
      setReceivePassword('');
      setSelectedTxForConfirm(null);
      toast.success('Funds received and added to your wallet!');
    } catch (error) {
      console.error(error);
      toast.error('Failed to confirm receipt');
    } finally {
      setIsConfirmingReceive(false);
    }
  };

  const handleTransactionClick = (tx: any) => {
    const activeStatuses = ['pending', 'accepted', 'paid', 'disputed', 'waiting_confirmation', 'mark_as_paid', 'waiting_payment_info', 'waiting_user_payment'];
    if (activeStatuses.includes(tx.status)) {
      navigate(`/waiting/${tx.id}`);
    } else {
      setSelectedTx(tx);
    }
  };

  const handleAppeal = async (tx: any) => {
    try {
      await supabaseService.updateDocument('transactions', tx.id, { 
        status: 'disputed',
        disputedAt: new Date().toISOString(),
        disputeReason: 'User reported issue with transaction'
      });
      toast.success('Dispute opened. Admin will review shortly.');
    } catch (error) {
      toast.error('Failed to open dispute');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-display font-bold">{t('wallet')}</h1>
        <div className="flex gap-2">
          <Dialog open={isDepositOpen} onOpenChange={(open) => {
            setIsDepositOpen(open);
            if (!open) setDepositStep(1);
          }}>
            <DialogTrigger render={<Button className="bg-brand-blue hover:bg-blue-500 text-white rounded-xl" />}>
                <Plus className="w-4 h-4 mr-2" />
                {t('addMoney')}
            </DialogTrigger>
            <DialogContent className="bg-slate-900 border-slate-800 text-white max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {depositStep === 1 ? t('addMoney') : depositStep === 2 ? t('rates') : t('confirmTransfer')}
                </DialogTitle>
              </DialogHeader>
              
              {depositStep === 1 && (
                <div className="space-y-6 py-4">
                  <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-between text-xs">
                    <span className="text-slate-300 flex items-center gap-2">
                      <span>{userCountry.flag}</span>
                      <span className="font-bold">{userCountry.name} Wallet</span>
                    </span>
                    <span className="font-mono font-bold text-blue-400">{userCurrency}</span>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-slate-400">{t('amount')} ({userCurrency})</Label>
                    <div className="relative">
                      <Input 
                        type="number" 
                        step="any"
                        placeholder="0.00" 
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="bg-white/5 border-white/10 h-14 rounded-xl text-xl font-mono font-bold pr-16"
                      />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-500">{userCurrency}</span>
                    </div>
                    {Number(amount) > 0 && (
                      <p className="text-xs text-blue-400 font-mono">
                        ≈ {localToUsd(Number(amount), userCurrency).toFixed(2)} TC (Tuktak Coin)
                      </p>
                    )}
                  </div>
                  <Button 
                    onClick={() => amount && Number(amount) > 0 && setDepositStep(2)} 
                    className="w-full h-12 bg-brand-blue hover:bg-blue-500 rounded-xl font-bold"
                  >
                    {t('confirmTransfer')}
                    <ChevronRight className="ml-2 w-4 h-4" />
                  </Button>
                </div>
              )}

              {depositStep === 2 && (
                <div className="space-y-6 py-4">
                  {(() => {
                    const localBanks = getLocalDepositBanks();
                    const primaryBank = localBanks[0] || (userCurrency === 'VND' && (adminSettings?.bankName || adminSettings?.accountNumber)
                      ? {
                          bankName: adminSettings.bankName,
                          accountNumber: adminSettings.accountNumber,
                          accountHolder: adminSettings.accountHolder,
                          qrUrl: adminSettings.qrCode,
                        }
                      : null);

                    if (!primaryBank) {
                      return (
                        <div className="p-6 text-center bg-red-500/5 border border-red-500/20 rounded-2xl">
                          <p className="text-sm text-slate-300 font-bold">{t('no_bank_configured')}</p>
                          <p className="text-xs text-red-400 mt-1">{t('contact_admin_chat')}</p>
                        </div>
                      );
                    }

                    return (
                      <>
                        <div className="p-5 bg-white/5 border border-white/10 rounded-2xl space-y-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-brand-blue/10 rounded-xl flex items-center justify-center">
                              <Building2 className="w-5 h-5 text-brand-blue" />
                            </div>
                            <div>
                              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                                {userCountry.flag} {userCountry.name} Bank / Mobile Wallet
                              </p>
                              <p className="font-bold text-sm">{primaryBank.bankName}</p>
                            </div>
                          </div>
                          <div className="space-y-2 text-xs">
                            <div className="flex justify-between">
                              <span className="text-slate-500">Transfer Amount</span>
                              <span className="font-mono font-bold text-green-400">
                                {formatCurrencyAmount(Number(amount), userCurrency)} {userCurrency}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">{t('account_number')}</span>
                              <span className="font-mono font-bold break-all text-right max-w-[60%]">{primaryBank.accountNumber}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">{t('account_holder')}</span>
                              <span className="font-bold uppercase">{primaryBank.accountHolder}</span>
                            </div>
                          </div>
                        </div>

                        {primaryBank.qrUrl && (
                          <div className="flex flex-col items-center gap-4 p-6 bg-white/5 border border-white/10 rounded-2xl">
                            <img src={primaryBank.qrUrl} alt="QR Code" className="w-48 h-48 object-contain" referrerPolicy="no-referrer" />
                            <p className="text-xs text-slate-500 font-medium">{t('scan_to_pay')}</p>
                          </div>
                        )}
                      </>
                    );
                  })()}

                  <div className="space-y-2">
                    <Label className="text-slate-400">Upload Payment Proof</Label>
                    <div 
                      className="border-2 border-dashed border-white/10 rounded-xl p-6 text-center hover:border-brand-blue/50 transition-colors cursor-pointer"
                      onClick={() => document.getElementById('proof-upload')?.click()}
                    >
                      <input 
                        id="proof-upload" 
                        type="file" 
                        className="hidden" 
                        onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                      />
                      {proofFile ? (
                        <div className="flex items-center justify-center gap-2 text-brand-blue">
                          <FileText className="w-5 h-5" />
                          <span className="text-sm font-bold">{proofFile.name}</span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-2">
                          <Upload className="w-6 h-6 text-slate-500" />
                          <span className="text-xs text-slate-500 font-bold uppercase tracking-widest">Upload Receipt</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <Button variant="ghost" onClick={() => setDepositStep(1)} className="flex-1 h-12 rounded-xl">BACK</Button>
                    <Button 
                      onClick={() => proofFile && setDepositStep(3)} 
                      className="flex-2 h-12 bg-brand-blue hover:bg-blue-500 rounded-xl font-bold"
                    >
                      NEXT
                    </Button>
                  </div>
                </div>
              )}

              {depositStep === 3 && (
                <div className="space-y-6 py-4">
                  <div className="text-center space-y-2">
                    <p className="text-slate-400">You are crediting</p>
                    <h2 className="text-4xl font-mono font-bold text-white tabular-nums">
                      {formatCurrencyAmount(Number(amount), userCurrency)}
                    </h2>
                    <p className="text-xs font-mono text-blue-400">
                      (≈ {localToUsd(Number(amount), userCurrency).toFixed(2)} TC)
                    </p>
                  </div>
                  
                  <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-xl flex gap-3">
                    <AlertTriangle className="w-5 h-5 text-yellow-500 shrink-0" />
                    <p className="text-xs text-yellow-500 leading-relaxed">
                      Please ensure you have transferred the exact amount. Our admin will verify the proof and update your balance within 30 minutes.
                    </p>
                  </div>

                  <div className="flex gap-3">
                    <Button variant="ghost" onClick={() => setDepositStep(2)} className="flex-1 h-12 rounded-xl">BACK</Button>
                    <Button 
                      onClick={handleDeposit} 
                      disabled={isSubmitting}
                      className="flex-2 h-12 bg-green-600 hover:bg-green-500 rounded-xl font-bold"
                    >
                      {isSubmitting ? 'SUBMITTING...' : 'CONFIRM DEPOSIT'}
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>

          <Dialog open={isWithdrawOpen} onOpenChange={(open) => {
            setIsWithdrawOpen(open);
            if (!open) setWithdrawStep(1);
          }}>
            <DialogTrigger render={<Button variant="outline" className="border-white/10 bg-white/5 hover:bg-white/10 text-white rounded-xl" />}>
                <ArrowUpRight className="w-4 h-4 mr-2" />
                {t('withdraw')}
            </DialogTrigger>
            <DialogContent className="bg-slate-900 border-slate-800 text-white max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {withdrawStep === 1 ? t('withdraw') : withdrawStep === 2 ? t('rates') : t('confirmTransfer')}
                </DialogTitle>
              </DialogHeader>

              {withdrawStep === 1 && (
                <div className="space-y-6 py-4">
                  <div className="space-y-2">
                    <Label className="text-slate-400">Active Wallet</Label>
                    <div className="h-12 px-4 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between text-sm">
                      <span className="font-bold flex items-center gap-2">
                        <span>{userCountry.flag}</span>
                        <span>{userCurrency} Wallet</span>
                      </span>
                      <span className="font-mono text-slate-300">
                        {formatCurrencyAmount(
                          Math.max(0, (wallets.find(w => w.currency === userCurrency)?.balance || 0) - (wallets.find(w => w.currency === userCurrency)?.pendingLocked || 0)),
                          userCurrency
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-slate-400">Enter Amount ({userCurrency})</Label>
                    <div className="relative">
                      <Input 
                        type="number" 
                        step="any"
                        placeholder="0.00" 
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="bg-white/5 border-white/10 h-14 rounded-xl text-xl font-mono font-bold pr-16"
                      />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-500">{userCurrency}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 font-mono">
                      Minimum: {formatCurrencyAmount(minWithdrawLocal, userCurrency)} (8.00 TC)
                    </p>
                  </div>
                  <Button 
                    onClick={() => Number(amount) >= minWithdrawLocal ? setWithdrawStep(2) : toast.error(`Minimum withdrawal is ${formatCurrencyAmount(minWithdrawLocal, userCurrency)}`)} 
                    className="w-full h-12 bg-brand-blue hover:bg-blue-500 rounded-xl font-bold"
                  >
                    NEXT
                    <ChevronRight className="ml-2 w-4 h-4" />
                  </Button>
                </div>
              )}

              {withdrawStep === 2 && (
                <div className="space-y-6 py-4">
                  <div className="flex justify-between items-center">
                    <Label className="text-slate-400">Recipient Details</Label>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="text-brand-blue font-bold px-0 h-auto"
                      onClick={() => setIsQRScannerOpen(true)}
                    >
                      <Camera className="w-4 h-4 mr-2" />
                      Scan QR
                    </Button>
                  </div>
                  <div className="space-y-4">
                    <div className="space-y-2">
                       <Label className="text-xs text-slate-500 uppercase tracking-widest font-bold">Country</Label>
                       <Input
                         value={withdrawCountry}
                         disabled
                         className="bg-white/5 border-white/10 h-12 rounded-xl text-white font-bold"
                       />
                    </div>

                    <div className="space-y-2">
                       <Label className="text-xs text-slate-500 uppercase tracking-widest font-bold">Bank Name ({userCountry.name})</Label>
                       <div className="relative">
                         <Building2 className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                         <Input 
                            placeholder="Enter Bank Name" 
                            value={withdrawBankName}
                            onChange={(e) => setWithdrawBankName(e.target.value)}
                            className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl"
                         />
                       </div>
                    </div>

                    <div className="space-y-2">
                       <Label className="text-xs text-slate-500 uppercase tracking-widest font-bold">Account Holder Name</Label>
                       <div className="relative">
                         <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                         <Input 
                            placeholder="FULL NAME" 
                            value={withdrawAccountName}
                            onChange={(e) => setWithdrawAccountName(e.target.value)}
                            className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl font-bold uppercase"
                         />
                       </div>
                    </div>

                    <div className="space-y-2">
                       <Label className="text-xs text-slate-500 uppercase tracking-widest font-bold">Account Number</Label>
                       <div className="relative">
                         <QrCode className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                         <Input 
                            placeholder="1234567890" 
                            value={withdrawAccountNumber}
                            onChange={(e) => setWithdrawAccountNumber(e.target.value)}
                            className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl font-mono"
                         />
                       </div>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <Button variant="ghost" onClick={() => setWithdrawStep(1)} className="flex-1 h-12 rounded-xl">BACK</Button>
                    <Button 
                      onClick={() => withdrawBankName && withdrawAccountNumber && withdrawAccountName && setWithdrawStep(3)} 
                      className="flex-2 h-12 bg-brand-blue hover:bg-blue-500 rounded-xl font-bold"
                    >
                      NEXT
                    </Button>
                  </div>
                </div>
              )}

              {withdrawStep === 3 && (
                <div className="space-y-6 py-4">
                  <div className="p-6 bg-white/5 border border-white/10 rounded-2xl space-y-4">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Withdraw Amount</span>
                      <span className="font-mono font-bold">{formatCurrencyAmount(Number(amount), userCurrency)}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Country</span>
                      <span className="font-bold">{withdrawCountry}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Bank</span>
                      <span className="font-bold">{withdrawBankName}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Holder</span>
                      <span className="font-bold">{withdrawAccountName}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Account</span>
                      <span className="font-mono font-bold">{withdrawAccountNumber}</span>
                    </div>
                    <div className="pt-2 border-t border-white/5 flex justify-between text-sm">
                      <span className="text-slate-500">Service Fee</span>
                      <span className="font-mono font-bold flex items-center gap-1">
                        <Calculator className="w-3 h-3 text-red-500" />
                        {formatCurrencyAmount(withdrawFee, userCurrency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm pt-2">
                       <span className="text-slate-500 font-bold uppercase tracking-widest text-[10px]">Total to Deduct</span>
                       <span className="text-brand-blue font-mono font-bold">{formatCurrencyAmount(Number(amount) + Number(withdrawFee), userCurrency)}</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-slate-400">Confirm Password</Label>
                    <div className="relative">
                      <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <Input 
                        type="password" 
                        placeholder="••••••••" 
                        value={withdrawPassword}
                        onChange={(e) => setWithdrawPassword(e.target.value)}
                        className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <Button variant="ghost" onClick={() => setWithdrawStep(2)} className="flex-1 h-12 rounded-xl">BACK</Button>
                    <Button 
                      onClick={handleWithdraw} 
                      disabled={isSubmitting}
                      className="flex-2 h-12 bg-red-600 hover:bg-red-500 text-white rounded-xl font-bold"
                    >
                      {isSubmitting ? 'PROCESSING...' : 'CONFIRM WITHDRAW'}
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Pending Actions Section */}
      {(pendingIncoming.length > 0 || activeTransactions.length > 0) && (
        <div className="space-y-4">
          <h2 className="text-xl font-display font-bold flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-yellow-500" />
            Pending Transactions
          </h2>
          <div className="grid gap-4">
            {activeTransactions.map((tx) => (
              <Card key={tx.id} className="bg-yellow-500/5 border-yellow-500/20 rounded-3xl overflow-hidden cursor-pointer hover:bg-yellow-500/10 transition-all" onClick={() => navigate(`/waiting/${tx.id}`)}>
                <CardContent className="p-6 flex flex-col md:flex-row items-center justify-between gap-6">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-yellow-500/10 flex items-center justify-center text-yellow-500">
                      <Clock className="w-6 h-6 animate-pulse" />
                    </div>
                    <div>
                      <p className="font-bold">{tx.type === 'exchange' ? 'Currency Exchange' : tx.type.toUpperCase()}</p>
                      <p className="text-sm text-slate-400">
                        {(tx.status === 'paid' || tx.status === 'waiting_confirmation' || tx.status === 'mark_as_paid') ? 'Action Required: Confirm Receipt' : 
                         (tx.status === 'accepted' || tx.status === 'processing') ? 'Order Received - Admin Processing' : 'Awaiting Review'}
                      </p>
                    </div>
                  </div>
                  <Button className="w-full md:w-auto bg-yellow-600 hover:bg-yellow-500 text-white rounded-xl h-11 px-6 font-bold">
                    View Progress
                    <ChevronRight className="w-4 h-4 ml-2" />
                  </Button>
                </CardContent>
              </Card>
            ))}
            {pendingIncoming.map((tx) => (
              <Card key={tx.id} className="bg-yellow-500/5 border-yellow-500/20 rounded-3xl overflow-hidden">
                <CardContent className="p-6 flex flex-col md:flex-row items-center justify-between gap-6">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-yellow-500/10 flex items-center justify-center text-yellow-500">
                      <ArrowDownLeft className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="font-bold">Incoming Payment from {tx.uid.substring(0, 8)}...</p>
                      <p className="text-sm text-slate-400">You will receive <span className="text-white font-bold">{tx.targetAmount || tx.amount} {tx.targetCurrency || tx.currency}</span></p>
                    </div>
                  </div>
                  <div className="flex gap-3 w-full md:w-auto">
                    <Button 
                      onClick={() => {
                        setSelectedTxForConfirm(tx);
                        setShowReceiveDialog(true);
                      }}
                      disabled={isConfirmingReceive}
                      className="flex-1 md:flex-none bg-green-600 hover:bg-green-500 text-white rounded-xl h-11 px-6 font-bold"
                    >
                      Confirm Receipt
                    </Button>
                    <Button 
                      variant="ghost" 
                      onClick={() => handleAppeal(tx)}
                      className="flex-1 md:flex-none text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-xl h-11 px-6"
                    >
                      Appeal
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Single Locked Country Wallet Grid */}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
        {(() => {
          const activeWallet = wallets.find((w) => w.currency === userCurrency) || {
            currency: userCurrency,
            balance: 0,
            pendingLocked: 0,
          };
          const available = Math.max(0, Number(activeWallet.balance || 0) - Number(activeWallet.pendingLocked || 0));
          const usdEquiv = localToUsd(available, userCurrency);

          return (
            <Card className="glass-dark border-white/5 rounded-3xl overflow-hidden group hover:border-brand-blue/30 transition-all md:col-span-2 lg:col-span-1">
              <CardContent className="p-6">
                <div className="flex justify-between items-start mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-brand-blue/10 flex items-center justify-center text-2xl">
                    {userCountry.flag}
                  </div>
                  <Badge variant="outline" className="border-amber-500/20 text-amber-400 bg-amber-500/5 gap-1">
                    <Lock className="w-3 h-3" />
                    {userCountry.name}
                  </Badge>
                </div>
                <p className="text-slate-400 text-sm font-medium mb-1">{userCurrency} {t('wallet')}</p>
                <h3 className="text-3xl font-mono font-bold mb-1 tabular-nums">
                  {formatCurrencyAmount(available, userCurrency)}
                </h3>
                <p className="text-xs font-mono text-blue-400 mb-3">
                  ≈ {usdEquiv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC
                </p>
                <p className="text-[10px] text-slate-500 font-bold uppercase tracking-[0.2em] mb-4">Available Balance</p>

                {Number(activeWallet.pendingLocked || 0) > 0 ? (
                  <div className="flex items-center justify-between p-3 bg-orange-500/10 border border-orange-500/20 rounded-xl mb-4">
                    <div className="flex items-center gap-2">
                      <Lock className="w-3 h-3 text-orange-400" />
                      <span className="text-[10px] text-orange-400 font-bold uppercase tracking-wider">Locked</span>
                    </div>
                    <span className="text-xs font-mono font-bold text-orange-400">
                      {formatCurrencyAmount(activeWallet.pendingLocked, userCurrency)}
                    </span>
                  </div>
                ) : (
                  <div className="mb-4 h-[10px]" />
                )}

                <div className="flex gap-2">
                  <Button onClick={() => navigate('/add-money')} className="flex-1 bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white text-xs h-9 rounded-xl font-bold">
                    {t('addMoney')}
                  </Button>
                  <Button onClick={() => navigate('/exchange')} className="flex-1 bg-white/5 hover:bg-white/10 text-xs h-9 rounded-xl font-bold">
                    {t('exchangeMoney')}
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })()}
      </div>

      {/* Full Transaction History */}
      <Card className="glass-dark border-white/5 rounded-3xl overflow-hidden">
        <CardHeader className="border-b border-white/5 flex flex-row items-center justify-between">
          <CardTitle className="text-xl font-display font-bold">{t('recentTransactions')}</CardTitle>
          <div className="flex items-center gap-2">
            <div className="relative hidden sm:block">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <Input placeholder={t('search')} className="bg-white/5 border-white/10 pl-9 h-9 w-48 text-xs" />
            </div>
            <Button variant="outline" size="sm" className="border-white/10 bg-white/5 h-9">
              <Filter className="w-4 h-4 mr-2" />
              {t('rates')}
            </Button>
            <Button variant="outline" size="sm" className="border-white/10 bg-white/5 h-9">
              <Download className="w-4 h-4 mr-2" />
              {t('download_report')}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="text-slate-500 text-xs uppercase tracking-wider border-b border-white/5">
                  <th className="px-6 py-4 font-medium">{t('type')}</th>
                  <th className="px-6 py-4 font-medium">{t('date')}</th>
                  <th className="px-6 py-4 font-medium">{t('amount')}</th>
                  <th className="px-6 py-4 font-medium">{t('status')}</th>
                  <th className="px-6 py-4 font-medium">{t('about')}</th>
                  <th className="px-6 py-4 font-medium text-right">{t('quickActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {transactions.map((tx, idx) => (
                  <tr key={idx} className="hover:bg-white/5 transition-colors group">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "w-8 h-8 rounded-lg flex items-center justify-center",
                          tx.type === 'deposit' || tx.type === 'receive' ? "bg-green-500/10 text-green-500" : "bg-red-500/10 text-red-500"
                        )}>
                          {tx.type === 'deposit' || tx.type === 'receive' ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                        </div>
                        <span className="font-medium capitalize text-sm">{tx.type}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-400">
                      {new Date(tx.created_at || tx.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4">
                      <span className={cn(
                        "font-mono font-bold text-sm tabular-nums",
                        tx.type === 'deposit' || tx.type === 'receive' || tx.type === 'add_money' || tx.type === 'cash_in' ? "text-green-400" : "text-white"
                      )}>
                        {tx.type === 'deposit' || tx.type === 'receive' || tx.type === 'add_money' || tx.type === 'cash_in' ? '+' : '-'} {formatCurrencyAmount(tx.amount, tx.currency || userCurrency)}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <Badge variant="outline" className={cn(
                        "text-[10px] h-5",
                        tx.status?.toLowerCase() === 'completed' ? "border-green-500/50 text-green-500" : 
                        tx.status?.toLowerCase() === 'pending' ? "border-yellow-500/50 text-yellow-500" : 
                        tx.status?.toLowerCase() === 'paid' ? "border-indigo-500/50 text-indigo-500" :
                        "border-red-500/50 text-red-500"
                      )}>
                        {tx.status}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex justify-end gap-2">
                        <Button 
                          variant="ghost" 
                          size="sm" 
                          className="h-8 px-3 text-[10px] font-bold text-blue-500 bg-blue-500/5 hover:bg-blue-500 hover:text-white rounded-xl border border-blue-500/10 transition-all font-display tracking-tight"
                          onClick={() => handleTransactionClick(tx)}
                        >
                          <Eye className="w-3 h-3 mr-1.5" />
                          {t('view_details')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {transactions.length === 0 && (
              <div className="py-12 text-center text-slate-500 text-sm">
                No transactions found.
              </div>
            )}
          </div>
        </CardContent>
      </Card>
      <QRScanner 
        isOpen={isQRScannerOpen} 
        onClose={() => setIsQRScannerOpen(false)} 
        onScan={handleQRScan} 
      />
      
      <TransactionDetailsModal
        isOpen={!!selectedTx}
        onClose={() => setSelectedTx(null)}
        tx={selectedTx}
        user={profile}
      />

      {/* Receive Confirmation Dialog */}
      <Dialog open={showReceiveDialog} onOpenChange={setShowReceiveDialog}>
        <DialogContent className="bg-slate-900 border-slate-800 text-white max-w-sm rounded-[2rem]">
          <DialogHeader className="text-center">
            <DialogTitle className="text-2xl font-display font-bold">{t('confirm_receipt')}</DialogTitle>
            <p className="text-slate-400 text-sm mt-2">{t('confirm_receipt_long_msg')}</p>
          </DialogHeader>
          <div className="py-6 space-y-4">
            <div className="space-y-2">
              <Label className="text-slate-500 uppercase text-[10px] font-bold tracking-widest">{t('password')}</Label>
              <Input 
                type="password" 
                placeholder="••••••••" 
                value={receivePassword}
                onChange={(e) => setReceivePassword(e.target.value)}
                className="bg-white/5 border-white/10 h-14 rounded-2xl text-center text-2xl tracking-[0.3em]"
              />
            </div>
            <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-2xl flex gap-3">
              <AlertTriangle className="w-5 h-5 text-yellow-500 shrink-0" />
              <p className="text-[10px] text-yellow-500 leading-tight font-bold italic">
                {t('irreversible_action')}
              </p>
            </div>
          </div>
          <DialogFooter className="flex flex-col gap-3 sm:flex-col">
            <Button 
              onClick={handleConfirmReceive}
              disabled={isConfirmingReceive || !receivePassword}
              className="w-full h-14 bg-green-600 hover:bg-green-500 text-white rounded-2xl font-bold text-lg shadow-xl shadow-green-600/20"
            >
              {isConfirmingReceive ? t('confirming') : t('i_received_money')}
            </Button>
            <Button 
              variant="ghost" 
              onClick={() => setShowReceiveDialog(false)}
              className="w-full h-12 rounded-xl text-slate-500"
            >
              {t('cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
