import { useMemo } from 'react';
import { ArrowRight, ArrowRightLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  PAYOUT_CURRENCIES,
  SENDER_COUNTRIES,
  convertViaUsd,
  formatCurrencyAmount,
  getCrossRate,
  roundByCurrency,
} from '../../lib/currencyConfig';
import { Button } from '@/components/ui/button';

interface InstantRateCalculatorProps {
  amount: string;
  onAmountChange: (next: string) => void;
  fromCurrency: string;
  onFromCurrencyChange: (next: string) => void;
  toCurrency: string;
  onToCurrencyChange: (next: string) => void;
  usdRates: Record<string, number>;
  isAuthenticated: boolean;
  onStartTransfer: () => void;
  onViewAllRates: () => void;
}

export default function InstantRateCalculator({
  amount,
  onAmountChange,
  fromCurrency,
  onFromCurrencyChange,
  toCurrency,
  onToCurrencyChange,
  usdRates,
  isAuthenticated,
  onStartTransfer,
  onViewAllRates,
}: InstantRateCalculatorProps) {
  const { t, i18n } = useTranslation();
  const isBn = i18n.language?.startsWith('bn');

  const numericAmount = Math.max(0, Number(amount) || 0);
  const converted = useMemo(
    () =>
      roundByCurrency(
        convertViaUsd(numericAmount, fromCurrency, toCurrency, usdRates),
        toCurrency
      ),
    [numericAmount, fromCurrency, toCurrency, usdRates]
  );

  const unitRate = useMemo(
    () => getCrossRate(fromCurrency, toCurrency, usdRates),
    [fromCurrency, toCurrency, usdRates]
  );

  const payoutMeta = useMemo(
    () => PAYOUT_CURRENCIES.find((p) => p.code === toCurrency) || PAYOUT_CURRENCIES[0],
    [toCurrency]
  );

  return (
    <div className="rounded-3xl border border-cyan-400/35 bg-[#081030]/95 p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.65)] space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-400/35 flex items-center justify-center">
            <ArrowRightLeft className="w-4 h-4 text-cyan-300" />
          </div>
          <div>
            <h3 className="text-base font-display font-bold text-white">
              {isBn ? 'লাইভ এক্সচেঞ্জ ক্যালকুলেটর' : 'Instant Rate Calculator'}
            </h3>
            <p className="text-[11px] text-slate-400">
              {isBn ? 'পাঠানোর আগেই সঠিক হিসাব দেখুন' : 'Check exact payout before sending'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onViewAllRates}
          className="text-xs font-semibold text-cyan-300 hover:text-white cursor-pointer"
        >
          {isBn ? 'সব রেট →' : 'All Rates →'}
        </button>
      </div>

      {/* Send Input */}
      <div className="rounded-2xl border border-white/10 bg-slate-950/75 px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <label
            htmlFor="calc-send-input"
            className="block text-[11px] font-medium text-slate-400 mb-0.5"
          >
            {isBn ? 'আপনি পাঠাবেন' : t('youSend') || 'You Send'}
          </label>
          <input
            id="calc-send-input"
            type="number"
            min="0"
            step="any"
            value={amount}
            onChange={(e) => onAmountChange(e.target.value)}
            className="w-full bg-transparent text-xl font-mono font-bold tabular-nums text-white outline-none"
          />
        </div>
        <select
          aria-label="Sender Currency"
          value={fromCurrency}
          onChange={(e) => onFromCurrencyChange(e.target.value)}
          className="h-9 rounded-xl border border-white/15 bg-slate-900 px-2.5 text-xs font-bold text-white outline-none cursor-pointer shrink-0"
        >
          {SENDER_COUNTRIES.map((c) => (
            <option key={c.code} value={c.currency} className="bg-slate-900">
              {c.flag} {c.currency}
            </option>
          ))}
        </select>
      </div>

      {/* Receive Output */}
      <div className="rounded-2xl border border-emerald-400/25 bg-slate-950/75 px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <span className="block text-[11px] font-medium text-slate-400 mb-0.5">
            {isBn ? 'প্রাপক পাবেন' : t('recipientGets') || 'Recipient Gets'}
          </span>
          <div className="text-xl font-mono font-bold tabular-nums text-emerald-400 truncate">
            {payoutMeta.symbol} {formatCurrencyAmount(converted, toCurrency)}
          </div>
        </div>
        <select
          aria-label="Payout Currency"
          value={toCurrency}
          onChange={(e) => onToCurrencyChange(e.target.value)}
          className="h-9 rounded-xl border border-white/15 bg-slate-900 px-2.5 text-xs font-bold text-white outline-none cursor-pointer shrink-0"
        >
          {PAYOUT_CURRENCIES.map((p) => (
            <option key={p.code} value={p.code} className="bg-slate-900">
              {p.flag} {p.code}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-300 px-1">
        <span>
          1 {fromCurrency} ={' '}
          <strong className="text-cyan-300">{unitRate.toFixed(unitRate < 1 ? 4 : 2)}</strong>{' '}
          {toCurrency}
        </span>
        <span className="font-sans text-emerald-400 font-medium">
          {isBn ? 'তাৎক্ষণিক ডেলিভারি' : 'Instant Delivery'}
        </span>
      </div>

      <Button
        type="button"
        onClick={onStartTransfer}
        className="w-full h-11 rounded-xl bg-gradient-to-r from-cyan-400 via-blue-600 to-purple-600 hover:from-cyan-300 hover:to-purple-500 text-white font-bold text-sm cursor-pointer"
      >
        {isAuthenticated
          ? isBn
            ? 'এখনই টাকা পাঠান'
            : t('sendMoney') || 'Send Money'
          : isBn
            ? 'শুরু করুন'
            : t('getStarted') || 'Get Started'}
        <ArrowRight className="ml-2 w-4 h-4" />
      </Button>
    </div>
  );
}
