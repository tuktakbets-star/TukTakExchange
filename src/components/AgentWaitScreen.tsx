import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Headphones,
  ImageIcon,
  MessageSquare,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Trash2,
  ZoomIn,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import stepAccountImg from '@/assets/images/guide_step_account_1798008336259.jpg';
import stepTransferImg from '@/assets/images/guide_step_transfer_1798008335332.jpg';
import stepProofImg from '@/assets/images/guide_step_proof_1798008335882.jpg';

function getEmbedUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.includes('youtube.com/embed/')) return url;
  if (url.includes('youtube.com/watch?v=')) {
    const id = url.split('v=')[1]?.split('&')[0];
    return id ? `https://www.youtube.com/embed/${id}` : null;
  }
  if (url.includes('youtu.be/')) {
    const id = url.split('youtu.be/')[1]?.split('?')[0];
    return id ? `https://www.youtube.com/embed/${id}` : null;
  }
  if (url.includes('youtube.com/shorts/')) {
    const id = url.split('youtube.com/shorts/')[1]?.split('?')[0];
    return id ? `https://www.youtube.com/embed/${id}` : null;
  }
  return null;
}

function cleanMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (url.includes('/uploads/')) {
    const parts = url.split('/uploads/');
    return `/uploads/${parts[parts.length - 1]}`;
  }
  if (typeof window !== 'undefined' && url.startsWith('http://') && window.location.protocol === 'https:') {
    return url.replace('http://', 'https://');
  }
  return url;
}

interface AgentWaitScreenProps {
  tx: any;
  txId: string | undefined;
  timeoutSeconds?: number;
  retryStartedAt?: string | null;
  howToPayVideoUrl?: string | null;
  instructions?: string | null;
  isRetrying?: boolean;
  isBn?: boolean;
  orderCreated?: boolean;
  isSendingOrder?: boolean;
  backLabel?: string;
  onSendOrder?: () => void;
  onBack: () => void;
  onSupport: () => void;
  onOpenImage: (src: string) => void;
  onCancel: () => void;
  onRetryWait: () => void;
}

export function AgentWaitScreen({
  tx,
  txId,
  timeoutSeconds = 180,
  retryStartedAt,
  howToPayVideoUrl,
  instructions,
  isRetrying = false,
  isBn = true,
  orderCreated = true,
  isSendingOrder = false,
  backLabel,
  onSendOrder,
  onBack,
  onSupport,
  onOpenImage,
  onCancel,
  onRetryWait,
}: AgentWaitScreenProps) {
  const safeTimeout = Math.max(60, Math.min(600, Number(timeoutSeconds) || 180));
  const [activeTab, setActiveTab] = useState<'guide' | 'video'>(() =>
    howToPayVideoUrl ? 'video' : 'guide'
  );
  const [guideIndex, setGuideIndex] = useState(0);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  // Switch default tab once if a tutorial video loads after initial mount
  const [videoTabSynced, setVideoTabSynced] = useState(Boolean(howToPayVideoUrl));
  useEffect(() => {
    if (howToPayVideoUrl && !videoTabSynced) {
      setActiveTab('video');
      setVideoTabSynced(true);
    }
  }, [howToPayVideoUrl, videoTabSynced]);

  const startTimeMs = useMemo(() => {
    const raw =
      retryStartedAt ||
      tx?.wait_retry_at ||
      tx?.waitRetryAt ||
      tx?.created_at ||
      tx?.createdAt;
    const parsed = raw ? new Date(raw).getTime() : NaN;
    return Number.isFinite(parsed) ? parsed : Date.now();
  }, [retryStartedAt, tx?.wait_retry_at, tx?.waitRetryAt, tx?.created_at, tx?.createdAt]);

  const [remaining, setRemaining] = useState(() => {
    const elapsed = Math.floor((Date.now() - startTimeMs) / 1000);
    return Math.max(0, safeTimeout - Math.max(0, elapsed));
  });

  useEffect(() => {
    const tick = () => {
      const elapsed = Math.floor((Date.now() - startTimeMs) / 1000);
      setRemaining(Math.max(0, safeTimeout - Math.max(0, elapsed)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [startTimeMs, safeTimeout]);

  const isTimedOut = remaining <= 0;
  const isWaitingInfo = tx?.status === 'waiting_payment_info';

  const progress = Math.max(0, Math.min(1, remaining / safeTimeout));
  const ringRadius = 70;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = ringCircumference * (1 - progress);

  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const timerTone = isTimedOut
    ? {
        stroke: '#f43f5e',
        glow: 'rgba(244, 63, 94, 0.22)',
        text: 'text-rose-400',
        label: isBn ? 'সময় শেষ' : 'Timed out',
      }
    : remaining <= 30
      ? {
          stroke: '#f43f5e',
          glow: 'rgba(244, 63, 94, 0.25)',
          text: 'text-rose-400',
          label: isBn ? 'প্রায় শেষ' : 'Almost up',
        }
      : remaining <= 60
        ? {
            stroke: '#f59e0b',
            glow: 'rgba(245, 158, 11, 0.25)',
            text: 'text-amber-300',
            label: isBn ? 'দ্রুত সংযুক্ত হচ্ছে' : 'Connecting soon',
          }
        : {
            stroke: '#38bdf8',
            glow: 'rgba(56, 189, 248, 0.25)',
            text: 'text-sky-300',
            label: isBn ? 'এজেন্ট খোঁজা হচ্ছে' : 'Matching agent',
          };

  const guideSteps = useMemo(
    () => [
      {
        num: 1,
        image: stepAccountImg,
        title: isBn ? 'এজেন্টের অ্যাকাউন্ট নম্বর নিন' : 'Receive Agent Account Details',
        desc: isBn
          ? 'এজেন্ট আপনার অর্ডার গ্রহণ করলে এই পেজেই যাচাইকৃত ব্যাংক বা মোবাইল ওয়ালেট নম্বর চলে আসবে।'
          : 'Once an agent accepts, verified bank or mobile wallet details appear right on this screen.',
      },
      {
        num: 2,
        image: stepTransferImg,
        title: isBn ? 'সঠিক পরিমাণ টাকা পাঠান' : 'Send Exact Amount & Note',
        desc: isBn
          ? 'নির্ধারিত পরিমাণ টাকা এবং রেফারেন্স নোট (যদি থাকে) হুবহু লিখে ট্রান্সফার সম্পন্ন করুন।'
          : 'Transfer the exact amount and include the required reference note if shown.',
      },
      {
        num: 3,
        image: stepProofImg,
        title: isBn ? 'স্ক্রিনশট আপলোড করুন' : 'Upload Payment Screenshot',
        desc: isBn
          ? 'পেমেন্ট সফল হলে পরিষ্কার স্ক্রিনশট জমা দিন। এজেন্ট যাচাই করলেই ব্যালেন্স যুক্ত হবে।'
          : 'Upload a clear receipt screenshot so our agent can verify and credit your wallet.',
      },
    ],
    [isBn]
  );

  const amountNum = Number(tx?.amount || 0);
  const currency = tx?.currency || 'USD';
  const tcAmount = Number(tx?.usd_amount ?? tx?.usdAmount ?? tx?.target_amount ?? tx?.targetAmount ?? 0);
  const shortId = (txId || tx?.id || '').toString().slice(0, 8);

  const embedUrl = getEmbedUrl(howToPayVideoUrl);
  const directVideoUrl = !embedUrl && howToPayVideoUrl ? cleanMediaUrl(howToPayVideoUrl) : null;

  const handleCopyId = () => {
    if (!txId) return;
    navigator.clipboard?.writeText(txId);
    toast.success(isBn ? 'ট্রানজেকশন আইডি কপি হয়েছে' : 'Transaction ID copied');
  };

  return (
    <div className="min-h-screen bg-[#050b24] text-white px-4 py-5 md:py-8">
      <div className="max-w-3xl mx-auto space-y-6 pb-10">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] inline-flex items-center gap-2 text-sm font-medium text-slate-300 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{backLabel || (isBn ? 'ওয়ালেটে ফিরুন' : 'Back to Wallet')}</span>
          </button>

          {shortId ? (
            <button
              type="button"
              onClick={handleCopyId}
              className="min-h-[44px] inline-flex items-center gap-2 text-xs font-mono text-slate-400 hover:text-sky-300 transition-colors"
              title={isBn ? 'আইডি কপি করুন' : 'Copy ID'}
            >
              <span>TX #{shortId}</span>
              <Copy className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span className="text-xs font-medium text-sky-300/90">
              {isBn ? 'অপেক্ষমান ধাপ' : 'Waiting Step'}
            </span>
          )}
        </div>

        {/* 3-Step Progress Tracker */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          {[
            {
              step: 1,
              label: isBn ? 'অনুরোধ পাঠানো' : 'Request Sent',
              state: 'done' as const,
            },
            {
              step: 2,
              label: isBn ? 'এজেন্ট গ্রহণ' : 'Agent Accept',
              state: isTimedOut ? ('warn' as const) : ('active' as const),
            },
            {
              step: 3,
              label: isBn ? 'পেমেন্ট ও প্রমাণ' : 'Pay & Proof',
              state: 'upcoming' as const,
            },
          ].map((item, idx) => (
            <div key={item.step} className="relative flex flex-col items-center text-center gap-2">
              {idx < 2 && (
                <div
                  className={cn(
                    'hidden sm:block absolute top-4 left-[58%] right-[-42%] h-0.5',
                    item.state === 'done' ? 'bg-emerald-500/60' : 'bg-white/10'
                  )}
                />
              )}
              <div
                className={cn(
                  'relative z-10 w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all',
                  item.state === 'done' && 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20',
                  item.state === 'active' &&
                    'bg-sky-500 text-slate-950 ring-4 ring-sky-500/20 shadow-lg shadow-sky-500/30',
                  item.state === 'warn' && 'bg-amber-500 text-slate-950 ring-4 ring-amber-500/20',
                  item.state === 'upcoming' && 'bg-white/5 text-slate-400 border border-white/10'
                )}
              >
                {item.state === 'done' ? <CheckCircle2 className="w-4 h-4" /> : item.step}
              </div>
              <span
                className={cn(
                  'text-[11px] sm:text-xs font-medium leading-tight',
                  item.state === 'done' && 'text-emerald-300',
                  item.state === 'active' && 'text-sky-200',
                  item.state === 'warn' && 'text-amber-300',
                  item.state === 'upcoming' && 'text-slate-500'
                )}
              >
                {item.label}
              </span>
            </div>
          ))}
        </div>

        {/* Hero Countdown / Busy Card */}
        <section className="rounded-3xl bg-slate-900/70 border border-white/10 p-6 sm:p-8 text-center relative overflow-hidden">
          <div
            className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full blur-3xl opacity-60 transition-colors duration-700"
            style={{ background: timerTone.glow }}
          />

          <div className="relative z-10 flex flex-col items-center">
            <AnimatePresence mode="wait">
              {!isTimedOut ? (
                <motion.div
                  key="waiting"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="flex flex-col items-center w-full"
                >
                  {/* Circular Countdown Ring */}
                  <div className="relative w-44 h-44 flex items-center justify-center mb-5">
                    <svg className="w-44 h-44 -rotate-90" viewBox="0 0 164 164">
                      <circle
                        cx="82"
                        cy="82"
                        r={ringRadius}
                        stroke="rgba(255,255,255,0.08)"
                        strokeWidth="8"
                        fill="none"
                      />
                      <circle
                        cx="82"
                        cy="82"
                        r={ringRadius}
                        stroke={timerTone.stroke}
                        strokeWidth="8"
                        strokeLinecap="round"
                        fill="none"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={strokeDashoffset}
                        className="transition-all duration-1000 ease-linear"
                      />
                    </svg>

                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span
                        className={cn(
                          'text-4xl font-display font-extrabold tracking-tight tabular-nums leading-none',
                          timerTone.text
                        )}
                      >
                        {formattedTime}
                      </span>
                      <span className="mt-1.5 text-[11px] font-medium text-slate-400">
                        {timerTone.label}
                      </span>
                    </div>
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-white max-w-lg">
                    {isBn
                      ? 'এজেন্ট আপনার অর্ডার গ্রহণের অপেক্ষায়'
                      : 'Waiting for an Agent to Accept'}
                  </h1>

                  <p className="mt-2 text-sm text-slate-300 max-w-md leading-relaxed">
                    {isWaitingInfo
                      ? isBn
                        ? 'অপারেটর বা অ্যাডমিন আপনার ডিপোজিটের জন্য নিরাপদ ব্যাংক বা মোবাইল ওয়ালেট তথ্য প্রস্তুত করছেন।'
                        : 'An operator or admin is preparing verified bank or wallet details for your deposit.'
                      : isBn
                        ? 'যাচাইকৃত একজন অপারেটর বা অ্যাডমিন এখনই আপনার অর্ডারটি গ্রহণ করে পরবর্তী নির্দেশনা দেবেন।'
                        : 'A verified operator or admin will accept your order shortly and guide your next step.'}
                  </p>

                  {/* Quiet unboxed summary line */}
                  <p className="mt-4 text-xs sm:text-sm font-medium text-slate-300 tabular-nums">
                    <span>
                      {amountNum.toLocaleString()} {currency}
                    </span>
                    {tcAmount > 0 && (
                      <>
                        <span className="mx-2 text-slate-600">·</span>
                        <span className="text-sky-300">≈ {tcAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })} TC</span>
                      </>
                    )}
                    {shortId && (
                      <>
                        <span className="mx-2 text-slate-600">·</span>
                        <span className="font-mono text-slate-400">#{shortId}</span>
                      </>
                    )}
                  </p>

                  {!orderCreated && onSendOrder ? (
                    <div className="mt-5 flex flex-col items-center gap-2.5 w-full max-w-sm">
                      <Button
                        type="button"
                        onClick={onSendOrder}
                        disabled={isSendingOrder}
                        className="w-full min-h-[48px] bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold rounded-xl shadow-lg shadow-sky-500/20"
                      >
                        {isSendingOrder ? (
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 mr-2" />
                        )}
                        {isBn ? 'অর্ডার পাঠান — এজেন্টকে জানান' : 'Send Order to Agent'}
                      </Button>
                      <span className="text-xs text-slate-400">
                        {isBn
                          ? 'অর্ডার পাঠালে অপারেটর / অ্যাডমিন সাথে সাথে নোটিফিকেশন পাবেন।'
                          : 'Operators and admins get notified instantly when you send the order.'}
                      </span>
                    </div>
                  ) : (
                    <div className="mt-4 inline-flex items-center gap-2 text-xs text-slate-400">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span>
                        {isBn
                          ? 'এই পেজেই থাকুন — এজেন্ট গ্রহণ করলেই সাথে সাথে আপডেট হবে'
                          : 'Stay on this page — it updates automatically when accepted'}
                      </span>
                    </div>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="busy"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  className="flex flex-col items-center w-full"
                >
                  <div className="w-20 h-20 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-5">
                    <AlertCircle className="w-10 h-10 text-amber-400" />
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-white max-w-md">
                    {isBn
                      ? 'দুঃখিত! এই মুহূর্তে সব এজেন্ট ব্যস্ত আছেন।'
                      : 'Sorry! All agents are busy right now.'}
                  </h1>

                  <p className="mt-3 text-sm text-slate-300 max-w-md leading-relaxed">
                    {isBn
                      ? 'কিছুক্ষণ পর আবার চেষ্টা করুন। চিন্তা করবেন না — আপনার কোনো টাকা কাটা হয়নি এবং আপনার অনুরোধটি নিরাপদে আছে।'
                      : 'Please try again in a moment. Don’t worry — no money has been deducted and your request is completely safe.'}
                  </p>

                  <p className="mt-4 text-xs sm:text-sm font-medium text-slate-300 tabular-nums">
                    <span>
                      {amountNum.toLocaleString()} {currency}
                    </span>
                    {tcAmount > 0 && (
                      <>
                        <span className="mx-2 text-slate-600">·</span>
                        <span className="text-sky-300">≈ {tcAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })} TC</span>
                      </>
                    )}
                    {shortId && (
                      <>
                        <span className="mx-2 text-slate-600">·</span>
                        <span className="font-mono text-slate-400">#{shortId}</span>
                      </>
                    )}
                  </p>

                  <div className="mt-6 w-full max-w-md grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Button
                      type="button"
                      onClick={onRetryWait}
                      disabled={isRetrying}
                      className="min-h-[48px] bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold rounded-xl"
                    >
                      {isRetrying ? (
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      ) : (
                        <RefreshCw className="w-4 h-4 mr-2" />
                      )}
                      {isBn ? 'আবার অপেক্ষা করুন' : 'Wait Again'}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={onSupport}
                      className="min-h-[48px] border-white/15 bg-white/5 hover:bg-white/10 text-white font-semibold rounded-xl"
                    >
                      <Headphones className="w-4 h-4 mr-2 text-sky-300" />
                      {isBn ? 'সাপোর্টে মেসেজ দিন' : 'Message Support'}
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowCancelConfirm(true)}
                      className="min-h-[44px] text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl font-medium"
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      {isBn ? 'অর্ডার বাতিল করুন' : 'Cancel Order'}
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      onClick={onBack}
                      className="min-h-[44px] text-slate-300 hover:text-white hover:bg-white/5 rounded-xl font-medium"
                    >
                      <ArrowLeft className="w-4 h-4 mr-2" />
                      {isBn ? 'ওয়ালেটে ফিরুন' : 'Back to Wallet'}
                    </Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>

        {/* Cancel confirmation panel (shared for both states) */}
        <AnimatePresence>
          {showCancelConfirm && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <p className="text-sm text-rose-200 font-medium">
                {isBn
                  ? 'আপনি কি নিশ্চিতভাবে এই ডিপোজিট অনুরোধটি বাতিল করতে চান?'
                  : 'Are you sure you want to cancel this deposit request?'}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowCancelConfirm(false)}
                  className="min-h-[44px] px-4 text-slate-200 hover:bg-white/10 rounded-xl"
                >
                  {isBn ? 'না, রাখুন' : 'Keep It'}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={onCancel}
                  className="min-h-[44px] px-4 rounded-xl font-bold"
                >
                  {isBn ? 'হ্যাঁ, বাতিল করুন' : 'Yes, Cancel'}
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Learning Hub: Step-by-step Illustrated Guide & Tutorial Video */}
        <section className="rounded-3xl bg-slate-900/60 border border-white/10 overflow-hidden">
          <div className="p-4 sm:p-6 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-display font-bold text-white">
                {isBn ? 'কীভাবে ডিপোজিট করবেন — শিখে নিন' : 'Learn How to Deposit'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                {isBn
                  ? 'অপেক্ষার এই সময়ে ধাপে ধাপে ছবি ও ভিডিও দেখে পুরো প্রক্রিয়া বুঝে নিন।'
                  : 'While waiting, review the step-by-step images or watch the tutorial video.'}
              </p>
            </div>

            {/* Interactive Segmented Control */}
            <div
              role="tablist"
              aria-label={isBn ? 'শেখার মাধ্যম' : 'Learning mode'}
              className="grid grid-cols-2 p-1 rounded-xl bg-slate-950/80 border border-white/10 shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'guide'}
                onClick={() => setActiveTab('guide')}
                className={cn(
                  'min-h-[40px] px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all',
                  activeTab === 'guide'
                    ? 'bg-sky-500 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:text-white'
                )}
              >
                <ImageIcon className="w-4 h-4 shrink-0" />
                <span>{isBn ? 'ছবি গাইড' : 'Step Guide'}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'video'}
                onClick={() => setActiveTab('video')}
                className={cn(
                  'min-h-[40px] px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all',
                  activeTab === 'video'
                    ? 'bg-sky-500 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:text-white'
                )}
              >
                <PlayCircle className="w-4 h-4 shrink-0" />
                <span>{isBn ? 'টিউটোরিয়াল ভিডিও' : 'Video Tutorial'}</span>
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-6">
            <AnimatePresence mode="wait">
              {activeTab === 'guide' ? (
                <motion.div
                  key="guide-tab"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="space-y-5"
                >
                  {/* Mobile Carousel */}
                  <div className="md:hidden space-y-4">
                    <div className="rounded-2xl bg-slate-950/70 border border-white/10 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => onOpenImage(guideSteps[guideIndex].image)}
                        className="relative block w-full aspect-video bg-slate-950 overflow-hidden group"
                      >
                        <img
                          src={guideSteps[guideIndex].image}
                          alt={guideSteps[guideIndex].title}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-slate-950/75 border border-white/20 flex items-center justify-center text-white">
                          <ZoomIn className="w-4 h-4" />
                        </span>
                      </button>
                      <div className="p-4 space-y-1.5">
                        <p className="text-xs font-bold text-sky-400">
                          {isBn ? `ধাপ ${guideSteps[guideIndex].num} / ৩` : `Step ${guideSteps[guideIndex].num} of 3`}
                        </p>
                        <h3 className="text-base font-bold text-white">
                          {guideSteps[guideIndex].title}
                        </h3>
                        <p className="text-sm text-slate-300 leading-relaxed">
                          {guideSteps[guideIndex].desc}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setGuideIndex((prev) => (prev === 0 ? 2 : prev - 1))}
                        className="min-h-[44px] px-3 rounded-xl border-white/10 bg-white/5 text-slate-200"
                      >
                        <ChevronLeft className="w-4 h-4 mr-1" />
                        {isBn ? 'আগের ধাপ' : 'Prev'}
                      </Button>

                      <div className="flex items-center gap-2">
                        {guideSteps.map((s, idx) => (
                          <button
                            key={s.num}
                            type="button"
                            onClick={() => setGuideIndex(idx)}
                            aria-label={`${isBn ? 'ধাপ' : 'Step'} ${s.num}`}
                            className={cn(
                              'h-2.5 rounded-full transition-all',
                              idx === guideIndex ? 'w-7 bg-sky-400' : 'w-2.5 bg-white/20'
                            )}
                          />
                        ))}
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setGuideIndex((prev) => (prev === 2 ? 0 : prev + 1))}
                        className="min-h-[44px] px-3 rounded-xl border-white/10 bg-white/5 text-slate-200"
                      >
                        {isBn ? 'পরের ধাপ' : 'Next'}
                        <ChevronRight className="w-4 h-4 ml-1" />
                      </Button>
                    </div>
                  </div>

                  {/* Desktop 3-Column Grid */}
                  <div className="hidden md:grid grid-cols-3 gap-4">
                    {guideSteps.map((s) => (
                      <article
                        key={s.num}
                        className="rounded-2xl bg-slate-950/60 border border-white/10 overflow-hidden flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenImage(s.image)}
                          className="relative aspect-video w-full overflow-hidden bg-slate-950 group"
                        >
                          <img
                            src={s.image}
                            alt={s.title}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                          <span className="absolute inset-0 bg-slate-950/0 group-hover:bg-slate-950/30 transition-colors flex items-center justify-center">
                            <ZoomIn className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                          </span>
                        </button>
                        <div className="p-4 flex-1 space-y-1.5">
                          <p className="text-xs font-bold text-sky-400">
                            {isBn ? `ধাপ ${s.num}` : `Step ${s.num}`}
                          </p>
                          <h3 className="text-sm font-bold text-white leading-snug">
                            {s.title}
                          </h3>
                          <p className="text-xs text-slate-300 leading-relaxed">{s.desc}</p>
                        </div>
                      </article>
                    ))}
                  </div>

                  {/* Optional Admin Custom Instructions */}
                  {instructions && instructions.trim() && (
                    <div className="pt-4 border-t border-white/10 space-y-1.5">
                      <p className="text-xs font-bold text-sky-300">
                        {isBn ? 'অ্যাডমিনের অতিরিক্ত নির্দেশনা' : 'Additional Instructions'}
                      </p>
                      <p className="text-sm text-slate-300 whitespace-pre-line leading-relaxed">
                        {instructions}
                      </p>
                    </div>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="video-tab"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                >
                  {embedUrl ? (
                    <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black border border-white/10">
                      <iframe
                        src={embedUrl}
                        title={isBn ? 'ডিপোজিট টিউটোরিয়াল ভিডিও' : 'Deposit tutorial video'}
                        className="w-full h-full"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                  ) : directVideoUrl ? (
                    <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black border border-white/10">
                      <video
                        key={directVideoUrl}
                        src={directVideoUrl}
                        controls
                        playsInline
                        className="w-full h-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-8 text-center space-y-3">
                      <PlayCircle className="w-10 h-10 text-slate-500 mx-auto" />
                      <h3 className="text-base font-bold text-white">
                        {isBn ? 'টিউটোরিয়াল ভিডিও এখনো যোগ করা হয়নি' : 'Tutorial video is coming soon'}
                      </h3>
                      <p className="text-sm text-slate-400 max-w-sm mx-auto">
                        {isBn
                          ? 'এখন ধাপে ধাপে ছবি গাইড দেখে সহজেই ডিপোজিট প্রক্রিয়া শিখে নিন।'
                          : 'Please use the step-by-step image guide to learn the deposit process right now.'}
                      </p>
                      <Button
                        type="button"
                        onClick={() => setActiveTab('guide')}
                        className="min-h-[44px] mt-1 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold rounded-xl"
                      >
                        <ImageIcon className="w-4 h-4 mr-2" />
                        {isBn ? 'ছবি গাইড দেখুন' : 'View Image Guide'}
                      </Button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>

        {/* Clean Safety Reminders (hairline rows, zero pill clutter) */}
        <section className="rounded-3xl bg-slate-900/45 border border-white/10 p-5 sm:p-6">
          <div className="flex items-center gap-2 mb-3">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h3 className="text-sm font-bold text-white">
              {isBn ? 'নিরাপদ পেমেন্ট নির্দেশিকা' : 'Safe Payment Reminders'}
            </h3>
          </div>
          <ul className="divide-y divide-white/5 text-sm text-slate-300">
            <li className="py-2.5 flex items-start gap-3">
              <span className="text-sky-400 font-bold tabular-nums shrink-0">১.</span>
              <span>
                {isBn
                  ? 'এজেন্ট অফিসিয়াল অ্যাকাউন্ট নম্বর পাঠানোর আগে কখনো টাকা পাঠাবেন না।'
                  : 'Never send money before receiving the official agent account details.'}
              </span>
            </li>
            <li className="py-2.5 flex items-start gap-3">
              <span className="text-sky-400 font-bold tabular-nums shrink-0">২.</span>
              <span>
                {isBn
                  ? 'নির্ধারিত পরিমাণ টাকা এবং রেফারেন্স নোট হুবহু লিখে ট্রান্সফার করুন।'
                  : 'Transfer the exact amount and include the reference note exactly as shown.'}
              </span>
            </li>
            <li className="py-2.5 flex items-start gap-3">
              <span className="text-sky-400 font-bold tabular-nums shrink-0">৩.</span>
              <span>
                {isBn
                  ? 'পেমেন্ট সফল হলে পরিষ্কার স্ক্রিনশট আপলোড করুন এবং এজেন্টের অনুমোদনের জন্য অপেক্ষা করুন।'
                  : 'Upload a clear receipt screenshot and wait for agent verification.'}
              </span>
            </li>
          </ul>
        </section>

        {/* Bottom Action Bar while waiting */}
        {!isTimedOut && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onSupport}
              className="min-h-[48px] border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 rounded-xl font-semibold"
            >
              <MessageSquare className="w-4 h-4 mr-2" />
              {isBn ? 'লাইভ সাপোর্টে মেসেজ দিন' : 'Live Support Chat'}
            </Button>

            <Button
              type="button"
              variant="ghost"
              onClick={() => setShowCancelConfirm(true)}
              className="min-h-[48px] border border-white/10 hover:border-rose-500/30 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl font-semibold"
            >
              <Clock className="w-4 h-4 mr-2 hidden" />
              <Trash2 className="w-4 h-4 mr-2" />
              {isBn ? 'অর্ডার বাতিল করুন' : 'Cancel This Request'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
