import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Send,
  Paperclip,
  ShieldAlert,
  MessageSquare,
  Loader2,
  Bot,
  PhoneCall,
  CheckCircle2,
  ArrowUpRight,
  User,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { supabaseService, where, orderBy } from '../../lib/supabaseService';
import { toast } from 'sonner';
import IssueCardMessage from '../../components/IssueCardMessage';

export default function OperatorMessages() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const targetUidParam = searchParams.get('uid');

  const operatorSession = JSON.parse(sessionStorage.getItem('operator_session') || '{}');
  const adminChatId = operatorSession.id ? `sa_${operatorSession.id}` : null;
  const operatorName = operatorSession.fullName || operatorSession.username || 'Operator';

  const [rings, setRings] = useState<any[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(targetUidParam || adminChatId);
  const [newMessage, setNewMessage] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [ringBusy, setRingBusy] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  const getOperatorHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (operatorSession?.id && operatorSession?.username) {
      headers['X-Operator-Id'] = String(operatorSession.id);
      headers['X-Operator-Username'] = String(operatorSession.username);
    }
    return headers;
  }, [operatorSession?.id, operatorSession?.username]);

  // Keep URL ?uid= synced
  useEffect(() => {
    if (targetUidParam && targetUidParam !== activeConvId) {
      setActiveConvId(targetUidParam);
    }
  }, [targetUidParam]);

  // Subscribe to support rings so operator sees assigned/accepted user support threads
  useEffect(() => {
    if (!operatorSession?.id) return;

    const unsubRings = supabaseService.subscribeToCollection(
      'admin_settings',
      [where('key', '==', 'support_rings')],
      (rows) => {
        const list = Array.isArray(rows?.[0]?.value?.rings) ? rows[0].value.rings : [];
        setRings(list);
      }
    );

    const fetchInitial = async () => {
      try {
        const res = await fetch('/api/support-ring', { headers: getOperatorHeaders() });
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json?.rings)) setRings(json.rings);
        }
      } catch {}
    };
    void fetchInitial();

    return () => unsubRings();
  }, [operatorSession?.id, getOperatorHeaders]);

  const userConversations = useMemo(() => {
    const allowed: string[] = Array.isArray(operatorSession?.allowedServices)
      ? operatorSession.allowedServices
      : [];
    const byUid = new Map<string, any>();

    rings.forEach((r) => {
      const relevant =
        r.answeredById === String(operatorSession.id) ||
        (r.targetRole === 'operator' &&
          (!r.targetSubAdminId || String(r.targetSubAdminId) === String(operatorSession.id)) &&
          (!allowed.length || !r.serviceCategory || r.serviceCategory === 'general' || allowed.includes(r.serviceCategory)));
      if (!relevant) return;
      if (!byUid.has(r.userUid)) {
        byUid.set(r.userUid, r);
      }
    });

    return Array.from(byUid.values());
  }, [rings, operatorSession?.id, operatorSession?.allowedServices]);

  useEffect(() => {
    if (!activeConvId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsub = supabaseService.subscribeToCollection(
      `chats/${activeConvId}/messages`,
      [orderBy('created_at', 'asc')],
      (data) => {
        setMessages(data || []);
        setLoading(false);
        setTimeout(() => {
          chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 80);
      }
    );

    return () => unsub();
  }, [activeConvId]);

  const activeUserRing = useMemo(() => {
    if (!activeConvId || activeConvId === adminChatId) return null;
    return (
      rings.find(
        (r) => r.userUid === activeConvId && (r.status === 'ringing' || r.status === 'accepted')
      ) ||
      rings.find((r) => r.userUid === activeConvId) ||
      null
    );
  }, [rings, activeConvId, adminChatId]);

  const isAdminChat = activeConvId === adminChatId;

  const handleRingAction = async (action: 'accept' | 'escalate_to_admin' | 'resolve') => {
    if (!activeUserRing) return;
    setRingBusy(true);
    try {
      const res = await fetch('/api/support-ring', {
        method: 'POST',
        headers: getOperatorHeaders(),
        body: JSON.stringify({ action, ringId: activeUserRing.id }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        if (action === 'accept') toast.success('রিং রিসিভ করে চ্যাটে যুক্ত হয়েছেন');
        else if (action === 'escalate_to_admin') toast.success('অ্যাডমিনের কাছে ট্রান্সফার করা হয়েছে');
        else toast.success('সাপোর্ট সেশন সম্পন্ন হয়েছে');
      } else {
        toast.error(json?.error || 'Action failed');
      }
    } catch {
      toast.error('Network error');
    } finally {
      setRingBusy(false);
    }
  };

  const handleSendMessage = async (
    e?: React.FormEvent,
    mediaData?: { type: 'image' | 'video' | 'voice'; url: string }
  ) => {
    e?.preventDefault();
    if ((!newMessage.trim() && !mediaData) || !activeConvId || !adminChatId) return;

    const msgText = newMessage.trim();
    setNewMessage('');

    try {
      const payload: any = {
        sender_id: String(operatorSession.id),
        sender_name: operatorName,
        sender_role: 'sub_admin',
        created_at: new Date().toISOString(),
        type: mediaData ? mediaData.type : 'text',
      };

      if (mediaData) {
        payload.url = mediaData.url;
        payload.text =
          mediaData.type === 'image'
            ? 'Sent a photo'
            : mediaData.type === 'video'
            ? 'Sent a video'
            : 'Sent a voice message';
      } else {
        payload.text = msgText;
      }

      if (isAdminChat) {
        await supabaseService.setDocument('chats', activeConvId, {
          lastMessage: payload.text,
          lastMessageAt: new Date().toISOString(),
          unreadCount: 1,
          userName: operatorName,
          userRole: 'sub_admin',
          uid: activeConvId,
          updatedAt: new Date().toISOString(),
        });
      } else {
        await supabaseService.setDocument('chats', activeConvId, {
          lastMessage: payload.text,
          lastMessageAt: new Date().toISOString(),
          unreadCount: 0,
          userName: activeUserRing?.userName || 'User',
          userEmail: activeUserRing?.userEmail || '',
          uid: activeConvId,
          updatedAt: new Date().toISOString(),
        });
      }

      await supabaseService.addDocument(`chats/${activeConvId}/messages`, payload);
    } catch (error) {
      console.error('Error sending message:', error);
      toast.error('Failed to send message');
    }
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isVideo = file.type.startsWith('video/');
    setIsUploading(true);
    try {
      const base64 = await supabaseService.uploadFile(file);
      await handleSendMessage(undefined, { type: isVideo ? 'video' : 'image', url: base64 });
      toast.success('Media sent!');
    } catch {
      toast.error('Failed to send media');
    } finally {
      setIsUploading(false);
    }
  };

  if (!adminChatId) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-12 text-center text-slate-500">
        <ShieldAlert className="w-16 h-16 mb-4 opacity-20" />
        <h2 className="text-xl font-bold">Session Error</h2>
        <p>Please log in as an operator.</p>
        <Button onClick={() => navigate('/secure-operator-portal-742')} className="mt-4">
          Go to Login
        </Button>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-11rem)] flex flex-col lg:flex-row gap-4">
      {/* Left Conversation List */}
      <div className="w-full lg:w-80 bg-[#161b22] border border-white/5 rounded-3xl flex flex-col overflow-hidden shrink-0 max-h-56 lg:max-h-full">
        <div className="p-4 border-b border-white/5">
          <h3 className="font-bold text-sm text-white">Support Inbox</h3>
          <p className="text-[11px] text-slate-400">Admin & Escalated User Chats</p>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          <button
            type="button"
            onClick={() => {
              setActiveConvId(adminChatId);
              setSearchParams({});
            }}
            className={cn(
              'w-full flex items-center gap-3 p-3 rounded-2xl text-left transition-colors',
              isAdminChat ? 'bg-blue-600 text-white' : 'hover:bg-white/5 text-slate-300'
            )}
          >
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-blue-300" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold truncate">Admin Support</p>
              <p className={cn('text-[11px] truncate', isAdminChat ? 'text-blue-100' : 'text-slate-500')}>
                Direct line to Main Admin
              </p>
            </div>
          </button>

          {userConversations.length > 0 && (
            <div className="pt-2 pb-1 px-2 text-[11px] font-semibold text-slate-500">
              Escalated Users ({userConversations.length})
            </div>
          )}

          {userConversations.map((conv) => {
            const selected = activeConvId === conv.userUid;
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => {
                  setActiveConvId(conv.userUid);
                  setSearchParams({ uid: conv.userUid });
                }}
                className={cn(
                  'w-full flex items-center gap-3 p-3 rounded-2xl text-left transition-colors',
                  selected ? 'bg-emerald-600 text-white' : 'hover:bg-white/5 text-slate-300'
                )}
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
                  <User className="w-5 h-5 text-emerald-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold truncate">{conv.userName || 'User'}</p>
                    {conv.status === 'ringing' && (
                      <span className="text-[10px] font-bold text-amber-300 animate-pulse shrink-0">
                        RING
                      </span>
                    )}
                  </div>
                  <p className={cn('text-[11px] truncate', selected ? 'text-emerald-100' : 'text-slate-500')}>
                    {conv.issueTitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Chat Panel */}
      <div className="flex-1 flex flex-col bg-[#161b22] border border-white/5 rounded-3xl overflow-hidden shadow-2xl min-h-0">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-white/5 flex flex-wrap items-center justify-between gap-3 bg-slate-900/50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400 font-bold shrink-0">
              {isAdminChat ? 'AD' : (activeUserRing?.userName || 'U').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-base text-white truncate">
                {isAdminChat ? 'Admin Support' : activeUserRing?.userName || 'User Support'}
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                {isAdminChat
                  ? 'Connected to Admin'
                  : activeUserRing
                  ? `${activeUserRing.serviceCategory} · ${activeUserRing.status}`
                  : 'Escalated Support Thread'}
              </p>
            </div>
          </div>

          {!isAdminChat && activeUserRing && (
            <div className="flex items-center gap-2 shrink-0">
              {activeUserRing.status === 'ringing' && (
                <Button
                  size="sm"
                  disabled={ringBusy}
                  onClick={() => handleRingAction('accept')}
                  className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold gap-1.5"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>রিসিভ করুন</span>
                </Button>
              )}
              {(activeUserRing.status === 'ringing' || activeUserRing.status === 'accepted') && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={ringBusy}
                    onClick={() => handleRingAction('escalate_to_admin')}
                    className="h-9 px-3 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-semibold gap-1"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Admin</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={ringBusy}
                    onClick={() => handleRingAction('resolve')}
                    className="h-9 px-3 rounded-xl border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-semibold gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Resolve</span>
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 custom-scrollbar bg-[#0d1117]/30">
          {loading ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-8">
              <MessageSquare className="w-12 h-12 text-slate-700 mb-4" />
              <h3 className="text-base font-bold text-slate-400">No messages yet</h3>
              <p className="text-xs text-slate-500">
                {isAdminChat
                  ? 'Send a message to the administrator for assistance.'
                  : 'Escalated user messages and attached problem cards appear here.'}
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const role = msg.senderRole || msg.sender_role || 'user';
              const isMe = role === 'sub_admin' && String(msg.senderId || msg.sender_id) === String(operatorSession.id);
              const isSystem = role === 'system';
              const isAi = role === 'ai';

              if (msg.type === 'issue_card') {
                return (
                  <div key={msg.id} className="flex justify-center py-1">
                    <IssueCardMessage rawText={msg.text} showCustomerMeta />
                  </div>
                );
              }

              if (isSystem) {
                return (
                  <div key={msg.id} className="flex justify-center py-1">
                    <div className="px-3.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-[11px] text-slate-300 text-center">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              const date = msg.createdAt?.toDate
                ? msg.createdAt.toDate()
                : msg.createdAt
                ? new Date(msg.createdAt)
                : new Date();

              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn(
                    'flex flex-col max-w-[80%]',
                    isMe ? 'ml-auto items-end' : 'mr-auto items-start'
                  )}
                >
                  {!isMe && (
                    <span className="text-[11px] font-semibold text-slate-400 px-1 mb-1 flex items-center gap-1.5">
                      {isAi ? (
                        <>
                          <Bot className="w-3 h-3 text-cyan-400" />
                          <span className="text-cyan-400">TukTak AI</span>
                        </>
                      ) : role === 'admin' ? (
                        <span className="text-red-400">Admin</span>
                      ) : (
                        <span>{msg.senderName || 'User'}</span>
                      )}
                    </span>
                  )}

                  <div
                    className={cn(
                      'p-3.5 rounded-2xl text-sm font-medium leading-relaxed shadow-lg whitespace-pre-wrap',
                      isMe
                        ? 'bg-gradient-to-br from-blue-600 to-blue-500 text-white rounded-br-sm'
                        : isAi
                        ? 'bg-slate-900 border border-cyan-500/25 text-slate-200 rounded-bl-sm'
                        : 'bg-white/5 border border-white/10 text-slate-200 rounded-bl-sm'
                    )}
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
                      <audio src={msg.url} controls className="h-8 w-48 brightness-90 contrast-125" />
                    ) : (
                      msg.text
                    )}
                  </div>
                  <span className="text-[10px] font-medium text-slate-500 mt-1 px-1 tabular-nums">
                    {isMe ? 'You' : msg.senderName || role} ·{' '}
                    {date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </motion.div>
              );
            })
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Input */}
        <div className="p-4 sm:p-5 bg-[#161b22] border-t border-white/5 shrink-0">
          <div className="flex items-center gap-2 mb-2">
            <input
              type="file"
              ref={mediaInputRef}
              accept="image/*,video/*"
              className="hidden"
              onChange={handleMediaUpload}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => mediaInputRef.current?.click()}
              className="text-xs font-semibold text-slate-400 hover:text-white flex gap-1.5 h-8"
            >
              <Paperclip className="w-3.5 h-3.5" /> Media
            </Button>
          </div>
          <form onSubmit={(e) => handleSendMessage(e)} className="relative flex items-center gap-3">
            <div className="relative flex-1">
              <Input
                placeholder={isAdminChat ? 'Type message to admin...' : 'ব্যবহারকারীকে উত্তর দিন...'}
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                className="h-12 bg-white/5 border-white/10 pl-4 pr-14 rounded-2xl text-sm font-medium focus:ring-blue-500 transition-all"
              />
              <button
                type="submit"
                disabled={!newMessage.trim() || isUploading}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 bg-blue-600 hover:bg-blue-500 text-white rounded-xl flex items-center justify-center transition-all shadow-lg disabled:opacity-50"
              >
                {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
