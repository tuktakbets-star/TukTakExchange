import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Wallet, 
  ArrowUpRight, 
  ArrowDownRight, 
  Search, 
  Filter, 
  Calendar,
  Info,
  CreditCard,
  ShieldCheck,
  TrendingUp,
  History,
  X,
  Globe,
  CircleDollarSign,
  UserCircle,
  Camera,
  Eye
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { supabaseService, where, orderBy, limit, OPERATOR_MAX_MINUS_BALANCE_TC } from '@/lib/supabaseService';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

import { ImageViewer } from '@/components/ImageViewer';

import { useNavigate } from 'react-router-dom';
import { SENDER_COUNTRIES, formatCurrencyAmount, normalizeCountryIdentity } from '@/lib/currencyConfig';
import { useUsdRates } from '@/hooks/useUsdRates';

export default function OperatorWallet() {
  const navigate = useNavigate();
  const { convert } = useUsdRates();
  const [operator, setOperator] = useState<any>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [filterType, setFilterType] = useState<'all' | 'debit' | 'credit'>('all');
  const [loading, setLoading] = useState(true);
  const [requestDialog, setRequestDialog] = useState<{ open: boolean, type: 'refill' | 'withdraw' }>({ open: false, type: 'refill' });
  const [requestForm, setRequestForm] = useState({
    amount: '',
    country: 'Bangladesh',
    balanceType: 'USD', // Internally USD = 1 TC; always shown as TC
    accountType: 'Bkash',
    withdrawalAccountName: '',
    withdrawalAccountNumber: '',
    tx_id: ''
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [step, setStep] = useState(1);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [adminBankSettings, setAdminBankSettings] = useState<any>(null);
  const [adminBanks, setAdminBanks] = useState<any[]>([]);
  const [withdrawRates, setWithdrawRates] = useState<Record<string, { rateToBdt: number; currency?: string }>>({});

  useEffect(() => {
    const sessionStr = sessionStorage.getItem('operator_session');
    if (!sessionStr) return;
    const session = JSON.parse(sessionStr);

    fetchAdminBanks();
    fetchAdminBankSettings();

    // Subscribe to operator doc
    const unsubOp = supabaseService.subscribeToDocument('sub_admins', session.id, (data) => {
      if (data) {
        setOperator(data);
        const opCountry = data.currentCountry || data.current_country;
        setRequestForm(prev => ({
          ...prev,
          balanceType: 'USD',
          ...(opCountry &&
          String(opCountry).trim().toUpperCase() !== 'ALL' &&
          String(opCountry).trim().toUpperCase() !== 'GLOBAL' &&
          prev.country === 'Bangladesh'
            ? { country: opCountry }
            : {}),
        }));
      }
    });

    // Subscribe to wallet transactions
    const unsubTx = supabaseService.subscribeToCollection('sub_admin_wallet_transactions', [
      where('sub_admin_id', '==', session.id && !isNaN(Number(session.id)) ? Number(session.id) : session.id),
      orderBy('created_at', 'desc')
    ], (updated) => {
      setTransactions(updated);
      setLoading(false);
    });

    return () => {
      unsubOp();
      unsubTx();
    };
  }, []);

  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const [viewerSrc, setViewerSrc] = useState<string | null>(null);
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const fetchAdminBanks = async () => {
    const data = await supabaseService.getCollection('admin_banks', [where('status', '==', 'active')]);
    if (data) setAdminBanks(data);
  };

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

  const getActiveWithdrawRate = (countryInput?: string, currInput?: string): { rate: number; source: string } => {
    const norm = normalizeCountryIdentity(countryInput);
    if (norm && withdrawRates[norm.key]?.rateToBdt > 0) {
      return { rate: Number(withdrawRates[norm.key].rateToBdt), source: norm.label };
    }
    const currUpper = String(currInput || '').toUpperCase();
    const byCurr = (Object.entries(withdrawRates) as [string, any][]).find(
      ([k, v]) => (v?.currency || '').toUpperCase() === currUpper || k.toUpperCase() === currUpper
    );
    if (byCurr && Number(byCurr[1]?.rateToBdt) > 0) {
      return { rate: Number(byCurr[1].rateToBdt), source: currUpper };
    }
    return { rate: 0, source: '' };
  };

  const flow = getTotalFlow();

  function getTotalFlow() {
    const creditTypes = ['credit', 'deposit', 'refill', 'adjustment_add', 'bonus', 'commission'];
    const debitTypes = ['debit', 'withdraw', 'adjustment_sub', 'fee'];

    const credit = transactions.filter(tx => creditTypes.includes(tx.type)).reduce((acc, tx) => acc + Number(tx.amount || 0), 0);
    const debit = transactions.filter(tx => debitTypes.includes(tx.type)).reduce((acc, tx) => acc + Number(tx.amount || 0), 0);
    
    return { credit, debit };
  };

  const handleFinalSubmit = async () => {
    if (!password) {
      toast.error('Please enter your password');
      return;
    }

    setIsSubmitting(true);
    try {
      if (!operator?.id) {
        toast.error('Session error. Please login again.');
        return;
      }

      const numAmount = Number(requestForm.amount);
      const rawOpCurr = String(operator?.balanceType || operator?.balance_type || 'USD').toUpperCase();
      const rawLedgerBalance = flow.credit - flow.debit;
      const ledgerBalanceTc =
        rawOpCurr === 'USD' || rawOpCurr === 'TC' || rawOpCurr === 'USDT'
          ? rawLedgerBalance
          : convert(rawLedgerBalance, rawOpCurr, 'USD');
      
      if (requestDialog.type === 'withdraw' && numAmount > ledgerBalanceTc) {
        toast.error('Insufficient TC balance for withdrawal');
        setIsSubmitting(false);
        return;
      }
      
      let proofUrl = '';
      if (proofFile) {
        proofUrl = await supabaseService.uploadFile(proofFile);
      }

      const activeRate = getActiveWithdrawRate(requestForm.country, requestForm.balanceType);
      const estimatedBdt =
        requestDialog.type === 'withdraw' && activeRate.rate > 0
          ? Math.round(numAmount * activeRate.rate * 100) / 100
          : 0;

      const requestPayload = {
        sub_admin_id: operator.id,
        username: operator.username,
        type: requestDialog.type,
        amount: numAmount,
        country: requestForm.country,
        balance_type: 'USD', // Stored as USD (1:1 TC)
        account_type: requestForm.accountType,
        withdrawal_account_name: requestForm.withdrawalAccountName,
        withdrawal_account_number: requestForm.withdrawalAccountNumber,
        proof_url: proofUrl,
        tx_id: requestForm.tx_id || '',
        admin_bank_info:
          requestDialog.type === 'withdraw'
            ? {
                ...(adminBanks[0] || {}),
                withdraw_rate_bdt: activeRate.rate || null,
                estimated_bdt_amount: estimatedBdt || null,
                operator_full_name: operator.fullName || operator.full_name || '',
                operator_phone: operator.phone || '',
                operator_country: operator.currentCountry || operator.current_country || requestForm.country,
              }
            : adminBanks[0] || null,
        status: 'pending',
        created_at: new Date().toISOString()
      };

      await supabaseService.addDocument('operator_balance_requests', requestPayload);
      
      toast.success('Request sent successfully!');
      setRequestDialog(prev => ({ ...prev, open: false }));
      
      // Navigate using the saved state or params
      navigate(`/operator/status?id=${operator.id}&type=${requestDialog.type}&amount=${numAmount}&currency=TC`);
    } catch (e) {
      toast.error('Failed to send request');
    } finally {
      setIsSubmitting(false);
    }
  };
  
  const filteredTransactions = transactions.filter(tx => {
    if (filterType === 'all') return true;
    return tx.type === filterType;
  });

  if (loading) {
    return <div className="min-h-[400px] flex items-center justify-center">
      <div className="w-12 h-12 border-4 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
    </div>;
  }

  const opRawCurrency = String(operator?.balanceType || operator?.balance_type || 'USD').toUpperCase();
  const toTc = (val: number, curr?: string | null) => {
    const code = String(curr || opRawCurrency || 'USD').toUpperCase();
    if (!code || code === 'USD' || code === 'TC' || code === 'USDT') return Number(val || 0);
    return convert(Number(val || 0), code, 'USD');
  };
  const fmtTc = (val: number, curr?: string | null) => formatCurrencyAmount(toTc(val, curr), 'USD');

  const commissionTxs = transactions.filter((tx) => String(tx.type || '').toLowerCase() === 'commission');
  const totalCommissionTc = commissionTxs.reduce((acc, tx) => acc + toTc(Number(tx.amount || 0), tx.currency || opRawCurrency), 0);
  const currentBalanceTc = toTc(flow.credit - flow.debit, opRawCurrency);
  const isMinusLocked = currentBalanceTc < OPERATOR_MAX_MINUS_BALANCE_TC || String(operator?.status || 'active').toLowerCase() !== 'active';

  return (
    <div className="space-y-8 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-black tracking-tight text-white font-black">My Operator Wallet</h1>
          <p className="text-slate-500 mt-1 font-medium text-[10px] sm:text-sm uppercase tracking-widest">Balance & Transactions (TC)</p>
        </div>
      </div>

      {isMinusLocked && (
        <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs font-bold flex items-center gap-3">
          <Info className="w-5 h-5 text-rose-400 shrink-0" />
          <span>
            আপনার অ্যাকাউন্ট লক/সাসপেন্ড আছে ({formatCurrencyAmount(currentBalanceTc, 'USD')})। সর্বোচ্চ মাইনাস সীমা <b>{OPERATOR_MAX_MINUS_BALANCE_TC.toLocaleString()}.00 TC</b>। অনুগ্রহ করে রিফিল করে অ্যাডমিনের মাধ্যমে অ্যাকাউন্ট আনলক করুন।
          </span>
        </div>
      )}

      {/* Wallet Balance Card */}
      <div className="grid lg:grid-cols-3 gap-6 sm:gap-8">
        <div className="lg:col-span-2">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="p-6 sm:p-12 h-full bg-[#161b22] border border-white/10 rounded-[2rem] sm:rounded-[3rem] relative overflow-hidden group shadow-2xl flex flex-col justify-center"
          >
             <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-br from-blue-600/10 to-purple-600/10 blur-[120px] rounded-full translate-x-32 -translate-y-32 group-hover:scale-125 transition-transform duration-1000" />
             
             <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6 sm:gap-8">
                <div className="space-y-3 sm:space-y-4">
                   <div className="flex items-center gap-3">
                      <div className="w-8 h-8 sm:w-10 sm:h-10 bg-blue-600/20 rounded-xl flex items-center justify-center border border-blue-500/30">
                        <Wallet className="w-4 h-4 sm:w-5 sm:h-5 text-blue-500" />
                      </div>
                      <span className="text-[10px] sm:text-xs font-black text-slate-500 uppercase tracking-[0.2em] sm:tracking-[0.3em]">Current Working Balance (TC)</span>
                   </div>
                   <div className="flex items-baseline gap-2">
                     <span className={cn(
                       'text-3xl sm:text-6xl font-black tracking-tighter shadow-blue-500/20',
                       currentBalanceTc < 0 ? 'text-rose-400' : 'text-white'
                     )}>
                       {fmtTc(flow.credit - flow.debit, opRawCurrency)}
                     </span>
                   </div>
                   <div className="flex flex-wrap items-center gap-2">
                     <div className="inline-flex items-center gap-2 px-3 py-1 bg-green-500/10 border border-green-500/20 rounded-full">
                        <ShieldCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-green-500" />
                        <span className="text-[9px] sm:text-[10px] font-black text-green-500 uppercase tracking-widest">Secured by Admin</span>
                     </div>
                     <span className="text-[10px] font-bold text-slate-400">
                       Max Minus Limit: <b className="text-rose-300">{OPERATOR_MAX_MINUS_BALANCE_TC.toLocaleString()} TC</b>
                     </span>
                   </div>
                </div>

                <div className="md:w-64 space-y-3 sm:space-y-4">
                   <div className="p-3 sm:p-4 bg-white/5 border border-white/5 rounded-2xl flex items-center gap-3 sm:gap-4 text-slate-400">
                      <Info className="w-4 h-4 sm:w-5 sm:h-5 text-amber-500 shrink-0" />
                      <p className="text-[9px] sm:text-[10px] font-bold leading-tight uppercase italic">Notice: Refills must be done through Administrator.</p>
                   </div>
                   <div className="flex gap-2">
                     <Button 
                       onClick={() => {
                        setRequestDialog({ open: true, type: 'refill' });
                        setRequestForm(prev => ({ ...prev, amount: '' }));
                       }}
                       className="flex-1 h-10 sm:h-12 bg-white text-slate-950 hover:bg-slate-200 rounded-xl font-bold uppercase tracking-widest text-[9px] sm:text-[10px]"
                     >
                       Refill
                     </Button>
                     <Button 
                       onClick={() => {
                        setRequestDialog({ open: true, type: 'withdraw' });
                        setRequestForm(prev => ({ ...prev, amount: '' }));
                       }}
                       className="flex-1 h-10 sm:h-12 bg-slate-800 text-white hover:bg-slate-700 rounded-xl font-bold uppercase tracking-widest text-[9px] sm:text-[10px]"
                     >
                       Withdraw
                     </Button>
                   </div>
                </div>
             </div>
          </motion.div>
        </div>

        <div className="space-y-6">
           <div className="p-6 sm:p-8 bg-blue-600 border border-blue-500 rounded-[2rem] sm:rounded-[2.5rem] relative overflow-hidden group shadow-2xl shadow-blue-600/20">
              <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 blur-2xl rounded-full translate-x-16 -translate-y-16" />
              <div className="relative z-10 space-y-4">
                 <div className="flex items-center justify-between">
                    <History className="w-5 h-5 sm:w-6 sm:h-6 text-white/50" />
                    <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-white/80" />
                 </div>
                 <h4 className="text-white/80 text-[10px] font-bold uppercase tracking-widest">Total Wallet Flow</h4>
                 <div className="space-y-2">
                    <div className="flex justify-between items-center">
                       <span className="text-white/60 text-[10px] sm:text-xs font-bold tracking-tight">Total Credit (+)</span>
                       <span className="text-base sm:text-lg font-black text-white">+{fmtTc(flow.credit, opRawCurrency)}</span>
                    </div>
                    <div className="flex justify-between items-center pt-2 border-t border-white/10">
                       <span className="text-white/60 text-[10px] sm:text-xs font-bold tracking-tight">Total Debit (-)</span>
                       <span className="text-base sm:text-lg font-black text-white">-{fmtTc(flow.debit, opRawCurrency)}</span>
                    </div>
                 </div>
              </div>
           </div>

           {/* Extra Total Commission Earned Card */}
           <div className="p-6 sm:p-8 bg-gradient-to-br from-emerald-600/20 to-teal-900/20 border border-emerald-500/30 rounded-[2rem] sm:rounded-[2.5rem] space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-300">Total Commission (Extra)</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black">
                  {commissionTxs.length} Orders
                </span>
              </div>
              <p className="text-3xl font-black text-emerald-400 tabular-nums">
                +{formatCurrencyAmount(totalCommissionTc, 'USD')}
              </p>
              <Button
                type="button"
                onClick={() => {
                  setFilterType('commission');
                  document.getElementById('operator-wallet-ledger')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="w-full h-10 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-200 rounded-xl text-xs font-bold"
              >
                কোন অর্ডার থেকে কত পেলেন দেখুন
              </Button>
           </div>
        </div>
      </div>

      {/* Ledger History */}
      <div id="operator-wallet-ledger" className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h3 className="text-xl font-bold font-display tracking-tight flex items-center gap-3">
             <TrendingUp className="w-5 h-5 text-blue-500" />
             {filterType === 'commission' ? 'Commission Details (Source & Order)' : 'Wallet Ledger'}
          </h3>
          <div className="flex flex-wrap gap-2">
             <Button 
               onClick={() => setFilterType('all')}
               variant={filterType === 'all' ? 'blue' : 'dark'} 
               className={cn(
                 "h-9 px-4 text-[9px] font-black border rounded-xl uppercase tracking-widest transition-all",
                 filterType === 'all' ? "border-blue-500 shadow-lg shadow-blue-500/20" : "border-white/5"
               )}
             >
                All
             </Button>
             <Button 
               onClick={() => setFilterType(filterType === 'commission' ? 'all' : 'commission')}
               variant={filterType === 'commission' ? 'blue' : 'dark'} 
               className={cn(
                 "h-9 px-4 text-[9px] font-black border rounded-xl uppercase tracking-widest transition-all",
                 filterType === 'commission' ? "bg-emerald-600 border-emerald-400 text-white shadow-lg shadow-emerald-500/20" : "border-emerald-500/25 text-emerald-300"
               )}
             >
                Commission ({commissionTxs.length})
             </Button>
             <Button 
               onClick={() => setFilterType(filterType === 'debit' ? 'all' : 'debit')}
               variant={filterType === 'debit' ? 'blue' : 'dark'} 
               className={cn(
                 "h-9 px-4 text-[9px] font-black border rounded-xl uppercase tracking-widest transition-all",
                 filterType === 'debit' ? "border-blue-500 shadow-lg shadow-blue-500/20" : "border-white/5"
               )}
             >
                Debit
             </Button>
             <Button 
               onClick={() => setFilterType(filterType === 'credit' ? 'all' : 'credit')}
               variant={filterType === 'credit' ? 'blue' : 'dark'} 
               className={cn(
                 "h-9 px-4 text-[9px] font-black border rounded-xl uppercase tracking-widest transition-all",
                 filterType === 'credit' ? "border-blue-500 shadow-lg shadow-blue-500/20" : "border-white/5"
               )}
             >
                Credit
             </Button>
          </div>
        </div>

        <div className="bg-[#161b22] border border-white/5 rounded-[2rem] overflow-hidden shadow-xl">
           <div className="overflow-x-auto min-h-[400px]">
              <table className="w-full text-left min-w-[800px]">
                 <thead>
                   <tr className="border-b border-white/5">
                      <th className="px-6 py-4 text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Date & Time</th>
                      <th className="px-6 py-4 text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Type</th>
                      <th className="px-6 py-4 text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Amount</th>
                      <th className="px-6 py-4 text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Reason / Order</th>
                      <th className="px-6 py-4 text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap text-center">Proof</th>
                      <th className="px-6 py-4 text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest text-right whitespace-nowrap">Balance</th>
                   </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-medium text-xs sm:text-sm">
                    {filteredTransactions.map((tx, idx) => {
                      const txDate = tx.createdAt?.toDate ? tx.createdAt.toDate() : new Date(tx.createdAt || Date.now());
                      const isValidDate = !!tx.createdAt;
                      const isCredit = ['credit', 'deposit', 'refill', 'adjustment_add', 'bonus', 'commission'].includes(tx.type);
                      
                      return (
                       <tr key={idx} className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-6 py-4">
                             <span className="font-bold text-slate-400">
                               {isValidDate ? txDate.toLocaleString() : 'Processing...'}
                             </span>
                          </td>
                         <td className="px-6 py-4">
                            <span className={cn(
                               "px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold uppercase tracking-wider inline-block",
                               isCredit ? "bg-green-500/10 text-green-500 border border-green-500/20" : "bg-red-500/10 text-red-500 border border-red-500/20"
                            )}>
                               {tx.type}
                            </span>
                         </td>
                         <td className="px-6 py-4 font-black">
                            <span className={cn(
                               isCredit ? "text-green-500" : "text-red-500"
                            )}>
                               {isCredit ? '+' : '-'}{fmtTc(Number(tx.amount || 0), tx.currency || opRawCurrency)}
                            </span>
                         </td>
                         <td className="px-6 py-4">
                            <div 
                                className="flex flex-col cursor-pointer hover:opacity-80 transition-opacity"
                                onClick={() => { setSelectedTx(tx); setIsDetailOpen(true); }}
                             >
                               <span className="text-slate-200 font-bold truncate max-w-[120px]">{tx.reason}</span>
                               <span className="text-[9px] font-bold text-blue-500 mt-0.5">#{String(tx.orderId || tx.id || '').slice(0, 8)}</span>
                            </div>
                         </td>
                         <td className="px-6 py-4 text-center">
                            {(tx.proofUrl || tx.metadata?.proofUrl) ? (
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                className="w-8 h-8 text-slate-500 hover:text-blue-500 rounded-full"
                                onClick={() => { setViewerSrc(tx.proofUrl || tx.metadata?.proofUrl); setIsViewerOpen(true); }}
                              >
                                <Eye className="w-4 h-4" />
                              </Button>
                            ) : (
                              <span className="text-[10px] text-slate-600 italic">None</span>
                            )}
                         </td>
                         <td className="px-6 py-4 text-right">
                             <span className="font-black text-white">{fmtTc(Number(tx.balanceAfter || 0), tx.currency || opRawCurrency)}</span>
                         </td>
                      </tr>
                      );
                    })}
                  </tbody>
              </table>
           </div>
        </div>
      </div>

      <Dialog open={requestDialog.open} onOpenChange={(open) => {
        if (!isSubmitting) {
          setRequestDialog(prev => ({ ...prev, open }));
          setStep(1);
          setProofFile(null);
          setPassword('');
          setRequestForm({
            amount: '',
            country: 'Bangladesh',
            balanceType: 'USD',
            accountType: 'Bkash',
            withdrawalAccountName: '',
            withdrawalAccountNumber: '',
            tx_id: ''
          });
        }
      }}>
        <DialogContent className="max-w-md bg-[#0d1117] border-white/5 text-white p-0 overflow-hidden rounded-[2.5rem]">
          <div className="p-8 space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className={cn(
                  "w-12 h-12 rounded-2xl flex items-center justify-center",
                  requestDialog.type === 'refill' ? "bg-green-500/10 text-green-500" : "bg-red-500/10 text-red-500"
                )}>
                  {requestDialog.type === 'refill' ? <ArrowUpRight className="w-6 h-6" /> : <ArrowDownRight className="w-6 h-6" />}
                </div>
                <div>
                  <h3 className="text-xl font-display font-bold capitalize">{requestDialog.type} Balance</h3>
                  <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest italic">Step {step} of {requestDialog.type === 'refill' ? '3' : '2'}</p>
                </div>
              </div>
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={() => setRequestDialog(prev => ({ ...prev, open: false }))}
                className="text-slate-500 hover:text-white rounded-full"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>

            {/* STEP 1: Basic Info */}
            {step === 1 && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Country</Label>
                    <select 
                      value={requestForm.country}
                      onChange={(e) => setRequestForm(prev => ({ ...prev, country: e.target.value }))}
                      className="w-full h-12 bg-[#161b22] border border-white/10 px-4 rounded-xl text-xs font-bold appearance-none transition-all focus:ring-blue-500 text-white"
                    >
                      <option value="Bangladesh">Bangladesh</option>
                      <option value="India">India</option>
                      <option value="Pakistan">Pakistan</option>
                      <option value="Nepal">Nepal</option>
                      {SENDER_COUNTRIES.map((c) => (
                        <option key={c.code} value={c.name}>{c.name}</option>
                      ))}
                      <option value="Global">Global</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Wallet Type</Label>
                    <div className="w-full h-12 bg-amber-500/10 border border-amber-500/25 px-4 rounded-xl flex items-center text-xs font-black text-amber-300">
                      🪙 TC (Tuktak Coin)
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Amount (TC)</Label>
                  <Input 
                    type="number"
                    placeholder="0.00"
                    value={requestForm.amount}
                    onChange={(e) => setRequestForm(prev => ({ ...prev, amount: e.target.value }))}
                    className="h-14 bg-white/5 border-white/10 rounded-2xl text-xl font-display font-bold text-white px-6 transition-all focus:border-blue-500"
                  />
                </div>

                {requestDialog.type === 'withdraw' && (
                  <div className="space-y-4">
                    {(() => {
                      const activeRate = getActiveWithdrawRate(requestForm.country, 'USD');
                      const amt = Number(requestForm.amount || 0);
                      const estBdt = amt > 0 && activeRate.rate > 0 ? amt * activeRate.rate : 0;
                      return (
                        <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-xs space-y-1">
                          <div className="flex justify-between items-center">
                            <span className="text-emerald-300 font-bold">Withdraw TK Rate ({requestForm.country})</span>
                            <span className="text-white font-black font-mono">
                              {activeRate.rate > 0
                                ? `1 TC = ৳${activeRate.rate}`
                                : 'Admin rate not set'}
                            </span>
                          </div>
                          {estBdt > 0 && (
                            <div className="flex justify-between items-center pt-1 border-t border-emerald-500/15">
                              <span className="text-emerald-200/80 font-semibold">আপনি পাবেন (আনুমানিক)</span>
                              <span className="text-emerald-400 font-black text-sm">
                                ৳{estBdt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} BDT
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <div className="space-y-2">
                      <Label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Payment Method</Label>
                      <select
                        value={requestForm.accountType}
                        onChange={(e) => setRequestForm(prev => ({ ...prev, accountType: e.target.value }))}
                        className="w-full h-12 bg-[#161b22] border border-white/10 px-4 rounded-xl text-xs font-bold text-white"
                      >
                        <option value="Bkash">Bkash</option>
                        <option value="Nagad">Nagad</option>
                        <option value="Rocket">Rocket</option>
                        <option value="Upay">Upay</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Account Holder</Label>
                        <Input 
                          placeholder="Full name"
                          value={requestForm.withdrawalAccountName}
                          onChange={(e) => setRequestForm(prev => ({ ...prev, withdrawalAccountName: e.target.value }))}
                          className="h-12 bg-white/5 border-white/10 rounded-xl text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Account No</Label>
                        <Input 
                          placeholder="01XXXXXXXXX"
                          value={requestForm.withdrawalAccountNumber}
                          onChange={(e) => setRequestForm(prev => ({ ...prev, withdrawalAccountNumber: e.target.value }))}
                          className="h-12 bg-white/5 border-white/10 rounded-xl text-xs font-bold"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <Button 
                  onClick={() => setStep(2)}
                  disabled={!requestForm.amount || Number(requestForm.amount) <= 0}
                  className="w-full h-14 bg-blue-600 hover:bg-blue-500 text-white rounded-2xl font-black uppercase tracking-widest"
                >
                  Continue to Step 2
                </Button>
              </div>
            )}

            {/* STEP 2: Payment Info / Bank Detail */}
            {step === 2 && (
              <div className="p-0 space-y-6">
                {requestDialog.type === 'refill' ? (
                  <div className="space-y-4 px-8">
                    <Label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Send funds to Admin</Label>
                    <div className="p-6 bg-white/5 border border-white/5 rounded-3xl space-y-4 shadow-inner">
                      {adminBankSettings ? (
                        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
                          <div className="flex items-center gap-4 border-b border-white/5 pb-4">
                             <div className="w-12 h-12 bg-amber-500/20 rounded-2xl flex items-center justify-center border border-amber-500/20 shadow-lg shadow-amber-500/10">
                                <CreditCard className="w-6 h-6 text-amber-500" />
                             </div>
                             <div>
                                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none">Primary Refill Bank</p>
                                <h4 className="text-sm font-black text-white mt-1 capitalize tracking-tight">{adminBankSettings.bankName}</h4>
                             </div>
                          </div>
                          
                          <div className="space-y-3">
                             <div className="flex justify-between items-center group cursor-pointer" onClick={() => { navigator.clipboard.writeText(adminBankSettings.accountNumber); toast.success('Account number copied'); }}>
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] italic">Account No</span>
                                <span className="text-sm font-black text-blue-500 tracking-wider group-hover:underline">{adminBankSettings.accountNumber}</span>
                             </div>
                             <div className="flex justify-between items-center">
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] italic">Holder Name</span>
                                <span className="text-xs font-bold text-white uppercase italic">{adminBankSettings.accountHolder}</span>
                             </div>
                             {adminBankSettings.instructions && (
                               <p className="p-3 bg-blue-600/10 border border-blue-500/20 rounded-xl text-[10px] text-blue-400 font-bold italic leading-relaxed">
                                  Note: {adminBankSettings.instructions}
                               </p>
                             )}
                          </div>
                        </div>
                      ) : adminBanks.length > 0 ? (
                        <div className="space-y-4">
                          <img src={adminBanks[0].qrCode || adminBanks[0].photo} className="w-full aspect-video object-contain bg-black/40 rounded-2xl" />
                          <div className="space-y-1">
                            <p className="text-xs font-bold text-slate-400 capitalize">{adminBanks[0].bankName}</p>
                            <p className="text-sm font-black text-white">{adminBanks[0].accountNumber}</p>
                            <p className="text-[10px] text-slate-500 italic">Holder: {adminBanks[0].accountHolder}</p>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 italic p-4 text-center">No admin account information available.</p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <Label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Upload Photo & Confirm</Label>
                    <div className="space-y-4">
                      <div className="relative aspect-video rounded-3xl border-2 border-dashed border-white/10 bg-white/5 flex items-center justify-center overflow-hidden cursor-pointer hover:border-blue-500/50 transition-all">
                        <input 
                          type="file" 
                          className="absolute inset-0 opacity-0 cursor-pointer" 
                          onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                        />
                        {proofFile ? (
                          <img src={URL.createObjectURL(proofFile)} className="w-full h-full object-cover" />
                        ) : (
                          <div className="flex flex-col items-center gap-2">
                             <Camera className="w-8 h-8 text-slate-600" />
                             <p className="text-[10px] font-bold text-slate-500 uppercase">Upload Withdrawal Method Photo</p>
                          </div>
                        )}
                      </div>
                      <div className="p-6 bg-red-500/5 border border-red-500/10 rounded-3xl space-y-4">
                        <div className="flex justify-between text-sm">
                          <span className="text-slate-500 font-bold">Withdraw Amount</span>
                          <span className="text-white font-black">{Number(requestForm.amount).toLocaleString()} TC</span>
                        </div>
                        <Input 
                          type="password"
                          placeholder="Enter login password to confirm"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="h-12 bg-black/40 border-white/10 rounded-xl"
                        />
                      </div>
                    </div>
                  </div>
                )}
                
                <div className="flex gap-3">
                  <Button variant="ghost" onClick={() => setStep(1)} className="flex-1 h-12 bg-white/5 font-bold">Back</Button>
                  <Button 
                    onClick={() => requestDialog.type === 'refill' ? setStep(3) : handleFinalSubmit()}
                    disabled={requestDialog.type === 'withdraw' && !password}
                    className={cn(
                      "flex-[2] h-12 font-black uppercase tracking-widest",
                      requestDialog.type === 'withdraw' ? "bg-red-600 hover:bg-red-500" : "bg-blue-600 hover:bg-blue-500"
                    )}
                  >
                    {requestDialog.type === 'refill' ? 'Next: Upload Proof' : 'Confirm Withdrawal'}
                  </Button>
                </div>
              </div>
            )}

            {/* STEP 3 (Refill Only): Upload Proof */}
            {step === 3 && (
              <div className="space-y-6">
                <div className="space-y-4">
                  <Label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Transaction Proof</Label>
                  <div className="grid grid-cols-1 gap-4">
                    <div className="relative aspect-video rounded-3xl border-2 border-dashed border-white/10 bg-white/5 flex items-center justify-center overflow-hidden cursor-pointer hover:border-blue-500/50 transition-all">
                      <input 
                        type="file" 
                        className="absolute inset-0 opacity-0 cursor-pointer" 
                        onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                      />
                      {proofFile ? (
                        <img src={URL.createObjectURL(proofFile)} className="w-full h-full object-cover" />
                      ) : (
                        <div className="flex flex-col items-center gap-2">
                           <Camera className="w-8 h-8 text-slate-600" />
                           <p className="text-[10px] font-bold text-slate-500 uppercase">Upload Payment Screenshot</p>
                        </div>
                      )}
                    </div>
                    <Input 
                      placeholder="Transaction ID (Optional)"
                      className="h-12 bg-white/5 border-white/10 rounded-xl"
                      value={requestForm.tx_id || ''}
                      onChange={(e) => setRequestForm(prev => ({ ...prev, tx_id: e.target.value }))}
                    />
                    <Input 
                      type="password"
                      placeholder="Confirm with Password"
                      className="h-12 bg-white/5 border-white/10 rounded-xl"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex gap-3">
                  <Button variant="ghost" onClick={() => setStep(2)} className="flex-1 h-12 bg-white/5 font-bold">Back</Button>
                  <Button 
                    onClick={handleFinalSubmit}
                    disabled={isSubmitting || !proofFile || !password}
                    className="flex-[2] h-12 bg-green-600 hover:bg-green-500 font-black uppercase tracking-widest"
                  >
                    {isSubmitting ? 'Submitting...' : 'Submit Request'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      
      <ImageViewer 
        isOpen={isViewerOpen}
        onClose={() => setIsViewerOpen(false)}
        src={viewerSrc || ''}
      />

      <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        <DialogContent className="max-w-md bg-[#0d1117] border-white/5 text-white p-0 overflow-hidden rounded-[2.5rem]">
          <div className="p-8 space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-display font-black uppercase italic tracking-widest text-blue-500">Transaction Details</h2>
              <Button variant="ghost" size="icon" onClick={() => setIsDetailOpen(false)} className="rounded-full bg-white/5">
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-4">
                     <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 italic">Type</p>
                     <p className={cn(
                       "text-xs font-black uppercase tracking-widest italic",
                       selectedTx?.type === 'credit' ? "text-green-500" : "text-red-500"
                     )}>{selectedTx?.type}</p>
                   </div>
                   <div className="space-y-4">
                     <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1 italic">Amount</p>
                     <p className="text-sm font-black text-white italic">{fmtTc(Number(selectedTx?.amount || 0), selectedTx?.currency || opRawCurrency)}</p>
                   </div>
              </div>

              <div className="p-4 bg-white/5 border border-white/5 rounded-2xl space-y-2">
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest italic">Reason / Info</p>
                <p className="text-xs font-bold text-slate-200 leading-relaxed italic">{selectedTx?.reason}</p>
              </div>

              {selectedTx?.metadata && (
                <div className="p-6 bg-blue-600/5 border border-blue-600/10 rounded-2xl space-y-4">
                  <h4 className="text-[10px] font-black text-blue-500 uppercase tracking-widest mb-2 italic border-b border-blue-500/10 pb-2">Full Information</h4>
                  <div className="grid grid-cols-2 gap-4">
                    {Object.entries(selectedTx.metadata).map(([key, value]) => (
                      <div key={key}>
                        <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest italic capitalize">{key.replace('_', ' ')}</p>
                        <p className="text-[11px] font-bold text-white truncate italic">{String(value || 'N/A')}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(() => {
                const proof = selectedTx?.proof_url || selectedTx?.metadata?.proof_url;
                if (!proof) return null;
                return (
                  <div className="space-y-2">
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest italic ml-1">Payment Proof</p>
                    <div 
                      className="relative aspect-video rounded-2xl overflow-hidden border border-white/10 cursor-pointer group"
                      onClick={() => { setViewerSrc(proof); setIsViewerOpen(true); }}
                    >
                      <img src={proof} alt="Proof" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <Eye className="w-8 h-8 text-white" />
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-between items-center px-2 py-1">
                <span className="text-[10px] font-bold text-slate-600 italic uppercase">Transaction Time</span>
                <span className="text-[10px] font-black text-slate-400 italic">{selectedTx?.created_at && new Date(selectedTx.created_at).toLocaleString()}</span>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
