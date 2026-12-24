export interface SupportedCountry {
  code: string; // ISO-2
  name: string;
  currency: string;
  symbol: string;
  decimals: number;
  dialCode: string;
  phonePlaceholder: string;
  flag: string;
  defaultUsdRate: number; // Units of local currency per 1 USD (1 Tuktak Coin)
}

export interface CurrencyMeta {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  defaultUsdRate: number;
  flag?: string;
}

export const SENDER_COUNTRIES: SupportedCountry[] = [
  {
    code: 'SA',
    name: 'Saudi Arabia',
    currency: 'SAR',
    symbol: 'ر.س',
    decimals: 2,
    dialCode: '+966',
    phonePlaceholder: '+966 5X XXX XXXX',
    flag: '🇸🇦',
    defaultUsdRate: 3.75,
  },
  {
    code: 'AE',
    name: 'Dubai (UAE)',
    currency: 'AED',
    symbol: 'د.إ',
    decimals: 2,
    dialCode: '+971',
    phonePlaceholder: '+971 5X XXX XXXX',
    flag: '🇦🇪',
    defaultUsdRate: 3.6725,
  },
  {
    code: 'VN',
    name: 'Vietnam',
    currency: 'VND',
    symbol: '₫',
    decimals: 0,
    dialCode: '+84',
    phonePlaceholder: '+84 9X XXX XXXX',
    flag: '🇻🇳',
    defaultUsdRate: 25400,
  },
  {
    code: 'KW',
    name: 'Kuwait',
    currency: 'KWD',
    symbol: 'د.ك',
    decimals: 3,
    dialCode: '+965',
    phonePlaceholder: '+965 XXXX XXXX',
    flag: '🇰🇼',
    defaultUsdRate: 0.307,
  },
  {
    code: 'JO',
    name: 'Jordan',
    currency: 'JOD',
    symbol: 'د.أ',
    decimals: 3,
    dialCode: '+962',
    phonePlaceholder: '+962 7X XXX XXXX',
    flag: '🇯🇴',
    defaultUsdRate: 0.709,
  },
  {
    code: 'BN',
    name: 'Brunei',
    currency: 'BND',
    symbol: 'B$',
    decimals: 2,
    dialCode: '+673',
    phonePlaceholder: '+673 XXX XXXX',
    flag: '🇧🇳',
    defaultUsdRate: 1.34,
  },
  {
    code: 'AZ',
    name: 'Azerbaijan',
    currency: 'AZN',
    symbol: '₼',
    decimals: 2,
    dialCode: '+994',
    phonePlaceholder: '+994 XX XXX XX XX',
    flag: '🇦🇿',
    defaultUsdRate: 1.7,
  },
  {
    code: 'MD',
    name: 'Moldova',
    currency: 'MDL',
    symbol: 'L',
    decimals: 2,
    dialCode: '+373',
    phonePlaceholder: '+373 XX XXX XXX',
    flag: '🇲🇩',
    defaultUsdRate: 17.85,
  },
  {
    code: 'BA',
    name: 'Bosnia & Herzegovina',
    currency: 'BAM',
    symbol: 'KM',
    decimals: 2,
    dialCode: '+387',
    phonePlaceholder: '+387 6X XXX XXX',
    flag: '🇧🇦',
    defaultUsdRate: 1.8,
  },
  {
    code: 'OM',
    name: 'Oman',
    currency: 'OMR',
    symbol: 'ر.ع.',
    decimals: 3,
    dialCode: '+968',
    phonePlaceholder: '+968 9XXX XXXX',
    flag: '🇴🇲',
    defaultUsdRate: 0.385,
  },
  {
    code: 'KG',
    name: 'Kyrgyzstan',
    currency: 'KGS',
    symbol: 'сом',
    decimals: 2,
    dialCode: '+996',
    phonePlaceholder: '+996 5XX XXX XXX',
    flag: '🇰🇬',
    defaultUsdRate: 87.5,
  },
];

export const PAYOUT_CURRENCIES: CurrencyMeta[] = [
  { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳', decimals: 2, defaultUsdRate: 120, flag: '🇧🇩' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2, defaultUsdRate: 84, flag: '🇮🇳' },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: '₨', decimals: 2, defaultUsdRate: 278, flag: '🇵🇰' },
  { code: 'NPR', name: 'Nepalese Rupee', symbol: 'रु', decimals: 2, defaultUsdRate: 134, flag: '🇳🇵' },
];

export const ALL_CURRENCIES: Record<string, CurrencyMeta> = {
  USD: { code: 'USD', name: 'Tuktak Coin (TC)', symbol: 'TC', decimals: 2, defaultUsdRate: 1, flag: '🪙' },
  ...Object.fromEntries(
    SENDER_COUNTRIES.map((c) => [
      c.currency,
      {
        code: c.currency,
        name: `${c.name} (${c.currency})`,
        symbol: c.symbol,
        decimals: c.decimals,
        defaultUsdRate: c.defaultUsdRate,
        flag: c.flag,
      },
    ])
  ),
  ...Object.fromEntries(PAYOUT_CURRENCIES.map((p) => [p.code, p])),
};

export const DEFAULT_USD_RATES: Record<string, number> = Object.fromEntries(
  Object.values(ALL_CURRENCIES).map((c) => [c.code, c.defaultUsdRate])
);

export const SENDER_COUNTRY_CODES = SENDER_COUNTRIES.map((c) => c.code);
export const SENDER_CURRENCY_CODES = SENDER_COUNTRIES.map((c) => c.currency);

export function getCountryByCodeOrName(input?: string | null): SupportedCountry | undefined {
  if (!input) return undefined;
  const norm = String(input).trim().toUpperCase().replace(/\s+/g, ' ');
  return SENDER_COUNTRIES.find(
    (c) =>
      c.code.toUpperCase() === norm ||
      c.name.toUpperCase() === norm ||
      c.currency.toUpperCase() === norm ||
      ((norm === 'DUBAI' || norm === 'UAE' || norm === 'UNITED ARAB EMIRATES' || norm === 'DUBAI (UAE)') && c.code === 'AE') ||
      ((norm === 'SAUDI' || norm === 'KSA' || norm === 'KINGDOM OF SAUDI ARABIA') && c.code === 'SA') ||
      ((norm === 'VIET NAM' || norm === 'VIETNAM') && c.code === 'VN') ||
      ((norm === 'BOSNIA' || norm === 'BOSNIA AND HERZEGOVINA' || norm === 'BOSNIA & HERZEGOVINA') && c.code === 'BA') ||
      ((norm === 'BRUNAI' || norm === 'BRUNEI DARUSSALAM') && c.code === 'BN') ||
      ((norm === 'KYRGYZ' || norm === 'KYRGYZ REPUBLIC' || norm === 'KYRGYZSTAN') && c.code === 'KG')
  );
}

const EXTRA_COUNTRY_ALIASES: Array<{ key: string; label: string; aliases: string[] }> = [
  { key: 'BD', label: 'Bangladesh', aliases: ['BD', 'BDT', 'BANGLADESH', 'BANGLADESHI TAKA'] },
  { key: 'IN', label: 'India', aliases: ['IN', 'INR', 'INDIA', 'BHARAT', 'INDIAN RUPEE'] },
  { key: 'PK', label: 'Pakistan', aliases: ['PK', 'PKR', 'PAKISTAN', 'PAKISTANI RUPEE'] },
  { key: 'NP', label: 'Nepal', aliases: ['NP', 'NPR', 'NEPAL', 'NEPALESE RUPEE'] },
  { key: 'MY', label: 'Malaysia', aliases: ['MY', 'MYR', 'MALAYSIA'] },
  { key: 'SG', label: 'Singapore', aliases: ['SG', 'SGD', 'SINGAPORE'] },
  { key: 'QA', label: 'Qatar', aliases: ['QA', 'QAR', 'QATAR'] },
  { key: 'BH', label: 'Bahrain', aliases: ['BH', 'BHD', 'BAHRAIN'] },
  { key: 'US', label: 'United States', aliases: ['US', 'USA', 'UNITED STATES', 'UNITED STATES OF AMERICA'] },
  { key: 'GB', label: 'United Kingdom', aliases: ['GB', 'UK', 'GBP', 'UNITED KINGDOM', 'BRITAIN', 'ENGLAND'] },
];

export function isAllCountriesValue(input?: string | null): boolean {
  if (!input) return false;
  const norm = String(input).trim().toUpperCase().replace(/\s+/g, ' ');
  return (
    norm === 'ALL' ||
    norm === 'ALL COUNTRY' ||
    norm === 'ALL COUNTRIES' ||
    norm === 'ALL COUNTRIES (GLOBAL)' ||
    norm === 'GLOBAL' ||
    norm === 'ANY' ||
    norm === '*'
  );
}

export function normalizeCountryIdentity(input?: string | null): { key: string; label: string } | null {
  if (!input) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const norm = raw.toUpperCase().replace(/\s+/g, ' ');
  if (norm === 'GLOBAL' || norm === 'UNKNOWN' || norm === 'N/A' || norm === 'NOT SET' || isAllCountriesValue(norm)) {
    return null;
  }

  const supported = getCountryByCodeOrName(norm);
  if (supported) {
    return { key: supported.code.toUpperCase(), label: supported.name };
  }

  const extra = EXTRA_COUNTRY_ALIASES.find((entry) => entry.aliases.includes(norm));
  if (extra) {
    return { key: extra.key, label: extra.label };
  }

  return { key: norm, label: raw };
}

export const OPERATOR_COUNTRY_OPTIONS: Array<{ code: string; name: string; flag: string }> = [
  ...SENDER_COUNTRIES.map((c) => ({ code: c.code, name: c.name, flag: c.flag })),
  { code: 'BD', name: 'Bangladesh', flag: '🇧🇩' },
  { code: 'IN', name: 'India', flag: '🇮🇳' },
  { code: 'PK', name: 'Pakistan', flag: '🇵🇰' },
  { code: 'NP', name: 'Nepal', flag: '🇳🇵' },
];

export function formatOrderTcValue(
  order: any,
  usdRates: Record<string, number> = DEFAULT_USD_RATES
): string {
  const savedUsd = Number(order?.usdAmount ?? order?.usd_amount ?? 0);
  const rawAmt = Number(order?.totalAmount ?? order?.total_amount ?? order?.amount ?? 0);
  const curr = String(order?.currency || order?.source_currency || order?.sourceCurrency || 'USD')
    .trim()
    .toUpperCase();

  let tcVal = 0;
  if (Number.isFinite(savedUsd) && savedUsd > 0) {
    tcVal = savedUsd;
  } else if (Number.isFinite(rawAmt) && rawAmt > 0) {
    tcVal = curr === 'USD' || curr === 'TC' || curr === 'USDT' ? rawAmt : convertViaUsd(rawAmt, curr, 'USD', usdRates);
  }

  return `${tcVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`;
}

export function getCountryByCurrency(currency?: string | null): SupportedCountry {
  const code = String(currency || 'VND').trim().toUpperCase();
  return (
    SENDER_COUNTRIES.find((c) => c.currency === code) ||
    SENDER_COUNTRIES.find((c) => c.code === 'VN')!
  );
}

export function getCurrencyMeta(currency?: string | null): CurrencyMeta {
  const code = String(currency || 'VND').trim().toUpperCase();
  return (
    ALL_CURRENCIES[code] || {
      code,
      name: code,
      symbol: code,
      decimals: 2,
      defaultUsdRate: 1,
    }
  );
}

export function getCurrencySymbol(currency?: string | null): string {
  const meta = getCurrencyMeta(currency);
  return meta.symbol;
}

export function getCurrencyDecimals(currency?: string | null): number {
  return getCurrencyMeta(currency).decimals;
}

export function roundByCurrency(amount: number, currency?: string | null): number {
  const num = Number(amount);
  if (!Number.isFinite(num)) return 0;
  const decimals = getCurrencyDecimals(currency);
  const factor = Math.pow(10, decimals);
  return Math.round(num * factor) / factor;
}

export function formatCurrencyAmount(
  amount: number | string | null | undefined,
  currency?: string | null,
  options?: { withSymbol?: boolean; withCode?: boolean; maxDecimals?: number }
): string {
  const num = Number(amount || 0);
  const code = String(currency || 'VND').trim().toUpperCase();
  const meta = getCurrencyMeta(code);
  const decimals = options?.maxDecimals !== undefined ? options.maxDecimals : meta.decimals;

  const formatted = Number.isFinite(num)
    ? num.toLocaleString(undefined, {
        minimumFractionDigits: decimals === 0 ? 0 : Math.min(2, decimals),
        maximumFractionDigits: decimals,
      })
    : '0';

  if (code === 'USD' || code === 'TC') {
    if (options?.withSymbol === false) {
      return options?.withCode ? `${formatted} TC` : formatted;
    }
    return `${formatted} TC`;
  }

  if (options?.withSymbol === false) {
    return options?.withCode ? `${formatted} ${code}` : formatted;
  }

  const symbol = meta.symbol;
  // Prefix latin/symbol characters cleanly, append space for Arabic scripts
  const needsSpace = /[\u0600-\u06FF]/.test(symbol) || symbol.length > 2;
  const withSym = needsSpace ? `${formatted} ${symbol}` : `${symbol}${formatted}`;
  return options?.withCode ? `${withSym} (${code})` : withSym;
}

/**
 * Checks whether a user profile has explicitly registered/selected a residence country.
 */
export function hasExplicitCountry(profile: any): boolean {
  if (!profile) return false;
  return Boolean(
    profile.countryCode ||
      profile.country_code ||
      profile.country ||
      profile.currency ||
      profile.kycData?.countryCode ||
      profile.kycData?.country_code ||
      profile.kycData?.country ||
      profile.kycData?.currency ||
      profile.kyc_data?.countryCode ||
      profile.kyc_data?.country_code ||
      profile.kyc_data?.country ||
      profile.kyc_data?.currency
  );
}

/**
 * Resolves the user's locked residence country & currency safely across legacy and multi-country users.
 */
export function resolveUserCountry(profile: any, wallets?: any[]): SupportedCountry {
  const explicitCandidate =
    profile?.countryCode ||
    profile?.country_code ||
    profile?.country ||
    profile?.currency ||
    profile?.kycData?.countryCode ||
    profile?.kycData?.country_code ||
    profile?.kycData?.country ||
    profile?.kycData?.currency ||
    profile?.kyc_data?.countryCode ||
    profile?.kyc_data?.country_code ||
    profile?.kyc_data?.country ||
    profile?.kyc_data?.currency;

  const matched = getCountryByCodeOrName(explicitCandidate);
  if (matched) return matched;

  if (Array.isArray(wallets) && wallets.length > 0) {
    const senderWallet = wallets.find((w) => SENDER_CURRENCY_CODES.includes(String(w.currency || '').toUpperCase()));
    if (senderWallet) {
      return getCountryByCurrency(senderWallet.currency);
    }
  }

  // Legacy default for pre-existing Vietnam users
  return SENDER_COUNTRIES.find((c) => c.code === 'VN')!;
}

/**
 * Merges live USD base rates (`1 USD / 1 Tuktak Coin = X <Currency>`) from:
 * 1) `admin_settings.global_settings.usdRates`
 * 2) `rates` table documents (`base_currency === 'USD'` or `usdRates` doc)
 * 3) Backward-compatible legacy VND-base rates (`base === 'VND'`)
 */
export function extractUsdRates(
  rateDocs: any[] = [],
  globalSettings: any = null
): Record<string, number> {
  const resolved: Record<string, number> = { ...DEFAULT_USD_RATES, USD: 1, USDT: 1 };

  // 1. Apply global_settings.usdRates if present
  const gsUsd = globalSettings?.usdRates || globalSettings?.usd_rates;
  if (gsUsd && typeof gsUsd === 'object') {
    Object.entries(gsUsd).forEach(([curr, val]) => {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) {
        resolved[curr.toUpperCase()] = n;
      }
    });
  }

  // 2. Apply explicit USD-base docs from `rates` collection
  for (const doc of rateDocs) {
    const base = String(doc.baseCurrency || doc.base_currency || doc.base || '').toUpperCase();
    const target = String(doc.targetCurrency || doc.target_currency || doc.target || '').toUpperCase();
    const rateVal = Number(doc.rate || 0);

    if (doc.usdRates && typeof doc.usdRates === 'object') {
      Object.entries(doc.usdRates).forEach(([curr, val]) => {
        const n = Number(val);
        if (Number.isFinite(n) && n > 0) {
          resolved[curr.toUpperCase()] = n;
        }
      });
    }

    if (base === 'USD' && target && rateVal > 0) {
      resolved[target] = rateVal;
    }
  }

  // 3. Fallback: if VND rate or payout rates came from legacy `rates` (`base: 'VND'`) and weren't overridden by usdRates
  const gsRates = globalSettings?.rates;
  if (gsRates && typeof gsRates === 'object') {
    const legacyUsdToVnd = Number(gsRates.USD || 0);
    if (legacyUsdToVnd > 0 && !gsUsd?.VND) {
      resolved.VND = legacyUsdToVnd;
    }
    const vndPerUsd = resolved.VND || DEFAULT_USD_RATES.VND;
    ['BDT', 'INR', 'PKR', 'NPR'].forEach((target) => {
      if (!gsUsd?.[target] && Number(gsRates[target]) > 0) {
        resolved[target] = vndPerUsd / Number(gsRates[target]);
      }
    });
  }

  for (const doc of rateDocs) {
    const base = String(doc.baseCurrency || doc.base_currency || doc.base || '').toUpperCase();
    const target = String(doc.targetCurrency || doc.target_currency || doc.target || '').toUpperCase();
    const rateVal = Number(doc.rate || 0);
    if (base === 'VND' && target && rateVal > 0) {
      if (target === 'USD' && !gsUsd?.VND) {
        resolved.VND = rateVal;
      } else if (!gsUsd?.[target] && !rateDocs.some((d) => String(d.baseCurrency || d.base_currency || '').toUpperCase() === 'USD' && String(d.targetCurrency || d.target_currency || '').toUpperCase() === target)) {
        resolved[target] = (resolved.VND || DEFAULT_USD_RATES.VND) / rateVal;
      }
    }
  }

  resolved.USD = 1;
  resolved.USDT = 1;
  return resolved;
}

/**
 * Converts any currency amount through the `1 USD = 1 Tuktak Coin` universal base.
 */
export function convertViaUsd(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  usdRates: Record<string, number> = DEFAULT_USD_RATES
): number {
  const num = Number(amount) || 0;
  if (num === 0) return 0;
  const from = String(fromCurrency || 'USD').toUpperCase();
  const to = String(toCurrency || 'USD').toUpperCase();
  if (from === to) return num;

  const fromRate = Number(usdRates[from] || DEFAULT_USD_RATES[from] || 1);
  const toRate = Number(usdRates[to] || DEFAULT_USD_RATES[to] || 1);
  if (fromRate <= 0) return 0;

  const usdAmount = num / fromRate;
  return usdAmount * toRate;
}

/**
 * Returns `1 <fromCurrency> = X <toCurrency>` via `1 USD = 1 Tuktak Coin`.
 */
export function getCrossRate(
  fromCurrency: string,
  toCurrency: string,
  usdRates: Record<string, number> = DEFAULT_USD_RATES
): number {
  const from = String(fromCurrency || 'USD').toUpperCase();
  const to = String(toCurrency || 'USD').toUpperCase();
  if (from === to) return 1;
  const fromRate = Number(usdRates[from] || DEFAULT_USD_RATES[from] || 1);
  const toRate = Number(usdRates[to] || DEFAULT_USD_RATES[to] || 1);
  if (fromRate <= 0) return 0;
  return toRate / fromRate;
}

/**
 * Converts a USD (`Tuktak Coin`) minimum/limit into a user's local currency cleanly.
 */
export function usdLimitToLocal(
  usdLimit: number,
  localCurrency: string,
  usdRates: Record<string, number> = DEFAULT_USD_RATES
): number {
  return roundByCurrency(convertViaUsd(usdLimit, 'USD', localCurrency, usdRates), localCurrency);
}

export interface CountryBdtRateRule {
  countryCode: string;
  currency: string;
  baseAmount: number;
  actualBdt: number;
  operatorBdt: number;
  publicBdt: number;
  bdtPerTc: number;
  enabled?: boolean;
  updatedAt?: string;
}

export interface CountryBdtProfitSplit {
  isValid: boolean;
  errorMessage?: string;
  bdtPerTc: number;
  publicHubRate: number;
  actualHubRate: number;
  operatorHubRate: number;
  publicTc: number;
  operatorTc: number;
  actualTc: number;
  operatorProfitBdt: number;
  adminProfitBdt: number;
  totalSpreadBdt: number;
  operatorProfitTc: number;
  adminProfitTc: number;
  operatorCommissionPercent: number;
  adminProfitPercent: number;
}

export function getSuggestedBaseAmount(currencyCode: string): number {
  const code = String(currencyCode || '').toUpperCase();
  if (code === 'VND' || code === 'IDR') return 1000000;
  if (code === 'KRW' || code === 'JPY') return 10000;
  if (code === 'IQD' || code === 'LBP') return 100000;
  if (code === 'OMR' || code === 'KWD' || code === 'BHD' || code === 'JOD') return 10;
  return 100;
}

/**
 * Computes exact public TC rate, operator profit, and admin profit from simple BDT inputs.
 * Example (1 TC = 100 BDT):
 *   VND: base=1,000,000, actual=5,000, operator=4,950, public=4,900
 *     -> publicHubRate: 1 TC = 20,408.1633 VND (user gets 49.00 TC = 4,900 BDT)
 *     -> operatorProfit: 50 BDT (0.50 TC)
 *     -> adminProfit:    50 BDT (0.50 TC)
 */
export function computeCountryBdtProfitSplit(
  rule: Partial<CountryBdtRateRule>,
  fallbackBdtPerTc: number = 100
): CountryBdtProfitSplit {
  const baseAmount = Number(rule.baseAmount || 0);
  const actualBdt = Number(rule.actualBdt || 0);
  const operatorBdt = Number(rule.operatorBdt || 0);
  const publicBdt = Number(rule.publicBdt || 0);
  const bdtPerTc = Number(rule.bdtPerTc || fallbackBdtPerTc || 100);

  const empty: CountryBdtProfitSplit = {
    isValid: false,
    bdtPerTc: bdtPerTc > 0 ? bdtPerTc : 100,
    publicHubRate: 0,
    actualHubRate: 0,
    operatorHubRate: 0,
    publicTc: 0,
    operatorTc: 0,
    actualTc: 0,
    operatorProfitBdt: 0,
    adminProfitBdt: 0,
    totalSpreadBdt: 0,
    operatorProfitTc: 0,
    adminProfitTc: 0,
    operatorCommissionPercent: 0,
    adminProfitPercent: 0,
  };

  if (bdtPerTc <= 0 || baseAmount <= 0 || actualBdt <= 0 || operatorBdt <= 0 || publicBdt <= 0) {
    return { ...empty, errorMessage: 'সব ঘরে ০-এর চেয়ে বড় সংখ্যা লিখুন।' };
  }
  if (publicBdt > operatorBdt) {
    return { ...empty, errorMessage: 'পাবলিক রেট অপারেটর রেটের চেয়ে বেশি হতে পারবে না।' };
  }
  if (operatorBdt > actualBdt) {
    return { ...empty, errorMessage: 'অপারেটর রেট আসল রেটের চেয়ে বেশি হতে পারবে না।' };
  }

  const publicHubRate = Number(((baseAmount * bdtPerTc) / publicBdt).toFixed(6));
  const operatorHubRate = Number(((baseAmount * bdtPerTc) / operatorBdt).toFixed(6));
  const actualHubRate = Number(((baseAmount * bdtPerTc) / actualBdt).toFixed(6));

  const publicTc = publicBdt / bdtPerTc;
  const operatorTc = operatorBdt / bdtPerTc;
  const actualTc = actualBdt / bdtPerTc;

  const operatorProfitBdt = operatorBdt - publicBdt;
  const adminProfitBdt = actualBdt - operatorBdt;
  const totalSpreadBdt = actualBdt - publicBdt;

  const operatorProfitTc = operatorProfitBdt / bdtPerTc;
  const adminProfitTc = adminProfitBdt / bdtPerTc;

  const operatorCommissionPercent = publicBdt > 0 ? (operatorProfitBdt / publicBdt) * 100 : 0;
  const adminProfitPercent = publicBdt > 0 ? (adminProfitBdt / publicBdt) * 100 : 0;

  return {
    isValid: true,
    bdtPerTc,
    publicHubRate,
    actualHubRate,
    operatorHubRate,
    publicTc,
    operatorTc,
    actualTc,
    operatorProfitBdt,
    adminProfitBdt,
    totalSpreadBdt,
    operatorProfitTc,
    adminProfitTc,
    operatorCommissionPercent,
    adminProfitPercent,
  };
}

