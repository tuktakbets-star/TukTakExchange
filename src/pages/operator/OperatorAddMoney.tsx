import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Search, 
  Filter, 
  Calendar, 
  Maximize2, 
  CheckCircle2, 
  XCircle,
  Eye,
  ChevronLeft,
  ChevronRight,
  Download,
  AlertTriangle,
  FileImage,
  Camera,
  FileText,
  Clock,
  ArrowRight,
  MessageSquare,
  Building
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle 
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { supabaseService, where, orderBy } from '@/lib/supabaseService';
import { useUsdRates } from '@/hooks/useUsdRates';
import { formatCurrencyAmount, formatOrderTcValue, isAllCountriesValue, normalizeCountryIdentity, roundByCurrency } from '@/lib/currencyConfig';
import { hydrateOperatorSession } from '@/lib/operatorSession';

export default function OperatorAddMoney({ type = 'add_money' }: { type?: 'add_money' | 'cash_in' }) {
  const { usdRates, convert } = useUsdRates();
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [isProofModalOpen, setIsProofModalOpen] = useState(false);
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isPaidConfirmOpen, setIsPaidConfirmOpen] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAcceptConfirmOpen, setIsAcceptConfirmOpen] = useState(false);
  const [isStartConfirmOpen, setIsStartConfirmOpen] = useState(false);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [operator, setOperator] = useState<any>(null);
  const [ledgerBalanceTc, setLedgerBalanceTc] = useState<number | null>(null);

  // System 2 states
  const [activeSystem, setActiveSystem] = useState<'system1' | 'system2'>('system1');
  const [isPaymentInfoModalOpen, setIsPaymentInfoModalOpen] = useState(false);
  const [adminBankName, setAdminBankName] = useState('');
  const [adminAccountHolder, setAdminAccountHolder] = useState('');
  const [adminAccountNumber, setAdminAccountNumber] = useState('');
  const [adminTransactionMessage, setAdminTransactionMessage] = useState('');
  const [adminPaymentQrFile, setAdminPaymentQrFile] = useState<File | null>(null);
  const [adminPaymentQrPreview, setAdminPaymentQrPreview] = useState<string | null>(null);
  const [configuredBanks, setConfiguredBanks] = useState<any[]>([]);
  const [addMoneyConfig, setAddMoneyConfig] = useState<any>(null);

  useEffect(() => {
    // Sync configurations
    const unsubSettings = supabaseService.subscribeToCollection('admin_settings', [], (data) => {
      const amInfo = data.find((s: any) => s.key === 'add_money_settings');
      if (amInfo && amInfo.value) {
        setAddMoneyConfig(amInfo.value);
        if (amInfo.value.banks) {
          setConfiguredBanks(amInfo.value.banks);
        }
        if (amInfo.value.systemType) {
          setActiveSystem(amInfo.value.systemType);
        }
      }
    });
    return () => {
      unsubSettings();
    };
  }, [isPaymentInfoModalOpen]);

  const getConfiguredBanksForOrder = (order: any) => {
    const curr = String(order?.currency || '').toUpperCase();
    const countryBanks = addMoneyConfig?.countries?.[curr]?.banks;
    if (Array.isArray(countryBanks) && countryBanks.length > 0) return countryBanks;
    const allCountryBanks = Object.values(addMoneyConfig?.countries || {}).flatMap((c: any) => c?.banks || []);
    if (allCountryBanks.length > 0) return allCountryBanks;
    return addMoneyConfig?.banks || [];
  };

  const handleToggleSystem = async (sys: 'system1' | 'system2') => {
    setActiveSystem(sys);
    toast.loading('Switching system...', { id: 'sys-switch' });
    try {
      const { data: list } = await supabaseService.client.from('admin_settings').select('*').eq('key', 'add_money_settings').maybeSingle();
      if (list) {
        const val = list.value || {};
        val.systemType = sys;
        await supabaseService.updateDocument('admin_settings', list.id, { value: val });
        toast.success(`Switched to ${sys === 'system1' ? 'System 1' : 'System 2'} successfully`, { id: 'sys-switch' });
      } else {
        await supabaseService.addDocument('admin_settings', { key: 'add_money_settings', value: { systemType: sys, banks: [] } });
        toast.success(`Switched to ${sys === 'system1' ? 'System 1' : 'System 2'} successfully`, { id: 'sys-switch' });
      }
    } catch (e: any) {
      toast.error('Failed to change system: ' + e.message, { id: 'sys-switch' });
    }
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
    if (!selectedOrder || !operator) return;
    if (!adminBankName || !adminAccountHolder || !adminAccountNumber) {
      toast.error('Please fill in bank name, account holder, and account number!');
      return;
    }

    setIsSubmitting(true);
    toast.loading('Verifying country, balance & submitting payment instructions...', { id: 'provide-payment-info' });

    try {
      const countryCheck = await supabaseService.checkOperatorCountryMatch(operator.id, selectedOrder);
      if (!countryCheck.ok) {
        toast.error(countryCheck.message || 'User and operator country must match for Add Money orders!', {
          id: 'provide-payment-info',
          duration: 7000,
        });
        setIsSubmitting(false);
        return;
      }

      const balCheck = await supabaseService.checkOperatorAvailableBalance(operator.id, selectedOrder, usdRates);
      if (!balCheck.ok) {
        toast.error(balCheck.message || 'Insufficient balance to provide payment details!', {
          id: 'provide-payment-info',
          duration: 6000,
        });
        setIsSubmitting(false);
        return;
      }

      let qrUrl =
        adminPaymentQrPreview && !adminPaymentQrPreview.startsWith('blob:')
          ? adminPaymentQrPreview
          : '';
      if (adminPaymentQrFile) {
        qrUrl = await supabaseService.uploadFile(adminPaymentQrFile);
      }

      const updateData = {
        status: 'waiting_user_payment',
        assigned_sub_admin_id: operator?.id || null,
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
        fetchData();
      } else {
        toast.error('Failed to submit details.', { id: 'provide-payment-info' });
      }
    } catch (err: any) {
      toast.error('Error: ' + err.message, { id: 'provide-payment-info' });
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    const session = hydrateOperatorSession();
    if (!session?.id) return;

    supabaseService.getDocument('sub_admins', String(session.id)).then(({ data: opData }) => {
      if (opData) setOperator(opData);
    });

    const constraints = [
      where('type', '==', type),
      orderBy('created_at', 'desc')
    ];
    if (statusFilter === 'pending') {
      constraints.push(where('status', 'in', ['pending', 'accepted', 'processing', 'waiting_confirmation', 'mark_as_paid', 'waiting_payment_info', 'waiting_user_payment']));
    } else if (statusFilter !== 'all') {
      constraints.push(where('status', '==', statusFilter));
    }

    setLoading(true);
    const unsubTransactions = supabaseService.subscribeToCollection('transactions', constraints, (data) => {
      setOrders(data || []);
      setLoading(false);
    });

    const unsubLedger = supabaseService.subscribeToCollection(
      'sub_admin_wallet_transactions',
      [where('sub_admin_id', '==', !isNaN(Number(session.id)) ? Number(session.id) : session.id)],
      (rows) => {
        if (!Array.isArray(rows) || rows.length === 0) {
          setLedgerBalanceTc(null);
          return;
        }
        const creditTypes = new Set(['credit', 'deposit', 'refill', 'adjustment_add', 'bonus', 'commission']);
        const debitTypes = new Set(['debit', 'withdraw', 'adjustment_sub', 'fee']);
        const fallbackCurr = String(operator?.balanceType || operator?.balance_type || 'USD').toUpperCase();
        let credit = 0;
        let debit = 0;
        for (const r of rows) {
          const amt = Number(r?.amount || 0);
          const rc = String(r?.currency || fallbackCurr).toUpperCase();
          const tcAmt = (rc === 'USD' || rc === 'TC' || rc === 'USDT') ? amt : convert(amt, rc, 'USD');
          const tKey = String(r?.type || '').toLowerCase();
          if (creditTypes.has(tKey)) credit += tcAmt;
          else if (debitTypes.has(tKey)) debit += tcAmt;
        }
        setLedgerBalanceTc(roundByCurrency(credit - debit, 'USD'));
      }
    );

    return () => {
      unsubTransactions();
      unsubLedger();
    };
  }, [statusFilter, type]);

  const fetchData = async () => {
    const session = hydrateOperatorSession();
    if (!session?.id) return;

    const { data: opData } = await supabaseService.getDocument('sub_admins', String(session.id));
    if (opData) setOperator(opData);

    const constraints = [
      where('type', '==', type),
      orderBy('created_at', 'desc')
    ];
    if (statusFilter === 'pending') {
      constraints.push(where('status', 'in', ['pending', 'accepted', 'processing', 'waiting_confirmation', 'mark_as_paid', 'waiting_payment_info', 'waiting_user_payment']));
    } else if (statusFilter !== 'all') {
      constraints.push(where('status', '==', statusFilter));
    }

    const data = await supabaseService.getCollection('transactions', constraints);
    setOrders(data || []);
    setLoading(false);
  };

  const getOrderCountryMismatch = (order: any) => {
    if (type !== 'add_money') return { mismatch: false, orderLabel: '', opLabel: '' };
    const opRaw =
      operator?.current_country || operator?.currentCountry || operator?.country_code || operator?.country;
    if (isAllCountriesValue(opRaw)) {
      return { mismatch: false, missingOpCountry: false, orderLabel: '', opLabel: 'All Countries' };
    }
    const opNorm = normalizeCountryIdentity(opRaw);
    const orderNorm = normalizeCountryIdentity(
      order?.country_code || order?.countryCode || order?.country || order?.target_country || order?.currency
    );
    if (!opNorm) {
      return { mismatch: true, missingOpCountry: true, orderLabel: orderNorm?.label || '', opLabel: 'Not Set' };
    }
    if (!orderNorm) {
      return { mismatch: false, missingOpCountry: false, orderLabel: 'Unknown', opLabel: opNorm.label };
    }
    return {
      mismatch: opNorm.key !== orderNorm.key,
      missingOpCountry: false,
      orderLabel: orderNorm.label,
      opLabel: opNorm.label,
    };
  };

  const guardCountryBeforeAction = (order: any): boolean => {
    if (type !== 'add_money') return true;
    const cm = getOrderCountryMismatch(order);
    if (!cm.mismatch) return true;
    if (cm.missingOpCountry) {
      toast.error(
        'আপনার প্রোফাইলে Current Country সেট করা নেই! Add Money অর্ডার অ্যাক্সেপ্ট করার আগে অ্যাডমিনকে দিয়ে আপনার Current Country আপডেট করুন।',
        { duration: 7000 }
      );
    } else {
      toast.error(
        `দেশ মিলেনি! এই Add Money অর্ডারের ইউজারের দেশ ${cm.orderLabel}, কিন্তু আপনার বর্তমান দেশ ${cm.opLabel}। ইউজার ও অপারেটরের দেশ এক না হলে অর্ডার অ্যাক্সেপ্ট করা যাবে না।`,
        { duration: 7000 }
      );
    }
    return false;
  };

  const handleAccept = async () => {
    if (!selectedOrder || !operator) return;

    toast.loading('Checking country, balance & claiming order...', { id: 'accept' });

    try {
      const countryCheck = await supabaseService.checkOperatorCountryMatch(operator.id, selectedOrder);
      if (!countryCheck.ok) {
        toast.error(countryCheck.message || 'User and operator country must match for Add Money orders!', {
          id: 'accept',
          duration: 7000,
        });
        setIsAcceptConfirmOpen(false);
        return;
      }

      const res = await supabaseService.claimOrder(selectedOrder.id, operator.id);
      
      if (res.success) {
        toast.success('Order claimed successfully!', { id: 'accept' });
        
        // Retrieve the updated order from database to get the correct target status
        const { data: updatedDbOrder } = await supabaseService.getDocument('transactions', selectedOrder.id);
        const actualStatus = updatedDbOrder?.status || 'accepted';
        
        const updatedOrder = { 
          ...selectedOrder, 
          status: actualStatus, 
          assigned_sub_admin_id: operator.id,
          assignedSubAdminId: operator.id 
        };
        setSelectedOrder(updatedOrder);
        setOrders((prev: any[]) => prev.map(o => o.id === selectedOrder.id ? updatedOrder : o));
        setIsAcceptConfirmOpen(false);
        
        if (actualStatus === 'waiting_payment_info') {
          setConfiguredBanks(getConfiguredBanksForOrder(selectedOrder));
          setAdminBankName('');
          setAdminAccountHolder('');
          setAdminAccountNumber('');
          setAdminTransactionMessage('');
          setAdminPaymentQrPreview('');
          setAdminPaymentQrFile(null);
          setIsPaymentInfoModalOpen(true);
        } else {
          setIsStartConfirmOpen(true);
        }
      } else {
        toast.error(res.message || 'Failed to claim order', { id: 'accept', duration: 7000 });
        setIsAcceptConfirmOpen(false);
      }
      
      fetchData();
    } catch (error) {
      toast.error('Unexpected error while claiming', { id: 'accept' });
    }
  };

  const handleStartProcessing = async () => {
    if (!selectedOrder || !operator) return;

    // Verify ownership before starting
    const { data: currentOrder } = await supabaseService.getDocument('transactions', selectedOrder.id);
    const assignedId = currentOrder?.assigned_sub_admin_id || currentOrder?.assignedSubAdminId;
    
    if (assignedId && assignedId !== operator.id) {
      toast.error('This order is assigned to another operator!', { id: 'start' });
      setIsStartConfirmOpen(false);
      fetchData();
      return;
    }

    toast.loading('Starting processing...', { id: 'start' });
    
    try {
      await supabaseService.updateDocument('transactions', selectedOrder.id, {
        status: 'processing',
        updated_at: new Date().toISOString()
      });
      
      toast.success('Task started. You can now mark it as paid once done.', { id: 'start' });
      setIsStartConfirmOpen(false);
      fetchData();
    } catch (error) {
      toast.error('Failed to start task', { id: 'start' });
    }
  };

  const handleMarkAsPaid = async () => {
    if (!selectedOrder || !operator) return;
    
    // Verify ownership before finalizing
    const { data: currentOrder } = await supabaseService.getDocument('transactions', selectedOrder.id);
    const assignedId = currentOrder?.assigned_sub_admin_id || currentOrder?.assignedSubAdminId;
    
    if (assignedId && assignedId !== operator.id) {
      toast.error('This order is assigned to another operator!', { id: 'paid' });
      setIsSubmitting(false);
      setIsPaidConfirmOpen(false);
      fetchData();
      return;
    }

    setIsSubmitting(true);
    toast.loading('Finalizing transaction...', { id: 'paid' });
    
    try {
      const { data: freshOp } = await supabaseService.getDocument('sub_admins', operator.id);
      const ledger = await supabaseService.getOperatorLedgerBalance(operator.id, usdRates);
      const opRow = freshOp || operator;
      const amount = Number(selectedOrder.amount || 0);
      const txCurr = String(selectedOrder.currency || 'USD').toUpperCase();
      const opCurr = String(ledger.opCurr || opRow?.balanceType || opRow?.balance_type || 'USD').toUpperCase();
      const deductInOpCurr = roundByCurrency(convert(amount, txCurr, opCurr), opCurr);
      const needTc = roundByCurrency(convert(amount, txCurr, 'USD'), 'USD');
      const currentSaBal = ledger.totalBalance;

      // Check if operator has enough balance (authoritative ledger balance)
      if (currentSaBal + 0.0001 < deductInOpCurr) {
        toast.error(
          `পর্যাপ্ত ব্যালেন্স নেই! প্রয়োজন ${formatCurrencyAmount(needTc, 'USD')}, আপনার বর্তমান ব্যালেন্স ${formatCurrencyAmount(ledger.balanceTc, 'USD')}। আগে ওয়ালেট রিফিল করুন।`,
          { id: 'paid', duration: 6000 }
        );
        setIsSubmitting(false);
        return;
      }

      let adminProofUrl = ''; 
      if (proofFile) {
        adminProofUrl = await supabaseService.uploadFile(proofFile);
      }
      
      // AUTO-COMPLETE Workflow for Add Money / Cash In
      // 1. Update User Balance (Increase)
      const uRes = await supabaseService.updateWalletBalance(selectedOrder.uid, txCurr, amount, 0);

      if (!uRes) {
        setIsSubmitting(false);
        return; // supabaseService.updateWalletBalance already shows toast error via updateDocument
      }

      // 2. Update Sub-Admin Balance (Deduct Order Amount in Operator's Currency)
      const balanceAfterDeduction = roundByCurrency(currentSaBal - deductInOpCurr, opCurr);
      
      const saRes = await supabaseService.updateDocument('sub_admins', operator.id, {
        walletBalance: balanceAfterDeduction,
        wallet_balance: balanceAfterDeduction,
        ...(opCurr === 'VND' ? { vndBalance: balanceAfterDeduction, vnd_balance: balanceAfterDeduction } : {}),
        updated_at: new Date().toISOString()
      });

      if (!saRes.success) {
        setIsSubmitting(false);
        return;
      }

      // 3. Record transaction with proof_url (Deduction of the converted amount)
      await supabaseService.addDocument('sub_admin_wallet_transactions', {
        sub_admin_id: operator.id,
        type: 'debit',
        amount: deductInOpCurr,
        currency: opCurr,
        reason: `Order #${selectedOrder.id} finalized (${formatCurrencyAmount(amount, txCurr)} ${txCurr})`,
        order_id: selectedOrder.id,
        balance_after: balanceAfterDeduction,
        created_at: new Date().toISOString(),
        proof_url: adminProofUrl || selectedOrder.proof_url
      });

      // 3.1 Process Commission (This adds commission to the balanceAfterDeduction)
      await supabaseService.processSubAdminCommission(selectedOrder, balanceAfterDeduction, usdRates);
      const txRes = await supabaseService.updateDocument('transactions', selectedOrder.id, {
        status: 'completed',
        admin_proof: adminProofUrl || null,
        sub_admin_action: 'finalize_completed',
        sub_admin_actioned_at: new Date().toISOString(),
        assigned_sub_admin_id: operator.id,
        paid_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });

      if (!txRes.success) {
        setIsSubmitting(false);
        return;
      }

      // 5. Log Sub-Admin Activity
      await supabaseService.addDocument('sub_admin_logs', {
        sub_admin_id: operator.id,
        action_type: type,
        order_id: selectedOrder.id,
        user_id: selectedOrder.uid,
        amount: amount,
        currency: txCurr,
        status: 'completed',
        timestamp: new Date().toISOString()
      });

      toast.success(`Transaction completed! User balance updated automatically.`, { id: 'paid' });
      setIsPaidConfirmOpen(false);
      fetchData();
    } catch (error) {
      console.error('Finalize Error:', error);
      toast.error('Failed to complete transaction', { id: 'paid' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!selectedOrder || !rejectionReason) {
      toast.error('Please enter a reason for rejection');
      return;
    }
    toast.loading('Processing rejection...', { id: 'reject' });
    
    try {
      await supabaseService.updateDocument('transactions', selectedOrder.id, {
        status: 'rejected',
        rejection_reason: rejectionReason,
        assigned_sub_admin_id: operator.id,
        sub_admin_action: 'rejected',
        sub_admin_actioned_at: new Date().toISOString()
      });

      // Log Rejection
      await supabaseService.addDocument('sub_admin_logs', {
        sub_admin_id: operator.id,
        action_type: type,
        order_id: selectedOrder.id,
        user_id: selectedOrder.uid,
        amount: selectedOrder.amount,
        status: 'rejected',
        note: rejectionReason,
        timestamp: new Date().toISOString()
      });
      
      toast.success('Order rejected', { id: 'reject' });
      setIsRejectModalOpen(false);
      setRejectionReason('');
      fetchData();
    } catch (error) {
      toast.error('Rejection failed', { id: 'reject' });
    }
  };

  return (
    <div className="space-y-8 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-black tracking-tight text-white capitalize">
            {type === 'add_money' ? 'Add Money' : 'Cash In'}
          </h1>
          <p className="text-slate-500 mt-1 font-medium text-[10px] sm:text-sm uppercase tracking-widest">Review and update balances</p>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <Input 
            placeholder="Order ID / user / phone..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-11 sm:h-12 bg-white/5 border-white/10 pl-11 rounded-2xl text-sm"
          />
        </div>
        <div className="relative">
          <select 
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full h-11 sm:h-12 bg-white/5 border-white/10 px-4 rounded-2xl text-xs font-bold appearance-none focus:ring-blue-500 transition-all cursor-pointer"
          >
            <option value="pending">Tasks (Ongoing)</option>
            <option value="waiting_confirmation">Awaiting Confirm</option>
            <option value="completed">Success (Finished)</option>
            <option value="rejected">Rejected</option>
            <option value="all">Every Order</option>
          </select>
        </div>
      </div>

      <div className="bg-[#161b22] border border-white/5 rounded-[2.5rem] overflow-hidden shadow-2xl">
        {/* Desktop Table */}
        <div className="hidden lg:block overflow-x-auto min-h-[400px] scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
          <table className="w-full text-left min-w-[1000px]">
            <thead>
              <tr className="border-b border-white/5">
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Order Details</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">User Info</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Amount</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Status</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap text-green-500">Commission</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Proof</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              <AnimatePresence>
                {orders
                  .filter(o => {
                    if (statusFilter === 'pending') {
                      return o.status === 'pending' || o.status === 'accepted' || o.status === 'processing' || o.status === 'waiting_confirmation' || o.status === 'mark_as_paid' || o.status === 'waiting_payment_info' || o.status === 'waiting_user_payment';
                    }
                    if (statusFilter === 'all') return true;
                    return o.status === statusFilter;
                  })
                  .filter(o => {
                    const saId = o.assigned_sub_admin_id || o.assignedSubAdminId;
                    const isMine = saId === operator?.id;
                    const isUnassigned = !saId;
                    const isOther = saId && saId !== operator?.id;

                    const allowed = operator?.allowedServices || [];
                    const isAllowed = !allowed.length || allowed.includes(o.type?.toLowerCase());

                    // Filter Logic:
                    // 1. Must be an allowed service type
                    // 2. Must either be assigned to me OR be unassigned (public)
                    return isAllowed && !isOther;
                  })
                  .map((order, idx) => (
                  <motion.tr 
                    key={order.id}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: idx * 0.05 }}
                    className="hover:bg-white/[0.02] transition-colors group"
                  >
                    <td className="px-6 py-5">
                      <div className="flex flex-col">
                        <span className="text-blue-400 font-bold font-mono tracking-tight text-xs">#{order.id.slice(0, 8)}</span>
                        <span className="text-[10px] font-bold text-slate-500 mt-1 uppercase tracking-tight">
                           {new Date(order.timestamp).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-5">
                       <div className="flex items-center gap-3">
                         <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center font-bold text-xs text-blue-500">
                           {order?.userName?.[0] || '?'}
                         </div>
                         <div className="flex flex-col">
                           <span className="font-bold text-sm tracking-tight">{order?.userName || 'User'}</span>
                           <span className="text-[10px] font-bold text-slate-600 uppercase tracking-widest">{order?.paymentMethod || 'BANK'}</span>
                         </div>
                       </div>
                    </td>
                    <td className="px-6 py-5">
                       <div className="flex flex-col">
                         <span className="text-xl font-black text-white">{formatCurrencyAmount(order.amount, order.currency || 'USD')} {order.currency || ''}</span>
                         <span className="text-[11px] font-bold text-amber-400 tabular-nums mt-0.5">= {formatOrderTcValue(order, usdRates)}</span>
                         <span className="text-[10px] font-bold text-slate-500 mt-1 uppercase tracking-widest">{order.method || order.paymentMethod}</span>
                         {order.source_info && <span className="text-[9px] text-blue-500 font-bold mt-1">From: {order.source_info}</span>}
                       </div>
                    </td>
                    <td className="px-6 py-5">
                       <div className="flex flex-col gap-1">
                          <Badge className={cn(
                            "rounded-lg px-2 py-0.5 text-[10px] uppercase font-bold",
                            (order.status === 'pending' && !order.assigned_sub_admin_id) && "bg-yellow-500/10 text-yellow-500",
                            (order.status === 'pending' && order.assigned_sub_admin_id) && "bg-orange-500/10 text-orange-500",
                            order.status === 'accepted' && "bg-blue-500/10 text-blue-500",
                            order.status === 'processing' && "bg-indigo-500/10 text-indigo-500",
                            (order.status === 'waiting_confirmation' || order.status === 'mark_as_paid') && "bg-purple-500/10 text-purple-500",
                            (order.status === 'completed' || order.status === 'approved') && "bg-green-500/10 text-green-500",
                            order.status === 'disputed' && "bg-red-500/10 text-red-500",
                            order.status === 'waiting_payment_info' && "bg-indigo-600/10 text-cyan-400 border border-cyan-500/20",
                            order.status === 'waiting_user_payment' && "bg-amber-500/10 text-amber-400 border border-amber-500/20 animate-pulse"
                          )}>
                            {order.status === 'waiting_payment_info' ? 'PROVIDE INFO' :
                             order.status === 'waiting_user_payment' ? 'AWAITING USER' :
                             (order.status === 'waiting_confirmation' || order.status === 'mark_as_paid') ? 'WAITING USER' : 
                             (order.status === 'pending' && order.assigned_sub_admin_id) ? 'ASSIGNED' :
                             order.status === 'accepted' ? 'CLAIMED' :
                             order.status?.toUpperCase()}
                          </Badge>
                          <span className="text-[9px] font-mono text-slate-600 truncate max-w-[100px]">{order.senderNumber || order.sender_number || 'No Phone'}</span>
                          {type === 'add_money' && (() => {
                            const cm = getOrderCountryMismatch(order);
                            if (!cm.orderLabel && !cm.missingOpCountry) return null;
                            return (
                              <span
                                className={cn(
                                  "text-[9px] font-bold uppercase tracking-wider truncate max-w-[140px]",
                                  cm.mismatch ? "text-red-400" : "text-emerald-400/80"
                                )}
                              >
                                {cm.missingOpCountry
                                  ? "⚠ Set Your Country"
                                  : cm.mismatch
                                    ? `✕ ${cm.orderLabel}`
                                    : `✓ ${cm.orderLabel}`}
                              </span>
                            );
                          })()}
                       </div>
                    </td>
                    <td className="px-6 py-5">
                       <div className="flex flex-col">
                         {order.commission_amount || order.commissionAmount ? (
                           <span className="text-green-500 font-bold">
                             {formatCurrencyAmount(
                               convert(
                                 Number(order.commission_amount || order.commissionAmount || 0),
                                 String(order.commission_currency || order.commissionCurrency || operator?.balanceType || operator?.balance_type || 'USD').toUpperCase(),
                                 'USD'
                               ),
                               'USD'
                             )}
                           </span>
                         ) : (
                           <span className="text-slate-500 text-xs">-</span>
                         )}
                       </div>
                    </td>
                    <td className="px-6 py-5">
                       <button 
                        onClick={() => {
                          setSelectedOrder({
                            ...order,
                            proofUrl: order.userProof || order.proofUrl || order.docUrl || order.adminProof
                          });
                          setIsProofModalOpen(true);
                        }}
                        className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-500 hover:bg-blue-600/10 hover:text-blue-500 transition-all group-hover:border-blue-500/30"
                       >
                         <Eye className="w-4 h-4" />
                       </button>
                    </td>
                    <td className="px-6 py-5 text-right">
                      {(order.status === 'pending' || order.status === 'accepted' || order.status === 'processing' || order.status === 'waiting_payment_info' || order.status === 'waiting_user_payment') ? (
                        <div className="flex items-center justify-end gap-2">
                           {order.status === 'waiting_payment_info' && (
                             <Button 
                               onClick={() => {
                                 if (!guardCountryBeforeAction(order)) return;
                                 setSelectedOrder(order);
                                 setConfiguredBanks(getConfiguredBanksForOrder(order));
                                 setAdminBankName('');
                                 setAdminAccountHolder('');
                                 setAdminAccountNumber('');
                                 setAdminTransactionMessage('');
                                 setAdminPaymentQrPreview('');
                                 setAdminPaymentQrFile(null);
                                 setIsPaymentInfoModalOpen(true);
                               }}
                               className="h-9 px-4 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-bold animate-pulse"
                             >
                               Accept & Set Bank
                             </Button>
                           )}
                           {order.status === 'waiting_user_payment' && (
                             <span className="text-xs font-semibold text-amber-500 italic block mr-2 animate-pulse">Awaiting Payment...</span>
                           )}
                           {order.status === 'pending' && !(order.assigned_sub_admin_id || order.assignedSubAdminId) && (
                             <Button 
                              onClick={() => {
                                if (!guardCountryBeforeAction(order)) return;
                                setSelectedOrder(order);
                                setIsAcceptConfirmOpen(true);
                              }}
                              className="h-9 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold"
                             >
                                Accept
                             </Button>
                           )}
                           {order.status === 'pending' && (order.assigned_sub_admin_id === operator?.id || order.assignedSubAdminId === operator?.id) && (
                             <Button 
                              onClick={() => {
                                if (!guardCountryBeforeAction(order)) return;
                                setSelectedOrder(order);
                                setIsAcceptConfirmOpen(true);
                              }}
                              className="h-9 px-4 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold"
                             >
                                Confirm Claim
                             </Button>
                           )}
                           {order.status === 'accepted' && (
                             <Button 
                               onClick={() => {
                                 setSelectedOrder(order);
                                 setIsStartConfirmOpen(true);
                               }}
                               className="h-9 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold"
                             >
                                Start Task
                             </Button>
                           )}
                           {order.status === 'processing' && (
                             <Button 
                               onClick={() => {
                                 setSelectedOrder(order);
                                 setIsPaidConfirmOpen(true);
                               }}
                               className="h-9 px-4 bg-green-600 hover:bg-green-500 text-white rounded-xl text-xs font-bold"
                             >
                                {type === 'add_money' ? 'Confirm & Release' : 'Finalize'}
                             </Button>
                           )}
                           {(order.status === 'accepted' || order.status === 'processing' || order.status === 'waiting_confirmation' || order.status === 'mark_as_paid' || order.status === 'waiting_user_payment') && (
                             <Button 
                               onClick={() => navigate(`/operator/appeal/${order.id}`)}
                               variant="ghost"
                               className="h-9 w-9 p-0 bg-blue-500/10 text-blue-500 border border-blue-500/20 hover:bg-blue-500 hover:text-white rounded-xl transition-all ml-1"
                               title="Message Client"
                             >
                               <MessageSquare className="w-4 h-4" />
                             </Button>
                           )}
                           {(order.status === 'pending' || order.status === 'waiting_payment_info') && (
                             <Button 
                              onClick={() => {
                                setSelectedOrder(order);
                                setIsRejectModalOpen(true);
                              }}
                              variant="dark" 
                              className="h-9 px-4 bg-[#ef4444]/10 text-red-500 border-red-500/20 hover:bg-red-500/20 rounded-xl text-xs font-bold"
                             >
                               Reject
                             </Button>
                           )}
                        </div>
                      ) : (
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest italic">Action Taken</span>
                      )}
                    </td>
                  </motion.tr>
                ))}
              </AnimatePresence>
            </tbody>
          </table>
        </div>

        {/* Mobile View */}
        <div className="lg:hidden space-y-4 p-4">
          <AnimatePresence>
            {orders
              .filter(o => {
                if (statusFilter === 'pending') {
                  return o.status === 'pending' || o.status === 'accepted' || o.status === 'processing' || o.status === 'waiting_confirmation' || o.status === 'mark_as_paid' || o.status === 'waiting_payment_info' || o.status === 'waiting_user_payment';
                }
                if (statusFilter === 'all') return true;
                return o.status === statusFilter;
              })
              .filter(o => {
                const saId = o.assigned_sub_admin_id || o.assignedSubAdminId;
                const isMine = saId === operator?.id;
                const isUnassigned = !saId;
                const isOther = saId && saId !== operator?.id;

                const allowed = operator?.allowedServices || [];
                const isAllowed = !allowed.length || allowed.includes(o.type?.toLowerCase());
                return isAllowed && !isOther;
              })
              .map((order, idx) => (
              <motion.div 
                key={order.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-4"
              >
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-blue-600/10 flex items-center justify-center font-bold text-blue-500 uppercase">
                      {order.userName?.charAt(0) || 'U'}
                    </div>
                    <div>
                      <p className="font-bold text-sm text-white">{order.userName}</p>
                      <p className="text-[10px] text-slate-500 font-mono tracking-tighter">#{order.id.slice(0, 8)}</p>
                    </div>
                  </div>
                  <Badge className={cn(
                    "rounded-lg px-2 py-0.5 text-[10px] uppercase font-bold",
                    (order.status === 'pending' && !order.assigned_sub_admin_id) && "bg-yellow-500/10 text-yellow-500",
                    (order.status === 'pending' && order.assigned_sub_admin_id) && "bg-orange-500/10 text-orange-500",
                    order.status === 'accepted' && "bg-blue-500/10 text-blue-500",
                    order.status === 'processing' && "bg-indigo-500/10 text-indigo-500",
                    (order.status === 'waiting_confirmation' || order.status === 'mark_as_paid') && "bg-purple-500/10 text-purple-500",
                    (order.status === 'completed' || order.status === 'approved') && "bg-green-500/10 text-green-500",
                    order.status === 'disputed' && "bg-red-500/10 text-red-500"
                  )}>
                    {order.status === 'waiting_payment_info' ? 'PROVIDE INFO' :
                     order.status === 'waiting_user_payment' ? 'AWAITING USER' :
                     (order.status === 'waiting_confirmation' || order.status === 'mark_as_paid') ? 'WAITING USER' : 
                     (order.status === 'pending' && order.assigned_sub_admin_id) ? 'ASSIGNED' :
                     order.status === 'accepted' ? 'CLAIMED' :
                     order.status?.toUpperCase()}
                  </Badge>
                </div>

                <div className="flex justify-between items-end border-t border-white/5 pt-4">
                  <div>
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Amount</p>
                    <p className="text-xl font-black text-white">{formatCurrencyAmount(order.amount, order.currency || 'USD')} {order.currency || ''}</p>
                    <p className="text-[11px] font-bold text-amber-400 tabular-nums">= {formatOrderTcValue(order, usdRates)}</p>
                    {(order.commission_amount || order.commissionAmount) && (
                      <p className="text-[10px] text-green-500 font-bold mt-1 uppercase tracking-tighter">
                        Earned: {formatCurrencyAmount(
                          convert(
                            Number(order.commission_amount || order.commissionAmount || 0),
                            String(order.commission_currency || order.commissionCurrency || operator?.balanceType || operator?.balance_type || 'USD').toUpperCase(),
                            'USD'
                          ),
                          'USD'
                        )}
                      </p>
                    )}
                  </div>
                  <button 
                    onClick={() => {
                      setSelectedOrder(order);
                      setIsProofModalOpen(true);
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-[10px] font-bold text-slate-400 uppercase tracking-widest"
                  >
                    <FileImage className="w-3 h-3" /> View Proof
                  </button>
                </div>

                  <div className="flex gap-2 border-t border-white/5 pt-4 font-bold">
                    {(order.status === 'pending' || order.status === 'accepted' || order.status === 'processing' || order.status === 'waiting_payment_info' || order.status === 'waiting_user_payment') ? (
                      <>
                        {order.status === 'waiting_payment_info' && (
                          <Button 
                            onClick={() => {
                              if (!guardCountryBeforeAction(order)) return;
                              setSelectedOrder(order);
                              setConfiguredBanks(getConfiguredBanksForOrder(order));
                              setAdminBankName('');
                              setAdminAccountHolder('');
                              setAdminAccountNumber('');
                              setAdminTransactionMessage('');
                              setAdminPaymentQrPreview('');
                              setAdminPaymentQrFile(null);
                              setIsPaymentInfoModalOpen(true);
                            }}
                            className="flex-1 h-11 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs animate-pulse"
                          >
                            Set Bank Info
                          </Button>
                        )}
                        {order.status === 'waiting_user_payment' && (
                          <div className="flex-1 flex items-center justify-center p-2 rounded-xl bg-amber-500/10 border border-amber-500/20">
                            <span className="text-xs font-semibold text-amber-500 italic animate-pulse">Awaiting Payment...</span>
                          </div>
                        )}
                        {order.status === 'pending' && !(order.assigned_sub_admin_id || order.assignedSubAdminId) && (
                          <Button 
                            onClick={() => {
                              if (!guardCountryBeforeAction(order)) return;
                              setSelectedOrder(order);
                              setIsAcceptConfirmOpen(true);
                            }}
                            className="flex-1 h-11 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs"
                          >
                            Accept
                          </Button>
                        )}
                        {order.status === 'pending' && (order.assigned_sub_admin_id === operator?.id || order.assignedSubAdminId === operator?.id) && (
                          <Button 
                            onClick={() => {
                              if (!guardCountryBeforeAction(order)) return;
                              setSelectedOrder(order);
                              setIsAcceptConfirmOpen(true);
                            }}
                            className="flex-1 h-11 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs"
                          >
                            Confirm Claim
                          </Button>
                        )}
                        {order.status === 'accepted' && (
                          <Button 
                            onClick={() => {
                              setSelectedOrder(order);
                              setIsStartConfirmOpen(true);
                            }}
                            className="flex-1 h-11 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs"
                          >
                            Start
                          </Button>
                        )}
                        {order.status === 'processing' && (
                          <Button 
                            onClick={() => {
                              setSelectedOrder(order);
                              setIsPaidConfirmOpen(true);
                            }}
                            className="flex-1 h-11 bg-green-600 hover:bg-green-500 text-white rounded-xl text-xs"
                          >
                            {type === 'add_money' ? 'Confirm & Release' : 'Finalize'}
                          </Button>
                        )}
                        {(order.status === 'accepted' || order.status === 'processing' || order.status === 'waiting_confirmation' || order.status === 'mark_as_paid' || order.status === 'waiting_user_payment') && (
                          <Button 
                            onClick={() => navigate(`/operator/appeal/${order.id}`)}
                            className="h-11 px-4 bg-blue-500 hover:bg-blue-400 text-white rounded-xl text-xs font-bold shadow-lg shadow-blue-500/20 flex gap-2 items-center justify-center"
                          >
                            <MessageSquare className="w-4 h-4" />
                            Chat
                          </Button>
                        )}
                        {(order.status === 'pending' || order.status === 'waiting_payment_info') && (
                          <Button 
                            onClick={() => {
                              setSelectedOrder(order);
                              setIsRejectModalOpen(true);
                            }}
                            className="flex-1 h-11 bg-red-600/10 text-red-500 border border-red-500/20 hover:bg-red-500/20 rounded-xl text-xs"
                          >
                            Reject
                          </Button>
                        )}
                      </>
                    ) : (
                    <div className="w-full h-11 flex items-center justify-center bg-white/5 rounded-xl border border-white/5">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest italic">Action Taken</span>
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        {/* Pagination */}
        <div className="p-4 border-t border-white/5 flex items-center justify-between overflow-x-auto whitespace-nowrap">
           <p className="text-xs text-slate-500 font-bold px-4">Showing current list</p>
           <div className="flex items-center gap-1">
             <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-lg"><ChevronLeft className="w-4 h-4" /></Button>
             <Button variant="dark" size="sm" className="h-8 w-8 p-0 rounded-lg text-xs font-bold bg-blue-600 text-white border-0">1</Button>
             <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-lg"><ChevronRight className="w-4 h-4" /></Button>
           </div>
        </div>
      </div>

      {/* Proof Modal */}
      <Dialog open={isProofModalOpen} onOpenChange={setIsProofModalOpen}>
        <DialogContent className="max-w-3xl bg-slate-900 border-slate-800 text-white p-0 overflow-hidden rounded-[2.5rem]">
          <div className="p-6 border-b border-white/5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <FileImage className="w-5 h-5 text-blue-500" />
              <div>
                <DialogTitle className="text-lg font-bold">Payment Proof - #{selectedOrder?.id}</DialogTitle>
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Uploaded by {selectedOrder?.userName}</p>
              </div>
            </div>
            <Button variant="dark" className="h-9 rounded-xl text-xs" onClick={() => window.open(selectedOrder?.proofUrl, '_blank')}>
              <Maximize2 className="w-3.5 h-3.5 mr-2" />
              Fullscreen
            </Button>
          </div>
          <div className="bg-black/40 p-4 flex items-center justify-center min-h-[400px]">
             {selectedOrder?.proofUrl ? (
               <img src={selectedOrder.proofUrl} alt="Proof" className="max-h-[600px] rounded-2xl shadow-2xl object-contain" />
             ) : (
               <div className="text-center p-20 opacity-20">No proof image available</div>
             )}
          </div>
          <div className="p-6 bg-[#0d1117] flex justify-between items-center">
             <div className="flex flex-col">
               <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">User Paid Amount</span>
               <span className="text-2xl font-black text-white">{formatCurrencyAmount(selectedOrder?.amount, selectedOrder?.currency || 'USD')} {selectedOrder?.currency || ''}</span>
               {selectedOrder && (
                 <span className="text-xs font-bold text-amber-400 tabular-nums">= {formatOrderTcValue(selectedOrder, usdRates)}</span>
               )}
             </div>
             <div className="flex gap-3">
                <Button 
                  onClick={() => {
                    setIsProofModalOpen(false);
                    if (selectedOrder?.status === 'pending') setIsAcceptConfirmOpen(true);
                    else if (selectedOrder?.status === 'accepted') setIsStartConfirmOpen(true);
                    else if (selectedOrder?.status === 'processing') setIsPaidConfirmOpen(true);
                  }}
                  disabled={selectedOrder?.status !== 'pending' && selectedOrder?.status !== 'accepted' && selectedOrder?.status !== 'processing'}
                  className="h-12 px-8 bg-green-600 hover:bg-green-500 text-white rounded-xl font-bold"
                >
                  {selectedOrder?.status === 'pending' ? 'Accept Now' : selectedOrder?.status === 'accepted' ? 'Start Processing' : (type === 'add_money' ? 'Confirm & Release' : 'Finalize Task')}
                </Button>
                <Button 
                  onClick={() => {
                    setIsProofModalOpen(false);
                    setIsRejectModalOpen(true);
                  }}
                  disabled={selectedOrder?.status !== 'pending' && selectedOrder?.status !== 'accepted' && selectedOrder?.status !== 'processing'}
                  variant="dark" 
                  className="h-12 px-8 bg-red-600/10 text-red-500 hover:bg-red-600/20 rounded-xl font-bold"
                >
                  Reject
                </Button>
             </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reject Modal */}
      <Dialog open={isRejectModalOpen} onOpenChange={setIsRejectModalOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white rounded-[2rem]">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold font-display tracking-tight text-red-500">Reject This Order?</DialogTitle>
          </DialogHeader>
          <div className="py-6 space-y-4">
             <p className="text-sm text-slate-400 leading-relaxed font-medium">Please provide a clear reason for the user why this payment was rejected.</p>
             <div className="space-y-2">
               <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Rejection Reason</label>
               <textarea 
                placeholder="e.g., Transparent proof not found, Fake screenshot, Transaction ID mismatch..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                className="w-full h-32 bg-white/5 border-white/10 rounded-2xl p-4 text-sm font-medium focus:ring-red-500 transition-all resize-none"
               />
             </div>
          </div>
          <div className="flex flex-col-reverse sm:flex-row gap-2.5 w-full mt-4">
            <Button variant="ghost" onClick={() => setIsRejectModalOpen(false)} className="h-12 w-full sm:flex-1 rounded-xl font-bold text-slate-400 hover:text-white hover:bg-white/5">Cancel</Button>
            <Button onClick={handleReject} className="h-12 w-full sm:flex-1 bg-red-600 hover:bg-red-500 text-white rounded-xl font-bold">Reject Order</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Accept Confirmation */}
      <Dialog open={isAcceptConfirmOpen} onOpenChange={setIsAcceptConfirmOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white rounded-[2rem]">
          <div className="text-center py-6">
            <div className="w-16 h-16 bg-blue-600/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
               <Eye className="w-8 h-8 text-blue-500" />
            </div>
            <h2 className="text-2xl font-display font-black tracking-tight mb-4">Accept This Order?</h2>
            <p className="text-sm text-slate-400">By accepting, you commit to processing this order. Only you will be able to mark it as processed.</p>
          </div>
          <div className="flex flex-col-reverse sm:flex-row gap-2.5 w-full mt-4">
             <Button variant="ghost" onClick={() => setIsAcceptConfirmOpen(false)} className="h-12 w-full sm:flex-1 rounded-xl font-bold text-slate-400 hover:text-white hover:bg-white/5">Cancel</Button>
             <Button 
               onClick={handleAccept} 
               className="h-12 w-full sm:flex-1 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold"
             >
               Yes, Accept Order
             </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Start Confirmation */}
      <Dialog open={isStartConfirmOpen} onOpenChange={setIsStartConfirmOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white rounded-[2rem] p-0 overflow-hidden max-h-[90vh] overflow-y-auto">
          <div className="text-center py-6">
            <div className="w-16 h-16 bg-indigo-600/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
               <Clock className="w-8 h-8 text-indigo-500" />
            </div>
            <h2 className="text-2xl font-display font-black tracking-tight mb-2">Start Processing?</h2>
            <p className="text-xs text-slate-400 px-6 font-medium italic">By starting, you confirm that you have received the payment or are currently verifying it.</p>

            <div className="mt-6 px-6 space-y-4 text-left">
              <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                <div className="flex justify-between items-center group">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Amount Expected</span>
                  <div className="text-right">
                    <span className="text-lg font-black text-white block">{formatCurrencyAmount(selectedOrder?.amount, selectedOrder?.currency || 'USD')} {selectedOrder?.currency || ''}</span>
                    {selectedOrder && (
                      <span className="text-[11px] font-bold text-amber-400 tabular-nums">= {formatOrderTcValue(selectedOrder, usdRates)}</span>
                    )}
                  </div>
                </div>
                
                <div className="pt-3 border-t border-white/5">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Sender's Details</p>
                  <div className="p-3 bg-black/40 rounded-xl space-y-1 font-bold">
                    <p className="text-xs text-white flex justify-between"><span>Method:</span> <span className="text-blue-400 uppercase">{selectedOrder?.paymentMethod || 'BANK'}</span></p>
                    <p className="text-xs text-white flex justify-between"><span>Sender No:</span> <span className="text-blue-400 font-mono">{selectedOrder?.senderNumber || selectedOrder?.sender_number}</span></p>
                    <p className="text-xs text-white flex justify-between"><span>Transaction ID:</span> <span className="text-amber-500 font-mono">{selectedOrder?.transactionId || 'N/A'}</span></p>
                  </div>
                </div>

                {(selectedOrder?.userProof || selectedOrder?.proofUrl || selectedOrder?.docUrl) && (
                  <div className="pt-3">
                     <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Payment Receipt</p>
                     <div className="relative group overflow-hidden rounded-xl bg-black border border-white/5 aspect-video flex items-center justify-center">
                        <img 
                          src={selectedOrder?.userProof || selectedOrder?.proofUrl || selectedOrder?.docUrl} 
                          alt="User Receipt" 
                          className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-500"
                          referrerPolicy="no-referrer"
                        />
                     </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2.5 w-full p-6 pt-4 bg-indigo-600/5 border-t border-white/5">
             <Button 
               onClick={handleStartProcessing} 
               className="h-12 w-full bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold shadow-xl shadow-indigo-600/20"
             >
               Yes, Start Work
             </Button>
             <Button variant="ghost" onClick={() => setIsStartConfirmOpen(false)} className="h-11 w-full rounded-xl font-bold text-slate-400 hover:text-white hover:bg-white/5">Cancel</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Process Confirmation */}
      <Dialog open={isPaidConfirmOpen} onOpenChange={setIsPaidConfirmOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white rounded-[2rem]">
          <div className="text-center py-6">
            <div className="w-16 h-16 bg-green-600/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
               <CheckCircle2 className="w-8 h-8 text-green-500" />
            </div>
            <h2 className="text-2xl font-display font-black tracking-tight mb-4">Confirm Processed?</h2>
            
            <div className="space-y-4 text-left">
              <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-2.5">
                 <div className="flex justify-between items-center text-sm">
                   <span className="text-slate-500 font-bold uppercase tracking-widest text-[10px]">User to Receive:</span>
                   <div className="text-right">
                     <span className="text-white font-black text-lg block">{formatCurrencyAmount(selectedOrder?.amount, selectedOrder?.currency || 'USD')} {selectedOrder?.currency || ''}</span>
                     {selectedOrder && (
                       <span className="text-[11px] font-bold text-amber-400 tabular-nums">= {formatOrderTcValue(selectedOrder, usdRates)}</span>
                     )}
                   </div>
                 </div>
                 {selectedOrder && operator && (() => {
                   const txC = String(selectedOrder.currency || 'USD').toUpperCase();
                   const opC = String(operator.balanceType || operator.balance_type || 'USD').toUpperCase();
                   const needTc = roundByCurrency(convert(Number(selectedOrder.amount || 0), txC, 'USD'), 'USD');
                   const haveRaw = Number(operator.walletBalance ?? operator.wallet_balance ?? 0);
                   const fallbackHaveTc = (opC === 'USD' || opC === 'TC' || opC === 'USDT') ? haveRaw : convert(haveRaw, opC, 'USD');
                   const haveTc = ledgerBalanceTc !== null ? ledgerBalanceTc : fallbackHaveTc;
                   const low = haveTc + 0.0001 < needTc;
                   return (
                     <div className="pt-2 border-t border-white/10 flex justify-between items-center text-xs">
                       <span className="text-slate-400">Your TC Wallet ({formatCurrencyAmount(haveTc, 'USD')})</span>
                       <span className={cn("font-bold tabular-nums", low ? "text-rose-400" : "text-emerald-400")}>
                         −{formatCurrencyAmount(needTc, 'USD')}
                       </span>
                     </div>
                   );
                 })()}
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Upload Payment Proof (Admin)</label>
                <div 
                  className={cn(
                    "border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all",
                    proofFile ? "border-blue-500 bg-blue-500/5" : "border-white/10 hover:border-blue-500/50"
                  )}
                  onClick={() => document.getElementById('admin-proof-add-money')?.click()}
                >
                  <input 
                    id="admin-proof-add-money"
                    type="file"
                    className="hidden"
                    accept="image/*"
                    onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                  />
                  {proofFile ? (
                    <div className="flex items-center justify-center gap-2 text-blue-500">
                      <CheckCircle2 className="w-4 h-4" />
                      <span className="text-xs font-bold">{proofFile.name}</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <Camera className="w-6 h-6 text-slate-600" />
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Click to upload transfer screenshot</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
            
            <div className="mt-6 p-4 bg-blue-500/10 border border-blue-500/20 rounded-2xl flex gap-3 text-left">
               <AlertTriangle className="w-5 h-5 text-blue-500 shrink-0" />
               <p className="text-[10px] text-blue-500 leading-tight font-bold uppercase italic">
                 Warning: This will immediately increase the user's balance and complete the order. Your wallet balance will be deducted.
               </p>
            </div>
          </div>
          <div className="flex flex-col-reverse sm:flex-row gap-2.5 w-full mt-4">
             <Button variant="ghost" onClick={() => setIsPaidConfirmOpen(false)} className="h-12 w-full sm:flex-1 rounded-xl font-bold text-slate-400 hover:text-white hover:bg-white/5">Cancel</Button>
             <Button 
               onClick={handleMarkAsPaid} 
               disabled={isSubmitting}
               className="h-12 w-full sm:flex-1 bg-green-600 hover:bg-green-500 text-white rounded-xl font-bold shadow-xl shadow-green-600/20"
             >
               {isSubmitting ? 'Processing...' : 'Yes, Complete Order'}
             </Button>
          </div>
        </DialogContent>
      </Dialog>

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
                  id="admin-qr-file-upload"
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
                  onClick={() => document.getElementById('admin-qr-file-upload')?.click()}
                  className="h-10 text-xs border-dashed border-white/10 hover:border-cyan-500 transition-all text-slate-400 font-semibold"
                >
                  Upload Custom QR
                </Button>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row gap-2.5 w-full mt-4">
            <Button variant="ghost" className="rounded-xl h-12 w-full sm:flex-1 text-slate-400 hover:text-white hover:bg-white/5" onClick={() => setIsPaymentInfoModalOpen(false)}>Cancel</Button>
            <Button
              onClick={handleSubmitPaymentInfo}
              disabled={isSubmitting}
              className="h-12 w-full sm:flex-1 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold shadow-lg shadow-cyan-600/10"
            >
              {isSubmitting ? 'Submitting...' : 'Submit details'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
