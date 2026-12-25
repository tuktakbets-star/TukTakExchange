import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { supabaseService, where } from '../lib/supabaseService';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Send, 
  Search, 
  User, 
  CheckCircle2, 
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  Lock,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2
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
import { useUsdRates } from '../hooks/useUsdRates';
import {
  formatCurrencyAmount,
  getCurrencyDecimals,
  getCurrencySymbol,
  normalizeCountryIdentity,
  resolveUserCountry,
  roundByCurrency,
} from '../lib/currencyConfig';

export default function SendMoney() {
  const { t } = useTranslation();
  const { profile, userCountry, userCurrency } = useAuth();
  const { convert, usdToLocal, localToUsd } = useUsdRates();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [wallet, setWallet] = useState<any>(null);
  
  // Form states
  const [receiverId, setReceiverId] = useState('');
  const [receiverProfile, setReceiverProfile] = useState<any>(null);
  const [receiverCurrency, setReceiverCurrency] = useState<string>('VND');
  const [countryMismatchMsg, setCountryMismatchMsg] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSameCountry = (senderCountryObj: any, recCountryObj: any): boolean => {
    const sNorm =
      normalizeCountryIdentity(senderCountryObj?.code) ||
      normalizeCountryIdentity(senderCountryObj?.name) ||
      normalizeCountryIdentity(senderCountryObj?.currency);
    const rNorm =
      normalizeCountryIdentity(recCountryObj?.code) ||
      normalizeCountryIdentity(recCountryObj?.name) ||
      normalizeCountryIdentity(recCountryObj?.currency);
    if (sNorm?.key && rNorm?.key) return sNorm.key === rNorm.key;
    const sCurr = String(senderCountryObj?.currency || '').toUpperCase();
    const rCurr = String(recCountryObj?.currency || '').toUpperCase();
    return Boolean(sCurr && rCurr && sCurr === rCurr);
  };

  useEffect(() => {
    if (!profile?.uid) return;
    const unsub = supabaseService.subscribeToCollection(
      'wallets',
      [where('uid', '==', profile.uid), where('currency', '==', userCurrency)],
      (data) => setWallet(data[0] || null)
    );
    return () => unsub();
  }, [profile?.uid, userCurrency]);

  const verifyReceiver = async () => {
    const id = receiverId.trim();
    if (!id) return;
    setLoading(true);
    setReceiverProfile(null);
    setCountryMismatchMsg(null);
    try {
      // Search by accountNumber (which is the phone number) in users collection
      const usersByAccount = await supabaseService.getCollection('users', [where('accountNumber', '==', id)]);
      let users = usersByAccount;

      // Fallback to phoneNumber if not found by accountNumber
      if (users.length === 0) {
        users = await supabaseService.getCollection('users', [where('phoneNumber', '==', id)]);
      }
      
      if (users.length > 0) {
        const user = users[0] as any;
        if (user.uid === profile?.uid) {
          toast.error("You cannot send money to yourself");
          return;
        }
        const recWallets = await supabaseService.getCollection('wallets', [
          where('uid', '==', user.uid),
        ]);
        const resolvedRecCountry = resolveUserCountry(user, recWallets);
        if (!isSameCountry(userCountry, resolvedRecCountry)) {
          const msg = `শুধু একই দেশের ইউজারকে Send Money করা যাবে! (আপনার দেশ: ${userCountry.flag} ${userCountry.name}, প্রাপকের দেশ: ${resolvedRecCountry.flag} ${resolvedRecCountry.name})`;
          setCountryMismatchMsg(msg);
          toast.error(msg);
          return;
        }
        setReceiverProfile(user);
        setReceiverCurrency(resolvedRecCountry.currency);
        toast.success(t('receiver_verified'));
      } else {
        toast.error(t('invalid_user'));
      }
    } catch (error) {
      console.error(error);
      toast.error('Search failed');
    } finally {
      setLoading(false);
    }
  };

  const minSendAmount = usdToLocal(0.5, userCurrency);

  const handleNext = () => {
    if (step === 1) {
      if (!receiverProfile) {
        toast.error('Please verify receiver first');
        return;
      }
      setStep(2);
    } else if (step === 2) {
      if (!amount || Number(amount) < minSendAmount) {
        toast.error(`Minimum sending amount is ${formatCurrencyAmount(minSendAmount, userCurrency)} ${userCurrency}`);
        return;
      }
      const spendable = (wallet?.balance || 0) - (wallet?.pendingLocked || 0);
      if (Number(amount) > spendable) {
        toast.error(`Insufficient ${userCurrency} balance`);
        return;
      }
      setStep(3);
    }
  };

  const convertedReceiveAmount = receiverCurrency === userCurrency
    ? Number(amount || 0)
    : roundByCurrency(convert(Number(amount || 0), userCurrency, receiverCurrency), receiverCurrency);

  const handleSend = async () => {
    if (!password) {
      toast.error('Please enter your password to confirm');
      return;
    }

    if (!profile?.uid || !profile?.email) {
      toast.error('You must be logged in to create a transaction.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { error: authError } = await supabaseService.signIn(profile.email, password);
      if (authError) {
        toast.error('Incorrect password. Please try again.');
        setIsSubmitting(false);
        return;
      }

      const receiverWallets = await supabaseService.getCollection('wallets', [
        where('uid', '==', receiverProfile.uid),
      ]);
      const latestRecCountry = resolveUserCountry(receiverProfile, receiverWallets);
      if (!isSameCountry(userCountry, latestRecCountry)) {
        const msg = `শুধু একই দেশের ইউজারকে Send Money করা যাবে! (${userCountry.flag} ${userCountry.name} ↔ ${latestRecCountry.flag} ${latestRecCountry.name})`;
        setCountryMismatchMsg(msg);
        toast.error(msg);
        setIsSubmitting(false);
        setStep(1);
        setReceiverProfile(null);
        return;
      }

      const targetWalletList = receiverWallets.filter(
        (w: any) => String(w.currency || '').toUpperCase() === String(receiverCurrency || '').toUpperCase()
      );

      const amountNum = roundByCurrency(Number(amount), userCurrency);
      const receiveNum = receiverCurrency === userCurrency
        ? amountNum
        : roundByCurrency(convert(amountNum, userCurrency, receiverCurrency), receiverCurrency);
      const usdAmount = Number(localToUsd(amountNum, userCurrency).toFixed(4));

      const senderWalletId = wallet.id;

      // 1. Deduct from sender
      const { success: senderSuccess } = await supabaseService.updateDocument('wallets', senderWalletId, {
        balance: roundByCurrency((wallet.balance || 0) - amountNum, userCurrency),
        updatedAt: new Date().toISOString()
      });

      if (!senderSuccess) throw new Error("Failed to update sender wallet");

      // 2. Credit receiver (auto-initialize wallet if needed)
      let receiverSuccess = false;
      if (targetWalletList.length > 0) {
        const receiverWalletId = targetWalletList[0].id;
        const res = await supabaseService.updateDocument('wallets', receiverWalletId, {
          balance: roundByCurrency((targetWalletList[0].balance || 0) + receiveNum, receiverCurrency),
          updatedAt: new Date().toISOString()
        });
        receiverSuccess = res.success;
      } else {
        receiverSuccess = await supabaseService.setDocument('wallets', `${receiverProfile.uid}_${receiverCurrency}`, {
          uid: receiverProfile.uid,
          currency: receiverCurrency,
          balance: receiveNum,
          updatedAt: new Date().toISOString(),
        });
      }

      if (!receiverSuccess) {
        await supabaseService.updateDocument('wallets', senderWalletId, {
          balance: wallet.balance || 0,
          updatedAt: new Date().toISOString()
        });
        throw new Error("Failed to update receiver wallet. Transaction rolled back.");
      }

      // 3. Add transaction records
      const senderTx = {
        uid: profile?.uid,
        user_name: profile?.full_name || profile?.displayName || "Customer",
        type: 'send',
        status: 'completed',
        amount: amountNum,
        currency: userCurrency,
        usd_amount: usdAmount,
        target_amount: receiveNum,
        target_currency: receiverCurrency,
        receiverId: receiverProfile.uid,
        receiverName: receiverProfile.displayName || 'Tuktak User',
        receiverPhone: receiverProfile.phoneNumber,
        createdAt: new Date().toISOString(),
        description: `Internal Transfer to ${receiverProfile.displayName || receiverProfile.phoneNumber}`
      };

      await supabaseService.addDocument('transactions', senderTx);

      await supabaseService.addDocument('transactions', {
        uid: receiverProfile.uid,
        user_name: receiverProfile.displayName || "Customer",
        type: 'receive',
        status: 'completed',
        amount: receiveNum,
        currency: receiverCurrency,
        usd_amount: usdAmount,
        senderId: profile?.uid,
        senderName: profile?.displayName || 'Tuktak User',
        senderPhone: profile?.phoneNumber,
        createdAt: new Date().toISOString(),
        description: `Internal Transfer from ${profile?.displayName || profile?.phoneNumber}`
      });

      toast.success(t('p2p_transfer_success'));
      navigate('/wallet');
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || t('p2p_transfer_failed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-8 p-4 pt-8">
      <div className="text-center space-y-2">
        <div className="w-20 h-20 bg-blue-500/10 rounded-3xl flex items-center justify-center mx-auto mb-4 rotate-12">
          <Send className="w-10 h-10 text-blue-500 -rotate-12" />
        </div>
        <h1 className="text-3xl font-display font-bold">Transfer Money</h1>
        <p className="text-slate-400 max-w-md mx-auto">
          Transfer {userCurrency} instantly to any Tuktak Exchange user in <span className="text-white font-semibold">{userCountry.flag} {userCountry.name}</span> using their phone number. (Same country only)
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center justify-center gap-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="flex items-center">
            <div className={cn(
              "w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all",
              step >= i ? "bg-brand-blue text-white shadow-lg shadow-blue-600/20" : "bg-white/5 text-slate-500 border border-white/10"
            )}>
              {step > i ? <CheckCircle2 className="w-5 h-5" /> : i}
            </div>
            {i < 3 && <div className={cn("w-8 h-0.5 mx-1", step > i ? "bg-brand-blue" : "bg-white/5")} />}
          </div>
        ))}
      </div>

      <Card className="glass-dark border-white/5 rounded-[2.5rem] overflow-hidden shadow-2xl shadow-blue-900/10">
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
                <div className="flex items-center gap-2 text-blue-500 font-bold mb-4">
                  <User className="w-5 h-5" />
                  <h3>Verify Recipient</h3>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label className="text-slate-400 text-[10px] uppercase tracking-[0.2em] font-bold">Recipient Account Number (Phone)</Label>
                    <div className="relative">
                      <Input 
                        placeholder={userCountry.phonePlaceholder}
                        value={receiverId}
                        onChange={(e) => {
                          setReceiverId(e.target.value);
                          if (receiverProfile) setReceiverProfile(null);
                          if (countryMismatchMsg) setCountryMismatchMsg(null);
                        }}
                        className="h-14 bg-white/5 border-white/10 rounded-2xl pl-12 pr-24 focus:border-brand-blue transition-all"
                      />
                      <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                      <Button 
                        onClick={verifyReceiver} 
                        disabled={loading || !receiverId}
                        className="absolute right-2 top-1/2 -translate-y-1/2 h-10 bg-brand-blue/10 hover:bg-brand-blue/20 text-brand-blue rounded-xl text-xs font-bold px-4 flex items-center gap-2"
                      >
                        {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                        {loading ? 'Verifying...' : 'Verify'}
                      </Button>
                    </div>
                  </div>

                  {receiverProfile ? (
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="p-5 rounded-3xl bg-green-500/5 border border-green-500/20 flex items-center gap-4"
                    >
                      <div className="w-14 h-14 rounded-2xl bg-green-500/10 flex items-center justify-center">
                        <User className="w-8 h-8 text-green-500" />
                      </div>
                      <div className="flex-1">
                        <p className="text-[10px] text-green-500 font-bold uppercase tracking-widest mb-1">Account Holder Name</p>
                        <h4 className="text-xl font-bold text-white">{receiverProfile.displayName || 'Tuktak User'}</h4>
                        <p className="text-xs text-slate-500">
                          {receiverProfile.phoneNumber} • Wallet: {receiverCurrency}
                        </p>
                      </div>
                      <div className="w-8 h-8 rounded-full bg-green-500 text-white flex items-center justify-center">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                    </motion.div>
                  ) : countryMismatchMsg ? (
                    <div className="p-5 rounded-3xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3">
                      <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                      <p className="text-sm font-bold text-rose-200 leading-relaxed">{countryMismatchMsg}</p>
                    </div>
                  ) : (
                    <div className="p-8 border-2 border-dashed border-white/5 rounded-3xl flex flex-col items-center justify-center text-slate-500 italic text-sm text-center gap-1">
                      <span>Enter the receiver's phone number above to confirm their identity.</span>
                      <span className="text-xs not-italic text-amber-400/90 font-semibold">শুধু {userCountry.flag} {userCountry.name}-এর ইউজারদের Send Money করা যাবে।</span>
                    </div>
                  )}
                </div>

                <Button 
                  onClick={handleNext} 
                  disabled={!receiverProfile}
                  className="w-full h-14 bg-brand-blue hover:bg-blue-600 text-white rounded-2xl font-bold transition-all disabled:opacity-50"
                >
                  Step 2: Enter Amount <ChevronRight className="ml-2 w-5 h-5" />
                </Button>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="step2"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-8"
              >
                <div className="p-4 rounded-2xl bg-blue-500/5 border border-blue-500/10 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-blue-500/10 flex items-center justify-center">
                      <User className="w-5 h-5 text-blue-400" />
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Sending To</p>
                      <p className="font-bold text-white">{receiverProfile.displayName}</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold px-3 py-1 rounded-xl bg-white/5 text-blue-400">
                    {receiverCurrency} Wallet
                  </span>
                </div>

                <div className="space-y-6">
                  <div className="space-y-4 text-center">
                    <Label className="text-slate-400 text-xs uppercase tracking-widest">Enter Amount ({userCurrency})</Label>
                    <div className="flex items-center justify-center gap-4">
                      <span className="text-4xl font-display font-medium text-slate-500">{getCurrencySymbol(userCurrency)}</span>
                      <Input 
                        type="number"
                        step={getCurrencyDecimals(userCurrency) === 0 ? '1' : getCurrencyDecimals(userCurrency) === 3 ? '0.001' : '0.01'}
                        placeholder="0.00"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="h-20 bg-transparent border-none text-6xl font-display font-bold text-white text-center w-full focus-visible:ring-0 p-0"
                      />
                    </div>
                    {receiverCurrency !== userCurrency && Number(amount) > 0 && (
                      <p className="text-sm text-emerald-400 font-semibold">
                        Receiver gets {formatCurrencyAmount(convertedReceiveAmount, receiverCurrency)} {receiverCurrency} (via Tuktak Coin / TC)
                      </p>
                    )}
                    <div className="p-3 inline-flex bg-white/5 rounded-2xl border border-white/5">
                       <p className="text-xs text-slate-400">
                         {t('totalBalance')}: <span className="text-white font-bold">{formatCurrencyAmount(wallet?.balance || 0, userCurrency)} {userCurrency}</span>
                       </p>
                    </div>
                  </div>
                </div>

                <div className="flex gap-4">
                  <Button variant="ghost" onClick={() => setStep(1)} className="flex-1 h-14 text-slate-400 rounded-2xl font-bold">
                    <ChevronLeft className="mr-2 w-5 h-5" /> Back
                  </Button>
                  <Button onClick={handleNext} className="flex-1 h-14 bg-brand-blue hover:bg-blue-600 text-white rounded-2xl font-bold transition-all">
                    Step 3: Password <ChevronRight className="ml-2 w-5 h-5" />
                  </Button>
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="step3"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="space-y-8 text-center"
              >
                <div className="w-24 h-24 bg-brand-blue/10 rounded-full flex items-center justify-center mx-auto relative">
                   <Lock className="w-12 h-12 text-brand-blue" />
                   <motion.div 
                    animate={{ rotate: 360 }}
                    transition={{ duration: 10, repeat: Infinity, ease: 'linear' }}
                    className="absolute inset-0 border-2 border-dashed border-brand-blue rounded-full border-spacing-4" 
                   />
                </div>
                
                <div className="space-y-2">
                  <h3 className="text-2xl font-display font-bold text-white">Security Confirmation</h3>
                  <p className="text-slate-400">
                    Please enter your account password to authorize the transfer of{' '}
                    <span className="text-green-400 font-bold">{formatCurrencyAmount(Number(amount), userCurrency)} {userCurrency}</span>{' '}
                    to <span className="text-white font-bold">{receiverProfile.displayName}</span>
                    {receiverCurrency !== userCurrency ? ` (${formatCurrencyAmount(convertedReceiveAmount, receiverCurrency)} ${receiverCurrency})` : ''}
                  </p>
                </div>

                <div className="max-w-xs mx-auto space-y-4 text-left">
                  <Input 
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-16 bg-white/5 border-white/10 text-center text-3xl tracking-[0.4em] rounded-2xl focus:border-brand-blue transition-all"
                  />
                </div>

                <div className="pt-4 flex gap-4">
                  <Button variant="ghost" onClick={() => setStep(2)} className="flex-1 h-14 text-slate-400 rounded-2xl font-bold">
                    {t('cancel')}
                  </Button>
                  <Button 
                    onClick={handleSend} 
                    disabled={isSubmitting || !password}
                    className="flex-1 h-14 bg-brand-blue hover:bg-blue-600 text-white rounded-2xl font-bold shadow-lg shadow-blue-600/20"
                  >
                    {isSubmitting ? 'Sending...' : 'Confirm & Send Money'}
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
