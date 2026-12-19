import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  PhoneIncoming,
  PhoneCall,
  Volume2,
  VolumeX,
  ArrowUpRight,
  ReceiptText,
  User,
  Clock,
  ShieldAlert,
  CheckCircle2,
  Loader2,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabaseService, where } from '@/lib/supabaseService';
import { getFreshAuthHeaders } from '@/lib/authHeaders';
import { startSupportRingtone, stopSupportRingtone, bindAudioUnlockOnce } from '@/lib/ringtone';
import { showPhoneAlertNotification } from '@/lib/phoneAlerts';
import { toast } from 'sonner';

interface SupportRingRecord {
  id: string;
  userUid: string;
  userName: string;
  userEmail: string;
  userPhone?: string;
  accountNumber?: string;
  country?: string;
  targetRole: 'operator' | 'admin';
  targetSubAdminId?: string | null;
  targetSubAdminName?: string | null;
  serviceCategory: string;
  issueTitle: string;
  issueSummary: string;
  relatedTxId?: string;
  relatedTxSummary?: string;
  urgency: 'normal' | 'high';
  status: 'ringing' | 'accepted' | 'resolved' | 'cancelled';
  answeredById?: string;
  answeredByName?: string;
  candidateOperatorNames?: string[];
  escalatedFromOperator?: boolean;
  createdAt: string;
  updatedAt: string;
}

interface SupportRingOverlayProps {
  viewerRole: 'admin' | 'operator';
  operatorId?: string;
  operatorUsername?: string;
  allowedServices?: string[];
}

export default function SupportRingOverlay({
  viewerRole,
  operatorId,
  operatorUsername,
  allowedServices = [],
}: SupportRingOverlayProps) {
  const navigate = useNavigate();
  const [rings, setRings] = useState<SupportRingRecord[]>([]);
  const [mutedIds, setMutedIds] = useState<Set<string>>(new Set());
  const [busyRingId, setBusyRingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const extra: Record<string, string> = {};
    if (viewerRole === 'operator' && operatorId && operatorUsername) {
      extra['X-Operator-Id'] = String(operatorId);
      extra['X-Operator-Username'] = String(operatorUsername);
    }
    return getFreshAuthHeaders(extra);
  }, [viewerRole, operatorId, operatorUsername]);

  const fetchRingsApi = useCallback(async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/support-ring', { headers });
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json?.rings)) {
        setRings(json.rings);
      }
    } catch {}
  }, [getAuthHeaders]);

  useEffect(() => {
    bindAudioUnlockOnce();

    const unsub = supabaseService.subscribeToCollection(
      'admin_settings',
      [where('key', '==', 'support_rings')],
      (rows) => {
        const row = rows?.[0];
        if (Array.isArray(row?.value?.rings)) {
          setRings(row.value.rings);
        }
      }
    );

    void fetchRingsApi();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchRingsApi();
      }
    }, 15_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') void fetchRingsApi();
    };
    document.addEventListener('visibilitychange', onVis);

    const ticker = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      unsub();
      clearInterval(poll);
      clearInterval(ticker);
      document.removeEventListener('visibilitychange', onVis);
      stopSupportRingtone();
    };
  }, [fetchRingsApi]);

  const activeMatchingRings = useMemo(() => {
    return rings.filter((r) => {
      if (r.status !== 'ringing') return false;
      const createdAtMs = new Date(r.createdAt).getTime();
      const ageSec = isNaN(createdAtMs) ? 0 : Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
      // Ignore stale rings older than 30 minutes
      if (ageSec > 1800) return false;

      if (viewerRole === 'operator') {
        if (r.targetRole !== 'operator') return false;
        if (r.targetSubAdminId && String(r.targetSubAdminId) !== String(operatorId)) {
          return false;
        }
        if (
          allowedServices.length > 0 &&
          r.serviceCategory &&
          r.serviceCategory !== 'general' &&
          !allowedServices.includes(r.serviceCategory)
        ) {
          return false;
        }
        return true;
      }

      // Admin sees direct admin rings immediately, plus unanswered operator rings after 35s as backup
      if (r.targetRole === 'admin') return true;
      if (r.targetRole === 'operator' && ageSec >= 35) return true;
      return false;
    });
  }, [rings, viewerRole, operatorId, allowedServices, nowMs]);

  const primaryRing = activeMatchingRings[0] || null;
  const shouldPlayAudio = activeMatchingRings.some((r) => !mutedIds.has(r.id));
  const notifiedRingIdsRef = useRef<Set<string>>(new Set());
  const prevRingingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (shouldPlayAudio) {
      startSupportRingtone();
    } else {
      stopSupportRingtone();
    }
  }, [shouldPlayAudio]);

  // Trigger OS phone notification + vibration for every newly arriving matching ring
  useEffect(() => {
    for (const r of activeMatchingRings) {
      if (!notifiedRingIdsRef.current.has(r.id)) {
        notifiedRingIdsRef.current.add(r.id);
        const destUrl =
          viewerRole === 'admin'
            ? `/admin-dashboard/messages?uid=${encodeURIComponent(r.userUid)}`
            : `/operator/messages?uid=${encodeURIComponent(r.userUid)}`;
        void showPhoneAlertNotification({
          title: `🔔 সাপোর্ট রিং: ${r.userName || 'User'}`,
          body: `${r.issueTitle} — ${r.issueSummary}`.slice(0, 140),
          tag: `support_ring_${r.id}`,
          url: destUrl,
          requireInteraction: true,
        });
      }
    }

    // Notify operator briefly if another operator claimed a previously ringing ticket
    if (prevRingingIdsRef.current.size > 0) {
      for (const prevId of prevRingingIdsRef.current) {
        const stillRinging = activeMatchingRings.some((r) => r.id === prevId);
        if (!stillRinging) {
          const updated = rings.find((r) => r.id === prevId);
          const myId = viewerRole === 'operator' ? String(operatorId || '') : '';
          if (
            updated?.status === 'accepted' &&
            updated.answeredByName &&
            (!myId || String(updated.answeredById || '') !== myId)
          ) {
            toast.info(`"${updated.issueTitle}" রিসিভ করেছেন: ${updated.answeredByName}`);
          }
        }
      }
    }
    prevRingingIdsRef.current = new Set(activeMatchingRings.map((r) => r.id));
  }, [activeMatchingRings, rings, viewerRole, operatorId]);

  const handleAcceptRing = async (ring: SupportRingRecord) => {
    setBusyRingId(ring.id);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/support-ring', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'accept', ringId: ring.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error || 'Could not accept ring');
        await fetchRingsApi();
        return;
      }
      stopSupportRingtone();
      toast.success(`চ্যাটে যুক্ত হয়েছেন: ${ring.userName}`);
      const targetPath =
        viewerRole === 'admin'
          ? `/admin-dashboard/messages?uid=${encodeURIComponent(ring.userUid)}`
          : `/operator/messages?uid=${encodeURIComponent(ring.userUid)}`;
      navigate(targetPath);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to accept ring');
    } finally {
      setBusyRingId(null);
    }
  };

  const handleTransferToAdmin = async (ring: SupportRingRecord) => {
    setBusyRingId(ring.id);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/support-ring', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'escalate_to_admin', ringId: ring.id }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        stopSupportRingtone();
        toast.success('অ্যাডমিন প্যানেলে রিং পাঠানো হয়েছে');
        await fetchRingsApi();
      } else {
        toast.error(json?.error || 'Transfer failed');
      }
    } catch {
      toast.error('Transfer failed');
    } finally {
      setBusyRingId(null);
    }
  };

  const toggleMute = (ringId: string) => {
    setMutedIds((prev) => {
      const next = new Set(prev);
      if (next.has(ringId)) next.delete(ringId);
      else next.add(ringId);
      return next;
    });
  };

  if (!primaryRing) return null;

  const elapsedSec = Math.max(
    0,
    Math.floor((nowMs - new Date(primaryRing.createdAt).getTime()) / 1000)
  );
  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');
  const isMuted = mutedIds.has(primaryRing.id);
  const isBackupRing = viewerRole === 'admin' && primaryRing.targetRole === 'operator';

  return (
    <div className="fixed bottom-4 right-4 z-[90] w-[calc(100vw-2rem)] max-w-md animate-in fade-in slide-in-from-bottom-4 duration-200">
      <div className="rounded-3xl bg-slate-900 border border-emerald-500/40 shadow-[0_24px_60px_rgba(0,0,0,0.65)] p-5 space-y-4 text-white">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0 animate-pulse">
              <PhoneIncoming className="w-6 h-6 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-emerald-400">
                <span>ইনকামিং সাপোর্ট রিং</span>
                <span className="tabular-nums text-slate-400">· {mins}:{secs}</span>
                {activeMatchingRings.length > 1 && (
                  <span className="text-amber-400">· +{activeMatchingRings.length - 1} আরও</span>
                )}
              </div>
              <h3 className="text-base font-bold text-white truncate">
                {primaryRing.userName || 'User'}
              </h3>
              <p className="text-xs text-slate-400 truncate">
                {primaryRing.accountNumber ? `#${primaryRing.accountNumber}` : primaryRing.userEmail}
                {primaryRing.country ? ` · ${primaryRing.country}` : ''}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => toggleMute(primaryRing.id)}
            className="rounded-xl text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
            title={isMuted ? 'Unmute ringtone' : 'Mute ringtone'}
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-amber-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </Button>
        </div>

        {isBackupRing && (
          <div className="flex items-center gap-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>সাব-এজেন্ট রিং রিসিভ না করায় ব্যাকআপ হিসেবে অ্যাডমিনে এসেছে</span>
          </div>
        )}

        {/* Attached Issue Summary */}
        <div className="rounded-2xl bg-slate-950/90 border border-white/10 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-amber-400 font-semibold">
            <span>সংযুক্ত সমস্যা · {primaryRing.serviceCategory.replace('_', ' ')}</span>
            {primaryRing.urgency === 'high' && (
              <span className="text-rose-400 flex items-center gap-1">
                <Clock className="w-3 h-3" /> জরুরি
              </span>
            )}
          </div>
          <p className="text-sm font-bold text-white leading-snug">
            {primaryRing.issueTitle}
          </p>
          <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">
            {primaryRing.issueSummary}
          </p>
          {primaryRing.relatedTxSummary && (
            <div className="pt-1.5 border-t border-white/10 flex items-center gap-1.5 text-[11px] text-sky-300 tabular-nums">
              <ReceiptText className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{primaryRing.relatedTxSummary}</span>
            </div>
          )}
          {viewerRole === 'operator' && (
            <div className="pt-1.5 border-t border-white/10 flex items-center gap-1.5 text-[11px] text-emerald-300/90">
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {primaryRing.targetSubAdminId
                  ? `শুধুমাত্র আপনার জন্য নির্ধারিত (${primaryRing.targetSubAdminName || 'Assigned'})`
                  : primaryRing.candidateOperatorNames?.length
                  ? `অনলাইন টিম (${primaryRing.candidateOperatorNames.join(', ')}) — যিনি আগে রিসিভ করবেন`
                  : 'যে অপারেটর আগে রিসিভ করবেন তিনিই সমাধান করবেন'}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            disabled={busyRingId === primaryRing.id}
            onClick={() => handleAcceptRing(primaryRing)}
            className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold gap-2"
          >
            {busyRingId === primaryRing.id ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <PhoneCall className="w-4 h-4" />
            )}
            <span>রিসিভ ও চ্যাটে যান</span>
          </Button>

          {viewerRole === 'operator' && (
            <Button
              type="button"
              variant="outline"
              disabled={busyRingId === primaryRing.id}
              onClick={() => handleTransferToAdmin(primaryRing)}
              className="h-11 px-3 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-semibold gap-1.5 shrink-0"
              title="Transfer to Admin"
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Admin</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
