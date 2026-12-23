import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';
import { useUsdRates } from '../hooks/useUsdRates';
import {
  formatCurrencyAmount,
  getCurrencyDecimals,
  getCurrencySymbol,
  PAYOUT_CURRENCIES,
  roundByCurrency,
  SENDER_COUNTRIES,
} from '../lib/currencyConfig';
import { cn } from '@/lib/utils';
import {
  ArrowLeft,
  Search,
  RefreshCw,
  BadgeDollarSign,
  ArrowRightLeft,
  ArrowRight,
  X,
  Clock,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { HeaderLogoTMark } from '../components/landing/CosmicIllustrations';

const CRYSTAL_SURFACE_STYLE: React.CSSProperties = {
  backgroundColor: '#050b24',
  backgroundImage:
    'radial-gradient(circle at 8% 12%, rgba(14,165,233,0.18) 0%, transparent 45%), radial-gradient(circle at 92% 88%, rgba(192,38,211,0.2) 0%, transparent 48%)',
};

const STORAGE_BASE_KEY = 'tuktak_live_rates_base_v1';
const STORAGE_TARGET_KEY = 'tuktak_live_rates_target_v1';

const VALID_CURRENCY_CODES = new Set<string>([
  'USD',
  ...SENDER_COUNTRIES.map((c) => c.currency),
  ...PAYOUT_CURRENCIES.map((p) => p.code),
]);

function readStoredCurrency(key: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  try {
    const val = String(localStorage.getItem(key) || '').trim().toUpperCase();
    if (val && VALID_CURRENCY_CODES.has(val)) return val;
  } catch {}
  return fallback;
}

function writeStoredCurrency(key: string, code: string) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, code.toUpperCase());
  } catch {}
}

function getRoundPresetAmounts(currency: string, usdRates: Record<string, number>): number[] {
  const rate = Math.max(0.01, Number(usdRates[currency] || 1));
  const approx100Usd = rate * 100;
  const exp = Math.floor(Math.log10(Math.max(10, approx100Usd)) + 0.3);
  const mid = Math.pow(10, Math.max(2, Math.min(7, exp)));
  return [mid / 10, mid, mid * 10];
}

export default function LiveRates() {
  const { t, i18n } = useTranslation();
  const isBn = i18n.language?.startsWith('bn');
  const navigate = useNavigate();
  const { user } = useAuth();
  const { usdRates, convert, crossRate } = useUsdRates();

  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>('');
  const searchBoxRef = React.useRef<HTMLDivElement>(null);

  const [baseCurrency, setBaseCurrency] = useState<string>(() =>
    readStoredCurrency(STORAGE_BASE_KEY, 'USD')
  );
  const [calcTarget, setCalcTarget] = useState<string>(() => {
    const savedBase = readStoredCurrency(STORAGE_BASE_KEY, 'USD');
    const savedTarget = readStoredCurrency(STORAGE_TARGET_KEY, 'BDT');
    return savedTarget === savedBase ? (savedBase === 'BDT' ? 'USD' : 'BDT') : savedTarget;
  });
  const [calcAmount, setCalcAmount] = useState<string>(() => {
    const savedBase = readStoredCurrency(STORAGE_BASE_KEY, 'USD');
    const presets = getRoundPresetAmounts(savedBase, usdRates);
    return String(presets[1]);
  });

  // Persist last selected currencies on this device across refreshes
  useEffect(() => {
    writeStoredCurrency(STORAGE_BASE_KEY, baseCurrency);
  }, [baseCurrency]);

  useEffect(() => {
    writeStoredCurrency(STORAGE_TARGET_KEY, calcTarget);
  }, [calcTarget]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const BENGALI_KEYWORDS: Record<string, string> = {
    BDT: 'বাংলাদেশ টাকা বিডিটি ঢাকা bangladesh taka',
    INR: 'ভারত ইন্ডিয়া রুপি আইএনআর india rupee',
    PKR: 'পাকিস্তান রুপি পিকেআর pakistan rupee',
    NPR: 'নেপাল রুপি এনপিআর nepal rupee',
    USD: 'টুকটাক কয়েন টিসি ডলার ইউএসডি tc tuktak coin dollar',
    SAR: 'সৌদি আরব রিয়াল এসএআর saudi arabia riyal',
    AED: 'দুবাই আমিরাত দিরহাম এইডি dubai uae dirham',
    VND: 'ভিয়েতনাম ডং ভিএনডি vietnam dong',
    KWD: 'কুয়েত দিনার কেডব্লিউডি kuwait dinar',
    JOD: 'জর্ডান দিনার জেওডি jordan dinar',
    BND: 'ব্রুনাই ডলার বিএনডি brunei dollar',
    AZN: 'আজারবাইজান মানাত এজেডএন azerbaijan manat',
    MDL: 'মলদোভা লিউ এমডিএল moldova leu',
    BAM: 'বসনিয়া বিএএম bosnia herzegovina',
    OMR: 'ওমান রিয়াল ওএমআর oman rial',
    KGS: 'কিরগিজস্তান কিগিস্তান সোম কেজিএস kyrgyzstan som',
  };

  const targetCurrencies = useMemo(() => {
    return [
      ...PAYOUT_CURRENCIES.filter((p) => p.code !== baseCurrency).map((p) => ({
        code: p.code,
        name: p.name,
        flag: p.flag || '🌍',
        isSender: false,
      })),
      ...(baseCurrency !== 'USD'
        ? [{ code: 'USD', name: 'Tuktak Coin (TC)', flag: '🪙', isSender: false }]
        : []),
      ...SENDER_COUNTRIES.filter((c) => c.currency !== baseCurrency).map((c) => ({
        code: c.currency,
        name: c.name,
        flag: c.flag,
        isSender: true,
      })),
    ];
  }, [baseCurrency]);

  const allSearchableCurrencies = useMemo(() => {
    const senderItems = SENDER_COUNTRIES.map((c) => ({
      code: c.currency,
      name: c.name,
      flag: c.flag,
      isSender: true,
    }));
    const payoutItems = PAYOUT_CURRENCIES.map((p) => ({
      code: p.code,
      name: p.name,
      flag: p.flag || '🌍',
      isSender: false,
    }));
    return [
      ...payoutItems,
      { code: 'USD', name: 'Tuktak Coin (TC)', flag: '🪙', isSender: false },
      ...senderItems,
    ];
  }, []);

  const matchesSearchQuery = (item: { code: string; name: string }, rawQuery: string) => {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return true;
    const aliases = (BENGALI_KEYWORDS[item.code] || '').toLowerCase();
    return (
      item.code.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      aliases.includes(q)
    );
  };

  const filteredTargets = useMemo(
    () => targetCurrencies.filter((item) => matchesSearchQuery(item, search)),
    [targetCurrencies, search]
  );

  const searchResults = useMemo(
    () => allSearchableCurrencies.filter((item) => matchesSearchQuery(item, search)),
    [allSearchableCurrencies, search]
  );

  useEffect(() => {
    if (filteredTargets.length > 0 && !filteredTargets.some((c) => c.code === calcTarget)) {
      setCalcTarget(filteredTargets[0].code);
    }
  }, [filteredTargets, calcTarget]);

  const numericAmount = Math.max(0, parseFloat(calcAmount) || 0);
  const activeCross = crossRate(baseCurrency, calcTarget);
  const inverseCross = crossRate(calcTarget, baseCurrency);
  const result = roundByCurrency(convert(numericAmount, baseCurrency, calcTarget), calcTarget);

  const selectedSenderMeta = useMemo(() => {
    if (baseCurrency === 'USD') {
      return { flag: '🪙', currency: 'TC', name: 'Tuktak Coin (TC)' };
    }
    const sender = SENDER_COUNTRIES.find((c) => c.currency === baseCurrency);
    if (sender) return sender;
    const payout = PAYOUT_CURRENCIES.find((p) => p.code === baseCurrency);
    if (payout) return { flag: payout.flag || '🌍', currency: payout.code, name: payout.name };
    return { flag: '🪙', currency: 'TC', name: 'Tuktak Coin (TC)' };
  }, [baseCurrency]);

  const selectedTargetMeta = useMemo(
    () => targetCurrencies.find((c) => c.code === calcTarget) || targetCurrencies[0],
    [targetCurrencies, calcTarget]
  );

  const canSwapDirection = baseCurrency !== calcTarget;

  const presetAmounts = useMemo(
    () => getRoundPresetAmounts(baseCurrency, usdRates),
    [baseCurrency, usdRates]
  );

  const handleBaseChange = (nextCurrency: string) => {
    setBaseCurrency(nextCurrency);
    const nextPresets = getRoundPresetAmounts(nextCurrency, usdRates);
    setCalcAmount(String(nextPresets[1]));
    if (nextCurrency === calcTarget) {
      setCalcTarget(nextCurrency === 'BDT' ? 'USD' : 'BDT');
    }
  };

  const handleSwapCurrencies = () => {
    if (!canSwapDirection) return;
    const prevBase = baseCurrency;
    const prevTarget = calcTarget;
    setBaseCurrency(prevTarget);
    setCalcTarget(prevBase);
    const nextPresets = getRoundPresetAmounts(prevTarget, usdRates);
    setCalcAmount(String(nextPresets[1]));
  };

  const handleRefresh = () => {
    setIsRefreshing(true);
    const now = new Date();
    setLastUpdatedLabel(
      now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    );
    setTimeout(() => setIsRefreshing(false), 600);
  };

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  const handleSendMoneyNow = () => {
    if (user) {
      navigate('/exchange');
    } else {
      navigate('/auth?mode=register');
    }
  };

  const formatRateValue = (val: number, currencyCode: string) => {
    const decimals = getCurrencyDecimals(currencyCode);
    if (val < 1) return val.toFixed(4);
    if (val < 10) return val.toFixed(3);
    return val.toFixed(decimals === 0 ? 0 : 2);
  };

  const baseDisplayCode = baseCurrency === 'USD' ? 'TC' : baseCurrency;
  const targetDisplayCode = calcTarget === 'USD' ? 'TC' : calcTarget;

  return (
    <div className="min-h-screen w-full bg-[#03061a] text-slate-50 relative overflow-x-hidden flex flex-col">
      {/* Cosmic Ambient Backdrop */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="absolute inset-0 opacity-75"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 75% 55% at 15% 15%, rgba(14,165,233,0.18), transparent 65%), radial-gradient(ellipse 70% 55% at 88% 82%, rgba(192,38,211,0.16), transparent 65%)',
          }}
        />
        <div
          className="absolute inset-0 opacity-35"
          style={{
            backgroundImage:
              'radial-gradient(1.5px 1.5px at 34px 48px, rgba(165,243,252,0.85), transparent), radial-gradient(1.5px 1.5px at 142px 96px, rgba(240,171,252,0.7), transparent), radial-gradient(1px 1px at 88px 158px, rgba(255,255,255,0.65), transparent)',
            backgroundSize: '211px 197px, 277px 251px, 163px 179px',
          }}
        />
      </div>

      {/* Compact Top Navigation Bar */}
      <header className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleBack}
            aria-label={isBn ? 'পিছনে যান' : 'Go back'}
            className="h-10 w-10 rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <Link to="/" className="flex items-center gap-2 whitespace-nowrap shrink-0 group">
            <HeaderLogoTMark className="w-7 h-7 transition-transform duration-200 group-hover:scale-105" />
            <span className="font-display font-bold text-base tracking-tight text-white">
              Tuktak<span className="text-cyan-300">Exchange</span>
            </span>
          </Link>
        </div>

        <button
          type="button"
          onClick={handleSendMoneyNow}
          className="h-9 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {user ? t('exchange_now') : t('login')}
        </button>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-8 flex items-center">
        <div className="w-full grid lg:grid-cols-12 gap-6 lg:gap-10 items-center">
          {/* Left Column: Title, Universal 1 TC Info, Base Country Selector & Currency Search */}
          <section className="lg:col-span-5 space-y-5">
            <div className="space-y-2.5">
              <h1
                className="text-3xl sm:text-4xl font-display font-bold tracking-tight text-white leading-[1.15]"
                style={{ textWrap: 'balance' }}
              >
                {t('liveExchangeRates')}
              </h1>
              <p className="text-sm sm:text-base text-slate-300/90 leading-relaxed max-w-md">
                {isBn
                  ? '১১টি প্রেরণকারী দেশের মধ্যে ১ TC (টুকটাক কয়েন) ইউনিভার্সাল কনভার্সন রেট'
                  : '1 TC (Tuktak Coin) universal conversion across all 11 sender countries'}
              </p>
            </div>

            {/* Kept Controls: Sender Country Selector + Search Currency + Refresh */}
            <div className="space-y-3 pt-1">
              <div className="space-y-1.5">
                <Label
                  htmlFor="base-country-select"
                  className="text-xs font-medium text-slate-400"
                >
                  {isBn ? 'পাঠানোর দেশ ও মুদ্রা' : 'Sender Country'}
                </Label>
                <select
                  id="base-country-select"
                  value={baseCurrency}
                  onChange={(e) => handleBaseChange(e.target.value)}
                  className="w-full h-12 rounded-2xl border border-cyan-400/25 bg-[#070f2e] px-4 text-sm sm:text-base font-semibold text-white outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20 transition-colors cursor-pointer"
                >
                  <option value="USD" className="bg-[#070f2e] text-white">
                    🪙 Tuktak Coin (TC)
                  </option>
                  {SENDER_COUNTRIES.map((c) => (
                    <option key={c.code} value={c.currency} className="bg-[#070f2e] text-white">
                      {c.flag} {c.name} ({c.currency})
                    </option>
                  ))}
                  {PAYOUT_CURRENCIES.map((p) => (
                    <option key={p.code} value={p.code} className="bg-[#070f2e] text-white">
                      {p.flag} {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>

              <div ref={searchBoxRef} className="relative">
                <div className="flex items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                    <input
                      type="text"
                      aria-label={t('search_currency')}
                      placeholder={
                        isBn
                          ? 'কারেন্সি খুঁজুন (যেমন: BDT, সৌদি, ভারত, TC)...'
                          : t('search_currency')
                      }
                      value={search}
                      onFocus={() => setSearchOpen(true)}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setSearchOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setSearchOpen(false);
                        }
                      }}
                      className="w-full h-11 rounded-2xl border border-white/15 focus:border-cyan-400 bg-[#070f2e]/95 pl-10 pr-9 text-sm text-white placeholder:text-slate-400 outline-none transition-colors"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearch('');
                          setSearchOpen(true);
                        }}
                        aria-label={isBn ? 'সার্চ মুছুন' : 'Clear search'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handleRefresh}
                    aria-label={isBn ? 'রেট রিফ্রেশ করুন' : 'Refresh rates'}
                    className="h-11 w-11 rounded-2xl border-white/15 bg-[#070f2e]/90 text-slate-200 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
                  >
                    <RefreshCw
                      className={cn('w-4 h-4', isRefreshing && 'animate-spin text-cyan-300')}
                    />
                  </Button>
                </div>

                {/* Instant Search Results Dropdown */}
                {searchOpen && (
                  <div className="absolute left-0 right-14 top-[calc(100%+8px)] z-30 rounded-2xl border border-cyan-400/35 bg-[#060d2a]/98 backdrop-blur-xl shadow-[0_20px_50px_rgba(0,0,0,0.85)] overflow-hidden">
                    <div className="max-h-64 overflow-y-auto divide-y divide-white/5">
                      {searchResults.length > 0 ? (
                        searchResults.map((item) => {
                          const displayCode = item.code === 'USD' ? 'TC' : item.code;
                          const itemRate = crossRate(baseCurrency, item.code);
                          const isSelectedTarget = calcTarget === item.code;
                          const isSelectedBase = baseCurrency === item.code;
                          return (
                            <div
                              key={item.code}
                              className={cn(
                                'px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors',
                                isSelectedTarget || isSelectedBase
                                  ? 'bg-cyan-400/10'
                                  : 'hover:bg-white/[0.05]'
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.code === baseCurrency && item.isSender) {
                                    setSearch('');
                                    setSearchOpen(false);
                                    return;
                                  }
                                  setCalcTarget(item.code);
                                  setSearch('');
                                  setSearchOpen(false);
                                }}
                                className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                              >
                                <span className="text-lg shrink-0">{item.flag}</span>
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-bold text-white truncate">
                                    {displayCode} · {item.name}
                                  </div>
                                  <div className="text-[11px] font-mono tabular-nums text-cyan-300/90">
                                    1 {baseDisplayCode} = {formatRateValue(itemRate, item.code)}{' '}
                                    {displayCode}
                                  </div>
                                </div>
                              </button>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {item.code !== baseCurrency && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleBaseChange(item.code);
                                      setSearch('');
                                      setSearchOpen(false);
                                    }}
                                    className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
                                  >
                                    {isBn ? 'প্রেরক' : 'Sender'}
                                  </button>
                                )}
                                {item.code !== baseCurrency && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCalcTarget(item.code);
                                      setSearch('');
                                      setSearchOpen(false);
                                    }}
                                    className="px-2 py-1 rounded-lg bg-cyan-400/20 hover:bg-cyan-400/30 border border-cyan-400/35 text-[10px] font-semibold text-cyan-200 cursor-pointer whitespace-nowrap"
                                  >
                                    {isBn ? 'নির্বাচন' : 'Select'}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="px-4 py-5 text-center space-y-2">
                          <p className="text-xs text-slate-400">
                            {isBn ? 'কোনো মুদ্রা খুঁজে পাওয়া যায়নি' : 'No matching currency found'}
                          </p>
                          <button
                            type="button"
                            onClick={() => setSearch('')}
                            className="text-xs font-semibold text-cyan-300 hover:text-white cursor-pointer"
                          >
                            {isBn ? 'সব দেখুন' : 'Show all currencies'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Clean Hairline Reference Lines (Unboxed — No Card Clutter) */}
            <div className="pt-3 border-t border-white/10 space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-400">
                  1 TC ({isBn ? 'টুকটাক কয়েন' : 'Tuktak Coin'})
                </span>
                <span className="font-mono tabular-nums font-semibold text-white">
                  {baseCurrency === 'USD'
                    ? `${formatRateValue(Number(usdRates[calcTarget] || 1), calcTarget)} ${targetDisplayCode}`
                    : `${formatRateValue(Number(usdRates[baseCurrency] || 1), baseCurrency)} ${baseDisplayCode}`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-400">
                  1 {targetDisplayCode}
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-200">
                  {formatRateValue(inverseCross, baseCurrency)} {baseDisplayCode}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-cyan-300" />
                  {t('last_updated')}
                </span>
                <span className="text-slate-300 font-medium">
                  {lastUpdatedLabel || t('just_now')}
                </span>
              </div>
            </div>
          </section>

          {/* Right Column / Main Focal Card: Crystal-Glass Rate Calculator */}
          <section className="lg:col-span-7">
            <div className="rounded-[2rem] p-[1px] bg-gradient-to-br from-cyan-400/55 via-blue-500/30 to-fuchsia-500/55 shadow-[0_28px_80px_rgba(3,7,30,0.85)]">
              <div
                style={CRYSTAL_SURFACE_STYLE}
                className="rounded-[calc(2rem-1px)] p-5 sm:p-8 space-y-5 sm:space-y-6"
              >
                {/* Calculator Card Header */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-blue-600/25 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
                      <BadgeDollarSign className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-xl font-display font-bold text-white leading-tight">
                        {t('rate_calculator')}
                      </h2>
                      <p className="text-xs text-slate-400">
                        {selectedSenderMeta.flag} {selectedSenderMeta.currency} →{' '}
                        {selectedTargetMeta.flag} {targetDisplayCode}
                      </p>
                    </div>
                  </div>

                  {canSwapDirection && (
                    <button
                      type="button"
                      onClick={handleSwapCurrencies}
                      title={isBn ? 'মুদ্রা অদলবদল করুন' : 'Swap currencies'}
                      aria-label={isBn ? 'মুদ্রা অদলবদল করুন' : 'Swap currencies'}
                      className="h-10 px-3 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/10 text-xs font-semibold text-cyan-200 flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{isBn ? 'বদল' : 'Swap'}</span>
                    </button>
                  )}
                </div>

                {/* Quick Amount Presets (Round Figures: 10, 100, 1,000, 100,000, 1,000,000...) */}
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="calc-amount-input" className="text-xs font-medium text-slate-400">
                    {t('amount')} ({baseDisplayCode})
                  </Label>
                  <div className="flex items-center gap-1.5">
                    {presetAmounts.map((presetVal) => {
                      const isActive = Number(calcAmount) === presetVal;
                      return (
                        <button
                          key={presetVal}
                          type="button"
                          onClick={() => setCalcAmount(String(presetVal))}
                          className={cn(
                            'px-2.5 py-1 rounded-lg text-[11px] font-mono tabular-nums font-semibold transition-colors cursor-pointer whitespace-nowrap',
                            isActive
                              ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/40'
                              : 'bg-white/[0.04] text-slate-400 hover:text-white border border-white/10'
                          )}
                        >
                          {presetVal.toLocaleString()}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Amount Input */}
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-base pointer-events-none">
                    {getCurrencySymbol(baseCurrency)}
                  </span>
                  <Input
                    id="calc-amount-input"
                    type="number"
                    min="0"
                    step="any"
                    value={calcAmount}
                    onChange={(e) => setCalcAmount(e.target.value)}
                    className="h-14 bg-[#081031] border-white/15 focus-visible:border-cyan-400/60 focus-visible:ring-cyan-400/20 rounded-2xl pl-12 pr-20 font-mono tabular-nums font-bold text-xl text-white"
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold tracking-wider text-cyan-300 pointer-events-none">
                    {baseDisplayCode}
                  </span>
                </div>

                {/* Receiver Currency Select */}
                <div className="space-y-2">
                  <Label htmlFor="receiver-currency-select" className="text-xs font-medium text-slate-400">
                    {t('receiver_gets')}
                  </Label>
                  {filteredTargets.length > 0 ? (
                    <select
                      id="receiver-currency-select"
                      value={calcTarget}
                      onChange={(e) => setCalcTarget(e.target.value)}
                      className="w-full h-14 bg-[#081031] border border-white/15 focus:border-cyan-400/60 focus:ring-2 focus:ring-cyan-400/20 rounded-2xl px-4 text-white outline-none font-semibold text-sm sm:text-base transition-colors cursor-pointer"
                    >
                      {filteredTargets.map((c) => (
                        <option key={c.code} value={c.code} className="bg-[#081031] text-white">
                          {c.flag} {c.code === 'USD' ? 'TC' : c.code} – {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="w-full h-14 bg-[#081031] border border-white/10 rounded-2xl px-4 flex items-center justify-between text-sm text-slate-400">
                      <span>{isBn ? 'কোনো মিল পাওয়া যায়নি' : 'No matching currency'}</span>
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        className="text-cyan-300 hover:text-white font-semibold text-xs cursor-pointer"
                      >
                        {isBn ? 'সব দেখুন' : 'Reset'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Estimated Result Gradient Card */}
                <div className="relative overflow-hidden p-6 sm:p-7 rounded-[1.6rem] bg-gradient-to-br from-sky-500 via-blue-600 to-fuchsia-600 text-white shadow-[0_18px_50px_rgba(37,99,235,0.4)]">
                  <div
                    className="pointer-events-none absolute -right-10 -top-10 w-40 h-40 rounded-full bg-white/15 blur-2xl"
                    aria-hidden="true"
                  />
                  <p className="text-xs font-semibold text-white/85 tracking-wider mb-1.5">
                    {t('estimated_result')}
                  </p>
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <span className="text-3xl sm:text-4xl font-display font-bold font-mono tabular-nums tracking-tight">
                      {formatCurrencyAmount(result, calcTarget, { withSymbol: false })}
                    </span>
                    <span className="text-lg sm:text-xl font-bold text-white/90">
                      {targetDisplayCode}
                    </span>
                  </div>

                  <div className="mt-4 pt-3.5 border-t border-white/20 flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-white/90">
                    <span>
                      1 {baseDisplayCode} = {activeCross.toFixed(4)} {targetDisplayCode}
                    </span>
                    <span className="font-sans font-semibold tracking-wider text-white/80">
                      TC Hub
                    </span>
                  </div>
                </div>

                {/* Primary Action CTA */}
                <Button
                  type="button"
                  onClick={handleSendMoneyNow}
                  className="w-full h-14 bg-white text-slate-950 hover:bg-slate-100 rounded-2xl font-bold text-base sm:text-lg shadow-[0_12px_30px_rgba(255,255,255,0.16)] transition-transform duration-150 active:scale-[0.99] cursor-pointer"
                >
                  {t('send_money_now')}
                  <ArrowRight className="w-5 h-5 ml-2" />
                </Button>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
