import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
  Sparkles,
  Trash2,
  ArrowRight,
  Loader2,
  Radio,
  Square,
  RefreshCw,
  X,
  Database,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useAdminGuardian } from '@/components/AdminGuardianMonitor';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

interface DbTableCheckResult {
  table: string;
  ok: boolean;
  latencyMs: number;
  rowCount: number | null;
  errorCode: string | null;
  errorMessage: string | null;
}

interface DbDiagnosticResult {
  checkedAt: string;
  allHealthy: boolean;
  serviceRoleConfigured: boolean;
  results: DbTableCheckResult[];
  fixSteps: string[];
  sqlSnippet: string | null;
  summary: string;
}

interface GuardianChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  spokenSummary?: string;
  urgency?: 'normal' | 'warning' | 'critical';
  suggestedAction?: { label: string; route: string } | null;
  offerDbDiagnostic?: boolean;
  offerTelegramTest?: boolean;
  telegramTestResult?: { ok: boolean; error: string | null } | null;
  dbDiagnostic?: DbDiagnosticResult | null;
  timestamp: string;
  viaVoice?: boolean;
}

interface LiveSnapshotSummary {
  orders?: {
    totalPending?: number;
    stuckOver15m?: number;
    openDisputes?: number;
    todayOrders?: number;
    todayCompleted?: number;
  };
  operators?: {
    online?: number;
    active?: number;
    locked?: number;
  };
  visitors?: {
    todayCombined?: number;
    totalCombined?: number;
    todayAccounts?: number;
    todayGuests?: number;
  };
  kyc?: {
    pendingCount?: number;
    stalePendingCount?: number;
  };
  server?: {
    emergencyLockdown?: boolean;
    backupHealthy?: boolean;
    errors5xxLastMin?: number;
    rateLimitsLastMin?: number;
    blockedIpCount?: number;
  };
  telegram?: {
    healthy?: boolean;
    configured?: boolean;
    botOk?: boolean;
    chatOk?: boolean;
    username?: string;
    chatTitle?: string;
    error?: string | null;
  };
  dbHealthy?: boolean;
  dbErrors?: string[];
  capturedAt?: string;
}

const CHAT_STORAGE_KEY = 'tuktak_guardian_ai_chat_v1';
const VOICE_PREF_KEY = 'tuktak_guardian_ai_voice_v1';

const QUICK_QUESTIONS = [
  'এখন অ্যাপের পুরো অবস্থা বলো',
  'আজকের মোট ভিজিটর কতজন?',
  'পেন্ডিং বা আটকে থাকা অর্ডার কতগুলো?',
  'কোনো হ্যাক বা সিকিউরিটি সমস্যা আছে?',
  'কয়জন অপারেটর অনলাইন বা লক আছে?',
  'KYC আর ডিসপিউট কয়টা বাকি?',
];

function readSavedChat(): GuardianChatMessage[] {
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.slice(-40);
    }
  } catch {}
  return [];
}

function readVoicePref(): boolean {
  try {
    const raw = localStorage.getItem(VOICE_PREF_KEY);
    if (raw === '0') return false;
  } catch {}
  return true;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function GuardianAiAssistant({
  compact = false,
  onNavigateDone,
  onClose,
}: {
  compact?: boolean;
  onNavigateDone?: () => void;
  onClose?: () => void;
}) {
  const navigate = useNavigate();
  const { checks, alerts } = useAdminGuardian();

  const [messages, setMessages] = useState<GuardianChatMessage[]>(() => readSavedChat());
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [autoSpeak, setAutoSpeak] = useState<boolean>(() => readVoicePref());
  const [liveCallMode, setLiveCallMode] = useState(false);
  const [snapshot, setSnapshot] = useState<LiveSnapshotSummary | null>(null);
  const [isRefreshingSnap, setIsRefreshingSnap] = useState(false);
  const [isDiagnosingDb, setIsDiagnosingDb] = useState(false);
  const [isSyncingKyc, setIsSyncingKyc] = useState(false);
  const [isTestingTg, setIsTestingTg] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const liveCallModeRef = useRef(false);
  const mountedRef = useRef(true);
  const startListeningRef = useRef<() => void>(() => {});
  const sendMessageRef = useRef<(text: string, viaVoice?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    liveCallModeRef.current = liveCallMode;
  }, [liveCallMode]);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-40)));
    } catch {}
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(VOICE_PREF_KEY, autoSpeak ? '1' : '0');
    } catch {}
  }, [autoSpeak]);

  const stopSpeaking = useCallback(() => {
    try {
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
        audioElRef.current = null;
      }
    } catch {}
    try {
      window.speechSynthesis?.cancel();
    } catch {}
    if (mountedRef.current) setIsSpeaking(false);
  }, []);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {}
    recognitionRef.current = null;

    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    mediaRecorderRef.current = null;

    try {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    mediaStreamRef.current = null;

    if (mountedRef.current) {
      setIsListening(false);
      setLiveTranscript('');
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const onProactiveAlert = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail || !detail.id || !mountedRef.current) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === detail.id)) return prev;
        return [...prev.slice(-39), detail];
      });
    };
    window.addEventListener('tuktak:guardian-ai-alert', onProactiveAlert);
    return () => {
      mountedRef.current = false;
      liveCallModeRef.current = false;
      window.removeEventListener('tuktak:guardian-ai-alert', onProactiveAlert);
      stopSpeaking();
      stopListening();
    };
  }, [stopListening, stopSpeaking]);

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || null;
  }, []);

  const refreshSnapshot = useCallback(async () => {
    setIsRefreshingSnap(true);
    try {
      const token = await getAuthToken();
      if (!token) return;
      const res = await fetch('/api/support-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: 'guardian', action: 'snapshot' }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && data?.snapshot && mountedRef.current) {
        setSnapshot(data.snapshot);
      }
    } catch {
      // ignore transient snapshot refresh failure
    } finally {
      if (mountedRef.current) setIsRefreshingSnap(false);
    }
  }, [getAuthToken]);

  useEffect(() => {
    void refreshSnapshot();
  }, [refreshSnapshot]);

  const fallbackBrowserSpeak = useCallback((text: string, onDone: () => void) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onDone();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'bn-BD';
      utter.rate = 1.0;
      const voices = window.speechSynthesis.getVoices();
      const bnVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('bn-bd')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('bn'));
      if (bnVoice) utter.voice = bnVoice;
      utter.onend = onDone;
      utter.onerror = onDone;
      window.speechSynthesis.speak(utter);
    } catch {
      onDone();
    }
  }, []);

  const speakText = useCallback(
    async (text: string, preferInstant = false) => {
      const clean = String(text || '').replace(/[*_#`]/g, '').trim();
      if (!clean) return;
      stopSpeaking();
      if (mountedRef.current) setIsSpeaking(true);

      const handleFinish = () => {
        if (!mountedRef.current) return;
        setIsSpeaking(false);
        // In live call mode, automatically listen again after Guardian finishes speaking!
        if (liveCallModeRef.current) {
          setTimeout(() => {
            if (mountedRef.current && liveCallModeRef.current) {
              startListeningRef.current();
            }
          }, 300);
        }
      };

      // Use instant zero-lag browser voice during auto-speak / live call so replies never stall
      if (preferInstant && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        fallbackBrowserSpeak(clean, handleFinish);
        return;
      }

      try {
        const token = await getAuthToken();
        if (token) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const res = await fetch('/api/support-ai', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              mode: 'guardian',
              action: 'tts',
              text: clean.slice(0, 500),
            }),
            signal: controller.signal,
          });
          clearTimeout(timer);
          if (res.ok) {
            const data = await res.json();
            if (data?.success && data?.audioBase64) {
              const audio = new Audio(
                `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`
              );
              audioElRef.current = audio;
              audio.onended = () => {
                audioElRef.current = null;
                handleFinish();
              };
              audio.onerror = () => {
                audioElRef.current = null;
                fallbackBrowserSpeak(clean, handleFinish);
              };
              await audio.play();
              return;
            }
          }
        }
      } catch {
        // Fallback to browser TTS below
      }

      fallbackBrowserSpeak(clean, handleFinish);
    },
    [fallbackBrowserSpeak, getAuthToken, stopSpeaking]
  );

  const runDbDiagnostic = useCallback(async () => {
    if (isDiagnosingDb) return;
    setIsDiagnosingDb(true);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error('লগইন সেশন পাওয়া যায়নি।');
      const res = await fetch('/api/support-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: 'guardian', action: 'diagnose_db' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.diagnostic) {
        throw new Error(data?.error || 'ডাটাবেস ডায়াগনস্টিক চালানো যায়নি।');
      }
      if (data.snapshot && mountedRef.current) {
        setSnapshot(data.snapshot);
      }
      const diag: DbDiagnosticResult = data.diagnostic;
      setMessages((prev) => [
        ...prev,
        {
          id: `db_${Date.now()}`,
          role: 'assistant',
          text: diag.summary,
          urgency: diag.allHealthy ? 'normal' : 'warning',
          dbDiagnostic: diag,
          timestamp: new Date().toISOString(),
        },
      ]);
      if (diag.allHealthy) {
        toast.success('সব ডাটাবেস টেবিল সুস্থ আছে!');
      } else {
        toast.warning(diag.summary);
      }
    } catch (err: any) {
      toast.error(err?.message || 'ডায়াগনস্টিক ব্যর্থ হয়েছে।');
    } finally {
      if (mountedRef.current) setIsDiagnosingDb(false);
    }
  }, [getAuthToken, isDiagnosingDb]);

  const runSyncKyc = useCallback(async () => {
    if (isSyncingKyc) return;
    setIsSyncingKyc(true);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error('লগইন সেশন পাওয়া যায়নি।');
      const res = await fetch('/api/support-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: 'guardian', action: 'sync_kyc' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'KYC সিঙ্ক করা যায়নি।');
      }
      if (data.snapshot && mountedRef.current) {
        setSnapshot(data.snapshot);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `kyc_${Date.now()}`,
          role: 'assistant',
          text: String(data.message || 'KYC সিঙ্ক সম্পন্ন হয়েছে!'),
          urgency: 'normal',
          timestamp: new Date().toISOString(),
        },
      ]);
      toast.success(data.message || 'KYC সিঙ্ক সম্পন্ন!');
    } catch (err: any) {
      toast.error(err?.message || 'KYC সিঙ্ক ব্যর্থ হয়েছে।');
    } finally {
      if (mountedRef.current) setIsSyncingKyc(false);
    }
  }, [getAuthToken, isSyncingKyc]);

  const runTelegramTest = useCallback(async () => {
    if (isTestingTg) return;
    setIsTestingTg(true);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error('লগইন সেশন পাওয়া যায়নি।');
      const res = await fetch('/api/support-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: 'guardian', action: 'test_telegram' }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.snapshot && mountedRef.current) {
        setSnapshot(data.snapshot);
      }
      if (res.ok && data?.success) {
        setMessages((prev) => [
          ...prev,
          {
            id: `tgt_${Date.now()}`,
            role: 'assistant',
            text: String(data.message || '✅ Telegram টেস্ট অ্যালার্ট পাঠানো হয়েছে!'),
            urgency: 'normal',
            telegramTestResult: { ok: true, error: null },
            timestamp: new Date().toISOString(),
          },
        ]);
        toast.success('Telegram-এ টেস্ট অ্যালার্ট পাঠানো হয়েছে!');
      } else {
        const errText = String(data?.error || 'Telegram টেস্ট পাঠানো যায়নি।');
        setMessages((prev) => [
          ...prev,
          {
            id: `tgt_${Date.now()}`,
            role: 'assistant',
            text: `⚠️ ${errText}`,
            urgency: 'warning',
            telegramTestResult: { ok: false, error: errText },
            timestamp: new Date().toISOString(),
          },
        ]);
        toast.error(errText);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Telegram টেস্ট ব্যর্থ হয়েছে।');
    } finally {
      if (mountedRef.current) setIsTestingTg(false);
    }
  }, [getAuthToken, isTestingTg]);

  const sendMessage = useCallback(
    async (rawText: string, viaVoice = false) => {
      const text = rawText.trim();
      if (!text || isSending) return;

      stopSpeaking();
      setInput('');
      setLiveTranscript('');

      const userMsg: GuardianChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text,
        timestamp: new Date().toISOString(),
        viaVoice,
      };
      const nextHistory = [...messages.slice(-7), userMsg];
      setMessages((prev) => [...prev, userMsg]);
      setIsSending(true);

      try {
        const token = await getAuthToken();
        if (!token) {
          throw new Error('লগইন সেশন পাওয়া যায়নি। অনুগ্রহ করে আবার লগইন করুন।');
        }

        const res = await fetch('/api/support-ai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: 'guardian',
            action: 'chat',
            message: text,
            history: nextHistory.map((m) => ({ role: m.role, text: m.text })),
            guardianChecks: checks.map((c) => ({
              label: c.label,
              status: c.status,
              value: c.value,
              detail: c.detail,
            })),
            recentAlerts: alerts
              .filter((a) => {
                const tgOk = checks.some((c) => c.id === 'telegram' && c.status === 'healthy');
                if (tgOk && /telegram|unauthorized/i.test(`${a.title} ${a.message}`)) return false;
                return true;
              })
              .slice(0, 6)
              .map((a) => ({
                severity: a.severity,
                title: a.title,
                message: a.message,
                acknowledged: a.acknowledged,
              })),
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Guardian AI থেকে উত্তর পাওয়া যায়নি।');
        }

        if (data.snapshot && mountedRef.current) {
          setSnapshot(data.snapshot);
        }

        const aiMsg: GuardianChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: String(data.reply || ''),
          spokenSummary: String(data.spokenSummary || data.reply || ''),
          urgency:
            data.urgency === 'critical' || data.urgency === 'warning'
              ? data.urgency
              : 'normal',
          suggestedAction: data.suggestedAction || null,
          offerDbDiagnostic: Boolean(data.offerDbDiagnostic),
          offerTelegramTest: Boolean(data.offerTelegramTest),
          telegramTestResult: data.telegramTestResult || null,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, aiMsg]);

        if (autoSpeak || viaVoice || liveCallModeRef.current) {
          void speakText(aiMsg.spokenSummary || aiMsg.text, true);
        }
      } catch (err: any) {
        const msg = err?.message || 'সংযোগ সমস্যা হয়েছে। আবার চেষ্টা করুন।';
        toast.error(msg);
        setMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            text: `⚠️ ${msg}`,
            urgency: 'warning',
            timestamp: new Date().toISOString(),
          },
        ]);
        setLiveCallMode(false);
      } finally {
        if (mountedRef.current) setIsSending(false);
      }
    },
    [alerts, autoSpeak, checks, getAuthToken, isSending, messages, speakText, stopSpeaking]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const startMediaRecorderFallback = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('এই ব্রাউজারে মাইক্রোফোন সাপোর্ট নেই। লিখে প্রশ্ন করুন।');
      setLiveCallMode(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        try {
          mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        } catch {}
        mediaStreamRef.current = null;
        if (mountedRef.current) setIsListening(false);
        if (chunks.length === 0) return;

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) return;

        setIsTranscribing(true);
        try {
          const base64 = arrayBufferToBase64(await blob.arrayBuffer());
          const token = await getAuthToken();
          if (!token) throw new Error('লগইন সেশন পাওয়া যায়নি।');
          const res = await fetch('/api/support-ai', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              mode: 'guardian',
              action: 'transcribe',
              audioBase64: base64,
              mimeType: blob.type || 'audio/webm',
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.success || !data?.text) {
            throw new Error(data?.error || 'কথা স্পষ্ট বোঝা যায়নি। আবার বলুন।');
          }
          await sendMessageRef.current(String(data.text), true);
        } catch (err: any) {
          toast.error(err?.message || 'ভয়েস বুঝতে সমস্যা হয়েছে।');
          setLiveCallMode(false);
        } finally {
          if (mountedRef.current) setIsTranscribing(false);
        }
      };

      recorder.start();
      setIsListening(true);
      setLiveTranscript('শুনছি... কথা শেষ হলে স্টপ বাটনে চাপুন।');
    } catch {
      toast.error('মাইক্রোফোন পারমিশন দেওয়া হয়নি। ব্রাউজার থেকে Allow করুন।');
      setLiveCallMode(false);
    }
  }, [getAuthToken]);

  const startListening = useCallback(() => {
    stopSpeaking();
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRec) {
      void startMediaRecorderFallback();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'bn-BD';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;

      let finalTranscript = '';

      rec.onstart = () => {
        if (mountedRef.current) {
          setIsListening(true);
          setLiveTranscript('শুনছি... বাংলায় বা Banglish-এ বলুন');
        }
      };

      rec.onresult = (event: any) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalTranscript += piece + ' ';
          } else {
            interim += piece;
          }
        }
        const combined = `${finalTranscript}${interim}`.trim();
        if (mountedRef.current && combined) {
          setLiveTranscript(combined);
        }
      };

      rec.onerror = (event: any) => {
        const errCode = String(event?.error || '');
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          toast.error('মাইক্রোফোন পারমিশন দিন অথবা নিচে লিখে জিজ্ঞাসা করুন।');
          setLiveCallMode(false);
          stopListening();
          return;
        }
        if (errCode === 'network' || errCode === 'audio-capture') {
          stopListening();
          void startMediaRecorderFallback();
          return;
        }
        if (mountedRef.current) {
          setIsListening(false);
          setLiveTranscript('');
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (mountedRef.current) setIsListening(false);
        const text = finalTranscript.trim();
        if (text) {
          setLiveTranscript('');
          void sendMessageRef.current(text, true);
        } else {
          setLiveTranscript('');
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      void startMediaRecorderFallback();
    }
  }, [startMediaRecorderFallback, stopListening, stopSpeaking]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const toggleLiveCall = () => {
    if (liveCallMode) {
      setLiveCallMode(false);
      stopListening();
      stopSpeaking();
    } else {
      setAutoSpeak(true);
      setLiveCallMode(true);
      startListening();
    }
  };

  const toggleMicOnce = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  const handleClear = () => {
    stopSpeaking();
    setMessages([]);
    try {
      localStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {}
  };

  const statusText = isListening
    ? 'আপনার কথা শুনছি...'
    : isTranscribing
      ? 'ভয়েস বুঝতে পারছি...'
      : isSending
        ? 'লাইভ ডাটা চেক করছি...'
        : isSpeaking
          ? 'কথা বলছি...'
          : liveCallMode
            ? 'লাইভ কল চালু আছে'
            : 'লাইভ কথা বলার জন্য প্রস্তুত';

  return (
    <div
      className={cn(
        'flex flex-col bg-slate-950/90 border border-indigo-500/25 overflow-hidden shadow-2xl',
        compact ? 'h-full rounded-none border-0' : 'rounded-3xl min-h-[540px]'
      )}
    >
      {/* Top Voice Presence Header */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-indigo-950/90 via-slate-900/95 to-cyan-950/80 border-b border-white/10 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={cn(
                'relative w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border transition-all',
                isListening
                  ? 'bg-rose-500/25 border-rose-400 text-rose-300 shadow-[0_0_24px_rgba(244,63,94,0.45)] animate-pulse'
                  : isSpeaking
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 shadow-[0_0_24px_rgba(34,211,238,0.45)]'
                    : isSending || isTranscribing
                      ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                      : 'bg-indigo-500/20 border-indigo-400/40 text-indigo-300'
              )}
            >
              {isSending || isTranscribing ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : isListening ? (
                <Mic className="w-6 h-6" />
              ) : isSpeaking ? (
                <Radio className="w-6 h-6 animate-pulse" />
              ) : (
                <Sparkles className="w-6 h-6" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-display font-bold text-white truncate">
                  Guardian Personal AI
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 shrink-0">
                  LIVE
                </span>
              </div>
              <p className="text-xs text-slate-300 truncate">{statusText}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void refreshSnapshot()}
              disabled={isRefreshingSnap}
              className="h-9 w-9 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 flex items-center justify-center transition"
              title="লাইভ তথ্য রিফ্রেশ করুন"
            >
              <RefreshCw className={cn('w-4 h-4', isRefreshingSnap && 'animate-spin')} />
            </button>
            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopSpeaking();
                setAutoSpeak((v) => !v);
              }}
              className={cn(
                'h-9 w-9 rounded-xl border flex items-center justify-center transition',
                autoSpeak
                  ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                  : 'bg-white/5 border-white/10 text-slate-400'
              )}
              title={autoSpeak ? 'ভয়েস উত্তর চালু' : 'ভয়েস উত্তর বন্ধ'}
            >
              {autoSpeak ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                className="h-9 w-9 rounded-xl bg-white/5 hover:bg-red-500/15 border border-white/10 text-slate-400 hover:text-red-300 flex items-center justify-center transition"
                title="চ্যাট পরিষ্কার করুন"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="h-9 w-9 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center transition"
                aria-label="Close Guardian AI"
                title="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Live Data Summary Strip */}
        {snapshot && (
          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
            <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-200 tabular-nums">
              Visitors: <strong className="text-indigo-300">{snapshot.visitors?.todayCombined ?? 0}</strong>/{snapshot.visitors?.totalCombined ?? 0}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-200 tabular-nums">
              Pending: <strong className="text-amber-300">{snapshot.orders?.totalPending ?? 0}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-200 tabular-nums">
              Stuck: <strong className={(snapshot.orders?.stuckOver15m || 0) > 0 ? 'text-red-400' : 'text-emerald-300'}>{snapshot.orders?.stuckOver15m ?? 0}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-200 tabular-nums">
              Online Ops: <strong className="text-cyan-300">{snapshot.operators?.online ?? 0}/{snapshot.operators?.active ?? 0}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-200 tabular-nums">
              KYC: <strong className={(snapshot.kyc?.pendingCount || 0) > 0 ? 'text-amber-300' : 'text-emerald-300'}>{snapshot.kyc?.pendingCount ?? 0}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-200 tabular-nums">
              Today: <strong className="text-emerald-300">{snapshot.orders?.todayCompleted ?? 0}/{snapshot.orders?.todayOrders ?? 0}</strong>
            </span>
            {snapshot.telegram && (
              <span
                className={cn(
                  'px-2.5 py-1 rounded-lg border inline-flex items-center gap-1',
                  snapshot.telegram.healthy
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                )}
              >
                TG: <strong>{snapshot.telegram.healthy ? 'OK' : 'ERR'}</strong>
              </span>
            )}
            {snapshot.dbHealthy === false && (
              <button
                type="button"
                onClick={() => void runDbDiagnostic()}
                disabled={isDiagnosingDb}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 inline-flex items-center gap-1 transition"
              >
                <Wrench className="w-3 h-3" />
                {isDiagnosingDb ? 'চেক হচ্ছে...' : 'DB সমস্যা সমাধান/চেক'}
              </button>
            )}
            {(snapshot.kyc?.stalePendingCount || 0) > 0 && (
              <button
                type="button"
                onClick={() => void runSyncKyc()}
                disabled={isSyncingKyc}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-200 inline-flex items-center gap-1 transition"
              >
                <CheckCircle2 className="w-3 h-3" />
                {isSyncingKyc
                  ? 'সিঙ্ক হচ্ছে...'
                  : `KYC সিঙ্ক (${snapshot.kyc?.stalePendingCount})`}
              </button>
            )}
            {(snapshot.server?.emergencyLockdown || (snapshot.server?.errors5xxLastMin || 0) >= 3) && (
              <span className="px-2.5 py-1 rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 animate-pulse">
                {snapshot.server?.emergencyLockdown ? 'LOCKDOWN ACTIVE' : '5xx SPIKE'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Messages Area */}
      <div
        className={cn(
          'flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3',
          !compact && 'max-h-[380px] min-h-[260px]'
        )}
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-6 space-y-4">
            <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-indigo-500/25 to-cyan-500/25 border border-indigo-400/30 flex items-center justify-center">
              <Mic className="w-7 h-7 text-cyan-300" />
            </div>
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-bold text-white">
                আমাকে সরাসরি জিজ্ঞাসা করুন — লিখে বা মুখে বলে!
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                আমি আপনার অ্যাপের লাইভ অর্ডার, অপারেটর, KYC, ডিসপিউট, ব্যাকআপ ও সিকিউরিটি সব দেখে আপনাকে সাথে সাথে বাংলায় উত্তর দেবো।
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 max-w-lg">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={isSending}
                  onClick={() => void sendMessage(q, false)}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-indigo-500/20 border border-white/10 hover:border-indigo-400/40 text-xs text-slate-200 transition"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((m) => (
              <div
                key={m.id}
                className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}
              >
                <div
                  className={cn(
                    'max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-2',
                    m.role === 'user'
                      ? 'bg-indigo-600 text-white rounded-br-md'
                      : m.urgency === 'critical'
                        ? 'bg-red-500/15 border border-red-500/40 text-red-50 rounded-bl-md'
                        : m.urgency === 'warning'
                          ? 'bg-amber-500/10 border border-amber-500/35 text-amber-50 rounded-bl-md'
                          : 'bg-slate-800/90 border border-white/10 text-slate-100 rounded-bl-md'
                  )}
                >
                  <p className="whitespace-pre-wrap">{m.text}</p>

                  {/* Interactive DB Diagnostic & Fix Card */}
                  {m.dbDiagnostic && (
                    <div className="mt-2 rounded-xl bg-slate-950/90 border border-white/10 p-3 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5 text-cyan-400" />
                          ডাটাবেস ডায়াগনস্টিক রিপোর্ট
                        </span>
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-full text-[10px] font-bold border',
                            m.dbDiagnostic.serviceRoleConfigured
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                              : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                          )}
                        >
                          {m.dbDiagnostic.serviceRoleConfigured ? 'Server Key OK' : 'Service Key Missing'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {m.dbDiagnostic.results.map((r) => (
                          <div
                            key={r.table}
                            className={cn(
                              'px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2',
                              r.ok
                                ? 'bg-emerald-500/5 border-emerald-500/25 text-emerald-200'
                                : 'bg-red-500/10 border-red-500/35 text-red-200'
                            )}
                          >
                            <span className="flex items-center gap-1.5 font-mono text-[11px] truncate">
                              {r.ok ? (
                                <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                              ) : (
                                <AlertTriangle className="w-3 h-3 text-red-400 shrink-0" />
                              )}
                              {r.table}
                            </span>
                            <span className="text-[10px] tabular-nums opacity-80 shrink-0">
                              {r.ok ? `${r.latencyMs}ms${r.rowCount !== null ? ` • ${r.rowCount}` : ''}` : r.errorCode || 'ERR'}
                            </span>
                          </div>
                        ))}
                      </div>
                      {m.dbDiagnostic.results.some((r) => !r.ok && r.errorMessage) && (
                        <div className="space-y-1 text-[11px] text-red-200/90 bg-red-500/10 rounded-lg p-2">
                          {m.dbDiagnostic.results
                            .filter((r) => !r.ok && r.errorMessage)
                            .map((r) => (
                              <p key={r.table}>
                                <strong>{r.table}:</strong> {r.errorMessage}
                              </p>
                            ))}
                        </div>
                      )}
                      <div className="space-y-1 text-[11px] text-slate-200">
                        <p className="font-bold text-amber-200">সমাধানের উপায়:</p>
                        {m.dbDiagnostic.fixSteps.map((step, i) => (
                          <p key={i}>• {step}</p>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => void runDbDiagnostic()}
                          disabled={isDiagnosingDb}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold transition"
                        >
                          <RefreshCw className={cn('w-3 h-3', isDiagnosingDb && 'animate-spin')} />
                          আবার চেক করুন
                        </button>
                        {m.dbDiagnostic.sqlSnippet && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(m.dbDiagnostic!.sqlSnippet!);
                              toast.success('SQL নোট কপি হয়েছে!');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold transition"
                          >
                            <Copy className="w-3 h-3" />
                            SQL কপি
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                    <span className="text-[10px] opacity-60">
                      {m.viaVoice ? '🎤 ' : ''}
                      {new Date(m.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {m.role === 'assistant' && !m.dbDiagnostic && (
                        <button
                          type="button"
                          onClick={() => void speakText(m.spokenSummary || m.text, false)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold transition"
                          title="শুনে নিন"
                        >
                          <Volume2 className="w-3 h-3" />
                          শুনুন
                        </button>
                      )}
                      {m.telegramTestResult?.ok && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          Telegram পাঠানো হয়েছে
                        </span>
                      )}
                      {m.offerTelegramTest && !m.telegramTestResult && (
                        <button
                          type="button"
                          onClick={() => void runTelegramTest()}
                          disabled={isTestingTg}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold transition"
                        >
                          <Send className="w-3 h-3" />
                          {isTestingTg ? 'পাঠানো হচ্ছে...' : 'Telegram টেস্ট পাঠান'}
                        </button>
                      )}
                      {m.offerDbDiagnostic && !m.dbDiagnostic && (
                        <button
                          type="button"
                          onClick={() => void runDbDiagnostic()}
                          disabled={isDiagnosingDb}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold transition"
                        >
                          <Wrench className="w-3 h-3" />
                          {isDiagnosingDb ? 'চেক হচ্ছে...' : 'ডাটাবেস ডায়াগনস্টিক চালান'}
                        </button>
                      )}
                      {m.suggestedAction?.route && (
                        <button
                          type="button"
                          onClick={() => {
                            navigate(m.suggestedAction!.route);
                            onNavigateDone?.();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold transition"
                        >
                          {m.suggestedAction.label}
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {isSending && (
              <div className="flex justify-start">
                <div className="px-4 py-2.5 rounded-2xl bg-slate-800/80 border border-white/10 text-xs text-cyan-200 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  লাইভ তথ্য দেখে উত্তর তৈরি করছি...
                </div>
              </div>
            )}
            <div ref={listEndRef} />
          </>
        )}
      </div>

      {/* Live Voice Transcript Banner */}
      {(isListening || liveTranscript || isSpeaking) && (
        <div className="px-4 py-2 bg-indigo-950/70 border-t border-white/10 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-cyan-200">
            {isListening && <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping shrink-0" />}
            {isSpeaking && <Volume2 className="w-3.5 h-3.5 text-cyan-300 animate-pulse shrink-0" />}
            <span className="truncate">
              {liveTranscript || (isSpeaking ? 'Guardian উত্তর বলছে...' : 'শুনছি...')}
            </span>
          </div>
          {isSpeaking && (
            <button
              type="button"
              onClick={stopSpeaking}
              className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white shrink-0 inline-flex items-center gap-1"
            >
              <Square className="w-2.5 h-2.5 fill-current" /> থামান
            </button>
          )}
        </div>
      )}

      {/* Input & Voice Controls */}
      <div className="p-3 sm:p-4 bg-slate-900/90 border-t border-white/10 space-y-2.5 shrink-0">
        {messages.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {QUICK_QUESTIONS.slice(0, 4).map((q) => (
              <button
                key={q}
                type="button"
                disabled={isSending}
                onClick={() => void sendMessage(q, false)}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-indigo-500/20 border border-white/10 text-[11px] text-slate-300 whitespace-nowrap transition shrink-0"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button
            type="button"
            onClick={toggleLiveCall}
            className={cn(
              'h-11 rounded-2xl px-3.5 font-bold text-xs shrink-0 transition',
              liveCallMode
                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/30 animate-pulse'
                : 'bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white'
            )}
            title="লাইভ কথোপকথন চালু বা বন্ধ করুন"
          >
            {liveCallMode ? (
              <>
                <MicOff className="w-4 h-4 mr-1.5" />
                কল বন্ধ
              </>
            ) : (
              <>
                <Radio className="w-4 h-4 mr-1.5" />
                লাইভ কথা
              </>
            )}
          </Button>

          <button
            type="button"
            onClick={toggleMicOnce}
            disabled={isSending || isTranscribing}
            className={cn(
              'h-11 w-11 rounded-2xl border flex items-center justify-center shrink-0 transition',
              isListening
                ? 'bg-rose-500/25 border-rose-400 text-rose-300'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
            )}
            title="একবার বলে প্রশ্ন করুন"
          >
            {isListening ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input, false);
            }}
            className="flex-1 flex items-center gap-2 min-w-0"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="লিখুন... যেমন: এখন অ্যাপ কেমন চলছে?"
              className="flex-1 h-11 min-w-0 rounded-2xl bg-slate-950/90 border border-white/10 focus:border-indigo-400/60 focus:outline-none px-4 text-sm text-white placeholder:text-slate-500"
            />
            <Button
              type="submit"
              disabled={!input.trim() || isSending}
              size="icon"
              className="h-11 w-11 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white shrink-0"
            >
              <Send className="w-4 h-4" />
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
