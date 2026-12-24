import React, { useState, useEffect } from 'react';
import { supabaseService, where } from '../../lib/supabaseService';
import { useTranslation } from 'react-i18next';
import { 
  TrendingUp, 
  Plus, 
  ArrowRight, 
  History, 
  Calculator, 
  Globe,
  Calendar,
  Save,
  Trash2,
  CheckCircle2
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useUsdRates } from '@/hooks/useUsdRates';
import {
  SENDER_COUNTRIES,
  PAYOUT_CURRENCIES,
  ALL_CURRENCIES,
  DEFAULT_USD_RATES,
  CountryBdtRateRule,
  computeCountryBdtProfitSplit,
  getSuggestedBaseAmount,
  convertViaUsd,
  getCurrencySymbol,
  formatCurrencyAmount
} from '@/lib/currencyConfig';

export default function AdminRates() {
  const { t } = useTranslation();
  const { usdRates, globalSettingsDoc } = useUsdRates();
  const [rates, setRates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [hubRates, setHubRates] = useState<Record<string, number>>(DEFAULT_USD_RATES);
  const [savingHub, setSavingHub] = useState(false);
  const [calcSource, setCalcSource] = useState<string>('SAR');
  const [calcAmount, setCalcAmount] = useState<number>(100);
  const [calcTarget, setCalcTarget] = useState('BDT');

  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState<any>(null);

  // Country BDT Auto-Profit Rate Rules state
  const [bdtRulesDocId, setBdtRulesDocId] = useState<string | null>(null);
  const [bdtRules, setBdtRules] = useState<Record<string, CountryBdtRateRule>>({});
  const [savingBdtRule, setSavingBdtRule] = useState(false);
  const [syncWithdrawRate, setSyncWithdrawRate] = useState(true);
  const [bdtForm, setBdtForm] = useState<{
    countryCode: string;
    currency: string;
    baseAmount: string;
    actualBdt: string;
    operatorBdt: string;
    publicBdt: string;
    bdtPerTc: string;
  }>({
    countryCode: 'VN',
    currency: 'VND',
    baseAmount: '1000000',
    actualBdt: '5000',
    operatorBdt: '4950',
    publicBdt: '4900',
    bdtPerTc: '100',
  });

  useEffect(() => {
    setHubRates(prev => ({ ...DEFAULT_USD_RATES, ...prev, ...usdRates }));
  }, [usdRates]);

  useEffect(() => {
    const unsubRates = supabaseService.subscribeToCollection('rates', [], (data) => {
      console.log('[AdminRates] Data received:', data);
      setRates(data);
      setLoading(false);
    });
    const unsubBdtRules = supabaseService.subscribeToCollection(
      'admin_settings',
      [where('key', '==', 'country_bdt_rate_rules')],
      (docs) => {
        const doc = docs?.[0];
        if (doc) {
          setBdtRulesDocId(doc.id);
          setBdtRules((doc.value && typeof doc.value === 'object') ? doc.value : {});
        } else {
          setBdtRulesDocId(null);
          setBdtRules({});
        }
      }
    );
    return () => {
      unsubRates();
      unsubBdtRules();
    };
  }, []);

  const handleSelectBdtCountry = (currencyCode: string) => {
    const country = SENDER_COUNTRIES.find(c => c.currency === currencyCode);
    const existing = bdtRules[currencyCode];
    if (existing) {
      setBdtForm({
        countryCode: existing.countryCode || country?.code || currencyCode,
        currency: existing.currency,
        baseAmount: String(existing.baseAmount),
        actualBdt: String(existing.actualBdt),
        operatorBdt: String(existing.operatorBdt),
        publicBdt: String(existing.publicBdt),
        bdtPerTc: String(existing.bdtPerTc || hubRates.BDT || 100),
      });
    } else {
      setBdtForm({
        countryCode: country?.code || currencyCode,
        currency: currencyCode,
        baseAmount: String(getSuggestedBaseAmount(currencyCode)),
        actualBdt: '',
        operatorBdt: '',
        publicBdt: '',
        bdtPerTc: String(Number(hubRates.BDT) > 0 ? Math.round(Number(hubRates.BDT) * 100) / 100 : 100),
      });
    }
  };

  const liveBdtSplit = computeCountryBdtProfitSplit({
    baseAmount: parseFloat(bdtForm.baseAmount) || 0,
    actualBdt: parseFloat(bdtForm.actualBdt) || 0,
    operatorBdt: parseFloat(bdtForm.operatorBdt) || 0,
    publicBdt: parseFloat(bdtForm.publicBdt) || 0,
    bdtPerTc: parseFloat(bdtForm.bdtPerTc) || 100,
  });

  const handleSaveBdtRule = async () => {
    if (!liveBdtSplit.isValid) {
      toast.error(liveBdtSplit.errorMessage || 'সঠিক সংখ্যা দিন');
      return;
    }
    setSavingBdtRule(true);
    try {
      const now = new Date().toISOString();
      const curr = bdtForm.currency.toUpperCase();
      const newRule: CountryBdtRateRule = {
        countryCode: bdtForm.countryCode,
        currency: curr,
        baseAmount: parseFloat(bdtForm.baseAmount),
        actualBdt: parseFloat(bdtForm.actualBdt),
        operatorBdt: parseFloat(bdtForm.operatorBdt),
        publicBdt: parseFloat(bdtForm.publicBdt),
        bdtPerTc: liveBdtSplit.bdtPerTc,
        enabled: true,
        updatedAt: now,
      };
      const updatedRules = { ...bdtRules, [curr]: newRule };

      // 1. Save rule in admin_settings -> country_bdt_rate_rules
      if (bdtRulesDocId) {
        await supabaseService.updateDocument('admin_settings', bdtRulesDocId, {
          value: updatedRules,
          updated_at: now,
        });
      } else {
        const res = await supabaseService.addDocument('admin_settings', {
          key: 'country_bdt_rate_rules',
          value: updatedRules,
          updated_at: now,
        });
        if (res?.id) setBdtRulesDocId(res.id);
      }

      // 2. Auto-update Universal Rate Hub (global_settings.value.usdRates)
      const nextUsdRates: Record<string, number> = {
        ...DEFAULT_USD_RATES,
        ...hubRates,
        USD: 1,
        USDT: 1,
        BDT: liveBdtSplit.bdtPerTc,
        [curr]: liveBdtSplit.publicHubRate,
      };
      if (globalSettingsDoc?.id) {
        await supabaseService.updateDocument('admin_settings', globalSettingsDoc.id, {
          value: {
            ...(globalSettingsDoc.value || {}),
            usdRates: nextUsdRates,
          },
          updated_at: now,
        });
      } else {
        await supabaseService.addDocument('admin_settings', {
          key: 'global_settings',
          value: { usdRates: nextUsdRates },
          updated_at: now,
        });
      }
      setHubRates(nextUsdRates);

      // 3. Optionally sync operator_withdraw_rates so 1 TC = bdtPerTc BDT matches
      if (syncWithdrawRate) {
        const allSettings = await supabaseService.getCollection('admin_settings', []);
        const wdDoc = allSettings?.find((s: any) => s.key === 'operator_withdraw_rates');
        const currentWd = (wdDoc?.value && typeof wdDoc.value === 'object') ? wdDoc.value : {};
        const nextWd = {
          ...currentWd,
          [bdtForm.countryCode]: {
            rateToBdt: liveBdtSplit.bdtPerTc,
            currency: curr,
            updatedAt: now,
          },
          USD: {
            rateToBdt: liveBdtSplit.bdtPerTc,
            currency: 'USD',
            updatedAt: now,
          },
        };
        if (wdDoc?.id) {
          await supabaseService.updateDocument('admin_settings', wdDoc.id, {
            value: nextWd,
            updated_at: now,
          });
        } else {
          await supabaseService.addDocument('admin_settings', {
            key: 'operator_withdraw_rates',
            value: nextWd,
            updated_at: now,
          });
        }
      }

      setBdtRules(updatedRules);
      toast.success(`${curr} অটো-রেট ও লাভ সেভ হয়েছে! পাবলিক: 1 TC = ${liveBdtSplit.publicHubRate.toFixed(2)} ${curr}`);
    } catch (err) {
      console.error('BDT rule save error:', err);
      toast.error('রেট সেভ করতে সমস্যা হয়েছে');
    } finally {
      setSavingBdtRule(false);
    }
  };

  const handleDeleteBdtRule = (curr: string) => {
    setConfirmConfig({
      title: `${curr} অটো-লাভ রুল মুছে ফেলবেন?`,
      description: 'মুছে ফেললে এই দেশের অর্ডারে আর অটো BDT-রুলের কমিশন যুক্ত হবে না (অপারেটরের ব্যক্তিগত কমিশন চালু থাকবে)।',
      variant: 'danger',
      onConfirm: async () => {
        try {
          const next = { ...bdtRules };
          delete next[curr];
          if (bdtRulesDocId) {
            await supabaseService.updateDocument('admin_settings', bdtRulesDocId, {
              value: next,
              updated_at: new Date().toISOString(),
            });
          }
          setBdtRules(next);
          toast.success(`${curr} রুল মুছে ফেলা হয়েছে`);
        } catch {
          toast.error('মুছতে সমস্যা হয়েছে');
        }
      },
    });
    setIsConfirmOpen(true);
  };

  const handleSaveUsdHub = async () => {
    setSavingHub(true);
    try {
      const cleanedRates: Record<string, number> = { USD: 1, USDT: 1 };
      Object.values(ALL_CURRENCIES).forEach(c => {
        const val = Number(hubRates[c.code] || DEFAULT_USD_RATES[c.code] || 1);
        cleanedRates[c.code] = val > 0 ? val : (DEFAULT_USD_RATES[c.code] || 1);
      });

      if (globalSettingsDoc?.id) {
        await supabaseService.updateDocument('admin_settings', globalSettingsDoc.id, {
          value: {
            ...(globalSettingsDoc.value || {}),
            usdRates: cleanedRates
          },
          updated_at: new Date().toISOString()
        });
      } else {
        await supabaseService.addDocument('admin_settings', {
          key: 'global_settings',
          value: { usdRates: cleanedRates },
          updated_at: new Date().toISOString()
        });
      }
      toast.success('Universal TC (Tuktak Coin) Hub rates saved!');
    } catch (err) {
      console.error('TC Hub save error:', err);
      toast.error('Failed to save TC Hub rates');
    } finally {
      setSavingHub(false);
    }
  };

  const [tieredRates, setTieredRates] = useState<any[]>([{ min: 0, max: 0, rate: 0 }]);
  const [tieredFees, setTieredFees] = useState<any[]>([{ min: 0, max: 0, fee: 0, type: 'percent' as 'percent' | 'flat' }]);
  const [selectedRateId, setSelectedRateId] = useState<string | null>(null);
  const [activeRateTab, setActiveRateTab] = useState<'rate' | 'fee'>('rate');

  const handleUpdateRate = async (e: React.FormEvent<HTMLFormElement>, id?: string) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const target = (formData.get('target') as string)?.toUpperCase().trim();
    const rate = parseFloat(formData.get('rate') as string);
    const date = formData.get('date') as string;
    const withdrawFee = parseFloat(formData.get('withdrawFee') as string) || 0;
    const rechargeFee = parseFloat(formData.get('rechargeFee') as string) || 0;

    try {
      if (id) {
        const { success, error } = await supabaseService.updateDocument('rates', id, { 
          rate, 
          updated_at: new Date().toISOString(),
          effective_date: date,
          tiered_rates: selectedRateId === id ? tieredRates : undefined,
          tiered_fees: selectedRateId === id ? tieredFees : undefined,
          withdraw_fee: withdrawFee,
          recharge_fee: rechargeFee
        });
        if (!success) throw error;
        toast.success(t('rate_updated_success'));
      } else {
        const res = await supabaseService.addDocument('rates', {
          base: 'VND',
          target,
          rate,
          effective_date: date,
          updated_at: new Date().toISOString(),
          tiered_rates: tieredRates,
          tiered_fees: tieredFees,
          withdraw_fee: withdrawFee,
          recharge_fee: rechargeFee
        });
        if (!res) throw new Error('Failed to add document');
        toast.success(t('new_rate_added'));
        (e.target as HTMLFormElement).reset();
        setTieredRates([{ min: 0, max: 0, rate: 0 }]);
        setTieredFees([{ min: 0, max: 0, fee: 0, type: 'percent' }]);
      }

      // Sync with adminSettings global_settings rates
      const currentSettingsList = await supabaseService.getCollection('admin_settings', [
        where('key', '==', 'global_settings')
      ]);
      
      const globalSettings = currentSettingsList?.[0];
      if (globalSettings) {
        const updatedRates = { ...(globalSettings.value?.rates || {}) };
        updatedRates[target] = rate;
        
        await supabaseService.updateDocument('admin_settings', globalSettings.id, {
          value: { ...globalSettings.value, rates: updatedRates },
          updated_at: new Date().toISOString()
        });
      }
    } catch (error) {
      console.error('Rate save error:', error);
      toast.error(t('rate_save_failed'));
    }
  };

  const handleDeleteRate = async (id: string) => {
    setConfirmConfig({
      title: t('delete_rate_confirm'),
      description: t('delete_rate_confirm_msg'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          await supabaseService.deleteDocument('rates', id);
          toast.success(t('rate_deleted_success'));
        } catch (error) {
          toast.error(t('delete_failed'));
        }
      }
    });
    setIsConfirmOpen(true);
  };

  const selectedRateDoc = rates.find(r => r.target?.toUpperCase() === calcTarget?.toUpperCase());
  const selectedTieredRates = Array.isArray(selectedRateDoc?.tiered_rates) ? selectedRateDoc.tiered_rates : 
                              (Array.isArray(selectedRateDoc?.tieredRates) ? selectedRateDoc.tieredRates : []);

  const calcUsdAmount = calcSource === 'USD' ? calcAmount : (calcAmount / (Number(hubRates[calcSource]) || 1));
  const applicableTierForCalc = selectedTieredRates.find((tier: any) => {
    const tierIsUsd = tier.currency === 'USD' || selectedRateDoc?.base === 'USD';
    const checkVal = tierIsUsd ? calcUsdAmount : calcAmount;
    const min = Number(tier.min) || 0;
    const max = Number(tier.max) || 0;
    return checkVal >= min && (max === 0 || checkVal <= max);
  });

  const effectiveTargetPerUsd =
    applicableTierForCalc && Number(applicableTierForCalc.rate) > 0 && (applicableTierForCalc.currency === 'USD' || selectedRateDoc?.base === 'USD')
      ? Number(applicableTierForCalc.rate)
      : (Number(hubRates[calcTarget]) || DEFAULT_USD_RATES[calcTarget] || 1);

  const effectiveHubRates = {
    ...hubRates,
    [calcTarget]: effectiveTargetPerUsd
  };

  const result = calcSource === 'VND' && applicableTierForCalc && applicableTierForCalc.currency !== 'USD' && selectedRateDoc?.base !== 'USD' && Number(applicableTierForCalc.rate) > 0
    ? calcAmount / Number(applicableTierForCalc.rate)
    : convertViaUsd(calcAmount, calcSource, calcTarget, effectiveHubRates);

  const crossRateDisplay = calcAmount > 0 ? result / calcAmount : 0;

  return (
    <div className="space-y-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold">{t('manageRates')}</h1>
          <p className="text-slate-400 mt-1">{t('realTimeStats')}</p>
        </div>
      </div>

      {/* Country BDT Auto-Profit Rate Manager (Zero TC Math Needed) */}
      <Card className="glass-dark border-emerald-500/20 rounded-[2.5rem] p-6 sm:p-8 shadow-2xl shadow-emerald-500/5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-emerald-500/15 rounded-2xl flex items-center justify-center text-emerald-400">
              <Calculator className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-xl font-display font-bold text-white">সহজ BDT অটো-লাভ ও রেট সেটআপ</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                শুধু <span className="text-white font-bold">আসল BDT</span>, <span className="text-amber-300 font-bold">অপারেটর BDT</span> আর <span className="text-emerald-300 font-bold">পাবলিক BDT</span> লিখুন — অ্যাপ নিজে থেকেই TC রেট, অপারেটরের কমিশন ও আপনার লাভ অটো হিসাব করবে।
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-black/30 border border-white/10 rounded-2xl px-3 py-2 shrink-0">
            <span className="text-[11px] font-bold text-slate-400 whitespace-nowrap">1 TC =</span>
            <Input
              type="number"
              step="any"
              value={bdtForm.bdtPerTc}
              onChange={(e) => setBdtForm(prev => ({ ...prev, bdtPerTc: e.target.value }))}
              className="h-8 w-20 bg-white/5 border-white/10 rounded-lg font-mono font-bold text-sm text-amber-300 text-center px-2"
            />
            <span className="text-[11px] font-bold text-amber-300">৳ BDT</span>
            {Number(bdtForm.bdtPerTc) !== 100 && (
              <button
                type="button"
                onClick={() => setBdtForm(prev => ({ ...prev, bdtPerTc: '100' }))}
                className="text-[10px] font-black text-emerald-400 hover:text-emerald-300 px-2 py-1 rounded-lg bg-emerald-500/10 whitespace-nowrap"
              >
                ১০০ করুন
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-5">
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest text-slate-400">দেশ নির্বাচন করুন</Label>
            <select
              value={bdtForm.currency}
              onChange={(e) => handleSelectBdtCountry(e.target.value)}
              className="w-full h-12 bg-black/40 border border-white/10 rounded-2xl px-3 text-sm font-bold text-white outline-none focus:ring-2 focus:ring-emerald-500/30"
            >
              {SENDER_COUNTRIES.map((c) => (
                <option key={c.code} value={c.currency}>
                  {c.flag} {c.name} ({c.currency})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest text-slate-400">বেস পরিমাণ ({bdtForm.currency})</Label>
            <Input
              type="number"
              step="any"
              placeholder="1000000"
              value={bdtForm.baseAmount}
              onChange={(e) => setBdtForm(prev => ({ ...prev, baseAmount: e.target.value }))}
              className="h-12 bg-black/40 border-white/10 rounded-2xl font-mono font-bold text-white"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest text-blue-300">আসল রেট (৳ BDT)</Label>
            <Input
              type="number"
              step="any"
              placeholder="5000"
              value={bdtForm.actualBdt}
              onChange={(e) => setBdtForm(prev => ({ ...prev, actualBdt: e.target.value }))}
              className="h-12 bg-blue-500/5 border-blue-500/25 rounded-2xl font-mono font-bold text-blue-200"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest text-amber-300">অপারেটর রেট (৳ BDT)</Label>
            <Input
              type="number"
              step="any"
              placeholder="4950"
              value={bdtForm.operatorBdt}
              onChange={(e) => setBdtForm(prev => ({ ...prev, operatorBdt: e.target.value }))}
              className="h-12 bg-amber-500/5 border-amber-500/25 rounded-2xl font-mono font-bold text-amber-200"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest text-emerald-300">পাবলিক রেট (৳ BDT)</Label>
            <Input
              type="number"
              step="any"
              placeholder="4900"
              value={bdtForm.publicBdt}
              onChange={(e) => setBdtForm(prev => ({ ...prev, publicBdt: e.target.value }))}
              className="h-12 bg-emerald-500/5 border-emerald-500/25 rounded-2xl font-mono font-bold text-emerald-200"
            />
          </div>
        </div>

        {/* Live 3-way auto profit split preview */}
        {liveBdtSplit.isValid ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5">
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25">
              <p className="text-[10px] font-black uppercase tracking-widest text-emerald-300">পাবলিক পাবে (প্রতি {Number(bdtForm.baseAmount).toLocaleString()} {bdtForm.currency})</p>
              <p className="text-2xl font-black text-white mt-1">৳{Number(bdtForm.publicBdt).toLocaleString()}</p>
              <p className="text-xs font-bold text-emerald-300 mt-0.5 tabular-nums">
                = {liveBdtSplit.publicTc.toFixed(2)} TC (1 TC = {liveBdtSplit.publicHubRate.toFixed(2)} {bdtForm.currency})
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25">
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-300">অপারেটরের অটো লাভ (কমিশন)</p>
              <p className="text-2xl font-black text-white mt-1">+৳{liveBdtSplit.operatorProfitBdt.toLocaleString(undefined, { maximumFractionDigits: 2 })}</p>
              <p className="text-xs font-bold text-amber-300 mt-0.5 tabular-nums">
                = +{liveBdtSplit.operatorProfitTc.toFixed(2)} TC (≈ {liveBdtSplit.operatorCommissionPercent.toFixed(2)}%)
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-blue-500/10 border border-blue-500/25">
              <p className="text-[10px] font-black uppercase tracking-widest text-blue-300">আপনার (এডমিন) লাভ</p>
              <p className="text-2xl font-black text-white mt-1">+৳{liveBdtSplit.adminProfitBdt.toLocaleString(undefined, { maximumFractionDigits: 2 })}</p>
              <p className="text-xs font-bold text-blue-300 mt-0.5 tabular-nums">
                = +{liveBdtSplit.adminProfitTc.toFixed(2)} TC (মোট স্প্রেড ৳{liveBdtSplit.totalSpreadBdt.toLocaleString(undefined, { maximumFractionDigits: 2 })})
              </p>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-xs font-bold text-rose-300 mb-5">
            {liveBdtSplit.errorMessage}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={syncWithdrawRate}
              onChange={(e) => setSyncWithdrawRate(e.target.checked)}
              className="w-4 h-4 rounded accent-emerald-500"
            />
            <span>অপারেটর Withdraw TK Rate-ও অটো সিঙ্ক করুন (1 TC = ৳{liveBdtSplit.bdtPerTc})</span>
          </label>
          <Button
            type="button"
            onClick={handleSaveBdtRule}
            disabled={savingBdtRule || !liveBdtSplit.isValid}
            className="h-12 px-6 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-2xl shadow-lg shadow-emerald-500/20"
          >
            <Save className="w-4 h-4 mr-2" />
            {savingBdtRule ? 'সেভ হচ্ছে...' : 'সেভ করুন ও অটো-রেট চালু করুন'}
          </Button>
        </div>

        {/* Saved Country BDT Auto-Profit Rules */}
        {Object.keys(bdtRules).length > 0 && (
          <div className="mt-6 pt-6 border-t border-white/10 space-y-3">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">সেভ করা দেশের অটো-লাভ রুল ({Object.keys(bdtRules).length})</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(Object.entries(bdtRules) as Array<[string, CountryBdtRateRule]>).map(([currKey, r]) => {
                const country = SENDER_COUNTRIES.find(c => c.currency === currKey);
                const sp = computeCountryBdtProfitSplit(r, r.bdtPerTc || 100);
                return (
                  <div key={currKey} className="p-4 rounded-2xl bg-white/5 border border-white/10 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-lg">{country?.flag || '🌍'}</span>
                        <div className="min-w-0">
                          <p className="text-sm font-black text-white truncate">
                            {country?.name || currKey} ({currKey})
                          </p>
                          <p className="text-[10px] text-slate-400">
                            প্রতি {Number(r.baseAmount).toLocaleString()} {currKey} • 1 TC = ৳{r.bdtPerTc || 100}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleSelectBdtCountry(currKey)}
                          className="h-8 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-slate-200"
                        >
                          এডিট
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => handleDeleteBdtRule(currKey)}
                          className="h-8 w-8 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[11px] pt-2 border-t border-white/5">
                      <div>
                        <span className="text-slate-500 block">আসল / অপারেটর / পাবলিক</span>
                        <span className="font-bold text-white tabular-nums">
                          ৳{r.actualBdt} / ৳{r.operatorBdt} / ৳{r.publicBdt}
                        </span>
                      </div>
                      <div>
                        <span className="text-amber-400 block">অপারেটর লাভ</span>
                        <span className="font-bold text-amber-300 tabular-nums">
                          +৳{sp.operatorProfitBdt.toFixed(0)} ({sp.operatorProfitTc.toFixed(2)} TC)
                        </span>
                      </div>
                      <div>
                        <span className="text-blue-400 block">আপনার লাভ</span>
                        <span className="font-bold text-blue-300 tabular-nums">
                          +৳{sp.adminProfitBdt.toFixed(0)} ({sp.adminProfitTc.toFixed(2)} TC)
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* Universal 1 TC = 1 Tuktak Coin Hub */}
      <Card className="glass-dark border-white/10 rounded-[2.5rem] p-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-amber-500/10 rounded-2xl flex items-center justify-center text-amber-400">
              <Globe className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-xl font-display font-bold">Universal Rate Hub (1 TC = 1 Tuktak Coin)</h3>
              <p className="text-xs text-slate-400 mt-0.5">Set how many units of each currency equal 1 Tuktak Coin (TC). All wallets & transfers convert through this hub.</p>
            </div>
          </div>
          <Button
            onClick={handleSaveUsdHub}
            disabled={savingHub}
            className="h-12 px-6 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-2xl shadow-lg shadow-amber-500/20"
          >
            <Save className="w-4 h-4 mr-2" />
            {savingHub ? 'Saving...' : 'Save TC Hub Rates'}
          </Button>
        </div>

        <div className="space-y-6">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-3">{SENDER_COUNTRIES.length} Sender Countries (1 TC = ?)</p>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              {SENDER_COUNTRIES.map((c) => (
                <div key={c.code} className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold">{c.flag} {c.currency}</span>
                    <span className="text-[10px] text-slate-500 truncate max-w-[90px]">{c.name}</span>
                  </div>
                  <Input
                    type="number"
                    step="any"
                    value={hubRates[c.currency] ?? DEFAULT_USD_RATES[c.currency]}
                    onChange={(e) => setHubRates(prev => ({ ...prev, [c.currency]: parseFloat(e.target.value) || 0 }))}
                    className="h-10 bg-black/30 border-white/10 rounded-xl font-mono font-bold text-sm"
                  />
                  <p className="text-[10px] text-slate-500">1 TC = {hubRates[c.currency] ?? DEFAULT_USD_RATES[c.currency]} {c.currency}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-3">4 Payout Destinations (1 TC = ?)</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {PAYOUT_CURRENCIES.map((c) => (
                <div key={c.code} className="p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-emerald-400">{c.flag} {c.code}</span>
                    <span className="text-[10px] text-slate-400 truncate">{c.name}</span>
                  </div>
                  <Input
                    type="number"
                    step="any"
                    value={hubRates[c.code] ?? DEFAULT_USD_RATES[c.code]}
                    onChange={(e) => setHubRates(prev => ({ ...prev, [c.code]: parseFloat(e.target.value) || 0 }))}
                    className="h-10 bg-black/30 border-white/10 rounded-xl font-mono font-bold text-sm text-emerald-300"
                  />
                  <p className="text-[10px] text-slate-500">1 TC = {hubRates[c.code] ?? DEFAULT_USD_RATES[c.code]} {c.code}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <div className="grid lg:grid-cols-3 gap-8">
        {/* Rate Editor */}
        <Card className="lg:col-span-2 glass-dark border-white/5 rounded-[2.5rem] p-8">
          <div className="flex items-center justify-between mb-8">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-red-600/10 rounded-xl flex items-center justify-center text-red-500">
                <TrendingUp className="w-5 h-5" />
              </div>
              <h3 className="text-xl font-display font-bold">{t('rates')}</h3>
            </div>
            <Button variant="outline" className="border-white/10 bg-white/5 rounded-xl h-10">
              <History className="w-4 h-4 mr-2" />
              {t('notificationHistory')}
            </Button>
          </div>

          <div className="space-y-6">
            {rates.map((rate) => (
              <form 
                key={rate.id} 
                onSubmit={(e) => handleUpdateRate(e, rate.id)}
                className="grid md:grid-cols-4 gap-4 p-6 bg-white/5 rounded-3xl border border-white/5 items-end group"
              >
                <div className="space-y-2">
                  <Label className="text-[10px] uppercase tracking-widest text-slate-500">{t('currency_pair')}</Label>
                  <div className="flex items-center gap-2 h-12 px-4 bg-white/5 rounded-xl border border-white/10 font-bold">
                    <span className="text-purple-500">{rate.target}</span>
                    <ArrowRight className="w-3 h-3 text-slate-600" />
                    <span className="text-red-500">VND</span>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-[10px] uppercase tracking-widest text-slate-500">{t('rate_value')} (1 {rate.target} = ? VND)</Label>
                  <Input 
                    key={`${rate.id}-rate-${rate.rate}`}
                    name="rate" 
                    type="number" 
                    step="any" 
                    defaultValue={rate.rate} 
                    className="h-12 bg-white/5 border-white/10 rounded-xl font-display font-bold" 
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-[10px] uppercase tracking-widest text-slate-500">{t('effective_date')}</Label>
                  <Input 
                    key={`${rate.id}-date-${rate.effectiveDate}`}
                    name="date" 
                    type="date" 
                    defaultValue={rate.effectiveDate || new Date().toISOString().split('T')[0]} 
                    className="h-12 bg-white/5 border-white/10 rounded-xl text-xs" 
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-[10px] uppercase tracking-widest text-slate-500">Service Fees (% / Flat)</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="relative">
                       <Input name="withdrawFee" type="number" step="any" defaultValue={rate.withdrawFee || 0} className="h-12 bg-white/5 border-white/10 rounded-xl font-bold text-xs pl-8" />
                       <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[8px] font-black text-slate-600 uppercase">W/D</span>
                    </div>
                    <div className="relative">
                       <Input name="rechargeFee" type="number" step="any" defaultValue={rate.rechargeFee || 0} className="h-12 bg-white/5 border-white/10 rounded-xl font-bold text-xs pl-8" />
                       <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[8px] font-black text-slate-600 uppercase">REC</span>
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button 
                    type="button" 
                    variant="dark" 
                    className={cn(
                      "h-12 px-4 rounded-xl text-[10px] font-bold uppercase tracking-widest",
                      selectedRateId === rate.id ? "bg-red-600/10 text-red-500" : "bg-white/5 text-slate-500"
                    )}
                    onClick={() => {
                       if (selectedRateId === rate.id) {
                         setSelectedRateId(null);
                       } else {
                         setSelectedRateId(rate.id);
                         setTieredRates(rate.tieredRates || [{ min: 0, max: 0, rate: 0 }]);
                         setTieredFees(rate.tieredFees || [{ min: 0, max: 0, fee: 0, type: 'percent' }]);
                       }
                    }}
                  >
                    Tiered
                  </Button>
                  <Button type="submit" className="flex-1 h-12 bg-red-600 hover:bg-red-500 rounded-xl">
                    <Save className="w-4 h-4" />
                  </Button>
                  <Button 
                    type="button" 
                    variant="ghost" 
                    className="h-12 w-12 text-slate-500 hover:text-red-500 hover:bg-red-500/10 rounded-xl"
                    onClick={() => handleDeleteRate(rate.id)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
                {selectedRateId === rate.id && (
                  <div className="col-span-full mt-4 p-6 bg-black/40 rounded-3xl space-y-6 border border-white/10 shadow-2xl animate-in zoom-in-95">
                    <div className="flex p-1 bg-white/5 rounded-xl border border-white/5 w-fit">
                      <button
                        type="button"
                        onClick={() => setActiveRateTab('rate')}
                        className={cn(
                          "px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all",
                          activeRateTab === 'rate' ? "bg-red-600 text-white shadow-lg" : "text-slate-500 hover:text-white"
                        )}
                      >
                        Rate Tiers
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveRateTab('fee')}
                        className={cn(
                          "px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all",
                          activeRateTab === 'fee' ? "bg-red-600 text-white shadow-lg" : "text-slate-500 hover:text-white"
                        )}
                      >
                        Service Fees (Amount Based)
                      </button>
                    </div>

                    {activeRateTab === 'rate' ? (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                           <h5 className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Exchange Rate adjustments based on amount</h5>
                           <Button 
                            type="button" 
                            size="sm" 
                            variant="ghost" 
                            onClick={() => setTieredRates([...tieredRates, { min: 0, max: 0, rate: 0 }])}
                            className="h-7 text-[10px] font-bold uppercase text-red-500"
                           >
                             + Add Rate Tier
                           </Button>
                        </div>
                        {tieredRates.map((tier, tidx) => (
                          <div key={tidx} className="grid grid-cols-4 gap-3 items-end bg-white/5 p-3 rounded-2xl border border-white/5">
                            <div className="space-y-1">
                              <Label className="text-[8px] uppercase text-slate-600 font-black">Min Amount (VND)</Label>
                              <Input 
                                type="number" 
                                value={tier.min} 
                                onChange={(e) => {
                                  const nt = [...tieredRates];
                                  nt[tidx].min = parseFloat(e.target.value);
                                  setTieredRates(nt);
                                }}
                                className="h-10 bg-black/20 border-white/10 text-xs font-bold" 
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[8px] uppercase text-slate-600 font-black">Max Amount (0=∞)</Label>
                              <Input 
                                type="number" 
                                value={tier.max} 
                                onChange={(e) => {
                                  const nt = [...tieredRates];
                                  nt[tidx].max = parseFloat(e.target.value);
                                  setTieredRates(nt);
                                }}
                                className="h-10 bg-black/20 border-white/10 text-xs font-bold" 
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[8px] uppercase text-slate-600 font-black">Applied Rate</Label>
                              <Input 
                                type="number" 
                                step="any"
                                value={tier.rate} 
                                onChange={(e) => {
                                  const nt = [...tieredRates];
                                  nt[tidx].rate = parseFloat(e.target.value);
                                  setTieredRates(nt);
                                }}
                                className="h-10 bg-white/5 border-white/10 text-xs font-black text-red-500" 
                              />
                            </div>
                            <Button 
                              type="button" 
                              variant="ghost" 
                              size="icon" 
                              onClick={() => setTieredRates(tieredRates.filter((_, i) => i !== tidx))}
                              className="h-10 w-10 text-slate-500 hover:text-red-500 hover:bg-red-500/10 rounded-xl"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                           <h5 className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Transaction Fees based on Amount</h5>
                           <Button 
                            type="button" 
                            size="sm" 
                            variant="ghost" 
                            onClick={() => setTieredFees([...tieredFees, { min: 0, max: 0, fee: 0, type: 'percent' }])}
                            className="h-7 text-[10px] font-bold uppercase text-red-500"
                           >
                             + Add Fee Tier
                           </Button>
                        </div>
                        {tieredFees.map((tier, tidx) => (
                          <div key={tidx} className="grid grid-cols-5 gap-3 items-end bg-white/5 p-3 rounded-2xl border border-white/5">
                            <div className="space-y-1">
                              <Label className="text-[8px] uppercase text-slate-600 font-black">Min (VND)</Label>
                              <Input 
                                type="number" 
                                value={tier.min} 
                                onChange={(e) => {
                                  const nt = [...tieredFees];
                                  nt[tidx].min = parseFloat(e.target.value);
                                  setTieredFees(nt);
                                }}
                                className="h-10 bg-black/20 border-white/10 text-xs font-bold" 
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[8px] uppercase text-slate-600 font-black">Max (0=∞)</Label>
                              <Input 
                                type="number" 
                                value={tier.max} 
                                onChange={(e) => {
                                  const nt = [...tieredFees];
                                  nt[tidx].max = parseFloat(e.target.value);
                                  setTieredFees(nt);
                                }}
                                className="h-10 bg-black/20 border-white/10 text-xs font-bold" 
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[8px] uppercase text-slate-600 font-black">Fee Value</Label>
                              <Input 
                                type="number" 
                                step="any"
                                value={tier.fee} 
                                onChange={(e) => {
                                  const nt = [...tieredFees];
                                  nt[tidx].fee = parseFloat(e.target.value);
                                  setTieredFees(nt);
                                }}
                                className="h-10 bg-white/5 border-white/10 text-xs font-black text-blue-500" 
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[8px] uppercase text-slate-600 font-black">Type</Label>
                              <select
                                value={tier.type}
                                onChange={(e) => {
                                  const nt = [...tieredFees];
                                  nt[tidx].type = e.target.value as 'percent' | 'flat';
                                  setTieredFees(nt);
                                }}
                                className="w-full h-10 bg-black/20 border border-white/10 rounded-xl px-2 text-[10px] font-bold text-slate-400 outline-none"
                              >
                                <option value="percent">Percentage (%)</option>
                                <option value="flat">Flat Fee (VND)</option>
                              </select>
                            </div>
                            <Button 
                              type="button" 
                              variant="ghost" 
                              size="icon" 
                              onClick={() => setTieredFees(tieredFees.filter((_, i) => i !== tidx))}
                              className="h-10 w-10 text-slate-500 hover:text-red-500 hover:bg-red-500/10 rounded-xl"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </form>
            ))}

            <div className="p-8 border-2 border-dashed border-white/5 rounded-[2rem] bg-white/[0.02]">
              <h4 className="text-sm font-bold text-slate-400 mb-6 uppercase tracking-widest flex items-center gap-2">
                <Plus className="w-4 h-4" /> {t('add_new_pair')}
              </h4>
              <form onSubmit={(e) => handleUpdateRate(e)} className="grid md:grid-cols-4 gap-4 items-end">
                <div className="space-y-2">
                  <Label>{t('target_currency')}</Label>
                  <Input name="target" placeholder={t('target_currency_placeholder')} required className="h-12 bg-white/5 border-white/10 rounded-xl uppercase" />
                </div>
                <div className="space-y-2">
                  <Label>{t('initial_rate')}</Label>
                  <Input name="rate" type="number" step="any" required className="h-12 bg-white/5 border-white/10 rounded-xl" />
                </div>
                <div className="space-y-2">
                  <Label>{t('effective_date')}</Label>
                  <Input name="date" type="date" defaultValue={new Date().toISOString().split('T')[0]} className="h-12 bg-white/5 border-white/10 rounded-xl" />
                </div>
                <Button type="submit" className="h-12 bg-white/10 hover:bg-white/20 text-white rounded-xl font-bold">
                  {t('add_pair')}
                </Button>
              </form>
            </div>
          </div>
        </Card>

        {/* Calculator Preview */}
        <div className="space-y-8">
          <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8">
            <div className="flex items-center gap-3 mb-8">
              <div className="w-10 h-10 bg-purple-500/10 rounded-xl flex items-center justify-center text-purple-500">
                <Calculator className="w-5 h-5" />
              </div>
              <h3 className="text-xl font-display font-bold">{t('calculator')}</h3>
            </div>

            <div className="space-y-6">
              <div className="space-y-2">
                <Label className="text-slate-500 text-xs">Sender Currency</Label>
                <select
                  value={calcSource}
                  onChange={(e) => setCalcSource(e.target.value)}
                  className="w-full h-12 bg-white/5 border border-white/10 rounded-2xl px-4 text-white outline-none focus:ring-2 focus:ring-purple-500/20 font-bold"
                >
                  <option value="USD">🪙 TC (Tuktak Coin)</option>
                  {Object.values(ALL_CURRENCIES).map(c => (
                    <option key={c.code} value={c.code}>{c.flag} {c.code === 'USD' ? 'TC' : c.code} ({c.name})</option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <Label className="text-slate-500 text-xs">{t('amount')}</Label>
                <div className="relative">
                  <Input 
                    type="number" 
                    step="any"
                    value={calcAmount} 
                    onChange={(e) => setCalcAmount(parseFloat(e.target.value) || 0)}
                    className="h-14 bg-white/5 border-white/10 rounded-2xl pl-14 font-display font-bold text-lg" 
                  />
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">{getCurrencySymbol(calcSource)}</span>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-slate-500 text-xs">{t('receiver_gets')}</Label>
                <select 
                  value={calcTarget} 
                  onChange={(e) => setCalcTarget(e.target.value)}
                  className="w-full h-14 bg-white/5 border border-white/10 rounded-2xl px-4 text-white outline-none focus:ring-2 focus:ring-purple-500/20 font-bold"
                >
                  {Object.values(ALL_CURRENCIES).map(c => (
                    <option key={c.code} value={c.code}>{c.flag} {c.code === 'USD' ? 'TC' : c.code} ({c.name})</option>
                  ))}
                </select>
              </div>

              <div className="p-8 bg-gradient-to-br from-purple-600 to-blue-600 rounded-[2rem] text-white shadow-xl shadow-purple-600/20">
                <p className="text-xs opacity-80 uppercase tracking-widest font-bold mb-2">{t('estimated_result')}</p>
                <div className="flex items-baseline gap-2">
                  <h4 className="text-4xl font-display font-bold">{formatCurrencyAmount(result, calcTarget)}</h4>
                  <span className="text-xl font-bold opacity-80">{calcTarget === 'USD' ? 'TC' : calcTarget}</span>
                </div>
                <div className="mt-4 pt-4 border-t border-white/10 flex items-center justify-between text-[10px] font-bold uppercase tracking-widest opacity-80">
                  <span>1 {calcSource === 'USD' ? 'TC' : calcSource} ≈ {crossRateDisplay.toFixed(4)} {calcTarget === 'USD' ? 'TC' : calcTarget}</span>
                  <span>≈ {calcUsdAmount.toFixed(2)} TC</span>
                </div>
              </div>
            </div>
          </Card>

          <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-500">
                <Globe className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-display font-bold">{t('global_sync')}</h3>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed mb-6">
              {t('global_sync_desc')}
            </p>
            <div className="space-y-3">
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <CheckCircle2 className="w-4 h-4 text-green-500" />
                {t('sync_feature_1')}
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <CheckCircle2 className="w-4 h-4 text-green-500" />
                {t('sync_feature_2')}
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <CheckCircle2 className="w-4 h-4 text-green-500" />
                {t('sync_feature_3')}
              </div>
            </div>
          </Card>
        </div>
      </div>
      <ConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={confirmConfig?.onConfirm || (() => {})}
        title={confirmConfig?.title || ''}
        description={confirmConfig?.description || ''}
        variant={confirmConfig?.variant}
      />
    </div>
  );
}
