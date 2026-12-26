import React, { useState, useEffect } from 'react';
import { supabaseService, where, OperatorExchangePaymentRequest, OPERATOR_MAX_MINUS_BALANCE_TC } from '../../lib/supabaseService';
import { useTranslation } from 'react-i18next';
import { 
  RefreshCw, 
  Search, 
  ExternalLink, 
  CheckCircle2, 
  XCircle, 
  Building2, 
  User, 
  QrCode, 
  ArrowRight, 
  Eye, 
  Settings2, 
  Plus, 
  Trash2, 
  Save, 
  Globe,
  ShieldCheck,
  Upload,
  Clock
} from 'lucide-react';
import { TransactionDetailsModal } from '@/components/TransactionDetailsModal';
import { ImageViewer } from '@/components/ImageViewer';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ConfirmModal } from '@/components/ConfirmModal';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription 
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { useUsdRates } from '@/hooks/useUsdRates';
import { useAuth } from '@/hooks/useAuth';
import { DEFAULT_USD_RATES, formatCurrencyAmount, roundByCurrency } from '@/lib/currencyConfig';

export default function AdminExchange() {
  const { t } = useTranslation();
  const { user: authUser } = useAuth();
  const { usdRates, convert } = useUsdRates();
  const [requests, setRequests] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [rates, setRates] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState<any>(null);
  const [isRateSettingsOpen, setIsRateSettingsOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState<Record<string, boolean>>({});
  const [adminPayRequests, setAdminPayRequests] = useState<Record<string, OperatorExchangePaymentRequest>>({});
  const [selectedPayReq, setSelectedPayReq] = useState<OperatorExchangePaymentRequest | null>(null);
  const [adminProofFile, setAdminProofFile] = useState<File | null>(null);
  const [adminPayNote, setAdminPayNote] = useState('');
  const [isSendingProof, setIsSendingProof] = useState(false);
  const [viewerProofUrl, setViewerProofUrl] = useState<string | null>(null);
  const [isProofViewerOpen, setIsProofViewerOpen] = useState(false);

  useEffect(() => {
    const unsubTX = supabaseService.subscribeToCollection('transactions', [], (data) => {
      setRequests(data.filter((tx: any) => tx.type?.toLowerCase() === 'exchange'));
      setIsProcessing(prev => {
        const next = { ...prev };
        data.forEach((d: any) => delete next[d.id]);
        return next;
      });
    });
    const unsubUsers = supabaseService.subscribeToCollection('users', [], (data) => setUsers(data));
    const unsubRates = supabaseService.subscribeToCollection('rates', [], (data) => {
      console.log('[AdminExchange] Rates Subscription Update:', data);
      setRates(data);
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

    setLoading(false);
    return () => {
      unsubTX();
      unsubUsers();
      unsubRates();
      unsubAdminPayReqs();
    };
  }, []);

  const handleUpdateTieredRates = async (currency: string, accountType: string, tiers: any[]) => {
    try {
      const normalizedCurrency = currency.toUpperCase();
      const existingRate = rates.find(r => r.target?.toUpperCase() === normalizedCurrency);
      
      const updatedAccountTypes = { ...(existingRate?.accountTypes || existingRate?.account_types || {}) };
      updatedAccountTypes[accountType] = { tieredRates: tiers };

      const payload = {
        target: normalizedCurrency,
        account_types: updatedAccountTypes,
        updated_at: new Date().toISOString(),
        tiered_rates: tiers, 
        rate: tiers.length > 0 ? tiers[0].rate : 1
      };

      console.log('[AdminExchange] Saving rate payload:', payload);

      let success = false;
      if (existingRate?.id) {
        const { success: updateSuccess } = await supabaseService.updateDocument('rates', existingRate.id, payload);
        success = updateSuccess;
      } else {
        const docId = await supabaseService.addDocument('rates', {
          ...payload,
          base: 'USD'
        });
        success = !!docId;
      }

      if (success) {
        toast.success(`${accountType} (${normalizedCurrency}) rates updated successfully`, { id: 'rate-save' });
      } else {
        toast.error(`Database Error: Could not save ${accountType} rates.`, { id: 'rate-save' });
      }
    } catch (error: any) {
      console.error('Error updating rates:', error);
      toast.error(`Error: ${error.message || 'Failed to update rates'}`);
    }
  };

  const handleAcceptOrder = async (tx: any) => {
    setIsProcessing(prev => ({ ...prev, [tx.id]: true }));
    // Optimistic update
    setRequests(prev => prev.map(r => r.id === tx.id ? { ...r, status: 'accepted' } : r));
    
    try {
      await supabaseService.updateDocument('transactions', tx.id, { 
        status: 'accepted',
        updated_at: new Date().toISOString()
      });
      toast.success('Order received. User will be notified.');
    } catch (error) {
      toast.error('Failed to accept order');
      // Rollback
      setRequests(prev => prev.map(r => r.id === tx.id ? { ...r, status: 'pending' } : r));
    } finally {
      setIsProcessing(prev => {
        const next = { ...prev };
        delete next[tx.id];
        return next;
      });
    }
  };

  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [viewerSrc, setViewerSrc] = useState<string | null>(null);
  const [isViewerOpen, setIsViewerOpen] = useState(false);

  const handleStartProcessing = async (tx: any) => {
    setIsProcessing(prev => ({ ...prev, [tx.id]: true }));
    try {
      await supabaseService.updateDocument('transactions', tx.id, { 
        status: 'processing',
        updated_at: new Date().toISOString()
      });
      toast.success('Task started.');
    } catch (error) {
      toast.error('Failed to start task');
    } finally {
      setIsProcessing(prev => {
        const next = { ...prev };
        delete next[tx.id];
        return next;
      });
    }
  };

  const handleConfirmPaid = async (tx: any) => {
    setConfirmConfig({
      title: 'Confirm Payment',
      description: 'Are you sure you have sent the funds to the receiver? This will notify the user to confirm receipt. You can upload a receipt below.',
      showInput: true,
      onConfirm: async (data: any) => {
        try {
          const proofUrl = data?.proofUrl;
          if (!proofUrl) {
            toast.error('Payment proof is required');
            return;
          }
          setIsProcessing(prev => ({ ...prev, [tx.id]: true }));
          // Optimistic update
          setRequests(prev => prev.map(r => r.id === tx.id ? { ...r, status: 'paid', adminProof: proofUrl } : r));

          await supabaseService.updateDocument('transactions', tx.id, { 
            status: 'paid', 
            paid_at: new Date().toISOString(),
            admin_proof: proofUrl,
            updated_at: new Date().toISOString()
          });

          await supabaseService.addDocument('notifications', {
            uid: tx.uid,
            title: 'Payment Sent',
            message: `Admin has sent ${tx.target_amount || tx.targetAmount} ${tx.target_currency || tx.targetCurrency} to your receiver. Please check and confirm receipt.`,
            type: 'transaction',
            tx_id: tx.id,
            read: false,
            created_at: new Date().toISOString()
          });

          toast.success('User notified about payment');
        } catch (error) {
          toast.error('Operation failed');
        } finally {
          setIsProcessing(prev => {
            const next = { ...prev };
            delete next[tx.id];
            return next;
          });
          setIsConfirmOpen(false);
        }
      }
    });
    setIsConfirmOpen(true);
  };

  const handleReject = async (tx: any) => {
    setConfirmConfig({
      title: 'Reject Exchange',
      description: 'Are you sure you want to reject this exchange request? The funds will be refunded to the user.',
      variant: 'danger',
      onConfirm: async () => {
        try {
          // 1. Refund Locked Balance
          await supabaseService.updateWalletBalance(tx.uid, tx.currency, 0, -(Number(tx.total_to_deduct || tx.totalToDeduct || tx.amount)));

          // 2. Update status
          await supabaseService.updateDocument('transactions', tx.id, { 
            status: 'rejected', 
            updated_at: new Date().toISOString() 
          });

          // Optimistic update
          setRequests(prev => prev.map(r => r.id === tx.id ? { ...r, status: 'rejected' } : r));

          await supabaseService.addDocument('notifications', {
            uid: tx.uid,
            title: 'Exchange Rejected',
            message: `Your exchange request for ${tx.amount} ${tx.currency} has been rejected and refunded.`,
            type: 'transaction',
            tx_id: tx.id,
            read: false,
            created_at: new Date().toISOString()
          });

          toast.success('Rejected and Refunded');
        } catch (error) {
          toast.error('Operation failed');
        }
      }
    });
    setIsConfirmOpen(true);
  };

  const handleCompleteOrder = async (tx: any) => {
    setConfirmConfig({
      title: 'Complete Order (Finalize)',
      description: 'Are you sure you want to manually complete this order? This will finalize the balance deduction and mark the task as finished.',
      onConfirm: async () => {
        setIsProcessing(prev => ({ ...prev, [tx.id]: true }));
        try {
          const amountToDeduct = Number(tx.total_to_deduct || tx.totalToDeduct || tx.amount);
          const { map: payReqMap } = await supabaseService.getExchangePaymentRequests();
          const payReq = payReqMap[tx.id];
          const isAdminHandover = Boolean(payReq && (payReq.status === 'paid' || payReq.status === 'requested'));

          // CRITICAL: Update operator wallet OR route principal to Admin account on handover
          let latestSaBalance: number | undefined = undefined;
          const saId = tx.assignedSubAdminId || tx.assigned_sub_admin_id || payReq?.operatorId;

          if (isAdminHandover) {
            // Handover rule: User's balance goes to Admin's account; Operator balance does NOT go minus.
            const adminUid = authUser?.id || (await supabaseService.getPrimaryAdminUid());
            if (adminUid) {
              await supabaseService.updateWalletBalance(adminUid, tx.currency, amountToDeduct, 0);
            }
            if (saId) {
              const ledger = await supabaseService.getOperatorLedgerBalance(saId, usdRates);
              latestSaBalance = ledger.totalBalance;
            }
            if (payReq && payReq.status === 'requested') {
              const finalizedReq: OperatorExchangePaymentRequest = {
                ...payReq,
                status: 'paid',
                paidAt: new Date().toISOString(),
              };
              await supabaseService.saveExchangePaymentRequest(tx.id, finalizedReq);
              setAdminPayRequests((prev) => ({ ...prev, [tx.id]: finalizedReq }));
            }
          } else if (saId) {
            const { data: subAdmin } = await supabaseService.getDocument('sub_admins', saId);
            if (subAdmin) {
              const ledger = await supabaseService.getOperatorLedgerBalance(saId, usdRates);
              const saCurr = ledger.opCurr;
              const txCurr = String(tx.currency || 'USD').toUpperCase();
              const saDeltaAbs = roundByCurrency(convert(amountToDeduct, txCurr, saCurr), saCurr);
              const newSaBalance = roundByCurrency(ledger.totalBalance + saDeltaAbs, saCurr);
              latestSaBalance = newSaBalance;

              await supabaseService.updateDocument('sub_admins', saId, {
                wallet_balance: newSaBalance,
                ...(saCurr === 'VND' ? { vnd_balance: newSaBalance } : {}),
                updated_at: new Date().toISOString()
              });

              await supabaseService.addDocument('sub_admin_wallet_transactions', {
                sub_admin_id: saId,
                type: 'credit',
                amount: saDeltaAbs,
                currency: saCurr,
                reason: `Exchange #${tx.id} completed by admin`,
                order_id: tx.id,
                balance_after: newSaBalance,
                created_at: new Date().toISOString()
              });
            }
          }

          // 1. Finalize Balance Deduction from user (Move from pendingLocked to real deduction)
          await supabaseService.updateWalletBalance(tx.uid, tx.currency, -amountToDeduct, -amountToDeduct);

          // 2. Update status
          await supabaseService.updateDocument('transactions', tx.id, { 
            status: 'completed', 
            completed_at: new Date().toISOString(),
            updated_at: new Date().toISOString() 
          });

          // 3. Process Sub-Admin Commission (80% operator / 20% admin on handover, 100% operator otherwise)
          const txWithOp = saId && !(tx.assignedSubAdminId || tx.assigned_sub_admin_id)
            ? { ...tx, assigned_sub_admin_id: saId }
            : tx;
          const creditedComm = await supabaseService.processSubAdminCommission(
            txWithOp,
            latestSaBalance,
            usdRates,
            { isAdminHandover }
          );

          if (isAdminHandover && saId) {
            try {
              await supabaseService.addDocument('notifications', {
                uid: saId,
                title: 'Handover Order Completed (80% Commission)',
                message: `Admin completed Exchange #${String(tx.id).slice(0, 8)}. User balance went to Admin (your balance was NOT deducted). You earned 80% commission (${Number(creditedComm || 0).toFixed(2)} TC); Admin kept 20%.`,
                type: 'transaction',
                tx_id: tx.id,
                read: false,
                created_at: new Date().toISOString(),
              });
            } catch {}
          }

          // Optimistic update
          setRequests(prev => prev.map(r => r.id === tx.id ? { ...r, status: 'completed' } : r));

          await supabaseService.addDocument('notifications', {
            uid: tx.uid,
            title: 'Task Completed',
            message: `Admin has finalized your exchange request of ${tx.amount} ${tx.currency}.`,
            type: 'transaction',
            tx_id: tx.id,
            read: false,
            created_at: new Date().toISOString()
          });

          toast.success('Order completed successfully');
        } catch (error) {
          console.error(error);
          toast.error('Operation failed');
        } finally {
          setIsProcessing(prev => {
            const next = { ...prev };
            delete next[tx.id];
            return next;
          });
          setIsConfirmOpen(false);
        }
      }
    });
    setIsConfirmOpen(true);
  };

  const handleDeleteTransaction = async (txId: string) => {
    if (!confirm('Are you sure you want to delete this transaction record? This only removes the record from the history, it does not refund balance.')) return;
    try {
      await supabaseService.deleteDocument('transactions', txId);
      toast.success('Transaction record deleted');
    } catch (error) {
      toast.error('Failed to delete transaction');
    }
  };

  const filteredRequests = requests.sort((a, b) => new Date(b.created_at || b.createdAt || 0).getTime() - new Date(a.created_at || a.createdAt || 0).getTime()).filter(req => {
    const user = users.find(u => u.uid === req.uid);
    const searchLower = searchQuery.toLowerCase();
    
    // If search is empty, show everything mapped to this type
    if (!searchQuery) return true;

    const matchesUser = user && (
      user.displayName?.toLowerCase().includes(searchLower) ||
      user.email?.toLowerCase().includes(searchLower) ||
      user.uid?.toLowerCase().includes(searchLower)
    );
    
    const receiverName = req.receiverInfo?.name || req.receiver_info?.name || req.bankInfo?.accountName || req.bank_info?.account_name || '';
    const matchesReceiver = receiverName.toLowerCase().includes(searchLower);
    const matchesId = req.id.toLowerCase().includes(searchLower);
    
    return matchesUser || matchesReceiver || matchesId;
  });

  return (
    <div className="space-y-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold">Exchange Requests</h1>
          <p className="text-slate-400 mt-1">Manage currency exchanges and payments</p>
        </div>
        <div className="flex items-center gap-3">
          <Button 
            onClick={() => {
              setLoading(true);
              Promise.all([
                supabaseService.getCollection('transactions', undefined, true),
                supabaseService.getExchangePaymentRequests(),
              ]).then(([data, payReqs]) => {
                setRequests((data || []).filter((tx: any) => tx.type?.toLowerCase() === 'exchange'));
                if (payReqs?.map && typeof payReqs.map === 'object') {
                  setAdminPayRequests(payReqs.map);
                }
                setLoading(false);
              }).catch(() => setLoading(false));
            }}
            size="icon"
            variant="ghost"
            className="w-12 h-12 rounded-2xl bg-white/5 hover:bg-white/10"
          >
            <RefreshCw className={cn("w-5 h-5", loading && "animate-spin")} />
          </Button>
          <Button 
            onClick={() => setIsRateSettingsOpen(true)}
            className="bg-white/5 border border-white/10 hover:bg-white/10 rounded-2xl h-12 px-6 font-bold"
          >
            <Settings2 className="w-5 h-5 mr-2 text-brand-blue" />
            Rate Setup
          </Button>
        </div>
      </div>

      {/* Operator Payment Requests for Exchange Orders */}
      {(() => {
        const payReqList = (Object.values(adminPayRequests) as OperatorExchangePaymentRequest[])
          .sort((a, b) => new Date(b.requestedAt || 0).getTime() - new Date(a.requestedAt || 0).getTime());
        const pendingCount = payReqList.filter((r) => r.status === 'requested').length;
        if (payReqList.length === 0) return null;
        return (
          <Card className="glass-dark border-amber-500/25 rounded-[2rem] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-display font-bold text-white flex items-center gap-2">
                    Operator Payment Requests
                    {pendingCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-slate-950">
                        {pendingCount} Pending
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-slate-400">
                    অপারেটর অ্যাডমিনের কাছে অর্ডার হ্যান্ডওভার করলে এখানে পেমেন্ট প্রুফ আপলোড করুন। কমপ্লিট হলে ইউজারের ব্যালেন্স অ্যাডমিনের হিসাবে যাবে (অপারেটরের ব্যালেন্স মাইনাস হবে না)—কমিশনের 80% অপারেটর ও 20% অ্যাডমিন পাবেন।
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {payReqList.slice(0, 12).map((req) => {
                const info = req.receiverInfo || {};
                const recName = info.name || info.accountName || info.account_name || 'N/A';
                const recBank = info.bankName || info.bank_name || req.method || 'N/A';
                const recNum = info.accountNumber || info.account_number || info.number || info.account || 'N/A';
                return (
                  <div key={req.txId} className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-black text-white">@{req.operatorUsername} • #{String(req.txId).slice(0, 8)}</p>
                        <p className="text-[11px] text-slate-400">
                          User: {req.userName || 'Customer'} • {new Date(req.requestedAt).toLocaleString()}
                        </p>
                      </div>
                      <Badge className={cn(
                        'text-[10px] font-black uppercase',
                        req.status === 'paid' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' :
                        req.status === 'rejected' ? 'bg-rose-500/15 text-rose-300 border-rose-500/30' :
                        'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      )}>
                        {req.status === 'requested' ? 'Pending' : req.status}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs bg-black/25 p-3 rounded-xl">
                      <div>
                        <span className="text-slate-500 text-[10px] uppercase block">Amount</span>
                        <span className="font-bold text-white">{formatCurrencyAmount(req.amount, req.currency)} {req.currency}</span>
                        <span className="block text-[10px] text-amber-300 font-bold">≈ {Number(req.usdAmount || 0).toFixed(2)} TC</span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[10px] uppercase block">Receiver</span>
                        <span className="font-bold text-slate-200 block truncate">{recName}</span>
                        <span className="text-[10px] text-blue-300 font-mono block truncate">{recBank} • {recNum}</span>
                      </div>
                    </div>
                    {req.note && (
                      <p className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                        Note: {req.note}
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      {req.adminProofUrl && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => { setViewerProofUrl(req.adminProofUrl || null); setIsProofViewerOpen(true); }}
                          className="h-9 rounded-xl border-white/15 bg-white/5 text-xs font-bold text-emerald-300"
                        >
                          <Eye className="w-3.5 h-3.5 mr-1.5" /> View Proof
                        </Button>
                      )}
                      {req.status === 'requested' && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setSelectedPayReq(req);
                            setAdminProofFile(null);
                            setAdminPayNote('');
                          }}
                          className="flex-1 h-9 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black"
                        >
                          <Upload className="w-3.5 h-3.5 mr-1.5" /> Upload Proof & Confirm
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })()}

      {/* Active Rates List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {rates.map((rate) => (
          <Card key={rate.id} className="glass-dark border-white/5 p-6 relative group rounded-[2rem]">
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity text-red-500 hover:text-red-400 hover:bg-red-500/10"
              onClick={async () => {
                if (confirm(`Delete rates for ${rate.target}?`)) {
                  await supabaseService.deleteDocument('rates', rate.id);
                  toast.success(`${rate.target} rates deleted`);
                }
              }}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-blue/10 flex items-center justify-center">
                  <Globe className="w-5 h-5 text-brand-blue" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest leading-none mb-1">Currency</p>
                  <p className="font-bold text-lg leading-none">{rate.target}</p>
                </div>
              </div>
              <div className="pt-4 border-t border-white/5">
                <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-2 font-bold">Pricing Rules</p>
                <div className="space-y-2">
                  {(rate.tieredRates || []).slice(0, 3).map((tier: any, i: number) => {
                    const isUsdTier = tier.currency === 'USD' || rate.base === 'USD';
                    return (
                      <div key={i} className="flex justify-between text-xs">
                        <span className="text-slate-400">
                          {tier.min?.toLocaleString()} - {tier.max === 0 || !tier.max ? '∞' : tier.max.toLocaleString()} {isUsdTier ? 'TC' : 'VND'}
                        </span>
                        <span className="font-mono font-bold text-brand-blue">
                          {isUsdTier ? `1 TC = ${tier.rate} ${rate.target}` : `${tier.rate} VND`}
                        </span>
                      </div>
                    );
                  })}
                  {(rate.tieredRates || []).length > 3 && (
                    <p className="text-[10px] text-slate-600">+ {(rate.tieredRates || []).length - 3} more tiers</p>
                  )}
                </div>
              </div>
            </div>
          </Card>
        ))}
        {rates.length === 0 && (
          <div className="col-span-full py-12 text-center border-2 border-dashed border-white/5 rounded-[2rem] bg-white/2">
            <Settings2 className="w-8 h-8 text-slate-700 mx-auto mb-3" />
            <p className="text-slate-500 text-sm font-medium">No exchange rates defined yet.</p>
            <p className="text-[10px] text-slate-600 uppercase tracking-widest mt-1">Use "Rate Setup" to begin</p>
          </div>
        )}
      </div>

      <Card className="glass-dark border-white/5 rounded-[2.5rem] overflow-hidden">
        <div className="p-8 border-b border-white/5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <h3 className="text-xl font-display font-bold">All Exchanges</h3>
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
                <th className="px-8 py-5">User</th>
                <th className="px-8 py-5">Amount</th>
                <th className="px-8 py-5">Commission</th>
                <th className="px-8 py-5">Receiver Details</th>
                <th className="px-8 py-5">Status</th>
                <th className="px-8 py-5 text-right">Actions</th>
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
                      className="hover:bg-white/5 transition-colors"
                    >
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-blue-500/10 flex items-center justify-center font-bold text-blue-500">
                            {user?.displayName?.charAt(0)}
                          </div>
                          <div>
                            <p className="font-bold text-sm">{user?.displayName || 'Unknown'}</p>
                            <p className="text-[10px] text-slate-500">{user?.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-2">
                          <p className="font-bold">{tx.amount?.toLocaleString()} {tx.currency}</p>
                          <ArrowRight className="w-3 h-3 text-slate-500" />
                          <p className="font-bold text-brand-blue">{(tx.target_amount || tx.targetAmount)} {(tx.target_currency || tx.targetCurrency)}</p>
                        </div>
                      </td>
                      <td className="px-8 py-6">
                        <p className="font-bold text-emerald-500">
                          {tx.commissionAmount || tx.commission_amount
                            ? formatCurrencyAmount(tx.commissionAmount || tx.commission_amount, tx.commissionCurrency || tx.commission_currency || tx.currency || 'USD')
                            : '-'}
                        </p>
                      </td>
                      <td className="px-8 py-6">
                        <div className="space-y-1">
                          <p className="font-bold text-sm">{(tx.receiver_info?.name || tx.receiverInfo?.name)}</p>
                          <p className="text-xs text-slate-400">{(tx.receiver_info?.bankName || tx.receiverInfo?.bankName)}</p>
                          <p className="text-[10px] text-slate-500 font-mono">{(tx.receiver_info?.accountNumber || tx.receiverInfo?.accountNumber)}</p>
                          {(tx.receiver_info?.qrCode || tx.receiverInfo?.qrCode) && (
                            <button 
                              onClick={() => {
                                setViewerSrc(tx.receiver_info?.qrCode || tx.receiverInfo?.qrCode);
                                setIsViewerOpen(true);
                              }}
                              className="text-blue-500 text-[10px] font-bold hover:underline flex items-center gap-1"
                            >
                              <QrCode className="w-3 h-3" /> View QR
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-8 py-6">
                        <Badge className={cn(
                          "rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider",
                          tx.status?.toLowerCase().trim() === 'completed' ? "bg-green-500/10 text-green-500" :
                          tx.status?.toLowerCase().trim() === 'pending' ? "bg-yellow-500/10 text-yellow-500" :
                          tx.status?.toLowerCase().trim() === 'accepted' ? "bg-blue-500/10 text-blue-500" :
                          (tx.status?.toLowerCase().trim() === 'paid' || tx.status?.toLowerCase().trim() === 'waiting_confirmation' || tx.status?.toLowerCase().trim() === 'mark_as_paid') ? "bg-indigo-500/10 text-indigo-500" :
                          "bg-red-500/10 text-red-500"
                        )}>
                          {(tx.status?.toLowerCase().trim() === 'paid' || tx.status?.toLowerCase().trim() === 'waiting_confirmation' || tx.status?.toLowerCase().trim() === 'mark_as_paid') ? 'WAITING USER' : tx.status}
                        </Badge>
                      </td>
                      <td className="px-8 py-6 text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="bg-white/5 hover:bg-white/10 text-blue-400 rounded-xl h-9 w-9"
                            onClick={() => {
                              setSelectedTx(tx);
                              setIsDetailModalOpen(true);
                            }}
                          >
                            <Eye className="w-4 h-4" />
                          </Button>
                          {(tx.status?.toLowerCase().trim() === 'pending' || !tx.status || tx.status === '') && (
                            <Button 
                              size="sm" 
                              className="bg-brand-blue hover:bg-blue-500 h-10 px-6 rounded-xl font-bold shadow-lg shadow-blue-500/20"
                              onClick={() => handleAcceptOrder(tx)}
                              disabled={isProcessing[tx.id]}
                            >
                              {isProcessing[tx.id] ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Accept Order'}
                            </Button>
                          )}
                          {(tx.status?.toLowerCase().trim() === 'accepted') && (
                            <Button 
                              size="sm" 
                              className="bg-indigo-600 hover:bg-indigo-500 h-10 px-6 rounded-xl font-bold shadow-lg shadow-indigo-600/30"
                              onClick={() => handleStartProcessing(tx)}
                              disabled={isProcessing[tx.id]}
                            >
                              {isProcessing[tx.id] ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Start Processing'}
                            </Button>
                          )}
                          {(tx.status?.toLowerCase().trim() === 'processing') && (
                            <Button 
                              size="sm" 
                              className="bg-green-600 hover:bg-green-500 h-10 px-6 rounded-xl font-bold shadow-lg shadow-green-600/30 animate-pulse"
                              onClick={() => handleConfirmPaid(tx)}
                              disabled={isProcessing[tx.id]}
                            >
                              {isProcessing[tx.id] ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Mark as Paid'}
                            </Button>
                          )}
                          {(tx.status?.toLowerCase().trim() === 'paid' || tx.status?.toLowerCase().trim() === 'waiting_confirmation' || tx.status?.toLowerCase().trim() === 'mark_as_paid' || tx.status?.toLowerCase().trim() === 'disputed') && (
                            <Button 
                              size="sm" 
                              className="bg-green-600 hover:bg-green-500 h-10 px-6 rounded-xl font-bold shadow-lg shadow-green-600/30"
                              onClick={() => handleCompleteOrder(tx)}
                              disabled={isProcessing[tx.id]}
                            >
                              {isProcessing[tx.id] ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Complete Order'}
                            </Button>
                          )}
                          {(tx.status?.toLowerCase().trim() === 'pending' || tx.status?.toLowerCase().trim() === 'accepted' || tx.status?.toLowerCase().trim() === 'disputed' || !tx.status || tx.status === '') && (
                            <Button 
                              size="sm" 
                              variant="ghost" 
                              className="text-red-400 hover:text-red-300 hover:bg-red-500/10 h-10 px-6 rounded-xl font-medium"
                              onClick={() => handleReject(tx)}
                            >
                              Reject
                            </Button>
                          )}
                          {(tx.status?.toLowerCase().trim() === 'paid' || tx.status?.toLowerCase().trim() === 'waiting_confirmation' || tx.status?.toLowerCase().trim() === 'mark_as_paid') && (
                            <div className="flex items-center gap-2 text-slate-500 ml-2">
                              <RefreshCw className="w-3 h-3 animate-spin" />
                              <span className="text-[10px] font-bold uppercase tracking-wider">User confirming...</span>
                            </div>
                          )}
                          {tx.status?.toLowerCase().trim() === 'completed' && (
                            <div className="flex items-center gap-1.5 text-green-500">
                              <CheckCircle2 className="w-4 h-4" />
                              <span className="text-[10px] font-bold uppercase tracking-wider">Done</span>
                            </div>
                          )}
                          <Button 
                            size="icon" 
                            variant="ghost" 
                            className="text-slate-500 hover:text-red-500 hover:bg-red-500/10 h-9 w-9 rounded-xl"
                            onClick={() => handleDeleteTransaction(tx.id)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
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
                <RefreshCw className="w-10 h-10 text-slate-700" />
              </div>
              <h3 className="text-xl font-bold text-slate-400">No Exchange Requests</h3>
              <p className="text-sm text-slate-600 mt-2">New requests from users will appear here automatically.</p>
            </div>
          )}
        </div>

        {/* Mobile View */}
        <div className="lg:hidden p-4 space-y-4">
          <AnimatePresence mode="popLayout">
            {filteredRequests.map((tx) => {
              const user = users.find(u => u.uid === tx.uid);
              const status = tx.status?.toLowerCase().trim();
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
                      <div className="w-10 h-10 rounded-full bg-blue-500/10 flex items-center justify-center font-bold text-blue-500">
                        {user?.displayName?.charAt(0)}
                      </div>
                      <div>
                        <p className="font-bold text-sm tracking-tight">{user?.displayName || 'Unknown'}</p>
                        <p className="text-[10px] text-slate-500 font-mono">#{tx.id.slice(0, 8)}</p>
                      </div>
                    </div>
                    <Badge className={cn(
                      "rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider",
                      status === 'completed' ? "bg-green-500/10 text-green-500" :
                      status === 'pending' ? "bg-yellow-500/10 text-yellow-500" :
                      status === 'accepted' ? "bg-blue-500/10 text-blue-500" :
                      (status === 'paid' || status === 'waiting_confirmation' || status === 'mark_as_paid') ? "bg-indigo-500/10 text-indigo-500" :
                      "bg-red-500/10 text-red-500"
                    )}>
                      {(status === 'paid' || status === 'waiting_confirmation' || status === 'mark_as_paid') ? 'WAITING USER' : tx.status}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-4 border-y border-white/5 py-4">
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Exchange</p>
                      <p className="text-sm font-bold flex items-center gap-2">
                        {tx.amount?.toLocaleString()} {tx.currency}
                        <ArrowRight className="w-3 h-3" />
                      </p>
                      <p className="text-lg font-black text-brand-blue">{(tx.target_amount || tx.targetAmount)} {(tx.target_currency || tx.targetCurrency)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest mb-1">Receiver</p>
                      <p className="text-sm font-bold truncate">{(tx.receiver_info?.name || tx.receiverInfo?.name)}</p>
                      <p className="text-[10px] text-slate-400">{(tx.receiver_info?.bankName || tx.receiverInfo?.bankName)}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-blue-400 text-[10px] uppercase font-bold tracking-widest p-0 h-auto"
                      onClick={() => {
                        setSelectedTx(tx);
                        setIsDetailModalOpen(true);
                      }}
                    >
                      <Eye className="w-4 h-4 mr-2" />
                      Details
                    </Button>
                    {(tx.receiver_info?.qrCode || tx.receiverInfo?.qrCode) && (
                       <button 
                         onClick={() => {
                           setViewerSrc(tx.receiver_info?.qrCode || tx.receiverInfo?.qrCode);
                           setIsViewerOpen(true);
                         }}
                         className="flex items-center gap-1.5 text-red-500 text-[10px] font-bold uppercase"
                       >
                         <QrCode className="w-4 h-4" /> QR
                       </button>
                    )}
                  </div>

                  <div className="pt-2">
                    <div className="flex gap-2">
                      {(status === 'pending' || !status || status === '') && (
                        <Button 
                          className="flex-1 bg-brand-blue hover:bg-blue-500 h-11 rounded-2xl font-bold text-xs"
                          onClick={() => handleAcceptOrder(tx)}
                          disabled={isProcessing[tx.id]}
                        >
                          {isProcessing[tx.id] ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Accept Order'}
                        </Button>
                      )}
                      {status === 'accepted' && (
                        <Button 
                          className="flex-1 bg-indigo-600 hover:bg-indigo-500 h-11 rounded-2xl font-bold text-xs"
                          onClick={() => handleStartProcessing(tx)}
                          disabled={isProcessing[tx.id]}
                        >
                          {isProcessing[tx.id] ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Start Task'}
                        </Button>
                      )}
                      {status === 'processing' && (
                        <Button 
                          className="flex-1 bg-green-600 hover:bg-green-500 h-11 rounded-2xl font-bold text-xs animate-pulse"
                          onClick={() => handleConfirmPaid(tx)}
                          disabled={isProcessing[tx.id]}
                        >
                          Mark Paid
                        </Button>
                      )}
                      {(status === 'paid' || status === 'waiting_confirmation' || status === 'mark_as_paid' || status === 'disputed') && (
                        <Button 
                          className="flex-1 bg-green-600 hover:bg-green-500 h-11 rounded-2xl font-bold text-xs"
                          onClick={() => handleCompleteOrder(tx)}
                          disabled={isProcessing[tx.id]}
                        >
                          Complete
                        </Button>
                      )}
                      {(status === 'pending' || status === 'accepted' || status === 'disputed' || !status || status === '') && (
                        <Button 
                          variant="ghost" 
                          className="flex-1 text-red-400 bg-red-500/5 hover:bg-red-500/10 h-11 rounded-2xl font-bold text-xs"
                          onClick={() => handleReject(tx)}
                        >
                          Reject
                        </Button>
                      )}
                    </div>
                    {(status === 'paid' || status === 'waiting_confirmation' || status === 'mark_as_paid') && (
                      <div className="mt-4 flex items-center justify-center gap-2 text-slate-500 bg-white/5 py-3 rounded-xl border border-white/5">
                        <RefreshCw className="w-3 h-3 animate-spin" />
                        <span className="text-[10px] font-bold uppercase tracking-wider">User confirming receipt...</span>
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </Card>

      <ConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={confirmConfig?.onConfirm || (() => {})}
        title={confirmConfig?.title || ''}
        description={confirmConfig?.description || ''}
        variant={confirmConfig?.variant}
        showInput={confirmConfig?.showInput}
      />

      <TransactionDetailsModal 
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        tx={selectedTx}
        user={users.find(u => u.uid === selectedTx?.uid)}
      />

      <ImageViewer 
        isOpen={isViewerOpen}
        onClose={() => setIsViewerOpen(false)}
        src={viewerSrc}
        alt="User QR / Proof"
      />

      <RateSettingsModal 
        isOpen={isRateSettingsOpen}
        onClose={() => setIsRateSettingsOpen(false)}
        rates={rates}
        onUpdate={handleUpdateTieredRates}
      />

      {/* Admin Upload Payment Proof Modal for Operator Request */}
      <Dialog open={Boolean(selectedPayReq)} onOpenChange={(open) => { if (!open && !isSendingProof) setSelectedPayReq(null); }}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-800 text-white p-6 rounded-[2.5rem] shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-emerald-300">
              <ShieldCheck className="w-5 h-5" /> Send Payment Proof to Operator
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              Order #{String(selectedPayReq?.txId || '').slice(0, 8)} • Operator @{selectedPayReq?.operatorUsername}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Amount</span>
                <span className="font-bold text-white">
                  {selectedPayReq ? `${formatCurrencyAmount(selectedPayReq.amount, selectedPayReq.currency)} ${selectedPayReq.currency} (≈ ${Number(selectedPayReq.usdAmount || 0).toFixed(2)} TC)` : '-'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Operator Balance Effect</span>
                <span className="font-bold text-amber-300">−{Number(selectedPayReq?.usdAmount || 0).toFixed(2)} TC on complete (+ commission)</span>
              </div>
            </div>
            <div
              onClick={() => document.getElementById('admin-exchange-pay-proof-input')?.click()}
              className={cn(
                'border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all',
                adminProofFile ? 'border-emerald-500 bg-emerald-500/5' : 'border-white/15 hover:border-emerald-500/50'
              )}
            >
              <input
                id="admin-exchange-pay-proof-input"
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => setAdminProofFile(e.target.files?.[0] || null)}
              />
              {adminProofFile ? (
                <p className="text-xs font-bold text-emerald-300">{adminProofFile.name}</p>
              ) : (
                <div className="space-y-1 text-slate-400">
                  <Upload className="w-6 h-6 mx-auto opacity-60" />
                  <p className="text-xs font-bold">পেমেন্ট প্রুফ স্ক্রিনশট আপলোড করুন</p>
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] uppercase tracking-widest text-slate-400">Note / TxID (Optional)</Label>
              <Input
                value={adminPayNote}
                onChange={(e) => setAdminPayNote(e.target.value)}
                placeholder="Transaction reference or note"
                className="h-11 bg-white/5 border-white/10 rounded-xl text-sm"
              />
            </div>
          </div>
          <div className="flex flex-col gap-2.5 w-full mt-5">
            <Button
              type="button"
              disabled={!adminProofFile || isSendingProof}
              onClick={async () => {
                if (!selectedPayReq || !adminProofFile) return;
                setIsSendingProof(true);
                try {
                  const proofUrl = await supabaseService.uploadFile(adminProofFile);
                  const updated: OperatorExchangePaymentRequest = {
                    ...selectedPayReq,
                    status: 'paid',
                    adminProofUrl: proofUrl,
                    adminNote: adminPayNote.trim() || undefined,
                    paidAt: new Date().toISOString(),
                  };
                  const ok = await supabaseService.saveExchangePaymentRequest(selectedPayReq.txId, updated);
                  if (!ok) {
                    toast.error('Failed to update request');
                    return;
                  }
                  setAdminPayRequests((prev) => ({ ...prev, [selectedPayReq.txId]: updated }));
                  try {
                    await supabaseService.addDocument('notifications', {
                      uid: selectedPayReq.operatorId,
                      title: 'Admin Paid Exchange Order',
                      message: `Admin uploaded payment proof for Exchange #${String(selectedPayReq.txId).slice(0, 8)}. On completion, user balance goes to Admin (your balance will NOT go minus). You get 80% commission; Admin keeps 20%.`,
                      type: 'transaction',
                      tx_id: selectedPayReq.txId,
                      read: false,
                      created_at: new Date().toISOString(),
                    });
                  } catch (nErr) {
                    console.warn('Operator notif warning:', nErr);
                  }
                  toast.success('Payment proof sent to operator!');
                  setSelectedPayReq(null);
                  setAdminProofFile(null);
                  setAdminPayNote('');
                } catch {
                  toast.error('Failed to upload proof');
                } finally {
                  setIsSendingProof(false);
                }
              }}
              className="w-full h-12 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black"
            >
              {isSendingProof ? 'Sending...' : 'Confirm & Send Proof to Operator'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setSelectedPayReq(null)} className="w-full h-11 rounded-xl text-slate-400 hover:text-white hover:bg-white/5">
              Cancel
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ImageViewer
        isOpen={isProofViewerOpen}
        onClose={() => setIsProofViewerOpen(false)}
        src={viewerProofUrl}
      />
    </div>
  );
}

function RateSettingsModal({ isOpen, onClose, rates, onUpdate }: { 
  isOpen: boolean, 
  onClose: () => void, 
  rates: any[],
  onUpdate: (currency: string, accountType: string, tiers: any[]) => void
}) {
  const [selectedCurrency, setSelectedCurrency] = useState('BDT');
  const [selectedAccountType, setSelectedAccountType] = useState('');
  const [localTiers, setLocalTiers] = useState<any[]>([]);

  const accountTypesMap: Record<string, string[]> = {
    'BDT': ['bKash', 'Nagad', 'Bank Transfer', 'Rocket', 'upay'],
    'INR': ['UPI', 'IMPS', 'Digital eRupee', 'Paytm'],
    'PKR': ['Easypaisa-PK Only', 'Meezan Bank', 'NayaPay', 'SadaPay'],
    'NPR': ['Esewa', 'Khalti', 'IME Pay']
  };

  useEffect(() => {
    if (isOpen) {
      const types = accountTypesMap[selectedCurrency] || [];
      if (!selectedAccountType || !types.includes(selectedAccountType)) {
        setSelectedAccountType(types[0] || '');
      }

      const rateDoc = rates.find(r => r.target?.toUpperCase() === selectedCurrency.toUpperCase());
      const accountData = rateDoc?.accountTypes?.[selectedAccountType || types[0]];
      
      if (accountData && Array.isArray(accountData.tieredRates)) {
        setLocalTiers(accountData.tieredRates);
      } else if (rateDoc && Array.isArray(rateDoc.tieredRates) && !selectedAccountType) {
        setLocalTiers(rateDoc.tieredRates);
      } else {
        setLocalTiers([{ min: 0, max: 0, rate: DEFAULT_USD_RATES[selectedCurrency] || 100, currency: 'USD' }]);
      }
    }
  }, [isOpen, selectedCurrency, selectedAccountType, rates]);

  const addTier = () => {
    setLocalTiers([...localTiers, { min: 0, max: 0, rate: DEFAULT_USD_RATES[selectedCurrency] || 100, currency: 'USD' }]);
  };

  const removeTier = (index: number) => {
    setLocalTiers(localTiers.filter((_, i) => i !== index));
  };

  const updateTier = (index: number, field: string, value: number) => {
    const newTiers = [...localTiers];
    newTiers[index][field] = value;
    newTiers[index].currency = 'USD';
    setLocalTiers(newTiers);
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="bg-slate-900 border-white/5 text-white max-w-2xl rounded-[2.5rem] p-8 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl font-display font-bold flex items-center gap-3">
            <Globe className="w-6 h-6 text-brand-blue" />
            Rate Management (TC / Tuktak Coin Base)
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Setup TC-normalized payout rates per country & account method based on sending Tuktak Coin (TC) equivalent.
          </DialogDescription>
        </DialogHeader>

        <div className="py-6 space-y-8">
          <div className="flex gap-2 bg-white/5 p-1 rounded-2xl overflow-x-auto no-scrollbar">
            {['BDT', 'INR', 'PKR', 'NPR'].map((curr) => (
              <Button
                key={curr}
                onClick={() => setSelectedCurrency(curr)}
                variant="ghost"
                className={cn(
                  "flex-1 min-w-[80px] rounded-xl h-11 transition-all",
                  selectedCurrency === curr ? "bg-brand-blue text-white shadow-lg" : "text-slate-400 hover:bg-white/5"
                )}
              >
                {curr}
              </Button>
            ))}
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm uppercase tracking-widest text-slate-500">Account Type</h4>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
              {(accountTypesMap[selectedCurrency] || []).map((type) => (
                <Button
                  key={type}
                  variant="outline"
                  size="sm"
                  className={cn(
                    "rounded-xl border-white/10 h-10 text-[10px] font-bold uppercase",
                    selectedAccountType === type ? "bg-brand-blue text-white border-brand-blue" : "bg-white/5 text-slate-400"
                  )}
                  onClick={() => setSelectedAccountType(type)}
                >
                  {type}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm uppercase tracking-widest text-slate-500">Tiered Rates for {selectedAccountType}</h4>
              <Button 
                onClick={addTier}
                size="sm" 
                variant="outline" 
                className="rounded-xl border-white/10 hover:bg-white/5 h-9"
              >
                <Plus className="w-4 h-4 mr-2" /> Add Tier
              </Button>
            </div>

            <div className="space-y-3">
              {localTiers.map((tier, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-3 items-end p-4 bg-white/5 rounded-2xl border border-white/5 group">
                  <div className="col-span-4 space-y-1.5">
                    <Label className="text-[10px] text-slate-500 uppercase">Min TC</Label>
                    <Input 
                      type="number"
                      step="any"
                      value={tier.min}
                      onChange={(e) => updateTier(idx, 'min', Number(e.target.value))}
                      className="bg-slate-800 border-none h-11 rounded-xl font-bold"
                    />
                  </div>
                  <div className="col-span-4 space-y-1.5">
                    <Label className="text-[10px] text-slate-500 uppercase">Max TC (0=∞)</Label>
                    <Input 
                      type="number"
                      step="any"
                      value={tier.max}
                      onChange={(e) => updateTier(idx, 'max', Number(e.target.value))}
                      className="bg-slate-800 border-none h-11 rounded-xl font-bold"
                    />
                  </div>
                  <div className="col-span-3 space-y-1.5">
                    <Label className="text-[10px] text-slate-500 uppercase">Rate (1 TC = ? {selectedCurrency})</Label>
                    <Input 
                      type="number"
                      step="any"
                      value={tier.rate}
                      onChange={(e) => updateTier(idx, 'rate', Number(e.target.value))}
                      className="bg-slate-800 border-none h-11 rounded-xl font-bold text-blue-400"
                    />
                  </div>
                  <div className="col-span-1">
                    <Button 
                      onClick={() => removeTier(idx)}
                      variant="ghost" 
                      size="icon"
                      className="h-11 w-11 text-red-500 hover:bg-red-500/10 rounded-xl"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 mt-4 pt-4 border-t border-white/5">
          <Button variant="ghost" onClick={onClose} className="rounded-xl h-12 px-6">Cancel</Button>
          <Button 
            onClick={() => {
              const normalizedTiers = localTiers.map(t => ({ ...t, currency: 'USD' }));
              onUpdate(selectedCurrency, selectedAccountType, normalizedTiers);
            }}
            className="rounded-xl h-12 px-8 bg-brand-blue hover:bg-blue-500 font-bold"
          >
            <Save className="w-4 h-4 mr-2" />
            Save {selectedAccountType}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
