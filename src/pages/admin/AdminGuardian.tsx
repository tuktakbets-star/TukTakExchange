import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  BellRing,
  Send,
  Trash2,
  CheckCircle2,
  ArrowRight,
  Activity,
  Volume2,
  HelpCircle,
  Database,
  Wrench,
  Copy,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAdminGuardian } from '@/components/AdminGuardianMonitor';
import { GuardianAiAssistant } from '@/components/GuardianAiAssistant';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

const QUICK_PLAYBOOKS = [
  {
    q: 'সাইট ক্র্যাশ বা বন্ধ হয়ে গেলে কী করবো?',
    a: '১) প্রথমে নিচে "এখনই স্ক্যান করুন" চাপুন। ২) Server & Website যদি লাল থাকে, Vercel / হোস্টিং ড্যাশবোর্ডে গিয়ে সর্বশেষ ডিপ্লয়মেন্ট ও লগ চেক করুন। ৩) Database লাল থাকলে Supabase স্ট্যাটাস দেখুন।',
    route: '/admin-dashboard/security',
    actionLabel: 'Security & Vault খুলুন',
  },
  {
    q: 'হ্যাক বা অ্যাটাক সন্দেহ হলে কী করবো?',
    a: '১) সাথে সাথে Security & Vault পেজে গিয়ে Emergency Lockdown চালু করুন (সব সাধারণ ট্রাফিক থামবে কিন্তু আপনার ডাটা নিরাপদ থাকবে)। ২) Blocked IPs ও Recent Events দেখে সন্দেহজনক IP ব্লক রাখুন। ৩) একটি Manual Backup নিয়ে নিন।',
    route: '/admin-dashboard/security',
    actionLabel: 'Lockdown / Backup দেখুন',
  },
  {
    q: 'অর্ডার আটকে থাকলে কী করবো?',
    a: 'সংশ্লিষ্ট Deposits, Exchange বা Withdraw পেজে গিয়ে ১৫ মিনিটের বেশি পেন্ডিং থাকা অর্ডারগুলো দেখুন। অপারেটর না থাকলে নিজে প্রসেস করুন অথবা সক্রিয় অপারেটরকে অ্যাসাইন করুন।',
    route: '/admin-dashboard/deposits',
    actionLabel: 'পেন্ডিং অর্ডার দেখুন',
  },
  {
    q: 'অপারেটর অ্যাকাউন্ট লক হলে কী করবো?',
    a: 'মাইনাস ব্যালেন্স -500 TC এর বেশি হলে অপারেটর অটো-লক হয়। Sub Admins পেজে গিয়ে ব্যালেন্স রিফিল করে স্ট্যাটাস আবার Active করে দিন।',
    route: '/admin-dashboard/sub-admins',
    actionLabel: 'Sub Admins খুলুন',
  },
];

export default function AdminGuardian() {
  const navigate = useNavigate();
  const {
    overallStatus,
    checks,
    alerts,
    isScanning,
    lastScanAt,
    nextScanInSec,
    settings,
    updateSettings,
    runScan,
    acknowledgeAlert,
    clearAlerts,
    triggerTestRing,
    sendTelegramAlert,
  } = useAdminGuardian();
  const [openGuideIdx, setOpenGuideIdx] = useState<number | null>(0);
  const [isCheckingDb, setIsCheckingDb] = useState(false);
  const [isSyncingKyc, setIsSyncingKyc] = useState(false);
  const [dbDiag, setDbDiag] = useState<any | null>(null);

  const runSyncKyc = async () => {
    if (isSyncingKyc) return;
    setIsSyncingKyc(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess?.session?.access_token;
      if (!token) throw new Error('লগইন সেশন পাওয়া যায়নি।');
      const res = await fetch('/api/support-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: 'guardian', action: 'sync_kyc' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'KYC সিঙ্ক করা যায়নি।');
      }
      toast.success(json.message || 'KYC সিঙ্ক সম্পন্ন!');
      void runScan(false);
    } catch (err: any) {
      toast.error(err?.message || 'KYC সিঙ্ক ব্যর্থ হয়েছে।');
    } finally {
      setIsSyncingKyc(false);
    }
  };

  const runDbDiagnostic = async () => {
    if (isCheckingDb) return;
    setIsCheckingDb(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess?.session?.access_token;
      if (!token) throw new Error('লগইন সেশন পাওয়া যায়নি।');
      const res = await fetch('/api/support-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: 'guardian', action: 'diagnose_db' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success || !json?.diagnostic) {
        throw new Error(json?.error || 'ডাটাবেস ডায়াগনস্টিক চালানো যায়নি।');
      }
      setDbDiag(json.diagnostic);
      if (json.diagnostic.allHealthy) {
        toast.success(json.diagnostic.summary);
      } else {
        toast.warning(json.diagnostic.summary);
      }
    } catch (err: any) {
      toast.error(err?.message || 'ডাটাবেস চেক ব্যর্থ হয়েছে।');
    } finally {
      setIsCheckingDb(false);
    }
  };

  const unreadCount = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-white flex items-center gap-3">
            <div
              className={cn(
                'w-10 h-10 rounded-xl flex items-center justify-center border',
                overallStatus === 'critical'
                  ? 'bg-red-500/20 border-red-500/40 text-red-400 animate-pulse'
                  : overallStatus === 'warning'
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-400'
                    : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
              )}
            >
              <Activity className="w-5 h-5" />
            </div>
            Guardian Assistant
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            ২৪/৭ সিস্টেম পর্যবেক্ষণ, স্বয়ংক্রিয় সমস্যা শনাক্তকরণ ও জরুরি রিং অ্যালার্ট সিস্টেম
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={triggerTestRing}
            className="h-10 rounded-xl border-red-500/35 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-bold"
          >
            <BellRing className="w-4 h-4 mr-1.5" />
            রিং টেস্ট করুন
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void runSyncKyc()}
            disabled={isSyncingKyc}
            className="h-10 rounded-xl border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 text-xs font-bold"
          >
            <CheckCircle2 className={cn('w-4 h-4 mr-1.5', isSyncingKyc && 'animate-spin')} />
            {isSyncingKyc ? 'KYC সিঙ্ক হচ্ছে...' : 'KYC সিঙ্ক করুন'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void runDbDiagnostic()}
            disabled={isCheckingDb}
            className="h-10 rounded-xl border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 text-xs font-bold"
          >
            <Wrench className={cn('w-4 h-4 mr-1.5', isCheckingDb && 'animate-spin')} />
            {isCheckingDb ? 'DB চেক হচ্ছে...' : 'DB চেক / সমাধান'}
          </Button>
          <Button
            type="button"
            onClick={() => void runScan(true)}
            disabled={isScanning}
            className="h-10 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
          >
            <RefreshCw className={cn('w-4 h-4 mr-1.5', isScanning && 'animate-spin')} />
            {isScanning ? 'স্ক্যান হচ্ছে...' : 'এখনই স্ক্যান করুন'}
          </Button>
        </div>
      </div>

      {/* Overall Health Banner */}
      <Card
        className={cn(
          'rounded-3xl border',
          overallStatus === 'critical'
            ? 'bg-red-500/10 border-red-500/40'
            : overallStatus === 'warning'
              ? 'bg-amber-500/10 border-amber-500/35'
              : 'bg-emerald-500/10 border-emerald-500/30'
        )}
      >
        <CardContent className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className={cn(
                'w-14 h-14 rounded-2xl flex items-center justify-center shrink-0',
                overallStatus === 'critical'
                  ? 'bg-red-500/20 text-red-400 animate-bounce'
                  : overallStatus === 'warning'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-emerald-500/20 text-emerald-400'
              )}
            >
              {overallStatus === 'critical' ? (
                <ShieldAlert className="w-7 h-7" />
              ) : overallStatus === 'warning' ? (
                <AlertTriangle className="w-7 h-7" />
              ) : (
                <ShieldCheck className="w-7 h-7" />
              )}
            </div>
            <div>
              <h2 className="text-xl font-black text-white">
                {overallStatus === 'critical'
                  ? 'জরুরি সমস্যা শনাক্ত হয়েছে!'
                  : overallStatus === 'warning'
                    ? 'কিছু সতর্কতা পাওয়া গেছে'
                    : 'সব কিছু ঠিকঠাক চলছে'}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5 tabular-nums">
                সর্বশেষ স্ক্যান:{' '}
                {lastScanAt ? new Date(lastScanAt).toLocaleTimeString() : 'স্ক্যান শুরু হচ্ছে...'} • প্রতি ১ মিনিটে স্বয়ংক্রিয় স্ক্যান{' '}
                <span className="text-cyan-300 font-bold">
                  ({isScanning ? 'চলছে...' : `পরবর্তী: ${nextScanInSec} সে.`})
                </span>
              </p>
            </div>
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => updateSettings({ autoRing: !settings.autoRing })}
              className={cn(
                'px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition',
                settings.autoRing
                  ? 'bg-red-500/20 border-red-500/40 text-red-200'
                  : 'bg-white/5 border-white/10 text-slate-400'
              )}
            >
              <Volume2 className="w-3.5 h-3.5" />
              অটো-রিং: {settings.autoRing ? 'চালু' : 'বন্ধ'}
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ telegramEmergency: !settings.telegramEmergency })}
              className={cn(
                'px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition',
                settings.telegramEmergency
                  ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                  : 'bg-white/5 border-white/10 text-slate-400'
              )}
            >
              <Send className="w-3.5 h-3.5" />
              Telegram অ্যালার্ট: {settings.telegramEmergency ? 'চালু' : 'বন্ধ'}
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Inline DB Diagnostic Result Card */}
      {dbDiag && (
        <Card
          className={cn(
            'rounded-3xl border',
            dbDiag.allHealthy
              ? 'bg-emerald-500/5 border-emerald-500/30'
              : 'bg-amber-500/10 border-amber-500/40'
          )}
        >
          <CardContent className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-5 h-5 text-cyan-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">{dbDiag.summary}</h3>
                  <p className="text-[11px] text-slate-400">
                    চেক সময়: {new Date(dbDiag.checkedAt).toLocaleTimeString()} • Server Key:{' '}
                    <span className={dbDiag.serviceRoleConfigured ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                      {dbDiag.serviceRoleConfigured ? 'Configured' : 'Missing'}
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {dbDiag.sqlSnippet && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(dbDiag.sqlSnippet);
                      toast.success('SQL নোট কপি হয়েছে!');
                    }}
                    className="h-8 rounded-xl border-white/15 text-xs"
                  >
                    <Copy className="w-3.5 h-3.5 mr-1" />
                    SQL কপি
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setDbDiag(null)}
                  className="h-8 rounded-xl text-xs text-slate-400 hover:text-white"
                >
                  বন্ধ করুন
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {(dbDiag.results || []).map((r: any) => (
                <div
                  key={r.table}
                  className={cn(
                    'px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs',
                    r.ok
                      ? 'bg-emerald-500/5 border-emerald-500/25 text-emerald-200'
                      : 'bg-red-500/10 border-red-500/40 text-red-200'
                  )}
                >
                  <span className="font-mono flex items-center gap-1.5 truncate">
                    {r.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    )}
                    {r.table}
                  </span>
                  <span className="text-[11px] tabular-nums opacity-80 shrink-0">
                    {r.ok ? `${r.latencyMs}ms${r.rowCount !== null ? ` • ${r.rowCount}` : ''}` : r.errorCode || 'ERR'}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1 text-xs text-slate-200 bg-slate-950/50 rounded-2xl p-3.5 border border-white/5">
              <p className="font-bold text-amber-200 mb-1">করণীয় / সমাধানের উপায়:</p>
              {(dbDiag.fixSteps || []).map((s: string, i: number) => (
                <p key={i}>• {s}</p>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Live Personal AI Voice & Chat Assistant */}
      <GuardianAiAssistant />

      {/* Live Health Checks Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {checks.map((c) => (
          <Card
            key={c.id}
            onClick={() => c.route && navigate(c.route)}
            className={cn(
              'rounded-2xl border transition cursor-pointer hover:bg-white/[0.04]',
              c.status === 'critical'
                ? 'bg-red-500/10 border-red-500/40'
                : c.status === 'warning'
                  ? 'bg-amber-500/5 border-amber-500/30'
                  : 'bg-slate-900/70 border-white/5'
            )}
          >
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {c.label}
                </span>
                <span
                  className={cn(
                    'w-2.5 h-2.5 rounded-full',
                    c.status === 'critical'
                      ? 'bg-red-500 animate-ping'
                      : c.status === 'warning'
                        ? 'bg-amber-400'
                        : 'bg-emerald-500'
                  )}
                />
              </div>
              <p
                className={cn(
                  'text-lg font-black tabular-nums',
                  c.status === 'critical'
                    ? 'text-red-400'
                    : c.status === 'warning'
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                )}
              >
                {c.value}
              </p>
              <p className="text-xs text-slate-300 leading-relaxed">{c.detail}</p>
              {c.advice && (
                <p className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-2.5 py-1.5 leading-snug">
                  করণীয়: {c.advice}
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Assistant Alert Messages Feed */}
      <Card className="bg-slate-900/70 border-white/5 rounded-3xl overflow-hidden">
        <div className="p-5 border-b border-white/5 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              অ্যাসিস্ট্যান্ট মেসেজ ও অ্যালার্ট লগ
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-black">
                  {unreadCount} New
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-400">
              শনাক্ত হওয়া সব সমস্যা ও তার সমাধান এখানে স্বয়ংক্রিয়ভাবে জমা হবে
            </p>
          </div>
          {alerts.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearAlerts}
              className="text-xs text-slate-400 hover:text-red-400"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1" />
              Clear All
            </Button>
          )}
        </div>
        <CardContent className="p-0">
          {alerts.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-500/70 mx-auto" />
              <p className="text-sm font-semibold text-slate-300">কোনো সমস্যা শনাক্ত হয়নি</p>
              <p className="text-xs text-slate-500">আপনার অ্যাপ নিরাপদ ও স্বাভাবিক আছে।</p>
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              {alerts.map((a) => (
                <div
                  key={a.id}
                  className={cn(
                    'p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3',
                    !a.acknowledged && a.severity === 'critical' && 'bg-red-500/5',
                    !a.acknowledged && a.severity === 'warning' && 'bg-amber-500/5'
                  )}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-md text-[10px] font-black uppercase border',
                          a.severity === 'critical'
                            ? 'bg-red-500/20 text-red-300 border-red-500/40'
                            : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        )}
                      >
                        {a.severity === 'critical' ? 'Critical' : 'Warning'}
                      </span>
                      <span className="text-sm font-bold text-white">{a.title}</span>
                      <span className="text-[11px] text-slate-500">
                        {new Date(a.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">{a.message}</p>
                    <p className="text-xs text-amber-200">
                      <strong>করণীয়:</strong> {a.advice}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!a.acknowledged && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => acknowledgeAlert(a.id)}
                        className="h-8 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold"
                      >
                        দেখা হয়েছে
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const ok = await sendTelegramAlert(a);
                        if (ok) toast.success('Telegram-এ পাঠানো হয়েছে');
                        else toast.error('Telegram পাঠানো যায়নি');
                      }}
                      className="h-8 rounded-xl border-white/10 bg-white/5 text-cyan-300 text-xs"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </Button>
                    {a.route && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => navigate(a.route!)}
                        className="h-8 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                      >
                        যান <ArrowRight className="w-3.5 h-3.5 ml-1" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Emergency Action Playbooks */}
      <Card className="bg-slate-900/70 border-white/5 rounded-3xl p-5 space-y-3">
        <h3 className="text-base font-bold text-white flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-blue-400" />
          জরুরি সময়ে দ্রুত করণীয় গাইড
        </h3>
        <div className="space-y-2">
          {QUICK_PLAYBOOKS.map((item, idx) => (
            <div key={item.q} className="rounded-2xl bg-white/[0.03] border border-white/10 overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenGuideIdx(openGuideIdx === idx ? null : idx)}
                className="w-full px-4 py-3 text-left flex items-center justify-between text-sm font-bold text-white hover:bg-white/[0.03]"
              >
                <span>{item.q}</span>
                <ArrowRight
                  className={cn(
                    'w-4 h-4 text-slate-400 transition-transform',
                    openGuideIdx === idx && 'rotate-90 text-blue-400'
                  )}
                />
              </button>
              {openGuideIdx === idx && (
                <div className="px-4 pb-4 space-y-3 border-t border-white/5 pt-3">
                  <p className="text-xs text-slate-300 leading-relaxed">{item.a}</p>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => navigate(item.route)}
                    className="h-9 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold"
                  >
                    {item.actionLabel}
                    <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
