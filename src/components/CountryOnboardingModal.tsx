import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Globe2, Lock, CheckCircle2, ArrowRight } from 'lucide-react';
import { SENDER_COUNTRIES } from '../lib/currencyConfig';
import { useAuth } from '../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import { Button } from './ui/button';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

export default function CountryOnboardingModal() {
  const { needsCountrySelection, lockInitialCountry } = useAuth();
  const { t } = useTranslation();
  const [selectedCode, setSelectedCode] = useState<string>('SA');
  const [saving, setSaving] = useState(false);

  if (!needsCountrySelection) return null;

  const selectedCountry = SENDER_COUNTRIES.find((c) => c.code === selectedCode) || SENDER_COUNTRIES[0];

  const handleConfirm = async () => {
    setSaving(true);
    try {
      const ok = await lockInitialCountry(selectedCode);
      if (ok) {
        toast.success(
          t('country_locked_toast', {
            country: selectedCountry.name,
            currency: selectedCountry.currency,
          }) || `Wallet configured for ${selectedCountry.name} (${selectedCountry.currency})`
        );
      } else {
        toast.error(t('country_lock_failed') || 'Could not save country selection. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-xl">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-xl bg-slate-900 border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6"
      >
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-600/15 border border-blue-500/20 flex items-center justify-center shrink-0">
            <Globe2 className="w-6 h-6 text-blue-400" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-display font-bold text-white">
              {t('select_residence_country') || 'Select Your Country of Residence'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              {t('select_residence_country_desc') ||
                'Your wallet currency and local exchange calculator will match this country.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
          {SENDER_COUNTRIES.map((country) => {
            const active = selectedCode === country.code;
            return (
              <button
                key={country.code}
                type="button"
                onClick={() => setSelectedCode(country.code)}
                className={cn(
                  'flex items-center justify-between gap-2 p-3.5 rounded-2xl border text-left transition-all',
                  active
                    ? 'bg-blue-600/15 border-blue-500 text-white'
                    : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.06]'
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-xl shrink-0">{country.flag}</span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold truncate">{country.name}</p>
                    <p className="text-[11px] font-mono text-slate-400">
                      {country.currency} ({country.symbol})
                    </p>
                  </div>
                </div>
                {active && <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />}
              </button>
            );
          })}
        </div>

        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center gap-3 text-xs text-amber-200">
          <Lock className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            {t('country_lock_notice') ||
              'Once confirmed, your country and wallet currency are locked and cannot be changed from your profile.'}
          </span>
        </div>

        <Button
          onClick={handleConfirm}
          disabled={saving}
          className="w-full h-12 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white rounded-xl font-bold"
        >
          {saving ? (
            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : (
            <>
              {t('confirm_country_wallet') || `Activate ${selectedCountry.currency} Wallet`}
              <ArrowRight className="w-4 h-4 ml-2" />
            </>
          )}
        </Button>
      </motion.div>
    </div>
  );
}
