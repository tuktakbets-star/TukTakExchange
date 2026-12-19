import { useEffect, useMemo, useState } from 'react';
import { supabaseService, where } from '../lib/supabaseService';
import {
  convertViaUsd,
  DEFAULT_USD_RATES,
  extractUsdRates,
  getCrossRate,
  roundByCurrency,
} from '../lib/currencyConfig';

const RATES_CACHE_KEY = 'tuktak_rates_cache_v1';
const SETTINGS_CACHE_KEY = 'tuktak_global_settings_cache_v1';

function readJsonCache<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function useUsdRates() {
  const [rateDocs, setRateDocs] = useState<any[]>(() => readJsonCache<any[]>(RATES_CACHE_KEY, []));
  const [globalSettingsDoc, setGlobalSettingsDoc] = useState<any>(() => readJsonCache<any>(SETTINGS_CACHE_KEY, null));
  const [loading, setLoading] = useState<boolean>(() => rateDocs.length === 0);

  useEffect(() => {
    let active = true;

    const unsubRates = supabaseService.subscribeToCollection('rates', [], (data) => {
      if (!active) return;
      const next = data || [];
      setRateDocs(next);
      setLoading(false);
      try {
        localStorage.setItem(RATES_CACHE_KEY, JSON.stringify(next));
      } catch {}
    });

    const unsubSettings = supabaseService.subscribeToCollection(
      'admin_settings',
      [where('key', '==', 'global_settings')],
      (data) => {
        if (!active) return;
        const rows = Array.isArray(data) ? [...data] : [];
        let resolved: any = null;
        if (rows.length <= 1) {
          resolved = rows[0] || null;
        } else {
          rows.sort((a: any, b: any) => {
            const ta = Number(a?.updatedAt?.valueOf?.() || new Date(a?.updatedAt || 0).getTime() || 0);
            const tb = Number(b?.updatedAt?.valueOf?.() || new Date(b?.updatedAt || 0).getTime() || 0);
            return tb - ta;
          });
          const mergedValue = rows.reduce((acc: any, row: any) => ({ ...(row?.value || {}), ...acc }), {});
          resolved = { ...rows[0], value: mergedValue };
        }
        setGlobalSettingsDoc(resolved);
        try {
          if (resolved) localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(resolved));
        } catch {}
      }
    );

    return () => {
      active = false;
      unsubRates();
      unsubSettings();
    };
  }, []);

  const globalSettings = useMemo(
    () => globalSettingsDoc?.value || globalSettingsDoc || null,
    [globalSettingsDoc]
  );

  const usdRates = useMemo(
    () => extractUsdRates(rateDocs, globalSettings),
    [rateDocs, globalSettings]
  );

  const convert = useMemo(
    () => (amount: number, fromCurrency: string, toCurrency: string) =>
      convertViaUsd(amount, fromCurrency, toCurrency, usdRates),
    [usdRates]
  );

  const crossRate = useMemo(
    () => (fromCurrency: string, toCurrency: string) =>
      getCrossRate(fromCurrency, toCurrency, usdRates),
    [usdRates]
  );

  const usdToLocal = useMemo(
    () => (usdAmount: number, currency: string) =>
      roundByCurrency(convertViaUsd(usdAmount, 'USD', currency, usdRates), currency),
    [usdRates]
  );

  const localToUsd = useMemo(
    () => (localAmount: number, currency: string) =>
      convertViaUsd(localAmount, currency, 'USD', usdRates),
    [usdRates]
  );

  return {
    usdRates: usdRates || DEFAULT_USD_RATES,
    rateDocs,
    globalSettings,
    globalSettingsDoc,
    loading,
    convert,
    crossRate,
    usdToLocal,
    localToUsd,
  };
}
