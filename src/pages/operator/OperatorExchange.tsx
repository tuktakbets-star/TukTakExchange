import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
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
  CreditCard,
  ArrowRightLeft,
  Smartphone,
  Check,
  Upload,
  MessageSquare,
  Clock,
  ShieldCheck,
  Lock
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle 
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { supabaseService, where, orderBy, OperatorExchangePaymentRequest, OPERATOR_MAX_MINUS_BALANCE_TC } from '@/lib/supabaseService';
import { convertViaUsd, formatCurrencyAmount, formatOrderTcValue, isAllCountriesValue, normalizeCountryIdentity } from '@/lib/currencyConfig';
import { useUsdRates } from '@/hooks/useUsdRates';
import { hydrateOperatorSession } from '@/lib/operatorSession';
import { ImageViewer } from '@/components/ImageViewer';
import bcrypt from 'bcryptjs';

export default function OperatorExchange({ mode = 'exchange' }: { mode?: 'exchange' | 'withdraw' | 'recharge' }) {
  const { usdRates } = useUsdRates();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isAcceptConfirmOpen, setIsAcceptConfirmOpen] = useState(false);
  const [isStartConfirmOpen, setIsStartConfirmOpen] = useState(false);
  const [isPaidConfirmOpen, setIsPaidConfirmOpen] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [operator, setOperator] = useState<any>(null);
  const [userCountryMap, setUserCountryMap] = useState<Record<string, string>>({});
  const [showWarning, setShowWarning] = useState(false);

  // Admin payment request state (for exchange orders)
  const [adminPayRequests, setAdminPayRequests] = useState<Record<string, OperatorExchangePaymentRequest>>({});
  const [isAdminReqModalOpen, setIsAdminReqModalOpen] = useState(false);
  const [adminReqPassword, setAdminReqPassword] = useState('');
  const [adminReqNote, setAdminReqNote] = useState('');
  const [isSendingAdminReq, setIsSendingAdminReq] = useState(false);
  const [adminProofViewerSrc, setAdminProofViewerSrc] = useState<string | null>(null);
  const [isAdminProofViewerOpen, setIsAdminProofViewerOpen] = useState(false);

  useEffect(() => {
    setShowWarning(true);
  }, []);

  const buildOrderConstraints = (targetMode: string, filter: string) => {
    const constraints = [
      where('type', '==', targetMode),
      orderBy('created_at', 'desc')
    ];
    if (filter === 'pending') {
      constraints.push(where('status', 'in', ['pending', 'accepted', 'processing', 'waiting_confirmation', 'mark_as_paid']));
    } else if (filter !== 'all') {
      constraints.push(where('status', '==', filter));
    }
    return constraints;
  };

  useEffect(() => {
    const session = hydrateOperatorSession();
    if (!session?.id) return;

    supabaseService.getDocument('sub_admins', String(session.id)).then(({ data: opData }) => {
      if (opData) setOperator(opData);
    });

    const constraints = buildOrderConstraints(mode, statusFilter);
    setLoading(true);

    // Live realtime subscription (fixes needing manual page refresh on Exchange, Withdraw, Recharge)
    const unsubOrders = supabaseService.subscribeToCollection('transactions', constraints, (data) => {
      const list = data || [];
      setOrders(list);
      setLoading(false);
      // Resolve user countries for same-country check badges
      const uids = Array.from(new Set(list.map((o: any) => String(o.uid || o.user_id || o.userId || '')).filter(Boolean)));
      if (uids.length > 0) {
        Promise.all(
          uids.map(async (uid) => {
            try {
              const { data: u } = await supabaseService.getDocument('users', uid);
              const raw =
                u?.countryCode ||
                u?.country_code ||
                u?.country ||
                u?.kycData?.countryCode ||
                u?.kycData?.country_code ||
                u?.kycData?.country ||
                u?.kyc_data?.countryCode ||
                u?.kyc_data?.country_code ||
                u?.kyc_data?.country ||
                '';
              return [uid, raw] as const;
            } catch {
              return [uid, ''] as const;
            }
          })
        ).then((entries) => {
          setUserCountryMap((prev) => {
            const next = { ...prev };
            entries.forEach(([id, val]) => {
              if (val) next[id] = val;
            });
            return next;
          });
        });
      }
    });

    supabaseService.getExchangePaymentRequests().then(({ map }) => {
      if (map && typeof map === 'object') setAdminPayRequests(map);
    });

    const unsubAdminPayReqs = supabaseService.subscribeToCollection(
      'admin_settings',
      [where('key', '==', 'operator_exchange_payment_requests')],
      (docs) => {
        const doc = docs?.[0];
        setAdminPayRequests(doc?.value && typeof doc.value === 'object' ? doc.value : {});
      }
    );

    return () => {
      unsubOrders();
      unsubAdminPayReqs();
    };
  }, [mode, statusFilter]);

  const getOrderCountryMismatch = (order: any): { mismatched: boolean; userLabel: string; opLabel: string } => {
    if (mode !== 'withdraw' && mode !== 'exchange') {
      return { mismatched: false, userLabel: '', opLabel: '' };
    }
    const opRaw =
      operator?.currentCountry ||
      operator?.current_country ||
      operator?.countryCode ||
      operator?.country_code ||
      operator?.country ||
      '';
    if (isAllCountriesValue(opRaw)) {
      return { mismatched: false, userLabel: '', opLabel: 'All Countries' };
    }
    const opNorm = normalizeCountryIdentity(opRaw);
    const uid = String(order?.uid || order?.user_id || order?.userId || '');
    const userRaw =
      userCountryMap[uid] ||
      order?.countryCode ||
      order?.country_code ||
      order?.country ||
      order?.currency ||
      order?.sourceCurrency ||
      order?.source_currency ||
      '';
    const userNorm = normalizeCountryIdentity(userRaw);
    if (!opNorm) return { mismatched: true, userLabel: userNorm?.label || 'Unknown', opLabel: 'Not Set' };
    if (!userNorm) return { mismatched: true, userLabel: 'Unknown', opLabel: opNorm.label };
    return { mismatched: opNorm.key !== userNorm.key, userLabel: userNorm.label, opLabel: opNorm.label };
  };

  const fetchData = async () => {
    const session = hydrateOperatorSession();
    if (!session?.id) return;

    const { data: opData } = await supabaseService.getDocument('sub_admins', String(session.id));
    if (opData) setOperator(opData);

    const constraints = buildOrderConstraints(mode, statusFilter);
    const data = await supabaseService.getCollection('transactions', constraints);
    setOrders(data || []);
    setLoading(false);
  };

  const handleAccept = async () => {
    if (!selectedOrder || !operator) return;
    toast.loading('Claiming order...', { id: 'accept' });
    
    try {
      const res = await supabaseService.claimOrder(selectedOrder.id, operator.id);
      
      if (res.success) {
        toast.success('Order claimed successfully!', { id: 'accept' });
        const updatedOrder = { ...selectedOrder, status: 'accepted', assigned_sub_admin_id: operator.id };
        setSelectedOrder(updatedOrder);
        setOrders((prev: any[]) => prev.map(o => o.id === selectedOrder.id ? updatedOrder : o));
        setIsAcceptConfirmOpen(false);
        setIsStartConfirmOpen(true);
      } else {
        toast.error(res.message || 'Failed to claim order', { id: 'accept', duration: 6000 });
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

    toast.loading('Starting task...', { id: 'start' });
    
    try {
      await supabaseService.updateDocument('transactions', selectedOrder.id, {
        status: 'processing',
        updated_at: new Date().toISOString()
      });
      
      toast.success('Task started. Complete payment and upload proof.', { id: 'start' });
      setIsStartConfirmOpen(false);
      fetchData();
    } catch (error) {
      toast.error('Failed to start', { id: 'start' });
    }
  };

  const handleSendAdminPaymentRequest = async () => {
    if (!selectedOrder || !operator) return;
    if (!adminReqPassword.trim()) {
      toast.error('অনুগ্রহ করে আপনার পাসওয়ার্ড দিন');
      return;
    }
    setIsSendingAdminReq(true);
    try {
      const { data: freshOp } = await supabaseService.getDocument('sub_admins', String(operator.id));
      if (!freshOp?.password) {
        toast.error('অপারেটর অ্যাকাউন্ট পাওয়া যায়নি');
        setIsSendingAdminReq(false);
        return;
      }
      if (String(freshOp.status || '').toLowerCase() !== 'active') {
        toast.error('আপনার অ্যাকাউন্ট লক/সাসপেন্ড আছে। অ্যাডমিনের সাথে যোগাযোগ করুন।');
        setIsSendingAdminReq(false);
        return;
      }
      let isMatch = false;
      try {
        isMatch = await bcrypt.compare(adminReqPassword, freshOp.password);
      } catch {
        isMatch = false;
      }
      if (!isMatch) {
        toast.error('পাসওয়ার্ড ভুল হয়েছে!');
        setIsSendingAdminReq(false);
        return;
      }

      const rawInfo =
        selectedOrder.bankInfo ||
        selectedOrder.receiverInfo ||
        selectedOrder.bank_info ||
        selectedOrder.receiver_info ||
        null;
      const usdAmount = Number(selectedOrder.usd_amount || selectedOrder.usdAmount || 0) ||
        convertViaUsd(Number(selectedOrder.amount || 0), String(selectedOrder.currency || 'USD').toUpperCase(), 'USD', usdRates);

      const reqPayload: OperatorExchangePaymentRequest = {
        txId: selectedOrder.id,
        orderType: String(selectedOrder.type || mode),
        operatorId: String(operator.id),
        operatorUsername: freshOp.username || operator.username || 'operator',
        operatorName: freshOp.fullName || freshOp.full_name || operator.fullName || '',
        userUid: String(selectedOrder.uid || selectedOrder.user_id || ''),
        userName: selectedOrder.userName || selectedOrder.user_name || 'Customer',
        amount: Number(selectedOrder.amount || 0),
        currency: String(selectedOrder.currency || 'USD').toUpperCase(),
        usdAmount: Number(usdAmount.toFixed(4)),
        targetAmount: Number(selectedOrder.targetAmount || selectedOrder.target_amount || 0) || undefined,
        targetCurrency: selectedOrder.targetCurrency || selectedOrder.target_currency || undefined,
        receiverInfo: rawInfo,
        method: selectedOrder.method || rawInfo?.bankName || rawInfo?.bank_name || '',
        country: selectedOrder.country || rawInfo?.country || freshOp.currentCountry || freshOp.current_country || '',
        note: adminReqNote.trim() || undefined,
        status: 'requested',
        requestedAt: new Date().toISOString(),
      };

      const saved = await supabaseService.saveExchangePaymentRequest(selectedOrder.id, reqPayload);
      if (!saved) {
        toast.error('অ্যাডমিনের কাছে রিকোয়েস্ট পাঠাতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
        setIsSendingAdminReq(false);
        return;
      }

      setAdminPayRequests((prev) => ({ ...prev, [selectedOrder.id]: reqPayload }));

      try {
        await supabaseService.addDocument('notifications', {
          uid: 'admin',
          title: 'Admin Payment Requested (Exchange)',
          message: `Operator @${reqPayload.operatorUsername} requested payment from Admin for Exchange #${String(selectedOrder.id).slice(0, 8)} (${reqPayload.amount} ${reqPayload.currency} ≈ ${reqPayload.usdAmount.toFixed(2)} TC).`,
          type: 'transaction',
          tx_id: selectedOrder.id,
          read: false,
          created_at: new Date().toISOString(),
        });
      } catch (notifErr) {
        console.warn('Admin notification insert warning:', notifErr);
      }

      toast.success('সফলভাবে অ্যাডমিনের কাছে পেমেন্ট রিকোয়েস্ট পাঠানো হয়েছে! অ্যাডমিন পেমেন্ট প্রুফ দিলে এখানেই দেখতে পাবেন।', { duration: 6000 });
      setAdminReqPassword('');
      setAdminReqNote('');
      setIsAdminReqModalOpen(false);
      // Sync fresh map in background
      supabaseService.getExchangePaymentRequests().then(({ map }) => {
        if (map && typeof map === 'object') setAdminPayRequests(map);
      });
    } catch (err: any) {
      console.error('Admin payment request error:', err);
      toast.error(err?.message || 'রিকোয়েস্ট পাঠাতে সমস্যা হয়েছে');
    } finally {
      setIsSendingAdminReq(false);
    }
  };

  const handleMarkAsPaid = async () => {
    const existingAdminReq = selectedOrder ? adminPayRequests[selectedOrder.id] : undefined;
    const reuseAdminProof = !proofFile && existingAdminReq?.status === 'paid' && Boolean(existingAdminReq.adminProofUrl);

    if (!selectedOrder || !operator || (!proofFile && !reuseAdminProof)) {
      toast.error('Please upload a payment proof screenshot');
      return;
    }

    // Verify ownership before marking as paid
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
    toast.loading('Uploading proof and marking as paid...', { id: 'paid' });
    
    try {
      const proofUrl = reuseAdminProof
        ? existingAdminReq!.adminProofUrl!
        : await supabaseService.uploadFile(proofFile!);
      
      const res = await supabaseService.updateDocument('transactions', selectedOrder.id, {
        status: 'waiting_confirmation',
        admin_proof: proofUrl,
        sub_admin_action: 'mark_as_paid',
        sub_admin_actioned_at: new Date().toISOString(),
        assigned_sub_admin_id: operator.id,
        paid_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });

      if (!res.success) {
        setIsSubmitting(false);
        return; // supabaseService already showed a toast error
      }

      await supabaseService.addDocument('sub_admin_logs', {
        sub_admin_id: operator.id,
        action_type: mode,
        order_id: selectedOrder.id,
        user_id: selectedOrder.uid,
        amount: selectedOrder.amount,
        status: 'mark_as_paid',
        timestamp: new Date().toISOString()
      });

      toast.success('Funds marked as paid. Waiting for finality.', { id: 'paid' });
      setProofFile(null);
      setIsPaidConfirmOpen(false);
      fetchData();
    } catch (error) {
      toast.error('Failed to mark as paid', { id: 'paid' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!rejectionReason || !operator || !selectedOrder) {
      toast.error('Reason required');
      return;
    }
    toast.loading('Rejecting...', { id: 'reject' });
    
    try {
      // 1. Release Locked Balance
      const tx = selectedOrder;
      const amount = tx.amount || 0;
      const totalToDeduct = tx.total_to_deduct || tx.totalToDeduct || amount;
      const needsRefund = tx.type === 'withdraw' || tx.type === 'exchange' || tx.type === 'recharge' || tx.type === 'cash_out';

      if (needsRefund) {
        // Release locked balance back to available
        await supabaseService.updateWalletBalance(tx.uid, tx.currency, 0, -totalToDeduct);
      }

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
        action_type: mode,
        order_id: selectedOrder.id,
        user_id: selectedOrder.uid,
        amount: selectedOrder.amount,
        status: 'rejected',
        note: rejectionReason,
        timestamp: new Date().toISOString()
      });
      
      toast.success('Order rejected', { id: 'reject' });
      setIsRejectModalOpen(false);
      fetchData();
    } catch (error) {
      toast.error('Failed to reject', { id: 'reject' });
    }
  };

  return (
    <div className="space-y-8 pb-20">
      <div>
        <h1 className="text-2xl sm:text-3xl font-display font-black tracking-tight text-white capitalize">{mode} Requests</h1>
        <p className="text-slate-500 mt-1 font-medium text-[10px] sm:text-sm uppercase tracking-widest">Verify and process transfers</p>
        {(mode === 'withdraw' || mode === 'exchange') && (
          <div className="mt-3 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-bold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              ব্যালেন্স ছাড়াই {mode === 'withdraw' ? 'Withdraw' : 'Exchange'} অর্ডার নেওয়া যাবে (কমপ্লিট হলে আপনার TC ওয়ালেটে যুক্ত হবে)। তবে ইউজার ও আপনার দেশ একই হতে হবে এবং অ্যাক্সেপ্ট করার ১৫ মিনিটের মধ্যে কমপ্লিট না করলে অর্ডার অটো-রিলিজ হয়ে অন্য অপারেটরের কাছে চলে যাবে।
            </span>
          </div>
        )}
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

      <div className="bg-[#161b22] border border-white/5 rounded-[2.5rem] overflow-hidden">
        {/* Desktop Table */}
        <div className="hidden lg:block overflow-x-auto min-h-[400px] scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
          <table className="w-full text-left min-w-[1000px]">
            <thead>
              <tr className="border-b border-white/5">
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Order ID</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">User & Source</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Bank/Dest Details</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Amount</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap text-green-500">Comm.</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Status</th>
                <th className="px-6 py-5 text-[10px] font-bold text-slate-500 uppercase tracking-widest text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {orders
                .filter(o => {
                  if (statusFilter === 'pending') {
                    return o.status === 'pending' || o.status === 'accepted' || o.status === 'processing' || o.status === 'waiting_confirmation' || o.status === 'mark_as_paid';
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
                .map((order) => (
                <tr key={order.id} className="hover:bg-white/[0.02] transition-colors">
                  <td className="px-6 py-5">
                    <span className="text-blue-400 font-bold font-mono tracking-tight text-xs">#{order.id.slice(0, 8)}</span>
                  </td>
                  <td className="px-6 py-5">
                    <div className="flex flex-col">
                      <span className="font-bold text-sm tracking-tight text-white">{order.userName}</span>
                      <span className="text-[10px] font-bold text-slate-500 flex items-center gap-1 mt-1">
                        <Calendar className="w-3 h-3" />
                         {new Date(order.timestamp).toLocaleDateString()}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <div className="text-xs space-y-1">
                        {(() => {
                          const info = (order.bankInfo && (order.bankInfo.bankName || order.bankInfo.accountNumber || order.bankInfo.accountName)) ? order.bankInfo : 
                                       (order.receiverInfo && (order.receiverInfo.name || order.receiverInfo.bankName || order.receiverInfo.accountNumber)) ? order.receiverInfo :
                                       (order.bank_info && (order.bank_info.bank_name || order.bank_info.account_number || order.bank_info.account_name)) ? order.bank_info :
                                       (order.receiver_info && (order.receiver_info.name || order.receiver_info.bank_name || order.receiver_info.account_number)) ? order.receiver_info :
                                       order;

                          const name = info.name || info.accountName || info.withdrawal_account_name || info.account_name || '';
                          const bank = info.bankName || info.bank_name || info.method || info.accountType || order.account_type || order.accountType;
                          const number = info.accountNumber || info.account_number || info.number || info.account || info.withdrawal_account_number;

                          if (!name && !bank && !number) {
                            return <p className="text-slate-500 italic">No details found</p>;
                          }
                          
                          return (
                            <div className="space-y-1">
                              <p className="font-bold text-slate-200">{name || 'N/A'}</p>
                              <p className="text-slate-400">Bank: {bank || 'N/A'}</p>
                              <p className="text-white font-mono">{number || 'N/A'}</p>
                              {info.branch && <p className="text-slate-500 italic text-[10px]">Branch: {info.branch}</p>}
                              {(info.qrCode || info.qr_code) && (
                                <button 
                                  onClick={() => { setSelectedOrder({ ...order, proofUrl: info.qrCode || info.qr_code }); setIsDocModalOpen(true); }}
                                  className="text-blue-500 text-[10px] font-bold mt-1"
                                >
                                  View Receiver QR
                                </button>
                              )}
                            </div>
                          );
                        })()}
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <div className="flex flex-col">
                      <span className="font-black text-white text-lg">
                        {formatCurrencyAmount(order.amount, order.currency || 'USD')} {order.currency || ''}
                      </span>
                      <span className="text-[11px] font-bold text-amber-400 tabular-nums">
                        = {formatOrderTcValue(order, usdRates)}
                      </span>
                      {mode === 'exchange' && (
                        <span className="text-xs font-bold text-blue-400">
                           → {formatCurrencyAmount(order.targetAmount || order.target_amount, order.targetCurrency || order.target_currency || 'USD')} {order.targetCurrency || order.target_currency}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <div className="flex flex-col">
                      {order.commission_amount || order.commissionAmount ? (
                        <span className="text-green-500 font-bold text-xs">
                          {formatCurrencyAmount(
                            convertViaUsd(
                              Number(order.commission_amount || order.commissionAmount || 0),
                              String(order.commission_currency || order.commissionCurrency || operator?.balanceType || operator?.balance_type || 'USD').toUpperCase(),
                              'USD',
                              usdRates
                            ),
                            'USD'
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-500 text-[10px]">-</span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <Badge className={cn(
                      "rounded-lg px-2 py-0.5 text-[10px] uppercase font-bold",
                      (order.status === 'pending' && !order.assigned_sub_admin_id) && "bg-yellow-500/10 text-yellow-500",
                      (order.status === 'pending' && order.assigned_sub_admin_id) && "bg-orange-500/10 text-orange-500",
                      order.status === 'accepted' && "bg-blue-500/10 text-blue-500",
                      order.status === 'processing' && "bg-indigo-500/10 text-indigo-500",
                      (order.status === 'waiting_confirmation' || order.status === 'mark_as_paid') && "bg-purple-500/10 text-purple-500",
                      order.status === 'completed' && "bg-green-500/10 text-green-500",
                      order.status === 'disputed' && "bg-red-500/10 text-red-500"
                    )}>
                      {(order.status === 'waiting_confirmation' || order.status === 'mark_as_paid') ? 'WAITING USER' : 
                       (order.status === 'pending' && order.assigned_sub_admin_id) ? 'ASSIGNED' :
                       order.status === 'accepted' ? 'CLAIMED' :
                       order.status?.toUpperCase()}
                    </Badge>
                  </td>
                  <td className="px-6 py-5 text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                       {order.status === 'pending' && !(order.assigned_sub_admin_id || order.assignedSubAdminId) && (() => {
                         const cm = getOrderCountryMismatch(order);
                         return (
                           <>
                             {cm.mismatched && (
                               <span className="px-2 py-1 rounded-lg bg-red-500/10 border border-red-500/25 text-red-400 text-[10px] font-bold self-center">
                                 🌍 {cm.userLabel} ≠ {cm.opLabel}
                               </span>
                             )}
                             <Button
                               onClick={() => { setSelectedOrder(order); setIsAcceptConfirmOpen(true); }}
                               disabled={cm.mismatched}
                               title={cm.mismatched ? `Country mismatch: ${cm.userLabel} vs ${cm.opLabel}` : 'Accept order'}
                               className="h-9 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-xl text-xs font-bold"
                             >
                               Accept
                             </Button>
                             <Button onClick={() => { setSelectedOrder(order); setIsRejectModalOpen(true); }} variant="dark" className="h-9 px-4 bg-red-600/10 text-red-500 hover:bg-red-600/20 rounded-xl text-xs font-bold ring-1 ring-red-500/20 shadow-lg shadow-red-600/5">Reject</Button>
                           </>
                         );
                       })()}
                       {order.status === 'pending' && (order.assigned_sub_admin_id === operator?.id || order.assignedSubAdminId === operator?.id) && (
                         <>
                           <Button onClick={() => { setSelectedOrder(order); setIsAcceptConfirmOpen(true); }} className="h-9 px-4 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold">Confirm Claim</Button>
                           <Button onClick={() => { setSelectedOrder(order); setIsRejectModalOpen(true); }} variant="dark" className="h-9 px-4 bg-red-600/10 text-red-500 hover:bg-red-600/20 rounded-xl text-xs font-bold ring-1 ring-red-500/20 shadow-lg shadow-red-600/5">Reject</Button>
                         </>
                       )}
                       {order.status === 'accepted' && (
                          <Button onClick={() => { setSelectedOrder(order); setIsStartConfirmOpen(true); }} className="h-9 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-xl shadow-indigo-600/20">Start Processing</Button>
                       )}
                       {order.status === 'processing' && (
                         <Button onClick={() => { setSelectedOrder(order); setProofFile(null); setIsPaidConfirmOpen(true); }} className="h-9 px-4 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white rounded-xl text-xs font-bold shadow-xl shadow-blue-600/20">Mark as Paid</Button>
                       )}
                       {mode === 'exchange' && (order.status === 'accepted' || order.status === 'processing') && (() => {
                         const req = adminPayRequests[order.id];
                         if (req?.status === 'paid') {
                           return (
                             <Button
                               type="button"
                               onClick={() => { setAdminProofViewerSrc(req.adminProofUrl || null); setIsAdminProofViewerOpen(true); }}
                               className="h-9 px-3 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 rounded-xl text-[10px] font-bold flex items-center gap-1"
                             >
                               <ShieldCheck className="w-3.5 h-3.5" /> Admin Paid (Proof)
                             </Button>
                           );
                         }
                         if (req?.status === 'requested') {
                           return (
                             <span className="h-9 px-3 inline-flex items-center gap-1 bg-amber-500/15 border border-amber-500/30 text-amber-300 rounded-xl text-[10px] font-bold">
                               <Clock className="w-3 h-3" /> Admin Pending
                             </span>
                           );
                         }
                         return (
                           <Button
                             type="button"
                             onClick={() => {
                               setSelectedOrder(order);
                               setAdminReqPassword('');
                               setAdminReqNote('');
                               setIsAdminReqModalOpen(true);
                             }}
                             className="h-9 px-3 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 rounded-xl text-[10px] font-bold flex items-center gap-1"
                           >
                             <ShieldCheck className="w-3.5 h-3.5" /> Admin Payment Request
                           </Button>
                         );
                       })()}
                       {(order.status === 'accepted' || order.status === 'processing' || order.status === 'mark_as_paid' || order.status === 'waiting_confirmation') && (
                          <Button 
                            onClick={() => navigate(`/operator/appeal/${order.id}`)}
                            variant="ghost"
                            className="h-9 w-9 p-0 bg-blue-500/10 text-blue-500 border border-blue-500/20 hover:bg-blue-500 hover:text-white rounded-xl transition-all ml-1"
                            title="Message Client"
                          >
                            <MessageSquare className="w-4 h-4" />
                          </Button>
                       )}
                       {(order.status === 'mark_as_paid' || order.status === 'waiting_confirmation') && (
                         <span className="text-[10px] font-bold text-slate-500 italic uppercase">Awaiting Confirm</span>
                       )}
                       {order.status === 'completed' && (
                         <CheckCircle2 className="w-5 h-5 text-purple-500" />
                       )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile View */}
        <div className="lg:hidden space-y-4 p-4">
          {orders
            .filter(o => {
              if (statusFilter === 'pending') {
                return o.status === 'pending' || o.status === 'accepted' || o.status === 'processing' || o.status === 'waiting_confirmation' || o.status === 'mark_as_paid';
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
            .map((order) => (
            <Card key={order.id} className="bg-white/5 border-white/5 rounded-2xl overflow-hidden shadow-xl">
              <CardContent className="p-5 space-y-4">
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
                    order.status === 'completed' && "bg-green-500/10 text-green-500",
                    order.status === 'disputed' && "bg-red-500/10 text-red-500"
                  )}>
                    {(order.status === 'waiting_confirmation' || order.status === 'mark_as_paid') ? 'WAITING USER' : 
                     (order.status === 'pending' && order.assigned_sub_admin_id) ? 'ASSIGNED' :
                     order.status === 'accepted' ? 'CLAIMED' :
                     order.status?.toUpperCase()}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-4 pt-3 border-t border-white/5">
                  <div className="space-y-3">
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Amount</p>
                      <p className="font-black text-white text-base">{formatCurrencyAmount(order.amount, order.currency || 'USD')} {order.currency || ''}</p>
                      <p className="text-[11px] font-bold text-amber-400 tabular-nums">= {formatOrderTcValue(order, usdRates)}</p>
                      {(order.commission_amount || order.commissionAmount) && (
                        <p className="text-[10px] text-green-500 font-bold mt-1">
                          Comm: {formatCurrencyAmount(
                            convertViaUsd(
                              Number(order.commission_amount || order.commissionAmount || 0),
                              String(order.commission_currency || order.commissionCurrency || operator?.balanceType || operator?.balance_type || 'USD').toUpperCase(),
                              'USD',
                              usdRates
                            ),
                            'USD'
                          )}
                        </p>
                      )}
                      {mode === 'exchange' && (
                        <p className="text-[10px] text-blue-400 font-bold mt-1">
                          → {formatCurrencyAmount(order.targetAmount || order.target_amount || 0, order.targetCurrency || order.target_currency || 'USD')} {order.targetCurrency || order.target_currency}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Transaction ID</p>
                      <p className="text-[10px] font-mono text-slate-400">{order.transactionId || order.txId || 'N/A'}</p>
                    </div>
                  </div>
                  <div className="overflow-hidden space-y-3">
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Receiver</p>
                      {(() => {
                        const info = (order.bankInfo && (order.bankInfo.bankName || order.bankInfo.accountNumber || order.bankInfo.accountName)) ? order.bankInfo : 
                                     (order.receiverInfo && (order.receiverInfo.name || order.receiverInfo.bankName || order.receiverInfo.accountNumber)) ? order.receiverInfo :
                                     (order.bank_info && (order.bank_info.bank_name || order.bank_info.account_number || order.bank_info.account_name)) ? order.bank_info :
                                     (order.receiver_info && (order.receiver_info.name || order.receiver_info.bank_name || order.receiver_info.account_number)) ? order.receiver_info :
                                     order;

                        const name = info.name || info.accountName || info.withdrawal_account_name || info.account_name;
                        const bank = info.bankName || info.bank_name || info.method || info.accountType || order.account_type || order.accountType;
                        const number = info.accountNumber || info.account_number || info.number || info.account || info.withdrawal_account_number;

                        if (!name && !bank && !number) {
                          return <p className="text-[10px] text-slate-500 italic">No details</p>;
                        }
                        
                        return (
                          <>
                            <p className="text-xs font-bold text-slate-200 truncate">{name || 'N/A'}</p>
                            <p className="text-[10px] text-slate-500 truncate">{bank || 'N/A'}</p>
                            <p className="text-[10px] font-mono text-blue-400 mt-1">{number || 'N/A'}</p>
                          </>
                        );
                      })()}
                    </div>
                    {(order.userProof || order.proofUrl || order.docUrl || (order.receiverInfo?.qrCode) || order.receiver_info?.qrCode || (order.bankInfo?.qrCode)) && (
                      <button 
                        onClick={(e) => { 
                          e.stopPropagation();
                          setSelectedOrder({ ...order, proofUrl: order.userProof || order.proofUrl || order.docUrl || (order.receiverInfo?.qrCode) || order.receiver_info?.qrCode || (order.bankInfo?.qrCode) }); 
                          setIsDocModalOpen(true); 
                        }}
                        className="flex items-center gap-2 text-blue-500 text-[10px] font-bold mt-1 bg-blue-500/10 px-3 py-1.5 rounded-lg border border-blue-500/20 active:scale-95 transition-all"
                      >
                         <Eye className="w-3 h-3" />
                         VIEW USER PROOF/QR
                      </button>
                    )}
                    {order.senderInfo && (
                      <div>
                        <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Sender Info</p>
                        <p className="text-[10px] text-slate-400 truncate">{order.senderInfo.name} ({order.senderInfo.method})</p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex gap-2 pt-3 border-t border-white/5">
                  {(order.status === 'pending' || order.status === 'accepted' || order.status === 'processing') && (
                    <>
                      {order.status === 'pending' && !(order.assigned_sub_admin_id || order.assignedSubAdminId) && (() => {
                        const cm = getOrderCountryMismatch(order);
                        return (
                          <div className="w-full space-y-2">
                            {cm.mismatched && (
                              <div className="px-3 py-1.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-[10px] font-bold text-center">
                                🌍 দেশ মিলেনি: ইউজার ({cm.userLabel}) ≠ আপনার দেশ ({cm.opLabel})
                              </div>
                            )}
                            <div className="flex gap-2">
                              <Button
                                onClick={() => { setSelectedOrder(order); setIsAcceptConfirmOpen(true); }}
                                disabled={cm.mismatched}
                                className="flex-1 h-11 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-xl text-xs font-bold"
                              >
                                Accept
                              </Button>
                              <Button onClick={() => { setSelectedOrder(order); setIsRejectModalOpen(true); }} className="flex-1 h-11 bg-red-600/10 text-red-500 hover:bg-red-600/20 rounded-xl text-xs font-bold ring-1 ring-red-500/20">Reject</Button>
                            </div>
                          </div>
                        );
                      })()}
                      {order.status === 'pending' && (order.assigned_sub_admin_id === operator?.id || order.assignedSubAdminId === operator?.id) && (
                        <>
                          <Button onClick={() => { setSelectedOrder(order); setIsAcceptConfirmOpen(true); }} className="flex-1 h-11 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold">Confirm Claim</Button>
                          <Button onClick={() => { setSelectedOrder(order); setIsRejectModalOpen(true); }} className="flex-1 h-11 bg-red-600/10 text-red-500 hover:bg-red-600/20 rounded-xl text-xs font-bold ring-1 ring-red-500/20">Reject</Button>
                        </>
                      )}
                      {order.status === 'accepted' && (
                        <div className="w-full space-y-2">
                          <Button onClick={() => { setSelectedOrder(order); setIsStartConfirmOpen(true); }} className="w-full h-11 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-xl shadow-indigo-600/20 font-black tracking-widest uppercase">Start Processing</Button>
                          {mode === 'exchange' && (() => {
                            const req = adminPayRequests[order.id];
                            if (req?.status === 'paid') {
                              return (
                                <Button
                                  type="button"
                                  onClick={() => { setAdminProofViewerSrc(req.adminProofUrl || null); setIsAdminProofViewerOpen(true); }}
                                  className="w-full h-10 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5"
                                >
                                  <ShieldCheck className="w-4 h-4" /> Admin Paid — View Proof
                                </Button>
                              );
                            }
                            if (req?.status === 'requested') {
                              return (
                                <div className="w-full h-10 bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5" /> Admin Payment Request Pending
                                </div>
                              );
                            }
                            return (
                              <Button
                                type="button"
                                onClick={() => {
                                  setSelectedOrder(order);
                                  setAdminReqPassword('');
                                  setAdminReqNote('');
                                  setIsAdminReqModalOpen(true);
                                }}
                                className="w-full h-10 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5"
                              >
                                <ShieldCheck className="w-4 h-4" /> Admin Requested for Payment (Optional)
                              </Button>
                            );
                          })()}
                        </div>
                      )}
                      {order.status === 'processing' && (
                        <div className="w-full space-y-2">
                          <Button onClick={() => { setSelectedOrder(order); setProofFile(null); setIsPaidConfirmOpen(true); }} className="w-full h-11 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white rounded-xl text-xs font-bold shadow-xl shadow-blue-600/20 font-black tracking-widest uppercase">Mark as Paid</Button>
                          {mode === 'exchange' && (() => {
                            const req = adminPayRequests[order.id];
                            if (req?.status === 'paid') {
                              return (
                                <Button
                                  type="button"
                                  onClick={() => { setAdminProofViewerSrc(req.adminProofUrl || null); setIsAdminProofViewerOpen(true); }}
                                  className="w-full h-10 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5"
                                >
                                  <ShieldCheck className="w-4 h-4" /> Admin Paid — View Proof
                                </Button>
                              );
                            }
                            if (req?.status === 'requested') {
                              return (
                                <div className="w-full h-10 bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5" /> Admin Payment Request Pending
                                </div>
                              );
                            }
                            return (
                              <Button
                                type="button"
                                onClick={() => {
                                  setSelectedOrder(order);
                                  setAdminReqPassword('');
                                  setAdminReqNote('');
                                  setIsAdminReqModalOpen(true);
                                }}
                                className="w-full h-10 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5"
                              >
                                <ShieldCheck className="w-4 h-4" /> Admin Requested for Payment (Optional)
                              </Button>
                            );
                          })()}
                        </div>
                      )}
                    </>
                  )}
                  {(order.status === 'accepted' || order.status === 'processing' || order.status === 'mark_as_paid' || order.status === 'waiting_confirmation') && (
                    <Button 
                      onClick={() => navigate(`/operator/appeal/${order.id}`)}
                      className="w-full h-11 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold shadow-xl shadow-blue-600/20 flex gap-2 items-center justify-center"
                    >
                      <MessageSquare className="w-4 h-4" />
                      MESSAGE CLIENT
                    </Button>
                  )}
                  {(order.status === 'mark_as_paid' || order.status === 'waiting_confirmation') && (
                    <div className="w-full h-11 flex items-center justify-center bg-white/5 rounded-xl border border-white/5">
                      <span className="text-[10px] font-bold text-slate-500 italic uppercase tracking-widest">Awaiting Confirmation</span>
                    </div>
                  )}
                  {order.status === 'completed' && (
                    <div className="w-full h-11 flex items-center justify-center gap-2 text-green-500">
                      <CheckCircle2 className="w-4 h-4" />
                      <span className="text-[10px] font-bold uppercase tracking-widest">Completed</span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

       {/* Doc Viewer */}
      <Dialog open={isDocModalOpen} onOpenChange={setIsDocModalOpen}>
        <DialogContent className="max-w-xl bg-slate-900 border-slate-800 text-white p-0 rounded-[2.5rem] overflow-hidden">
           <div className="p-6 border-b border-white/5 flex items-center justify-between">
              <h2 className="text-xl font-bold font-display tracking-tight">Bank/Personal Document</h2>
              <Button variant="ghost" onClick={() => setIsDocModalOpen(false)}>Close</Button>
           </div>
           <div className="p-4 bg-black/50 aspect-[4/3] flex items-center justify-center">
              <img 
                src={selectedOrder?.proofUrl || selectedOrder?.docUrl || (selectedOrder?.receiverInfo?.qrCode) || selectedOrder?.receiver_info?.qrCode} 
                alt="Document" 
                className="max-h-full rounded-xl object-contain shadow-2xl" 
                referrerPolicy="no-referrer"
              />
           </div>
        </DialogContent>
      </Dialog>

      {/* Accept Confirm */}
      <Dialog open={isAcceptConfirmOpen} onOpenChange={setIsAcceptConfirmOpen}>
        <DialogContent className="max-w-sm bg-slate-900 border-slate-800 text-white rounded-[2rem] p-6 max-h-[90vh] overflow-y-auto">
           <div className="text-center py-4">
              <div className="w-16 h-16 bg-blue-600/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
                 <Check className="w-8 h-8 text-blue-500" />
              </div>
              <h2 className="text-2xl font-display font-black tracking-tight">Accept Request?</h2>
              <p className="text-slate-500 text-sm mt-2 px-4 italic leading-relaxed font-medium capitalize">You are about to start processing this {mode} request. Ensure the user's details look valid.</p>
           </div>
           <div className="flex flex-col gap-2.5 w-full mt-2">
              <Button onClick={handleAccept} className="w-full h-12 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold shadow-xl shadow-blue-600/20">Yes, Accept Order</Button>
              <Button variant="ghost" onClick={() => setIsAcceptConfirmOpen(false)} className="w-full h-11 rounded-xl text-slate-400 hover:text-white hover:bg-white/5">Cancel</Button>
           </div>
        </DialogContent>
      </Dialog>

      {/* Start Confirm */}
      <Dialog open={isStartConfirmOpen} onOpenChange={setIsStartConfirmOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white rounded-[2rem] p-0 overflow-hidden max-h-[90vh] overflow-y-auto">
           <div className="text-center py-6">
              <div className="w-16 h-16 bg-indigo-600/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
                 <Clock className="w-8 h-8 text-indigo-500" />
              </div>
              <h2 className="text-2xl font-display font-black tracking-tight">Start Transaction?</h2>
              <p className="text-slate-500 text-xs mt-2 px-6 italic leading-relaxed font-medium">You are moving this to processing state. This confirms you are currently sending the funds to the user.</p>

              <div className="mt-6 px-6 space-y-4 text-left">
                <div className="p-4 bg-white/5 rounded-2xl border border-white/5 space-y-3">
                  <div className="flex justify-between items-center group">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Amount to Pay</span>
                    <div className="text-right">
                      <span className="text-lg font-black text-white block">{formatCurrencyAmount(selectedOrder?.amount, selectedOrder?.currency || 'USD')} {selectedOrder?.currency || ''}</span>
                      {selectedOrder && (
                        <span className="text-[11px] font-bold text-amber-400 tabular-nums">= {formatOrderTcValue(selectedOrder, usdRates)}</span>
                      )}
                    </div>
                  </div>
                  {selectedOrder && (() => {
                    const info = (selectedOrder?.bankInfo && (selectedOrder.bankInfo.bankName || selectedOrder.bankInfo.accountNumber || selectedOrder.bankInfo.accountName)) ? selectedOrder.bankInfo : 
                                 (selectedOrder?.receiverInfo && (selectedOrder.receiverInfo.name || selectedOrder.receiverInfo.bankName || selectedOrder.receiverInfo.accountNumber)) ? selectedOrder.receiverInfo :
                                 (selectedOrder?.bank_info && (selectedOrder.bank_info.bank_name || selectedOrder.bank_info.account_number || selectedOrder.bank_info.account_name)) ? selectedOrder.bank_info :
                                 (selectedOrder?.receiver_info && (selectedOrder.receiver_info.name || selectedOrder.receiver_info.bank_name || selectedOrder.receiver_info.account_number)) ? selectedOrder.receiver_info :
                                 selectedOrder;

                    const name = info?.name || info?.accountName || info?.withdrawal_account_name || info?.account_name;
                    const bank = info?.bankName || info?.bank_name || info?.method || info?.accountType || selectedOrder?.account_type || selectedOrder?.accountType;
                    const number = info?.accountNumber || info?.account_number || info?.number || info?.account || info?.withdrawal_account_number;

                    if (!name && !bank && !number) return null;
                    
                    return (
                      <div className="pt-3 border-t border-white/5">
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Receiver Details</p>
                        <div className="p-3 bg-black/40 rounded-xl space-y-1">
                          <p className="text-xs font-bold text-white flex justify-between"><span>Method:</span> <span className="text-blue-400 capitalize">{bank || 'N/A'}</span></p>
                          <p className="text-xs font-bold text-white flex justify-between"><span>Number:</span> <span className="text-blue-400 font-mono">{number || 'N/A'}</span></p>
                          <p className="text-xs font-bold text-white flex justify-between"><span>Name:</span> <span className="text-blue-400">{name || 'N/A'}</span></p>
                        </div>
                      </div>
                    );
                  })()}
                  {(selectedOrder?.userProof || selectedOrder?.proofUrl || selectedOrder?.docUrl || (selectedOrder?.receiverInfo?.qrCode) || selectedOrder?.receiver_info?.qrCode || (selectedOrder?.bankInfo?.qrCode)) && (
                    <div className="pt-3">
                       <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Reference Image / QR</p>
                       <div className="relative group overflow-hidden rounded-xl bg-black border border-white/5">
                          <img 
                            src={selectedOrder?.userProof || selectedOrder?.proofUrl || selectedOrder?.docUrl || (selectedOrder?.receiverInfo?.qrCode) || selectedOrder?.receiver_info?.qrCode || (selectedOrder?.bankInfo?.qrCode)} 
                            alt="Proof/QR" 
                            className="w-full h-32 object-contain group-hover:scale-110 transition-transform duration-500"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-[2px]">
                             <Button size="xs" variant="ghost" className="text-[10px] font-black text-white uppercase" onClick={() => { setIsStartConfirmOpen(false); setIsDocModalOpen(true); }}>Click to Zoom</Button>
                          </div>
                       </div>
                    </div>
                  )}
                </div>
              </div>
           </div>
           <div className="flex flex-col gap-2.5 w-full p-6 pt-4 bg-indigo-600/5 border-t border-white/5">
              <Button onClick={handleStartProcessing} className="w-full h-12 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold shadow-xl shadow-indigo-600/20">Yes, Start Now</Button>
              <Button variant="ghost" onClick={() => setIsStartConfirmOpen(false)} className="w-full h-11 rounded-xl text-slate-400 hover:text-white hover:bg-white/5">Cancel</Button>
           </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isPaidConfirmOpen} onOpenChange={setIsPaidConfirmOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white rounded-[2.5rem] p-6 sm:p-8 max-h-[90vh] overflow-y-auto">
           <div className="text-center">
              <div className="w-16 h-16 bg-gradient-to-r from-blue-600 to-cyan-500 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-xl shadow-blue-600/20">
                 <CreditCard className="w-8 h-8 text-white" />
              </div>
              <DialogTitle className="text-2xl font-display font-black tracking-tight tracking-tighter">Confirm Payment Sent</DialogTitle>
              
              <div className="space-y-4 mt-6">
                 <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                    <Label className="text-xs text-slate-400 text-left block">Upload Payment Receipt (Required)</Label>
                    <div 
                      className={cn(
                        "border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all",
                        proofFile ? "border-blue-500 bg-blue-500/5" : "border-white/10 hover:border-blue-500/50"
                      )}
                      onClick={() => document.getElementById('admin-proof-upload')?.click()}
                    >
                      <input 
                        id="admin-proof-upload"
                        type="file" 
                        className="hidden" 
                        accept="image/*"
                        onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                      />
                      {proofFile ? (
                        <div className="text-blue-400">
                          <CheckCircle2 className="w-8 h-8 mx-auto mb-2" />
                          <p className="text-xs font-bold">{proofFile.name}</p>
                        </div>
                      ) : (
                        <div className="text-slate-500">
                          <Upload className="w-8 h-8 mx-auto mb-2 opacity-50" />
                          <p className="text-xs font-bold">Click to upload transfer screenshot</p>
                        </div>
                      )}
                    </div>
                 </div>

                 <div className="p-4 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                    <div className="flex justify-between items-center text-sm">
                      <span className="text-slate-500 font-bold uppercase tracking-widest text-[10px]">Paying User:</span>
                      <div className="text-right">
                        <span className="text-white font-black block">{formatCurrencyAmount(selectedOrder?.amount, selectedOrder?.currency || 'USD')} {selectedOrder?.currency || ''}</span>
                        {selectedOrder && (
                          <span className="text-[11px] font-bold text-amber-400 tabular-nums">= {formatOrderTcValue(selectedOrder, usdRates)}</span>
                        )}
                      </div>
                    </div>
                 </div>
              </div>
              
              {selectedOrder && adminPayRequests[selectedOrder.id]?.status === 'paid' && (
                <div className="mt-4 p-4 bg-amber-500/10 border border-amber-500/25 rounded-2xl text-left space-y-1.5">
                  <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" /> Admin পেমেন্ট প্রুফ পাওয়া গেছে!
                  </p>
                  <p className="text-[11px] text-amber-100/90 leading-relaxed">
                    অর্ডার কমপ্লিট হলে এই অর্ডারের TC আপনার ব্যালেন্স থেকে <b>কাটা হবে (−)</b> এবং আপনার কমিশন <b>যুক্ত হবে (+)</b>। সর্বোচ্চ মাইনাস সীমা <b>{OPERATOR_MAX_MINUS_BALANCE_TC.toLocaleString()} TC</b> — এর বেশি হলে অ্যাকাউন্ট লক হবে। চাইলে নতুন স্ক্রিনশট না দিয়েও সরাসরি অ্যাডমিনের প্রুফ ব্যবহার করতে পারেন।
                  </p>
                </div>
              )}

              <div className="mt-6 p-4 bg-blue-500/10 border border-blue-500/20 rounded-2xl flex gap-3 text-left">
                 <AlertTriangle className="w-5 h-5 text-blue-500 shrink-0" />
                 <p className="text-[10px] text-blue-500 leading-tight font-bold uppercase italic">
                   The order status will change to "Waiting for Confirmation". User must click "Received" to complete the pool.
                 </p>
              </div>
           </div>
           <div className="flex flex-col gap-2.5 w-full mt-6">
              <Button 
                onClick={handleMarkAsPaid} 
                disabled={isSubmitting || (!proofFile && !(selectedOrder && adminPayRequests[selectedOrder.id]?.status === 'paid' && adminPayRequests[selectedOrder.id]?.adminProofUrl))}
                className="w-full h-14 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white rounded-2xl font-bold shadow-xl shadow-blue-600/30 text-base sm:text-lg"
              >
                {isSubmitting ? 'Uploading...' : (!proofFile && selectedOrder && adminPayRequests[selectedOrder.id]?.status === 'paid' ? 'Use Admin Proof & Mark Paid' : 'Confirm & Notify User')}
              </Button>
              <Button variant="ghost" onClick={() => setIsPaidConfirmOpen(false)} className="w-full h-11 rounded-xl text-slate-400 hover:text-white hover:bg-white/5">Cancel</Button>
           </div>
        </DialogContent>
      </Dialog>

      {/* Admin Payment Request Modal (Optional for Exchange) */}
      <Dialog open={isAdminReqModalOpen} onOpenChange={(open) => { if (!isSendingAdminReq) setIsAdminReqModalOpen(open); }}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white p-6 rounded-[2.5rem] shadow-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-amber-300">
              <ShieldCheck className="w-5 h-5" /> Admin Requested for Payment
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Order ID</span>
                <span className="font-mono font-bold text-white">#{String(selectedOrder?.id || '').slice(0, 8)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">User</span>
                <span className="font-bold text-white">{selectedOrder?.userName || 'Customer'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Amount</span>
                <span className="font-bold text-amber-300">
                  {selectedOrder ? `${formatCurrencyAmount(selectedOrder.amount, selectedOrder.currency || 'USD')} ${selectedOrder.currency || ''} (${formatOrderTcValue(selectedOrder, usdRates)})` : '-'}
                </span>
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200 leading-relaxed">
              অ্যাডমিন পেমেন্ট করলে অর্ডার কমপ্লিট হওয়ার পর এই অর্ডারের TC আপনার ব্যালেন্স থেকে <b>মাইনাস (−)</b> হবে এবং আপনার কমিশন <b>যুক্ত (+)</b> হবে। পরে রিফিল করে ব্যালেন্স প্লাস (+) করবেন। মাইনাস সীমা <b>{OPERATOR_MAX_MINUS_BALANCE_TC.toLocaleString()} TC</b> অতিক্রম করলে অ্যাকাউন্ট লক হবে।
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] uppercase tracking-widest text-slate-400">অ্যাডমিনের জন্য নোট (ঐচ্ছিক)</Label>
              <Input
                value={adminReqNote}
                onChange={(e) => setAdminReqNote(e.target.value)}
                placeholder="যেমন: এই নম্বরে পেমেন্ট করে প্রুফ দিন"
                className="h-11 bg-white/5 border-white/10 rounded-xl text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] uppercase tracking-widest text-slate-400 flex items-center gap-1">
                <Lock className="w-3 h-3" /> আপনার অপারেটর পাসওয়ার্ড
              </Label>
              <Input
                type="password"
                value={adminReqPassword}
                onChange={(e) => setAdminReqPassword(e.target.value)}
                placeholder="••••••••"
                className="h-12 bg-white/5 border-white/10 rounded-xl text-center font-bold tracking-widest"
              />
            </div>
          </div>
          <div className="flex flex-col gap-2.5 w-full mt-5">
            <Button
              type="button"
              onClick={handleSendAdminPaymentRequest}
              disabled={isSendingAdminReq || !adminReqPassword.trim()}
              className="w-full h-12 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl"
            >
              {isSendingAdminReq ? 'পাঠানো হচ্ছে...' : 'অ্যাডমিনকে রিকোয়েস্ট পাঠান'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setIsAdminReqModalOpen(false)} className="w-full h-11 rounded-xl text-slate-400 hover:text-white hover:bg-white/5">
              বাতিল
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ImageViewer
        isOpen={isAdminProofViewerOpen}
        onClose={() => setIsAdminProofViewerOpen(false)}
        src={adminProofViewerSrc}
      />

      {/* Pop-up Warning */}
      <AnimatePresence>
        {showWarning && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/90 backdrop-blur-xl"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 40 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 40 }}
              className="relative w-full max-w-2xl bg-slate-900 border border-yellow-500/30 rounded-[2.5rem] p-8 md:p-12 shadow-[0_0_50px_rgba(234,179,8,0.15)] overflow-hidden"
            >
              <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-yellow-500 via-orange-500 to-yellow-500 animate-pulse" />
              
              <div className="text-center">
                <div className="w-20 h-20 bg-yellow-500/10 rounded-3xl flex items-center justify-center mx-auto mb-8 animate-bounce">
                  <AlertTriangle className="w-10 h-10 text-yellow-500" />
                </div>
                
                <h2 className="text-2xl md:text-3xl font-black text-white mb-6 uppercase tracking-tight">
                  {t('warning')}
                </h2>
                
                <div className="bg-white/5 rounded-3xl p-6 md:p-8 border border-white/5 mb-8">
                  <p className="text-lg md:text-xl leading-relaxed text-slate-200 font-medium whitespace-pre-wrap text-left">
                    {t('operator_warning_message') || t('exchange_warning_message')}
                  </p>
                </div>

                <Button 
                  onClick={() => setShowWarning(false)}
                  className="w-full h-16 bg-yellow-500 hover:bg-yellow-400 text-black text-xl font-black rounded-2xl shadow-xl shadow-yellow-500/20 transition-all active:scale-95"
                >
                  {t('i_agree')}
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
