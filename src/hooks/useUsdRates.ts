import { useEffect, useMemo, useState } from 'react';
import { supabaseService, where } from '../lib/supabaseService';
import {
  convertViaUsd,
  DEFAULT_USD_RATES,
  extractUsdRates,
  getCrossRate,
  roundByCurrency,
} from '../lib/currencyConfig';

export function useUsdRates() {
  const [rateDocs, setRateDocs] = useState<any[]>([]);
  const [globalSettingsDoc, setGlobalSettingsDoc] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const unsubRates = supabaseService.subscribeToCollection('rates', [], (data) => {
      if (!active) return;
      setRateDocs(data || []);
      setLoading(false);
    });

    const unsubSettings = supabaseService.subscribeToCollection(
      'admin_settings',
      [where('key', '==', 'global_settings')],
      (data) => {
        if (!active) return;
        setGlobalSettingsDoc(data?.[0] || null);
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
