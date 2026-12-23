import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useUsdRates } from '../hooks/useUsdRates';
import {
  convertViaUsd,
  formatCurrencyAmount,
  roundByCurrency,
} from '../lib/currencyConfig';
import { supabaseService, where } from '../lib/supabaseService';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Plus, 
  ArrowRight, 
  Building2, 
  CreditCard, 
  QrCode, 
  Upload, 
  CheckCircle2, 
  Lock,
  ChevronLeft,
  ChevronRight,
  Calculator,
  Info,
  Clock,
  MessageSquare,
  AlertTriangle,
  Copy
} from 'lucide-react';
import { 
  Card, 
  CardContent, 
  CardHeader, 
  CardTitle 
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { AgentWaitScreen } from '@/components/AgentWaitScreen';
import { ImageViewer } from '@/components/ImageViewer';

export default function AddMoney() {
  const { t, i18n } = useTranslation();
  const { profile, userCountry, userCurrency } = useAuth();
  const { usdRates, localToUsd, usdToLocal } = useUsdRates();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [addMoneySettings, setAddMoneySettings] = useState<any>(null);
  const [globalSettings, setGlobalSettings] = useState<any>(null);
  
  // Localized warnings and button texts
  const getWarningMessage = () => {
    const lang = i18n.language || 'en';
    if (lang === 'bn') {
      return `আপনি কি সত্যিই এড মানি করতে চান? যদি আপনি এখানে কোনো প্রকার প্রতারণা / জালিয়াতি / পরীক্ষার ছলে অর্ডার তৈরি করেন তাহলে আপনার অ্যাকাউnte ওয়ার্নিং আসবে। ২ টার বেশি ওয়ার্নিং আসলে আপনার অ্যাকাউন্ট ব্লক হয়ে যাবে। এবং অর্ডার তৈরি করার পর এডমিন পেমেন্ট মেথড ইনফরমেশন দেওয়ার ৫ মিনিটের মধ্যে আপনাকে টাকা ট্রান্সফার করতে হবে, অন্যথায় অর্ডার বাতিল হয়ে যাবে এবং আপনার অ্যাকাউন্টে ওয়ার্নিং পড়বে। তাই অর্ডার করার আগে আপনার পেমেন্ট সোর্স ঠিক রাখুন, ধন্যবাদ।`;
    }
    if (lang === 'hi') {
      return `क्या आप वाकई एड मनी (Add Money) करना चाहते हैं? यदि आप यहाँ किसी भी प्रकार की धोखाधड़ी / जालसाजी / मज़ाक में ऑर्डर बनाते हैं, तो आपके खाते पर चेतावनी दी जाएगी। 2 से अधिक चेतावनी आने पर आपका खाता ब्लॉक कर दिया जाएगा। और ऑर्डर बनाने के बाद एडमिन द्वारा भुगतान विवरण प्रदान किए जाने के 5 मिनट के भीतर आपको पैसे ट्रांसफर करने होंगे, अन्यथा ऑर्डर रद्द कर दिया जाएगा और आपके खाते पर चेतावनी दी जाएगी। इसलिए ऑर्डर करने से पहले अपनी भुगतान प्रणाली दुरुस्त रखें, धन्यवाद।`;
    }
    if (lang === 'vi') {
      return `Bạn có thực sự muốn nạp tiền không? Nếu bạn tạo đơn hàng với mục đích lừa đảo / gian lận / đùa giỡn, tài khoản của bạn sẽ nhận cảnh báo. Nếu nhận quá 2 cảnh báo, tài khoản của bạn sẽ bị khóa. Sau khi tạo yêu cầu, khi quản trị viên cung cấp thông tin thanh toán, bạn phải chuyển tiền trong vòng 5 phút, nếu không đơn hàng sẽ bị hủy và tài khoản của bạn sẽ nhận cảnh báo. Vì vậy vui lòng chuẩn bị sẵn sàng hệ thống thanh toán trước khi yêu cầu, xin cảm ơn.`;
    }
    return `Do you really want to add money? If you create an order here out of any fraud / forgery / fun, a warning will be issued to your account. Your account will be blocked if you receive more than 2 warnings. Additionally, after creating the order, you must transfer the money within 5 minutes of the admin providing the payment method details; otherwise, the order will be cancelled and a warning will be added to your account. So please keep your payment system ready before ordering, thank you.`;
  };

  const getButtonText = () => {
    const lang = i18n.language || 'en';
    if (lang === 'bn') return 'হ্যাঁ, আমি সত্যিই এড মানি করতে চাই';
    if (lang === 'hi') return 'हाँ, मैं वाकई एड मनी करना चाहता हूँ';
    if (lang === 'vi') return 'Có, tôi thực sự muốn nạp tiền';
    return 'Yes, I really want to add money';
  };

  const getCancelButtonText = () => {
    const lang = i18n.language || 'en';
    if (lang === 'bn') return 'বাতিল করুন';
    if (lang === 'hi') return 'रद्द करें';
    if (lang === 'vi') return 'Hủy bỏ';
    return 'Cancel';
  };

  const getTitleText = () => {
    const lang = i18n.language || 'en';
    if (lang === 'bn') return '🚨 সতর্কবার্তা';
    if (lang === 'hi') return '🚨 चेतावनी सूचना';
    if (lang === 'vi') return '🚨 THÔNG BÁO CẢNH BÁO';
    return '🚨 WARNING NOTICE';
  };

  const getAuthorizeLabel = () => {
    const lang = i18n.language || 'en';
    if (lang === 'bn') return 'অনুমোদন করতে আপনার পাসওয়ার্ড লিখুন';
    if (lang === 'hi') return 'अधिकृत करने के लिए अपना पासवर्ड दर्ज करें';
    if (lang === 'vi') return 'Nhập mật khẩu của bạn để xác thực';
    return 'Enter Your Password to Authorize';
  };

  
  // System 2 states
  const [isWarningOpen, setIsWarningOpen] = useState(false);
  const previewWaitRetryCountRef = useRef(0);
  const [s2Password, setS2Password] = useState('');
  const [s2Submitting, setS2Submitting] = useState(false);
  
  // Form states (Local Bank / Mobile Wallet -> User Locked Country Wallet)
  const [amountSource, setAmountSource] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [transactionId, setTransactionId] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [waitStartedAt, setWaitStartedAt] = useState<string | null>(null);
  const [guideViewerSrc, setGuideViewerSrc] = useState<string | null>(null);
  const [isGuideViewerOpen, setIsGuideViewerOpen] = useState(false);

  useEffect(() => {
    const unsubSettings = supabaseService.subscribeToCollection('admin_settings', [], (data) => {
      const amSettings = data.find((s: any) => s.key === 'add_money_settings');
      const gsSettings = data.find((s: any) => s.key === 'global_settings');
      setAddMoneySettings(amSettings?.value || null);
      setGlobalSettings(gsSettings?.value || null);
    });

    return () => {
      unsubSettings();
    };
  }, []);

  const parsedLocalAmount = roundByCurrency(Number(amountSource) || 0, userCurrency);
  const parsedTcAmount = Number(localToUsd(parsedLocalAmount, userCurrency).toFixed(2));
  const combinedAdminSettings = { ...(globalSettings || {}), ...(addMoneySettings || {}) };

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

    const fromGlobalCountry = gsKey ? (globalSettings?.[gsKey] || []).filter((b: any) => b.active) : [];
    if (fromGlobalCountry.length > 0) return fromGlobalCountry;

    if (userCurrency === 'VND') {
      const legacyAddMoney = (addMoneySettings?.banks || []).filter((b: any) => b.active);
      if (legacyAddMoney.length > 0) return legacyAddMoney;
    }

    return [];
  };

  const activeDepositBanks = getLocalDepositBanks();
  const hasStaticDepositChannel =
    activeDepositBanks.length > 0 ||
    (userCurrency === 'VND' &&
      Boolean(combinedAdminSettings.bankName || combinedAdminSettings.accountNumber));

  const configuredTimeoutSec = (() => {
    const raw = Number(
      addMoneySettings?.agentAcceptTimeoutSec ?? addMoneySettings?.agent_accept_timeout_sec
    );
    return Number.isFinite(raw) && raw >= 60 ? Math.min(600, Math.round(raw)) : 180;
  })();

  const configuredVideoUrl =
    addMoneySettings?.howToPayVideoUrl || addMoneySettings?.how_to_pay_video_url || null;

  const handleNext = () => {
    if (step === 1) {
      if (!parsedLocalAmount || parsedLocalAmount <= 0) {
        toast.error(t('amount_invalid'));
        return;
      }
      // System 2 threshold normalized to TC (40 TC ~= 1,000,000 VND)
      if (parsedTcAmount >= 40 && addMoneySettings?.systemType === 'system2') {
        setIsWarningOpen(true);
      } else {
        setWaitStartedAt(new Date().toISOString());
        setStep(2);
      }
    }
  };

  const handleS2SubmitRequest = async () => {
    if (!profile?.uid || !profile?.email) {
      toast.error(t('login_required_tx'));
      return;
    }
    if (!s2Password) {
      toast.error(t('password_required'));
      return;
    }

    setS2Submitting(true);
    try {
      const { error: authError } = await supabaseService.signIn(profile.email, s2Password);
      if (authError) {
        toast.error(t('password_incorrect'));
        setS2Submitting(false);
        return;
      }

      const tx: any = {
        uid: profile.uid,
        user_name: profile.full_name || profile.displayName || "Customer",
        full_name: profile.full_name || profile.displayName || "Customer",
        type: 'add_money',
        status: 'waiting_payment_info',
        amount: parsedLocalAmount,
        currency: userCurrency,
        usdAmount: parsedTcAmount,
        exchangeRate: usdRates[userCurrency] || 1,
        country: userCountry.name,
        countryCode: userCountry.code,
        method: 'ADD_MONEY_S2',
        createdAt: new Date().toISOString(),
        description: `Add Money S2 ${formatCurrencyAmount(parsedLocalAmount, userCurrency)} (${userCountry.name} Local Bank / Mobile Wallet)`
      };

      const docId = await supabaseService.addDocument('transactions', tx);
      if (docId) {
        toast.success('Add Money order created successfully. Set up your payment on the next screen.');
        setIsWarningOpen(false);
        navigate(`/waiting/${docId}`);
      } else {
        toast.error('Failed to create transaction request.');
      }
    } catch (err) {
      console.error(err);
      toast.error('An unexpected error occurred.');
    } finally {
      setS2Submitting(false);
    }
  };

  const handleConfirm = async () => {
    if (!password) {
      toast.error(t('password_required'));
      return;
    }

    if (!proofFile) {
      toast.error(t('receipt_required'));
      return;
    }

    if (!profile?.uid || !profile?.email) {
      toast.error(t('login_required_tx'));
      return;
    }

    setIsSubmitting(true);
    try {
      const { error: authError } = await supabaseService.signIn(profile.email, password);
      if (authError) {
        toast.error(t('password_incorrect'));
        setIsSubmitting(false);
        return;
      }

      const realProofUrl = await supabaseService.uploadFile(proofFile);
      const tx: any = {
        uid: profile.uid,
        user_name: profile.full_name || profile.displayName || "Customer",
        full_name: profile.full_name || profile.displayName || "Customer",
        type: 'add_money',
        status: 'pending',
        amount: parsedLocalAmount,
        currency: userCurrency,
        usdAmount: parsedTcAmount,
        exchangeRate: usdRates[userCurrency] || 1,
        country: userCountry.name,
        countryCode: userCountry.code,
        method: 'ADD_MONEY',
        proofUrl: realProofUrl,
        transactionCode: transactionId || null,
        createdAt: new Date().toISOString(),
        description: `Add Money ${formatCurrencyAmount(parsedLocalAmount, userCurrency)} via ${userCountry.name} Bank / Mobile Wallet`
      };

      const docId = await supabaseService.addDocument('transactions', tx);
      if (docId) {
        toast.success(t('tx_submitted'));
        navigate(`/waiting/${docId}`);
      } else {
        toast.error(t('tx_failed'));
      }
    } catch (error) {
      console.error(error);
      toast.error(t('submit_failed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Directly show the upgraded Wait for Agent Accept page on step 2
  // whenever no static bank channel is configured for this country/currency.
  if (step === 2 && !hasStaticDepositChannel) {
    const virtualTx = {
      type: 'add_money',
      status: 'waiting_payment_info',
      amount: parsedLocalAmount,
      currency: userCurrency,
      usdAmount: parsedTcAmount,
      usd_amount: parsedTcAmount,
      created_at: waitStartedAt || new Date().toISOString(),
      createdAt: waitStartedAt || new Date().toISOString(),
    };
    const isBnLang = !(i18n.language || '').toLowerCase().startsWith('en');

    return (
      <>
        <AgentWaitScreen
          tx={virtualTx}
          txId={undefined}
          timeoutSeconds={configuredTimeoutSec}
          retryStartedAt={waitStartedAt}
          howToPayVideoUrl={configuredVideoUrl}
          instructions={combinedAdminSettings.instructions || null}
          isBn={isBnLang}
          orderCreated={false}
          isSendingOrder={s2Submitting}
          backLabel={isBnLang ? 'পরিমাণ পরিবর্তন করুন' : 'Change Amount'}
          onSendOrder={() => setIsWarningOpen(true)}
          onBack={() => setStep(1)}
          onSupport={() => navigate('/messages')}
          onOpenImage={(src) => {
            setGuideViewerSrc(src);
            setIsGuideViewerOpen(true);
          }}
          onCancel={() => {
            setStep(1);
            toast.info(isBnLang ? 'অনুরোধ বাতিল করা হয়েছে।' : 'Request cancelled.');
          }}
          onRetryWait={() => {
            const nowIso = new Date().toISOString();
            previewWaitRetryCountRef.current += 1;
            const retryCount = previewWaitRetryCountRef.current;
            setWaitStartedAt(nowIso);
            void fetch('/api/telegram-notifier', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                eventType: 'order',
                waitRetry: true,
                skipDedupe: true,
                retryCount,
                record: {
                  ...virtualTx,
                  id: `preview_wait_${Date.now()}`,
                  user_name: profile?.full_name || profile?.displayName || 'Customer',
                  country: userCountry.name,
                  waitRetry: true,
                  retryCount,
                },
              }),
            }).catch(() => {});
            toast.success(
              isBnLang
                ? 'টাইমার আবার শুরু হয়েছে এবং এজেন্টদের পুনরায় নোটিফিকেশন পাঠানো হয়েছে।'
                : 'Countdown restarted & agents notified again.'
            );
          }}
        />

        <ImageViewer
          isOpen={isGuideViewerOpen}
          onClose={() => setIsGuideViewerOpen(false)}
          src={guideViewerSrc}
          alt="Deposit Guide"
        />

        {/* Warning & password confirmation dialog to create the live waiting order */}
        <Dialog open={isWarningOpen} onOpenChange={setIsWarningOpen}>
          <DialogContent className="glass-dark border-red-500/30 text-white max-w-lg rounded-3xl p-6 shadow-2xl">
            <DialogHeader className="space-y-3">
              <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center mx-auto text-red-500 mb-2">
                <AlertTriangle className="w-6 h-6 animate-pulse" />
              </div>
              <DialogTitle className="text-xl font-black text-center text-red-500 uppercase tracking-tight">
                {getTitleText()}
              </DialogTitle>
              <DialogDescription className="text-sm text-slate-300 leading-relaxed text-center font-medium bg-red-500/5 border border-red-500/10 p-4 rounded-xl whitespace-pre-line">
                {getWarningMessage()}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 pt-4 border-t border-white/5">
              <div className="space-y-2">
                <label className="text-xs text-slate-400 font-bold uppercase tracking-widest pl-1 block text-center">
                  {getAuthorizeLabel()}
                </label>
                <Input
                  type="password"
                  placeholder={t('password')}
                  value={s2Password}
                  onChange={(e) => setS2Password(e.target.value)}
                  className="h-12 bg-white/5 border-white/10 text-white rounded-xl placeholder:text-slate-600 font-mono text-center"
                />
              </div>
            </div>

            <DialogFooter className="flex flex-col sm:flex-row gap-3 pt-4">
              <Button
                variant="ghost"
                onClick={() => setIsWarningOpen(false)}
                className="w-full sm:flex-1 h-12 text-slate-400 hover:text-white rounded-xl"
              >
                {getCancelButtonText()}
              </Button>
              <Button
                onClick={handleS2SubmitRequest}
                disabled={s2Submitting || !s2Password}
                className="w-full sm:flex-1 h-12 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl"
              >
                {s2Submitting ? 'Processing...' : getButtonText()}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8 p-4">
      <div className="text-center space-y-2">
        <div className="w-16 h-16 bg-blue-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
          <Plus className="w-8 h-8 text-blue-500" />
        </div>
        <h1 className="text-3xl font-display font-bold">{t('addMoney')}</h1>
        <p className="text-slate-400 max-w-md mx-auto">{t('add_money_desc')}</p>
      </div>

      {/* Stepper */}
      <div className="flex items-start justify-center gap-2 sm:gap-4 max-w-md mx-auto">
        {[
          { i: 1, label: 'পরিমাণ দিন' },
          { i: 2, label: 'এজেন্ট গ্রহণ' },
          { i: 3, label: 'পেমেন্ট ও প্রমাণ' },
        ].map(({ i, label }) => (
          <div key={i} className="flex items-center flex-1 last:flex-none">
            <div className="flex flex-col items-center gap-1.5 min-w-[68px]">
              <div className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all",
                step >= i ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "bg-white/5 text-slate-500 border border-white/10"
              )}>
                {step > i ? <CheckCircle2 className="w-5 h-5" /> : i}
              </div>
              <span className={cn(
                "text-[11px] font-medium text-center leading-tight",
                step >= i ? "text-blue-300" : "text-slate-500"
              )}>
                {label}
              </span>
            </div>
            {i < 3 && (
              <div className={cn(
                "flex-1 h-0.5 mt-4 mx-1 min-w-[16px]",
                step > i ? "bg-blue-600" : "bg-white/10"
              )} />
            )}
          </div>
        ))}
      </div>

      <Card className="glass-dark border-white/5 rounded-[2rem] overflow-hidden">
        <CardContent className="p-8">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div
                key="step1"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2 text-blue-500 font-bold">
                    <Calculator className="w-5 h-5" />
                    <h3>{t('local_deposit_title') || `Deposit via ${userCountry.name} Bank / Mobile Wallet`}</h3>
                  </div>
                  <div className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs font-bold flex items-center gap-1.5">
                    <span>{userCountry.flag}</span>
                    <span>{userCurrency}</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-slate-400 text-xs uppercase tracking-widest">
                    {t('deposit_amount_label') || `Deposit Amount (${userCurrency})`}
                  </Label>
                  <div className="relative">
                    <Input 
                      type="number"
                      step="any"
                      placeholder="0.00"
                      value={amountSource}
                      onChange={(e) => setAmountSource(e.target.value)}
                      className="h-14 bg-white/5 border-white/10 text-2xl font-mono font-bold rounded-2xl pr-20 tabular-nums"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-blue-400">{userCurrency}</span>
                  </div>
                  {parsedLocalAmount > 0 && (
                    <p className="text-xs font-mono text-emerald-400">
                      ≈ {parsedTcAmount.toFixed(2)} TC (Tuktak Coin)
                    </p>
                  )}
                </div>

                <div className="p-4 bg-blue-500/5 border border-blue-500/20 rounded-2xl flex gap-3 items-start">
                  <div className="w-5 h-5 text-blue-400 mt-0.5 shrink-0">
                    <Info className="w-full h-full" />
                  </div>
                  <div className="text-xs text-slate-400 leading-relaxed space-y-1">
                    <p className="font-bold text-blue-300 font-mono">
                      1 TC = {(usdRates[userCurrency] || 0).toLocaleString()} {userCurrency}
                    </p>
                    <p>
                      {t('add_money_bank_instructions') || `Transfer ${userCurrency} from your ${userCountry.name} bank account or mobile wallet and upload your payment screenshot.`}
                    </p>
                  </div>
                </div>

                <Button onClick={handleNext} className="w-full h-14 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold shadow-lg shadow-blue-600/20 transition-all">
                  {t('next_step')} <ChevronRight className="ml-2 w-5 h-5" />
                </Button>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="step2"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                {/* Amount Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                  <div className="p-5 rounded-3xl bg-blue-500/10 border border-blue-500/20 flex flex-col justify-center">
                    <p className="text-[10px] text-blue-400 font-black uppercase tracking-widest mb-1">
                      {t('credit_wallet') || `${userCountry.name} Wallet Deposit`}
                    </p>
                    <h3 className="text-3xl font-mono font-black text-white tabular-nums">
                      {formatCurrencyAmount(parsedLocalAmount, userCurrency)} {userCurrency}
                    </h3>
                  </div>
                  <div className="p-5 rounded-3xl bg-emerald-500/10 border border-emerald-500/20 flex flex-col justify-center">
                    <p className="text-[10px] text-emerald-400 font-black uppercase tracking-widest mb-1">
                      Tuktak Coin Equivalent
                    </p>
                    <h3 className="text-2xl font-mono font-black text-white flex items-baseline gap-1.5 tabular-nums">
                      {parsedTcAmount.toFixed(2)} <span className="text-sm text-emerald-400">TC</span>
                    </h3>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-blue-500 font-bold mb-4">
                  <Building2 className="w-5 h-5" />
                  <h3>{userCountry.flag} {userCountry.name} Bank / Mobile Wallet Details</h3>
                </div>

                <div className="space-y-4">
                  {activeDepositBanks.length > 0 ? (
                    <div className="space-y-4">
                      {activeDepositBanks.map((bank: any, idx: number) => (
                        <div key={idx} className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                          <div className="flex justify-between items-start gap-3">
                            <div>
                              <p className="text-[10px] text-emerald-400 font-bold uppercase tracking-widest">
                                {userCountry.name} Bank / Mobile Wallet
                              </p>
                              <h4 className="text-lg font-bold text-white">{bank.bankName}</h4>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                navigator.clipboard.writeText(bank.accountNumber);
                                toast.success(`${bank.bankName} account copied!`);
                              }}
                              className="text-blue-400 hover:text-white bg-blue-500/10 rounded-xl h-9 px-3 text-xs font-bold"
                            >
                              <Copy className="w-3.5 h-3.5 mr-1.5" />
                              Copy
                            </Button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <p className="text-[10px] text-slate-500 uppercase tracking-widest">{t('account_number')}</p>
                              <p className="font-mono text-white text-sm break-all">{bank.accountNumber}</p>
                            </div>
                            <div>
                              <p className="text-[10px] text-slate-500 uppercase tracking-widest">{t('account_holder')}</p>
                              <p className="text-white text-sm font-bold">{bank.accountHolder}</p>
                            </div>
                          </div>
                          {bank.qrUrl && (
                            <div className="pt-2">
                              <div className="aspect-square max-w-[200px] mx-auto bg-slate-950 rounded-2xl border border-white/10 flex items-center justify-center overflow-hidden mb-2">
                                <img src={bank.qrUrl} alt="QR" className="w-full h-full object-contain p-4" referrerPolicy="no-referrer" />
                              </div>
                              <p className="text-[10px] text-center text-slate-500 uppercase font-black">{t('scan_to_pay')}</p>
                            </div>
                          )}
                        </div>
                      ))}

                      {combinedAdminSettings.instructions && (
                        <div className="pt-4 mt-4 border-t border-white/5 bg-white/5 p-4 rounded-xl">
                          <Label className="text-[10px] text-slate-500 uppercase tracking-widest mb-1 block">{t('instructions')}</Label>
                          <p className="text-xs text-slate-400 whitespace-pre-line">{combinedAdminSettings.instructions}</p>
                        </div>
                      )}
                      {combinedAdminSettings.terms && (
                        <div className="pt-4 mt-4 border-t border-red-500/10 bg-red-500/5 p-4 rounded-xl">
                          <Label className="text-[10px] text-red-500 uppercase tracking-widest mb-1 block font-bold">{t('terms_conditions')}</Label>
                          <p className="text-[10px] text-slate-500 italic whitespace-pre-line">{combinedAdminSettings.terms}</p>
                        </div>
                      )}
                    </div>
                  ) : userCurrency === 'VND' && (combinedAdminSettings.bankName || combinedAdminSettings.accountNumber) ? (
                    <div className="space-y-4">
                      <div className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                        <div className="flex justify-between items-start">
                          <div>
                            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Local Bank Deposit</p>
                            <h4 className="text-lg font-bold text-white">{combinedAdminSettings.bankName}</h4>
                          </div>
                          <CreditCard className="w-5 h-5 text-brand-blue" />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <p className="text-[10px] text-slate-500 uppercase tracking-widest">{t('account_number')}</p>
                            <p className="font-mono text-white text-sm break-all">{combinedAdminSettings.accountNumber}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-500 uppercase tracking-widest">{t('account_holder')}</p>
                            <p className="text-white text-sm font-bold">{combinedAdminSettings.accountHolder}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-8 text-center bg-red-500/5 border border-red-500/10 rounded-2xl">
                       <p className="text-slate-400">{t('no_bank_configured')}</p>
                       <p className="text-xs text-red-400 mt-2">{t('contact_admin_chat')}</p>
                    </div>
                  )}
                </div>

                <div className="pt-4 border-t border-white/5 space-y-6">
                   <div className="space-y-2">
                    <Label className="text-slate-400 text-xs uppercase tracking-widest">{t('upload_receipt')}</Label>
                    <div 
                      className={cn(
                        "relative border-2 border-dashed rounded-2xl p-8 transition-all cursor-pointer group",
                        proofFile ? "border-blue-500/50 bg-blue-500/5" : "border-white/10 hover:border-blue-500/30 hover:bg-white/5"
                      )}
                      onClick={() => document.getElementById('receipt-upload')?.click()}
                    >
                      <input 
                        id="receipt-upload"
                        type="file"
                        className="hidden"
                        accept="image/*"
                        onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                      />
                      <div className="flex flex-col items-center gap-4">
                        <div className={cn(
                          "w-16 h-16 rounded-full flex items-center justify-center transition-all",
                          proofFile ? "bg-blue-500/20 text-blue-500" : "bg-white/5 text-slate-500"
                        )}>
                          <Upload className="w-8 h-8" />
                        </div>
                        <div className="text-center">
                          {proofFile ? (
                            <>
                              <p className="font-bold text-blue-500">{proofFile.name}</p>
                              <p className="text-xs text-slate-500 mt-1">{t('click_to_change')}</p>
                            </>
                          ) : (
                            <>
                              <p className="font-bold text-slate-300">{t('click_to_upload')}</p>
                              <p className="text-xs text-slate-500 mt-1">{t('upload_desc')}</p>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-slate-400 text-xs uppercase tracking-widest">{t('transaction_id_optional')}</Label>
                    <Input 
                      placeholder="e.g. 987654321"
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value)}
                      className="h-14 bg-white/5 border-white/10 rounded-2xl"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-slate-400 text-xs uppercase tracking-widest">{t('password')}</Label>
                    <Input 
                      type="password" 
                      placeholder={t('password')}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-14 bg-white/5 border-white/10 rounded-2xl"
                    />
                  </div>
                </div>

                <div className="flex gap-4">
                  <Button variant="ghost" onClick={() => setStep(1)} className="flex-1 h-14 text-slate-400 rounded-2xl font-bold">
                    <ChevronLeft className="mr-2 w-5 h-5" /> {t('back')}
                  </Button>
                  <Button 
                    onClick={handleConfirm} 
                    disabled={isSubmitting || !proofFile || !password}
                    className="flex-1 h-14 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold transition-all shadow-lg shadow-blue-600/20"
                  >
                    {isSubmitting ? t('processing') : t('confirm_add_money')} <ChevronRight className="ml-2 w-5 h-5" />
                  </Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </CardContent>
      </Card>

      <div className="flex items-center justify-center gap-4">
         <Button 
           variant="ghost" 
           className="text-slate-400 hover:text-white"
           onClick={() => navigate('/messages')}
         >
            <MessageSquare className="w-5 h-5 mr-2 text-brand-blue" />
            {t('chatWithAdmin')}
         </Button>
         <Button 
           variant="ghost" 
           className="text-slate-400 hover:text-white"
           onClick={() => navigate('/dashboard')}
         >
            <ChevronLeft className="w-5 h-5 mr-2" />
            {t('back_to_dashboard')}
         </Button>
      </div>

      {/* System 2 warning dialog popup */}
      <Dialog open={isWarningOpen} onOpenChange={setIsWarningOpen}>
        <DialogContent className="glass-dark border-red-500/30 text-white max-w-lg rounded-3xl p-6 shadow-2xl">
          <DialogHeader className="space-y-3">
            <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center mx-auto text-red-500 mb-2">
              <AlertTriangle className="w-6 h-6 animate-pulse" />
            </div>
            <DialogTitle className="text-xl font-black text-center text-red-500 uppercase tracking-tight">
              {getTitleText()}
            </DialogTitle>
            <DialogDescription className="text-sm text-slate-300 leading-relaxed text-center font-medium bg-red-500/5 border border-red-500/10 p-4 rounded-xl whitespace-pre-line">
              {getWarningMessage()}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-4 border-t border-white/5">
            <div className="space-y-2">
              <label className="text-xs text-slate-400 font-bold uppercase tracking-widest pl-1 block text-center">
                {getAuthorizeLabel()}
              </label>
              <Input 
                type="password"
                placeholder={t('password')}
                value={s2Password}
                onChange={(e) => setS2Password(e.target.value)}
                className="h-12 bg-white/5 border-white/10 text-white rounded-xl placeholder:text-slate-600 font-mono text-center"
              />
            </div>
          </div>

          <DialogFooter className="flex flex-col sm:flex-row gap-3 pt-4">
            <Button 
              variant="ghost" 
              onClick={() => setIsWarningOpen(false)}
              className="w-full sm:flex-1 h-12 text-slate-400 hover:text-white rounded-xl"
            >
              {getCancelButtonText()}
            </Button>
            <Button 
              onClick={handleS2SubmitRequest}
              disabled={s2Submitting || !s2Password}
              className="w-full sm:flex-1 h-12 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl"
            >
              {s2Submitting ? 'Processing...' : getButtonText()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
