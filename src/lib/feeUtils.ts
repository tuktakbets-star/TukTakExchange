import {
  convertViaUsd,
  DEFAULT_USD_RATES,
  roundByCurrency,
} from './currencyConfig';

export interface FeeTier {
  min: number;
  max: number;
  fee: number;
  type: 'fixed' | 'percentage';
  currency?: 'USD' | 'VND' | string;
}

/**
 * Calculates the service fee based on dynamic tiered settings.
 * Supports both legacy raw VND tiers and USD (`Tuktak Coin`) normalized tiers across all 10 currencies.
 */
export const calculateServiceFee = (
  amount: number,
  tiers: FeeTier[],
  currency: string = 'VND',
  usdRates: Record<string, number> = DEFAULT_USD_RATES,
  tiersInUsd: boolean = false
): number => {
  if (!tiers || !Array.isArray(tiers) || tiers.length === 0) return 0;

  const amountNum = Number(amount) || 0;
  if (amountNum <= 0) return 0;

  const upperCurrency = String(currency || 'VND').toUpperCase();

  // Detect whether configured tiers are USD-based or legacy VND-based
  const hasUsdExplicit = tiersInUsd || tiers.some((t) => t.currency === 'USD');
  const looksLikeLegacyVnd = !hasUsdExplicit && tiers.some((t) => Number(t.max) >= 5000 || Number(t.min) >= 5000);
  const tierBaseCurrency = hasUsdExplicit ? 'USD' : looksLikeLegacyVnd ? 'VND' : upperCurrency;

  // Normalize transaction amount into tierBaseCurrency via USD = Tuktak Coin
  const normalizedAmount =
    upperCurrency === tierBaseCurrency
      ? amountNum
      : convertViaUsd(amountNum, upperCurrency, tierBaseCurrency, usdRates);

  const applicableTier = tiers.find((t) => {
    const min = Number(t.min) || 0;
    const max = Number(t.max) || 0;
    return normalizedAmount >= min && (max === 0 || normalizedAmount <= max);
  });

  if (!applicableTier) {
    return 0;
  }

  const feeVal = Number(applicableTier.fee) || 0;

  if (applicableTier.type === 'percentage') {
    return roundByCurrency((amountNum * feeVal) / 100, upperCurrency);
  }

  // Fixed fee stored in tierBaseCurrency -> convert back to user's currency
  if (upperCurrency === tierBaseCurrency) {
    return roundByCurrency(feeVal, upperCurrency);
  }

  return roundByCurrency(convertViaUsd(feeVal, tierBaseCurrency, upperCurrency, usdRates), upperCurrency);
};
