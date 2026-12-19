import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useUsdRates } from '../hooks/useUsdRates';
import {
  formatCurrencyAmount,
  roundByCurrency,
} from '../lib/currencyConfig';
import { supabaseService, where } from '../lib/supabaseService';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  ArrowDownToLine,
  ArrowRight, 
  Building2, 
  CreditCard, 
  Upload, 
  CheckCircle2, 
  ChevronLeft,
  ChevronRight,
  Info,
  Clock,
  ShieldCheck,
  Globe,
  Wallet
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

export default function CashIn() {
  const { t, i18n } = useTranslation();
  const isBn = i18n.language === 'bn';
  const { profile, userCountry, userCurrency } = useAuth();
  const { usdRates, convert, crossRate, localToUsd } = useUsdRates();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [rates, setRates] = useState<any[]>([]);
  const [adminSettings, setAdminSettings] = useState<any>(null);
  
  // Form states
  const [selectedCountry, setSelectedCountry] = useState('Bangladesh');
  const [amountSource, setAmountSource] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [transactionCode, setTransactionCode] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const unsubRates = supabaseService.subscribeToCollection('rates', [], (data) => {
      setRates(data);
    });

    const unsubSettings = supabaseService.subscribeToCollection('adminSettings', [], (data) => {
      const ciSettings = data.find(s => s.key === 'cash_in_settings');
      const globalSettings = data.find(s => s.key === 'global_settings');

      if (ciSettings?.value) {
        setAdminSettings(ciSettings.value);
      } else if (globalSettings?.value) {
        setAdminSettings(globalSettings.value);
      }
    });

    return () => {
      unsubRates();
      unsubSettings();
    };
  }, []);

  const countries = [
    { name: 'Bangladesh', labelBn: 'বাংলাদেশ', flag: '🇧🇩', currency: 'BDT', symbol: '৳' },
    { name: 'India', labelBn: 'ভারত', flag: '🇮🇳', currency: 'INR', symbol: '₹' },
    { name: 'Pakistan', labelBn: 'পাকিস্তান', flag: '🇵🇰', currency: 'PKR', symbol: 'Rs' },
    { name: 'Nepal', labelBn: 'নেপাল', flag: '🇳🇵', currency: 'NPR', symbol: 'रू' }
  ];

  const currentCountry = countries.find(c => c.name === selectedCountry) || countries[0];
  
  // Universal USD = Tuktak Coin cross rate from home currency -> user's locked wallet currency
  const countryRate = crossRate(currentCountry.currency, userCurrency);
  const receiveLocalNum = roundByCurrency(
    convert(Number(amountSource) || 0, currentCountry.currency, userCurrency),
    userCurrency
  );
  const receiveVND = String(receiveLocalNum);

  const getBanksForCountry = () => {
    if (!adminSettings) return [];
    
    // 1. Get banks from add_money_settings/cash_in_settings (AdminDeposits.tsx structure)
    // For Cash In, banks are under countries[currency].banks
    const ciBanks = adminSettings.countries?.[currentCountry.currency]?.banks || [];
    const activeCiBanks = ciBanks.filter((b: any) => b.active);
    if (activeCiBanks.length > 0) return activeCiBanks;

    // 2. Check for specific country array format from global_settings (AdminSettings.tsx)
    const countryToKey: Record<string, string> = {
      'Bangladesh': 'bangladeshBanks',
      'India': 'indiaBanks',
      'Pakistan': 'pakistanBanks',
      'Nepal': 'nepalBanks'
    };
    
    const settingsKey = countryToKey[selectedCountry];
    if (settingsKey && Array.isArray(adminSettings[settingsKey])) {
      const globalBanks = adminSettings[settingsKey].filter((b: any) => b.active !== false); // Default to true if active not present
      return globalBanks;
    }
    
    // Fallback/Legacy: if it's Bangladesh and we have the old fields
    if (selectedCountry === 'Bangladesh' && adminSettings.bankName) {
      return [{
        bankName: adminSettings.bankName,
        accountNumber: adminSettings.accountNumber,
        accountHolder: adminSettings.accountHolder,
        type: 'PRIMARY'
      }];
    }
    
    return [];
  };

  const handleNext = () => {
    if (step === 1) {
      if (!amountSource || Number(amountSource) <= 0) {
        toast.error('Please enter a valid amount');
        return;
      }
      if (countryRate <= 0) {
        toast.error('Exchange rate for this currency is not set by admin.');
        return;
      }
      setStep(2);
    } else if (step === 2) {
      setStep(3);
    } else if (step === 3) {
      handleConfirm();
    }
  };

  const handleConfirm = async () => {
    if (!password) {
      toast.error('Please enter your password');
      return;
    }

    if (!profile?.uid || !profile?.email) {
      toast.error('You must be logged in to create a transaction.');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Verify Password first
      const { error: authError } = await supabaseService.signIn(profile.email, password);
      if (authError) {
        toast.error('Incorrect password. Please try again.');
        setIsSubmitting(false);
        return;
      }

      const realProofUrl = await supabaseService.uploadFile(proofFile);
      const tx: any = {
        uid: profile.uid,
        user_name: profile.full_name || profile.displayName || "Customer",
        full_name: profile.full_name || profile.displayName || "Customer",
        type: 'cash_in',
        status: 'pending',
        amount: Number(receiveLocalNum),
        currency: userCurrency,
        usdAmount: localToUsd(Number(receiveLocalNum), userCurrency),
        exchangeRate: countryRate,
        method: 'CASH_IN',
        sourceAmount: Number(amountSource),
        sourceCurrency: currentCountry.currency,
        country: selectedCountry,
        targetCountry: userCountry.name,
        proofUrl: realProofUrl,
        transactionCode: transactionCode || null,
        createdAt: new Date().toISOString(),
        description: `Cash In ${amountSource} ${currentCountry.currency} -> ${formatCurrencyAmount(receiveLocalNum, userCurrency)}`
      };

      const docId = await supabaseService.addDocument('transactions', tx);
      if (docId) {
        toast.success('Cash In request submitted!');
        navigate(`/waiting/${docId}`);
      } else {
        toast.error('Failed to create transaction. Please check your connection or contact admin.');
      }
    } catch (error) {
      console.error(error);
      toast.error('Failed to submit request');
    } finally {
      setIsSubmitting(false);
    }
  };

  const availableBanks = getBanksForCountry();

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-20 lg:pb-10 px-1 sm:px-4">
      {/* Header */}
      <div className="text-center space-y-2.5 pt-2">
        <div className="w-14 h-14 bg-emerald-500/15 border border-emerald-400/25 rounded-2xl flex items-center justify-center mx-auto">
          <ArrowDownToLine className="w-7 h-7 text-emerald-300" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-display font-bold text-white tracking-tight">
          {t('cashIn')}
        </h1>
        <p className="text-sm text-slate-300 max-w-lg mx-auto leading-relaxed">
          {isBn
            ? `আপনার নিজ দেশ থেকে টাকা এনে সরাসরি আপনার ${userCountry.name} (${userCurrency}) ওয়ালেটে জমা করুন।`
            : `Bring funds from your home country directly into your ${userCountry.name} (${userCurrency}) wallet safely.`}
        </p>
      </div>

      {/* Detailed Service Info Overview */}
      <section className="rounded-3xl bg-slate-900/65 backdrop-blur-2xl border border-white/10 p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-white/10">
          <div className="flex items-start gap-3">
            <Clock className="w-5 h-5 text-blue-300 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-white">
                {isBn ? 'আনুমানিক সময়' : 'Estimated Time'}
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                {isBn ? 'যাচাই শেষে সাধারণত ৫–১৫ মিনিট' : 'Usually 5–15 minutes after verification'}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 pt-3 sm:pt-0 sm:pl-4">
            <Globe className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-white">
                {isBn ? 'সমর্থিত নিজ দেশ' : 'Supported Countries'}
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                🇧🇩 BDT · 🇮🇳 INR · 🇵🇰 PKR · 🇳🇵 NPR
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 pt-3 sm:pt-0 sm:pl-4">
            <Wallet className="w-5 h-5 text-cyan-300 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-white">
                {isBn ? 'জমা হবে যেখানে' : 'Credit Destination'}
              </p>
              <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                {userCountry.flag} {userCountry.name} ({userCurrency})
              </p>
            </div>
          </div>
        </div>

        {/* 3-Step Guide */}
        <div className="pt-4 border-t border-white/10">
          <p className="text-xs font-semibold text-slate-300 mb-3">
            {isBn ? 'কিভাবে নিজ দেশ থেকে টাকা আনবেন' : 'How to bring money from home'}
          </p>
          <div className="grid sm:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1">
              <p className="font-mono font-semibold text-emerald-300">01.</p>
              <p className="font-semibold text-white">
                {isBn ? 'দেশ ও পরিমাণ নির্বাচন' : 'Select country & amount'}
              </p>
              <p className="text-slate-400 leading-relaxed">
                {isBn
                  ? `নিজ দেশের মুদ্রা লিখলে লাইভ রেটে কত ${userCurrency} পাবেন তা সাথে সাথে দেখবেন।`
                  : `Enter your home currency amount to see exact ${userCurrency} you will receive at live rate.`}
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-mono font-semibold text-emerald-300">02.</p>
              <p className="font-semibold text-white">
                {isBn ? 'ব্যাংক / ওয়ালেটে পাঠান' : 'Send via local bank / wallet'}
              </p>
              <p className="text-slate-400 leading-relaxed">
                {isBn
                  ? 'পরবর্তী ধাপে দেখানো অনুমোদিত অ্যাকাউন্টে টাকা ট্রান্সফার করুন।'
                  : 'Transfer to the verified local bank or mobile wallet shown in Step 2.'}
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-mono font-semibold text-emerald-300">03.</p>
              <p className="font-semibold text-white">
                {isBn ? 'প্রমাণ দিন ও ব্যালেন্স পান' : 'Upload proof & receive funds'}
              </p>
              <p className="text-slate-400 leading-relaxed">
                {isBn
                  ? 'পেমেন্ট স্ক্রিনশট আপলোড করলে অপারেটর যাচাই করে আপনার ওয়ালেটে যোগ করবেন।'
                  : 'Upload your receipt screenshot and our team will credit your wallet promptly.'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Stepper */}
      <div className="flex items-center justify-center gap-2 sm:gap-3">
        {[
          { num: 1, label: isBn ? 'পরিমাণ' : 'Amount' },
          { num: 2, label: isBn ? 'পেমেন্ট' : 'Account' },
          { num: 3, label: isBn ? 'নিশ্চিতকরণ' : 'Verify' },
        ].map((item, idx) => (
          <div key={item.num} className="flex items-center">
            <div className="flex items-center gap-2">
              <div className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all shrink-0",
                step >= item.num ? "bg-emerald-600 text-white" : "bg-white/[0.06] text-slate-500 border border-white/10"
              )}>
                {step > item.num ? <CheckCircle2 className="w-4 h-4" /> : item.num}
              </div>
              <span className={cn(
                "text-xs font-medium hidden sm:inline whitespace-nowrap",
                step >= item.num ? "text-white" : "text-slate-500"
              )}>
                {item.label}
              </span>
            </div>
            {idx < 2 && <div className={cn("w-8 sm:w-12 h-0.5 mx-2", step > item.num ? "bg-emerald-600" : "bg-white/10")} />}
          </div>
        ))}
      </div>

      <Card className="bg-slate-900/65 backdrop-blur-2xl border-white/10 rounded-3xl overflow-hidden">
        <CardContent className="p-5 sm:p-8">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div
                key="step1"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                <div className="space-y-5">
                  <div className="space-y-2.5">
                    <Label className="text-slate-300 text-xs font-semibold">
                      {isBn ? 'কোন দেশ থেকে টাকা আনবেন?' : 'Select your home country'}
                    </Label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {countries.map((c) => {
                        const ratePreview = crossRate(c.currency, userCurrency);
                        const isSelected = selectedCountry === c.name;
                        return (
                          <button
                            key={c.name}
                            type="button"
                            onClick={() => {
                              setSelectedCountry(c.name);
                              setAmountSource('');
                            }}
                            className={cn(
                              "text-left p-3 rounded-2xl border transition-all",
                              isSelected
                                ? "bg-emerald-500/15 border-emerald-400/50 text-white"
                                : "bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]"
                            )}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xl leading-none">{c.flag}</span>
                              <span className="text-[11px] font-mono font-semibold text-slate-400">{c.currency}</span>
                            </div>
                            <p className="text-sm font-semibold mt-2 truncate">
                              {isBn ? c.labelBn : c.name}
                            </p>
                            <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5 truncate">
                              {ratePreview > 0 ? `1 = ${ratePreview.toLocaleString(undefined, { maximumFractionDigits: 3 })}` : 'Rate N/A'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-slate-300 text-xs font-semibold">
                      {isBn
                        ? `পাঠানোর পরিমাণ (${currentCountry.labelBn} · ${currentCountry.currency})`
                        : `Amount (${currentCountry.currency})`}
                    </Label>
                    <div className="relative">
                      <Input 
                        type="number"
                        placeholder="0.00"
                        value={amountSource}
                        onChange={(e) => setAmountSource(e.target.value)}
                        className="h-14 bg-white/[0.04] border-white/15 text-2xl font-display font-bold rounded-2xl pl-12 text-white tabular-nums"
                      />
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold">{currentCountry.symbol}</span>
                    </div>
                  </div>

                  <div className="flex justify-center -my-2">
                    <div className="w-9 h-9 bg-emerald-600/20 border border-emerald-400/30 rounded-full flex items-center justify-center">
                      <ArrowRight className="w-4 h-4 text-emerald-300 rotate-90" />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-slate-300 text-xs font-semibold">
                      {isBn
                        ? `আপনার ${userCountry.name} ওয়ালেটে পাবেন (${userCurrency})`
                        : t('receive_in_wallet') || `Receive in ${userCountry.name} Wallet (${userCurrency})`}
                    </Label>
                    <div className="h-14 bg-slate-950/60 border border-white/10 rounded-2xl px-4 flex items-center justify-between gap-2 text-xl sm:text-2xl font-mono font-bold text-emerald-400 tabular-nums">
                      <span className="truncate">{formatCurrencyAmount(receiveLocalNum, userCurrency)} {userCurrency}</span>
                      <span className="text-xs text-slate-400 font-normal shrink-0">
                        ≈ {localToUsd(receiveLocalNum, userCurrency).toFixed(2)} TC
                      </span>
                    </div>
                  </div>
                </div>

                {/* Rate & Available Accounts Detail Box */}
                <div className="p-4 bg-blue-500/[0.06] border border-blue-500/20 rounded-2xl space-y-2.5">
                  <div className="flex gap-3 items-start">
                    <Info className="w-4 h-4 text-blue-300 mt-0.5 shrink-0" />
                    <div className="text-xs text-slate-300 leading-relaxed space-y-1">
                      <p className="font-semibold text-blue-200">
                        {t('current_rate')} (Tuktak Coin / TC Base)
                      </p>
                      <p className="font-mono tabular-nums text-white">
                        1 {currentCountry.currency} = {countryRate.toLocaleString(undefined, { maximumFractionDigits: 6 })} {userCurrency}
                      </p>
                      <p className="text-slate-400 font-mono tabular-nums">
                        1 TC = {(usdRates[currentCountry.currency] || 0).toLocaleString()} {currentCountry.currency} · 1 TC = {(usdRates[userCurrency] || 0).toLocaleString()} {userCurrency}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-emerald-300" />
                      {isBn
                        ? `${currentCountry.labelBn}-এর সক্রিয় পেমেন্ট মাধ্যম`
                        : `Active payment accounts for ${currentCountry.name}`}
                    </span>
                    <span className={cn("font-semibold tabular-nums", availableBanks.length > 0 ? "text-emerald-300" : "text-amber-300")}>
                      {availableBanks.length > 0
                        ? isBn ? `${availableBanks.length}টি প্রস্তুত` : `${availableBanks.length} available`
                        : isBn ? 'অ্যাডমিনের সাথে যোগাযোগ করুন' : 'Contact admin'}
                    </span>
                  </div>
                </div>

                {adminSettings?.instructions && (
                  <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-1">
                    <p className="text-xs font-semibold text-blue-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {isBn ? 'গুরুত্বপূর্ণ নির্দেশনা' : 'Important Instructions'}
                    </p>
                    <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">
                      {adminSettings.instructions}
                    </p>
                  </div>
                )}

                <Button onClick={handleNext} className="w-full h-13 sm:h-14 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-bold transition-all">
                  {isBn ? 'পরবর্তী ধাপ — অ্যাকাউন্ট দেখুন' : 'Next Step — View Accounts'} <ChevronRight className="ml-2 w-5 h-5" />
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
                <div className="flex items-center gap-2 text-emerald-300 font-bold mb-4">
                  <Building2 className="w-5 h-5" />
                  <h3>
                    {isBn
                      ? `${currentCountry.labelBn}-এর অনুমোদিত পেমেন্ট অ্যাকাউন্ট`
                      : `Verified ${selectedCountry} Payment Accounts`}
                  </h3>
                </div>

                <div className="space-y-4">
                  {getBanksForCountry().length > 0 ? (
                    getBanksForCountry().map((bank: any, idx: number) => (
                      <div key={idx} className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                        <div className="flex justify-between items-start">
                          <div>
                            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">{bank.type || 'BANK'}</p>
                            <h4 className="text-lg font-bold text-white">{bank.bankName}</h4>
                          </div>
                          <div className="w-10 h-10 bg-brand-blue/10 rounded-xl flex items-center justify-center">
                            <CreditCard className="w-5 h-5 text-brand-blue" />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <p className="text-[10px] text-slate-500 uppercase tracking-widest">{t('account_number')}</p>
                            <p className="font-mono text-white text-base">{bank.accountNumber}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-500 uppercase tracking-widest">{t('account_holder')}</p>
                            <p className="text-white text-base font-bold">{bank.accountHolder}</p>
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
                    ))
                  ) : (
                    <div className="p-8 text-center bg-white/5 border border-white/10 rounded-2xl">
                       <p className="text-slate-400">Admin has not configured bank accounts for {selectedCountry}.</p>
                       <p className="text-xs text-slate-500 mt-2">Please contact admin via chat.</p>
                    </div>
                  )}
                  {adminSettings?.instructions && (
                    <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/10">
                      <Label className="text-[10px] text-blue-400 uppercase font-bold tracking-widest block mb-1">Instructions</Label>
                      <p className="text-xs text-slate-400 whitespace-pre-line">{adminSettings.instructions}</p>
                    </div>
                  )}
                  {adminSettings?.terms && (
                    <div className="p-4 rounded-xl bg-red-500/5 border border-red-500/10">
                      <Label className="text-[10px] text-red-400 uppercase font-bold tracking-widest block mb-1">Terms & Conditions</Label>
                      <p className="text-[10px] text-slate-500 italic whitespace-pre-line">{adminSettings.terms}</p>
                    </div>
                  )}
                </div>

                <div className="flex gap-4">
                  <Button variant="ghost" onClick={() => setStep(1)} className="flex-1 h-14 text-slate-400 rounded-2xl font-bold">
                    <ChevronLeft className="mr-2 w-5 h-5" /> {t('back')}
                  </Button>
                  <Button onClick={handleNext} className="flex-1 h-14 bg-green-600 hover:bg-green-700 text-white rounded-2xl font-bold transition-all">
                    {t('confirm')} <ChevronRight className="ml-2 w-5 h-5" />
                  </Button>
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="step3"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                <div className="flex items-center gap-2 text-green-500 font-bold mb-4">
                  <Upload className="w-5 h-5" />
                  <h3>{t('upload_proof')}</h3>
                </div>

                <div className="space-y-6">
                  <div className="space-y-2">
                    <Label className="text-slate-400 text-xs uppercase tracking-widest">Select Payment Receipt</Label>
                    <div 
                      className={cn(
                        "relative border-2 border-dashed rounded-2xl p-8 transition-all cursor-pointer group",
                        proofFile ? "border-green-500/50 bg-green-500/5" : "border-white/10 hover:border-green-500/30 hover:bg-white/5"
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
                          proofFile ? "bg-green-500/20 text-green-500" : "bg-white/5 text-slate-500"
                        )}>
                          <Upload className="w-8 h-8" />
                        </div>
                        <div className="text-center">
                          {proofFile ? (
                            <>
                              <p className="font-bold text-green-500">{proofFile.name}</p>
                              <p className="text-xs text-slate-500 mt-1">Click to change photo</p>
                            </>
                          ) : (
                            <>
                              <p className="font-bold text-slate-300">Click to Upload Receipt</p>
                              <p className="text-xs text-slate-500 mt-1">Upload screen shot of your payment</p>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-slate-400 text-xs uppercase tracking-widest">Transaction Code (Optional)</Label>
                    <Input 
                      placeholder="e.g. TRN12345678"
                      value={transactionCode}
                      onChange={(e) => setTransactionCode(e.target.value)}
                      className="h-14 bg-white/5 border-white/10 rounded-2xl"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-slate-400 text-xs uppercase tracking-widest">{t('password')}</Label>
                    <Input 
                      type="password"
                      placeholder="Enter password to confirm"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-14 bg-white/5 border-white/10 rounded-2xl"
                    />
                  </div>
                </div>

                <div className="flex gap-4 pt-4">
                  <Button variant="ghost" onClick={() => setStep(2)} className="flex-1 h-14 text-slate-400 rounded-2xl font-bold">
                    <ChevronLeft className="mr-2 w-5 h-5" /> {t('back')}
                  </Button>
                  <Button 
                    onClick={handleConfirm} 
                    disabled={isSubmitting || !proofFile || !password}
                    className="flex-1 h-14 bg-green-600 hover:bg-green-700 text-white rounded-2xl font-bold transition-all shadow-lg shadow-green-600/20"
                  >
                    {isSubmitting ? t('processing') : t('confirm_cash_in')} <ChevronRight className="ml-2 w-5 h-5" />
                  </Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </CardContent>
      </Card>
    </div>
  );
}
