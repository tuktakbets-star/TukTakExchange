import React, { useState, useEffect } from 'react';
import { supabaseService } from '../../lib/supabaseService';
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
  Globe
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
  DialogDescription, 
  DialogFooter 
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { useUsdRates } from '@/hooks/useUsdRates';
import { DEFAULT_USD_RATES, formatCurrencyAmount, roundByCurrency } from '@/lib/currencyConfig';

export default function AdminExchange() {
  const { t } = useTranslation();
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

    setLoading(false);
    return () => {
      unsubTX();
      unsubUsers();
      unsubRates();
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
          
          // CRITICAL: Update sub-admin balance if assigned
          let latestSaBalance: number | undefined = undefined;
          if (tx.assignedSubAdminId || tx.assigned_sub_admin_id) {
            const saId = tx.assignedSubAdminId || tx.assigned_sub_admin_id;
            const { data: subAdmin } = await supabaseService.getDocument('sub_admins', saId);
            if (subAdmin) {
              const saCurr = String(subAdmin.balanceType || subAdmin.balance_type || 'VND').toUpperCase();
              const txCurr = String(tx.currency || 'USD').toUpperCase();
              const saDelta = roundByCurrency(convert(amountToDeduct, txCurr, saCurr), saCurr);
              const currentBalance = Number(subAdmin.walletBalance || subAdmin.wallet_balance || 0);
              const newSaBalance = roundByCurrency(currentBalance + saDelta, saCurr);
              latestSaBalance = newSaBalance;
              
              await supabaseService.updateDocument('sub_admins', saId, {
                wallet_balance: newSaBalance,
                ...(saCurr === 'VND' ? { vnd_balance: newSaBalance } : {}),
                updated_at: new Date().toISOString()
              });
              
              await supabaseService.addDocument('sub_admin_wallet_transactions', {
                sub_admin_id: saId,
                type: 'credit',
                amount: saDelta,
                currency: saCurr,
                reason: `Exchange #${tx.id} completed by admin`,
                order_id: tx.id,
                balance_after: newSaBalance,
                created_at: new Date().toISOString()
              });
            }
          }

          // 1. Finalize Balance Deduction (Move from pendingLocked to real deduction)
          await supabaseService.updateWalletBalance(tx.uid, tx.currency, -amountToDeduct, -amountToDeduct);

          // 2. Update status
          await supabaseService.updateDocument('transactions', tx.id, { 
            status: 'completed', 
            completed_at: new Date().toISOString(),
            updated_at: new Date().toISOString() 
          });

          // 3. Process Sub-Admin Commission
          await supabaseService.processSubAdminCommission(tx, latestSaBalance, usdRates);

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
              supabaseService.getCollection('transactions').then(data => {
                setRequests(data.filter((tx: any) => tx.type?.toLowerCase() === 'exchange'));
                setLoading(false);
              });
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

        <DialogFooter className="gap-3 mt-4">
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
