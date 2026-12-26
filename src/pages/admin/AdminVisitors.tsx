import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Globe,
  RefreshCw,
  Search,
  Mail,
  Clock,
  MonitorSmartphone,
  Users,
  CheckCircle2,
  Info,
  MapPin,
  Eye,
  Compass,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface AccountVisitor {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  provider: string;
  providers: string[];
  isGoogle: boolean;
  firstVisitAt: string;
  lastVisitAt: string;
  lastSignInAt?: string;
  createdAt?: string;
  visitCount: number;
  lastPath: string;
  ip: string;
  deviceLabel: string;
}

interface GuestVisitor {
  visitorId: string;
  ip: string;
  country?: string;
  city?: string;
  deviceLabel: string;
  isMobile: boolean;
  referrer: string;
  firstVisitAt: string;
  lastVisitAt: string;
  visitCount: number;
  lastPath: string;
}

function formatRelative(iso?: string): string {
  if (!iso) return '—';
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'Just now';
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

function isSameLocalDay(iso?: string): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export default function AdminVisitors() {
  const [visitors, setVisitors] = useState<AccountVisitor[]>([]);
  const [guestVisitors, setGuestVisitors] = useState<GuestVisitor[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<'accounts' | 'unknown'>('accounts');
  const [filter, setFilter] = useState<'all' | 'google' | 'email' | 'today'>('all');

  const fetchVisitors = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) {
        toast.error('Admin session not found.');
        return;
      }
      const res = await fetch('/api/devices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scope: 'admin',
          action: 'list_visitors',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || 'Failed to load visitors');
        return;
      }
      setVisitors(Array.isArray(json.visitors) ? json.visitors : []);
      setGuestVisitors(Array.isArray(json.guestVisitors) ? json.guestVisitors : []);
    } catch (err: any) {
      toast.error(err?.message || 'Network error while loading visitors');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchVisitors(false);
  }, [fetchVisitors]);

  const stats = useMemo(() => {
    const totalAccounts = visitors.length;
    const googleCount = visitors.filter((v) => v.isGoogle).length;
    const totalGuests = guestVisitors.length;
    const todayGuests = guestVisitors.filter((g) => isSameLocalDay(g.lastVisitAt)).length;
    const todayAccounts = visitors.filter((v) => isSameLocalDay(v.lastVisitAt)).length;
    return { totalAccounts, googleCount, totalGuests, todayGuests, todayAccounts };
  }, [visitors, guestVisitors]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visitors.filter((v) => {
      if (filter === 'google' && !v.isGoogle) return false;
      if (filter === 'email' && v.isGoogle) return false;
      if (filter === 'today' && !isSameLocalDay(v.lastVisitAt)) return false;
      if (!q) return true;
      return (
        String(v.email || '').toLowerCase().includes(q) ||
        String(v.displayName || '').toLowerCase().includes(q) ||
        String(v.ip || '').toLowerCase().includes(q) ||
        String(v.deviceLabel || '').toLowerCase().includes(q) ||
        String(v.lastPath || '').toLowerCase().includes(q)
      );
    });
  }, [visitors, search, filter]);

  const filteredGuests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guestVisitors.filter((g) => {
      if (filter === 'today' && !isSameLocalDay(g.lastVisitAt)) return false;
      if (!q) return true;
      return (
        String(g.ip || '').toLowerCase().includes(q) ||
        String(g.deviceLabel || '').toLowerCase().includes(q) ||
        String(g.country || '').toLowerCase().includes(q) ||
        String(g.city || '').toLowerCase().includes(q) ||
        String(g.referrer || '').toLowerCase().includes(q) ||
        String(g.lastPath || '').toLowerCase().includes(q) ||
        String(g.visitorId || '').toLowerCase().includes(q)
      );
    });
  }, [guestVisitors, search, filter]);

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-white flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Globe className="w-5 h-5" />
            </div>
            Site Visitors
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            লগইন করা Google/Email অ্যাকাউন্ট এবং লগইন ছাড়া Unknown ভিজিটর—দুই তালিকাই এখানে দেখুন
          </p>
        </div>

        <Button
          onClick={() => void fetchVisitors(true)}
          disabled={refreshing}
          className="h-10 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-white/10"
        >
          <RefreshCw className={cn('w-4 h-4 mr-2', refreshing && 'animate-spin')} />
          Refresh
        </Button>
      </div>

      {/* Clear privacy notice */}
      <div className="p-4 rounded-2xl bg-blue-500/5 border border-blue-500/20 flex items-start gap-3">
        <Info className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
        <p className="text-xs text-slate-300 leading-relaxed">
          কোনো <strong>Unknown (লগইন না করা)</strong> ভিজিটর সাইটে ঢুকলে তার <strong>ডিভাইস, দেশ/শহর, IP, কোন পেজে গেছে, কোন সোর্স থেকে এসেছে এবং ভিজিট সংখ্যা</strong> এখানে দেখতে পারবেন। ব্রাউজার নিরাপত্তার কারণে লগইন ছাড়া তার Google ইমেইল বা নাম দেখা যায় না—লগইন করলে তা <strong>Logged-in Accounts</strong> ট্যাবে যুক্ত হয়।
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-slate-900/70 border-white/5 rounded-2xl">
          <CardContent className="p-5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-bold">Accounts</p>
              <p className="text-2xl font-black text-white tabular-nums">{stats.totalAccounts}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/70 border-white/5 rounded-2xl">
          <CardContent className="p-5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-bold">Google Logins</p>
              <p className="text-2xl font-black text-emerald-400 tabular-nums">{stats.googleCount}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/70 border-white/5 rounded-2xl">
          <CardContent className="p-5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0">
              <Eye className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-bold">Unknown Visitors</p>
              <p className="text-2xl font-black text-cyan-400 tabular-nums">{stats.totalGuests}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/70 border-white/5 rounded-2xl">
          <CardContent className="p-5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-bold">Today Active</p>
              <p className="text-2xl font-black text-amber-400 tabular-nums">
                {stats.todayAccounts + stats.todayGuests}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Section Switcher */}
      <div className="flex gap-2 p-1 rounded-2xl bg-slate-900/80 border border-white/10 w-fit">
        <button
          type="button"
          onClick={() => {
            setSection('accounts');
            setFilter('all');
          }}
          className={cn(
            'px-5 py-2.5 rounded-xl text-xs font-bold transition-colors',
            section === 'accounts'
              ? 'bg-blue-600 text-white'
              : 'text-slate-400 hover:text-white'
          )}
        >
          Logged-in Accounts ({stats.totalAccounts})
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('unknown');
            setFilter('all');
          }}
          className={cn(
            'px-5 py-2.5 rounded-xl text-xs font-bold transition-colors',
            section === 'unknown'
              ? 'bg-cyan-600 text-white'
              : 'text-slate-400 hover:text-white'
          )}
        >
          Unknown Visitors ({stats.totalGuests})
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              section === 'accounts'
                ? 'Search by email, name, IP, device, or page...'
                : 'Search by IP, device, country, city, source, or page...'
            }
            className="pl-10 h-11 rounded-xl bg-slate-900/80 border-white/10 text-white"
          />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {section === 'accounts'
            ? [
                { id: 'all', label: `All (${stats.totalAccounts})` },
                { id: 'google', label: `Google (${stats.googleCount})` },
                { id: 'email', label: `Email (${Math.max(0, stats.totalAccounts - stats.googleCount)})` },
                { id: 'today', label: `Today (${stats.todayAccounts})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id as any)}
                  className={cn(
                    'px-4 h-11 rounded-xl text-xs font-bold whitespace-nowrap transition-colors border',
                    filter === tab.id
                      ? 'bg-blue-600 text-white border-blue-500'
                      : 'bg-slate-900/70 text-slate-400 border-white/10 hover:text-white'
                  )}
                >
                  {tab.label}
                </button>
              ))
            : [
                { id: 'all', label: `All (${stats.totalGuests})` },
                { id: 'today', label: `Today (${stats.todayGuests})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id as any)}
                  className={cn(
                    'px-4 h-11 rounded-xl text-xs font-bold whitespace-nowrap transition-colors border',
                    filter === tab.id
                      ? 'bg-cyan-600 text-white border-cyan-500'
                      : 'bg-slate-900/70 text-slate-400 border-white/10 hover:text-white'
                  )}
                >
                  {tab.label}
                </button>
              ))}
        </div>
      </div>

      {/* Visitors List */}
      <Card className="bg-slate-900/70 border-white/5 rounded-2xl overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3">
              <div className="w-9 h-9 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-slate-400">Loading visitors...</p>
            </div>
          ) : section === 'accounts' ? (
            filteredAccounts.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <Globe className="w-10 h-10 text-slate-700 mx-auto" />
                <p className="text-sm font-semibold text-slate-400">কোনো অ্যাকাউন্ট ভিজিটর পাওয়া যায়নি</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {filteredAccounts.map((v) => (
                  <div
                    key={v.uid}
                    className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      {v.avatarUrl ? (
                        <img
                          src={v.avatarUrl}
                          alt={v.displayName}
                          className="w-11 h-11 rounded-full object-cover border border-white/10 shrink-0"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-slate-800 border border-white/10 flex items-center justify-center text-sm font-bold text-blue-400 shrink-0">
                          {(v.displayName || v.email || 'U')[0].toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold text-white truncate">{v.displayName || 'User'}</p>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border',
                              v.isGoogle
                                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                : 'bg-slate-700/40 text-slate-300 border-white/10'
                            )}
                          >
                            {v.isGoogle ? 'Google' : v.provider || 'Email'}
                          </span>
                          {isSameLocalDay(v.lastVisitAt) && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Today
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 flex items-center gap-1.5 truncate mt-0.5">
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{v.email || 'No email'}</span>
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs lg:min-w-[460px]">
                      <div className="bg-white/[0.03] rounded-xl px-3 py-2 border border-white/5">
                        <span className="text-[10px] text-slate-500 uppercase font-bold block">Last Visit</span>
                        <span className="text-slate-200 font-semibold block">{formatRelative(v.lastVisitAt)}</span>
                        <span className="text-[10px] text-slate-500 block truncate">
                          {v.lastVisitAt ? new Date(v.lastVisitAt).toLocaleString() : '—'}
                        </span>
                      </div>

                      <div className="bg-white/[0.03] rounded-xl px-3 py-2 border border-white/5">
                        <span className="text-[10px] text-slate-500 uppercase font-bold block">Visits</span>
                        <span className="text-blue-400 font-bold text-sm tabular-nums block">{v.visitCount || 1}x</span>
                        <span className="text-[10px] text-slate-500 block truncate">{v.lastPath || '/'}</span>
                      </div>

                      <div className="bg-white/[0.03] rounded-xl px-3 py-2 border border-white/5">
                        <span className="text-[10px] text-slate-500 uppercase font-bold flex items-center gap-1">
                          <MonitorSmartphone className="w-3 h-3" /> Device
                        </span>
                        <span className="text-slate-300 font-medium block truncate mt-0.5">{v.deviceLabel || '—'}</span>
                      </div>

                      <div className="bg-white/[0.03] rounded-xl px-3 py-2 border border-white/5">
                        <span className="text-[10px] text-slate-500 uppercase font-bold flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> IP
                        </span>
                        <span className="text-slate-300 font-mono text-[11px] block truncate mt-0.5">{v.ip || '—'}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : filteredGuests.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Eye className="w-10 h-10 text-slate-700 mx-auto" />
              <p className="text-sm font-semibold text-slate-400">কোনো Unknown ভিজিটর এখনো রেকর্ড হয়নি</p>
              <p className="text-xs text-slate-500">কেউ লগইন না করে সাইটে ঢুকলেই এখানে স্বয়ংক্রিয়ভাবে দেখাবে।</p>
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              {filteredGuests.map((g) => (
                <div
                  key={g.visitorId}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-full bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
                      <Eye className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-white truncate">
                          Guest #{g.visitorId.slice(-6).toUpperCase()}
                        </p>
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border bg-cyan-500/15 text-cyan-300 border-cyan-500/30">
                          {g.visitCount > 1 ? 'Returning' : 'New'}
                        </span>
                        {isSameLocalDay(g.lastVisitAt) && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            Today
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 flex items-center gap-2 truncate mt-0.5">
                        <span className="flex items-center gap-1">
                          <Compass className="w-3.5 h-3.5 shrink-0" />
                          {g.referrer || 'Direct'}
                        </span>
                        {(g.city || g.country) && (
                          <span className="text-slate-300">
                            • {[g.city, g.country].filter(Boolean).join(', ')}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs lg:min-w-[460px]">
                    <div className="bg-white/[0.03] rounded-xl px-3 py-2 border border-white/5">
                      <span className="text-[10px] text-slate-500 uppercase font-bold block">Last Seen</span>
                      <span className="text-slate-200 font-semibold block">{formatRelative(g.lastVisitAt)}</span>
                      <span className="text-[10px] text-slate-500 block truncate">
                        {g.lastVisitAt ? new Date(g.lastVisitAt).toLocaleString() : '—'}
                      </span>
                    </div>

                    <div className="bg-white/[0.03] rounded-xl px-3 py-2 border border-white/5">
                      <span className="text-[10px] text-slate-500 uppercase font-bold block">Visits & Page</span>
                      <span className="text-cyan-400 font-bold text-sm tabular-nums block">{g.visitCount || 1}x</span>
                      <span className="text-[10px] text-slate-500 block truncate">{g.lastPath || '/'}</span>
                    </div>

                    <div className="bg-white/[0.03] rounded-xl px-3 py-2 border border-white/5">
                      <span className="text-[10px] text-slate-500 uppercase font-bold flex items-center gap-1">
                        <MonitorSmartphone className="w-3 h-3" /> Device
                      </span>
                      <span className="text-slate-300 font-medium block truncate mt-0.5">{g.deviceLabel || '—'}</span>
                    </div>

                    <div className="bg-white/[0.03] rounded-xl px-3 py-2 border border-white/5">
                      <span className="text-[10px] text-slate-500 uppercase font-bold flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> IP
                      </span>
                      <span className="text-slate-300 font-mono text-[11px] block truncate mt-0.5">{g.ip || '—'}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
