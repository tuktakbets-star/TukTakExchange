import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { emitTableChanged } from '../lib/liveBus';
import {
  Send,
  Mic,
  Bot,
  PhoneCall,
  PhoneOff,
  Loader2,
  Image,
  Video as VideoIcon,
  StopCircle,
  Sparkles,
  CheckCircle2,
  UserCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';
import { supabaseService, orderBy, where } from '../lib/supabaseService';
import { getFreshAuthHeaders, getFreshSupabaseAccessToken } from '../lib/authHeaders';
import IssueCardMessage from '../components/IssueCardMessage';
import { toast } from 'sonner';

interface SupportRingInfo {
  id: string;
  userUid: string;
  targetRole: 'operator' | 'admin';
  targetSubAdminName?: string | null;
  serviceCategory: string;
  issueTitle: string;
  issueSummary: string;
  status: 'ringing' | 'accepted' | 'resolved' | 'cancelled';
  answeredByName?: string;
  answeredByRole?: 'admin' | 'sub_admin';
  createdAt: string;
}

const QUICK_PROMPTS = [
  'আমার অর্ডারটি পেন্ডিং হয়ে আছে, কবে কমপ্লিট হবে?',
  'টাকা অ্যাড বা ক্যাশ-ইন কীভাবে করবো?',
  '1 TC রেট ও উইথড্র নিয়ম জানতে চাই',
];

export default function Messages() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [aiThinking, setAiThinking] = useState(false);
  const [ringingBusy, setRingingBusy] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [userRings, setUserRings] = useState<SupportRingInfo[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const fetchUserRings = useCallback(async () => {
    if (!profile?.uid) return;
    try {
      const headers = await getFreshAuthHeaders();
      const res = await fetch('/api/support-ring', { headers });
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json?.rings)) {
        setUserRings(json.rings);
      }
    } catch {}
  }, [profile?.uid]);

  const refreshMessagesNow = useCallback(async () => {
    if (!profile?.uid) return;
    const rows = await supabaseService.getCollection(`chats/${profile.uid}/messages`, [
      orderBy('created_at', 'asc'),
    ]);
    setMessages(rows || []);
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile?.uid) return;

    const unsubMsgs = supabaseService.subscribeToCollection(
      `chats/${profile.uid}/messages`,
      [orderBy('created_at', 'asc')],
      (data) => {
        setMessages(data || []);
        setLoading(false);
        setTimeout(() => {
          if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          }
        }, 80);
      }
    );

    const unsubRings = supabaseService.subscribeToCollection(
      'admin_settings',
      [where('key', '==', 'support_rings')],
      (rows) => {
        const allRings: SupportRingInfo[] = Array.isArray(rows?.[0]?.value?.rings)
          ? rows[0].value.rings
          : [];
        setUserRings(allRings.filter((r) => r.userUid === profile.uid));
      }
    );

    void fetchUserRings();

    return () => {
      unsubMsgs();
      unsubRings();
    };
  }, [profile?.uid, fetchUserRings]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, aiThinking]);

  const activeRing = useMemo(() => {
    return (
      userRings.find((r) => r.status === 'ringing' || r.status === 'accepted') || null
    );
  }, [userRings]);

  const isHumanConnected = activeRing?.status === 'accepted';
  const isRingingNow = activeRing?.status === 'ringing';

  const ensureParentChatAndSaveMessage = async (
    msgText: string,
    mediaData?: { type: 'image' | 'video' | 'voice'; url: string }
  ) => {
    if (!profile?.uid) return;

    await supabaseService.setDocument('chats', profile.uid, {
      lastMessage: msgText,
      lastMessageAt: new Date().toISOString(),
      unreadCount: 1,
      userName: profile.displayName || 'User',
      userEmail: profile.email || '',
      uid: profile.uid,
      updatedAt: new Date().toISOString(),
    });

    const payload: any = {
      chat_id: profile.uid,
      sender_id: profile.uid,
      sender_name: profile.displayName || 'User',
      sender_role: 'user',
      created_at: new Date().toISOString(),
      type: mediaData ? mediaData.type : 'text',
      text: msgText,
      ...(mediaData ? { url: mediaData.url } : {}),
    };

    await supabaseService.addDocument(`chats/${profile.uid}/messages`, payload);
  };

  const askSupportAi = async (userText: string) => {
    if (!profile?.uid) return;
    setAiThinking(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 36_000);
    try {
      const accessToken = await getFreshSupabaseAccessToken();
      const headers = await getFreshAuthHeaders(undefined, accessToken);

      const history = messages.slice(-6).map((m) => ({
        senderRole: m.senderRole || m.sender_role || 'user',
        text: m.type === 'issue_card' ? '' : m.text || '',
      }));

      const res = await fetch('/api/support-ai', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          message: userText,
          history,
          ...(accessToken ? { accessToken } : {}),
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setAiThinking(false);
        toast.error(
          res.status === 401
            ? 'সেশন মেয়াদ শেষ হয়েছে, অনুগ্রহ করে পেজ রিলোড বা পুনরায় লগইন করুন'
            : json?.error || 'AI সহকারী সাময়িকভাবে ব্যস্ত আছে',
          { duration: 6000 }
        );
      } else if (json.ring) {
        setUserRings((prev) => [json.ring, ...prev.filter((r) => r.id !== json.ring.id)]);
        toast.info(
          json.ring.targetRole === 'operator'
            ? 'সাব-এজেন্টকে রিং পাঠানো হয়েছে!'
            : 'অ্যাডমিন এজেন্টকে রিং পাঠানো হয়েছে!'
        );
      }
      emitTableChanged('messages');
      if (json?.ring) {
        emitTableChanged('admin_settings');
      }
      await refreshMessagesNow();
      await fetchUserRings();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        toast.error('উত্তর আসতে দেরি হচ্ছে, অনুগ্রহ করে আবার চেষ্টা করুন');
      } else {
        toast.error(err?.message || 'সাপোর্ট সংযোগে সমস্যা হয়েছে');
      }
    } finally {
      clearTimeout(timeoutId);
      setAiThinking(false);
    }
  };

  const handleSendMessage = async (
    e?: React.FormEvent,
    mediaData?: { type: 'image' | 'video' | 'voice'; url: string },
    overrideText?: string
  ) => {
    e?.preventDefault();
    if (aiThinking) return;
    const rawText = overrideText ?? message;
    if (!rawText.trim() && !mediaData) return;
    if (!profile?.uid) return;

    const msgText = mediaData
      ? mediaData.type === 'image'
        ? 'Sent a photo'
        : mediaData.type === 'video'
        ? 'Sent a video'
        : 'Sent a voice message'
      : rawText.trim();

    if (!overrideText) setMessage('');

    try {
      await ensureParentChatAndSaveMessage(msgText, mediaData);
      await refreshMessagesNow();

      // If no live human agent is currently connected and this is a text message, TukTak AI handles & escalates automatically when needed
      if (!mediaData && !isHumanConnected) {
        await askSupportAi(msgText);
      }
    } catch (error) {
      console.error('Error sending message:', error);
      toast.error('Failed to send message');
      setAiThinking(false);
    }
  };

  const handleRingAction = async (action: 'cancel' | 'resolve') => {
    if (!activeRing) return;
    setRingingBusy(true);
    try {
      const accessToken = await getFreshSupabaseAccessToken();
      const headers = await getFreshAuthHeaders(undefined, accessToken);
      const res = await fetch('/api/support-ring', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action,
          ringId: activeRing.id,
          ...(accessToken ? { accessToken } : {}),
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        if (action === 'resolve') {
          toast.success('সেশন সম্পন্ন হয়েছে — এখন আবার AI সহায়তা চালু');
        } else {
          toast.info('রিং বাতিল করা হয়েছে');
        }
        await fetchUserRings();
        await refreshMessagesNow();
      }
    } catch {
      toast.error('অ্যাকশন সম্পন্ন করা যায়নি');
    } finally {
      setRingingBusy(false);
    }
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'image' | 'video') => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const base64 = await supabaseService.uploadFile(file);
      await handleSendMessage(undefined, { type, url: base64 });
      toast.success(`${type} sent!`);
    } catch {
      toast.error(`Failed to send ${type}`);
    } finally {
      setIsUploading(false);
    }
  };

  const startRecording = () => {
    setIsRecording(true);
    toast.info('Recording voice...');
  };

  const stopRecording = () => {
    setIsRecording(false);
    toast.success('Voice message sent!');
    void handleSendMessage(undefined, { type: 'voice', url: 'voice-simulation-url' });
  };

  return (
    <div className="h-[calc(100vh-132px)] min-h-[520px] flex flex-col bg-slate-950 rounded-3xl border border-white/10 overflow-hidden shadow-2xl">
      {/* Compact Single-Line Mobile-Safe Header (No extra manual ring buttons) */}
      <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-white/10 bg-slate-900/80 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center shrink-0 shadow-lg shadow-blue-600/20">
            {isHumanConnected ? (
              <UserCheck className="w-5 h-5 text-white" />
            ) : (
              <Bot className="w-5 h-5 text-white" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display font-bold text-sm sm:text-base text-white truncate leading-tight">
              {isHumanConnected
                ? `${activeRing?.answeredByName || 'সাপোর্ট এজেন্ট'}`
                : 'TukTak AI সাপোর্ট'}
            </h2>
            <p className="text-[11px] sm:text-xs font-medium truncate mt-0.5 text-emerald-400">
              {isHumanConnected
                ? 'এজেন্ট চ্যাটে যুক্ত আছেন'
                : isRingingNow
                ? activeRing?.targetRole === 'operator'
                  ? 'সাব-এজেন্টকে রিং করা হচ্ছে...'
                  : 'অ্যাডমিন এজেন্টকে রিং করা হচ্ছে...'
                : 'সমস্যা লিখুন — AI সাথে সাথে সমাধান বা এজেন্টে যুক্ত করবে'}
            </p>
          </div>
        </div>

        {isHumanConnected && (
          <Button
            type="button"
            size="sm"
            disabled={ringingBusy}
            onClick={() => handleRingAction('resolve')}
            className="h-9 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-xs font-semibold whitespace-nowrap gap-1.5 shrink-0"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>সমাধান হয়েছে</span>
          </Button>
        )}
      </div>

      {/* Live Ringing Status Banner (appears only when AI escalates & rings an agent) */}
      {isRingingNow && activeRing && (
        <div className="px-4 py-3 sm:px-6 bg-amber-500/10 border-b border-amber-500/25 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 flex items-center justify-center shrink-0 animate-pulse">
              <PhoneCall className="w-4 h-4 text-amber-400" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-300 truncate">
                {activeRing.targetRole === 'operator'
                  ? 'সাব-এজেন্ট (অপারেটর)-কে রিং করা হচ্ছে...'
                  : 'অ্যাডমিন এজেন্টকে রিং করা হচ্ছে...'}
              </p>
              <p className="text-[11px] text-slate-300 truncate">
                সংযুক্ত সমস্যা: {activeRing.issueTitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={ringingBusy}
              onClick={() => handleRingAction('cancel')}
              className="h-8 px-2.5 rounded-lg text-rose-300 hover:bg-rose-500/15 text-[11px] font-semibold gap-1"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>বাতিল</span>
            </Button>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 scroll-smooth"
      >
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-5 py-6">
            <div className="w-16 h-16 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center">
              <Sparkles className="w-8 h-8 text-blue-400" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-display font-bold text-lg text-white">
                TukTak AI সহায়তা কেন্দ্র
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                অ্যাপের যেকোনো ছোট সমস্যা বা তথ্য জানতে মেসেজ লিখুন। AI সমাধান করতে না পারলে আপনার সমস্যাটি সংযুক্ত করে প্রয়োজনীয় এজেন্ট বা সাব-এজেন্টকে রিং করে দেবে।
              </p>
            </div>
            <div className="w-full grid grid-cols-1 gap-2">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void handleSendMessage(undefined, undefined, q)}
                  className="text-left px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const role = msg.senderRole || msg.sender_role || 'user';
            const isUser = role === 'user';
            const isAi = role === 'ai';
            const isSystem = role === 'system';

            if (msg.type === 'issue_card') {
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex justify-center py-1"
                >
                  <IssueCardMessage rawText={msg.text} />
                </motion.div>
              );
            }

            if (isSystem) {
              return (
                <div key={msg.id} className="flex justify-center py-1">
                  <div className="px-3.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-[11px] text-slate-300 text-center max-w-md">
                    {msg.text}
                  </div>
                </div>
              );
            }

            const timeObj = msg.createdAt?.toDate
              ? msg.createdAt.toDate()
              : msg.createdAt
              ? new Date(msg.createdAt)
              : null;

            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] sm:max-w-[75%] space-y-1 ${
                    isUser ? 'items-end' : 'items-start'
                  } flex flex-col`}
                >
                  {!isUser && (
                    <span className="text-[11px] font-semibold text-slate-400 px-1 flex items-center gap-1.5">
                      {isAi ? (
                        <>
                          <Bot className="w-3 h-3 text-cyan-400" />
                          <span className="text-cyan-400">TukTak AI</span>
                        </>
                      ) : role === 'sub_admin' ? (
                        <span className="text-amber-400">{msg.senderName || 'Sub-Agent'}</span>
                      ) : (
                        <span className="text-emerald-400">{msg.senderName || 'Admin Agent'}</span>
                      )}
                    </span>
                  )}

                  <div
                    className={`px-4 py-3 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                      isUser
                        ? 'bg-blue-600 text-white rounded-tr-sm shadow-lg shadow-blue-600/20'
                        : isAi
                        ? 'bg-slate-900 border border-cyan-500/25 text-slate-100 rounded-tl-sm'
                        : 'bg-emerald-950/70 border border-emerald-500/30 text-slate-100 rounded-tl-sm'
                    }`}
                  >
                    {msg.type === 'image' ? (
                      <img
                        src={msg.url}
                        alt="Shared attachment"
                        className="max-w-full rounded-lg"
                        referrerPolicy="no-referrer"
                      />
                    ) : msg.type === 'video' ? (
                      <video src={msg.url} controls className="max-w-full rounded-lg" />
                    ) : msg.type === 'voice' ? (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <Mic className="w-4 h-4" />
                          <span className="text-xs font-semibold">Voice Message</span>
                        </div>
                        <audio src={msg.url} controls className="h-8 w-48 brightness-90 contrast-125" />
                      </div>
                    ) : (
                      String(msg.text || '')
                        .split(/(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])/g)
                        .map((part, idx) =>
                          /^https?:\/\//i.test(part) ? (
                            <a
                              key={idx}
                              href={part}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline font-medium text-cyan-300 hover:text-cyan-200 break-all"
                            >
                              {part}
                            </a>
                          ) : (
                            <React.Fragment key={idx}>{part}</React.Fragment>
                          )
                        )
                    )}
                  </div>

                  <p className="text-[10px] text-slate-500 px-1 tabular-nums">
                    {timeObj && !isNaN(timeObj.getTime())
                      ? timeObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      : 'Just now'}
                  </p>
                </div>
              </motion.div>
            );
          })
        )}

        <AnimatePresence>
          {aiThinking && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex justify-start"
            >
              <div className="px-4 py-3 rounded-2xl rounded-tl-sm bg-slate-900 border border-cyan-500/25 text-xs text-cyan-300 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>TukTak AI উত্তর প্রস্তুত করছে...</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Input Area */}
      <div className="p-3.5 sm:p-5 bg-slate-900/70 border-t border-white/10 shrink-0">
        {isHumanConnected && (
          <div className="mb-2.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-2 text-[11px] text-emerald-300">
            <span className="truncate">লাইভ এজেন্ট যুক্ত আছেন — আবার TukTak AI চালু করতে “সমাধান হয়েছে” চাপুন।</span>
            <button
              type="button"
              disabled={ringingBusy}
              onClick={() => handleRingAction('resolve')}
              className="font-semibold underline shrink-0 hover:text-emerald-200"
            >
              AI চালু করুন
            </button>
          </div>
        )}
        <form onSubmit={(e) => handleSendMessage(e)} className="flex flex-col gap-2.5">
          <div className="flex items-center gap-1">
            <input
              type="file"
              ref={mediaInputRef}
              accept="image/*"
              className="hidden"
              onChange={(e) => handleMediaUpload(e, 'image')}
            />
            <input
              type="file"
              ref={videoInputRef}
              accept="video/*"
              className="hidden"
              onChange={(e) => handleMediaUpload(e, 'video')}
            />

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => mediaInputRef.current?.click()}
              className="text-slate-400 hover:text-white h-8 px-2.5 text-xs gap-1.5"
            >
              <Image className="w-3.5 h-3.5" />
              <span>{t('send_photo')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => videoInputRef.current?.click()}
              className="text-slate-400 hover:text-white h-8 px-2.5 text-xs gap-1.5"
            >
              <VideoIcon className="w-3.5 h-3.5" />
              <span>{t('send_video')}</span>
            </Button>
          </div>

          <div className="flex items-center gap-2.5">
            {isRecording ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={stopRecording}
                className="rounded-full flex gap-1.5 animate-pulse h-11 px-3 shrink-0"
              >
                <StopCircle className="w-4 h-4" />
                <span>{t('stop')}</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={startRecording}
                className="text-slate-400 hover:text-white rounded-full shrink-0 h-11 w-11"
              >
                <Mic className="w-5 h-5" />
              </Button>
            )}

            <div className="relative flex-1">
              <Input
                placeholder={
                  isHumanConnected
                    ? 'এজেন্টকে বার্তা লিখুন...'
                    : 'আপনার সমস্যা বা প্রশ্ন লিখুন...'
                }
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="bg-slate-950 border-white/10 h-11 rounded-full pl-4 pr-12 text-white text-sm focus:ring-blue-500/40"
              />
              <Button
                type="submit"
                size="icon"
                disabled={!message.trim() || isUploading || aiThinking}
                className="absolute right-1 top-1 h-9 w-9 bg-blue-600 hover:bg-blue-500 rounded-full transition-all disabled:opacity-40 disabled:bg-slate-800"
              >
                {isUploading || aiThinking ? (
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                ) : (
                  <Send className="w-4 h-4 text-white" />
                )}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
