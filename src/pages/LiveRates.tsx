import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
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
  TrendingUp, 
  Search, 
  Globe, 
  ArrowRightLeft,
  RefreshCw,
  Clock,
  BadgeDollarSign
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { motion } from 'framer-motion';
import BackButton from '../components/BackButton';

export default function LiveRates() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, userCurrency } = useAuth();
  const { usdRates, convert, crossRate, usdToLocal } = useUsdRates();
  const [search, setSearch] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [baseCurrency, setBaseCurrency] = useState<string>(userCurrency || 'SAR');
  const [calcAmount, setCalcAmount] = useState<number>(100);
  const [calcTarget, setCalcTarget] = useState('BDT');

  useEffect(() => {
    if (userCurrency) {
      setBaseCurrency(userCurrency);
      setCalcAmount(usdToLocal(100, userCurrency));
    }
  }, [userCurrency]);

  const targetCurrencies = useMemo(() => {
    return [
      ...PAYOUT_CURRENCIES.map((p) => ({
        code: p.code,
        name: p.name,
        flag: p.flag || '🌍',
      })),
      { code: 'USD', name: 'Tuktak Coin (TC)', flag: '🪙' },
      ...SENDER_COUNTRIES.filter((c) => c.currency !== baseCurrency).map((c) => ({
        code: c.currency,
        name: c.name,
        flag: c.flag,
      })),
    ];
  }, [baseCurrency]);

  const rateCards = useMemo(() => {
    return targetCurrencies
      .map((item) => {
        // 1 baseCurrency = X targetCurrency, and inverse: 1 targetCurrency = Y baseCurrency
        const oneBaseToTarget = crossRate(baseCurrency, item.code);
        const oneTargetToBase = crossRate(item.code, baseCurrency);
        return {
          ...item,
          base: baseCurrency,
          target: item.code,
          rate: oneBaseToTarget,
          inverse: oneTargetToBase,
        };
      })
      .filter(
        (r) =>
          r.target.toLowerCase().includes(search.toLowerCase()) ||
          r.name.toLowerCase().includes(search.toLowerCase()) ||
          r.base.toLowerCase().includes(search.toLowerCase())
      );
  }, [targetCurrencies, baseCurrency, crossRate, search]);

  const activeCross = crossRate(baseCurrency, calcTarget);
  const result = roundByCurrency(convert(calcAmount || 0, baseCurrency, calcTarget), calcTarget);

  const handleSendMoneyNow = () => {
    if (user) {
      navigate('/exchange');
    } else {
      navigate('/auth?mode=register');
    }
  };

  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => setIsRefreshing(false), 1000);
  };

  return (
    <div className="min-h-screen bg-slate-950 p-4 sm:p-8 pt-20">
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-2">
          <div className="flex items-center gap-4">
            <BackButton />
            <div>
              <h1 className="text-3xl font-display font-bold text-white">{t('liveExchangeRates')}</h1>
              <p className="text-slate-400">
                1 TC (Tuktak Coin) universal conversion across all 10 sender countries
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={baseCurrency}
              onChange={(e) => {
                const next = e.target.value;
                setBaseCurrency(next);
                setCalcAmount(usdToLocal(100, next));
              }}
              className="h-11 bg-white/5 border border-white/10 rounded-xl px-4 text-white font-bold outline-none"
            >
              {SENDER_COUNTRIES.map((c) => (
                <option key={c.code} value={c.currency} className="bg-slate-900">
                  {c.flag} {c.name} ({c.currency})
                </option>
              ))}
            </select>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <Input 
                placeholder={t('search_currency')} 
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-white/5 border-white/10 pl-9 h-11 w-full md:w-56 rounded-xl"
              />
            </div>
            <Button 
              variant="outline" 
              size="icon" 
              onClick={handleRefresh}
              className="border-white/10 bg-white/5 h-11 w-11 rounded-xl"
            >
              <RefreshCw className={cn("w-4 h-4", isRefreshing && "animate-spin")} />
            </Button>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 grid md:grid-cols-2 gap-6">
            {rateCards.map((rate, idx) => (
              <motion.div
                key={rate.target}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.04, 0.3) }}
              >
                <Card className="glass-dark border-white/5 rounded-3xl overflow-hidden group hover:border-brand-blue/30 transition-all">
                  <CardHeader className="p-6 border-b border-white/5 bg-white/[0.02]">
                    <div className="flex justify-between items-center">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-brand-blue/10 flex items-center justify-center text-lg">
                          {rate.flag}
                        </div>
                        <div>
                          <CardTitle className="text-lg font-bold">{rate.base}/{rate.target === 'USD' ? 'TC' : rate.target}</CardTitle>
                          <p className="text-[10px] text-slate-500 uppercase font-bold tracking-widest">{rate.name}</p>
                        </div>
                      </div>
                      <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20">
                        {t('active')}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="p-6 space-y-6">
                    <div className="flex items-end justify-between">
                      <div>
                        <p className="text-xs text-slate-500 mb-1">1 {rate.base} =</p>
                        <h3 className="text-3xl font-display font-bold">
                          {rate.rate.toFixed(rate.rate < 1 ? 4 : 3)} {rate.target === 'USD' ? 'TC' : rate.target}
                        </h3>
                      </div>
                      <div className="text-right">
                        <div className="flex items-center gap-1 text-green-500 text-sm font-bold">
                          <TrendingUp className="w-4 h-4" />
                          Live
                        </div>
                        <p className="text-[10px] text-slate-500">TC Hub</p>
                      </div>
                    </div>

                    <div className="space-y-3 pt-4 border-t border-white/5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500">1 {rate.target === 'USD' ? 'TC' : rate.target} =</span>
                        <span className="font-mono">
                          {rate.inverse.toFixed(getCurrencyDecimals(rate.base) === 0 ? 2 : 4)} {rate.base}
                        </span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500">1 TC (Tuktak Coin)</span>
                        <span className="font-mono">{Number(usdRates[rate.target] || 1).toLocaleString()} {rate.target === 'USD' ? 'TC' : rate.target}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500">{t('last_updated')}</span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {t('just_now')}
                        </span>
                      </div>
                    </div>

                    <Button 
                      onClick={handleSendMoneyNow}
                      className="w-full bg-white/5 hover:bg-brand-blue hover:text-white border border-white/10 rounded-xl h-11 font-bold transition-all"
                    >
                      <ArrowRightLeft className="w-4 h-4 mr-2" />
                      {t('exchange_now')}
                    </Button>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>

          {/* Calculator */}
          <div className="space-y-6">
            <Card className="glass-dark border-white/5 rounded-[2.5rem] p-8 sticky top-24">
              <div className="flex items-center gap-3 mb-8">
                <div className="w-10 h-10 bg-brand-blue/10 rounded-xl flex items-center justify-center text-brand-blue">
                  <BadgeDollarSign className="w-5 h-5" />
                </div>
                <h3 className="text-xl font-display font-bold">{t('rate_calculator')}</h3>
              </div>

              <div className="space-y-6">
                <div className="space-y-2">
                  <Label className="text-slate-500 text-xs">{t('amount')} ({baseCurrency})</Label>
                  <div className="relative">
                    <Input 
                      type="number" 
                      value={calcAmount} 
                      onChange={(e) => setCalcAmount(parseFloat(e.target.value) || 0)}
                      className="h-14 bg-white/5 border-white/10 rounded-2xl pl-12 font-display font-bold text-lg" 
                    />
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 font-bold">
                      {getCurrencySymbol(baseCurrency)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-slate-500 text-xs">{t('receiver_gets')}</Label>
                  <select 
                    value={calcTarget} 
                    onChange={(e) => setCalcTarget(e.target.value)}
                    className="w-full h-14 bg-white/5 border border-white/10 rounded-2xl px-4 text-white outline-none focus:ring-2 focus:ring-brand-blue/20 font-bold"
                  >
                    {targetCurrencies.map(c => (
                      <option key={c.code} value={c.code} className="bg-slate-900">
                        {c.flag} {c.code === 'USD' ? 'TC' : c.code} - {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="p-8 bg-gradient-to-br from-brand-blue to-purple-600 rounded-[2rem] text-white shadow-xl shadow-brand-blue/20">
                  <p className="text-xs opacity-80 uppercase tracking-widest font-bold mb-2">{t('estimated_result')}</p>
                  <div className="flex items-baseline gap-2">
                    <h4 className="text-4xl font-display font-bold">
                      {formatCurrencyAmount(result, calcTarget, { withSymbol: false })}
                    </h4>
                    <span className="text-xl font-bold opacity-80">{calcTarget === 'USD' ? 'TC' : calcTarget}</span>
                  </div>
                  <div className="mt-4 pt-4 border-t border-white/10 flex items-center justify-between text-[10px] font-bold uppercase tracking-widest opacity-70">
                    <span>1 {baseCurrency} = {activeCross.toFixed(4)} {calcTarget === 'USD' ? 'TC' : calcTarget}</span>
                    <span>TC Hub</span>
                  </div>
                </div>

                <Button 
                  onClick={handleSendMoneyNow}
                  className="w-full h-14 bg-white text-slate-950 hover:bg-slate-100 rounded-2xl font-bold text-lg"
                >
                  {t('send_money_now')}
                </Button>
              </div>
            </Card>
          </div>
        </div>

        {rateCards.length === 0 && (
          <div className="py-20 text-center glass-dark rounded-[2.5rem] border border-dashed border-white/10">
            <Globe className="w-12 h-12 text-blue-500 mx-auto mb-4" />
            <h3 className="text-xl font-bold text-slate-400">{t('no_rates_found')}</h3>
            <p className="text-slate-500">{t('no_rates_found_desc')}</p>
          </div>
        )}
      </div>
    </div>
  );
}
