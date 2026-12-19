import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabaseService, serverTimestamp, orderBy, where } from '../../lib/supabaseService';
import { getFreshAuthHeaders } from '../../lib/authHeaders';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import {
  MessageSquare,
  Search,
  Send,
  CheckCheck,
  Mic,
  Image,
  Video as VideoIcon,
  StopCircle,
  Loader2,
  Bot,
  PhoneCall,
  CheckCircle2,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { motion } from 'framer-motion';
import IssueCardMessage from '../../components/IssueCardMessage';

export default function AdminMessages() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const targetUidParam = searchParams.get('uid');

  const [users, setUsers] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [supportRings, setSupportRings] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [ringBusy, setRingBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    return getFreshAuthHeaders();
  }, []);

  useEffect(() => {
    const unsubChats = supabaseService.subscribeToCollection(
      'chats',
      [orderBy('last_message_at', 'desc')],
      (data) => {
        let chatList = data || [];
        if (profile?.role === 'sub_admin') {
          chatList = chatList.filter((chat) => chat.uid === profile.uid);
        }
        setUsers(chatList);
      }
    );

    const unsubRings = supabaseService.subscribeToCollection(
      'admin_settings',
      [where('key', '==', 'support_rings')],
      (rows) => {
        const list = Array.isArray(rows?.[0]?.value?.rings) ? rows[0].value.rings : [];
        setSupportRings(list);
      }
    );

    return () => {
      unsubChats();
      unsubRings();
    };
  }, [profile?.role, profile?.uid]);

  // Auto-select from URL ?uid= or sub_admin default
  useEffect(() => {
    if (targetUidParam) {
      const found = users.find((u) => u.uid === targetUidParam || u.id === targetUidParam);
      if (found) {
        setSelectedUser(found);
      } else {
        const ringMatch = supportRings.find((r) => r.userUid === targetUidParam);
        if (ringMatch) {
          setSelectedUser({
            id: ringMatch.userUid,
            uid: ringMatch.userUid,
            userName: ringMatch.userName || 'User',
            userEmail: ringMatch.userEmail || '',
          });
        }
      }
    } else if (profile?.role === 'sub_admin' && users.length > 0 && !selectedUser) {
      setSelectedUser(users[0]);
    }
  }, [targetUidParam, users, supportRings, profile?.role, selectedUser]);

  useEffect(() => {
    if (!selectedUser?.uid) {
      setMessages([]);
      return;
    }

    const unsub = supabaseService.subscribeToCollection(
      `chats/${selectedUser.uid}/messages`,
      [orderBy('created_at', 'asc')],
      (data) => {
        setMessages(data || []);
      }
    );

    // Clear unread count when admin opens the chat
    if ((selectedUser.unreadCount || 0) > 0) {
      void supabaseService.updateDocument('chats', selectedUser.uid, { unread_count: 0 });
    }

    return () => unsub();
  }, [selectedUser?.uid]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, selectedUser]);

  const activeUserRing = useMemo(() => {
    if (!selectedUser?.uid) return null;
    return (
      supportRings.find(
        (r) => r.userUid === selectedUser.uid && (r.status === 'ringing' || r.status === 'accepted')
      ) || null
    );
  }, [supportRings, selectedUser?.uid]);

  const handleRingAction = async (action: 'accept' | 'resolve') => {
    if (!activeUserRing) return;
    setRingBusy(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/support-ring', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action, ringId: activeUserRing.id }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(action === 'accept' ? 'রিং রিসিভ করা হয়েছে' : 'সাপোর্ট সেশন সম্পন্ন হয়েছে');
      } else {
        toast.error(json?.error || 'Failed');
      }
    } catch {
      toast.error('Operation failed');
    } finally {
      setRingBusy(false);
    }
  };

  const handleSendMessage = async (
    e?: React.FormEvent,
    mediaData?: { type: 'image' | 'video' | 'voice'; url: string }
  ) => {
    e?.preventDefault();
    if ((!newMessage.trim() && !mediaData) || !selectedUser?.uid) return;

    const msgText = newMessage.trim();
    setNewMessage('');

    try {
      const payload: any = {
        sender_id: profile?.uid,
        sender_name: profile?.displayName || 'Admin',
        sender_role: 'admin',
        created_at: serverTimestamp(),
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

      await supabaseService.addDocument(`chats/${selectedUser.uid}/messages`, payload);

      await supabaseService.setDocument('chats', selectedUser.uid, {
        uid: selectedUser.uid,
        userName: selectedUser.userName || selectedUser.user_name || 'User',
        userEmail: selectedUser.userEmail || selectedUser.user_email || '',
        last_message: payload.text,
        last_message_at: serverTimestamp(),
        unread_count: 0,
        updated_at: serverTimestamp(),
      });
    } catch (error) {
      console.error(error);
      toast.error(t('operation_failed'));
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

  const filteredUsers = users.filter(
    (u) =>
      (u.userName || u.user_name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (u.userEmail || u.user_email || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="h-[calc(100vh-11rem)] flex flex-col lg:flex-row gap-4 lg:gap-6">
      {/* Sidebar - User List */}
      <Card className="w-full lg:w-96 h-64 lg:h-full glass-dark border-white/5 rounded-3xl flex flex-col overflow-hidden shrink-0">
        <div className="p-5 border-b border-white/5">
          <h3 className="text-lg font-display font-bold mb-3">{t('messages')}</h3>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <Input
              placeholder={t('search')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 bg-white/5 border-white/10 h-10 rounded-xl"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-hide p-2">
          {filteredUsers.map((chat) => {
            const chatUid = chat.uid || chat.id;
            const ringForChat = supportRings.find(
              (r) => r.userUid === chatUid && (r.status === 'ringing' || r.status === 'accepted')
            );
            const displayName = chat.userName || chat.user_name || 'User';
            return (
              <button
                key={chatUid}
                onClick={() => {
                  setSelectedUser(chat);
                  setSearchParams({ uid: chatUid });
                }}
                className={cn(
                  'w-full flex items-center gap-3.5 p-3.5 rounded-2xl transition-all mb-1 text-left',
                  selectedUser?.uid === chatUid
                    ? 'bg-red-600 text-white shadow-lg shadow-red-600/20'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                )}
              >
                <Avatar
                  className={cn(
                    'h-11 w-11 border shrink-0',
                    chat.userRole === 'sub_admin' ? 'border-amber-500' : 'border-white/15'
                  )}
                >
                  <AvatarFallback
                    className={cn(
                      'font-bold text-sm',
                      chat.userRole === 'sub_admin'
                        ? 'bg-amber-500/20 text-amber-400'
                        : 'bg-slate-800 text-slate-200'
                    )}
                  >
                    {displayName.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-baseline gap-2 mb-0.5">
                    <p className="font-bold text-sm truncate">{displayName}</p>
                    {ringForChat?.status === 'ringing' && (
                      <span className="text-[10px] font-bold text-amber-300 shrink-0 animate-pulse">
                        RINGING
                      </span>
                    )}
                  </div>
                  <p
                    className={cn(
                      'text-xs truncate',
                      selectedUser?.uid === chatUid ? 'text-white/80' : 'text-slate-500'
                    )}
                  >
                    {chat.lastMessage || chat.last_message || t('no_messages_yet')}
                  </p>
                </div>
                {(chat.unreadCount || 0) > 0 && selectedUser?.uid !== chatUid && (
                  <div className="w-5 h-5 bg-red-500 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0">
                    {chat.unreadCount}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Chat Area */}
      <Card className="flex-1 glass-dark border-white/5 rounded-3xl flex flex-col overflow-hidden min-h-0">
        {selectedUser ? (
          <>
            {/* Chat Header */}
            <div className="px-5 py-4 border-b border-white/5 flex items-center justify-between gap-3 bg-slate-900/50 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar className="h-11 w-11 border border-white/15 shrink-0">
                  <AvatarFallback className="bg-red-600/20 text-red-400 font-bold">
                    {(selectedUser.userName || selectedUser.user_name || 'U').charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <h4 className="font-bold text-white truncate">
                    {selectedUser.userName || selectedUser.user_name || 'User'}
                  </h4>
                  <p className="text-[11px] text-slate-400 truncate">
                    {selectedUser.userEmail || selectedUser.user_email || t('active')}
                  </p>
                </div>
              </div>

              {activeUserRing && (
                <div className="flex items-center gap-2 shrink-0">
                  {activeUserRing.status === 'ringing' && (
                    <Button
                      size="sm"
                      disabled={ringBusy}
                      onClick={() => handleRingAction('accept')}
                      className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold gap-1.5"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>রিং রিসিভ</span>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={ringBusy}
                    onClick={() => handleRingAction('resolve')}
                    className="h-9 px-3 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-semibold gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Resolve</span>
                  </Button>
                </div>
              )}
            </div>

            {/* Messages Area */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 scrollbar-hide">
              {messages.map((msg) => {
                const role = msg.senderRole || msg.sender_role || 'user';
                const isMe = msg.senderId === profile?.uid || role === 'admin';
                const isAi = role === 'ai';
                const isSystem = role === 'system';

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
                    className={cn('flex', isMe ? 'justify-end' : 'justify-start')}
                  >
                    <div className={cn('max-w-[75%] space-y-1 flex flex-col', isMe ? 'items-end' : 'items-start')}>
                      {!isMe && (
                        <span className="text-[11px] font-semibold text-slate-400 px-1 flex items-center gap-1.5">
                          {isAi ? (
                            <>
                              <Bot className="w-3 h-3 text-cyan-400" />
                              <span className="text-cyan-400">TukTak AI</span>
                            </>
                          ) : role === 'sub_admin' ? (
                            <span className="text-amber-400">{msg.senderName || 'Sub-Agent'}</span>
                          ) : (
                            <span>{msg.senderName || 'User'}</span>
                          )}
                        </span>
                      )}

                      <div
                        className={cn(
                          'px-4 py-3 rounded-2xl text-sm shadow-lg whitespace-pre-wrap',
                          isMe
                            ? 'bg-red-600 text-white rounded-tr-sm'
                            : isAi
                            ? 'bg-slate-900 border border-cyan-500/25 text-slate-200 rounded-tl-sm'
                            : 'bg-white/5 text-slate-200 border border-white/10 rounded-tl-sm'
                        )}
                      >
                        {msg.type === 'image' ? (
                          <img
                            src={msg.url}
                            alt="Attachment"
                            className="max-w-full rounded-lg"
                            referrerPolicy="no-referrer"
                          />
                        ) : msg.type === 'video' ? (
                          <video src={msg.url} controls className="max-w-full rounded-lg" />
                        ) : msg.type === 'voice' ? (
                          <div className="flex items-center gap-2">
                            <Mic className="w-4 h-4" />
                            <span className="text-xs font-semibold">Voice Message</span>
                          </div>
                        ) : (
                          msg.text
                        )}
                      </div>
                      <div className={cn('flex items-center gap-1.5 px-1', isMe ? 'flex-row-reverse' : 'flex-row')}>
                        <span className="text-[10px] text-slate-500 tabular-nums">
                          {date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        {isMe && <CheckCheck className="w-3 h-3 text-blue-500" />}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>

            {/* Chat Input */}
            <div className="p-4 sm:p-5 bg-slate-900/50 border-t border-white/5 shrink-0">
              <form onSubmit={(e) => handleSendMessage(e)} className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    ref={imageInputRef}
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
                    onClick={() => imageInputRef.current?.click()}
                    className="text-slate-400 hover:text-white flex gap-1.5 h-8 text-xs"
                  >
                    <Image className="w-4 h-4" /> {t('send_photo')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => videoInputRef.current?.click()}
                    className="text-slate-400 hover:text-white flex gap-1.5 h-8 text-xs"
                  >
                    <VideoIcon className="w-4 h-4" /> {t('send_video')}
                  </Button>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex-1 relative">
                    <Input
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      placeholder={t('type_message')}
                      className="h-12 bg-white/5 border-white/10 rounded-2xl pl-4 pr-12 focus:ring-red-500/20 focus:border-red-500 transition-all"
                    />
                    {isRecording ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={stopRecording}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-red-500 animate-pulse"
                      >
                        <StopCircle className="w-5 h-5" />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={startRecording}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-red-500"
                      >
                        <Mic className="w-5 h-5" />
                      </Button>
                    )}
                  </div>
                  <Button
                    type="submit"
                    disabled={(!newMessage.trim() && !isRecording) || isUploading}
                    className="h-12 w-12 bg-red-600 hover:bg-red-500 text-white rounded-2xl shadow-lg shadow-red-600/20 shrink-0"
                  >
                    {isUploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                  </Button>
                </div>
              </form>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-10">
            <div className="w-20 h-20 bg-red-600/10 rounded-3xl flex items-center justify-center text-red-500 mb-6">
              <MessageSquare className="w-10 h-10" />
            </div>
            <h3 className="text-xl font-display font-bold mb-2">{t('select_conversation')}</h3>
            <p className="text-slate-500 max-w-sm text-sm">{t('select_conversation_desc')}</p>
          </div>
        )}
      </Card>
    </div>
  );
}
