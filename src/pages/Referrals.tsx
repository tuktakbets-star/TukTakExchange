import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { supabase } from '../lib/supabase';
import { cn } from '@/lib/utils';
import { formatCurrencyAmount } from '../lib/currencyConfig';
import { QRCodeSVG } from 'qrcode.react';
import referralBannerBg from '@/assets/images/referral_banner_bg_1797662003007.jpg';
import {
  Gift,
  Copy,
  Check,
  Share2,
  QrCode,
  Users,
  CheckCircle2,
  Clock,
  Coins,
  Send,
  Search,
  RefreshCw,
  Loader2,
  AlertTriangle,
  MessageCircle,
  ArrowRight
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog';
import { toast } from 'sonner';

interface ReferralEntry {
  id: string;
  name: string;
  emailMasked: string;
  kycStatus: string;
  hasCompletedTx: boolean;
  qualified: boolean;
  rewardClaimed: boolean;
  rewardTc: number;
  joinedAt: string | null;
}

interface ReferralSummary {
  enabled: boolean;
  code: string;
  shareUrl: string;
  bonusPerReferralTc: number;
  refereeBonusTc: number;
  userCurrency: string;
  rateFromUsd: number;
  referredByCode: string | null;
  stats: {
    totalInvited: number;
    verifiedCount: number;
    qualifiedCount: number;
    claimableCount: number;
    claimedCount: number;
    totalEarnedTc: number;
    claimableAmountTc: number;
  };
  referrals: ReferralEntry[];
}

function formatDate(val?: string | null): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('bn-BD', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function Referrals() {
  const { user, userCurrency } = useAuth();
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);

  const [claiming, setClaiming] = useState(false);

  const [filter, setFilter] = useState<'all' | 'qualified' | 'pending'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const getAuthToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || '';
  }, []);

  const fetchSummary = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error('লগইন সেশন পাওয়া যায়নি।');
      const res = await fetch('/api/referrals/summary', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'রেফারেল তথ্য লোড করা যায়নি।');
      }
      setSummary(data);
    } catch (err: any) {
      setError(err?.message || 'রেফারেল তথ্য লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [user, getAuthToken]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const shareMessage = useMemo(() => {
    const code = summary?.code || '';
    const link = summary?.shareUrl || '';
    const bonus = summary?.bonusPerReferralTc ?? 2;
    return `TukTak Exchange-এ আমার রেফারেল কোড (${code}) ব্যবহার করে অ্যাকাউন্ট খুলুন। দ্রুত ও নিরাপদে টাকা পাঠান এবং বোনাস পান (${bonus} TC রেফারেল রিওয়ার্ড)! রেজিস্ট্রেশন লিংক: ${link}`;
  }, [summary]);

  const handleCopy = async (text: string, type: 'code' | 'link') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      toast.success(type === 'code' ? 'রেফারেল কোড কপি হয়েছে।' : 'ইনভাইট লিংক কপি হয়েছে।');
      setTimeout(() => setCopiedType(null), 2000);
    } catch {
      toast.error('কপি করা যায়নি।');
    }
  };

  const handleNativeShare = async () => {
    if (!summary?.shareUrl) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'TukTak Exchange ইনভাইট',
          text: shareMessage,
          url: summary.shareUrl,
        });
        return;
      } catch {
        // User cancelled or share unsupported — fall back to copy
      }
    }
    handleCopy(shareMessage, 'link');
  };

  const handleShareWhatsApp = () => {
    if (!summary?.shareUrl) return;
    const url = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleShareTelegram = () => {
    if (!summary?.shareUrl) return;
    const url = `https://t.me/share/url?url=${encodeURIComponent(summary.shareUrl)}&text=${encodeURIComponent(
      `TukTak Exchange-এ আমার রেফারেল কোড ${summary.code} ব্যবহার করে যুক্ত হন!`
    )}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleClaimBonus = async () => {
    if (!summary || summary.stats.claimableCount <= 0) return;
    setClaiming(true);
    try {
      const token = await getAuthToken();
      const res = await fetch('/api/referrals/claim', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'বোনাস দাবি করা যায়নি।');
      }
      setSummary(data);
      toast.success(data.message || 'বোনাস সফলভাবে ওয়ালেটে যোগ হয়েছে!');
    } catch (err: any) {
      toast.error(err?.message || 'বোনাস দাবি করা যায়নি।');
    } finally {
      setClaiming(false);
    }
  };

  const filteredReferrals = useMemo(() => {
    const list = summary?.referrals || [];
    return list.filter((item) => {
      if (filter === 'qualified' && !item.qualified) return false;
      if (filter === 'pending' && item.qualified) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          item.emailMasked.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [summary?.referrals, filter, searchQuery]);

  const localClaimableValue = useMemo(() => {
    if (!summary) return 0;
    return summary.stats.claimableAmountTc * (summary.rateFromUsd || 1);
  }, [summary]);

  return (
    <div className="space-y-6 pb-20 lg:pb-10">
      {/* Page Title */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-white tracking-tight">
            রেফার ও আয়
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            বন্ধুদের আমন্ত্রণ জানান, তারা KYC বা প্রথম লেনদেন সম্পন্ন করলেই আপনার ওয়ালেটে বোনাস যোগ হবে।
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={fetchSummary}
          className="shrink-0 whitespace-nowrap border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/10 rounded-xl h-10 px-3.5"
        >
          <RefreshCw className={cn('w-4 h-4 mr-1.5', loading && 'animate-spin')} />
          রিফ্রেশ
        </Button>
      </div>

      {/* Hero Invite Banner */}
      <section className="relative rounded-3xl overflow-hidden border border-white/10 bg-[#060d22]">
        <img
          src={referralBannerBg}
          alt="TukTak Referral Banner Background"
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#040917]/95 via-[#040917]/82 to-[#040917]/35" />

        <div className="relative z-10 p-6 sm:p-8 lg:p-10 grid lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-4">
            <p className="text-xs font-semibold text-emerald-300 tracking-wide">
              প্রতি সফল রেফারে {summary?.bonusPerReferralTc ?? 2} TC বোনাস
            </p>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-display font-bold text-white leading-tight [text-wrap:balance]">
              বন্ধুদের TukTak Exchange-এ আনুন, একসাথে আয় করুন
            </h2>
            <p className="text-sm text-slate-300 max-w-xl leading-relaxed">
              আপনার ব্যক্তিগত লিংক শেয়ার করুন। বন্ধু অ্যাকাউন্ট খুলে যাচাই বা প্রথম লেনদেন শেষ করলে বোনাস সরাসরি আপনার{' '}
              {summary?.userCurrency || userCurrency} ওয়ালেটে নিতে পারবেন।
            </p>

            {/* Primary Share Actions */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                type="button"
                disabled={!summary?.shareUrl}
                onClick={handleNativeShare}
                className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold whitespace-nowrap shrink-0"
              >
                <Share2 className="w-4 h-4 mr-2" />
                লিংক শেয়ার করুন
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!summary?.shareUrl}
                onClick={handleShareWhatsApp}
                className="h-11 px-4 rounded-xl border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 font-semibold whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-4 h-4 mr-2" />
                WhatsApp
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!summary?.shareUrl}
                onClick={handleShareTelegram}
                className="h-11 px-4 rounded-xl border-sky-500/30 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20 font-semibold whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4 mr-2" />
                Telegram
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!summary?.shareUrl}
                onClick={() => setShowQrModal(true)}
                className="h-11 px-4 rounded-xl border-white/15 bg-white/[0.06] text-white hover:bg-white/15 font-semibold whitespace-nowrap shrink-0"
              >
                <QrCode className="w-4 h-4 mr-2" />
                QR কোড
              </Button>
            </div>
          </div>

          {/* Code & Link Panel */}
          <div className="lg:col-span-5 space-y-3 bg-slate-950/70 backdrop-blur-xl border border-white/10 rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>আপনার রেফারেল কোড</span>
              <span>স্থায়ী ব্যক্তিগত কোড</span>
            </div>
            <div className="flex items-center justify-between gap-2 bg-white/[0.04] border border-white/10 rounded-xl px-4 py-3">
              <span className="font-mono text-xl sm:text-2xl font-bold tracking-widest text-white tabular-nums truncate">
                {loading && !summary ? '••••••' : summary?.code || '—'}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!summary?.code}
                onClick={() => summary?.code && handleCopy(summary.code, 'code')}
                className="shrink-0 whitespace-nowrap text-blue-300 hover:text-white hover:bg-white/10 h-9 px-3"
              >
                {copiedType === 'code' ? (
                  <>
                    <Check className="w-4 h-4 mr-1 text-emerald-400" />
                    কপি হয়েছে
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 mr-1" />
                    কপি
                  </>
                )}
              </Button>
            </div>

            <div className="space-y-1.5 pt-1">
              <p className="text-xs text-slate-400">ইনভাইট লিংক</p>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={summary?.shareUrl || ''}
                  placeholder={loading ? 'লিংক তৈরি হচ্ছে...' : ''}
                  className="bg-white/[0.04] border-white/10 text-xs font-mono text-slate-200 h-10"
                />
                <Button
                  type="button"
                  size="icon"
                  disabled={!summary?.shareUrl}
                  onClick={() => summary?.shareUrl && handleCopy(summary.shareUrl, 'link')}
                  className="h-10 w-10 shrink-0 bg-white/10 hover:bg-white/20 text-white rounded-xl"
                  title="লিংক কপি করুন"
                >
                  {copiedType === 'link' ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/25 text-sm text-red-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            <span className="truncate">{error}</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={fetchSummary}
            className="shrink-0 whitespace-nowrap border-red-500/40 text-red-200 hover:bg-red-500/15"
          >
            আবার চেষ্টা
          </Button>
        </div>
      )}

      {/* 4-Column Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          {
            label: 'মোট আমন্ত্রিত',
            value: summary?.stats.totalInvited ?? 0,
            sub: 'বন্ধু নিবন্ধিত',
            icon: Users,
            tone: 'text-blue-400',
          },
          {
            label: 'যোগ্য রেফারেল',
            value: summary?.stats.qualifiedCount ?? 0,
            sub: 'KYC বা লেনদেন সম্পন্ন',
            icon: CheckCircle2,
            tone: 'text-emerald-400',
          },
          {
            label: 'দাবিযোগ্য বোনাস',
            value: `${(summary?.stats.claimableAmountTc ?? 0).toFixed(2)} TC`,
            sub:
              summary && summary.stats.claimableAmountTc > 0
                ? `≈ ${formatCurrencyAmount(localClaimableValue, summary.userCurrency)}`
                : 'যোগ্য হলে দাবি করুন',
            icon: Gift,
            tone: 'text-amber-400',
          },
          {
            label: 'মোট অর্জিত বোনাস',
            value: `${(summary?.stats.totalEarnedTc ?? 0).toFixed(2)} TC`,
            sub: `${summary?.stats.claimedCount ?? 0}টি দাবি সম্পন্ন`,
            icon: Coins,
            tone: 'text-cyan-400',
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl bg-slate-900/65 backdrop-blur-xl border border-white/10 p-4 sm:p-5 flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-400 truncate">{stat.label}</span>
              <stat.icon className={cn('w-4 h-4 shrink-0', stat.tone)} />
            </div>
            <p className="text-xl sm:text-2xl font-display font-bold text-white tabular-nums">
              {loading && !summary ? '—' : stat.value}
            </p>
            <p className="text-[11px] text-slate-500 truncate">{stat.sub}</p>
          </div>
        ))}
      </div>

      {/* Claim Bonus Action Bar */}
      <div className="rounded-2xl bg-slate-900/65 backdrop-blur-xl border border-white/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-display font-bold text-base text-white">রেফারেল বোনাস সংগ্রহ</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            {summary && summary.stats.claimableCount > 0
              ? `${summary.stats.claimableCount}টি যোগ্য রেফারেলের বোনাস (${summary.stats.claimableAmountTc} TC ≈ ${formatCurrencyAmount(
                  localClaimableValue,
                  summary.userCurrency
                )}) এখনই ওয়ালেটে নিন।`
              : 'বন্ধুরা KYC যাচাই বা প্রথম লেনদেন সম্পন্ন করলে বোনাস এখানে দাবি করা যাবে।'}
          </p>
        </div>
        <Button
          type="button"
          disabled={claiming || !summary || summary.stats.claimableCount === 0}
          onClick={handleClaimBonus}
          className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-white/10 disabled:text-slate-500 text-white font-semibold shrink-0 whitespace-nowrap"
        >
          {claiming ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              যোগ হচ্ছে...
            </>
          ) : (
            'বোনাস নিন'
          )}
        </Button>
      </div>

      {/* How It Works — Clean 3-Step Editorial Row */}
      <section className="rounded-2xl bg-slate-900/55 backdrop-blur-xl border border-white/10 p-5 sm:p-6">
        <h3 className="font-display font-bold text-base text-white mb-4">কিভাবে কাজ করে</h3>
        <div className="grid sm:grid-cols-3 gap-5 divide-y sm:divide-y-0 sm:divide-x divide-white/10">
          {[
            {
              step: '01',
              title: 'লিংক বা কোড শেয়ার করুন',
              desc: 'WhatsApp, Telegram বা QR কোড দিয়ে বন্ধুদের আমন্ত্রণ জানান।',
            },
            {
              step: '02',
              title: 'বন্ধু অ্যাকাউন্ট খুলবে',
              desc: 'আপনার লিংকে ক্লিক করে রেজিস্ট্রেশন ও KYC বা প্রথম লেনদেন সম্পন্ন করবে।',
            },
            {
              step: '03',
              title: 'সরাসরি বোনাস নিন',
              desc: `প্রতিটি সফল রেফারের জন্য ${summary?.bonusPerReferralTc ?? 2} TC সমপরিমাণ অর্থ সরাসরি ওয়ালেটে যোগ হবে।`,
            },
          ].map((item, idx) => (
            <div key={item.step} className={cn(idx > 0 && 'pt-4 sm:pt-0 sm:pl-5')}>
              <p className="font-mono text-xs text-blue-400 font-semibold">{item.step}.</p>
              <p className="font-semibold text-sm text-white mt-1">{item.title}</p>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Referred Friends List */}
      <section className="rounded-2xl bg-slate-900/65 backdrop-blur-xl border border-white/10 overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-bold text-base text-white">আমন্ত্রিত বন্ধুরা</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              মোট {summary?.stats.totalInvited ?? 0} জন · যোগ্য {summary?.stats.qualifiedCount ?? 0} জন
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="নাম বা কোড খুঁজুন..."
                className="bg-white/[0.04] border-white/10 h-9 pl-9 text-xs text-white w-full sm:w-48"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-white/[0.04] border border-white/10 rounded-xl">
              {(
                [
                  { id: 'all', label: 'সব' },
                  { id: 'qualified', label: 'যোগ্য' },
                  { id: 'pending', label: 'অপেক্ষমাণ' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap',
                    filter === tab.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-white/5">
          {loading && !summary ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 rounded-xl bg-white/[0.04] animate-pulse" />
              ))}
            </div>
          ) : filteredReferrals.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Users className="w-10 h-10 text-slate-600 mx-auto" />
              <p className="text-sm font-medium text-slate-300">
                {summary?.referrals.length
                  ? 'এই ফিল্টারে কোনো বন্ধু পাওয়া যায়নি।'
                  : 'এখনো কেউ আপনার রেফারেল লিংকে যুক্ত হননি।'}
              </p>
              {!summary?.referrals.length && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleNativeShare}
                  className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl h-9 px-4"
                >
                  প্রথম বন্ধুকে আমন্ত্রণ জানান
                  <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                </Button>
              )}
            </div>
          ) : (
            filteredReferrals.map((entry) => (
              <div
                key={entry.id}
                className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-white/[0.02] transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{entry.name}</p>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                    {entry.emailMasked && <span>{entry.emailMasked}</span>}
                    {entry.emailMasked && <span aria-hidden="true">·</span>}
                    <span>{formatDate(entry.joinedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-500">{entry.id}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <span
                    className={cn(
                      'text-xs font-medium flex items-center gap-1.5 whitespace-nowrap',
                      entry.rewardClaimed
                        ? 'text-emerald-400'
                        : entry.qualified
                        ? 'text-cyan-300'
                        : 'text-amber-300'
                    )}
                  >
                    {entry.rewardClaimed ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        বোনাস প্রাপ্ত
                      </>
                    ) : entry.qualified ? (
                      <>
                        <Gift className="w-3.5 h-3.5" />
                        দাবির জন্য প্রস্তুত
                      </>
                    ) : (
                      <>
                        <Clock className="w-3.5 h-3.5" />
                        অপেক্ষমাণ (KYC/লেনদেন)
                      </>
                    )}
                  </span>
                  <span className="text-sm font-mono font-bold text-white tabular-nums whitespace-nowrap">
                    +{entry.rewardTc} TC
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* QR Share Modal */}
      <Dialog open={showQrModal} onOpenChange={setShowQrModal}>
        <DialogContent className="bg-slate-950 border border-white/10 text-white rounded-3xl max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-center">রেফারেল QR কোড</DialogTitle>
            <DialogDescription className="text-center text-slate-400">
              বন্ধুকে এই QR কোড স্ক্যান করতে বলুন — সরাসরি আপনার রেফারেল কোড সহ রেজিস্ট্রেশন পেজ খুলে যাবে।
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4 py-2">
            <div className="bg-white p-4 rounded-2xl shadow-xl">
              {summary?.shareUrl && (
                <QRCodeSVG value={summary.shareUrl} size={196} level="M" includeMargin={false} />
              )}
            </div>
            <div className="text-center">
              <p className="text-xs text-slate-400">রেফারেল কোড</p>
              <p className="font-mono text-xl font-bold tracking-widest text-white mt-0.5">
                {summary?.code}
              </p>
            </div>
            <Button
              type="button"
              onClick={() => summary?.shareUrl && handleCopy(summary.shareUrl, 'link')}
              className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold"
            >
              <Copy className="w-4 h-4 mr-2" />
              ইনভাইট লিংক কপি করুন
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
