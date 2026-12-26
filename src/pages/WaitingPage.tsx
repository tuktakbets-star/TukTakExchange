import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { supabaseService, supabase } from '../lib/supabaseService';
import { useUsdRates } from '../hooks/useUsdRates';
import { roundByCurrency } from '../lib/currencyConfig';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Clock, 
  CheckCircle2, 
  XCircle, 
  ArrowLeft, 
  MessageSquare,
  Copy,
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
  Trash2,
  Trophy,
  AlertTriangle,
  Loader2,
  Smartphone,
  Download,
  Eye,
  RefreshCw,
  Building2,
  QrCode,
  FileImage,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter
} from '@/components/ui/dialog';
import { Card, CardContent } from '@/components/ui/card';

function getEmbedUrl(url: string | null) {
  if (!url) return null;
  if (url.includes('youtube.com/embed/')) return url;
  if (url.includes('youtube.com/watch?v=')) {
    const id = url.split('v=')[1]?.split('&')[0];
    return `https://www.youtube.com/embed/${id}`;
  }
  if (url.includes('youtu.be/')) {
    const id = url.split('youtu.be/')[1]?.split('?')[0];
    return `https://www.youtube.com/embed/${id}`;
  }
  return null;
}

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
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { ImageViewer } from '@/components/ImageViewer';
import { DisputeChat } from '@/components/DisputeChat';
import { AgentWaitScreen } from '@/components/AgentWaitScreen';

export default function WaitingPage() {
  const { t, i18n } = useTranslation();
  const { txId } = useParams();
  const navigate = useNavigate();
  const { usdRates, convert } = useUsdRates();
  const [tx, setTx] = useState<any>(null);
  const [timeLeft, setTimeLeft] = useState(1800); // 30 minutes in seconds
  const [loading, setLoading] = useState(true);
  const [viewerSrc, setViewerSrc] = useState<string | null>(null);
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const [qrLoadError, setQrLoadError] = useState(false);
  const [adminProofError, setAdminProofError] = useState(false);

  useEffect(() => {
    setQrLoadError(false);
  }, [tx?.admin_payment_qr, tx?.adminPaymentQr]);

  useEffect(() => {
    setAdminProofError(false);
  }, [tx?.adminProof, tx?.admin_proof]);
  const [autoCompleteTime, setAutoCompleteTime] = useState(600); // 10 minutes in seconds
  const [isConfirming, setIsConfirming] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [showPasswordDialog, setShowPasswordDialog] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChatOpen, setIsChatOpen] = useState(false);
  const { profile } = useAuth();

  const [s2ProofFile, setS2ProofFile] = useState<File | null>(null);
  const [s2ProofPreview, setS2ProofPreview] = useState<string | null>(null);
  const [s2TransactionId, setS2TransactionId] = useState('');
  const [s2Submitting, setS2Submitting] = useState(false);
  const [s2TimeLeft, setS2TimeLeft] = useState(600); // 10 minutes total
  const [howToPayVideoUrl, setHowToPayVideoUrl] = useState<string | null>(null);
  const [depositInstructions, setDepositInstructions] = useState<string | null>(null);
  const [agentAcceptTimeoutSec, setAgentAcceptTimeoutSec] = useState<number>(180);
  const [retryStartedAt, setRetryStartedAt] = useState<string | null>(null);
  const [isRetryingWait, setIsRetryingWait] = useState(false);

  const isWaitingPaymentInfo = tx?.status === 'waiting_payment_info';
  const isWaitingUserPayment = tx?.status === 'waiting_user_payment';

  useEffect(() => {
    if (!tx) return;
    const fetchVideoSettings = async () => {
      try {
        const isCashIn = tx.type === 'cash_in' || tx.type === 'cashin' || tx.type === 'cash_out';
        const key = isCashIn ? 'cash_in_settings' : 'add_money_settings';
        const { data } = await supabaseService.client
          .from('admin_settings')
          .select('value')
          .eq('key', key)
          .maybeSingle();
        
        if (data?.value) {
          const videoUrl = data.value.how_to_pay_video_url || data.value.howToPayVideoUrl || null;
          setHowToPayVideoUrl(videoUrl);
          setDepositInstructions(data.value.instructions || null);
          const rawTimeout = Number(
            data.value.agentAcceptTimeoutSec ?? data.value.agent_accept_timeout_sec
          );
          if (Number.isFinite(rawTimeout) && rawTimeout >= 60) {
            setAgentAcceptTimeoutSec(Math.min(600, Math.round(rawTimeout)));
          }
        }
      } catch (err) {
        console.error("Failed to fetch custom how to pay video", err);
      }
    };
    fetchVideoSettings();
  }, [tx?.type]);

  useEffect(() => {
    if (tx?.status === 'waiting_user_payment') {
      const submittedAt = tx.admin_payment_info_submitted_at || tx.adminPaymentInfoSubmittedAt || tx.payment_info_provided_at || tx.updated_at || tx.updatedAt || tx.created_at || tx.createdAt;
      if (submittedAt) {
        const interval = setInterval(() => {
          const start = new Date(submittedAt).getTime();
          const now = new Date().getTime();
          const elapsed = Math.floor((now - start) / 1000);
          const remaining = Math.max(0, 600 - elapsed); // 10 minutes countdown
          setS2TimeLeft(remaining);
          
          if (remaining <= 0) {
            clearInterval(interval);
            toast.error("Time limit exceeded! Order automatically cancelled.");
            handleCancel();
          }
        }, 1000);
        return () => clearInterval(interval);
      }
    }
  }, [tx?.status, tx]);

  const handleS2ConfirmMethod = async () => {
    if (!txId || !tx) return;
    if (!s2ProofFile) {
      toast.error('Please upload your payment screenshot!');
      return;
    }
    setS2Submitting(true);
    try {
      const receiptUrl = await supabaseService.uploadFile(s2ProofFile);
      const res = await supabaseService.updateDocument('transactions', txId, {
        status: 'processing',
        proofUrl: receiptUrl,
        transactionCode: s2TransactionId || null,
        updatedAt: new Date().toISOString()
      });
      
      if (res.success) {
        toast.success('Your payment screenshot has been uploaded. Waiting for manual approval.');
        setTx({
          ...tx,
          status: 'processing',
          proofUrl: receiptUrl,
          proof_url: receiptUrl,
          transactionCode: s2TransactionId || null,
          transaction_code: s2TransactionId || null,
          updatedAt: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });
      } else {
        toast.error('Failed to save payment status to database.');
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to submit details.');
    } finally {
      setS2Submitting(false);
    }
  };

  const status = tx?.status?.toLowerCase().trim();
  const isAssigned = !!(tx?.assigned_sub_admin_id || tx?.assignedSubAdminId);
  const isPurePending = status === 'pending' && !isAssigned;
  const isClaimedPending = status === 'pending' && isAssigned;
  const isAccepted = status === 'accepted';
  const isProcessing = status === 'processing';
  const isAnyProcessing = isAccepted || isProcessing;
  const isPaid = status === 'paid' || status === 'waiting_confirmation' || status === 'mark_as_paid';
  const isCompleted = status === 'completed' || status === 'approved';
  const isDisputed = status === 'disputed';
  const isCancelled = status === 'cancelled' || status === 'rejected' || status === 'failed';
  const isExchangeFlow = tx?.type === 'exchange' || tx?.type === 'withdraw' || tx?.type === 'recharge';
  const isAddMoneyType = tx?.type === 'add_money' || tx?.type === 'cash_in' || tx?.type === 'cashin';
  const showAgentWaitScreen = Boolean(
    tx &&
      isAddMoneyType &&
      (isWaitingPaymentInfo || isPurePending) &&
      !isDisputed &&
      !isCancelled &&
      !isCompleted
  );

  const waitRetryCountRef = useRef(0);

  const handleRetryWait = async () => {
    if (!txId || !tx) return;
    setIsRetryingWait(true);
    const nowIso = new Date().toISOString();
    waitRetryCountRef.current += 1;
    const retryCount = waitRetryCountRef.current;
    setRetryStartedAt(nowIso);
    try {
      await supabaseService.updateDocument('transactions', txId, {
        wait_retry_at: nowIso,
        updatedAt: nowIso,
      }).catch(() => {});
      setTx({ ...tx, wait_retry_at: nowIso, waitRetryAt: nowIso, updatedAt: nowIso });

      // Send a fresh Telegram alert every single time the user clicks "Wait Again"
      await fetch('/api/telegram-notifier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: 'order',
          waitRetry: true,
          skipDedupe: true,
          retryCount,
          record: {
            ...tx,
            id: txId,
            wait_retry_at: nowIso,
            waitRetry: true,
            retryCount,
          },
        }),
      }).catch(() => {});

      toast.success(
        (i18n.language || '').startsWith('en')
          ? 'Countdown restarted & agents notified again.'
          : 'টাইমার আবার শুরু হয়েছে এবং এজেন্টদের পুনরায় নোটিফিকেশন পাঠানো হয়েছে।'
      );
    } catch {
      // Keep local retry timestamp even if column is unavailable
    } finally {
      setIsRetryingWait(false);
    }
  };

  const handleAppealClick = async () => {
    if (!txId) return;
    try {
      // Immediately set status to disputed to stop all timers
      await supabaseService.updateDocument('transactions', txId, {
        status: 'disputed',
        updated_at: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      navigate(`/appeal/${txId}`);
    } catch (error) {
      navigate(`/appeal/${txId}`);
    }
  };

  const handleConfirmReceipt = async () => {
    if (!txId || !tx) return;

    setIsConfirming(true);
    try {
      const status = tx.status?.toLowerCase().trim();
      // Avoid double confirmation
      if (status === 'completed') {
        setShowPasswordDialog(false);
        navigate('/wallet');
        return;
      }

      const isAddMoney = tx.type === 'add_money' || tx.type === 'cash_in';
      const amount = tx.amount || 0;
      const totalToDeduct = tx.total_to_deduct || tx.totalToDeduct || amount;

      if (isAddMoney) {
        // ADD MONEY: User gets balance, Sub-Admin loses balance
        // 1. Update user balance (Increase)
        await supabaseService.updateWalletBalance(tx.uid, tx.currency, amount, 0);
      } else {
        // WITHDRAW/EXCHANGE/RECHARGE: User lost balance (was locked), Sub-Admin gains balance
        // 1. Finalize Balance Deduction (Unlock and finalize)
        await supabaseService.updateWalletBalance(tx.uid, tx.currency, -totalToDeduct, -totalToDeduct);
      }

      // 2. Update Sub-Admin Wallet Balance (If not already updated by operator panel)
      const saId = tx.assigned_sub_admin_id || tx.assignedSubAdminId;
      if (saId && tx.sub_admin_action !== 'finalize_completed') {
        // Check if this exchange order was handed over to Admin
        let isAdminHandoverExchange = false;
        if (tx.type === 'exchange' || tx.type === 'exchange_money') {
          const { map: payReqMap } = await supabaseService.getExchangePaymentRequests();
          const payReq = payReqMap[txId];
          isAdminHandoverExchange = Boolean(payReq && (payReq.status === 'paid' || payReq.status === 'requested'));
        }

        if (isAdminHandoverExchange) {
          // Handover rule: User's balance goes to Admin's account; Operator balance does NOT go minus.
          const adminUid = await supabaseService.getPrimaryAdminUid();
          if (adminUid) {
            await supabaseService.updateWalletBalance(adminUid, tx.currency, totalToDeduct, 0);
          }
          const ledger = await supabaseService.getOperatorLedgerBalance(saId, usdRates);
          await supabaseService.processSubAdminCommission(tx, ledger.totalBalance, usdRates, {
            isAdminHandover: true,
          });
        } else {
          const { data: subAdmin } = await supabaseService.getDocument('sub_admins', saId);
          if (subAdmin) {
            const ledger = await supabaseService.getOperatorLedgerBalance(saId, usdRates);
            const currentBal = ledger.totalBalance;
            const saCurrency = ledger.opCurr;

            // Logic:
            // - Add Money/Cash In = Debit (Decrease)
            // - Self-paid Exchange/Withdraw/Recharge = Credit (Increase)
            const isAddMoneyOrder = tx.type === 'add_money' || tx.type === 'cash_in';
            const isDebit = isAddMoneyOrder;

            const baseAmount = Number(tx.amount || 0);
            const sourceCurr = String(tx.currency || 'USD').toUpperCase();
            const impactAmount = sourceCurr === saCurrency
              ? baseAmount
              : roundByCurrency(convert(baseAmount, sourceCurr, saCurrency), saCurrency);

            const delta = isDebit ? -impactAmount : impactAmount;
            const newSaBalance = roundByCurrency(currentBal + delta, saCurrency);

            await supabaseService.updateDocument('sub_admins', saId, {
              walletBalance: newSaBalance,
              wallet_balance: newSaBalance,
              ...(saCurrency === 'VND' ? { vndBalance: newSaBalance, vnd_balance: newSaBalance } : {}),
              last_order_id: txId,
              updated_at: new Date().toISOString()
            });

            // Log Order Deduction/Addition
            await supabaseService.addDocument('sub_admin_wallet_transactions', {
              sub_admin_id: saId,
              type: isDebit ? 'debit' : 'credit',
              amount: Math.abs(delta),
              currency: saCurrency,
              reason: `Order #${txId} completed (${baseAmount} ${sourceCurr} -> ${Math.abs(impactAmount)} ${saCurrency})`,
              order_id: txId,
              balance_after: newSaBalance,
              created_at: new Date().toISOString()
            });

            // Process 100% Operator Commission for self-paid orders
            await supabaseService.processSubAdminCommission(tx, newSaBalance, usdRates, {
              isAdminHandover: false,
            });
          }
        }
      }

      // Finalize transaction status
      await supabaseService.updateDocument('transactions', txId, { 
        status: 'completed',
        updated_at: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });

      setShowPasswordDialog(false);
      toast.success('Transaction completed successfully!');
      
      // Delay navigation slightly to show success state
      setTimeout(() => {
        navigate('/wallet');
      }, 1500);
    } catch (error) {
      toast.error('Failed to complete transaction');
      setIsConfirming(false);
    }
  };

  useEffect(() => {
    if (!txId) return;

    // Standard fetch + setup re-fetch interval as fallback for realtime
    const fetchData = async () => {
      const { data } = await supabaseService.getDocument('transactions', txId);
      if (data) {
        setTx(data);
        setLoading(false);
      }
    };
    
    fetchData();
    const interval = setInterval(fetchData, 15000); // Pulse every 15s

    const unsub = supabaseService.subscribeToDocument('transactions', txId, (data) => {
      if (data) {
        setTx(data);
      }
      setLoading(false);
    });

    return () => {
      clearInterval(interval);
      unsub();
    };
  }, [txId]);

  useEffect(() => {
    if (!tx) return;

    const getSafeTime = (val: any) => {
      if (!val) return null;
      let d: Date;
      if (typeof val === 'string') {
        d = new Date(val);
      } else if (typeof val === 'object' && val !== null) {
        if (val.toDate && typeof val.toDate === 'function') d = val.toDate();
        else if (val.seconds) d = new Date(val.seconds * 1000);
        else d = new Date(val as any);
      } else if (typeof val === 'number') {
        d = new Date(val);
      } else {
        d = new Date(val);
      }
      return isNaN(d.getTime()) ? null : d.getTime();
    };

    const now = new Date().getTime();
    
    // If transaction is already old, calculate remaining time
    const createdAt = getSafeTime(tx.created_at || tx.createdAt);
    if (createdAt) {
      const elapsed = Math.floor((now - createdAt) / 1000);
      const remaining = Math.max(0, 1800 - elapsed);
      if (!isNaN(remaining)) setTimeLeft(remaining);

      {/* Also set auto-complete timer if paid/waiting confirmation */}
      const s = tx.status?.toLowerCase().trim();
      if (s === 'paid' || s === 'waiting_confirmation' || s === 'mark_as_paid') {
        const paidAtStr = tx.paid_at || tx.paidAt;
        if (paidAtStr) {
          const paidAt = getSafeTime(paidAtStr);
          if (paidAt) {
            const paidElapsed = Math.floor((now - paidAt) / 1000);
            const paidRemaining = Math.max(0, 600 - paidElapsed); // 10 mins
            if (!isNaN(paidRemaining)) setAutoCompleteTime(paidRemaining);
          } else {
            setAutoCompleteTime(600);
          }
        } else {
          setAutoCompleteTime(600);
        }
      }
    } else {
      // Fallback if no creation time yet
      setTimeLeft(1800);
    }
  }, [tx]);

  useEffect(() => {
    // Auto-redirect to wallet after 5 seconds if transaction is in a terminal state
    const s = tx?.status?.toLowerCase().trim();
    // 'completed' and 'approved' are terminal states that trigger auto-redirect to wallet
    const terminalStates = ['completed', 'approved', 'cancelled', 'rejected', 'expired', 'failed'];
    
    // Safety check: if it's still waiting for user confirmation, DO NOT redirect
    if (isPaid) return;
    
    if (s && terminalStates.includes(s)) {
      const timer = setTimeout(() => {
        navigate('/wallet');
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [tx?.status, navigate]);

  useEffect(() => {
    const s = tx?.status?.toLowerCase().trim();
    const activeStates = ['pending', 'processing', 'accepted'];
    if (showAgentWaitScreen) return;
    if (timeLeft <= 0 && s === 'pending' && !isDisputed) {
      handleCancel();
      return;
    }
    if (timeLeft <= 0 || !activeStates.includes(s) || isDisputed) return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [timeLeft, tx?.status, txId, isDisputed, showAgentWaitScreen]);

  useEffect(() => {
    const s = tx?.status?.toLowerCase().trim();
    if ((s !== 'paid' && s !== 'waiting_confirmation' && s !== 'mark_as_paid') || isDisputed) return;

    const timer = setInterval(() => {
      setAutoCompleteTime((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          // Auto-confirm receipt
          handleConfirmReceipt();
          return 0;
        }
        // User alert sound/effect at 2 minutes (120s)
        if (prev === 121) {
           toast.error(t('danger_alert_complete', 'DANGER: Order will auto-complete in 2 minutes!'), {
             duration: 10000,
             position: 'top-center'
           });
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [tx?.status, txId, isDisputed]);
 // Added txId to dependency to ensure it works properly if tx changes

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success('Copied to clipboard');
  };

  const handleCancel = async () => {
    if (!txId || !tx) return;
    try {
      const currentStatus = tx.status?.trim();
      const cancelableStatuses = ['pending', 'disputed', 'waiting_payment_info', 'waiting_user_payment'];
      if (!cancelableStatuses.includes(currentStatus)) {
        toast.error('Cannot cancel an accepted order');
        return;
      }

      // Atomically transition to cancelled first so concurrent timeout/cancel never double-refunds
      const { data: updatedRows, error: cancelErr } = await (supabase as any)
        .from('transactions')
        .update({
          status: 'cancelled',
          updated_at: new Date().toISOString()
        })
        .eq('id', txId)
        .in('status', cancelableStatuses)
        .select('id');

      if (cancelErr || !updatedRows || updatedRows.length === 0) {
        toast.info('Order status already updated');
        navigate('/dashboard');
        return;
      }

      // Refund locked balance only if THIS call cancelled the order
      const needsRefund = tx.type === 'withdraw' || tx.type === 'exchange' || tx.type === 'recharge' || tx.type === 'cash_out';
      if (needsRefund) {
        const amount = tx.amount || 0;
        const totalToDeduct = tx.total_to_deduct || tx.totalToDeduct || amount;
        await supabaseService.updateWalletBalance(tx.uid, tx.currency, 0, -totalToDeduct);
      }

      toast.success('Transaction cancelled and refunded');
      navigate('/wallet');
    } catch (error) {
      toast.error('Failed to cancel transaction');
    }
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">Loading...</div>;
  if (!tx) return <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">Transaction not found</div>;

  if (showAgentWaitScreen) {
    return (
      <>
        <AgentWaitScreen
          tx={tx}
          txId={txId}
          timeoutSeconds={agentAcceptTimeoutSec}
          retryStartedAt={retryStartedAt}
          howToPayVideoUrl={howToPayVideoUrl}
          instructions={depositInstructions}
          isRetrying={isRetryingWait}
          isBn={!(i18n.language || '').toLowerCase().startsWith('en')}
          onBack={() => navigate('/wallet')}
          onSupport={() => navigate('/messages')}
          onOpenImage={(src) => {
            setViewerSrc(src);
            setIsViewerOpen(true);
          }}
          onCancel={handleCancel}
          onRetryWait={handleRetryWait}
        />
        <ImageViewer
          isOpen={isViewerOpen}
          onClose={() => setIsViewerOpen(false)}
          src={viewerSrc}
          alt="Deposit Guide"
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white p-4 md:p-8">
      <div className="max-w-2xl mx-auto space-y-8 pt-12">
        <div className="flex items-center justify-between">
          <Button variant="ghost" onClick={() => navigate('/wallet')} className="text-slate-400 hover:text-white">
            <ArrowLeft className="w-4 h-4 mr-2" />
            {t('backToHome')}
          </Button>
          <Badge variant="outline" className="border-white/10 text-slate-400">
            TX ID: {txId?.substring(0, 8)}
          </Badge>
        </div>

        <div className="text-center space-y-6">
          <div className="relative inline-block">
            <div className={cn(
              "w-28 h-28 rounded-full flex items-center justify-center mx-auto mb-2 relative z-10",
              (isPurePending || isClaimedPending || isAnyProcessing || isPaid) ? "bg-blue-500/10 text-blue-500" :
              isCompleted ? "bg-green-500/20 text-green-500" :
              (isDisputed || isCancelled) ? "bg-red-500/20 text-red-500" :
              "bg-red-500/10 text-red-500"
            )}>
              {(isPurePending || isClaimedPending || isAnyProcessing || isPaid) ? <Clock className="w-14 h-14 animate-pulse" /> :
               isCompleted ? <Trophy className="w-14 h-14" /> :
               (isDisputed || isCancelled) ? <AlertTriangle className="w-14 h-14" /> :
               <XCircle className="w-14 h-14" />}
            </div>
            {(isPurePending || isClaimedPending || isAnyProcessing || isPaid) && (
              <div className="absolute inset-0 bg-blue-500/20 blur-3xl rounded-full animate-pulse"></div>
            )}
            {isCompleted && (
              <div className="absolute inset-0 bg-green-500/30 blur-3xl rounded-full"></div>
            )}
            {(isDisputed || isCancelled) && (
              <div className="absolute inset-0 bg-red-500/20 blur-3xl rounded-full"></div>
            )}
          </div>
          
          <div className="space-y-4">
                <h1 className="text-4xl font-display font-black tracking-tight">
                  {isWaitingPaymentInfo ? t('setting_up_receipt_details', 'Setting Up Receipt Details...') :
                   isWaitingUserPayment ? t('awaiting_your_transfer', 'Awaiting Your Transfer') :
                   isPurePending ? t('pending') :
                   isClaimedPending ? t('agent_found_awaiting_accept') :
                   isAccepted ? t('agent_accepted_processing') :
                   isProcessing ? t('processing_payment') :
                   isPaid ? t('paid_wait') :
                   isCompleted ? t('completed_header', 'Task Finished!') :
                   isDisputed ? t('disputed_header', 'Under Review') :
                   isCancelled ? t('cancelled_header', 'Cancelled') :
                   t('failed')}
                </h1>
            
            {isDisputed ? (
              <div className="space-y-6">
                <div className="p-8 bg-red-600/20 border-4 border-red-500 rounded-[3rem] animate-pulse shadow-[0_0_50px_rgba(239,68,68,0.3)] text-center space-y-4">
                  <AlertTriangle className="w-16 h-16 text-red-500 mx-auto" />
                  <div className="space-y-2">
                    <h2 className="text-3xl font-black text-red-500 uppercase tracking-tighter">Appeal in Progress</h2>
                    <p className="text-red-400 font-bold leading-tight">
                      Our support team is investigating your claim. All timers are paused.
                    </p>
                  </div>
                </div>
                
                <div className="p-6 glass-dark border border-white/5 rounded-3xl space-y-4">
                  <p className="text-sm text-center text-slate-400">
                    If the problem has been resolved and you have received your payment, you can confirm it below to release the order.
                  </p>
                  <Button 
                    className="w-full h-16 bg-green-600 hover:bg-green-500 text-white rounded-2xl font-bold flex items-center justify-center gap-2"
                    onClick={handleConfirmReceipt}
                  >
                    <CheckCircle2 className="w-6 h-6" />
                    I HAVE RECEIVED MY MONEY
                  </Button>
                </div>
              </div>
            ) : (
              <div className={cn(
                  "p-10 rounded-[3rem] border-4 transition-all duration-500 relative overflow-hidden",
                  isAccepted ? "bg-blue-600/20 border-blue-500 shadow-[0_0_50px_rgba(59,130,246,0.3)]" :
                  isPaid ? "bg-green-600/20 border-green-500 shadow-[0_0_50px_rgba(34,197,94,0.3)] scale-105" :
                  "bg-white/5 border-white/5"
              )}>
                  {/* Decorative background glow */}
                  {(isAccepted || isPaid) && (
                      <motion.div 
                        animate={{ opacity: [0.1, 0.3, 0.1] }}
                        transition={{ duration: 2, repeat: Infinity }}
                        className="absolute inset-0 bg-gradient-to-br from-white/20 to-transparent pointer-events-none" 
                      />
                  )}

                  <p className={cn(
                      "font-black leading-tight tracking-tight text-center uppercase mb-2 text-xs opacity-50",
                      (isAnyProcessing || isPaid) ? "text-white" : "text-slate-500"
                  )}>
                    Current Status Info
                  </p>

                  <p className={cn(
                      "font-black leading-tight tracking-tight text-center",
                      (isAnyProcessing || isPaid || isClaimedPending) ? "text-3xl sm:text-4xl text-white" : "text-xl text-slate-400"
                  )}>
                    {isWaitingPaymentInfo ? t('waiting_payment_info_desc_v2', 'Please stay on this page. The operator is setting up the bank/wallet information for your transfer.') :
                     isWaitingUserPayment ? t('waiting_user_payment_desc_v2', 'The operator has submitted the payment details. Please transfer the funds within 5 minutes and upload your screenshot below.') :
                     isPurePending ? t('pending_desc') :
                     isClaimedPending ? t('claimed_pending_desc') :
                     isAccepted ? t('accepted_status_desc') :
                     isProcessing ? t('processing_status_desc') :
                     isPaid ? t('paid_status_desc') :
                     isCompleted ? t('completed_desc') :
                     isDisputed ? t('disputed_desc') :
                     isCancelled ? t('cancelled_desc') :
                     t('failed')}
                  </p>
                  
                  {(isAnyProcessing || isPaid || isClaimedPending) && (
                      <div className="mt-6 flex items-center justify-center gap-2">
                          <div className="flex gap-1">
                              <span className="w-1.5 h-1.5 bg-brand-blue rounded-full animate-bounce [animation-delay:-0.3s]"></span>
                              <span className="w-1.5 h-1.5 bg-brand-blue rounded-full animate-bounce [animation-delay:-0.15s]"></span>
                              <span className="w-1.5 h-1.5 bg-brand-blue rounded-full animate-bounce"></span>
                          </div>
                          <p className="text-xs uppercase tracking-[0.3em] font-black text-slate-500">
                              {isClaimedPending ? 'Agent Assigning' : 
                               isAccepted ? 'Accepting Order' : 
                               isProcessing ? 'Processing Order' :
                               'Confirmation Required'}
                          </p>
                      </div>
                  )}
              </div>
            )}
          </div>
        </div>

        {isWaitingPaymentInfo && (
          <Card className="glass-dark border-cyan-500/20 rounded-[2rem] overflow-hidden p-8 text-center space-y-6">
            <div className="w-16 h-16 bg-cyan-500/10 rounded-full flex items-center justify-center mx-auto animate-pulse">
              <Clock className="w-8 h-8 text-cyan-400" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-bold text-white">{t('pending_operator_action', 'Pending Operator Action')}</h3>
              <p className="text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
                {t('pending_operator_desc', 'The operator has been assigned to your order. They are currently allocating a destination wallet or bank account for your transfer. Please stay on this page; it will update automatically as soon as details are ready.')}
              </p>
            </div>
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-cyan-500/10 text-cyan-400 text-xs font-bold uppercase tracking-widest rounded-full">
              <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping"></span>
              {t('waiting_for_bank_details', 'Waiting for bank details')}
            </div>
          </Card>
        )}

        {howToPayVideoUrl && !isCompleted && !isCancelled && !isDisputed && (
          <Card className="glass-dark border-white/5 rounded-[2rem] overflow-hidden p-6 space-y-3">
            <p className="text-sm font-bold text-white flex items-center gap-2 text-left">
              <Smartphone className="w-5 h-5 text-amber-500" />
              ডিপোজিট বা পেমেন্ট টিউটোরিয়াল (টিউটোরিয়াল ভিডিও)
            </p>
            {getEmbedUrl(howToPayVideoUrl) ? (
              <iframe 
                src={getEmbedUrl(howToPayVideoUrl)!} 
                className="w-full aspect-video rounded-xl border border-white/5" 
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" 
                allowFullScreen
              />
            ) : (
              <video 
                src={cleanMediaUrl(howToPayVideoUrl)} 
                controls 
                className="w-full aspect-video rounded-xl border border-white/5 bg-black"
                key={cleanMediaUrl(howToPayVideoUrl)}
              />
            )}
          </Card>
        )}

        {isWaitingUserPayment && (
          <Card className="glass-dark border-amber-500/30 rounded-[2rem] overflow-hidden p-8 space-y-6">
            <div className="p-4 bg-amber-500/5 border border-amber-500/20 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex gap-3 items-start text-left">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs text-amber-500 font-bold uppercase tracking-wider">{t('payment_window_open', 'Payment Window Is Open')}</p>
                  <p className="text-[11px] text-slate-450 leading-relaxed max-w-sm">
                    {t('payment_window_desc', 'Please transfer the exact amount and upload your receipt file within 5 minutes to avoid automatic session timeout.')}
                  </p>
                </div>
              </div>
              <div className="bg-black/40 px-4 py-2 rounded-xl border border-white/5 flex flex-col items-center shrink-0">
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest leading-none mb-1">{t('time_remaining', 'Time Remaining')}</span>
                <span className={cn(
                  "text-2xl font-black font-mono tabular-nums leading-none",
                  s2TimeLeft <= 300 ? "text-red-500 animate-pulse" : "text-amber-400"
                )}>
                  {Math.floor(s2TimeLeft / 60)}:{(s2TimeLeft % 60).toString().padStart(2, '0')}
                </span>
              </div>
            </div>

            {/* Critical Bengali Warning Box */}
            <div className="p-4 bg-red-600/10 border-2 border-red-500/30 rounded-2xl text-left space-y-2 mt-4">
              <p className="text-red-500 font-bold text-sm flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 animate-pulse text-red-500" />
                জরুরী সতর্কবার্তা / CRITICAL WARNING
              </p>
              <div className="text-xs text-slate-300 space-y-2 leading-relaxed">
                <p>
                  ১. <strong>অবশ্যই সঠিক ammount লিখবেন।</strong> পেমেন্ট করার সময় এক টাকাও কম বা বেশি পাঠাবেন না।
                </p>
                <p>
                  ২. অবশ্যই <span className="text-yellow-400 font-bold underline">Required Reference Message / Notes</span> টা পেমেন্ট করার সময় রেফারেন্স বা নোটে লিখবেন। এটি না লিখলে বা ভুল লিখলে <strong>অর্ডার ক্যান্সেল করা হবে এবং কোনো রিফান্ড দেওয়া হবে না।</strong>
                </p>
                <p>
                  ৩. <strong>৫ মিনিটের মধ্যে</strong> ট্রানজেকশন সফল করে পেমেন্ট প্রুফ ও স্ক্রিনশট সাবমিট করতে হবে, অন্যথায় অর্ডার ক্যান্সেল হয়ে যাবে।
                </p>
                <p>
                  ৪. কোনো প্রকার জালিয়াতি বা ফেক স্ক্রিনশট দেওয়ার চেষ্টা করবেন না, অন্যথায় <strong>অ্যাকাউন্ট চিরতরে ব্লক করে দেওয়া হবে।</strong>
                </p>
              </div>
            </div>

            <div className="space-y-4 pt-2">
              <h3 className="text-lg font-bold text-white flex items-center gap-2 pb-2 border-b border-white/5">
                <Building2 className="w-5 h-5 text-amber-400" />
                {t('official_deposit_target', 'Official Deposit Target')}
              </h3>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Destination Details */}
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 text-left">
                    <div className="p-4 bg-white/5 rounded-xl border border-white/10">
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest block mb-0.5">{t('destination_bank_method', 'Destination Bank / Method')}</span>
                      <span className="text-sm font-bold text-white">{tx.admin_bank_name || tx.adminBankName || 'Operator Selected Method'}</span>
                    </div>
                    <div className="p-4 bg-white/5 rounded-xl border border-white/10 relative group">
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest block mb-0.5">{t('account_number_id', 'Account Number / ID')}</span>
                      <span className="text-sm font-semibold font-mono text-white break-all">{tx.admin_account_number || tx.adminAccountNumber}</span>
                      <button 
                        onClick={() => {
                          navigator.clipboard.writeText(tx.admin_account_number || tx.adminAccountNumber || '');
                          toast.success('Account number copied!');
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-lg bg-white/5 opacity-50 hover:opacity-100 transition-opacity"
                        title="Copy to clipboard"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="p-4 bg-white/5 rounded-xl border border-white/10">
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest block mb-0.5">{t('account_holder_name', 'Account Holder Name')}</span>
                      <span className="text-sm font-bold text-white">{tx.admin_account_holder || tx.adminAccountHolder || 'TukTak Authorized Agent'}</span>
                    </div>
                    {(tx.admin_transaction_message || tx.adminTransactionMessage) && (
                      <div className="p-4 bg-blue-500/5 border border-blue-500/25 rounded-xl">
                        <span className="text-[10px] text-cyan-400 font-bold uppercase tracking-widest block mb-0.5 font-bold">{t('required_reference_message', 'Required Reference Message / Notes')}</span>
                        <span className="text-xs font-bold text-white">{tx.admin_transaction_message || tx.adminTransactionMessage}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* QR and Upload Section */}
                <div className="space-y-4 flex flex-col justify-center">
                  {(() => {
                    const rawQr = String(tx.admin_payment_qr || tx.adminPaymentQr || '').trim();
                    const qrSrc = rawQr && !rawQr.startsWith('blob:') ? cleanMediaUrl(rawQr) : '';
                    if (qrSrc && !qrLoadError) {
                      return (
                        <div
                          className="p-4 bg-slate-950 rounded-2xl border border-white/10 flex flex-col items-center justify-center cursor-pointer group hover:border-cyan-500/40 transition-colors"
                          onClick={() => {
                            setViewerSrc(qrSrc);
                            setIsViewerOpen(true);
                          }}
                        >
                          <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-2">{t('scan_qr_to_transfer', 'Scan QR to Transfer')}</span>
                          <img
                            src={qrSrc}
                            alt="Payment QR"
                            className="max-h-[180px] max-w-full rounded-lg object-contain bg-white p-1"
                            referrerPolicy="no-referrer"
                            onError={() => setQrLoadError(true)}
                          />
                          <span className="text-[10px] text-cyan-400/80 font-medium mt-2 group-hover:text-cyan-300">
                            বড় করে দেখতে ট্যাপ করুন
                          </span>
                        </div>
                      );
                    }
                    if (rawQr) {
                      return (
                        <div className="p-5 bg-amber-500/5 rounded-2xl border border-dashed border-amber-500/30 text-center flex flex-col items-center justify-center h-full gap-2">
                          <AlertTriangle className="w-7 h-7 text-amber-400" />
                          <span className="text-xs text-amber-200 font-semibold leading-relaxed">
                            অপারেটরের দেওয়া ছবিটি লোড করা যায়নি। পাশের অ্যাকাউন্ট নম্বর ব্যবহার করুন অথবা অপারেটরের সাথে চ্যাটে যোগাযোগ করুন।
                          </span>
                        </div>
                      );
                    }
                    return (
                      <div className="p-6 bg-white/5 rounded-2xl border border-dashed border-white/10 text-center flex flex-col items-center justify-center h-full">
                        <QrCode className="w-8 h-8 text-slate-700 mb-2 animate-pulse" />
                        <span className="text-xs text-slate-500 font-bold">{t('auto_qr_not_generated', 'Automatic QR code not generated.')}</span>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Proof Upload Module */}
            <div className="mt-6 pt-6 border-t border-white/5 space-y-4 text-left">
              <h4 className="text-sm font-bold text-white">{t('upload_proof_of_transfer', 'Upload Your Proof of Transfer')}</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div 
                  className={cn(
                    "border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all flex flex-col justify-center",
                    s2ProofFile ? "border-amber-500 bg-amber-500/5" : "border-white/10 hover:border-amber-500/40"
                  )}
                  onClick={() => document.getElementById('s2-client-proof-upload')?.click()}
                >
                  <input 
                    type="file" 
                    className="hidden" 
                    id="s2-client-proof-upload" 
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        setS2ProofFile(file);
                        setS2ProofPreview(URL.createObjectURL(file));
                      }
                    }}
                  />
                  <div className="flex flex-col items-center gap-2">
                    <FileImage className={cn("w-8 h-8", s2ProofFile ? "text-amber-400" : "text-slate-600")} />
                    <p className="text-xs font-bold text-slate-300">{s2ProofFile ? s2ProofFile.name : t('select_screenshot', 'Select Screenshot')}</p>
                    <p className="text-[10px] text-slate-500">{t('supported_formats', 'Supported formats: JPEG, PNG')}</p>
                  </div>
                </div>

                {s2ProofPreview ? (
                  <div className="relative aspect-video rounded-2xl bg-black border border-white/5 overflow-hidden">
                    <img src={s2ProofPreview} alt="Receipt Preview" className="w-full h-full object-contain p-2" referrerPolicy="no-referrer" />
                  </div>
                ) : (
                  <div className="border border-white/5 bg-white/5 rounded-2xl p-4 flex flex-col items-center justify-center text-center">
                    <p className="text-xs text-slate-500">{t('preview_appear_here', 'Pre-upload preview will appear here')}</p>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 mt-4">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest pl-1">{t('transaction_ref_code', 'Transaction Ref Code/ID (Optional)')}</label>
                <Input 
                  placeholder="e.g. TRX9876543"
                  value={s2TransactionId}
                  onChange={(e) => setS2TransactionId(e.target.value)}
                  className="h-12 bg-white/5 border-white/10 text-white rounded-xl text-xs font-mono"
                />
              </div>

              <Button
                onClick={handleS2ConfirmMethod}
                disabled={s2Submitting || !s2ProofFile}
                className="w-full h-14 bg-amber-500 hover:bg-amber-400 text-white rounded-xl font-bold font-mono text-xs shadow-lg shadow-amber-500/10 mt-6"
              >
                {s2Submitting ? t('uploading_receipt', 'Uploading Receipt...') : t('confirm_transfer_submit_receipt', 'CONFIRM TRANSFER & SUBMIT RECEIPT')}
              </Button>
            </div>
          </Card>
        )}

        {isAnyProcessing && (
          <Card className="bg-blue-500/5 border border-blue-500/20 rounded-3xl p-6 text-center">
            <p className="text-sm font-medium text-blue-400 animate-pulse">
              Admin will pay you within 15 minutes. Please wait.
            </p>
          </Card>
        )}

        {isPaid && (
           <Card className="glass-dark border-brand-blue/40 rounded-[2rem] overflow-hidden shadow-2xl shadow-blue-600/10">
            <CardContent className="p-8 space-y-6">
              <div className="text-center space-y-2">
                <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto mb-2" />
                <h3 className="text-xl font-bold">
                  {isExchangeFlow ? t('payment_sent_header', 'Money Sent!') : 'Balance Ready!'}
                </h3>
                <p className="text-sm text-slate-400">
                  {isExchangeFlow ? t('check_bank_for_amount', { 
                    bank: (tx.receiver_info?.bankName || tx.receiverInfo?.bankName), 
                    amount: (tx.target_amount || tx.targetAmount), 
                    currency: (tx.target_currency || tx.targetCurrency) 
                  }) : 'Admin has processed your request. Please check your wallet balance and confirm.'}
                </p>
                 <div className={cn(
                   "mt-4 p-8 rounded-[2.5rem] transition-all duration-500 flex flex-col items-center justify-center space-y-4",
                   autoCompleteTime <= 120 
                    ? "bg-red-500/20 border-4 border-red-500 animate-pulse shadow-[0_0_40px_rgba(239,68,68,0.5)]" 
                    : "bg-white/5 border border-white/10"
                 )}>
                   <div className="text-center">
                     <p className={cn(
                       "text-xs md:text-sm uppercase tracking-[0.6em] font-black mb-4",
                       autoCompleteTime <= 120 ? "text-red-400" : "text-slate-500"
                     )}>
                       {t('auto_complete_timer', 'Auto-Complete Timer')}
                     </p>
                     <p className={cn(
                       "text-8xl md:text-[12rem] font-display font-black tracking-tighter tabular-nums drop-shadow-[0_0_30px_rgba(255,255,255,0.2)] leading-none",
                       autoCompleteTime <= 120 ? "text-red-500 scale-105 animate-pulse" : "text-white"
                     )}>
                       {formatTime(autoCompleteTime)}
                     </p>
                   </div>

                   <p className={cn(
                     "text-xs font-bold text-center leading-relaxed max-w-[200px]",
                     autoCompleteTime <= 120 ? "text-red-400" : "text-slate-400"
                   )}>
                     {t('auto_complete_warning_text', 'Order will complete automatically when this reaches zero.')}
                   </p>

                   {autoCompleteTime <= 120 && (
                     <div className="flex items-center gap-2 px-4 py-2 bg-red-500 text-white rounded-full animate-bounce">
                       <AlertTriangle className="w-4 h-4" />
                       <p className="text-[10px] font-black uppercase tracking-widest">
                         URGENT ACTION REQUIRED
                       </p>
                     </div>
                   )}
                 </div>
              </div>

              {(() => {
                const rawAdminProof = String(tx.adminProof || tx.admin_proof || '').trim();
                const adminProofSrc =
                  rawAdminProof && !rawAdminProof.startsWith('blob:')
                    ? cleanMediaUrl(rawAdminProof)
                    : '';
                if (!rawAdminProof) return null;
                if (adminProofSrc && !adminProofError) {
                  return (
                    <div className="space-y-3">
                      <p className="text-xs font-bold text-slate-500 uppercase tracking-widest text-center">Payment Receipt</p>
                      <div
                        className="aspect-video rounded-2xl bg-black/40 border border-white/5 overflow-hidden relative group cursor-pointer"
                        onClick={() => {
                          setViewerSrc(adminProofSrc);
                          setIsViewerOpen(true);
                        }}
                      >
                        <img
                          src={adminProofSrc}
                          alt="Admin Proof"
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                          onError={() => setAdminProofError(true)}
                        />
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <div className="flex flex-col items-center gap-2">
                            <Eye className="w-10 h-10 text-white" />
                            <p className="text-sm font-bold text-white uppercase tracking-widest">Enlarge Proof</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }
                return (
                  <div className="p-4 rounded-2xl bg-amber-500/5 border border-dashed border-amber-500/30 flex items-center justify-center gap-2 text-amber-200 text-xs font-semibold text-center">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>পেমেন্ট প্রুফ ছবিটি লোড করা যায়নি। প্রয়োজনে অপারেটরের সাথে চ্যাটে যোগাযোগ করুন।</span>
                  </div>
                );
              })()}

              <div className="flex flex-col gap-3">
                <Button 
                  className={cn(
                    "w-full h-20 rounded-3xl font-black text-xl transition-all duration-500",
                    isConfirming ? "bg-slate-800 text-slate-500" : "bg-green-600 hover:bg-green-500 text-white shadow-[0_20px_50px_rgba(34,197,94,0.3)] hover:scale-[1.02] active:scale-95"
                  )}
                  onClick={handleConfirmReceipt}
                  disabled={isConfirming}
                >
                  {isConfirming ? (
                    <div className="flex items-center gap-3">
                      <RefreshCw className="w-6 h-6 animate-spin" />
                      CONFIRMING...
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="w-8 h-8" />
                      {t('received_the_money', 'I RECEIVED THE MONEY')}
                    </div>
                  )}
                </Button>
                <div className="flex gap-4">
                  <Button 
                    variant="outline"
                    className="flex-1 h-14 border-red-500/20 bg-red-500/5 hover:bg-red-500/10 text-red-500 rounded-2xl font-bold"
                    onClick={handleAppealClick}
                  >
                    {t('not_received_appeal', 'Not Received (Appeal)')}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {(isPurePending || isClaimedPending || isProcessing || isAccepted) && (
          <Card className="glass-dark border-brand-blue/20 rounded-[2rem] overflow-hidden">
            <CardContent className="p-8 text-center space-y-6">
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-widest">{t('estimated_waiting_time')}</p>
                <p className="text-7xl md:text-8xl font-display font-black text-brand-blue tabular-nums tracking-tighter drop-shadow-[0_0_15px_rgba(59,130,246,0.3)]">
                  {formatTime(timeLeft)}
                </p>
              </div>
              
              <div className="w-full bg-white/5 h-2 rounded-full overflow-hidden">
                <motion.div 
                  initial={{ width: '105%' }}
                  animate={{ width: `${(timeLeft / 1800) * 100}%` }}
                  className="h-full bg-brand-blue"
                />
              </div>
            </CardContent>
          </Card>
        )}

        {/* Chat Section - Collapsible to avoid blocking the view */}
        {(isAnyProcessing || isPaid) && !isDisputed && (
          <div className="space-y-4">
             <Button 
                variant="ghost" 
                onClick={() => setIsChatOpen(!isChatOpen)}
                className="w-full h-14 bg-blue-500/10 border border-blue-500/20 rounded-2xl flex items-center justify-between px-6 hover:bg-blue-500/20"
              >
                <div className="flex items-center gap-3">
                  <MessageSquare className="w-5 h-5 text-brand-blue" />
                  <span className="font-bold text-sm">Direct Support Chat</span>
                </div>
                <Badge variant="outline" className="text-[10px] uppercase font-black border-blue-500/30 text-blue-500">
                  {isChatOpen ? 'Close Chat' : 'Open Chat'}
                </Badge>
             </Button>

             <AnimatePresence>
               {isChatOpen && (
                 <motion.div 
                   initial={{ opacity: 0, height: 0 }}
                   animate={{ opacity: 1, height: 'auto' }}
                   exit={{ opacity: 0, height: 0 }}
                   className="rounded-[2.5rem] overflow-hidden border border-white/5 glass-dark shadow-2xl h-[500px] relative"
                 >
                    <DisputeChat 
                      txId={txId!} 
                      subAdminId={tx.assigned_sub_admin_id} 
                      title="Direct Support Chat" 
                    />
                 </motion.div>
               )}
             </AnimatePresence>
          </div>
        )}

        {/* Pending state notice */}
        {isPurePending && !isCancelled && (
           <div className="p-8 bg-amber-500/5 border border-amber-500/10 rounded-[2rem] text-center space-y-4">
              <div className="w-16 h-16 bg-amber-500/10 rounded-full flex items-center justify-center mx-auto">
                 <Loader2 className="w-8 h-8 text-amber-500 animate-spin" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-amber-500 uppercase tracking-tight">Order Awaiting Staff</h3>
                <p className="text-slate-400 text-sm max-w-xs mx-auto">Once an official support agent accepts your order, the direct chat will open here.</p>
              </div>
           </div>
        )}

        <div className="grid md:grid-cols-2 gap-6">
          <Card className="glass-dark border-white/5 rounded-3xl p-6 space-y-4">
            <h3 className="font-bold text-slate-400 text-sm uppercase tracking-wider">{t('transaction_details')}</h3>
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-slate-500 text-sm">{t('amount')}</span>
                <span className="font-bold">{tx.amount?.toLocaleString()} {tx.currency}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 text-sm">Receiver Gets</span>
                <span className="font-bold text-brand-blue">{(tx.target_amount || tx.targetAmount)?.toLocaleString()} {(tx.target_currency || tx.targetCurrency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 text-sm">{t('type')}</span>
                <span className="capitalize font-bold text-slate-300">{tx.type}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 text-sm">{t('status')}</span>
                <Badge className={cn(
                  "capitalize rounded-full px-3 py-1 font-bold",
                  isCompleted ? "bg-green-500/20 text-green-500" :
                  isPurePending ? "bg-yellow-500/20 text-yellow-500" :
                  isClaimedPending ? "bg-orange-500/20 text-orange-500" :
                  isAnyProcessing ? "bg-blue-500/20 text-blue-500" :
                  isPaid ? "bg-green-600/20 text-green-400 animate-pulse border border-green-500/30" :
                  isDisputed ? "bg-red-500/20 text-red-500" :
                  "bg-red-500/20 text-red-500"
                )}>
                  {isClaimedPending ? 'Assigned' : isPaid ? 'Paid' : tx.status}
                </Badge>
              </div>
            </div>
          </Card>

          <Card className="glass-dark border-white/5 rounded-3xl p-6 space-y-4">
            <h3 className="font-bold text-slate-400 text-sm uppercase tracking-wider">ORDER SUPPORT</h3>
            <p className="text-xs text-slate-500">Need help with your transaction?</p>
            <div className="space-y-4">
              {tx.adminProof && (
                <Button 
                  variant="send" 
                  className="w-full bg-blue-600/10 hover:bg-blue-600/20 text-blue-500 rounded-xl h-12 font-bold border border-blue-500/20"
                  onClick={() => {
                    setViewerSrc(tx.adminProof);
                    setIsViewerOpen(true);
                  }}
                >
                  <Eye className="w-4 h-4 mr-2" />
                  {t('view_payment_receipt')}
                </Button>
              )}
              {isDisputed ? (
                <Button 
                  className="w-full bg-red-600 hover:bg-red-500 text-white rounded-xl h-14 font-bold flex flex-col justify-center gap-0.5"
                  onClick={() => navigate(`/appeal/${txId}`)}
                >
                  <ShieldAlert className="w-4 h-4 mr-2" />
                  <span>GO TO DISPUTE PAGE</span>
                </Button>
              ) : (
                <Button 
                  variant="outline" 
                  className="w-full border-brand-blue/30 bg-brand-blue/5 hover:bg-brand-blue/10 text-brand-blue rounded-xl h-14 font-bold"
                  onClick={() => navigate('/messages')}
                >
                  <MessageSquare className="w-5 h-5 mr-3" />
                  LIVE ADMIN SUPPORT
                </Button>
              )}

              
              {['pending', 'waiting_payment_info', 'waiting_user_payment'].includes(tx.status?.toLowerCase().trim()) && (
                <div className="space-y-4">
                  {showCancelConfirm ? (
                    <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-2xl space-y-3">
                      <p className="text-xs text-red-500 font-bold text-center italic">
                        {t('cancel_request_confirm')}
                      </p>
                      <div className="flex gap-2">
                        <Button 
                          variant="ghost" 
                          size="sm" 
                          className="flex-1 hover:bg-white/5 text-xs"
                          onClick={() => setShowCancelConfirm(false)}
                        >
                          {t('keep_request')}
                        </Button>
                        <Button 
                          variant="destructive" 
                          size="sm" 
                          className="flex-1 text-xs font-bold"
                          onClick={handleCancel}
                        >
                          {t('confirm_cancel')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button 
                      variant="ghost" 
                      className="w-full text-red-500 hover:text-red-400 hover:bg-red-500/5 rounded-xl h-12 font-medium"
                      onClick={() => setShowCancelConfirm(true)}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      {t('cancel_this_request')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </Card>
        </div>


      </div>

      <ImageViewer 
        isOpen={isViewerOpen}
        onClose={() => setIsViewerOpen(false)}
        src={viewerSrc}
        alt="Payment Proof"
      />

      <Dialog open={showPasswordDialog} onOpenChange={setShowPasswordDialog}>
        <DialogContent className="bg-slate-900 border-slate-800 text-white max-w-sm rounded-[2rem]">
          <DialogHeader className="text-center">
            <DialogTitle className="text-2xl font-display font-bold">{t('confirm_receipt_title', 'Final Confirmation')}</DialogTitle>
            <p className="text-slate-400 text-sm mt-2">Please enter your login password to confirm that you have received the funds in your bank account.</p>
          </DialogHeader>
          <div className="py-6 space-y-4">
            <div className="space-y-2">
              <Label className="text-slate-500 uppercase text-[10px] font-bold tracking-widest">{t('transaction_password')}</Label>
              <Input 
                type="password" 
                placeholder="••••••••" 
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="bg-white/5 border-white/10 h-14 rounded-2xl text-center text-2xl tracking-[0.3em]"
              />
            </div>
            <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-2xl flex gap-3">
              <AlertTriangle className="w-5 h-5 text-yellow-500 shrink-0" />
              <p className="text-[10px] text-yellow-500 leading-tight font-bold italic">
                WARNING: Do not confirm if you haven't checked your actual bank balance. This action is irreversible.
              </p>
            </div>
          </div>
          <DialogFooter className="flex flex-col gap-3 sm:flex-col">
            <Button 
              onClick={handleConfirmReceipt}
              disabled={isConfirming || !confirmPassword}
              className="w-full h-14 bg-green-600 hover:bg-green-500 text-white rounded-2xl font-bold text-lg shadow-xl shadow-green-600/20"
            >
              {isConfirming ? t('completing', 'COMPLETING...') : t('confirm_complete', 'CONFIRM & COMPLETE')}
            </Button>
            <Button 
              variant="ghost" 
              onClick={() => setShowPasswordDialog(false)}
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
