import React, { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useUsdRates } from '../hooks/useUsdRates';
import { supabaseService } from '../lib/supabaseService';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { 
  TrendingUp, 
  RefreshCw, 
  Search, 
  ArrowRightLeft,
  Edit2,
  Save,
  X
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer 
} from 'recharts';
import { toast } from 'sonner';
import {
  PAYOUT_CURRENCIES,
  SENDER_COUNTRIES,
  convertViaUsd,
  formatCurrencyAmount,
} from '../lib/currencyConfig';

export default function ExchangeRates() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isAdmin, activeCountry } = useAuth();
  const { usdRates } = useUsdRates();
  const [editingPair, setEditingPair] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [search, setSearch] = useState('');

  const [calcAmount, setCalcAmount] = useState(
    activeCountry.currency === 'VND' ? '1000000' : '100'
  );
  const [calcTarget, setCalcTarget] = useState('BDT');

  const sourcePerUsd = usdRates[activeCountry.currency] || activeCountry.defaultUsdRate || 1;
  const targetPerUsd = usdRates[calcTarget] || 1;
  const crossRate = sourcePerUsd > 0 ? targetPerUsd / sourcePerUsd : 0;
  const convertedAmount = convertViaUsd(parseFloat(calcAmount) || 0, activeCountry.currency, calcTarget, usdRates);

  const chartData = [
    { name: '00:00', value: Number((crossRate * 0.996).toFixed(4)) },
    { name: '04:00', value: Number((crossRate * 0.998).toFixed(4)) },
    { name: '08:00', value: Number((crossRate * 0.995).toFixed(4)) },
    { name: '12:00', value: Number((crossRate * 1.001).toFixed(4)) },
    { name: '16:00', value: Number((crossRate * 0.999).toFixed(4)) },
    { name: '20:00', value: Number((crossRate * 1.002).toFixed(4)) },
    { name: '23:59', value: Number(crossRate.toFixed(4)) },
  ];

  const allCurrencies = [
    ...PAYOUT_CURRENCIES.map(p => ({ code: p.code, label: `${p.name} (${p.code})`, group: 'Payout' })),
    ...SENDER_COUNTRIES.map(s => ({ code: s.currency, label: `${s.name} (${s.currency})`, group: 'Sender' })),
  ];

  const filteredRates = allCurrencies.filter(c =>
    c.code.toLowerCase().includes(search.toLowerCase()) ||
    c.label.toLowerCase().includes(search.toLowerCase())
  );

  const handleUpdateRate = async (currency: string) => {
    if (!editValue || isNaN(Number(editValue)) || Number(editValue) <= 0) {
      toast.error(t('invalid_rate'));
      return;
    }
    try {
      const success = await supabaseService.setDocument('rates', `USD_${currency}`, {
        id: `USD_${currency}`,
        base: 'USD',
        target: currency,
        rate: Number(editValue),
        updatedAt: new Date().toISOString()
      });
      if (success) {
        toast.success(t('rate_updated_success'));
        setEditingPair(null);
      } else {
        toast.error(t('rate_update_failed'));
      }
    } catch {
      toast.error(t('rate_update_failed'));
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold">{t('exchangeRates')}</h1>
          <p className="text-slate-400">{t('exchange_rates_desc')} (TC — Tuktak Coin Hub)</p>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <Input 
            placeholder={t('search_currency')} 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-white/5 border-white/10 pl-9 h-11 w-full md:w-64 rounded-xl" 
          />
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-6">
          <Card className="glass-dark border-white/5 rounded-3xl p-6">
            <div className="flex items-center justify-between mb-8">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-blue/10 flex items-center justify-center text-brand-blue">
                  <TrendingUp className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-bold">{activeCountry.currency} / {calcTarget === 'USD' ? 'TC' : calcTarget} {t('trend')}</h3>
                  <p className="text-xs text-slate-500">{t('last_24_hours')}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-2xl font-display font-bold">{crossRate.toFixed(4)}</p>
                <p className="text-xs text-green-400 font-bold">TC Hub Synced</p>
              </div>
            </div>
            
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#ffffff05" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} />
                  <YAxis domain={['auto', 'auto']} hide />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #1e293b', borderRadius: '12px' }}
                    itemStyle={{ color: '#fff' }}
                  />
                  <Line type="monotone" dataKey="value" stroke="#3b82f6" strokeWidth={3} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <div className="grid sm:grid-cols-2 gap-4">
            {filteredRates.map((item) => {
              const rateVal = usdRates[item.code] || 0;
              return (
                <Card key={item.code} className="glass border-white/5 rounded-2xl p-5 hover:border-white/10 transition-all">
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center font-bold text-xs uppercase">
                        {item.code}
                      </div>
                      <div>
                        <p className="font-bold">TC / {item.code}</p>
                        <p className="text-[10px] text-slate-500 uppercase tracking-wider">{item.label}</p>
                      </div>
                    </div>
                    {isAdmin && editingPair !== item.code && (
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        className="h-8 w-8 text-slate-500 hover:text-white"
                        onClick={() => {
                          setEditingPair(item.code);
                          setEditValue(rateVal.toString());
                        }}
                      >
                        <Edit2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                  
                  <div className="flex items-end justify-between">
                    {editingPair === item.code ? (
                      <div className="flex items-center gap-2 w-full">
                        <Input 
                          type="number" 
                          step="any"
                          value={editValue} 
                          onChange={(e) => setEditValue(e.target.value)}
                          className="bg-white/5 border-white/10 h-9 text-sm"
                        />
                        <Button size="icon" className="h-9 w-9 bg-green-600 hover:bg-green-500" onClick={() => handleUpdateRate(item.code)}>
                          <Save className="w-4 h-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-9 w-9 text-slate-400" onClick={() => setEditingPair(null)}>
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="text-2xl font-display font-bold">
                          {formatCurrencyAmount(rateVal, item.code)}
                        </div>
                        <div className="flex items-center gap-1 text-xs font-bold text-green-400">
                          <TrendingUp className="w-3 h-3" />
                          1 TC
                        </div>
                      </>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>

        <div className="space-y-6">
          <Card className="glass-dark border-white/5 rounded-3xl p-6">
            <CardHeader className="p-0 mb-6">
              <CardTitle className="text-lg font-display font-bold flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-brand-blue" />
                {t('quick_convert')}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 space-y-4">
              <div className="space-y-2">
                <Label className="text-xs text-slate-500">{t('from')} {activeCountry.currency}</Label>
                <Input 
                  type="number"
                  value={calcAmount} 
                  onChange={(e) => setCalcAmount(e.target.value)}
                  className="bg-white/5 border-white/10 h-12 rounded-xl text-lg font-bold" 
                />
              </div>
              <div className="flex justify-center -my-2 relative z-10">
                <div className="w-8 h-8 bg-slate-800 rounded-full flex items-center justify-center border border-white/10">
                  <RefreshCw className="w-4 h-4 text-slate-400" />
                </div>
              </div>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-xs text-slate-500">{t('to')}</Label>
                  <Select value={calcTarget} onValueChange={setCalcTarget}>
                    <SelectTrigger className="bg-white/5 border-white/10 h-12 rounded-xl text-lg font-bold">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-900 border-slate-800 text-white">
                      {PAYOUT_CURRENCIES.map(p => (
                        <SelectItem key={p.code} value={p.code}>{p.code} ({p.name})</SelectItem>
                      ))}
                      <SelectItem value="USD">TC (Tuktak Coin)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="p-4 rounded-xl bg-brand-blue/5 border border-brand-blue/10">
                   <p className="text-2xl font-bold text-brand-blue">
                     {formatCurrencyAmount(convertedAmount, calcTarget)} {calcTarget === 'USD' ? '' : calcTarget}
                   </p>
                  <p className="text-[10px] text-slate-500 font-bold uppercase mt-1">
                    {crossRate > 0 ? `1 ${activeCountry.currency} ≈ ${crossRate.toFixed(4)} ${calcTarget === 'USD' ? 'TC' : calcTarget}` : t('rate_not_set')}
                  </p>
                </div>
              </div>
              <Button 
                onClick={() => navigate('/exchange')}
                className="w-full h-12 bg-brand-blue hover:bg-blue-500 text-white rounded-xl font-bold mt-4"
              >
                {t('send_now')}
              </Button>
            </CardContent>
          </Card>

          <div className="p-6 rounded-3xl bg-white/5 border border-white/5">
            <h4 className="font-bold mb-4">{t('market_status')}</h4>
            <div className="space-y-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-400">{t('status')}</span>
                <span className="text-green-400 font-bold flex items-center gap-1">
                  <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse"></div>
                  {t('open')}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-400">{t('volatility')}</span>
                <span className="text-white font-medium">{t('low')}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-400">{t('last_update')}</span>
                <span className="text-slate-500">{t('just_now')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

