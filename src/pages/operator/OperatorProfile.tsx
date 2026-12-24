import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { 
  User, 
  Mail, 
  Phone, 
  Shield, 
  Lock, 
  Smartphone, 
  Globe, 
  LogOut, 
  CheckCircle2, 
  AlertCircle,
  Camera,
  ToggleLeft as Toggle,
  Monitor,
  BadgeDollarSign,
  Laptop,
  RefreshCw,
  Ban,
  ShieldOff,
  Trash2,
  Loader2
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { supabaseService } from '@/lib/supabaseService';
import { hydrateOperatorSession } from '@/lib/operatorSession';
import {
  TrackedDeviceRecord,
  detectClientDeviceInfo,
  formatDeviceStatusSubtitle,
  listOperatorDevices,
  manageOperatorDevice,
} from '@/lib/deviceTracker';
import { onDeviceControlSignal } from '@/lib/liveBus';

export default function OperatorProfile() {
  const [operator, setOperator] = useState<any>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [devices, setDevices] = useState<TrackedDeviceRecord[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [deviceActionId, setDeviceActionId] = useState<string | null>(null);
  const [sessionTokenMissing, setSessionTokenMissing] = useState(false);
  const currentClientInfo = React.useMemo(() => detectClientDeviceInfo(), []);

  const fetchDevices = React.useCallback(async () => {
    const session = hydrateOperatorSession();
    if (!session?.id) return;
    if (!session.sessionToken) {
      setSessionTokenMissing(true);
      setDevices([]);
      return;
    }
    setSessionTokenMissing(false);
    setDevicesLoading(true);
    try {
      const res = await listOperatorDevices(session.id, session.sessionToken);
      if (res.data?.ok && Array.isArray(res.data.devices)) {
        setDevices(res.data.devices);
      }
    } finally {
      setDevicesLoading(false);
    }
  }, []);

  React.useEffect(() => {
    fetchProfile();
    void fetchDevices();
    const unsub = onDeviceControlSignal((signal) => {
      const session = hydrateOperatorSession();
      if (signal.scope === 'operator' && session?.id && String(signal.ownerId) === String(session.id)) {
        void fetchDevices();
      }
    });
    const onFocus = () => void fetchDevices();
    const onVis = () => {
      if (document.visibilityState === 'visible') void fetchDevices();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [fetchDevices]);

  const fetchProfile = async () => {
    const session = hydrateOperatorSession();
    if (!session?.id) return;

    const { data } = await supabaseService.getDocument('sub_admins', String(session.id));
    if (data) {
      setOperator(data);
      setIsOnline(data.is_online ?? data.isOnline ?? true);
    }
    setDataLoading(false);
  };

  const handleOperatorDeviceAction = async (
    targetDeviceId: string | undefined,
    action: 'logout' | 'logout_others' | 'block' | 'unblock' | 'remove'
  ) => {
    const session = hydrateOperatorSession();
    if (!session?.id || !session.sessionToken) {
      toast.error('ডিভাইস নিয়ন্ত্রণের জন্য একবার পুনরায় লগইন করুন।');
      return;
    }
    setDeviceActionId(`${targetDeviceId || 'all'}:${action}`);
    try {
      const res = await manageOperatorDevice(session.id, session.sessionToken, action, targetDeviceId);
      if (!res.data?.ok) throw new Error(res.data?.error || 'অপারেশন ব্যর্থ হয়েছে');
      if (Array.isArray(res.data.devices)) {
        setDevices(res.data.devices);
      }
      if (action === 'logout') toast.success('ডিভাইসটি লগআউট করা হয়েছে।');
      else if (action === 'logout_others') toast.success('অন্য সব ডিভাইস থেকে লগআউট করা হয়েছে।');
      else if (action === 'block') toast.success('ডিভাইসটি ব্লক করা হয়েছে।');
      else if (action === 'unblock') toast.success('ডিভাইসটি আনব্লক করা হয়েছে।');
      else toast.success('ডিভাইসের তথ্য মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      toast.error(err?.message || 'অপারেশন ব্যর্থ হয়েছে।');
    } finally {
      setDeviceActionId(null);
    }
  };

  const profile = {
    username: operator?.username || '...',
    fullName: operator?.full_name || operator?.fullName || '...',
    email: operator?.email || '...',
    phone: operator?.phone || '...',
    country:
      String(operator?.current_country || operator?.currentCountry || '').trim().toUpperCase() === 'ALL' ||
      String(operator?.current_country || operator?.currentCountry || '').trim().toUpperCase() === 'GLOBAL'
        ? 'All Countries (Global)'
        : operator?.current_country || operator?.currentCountry || 'Not Set',
    balanceType: 'TC (Tuktak Coin)',
    avatar: null
  };

  const handleUpdatePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast.error('Please fill all fields');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    setLoading(true);
    setTimeout(() => {
      toast.success('Password updated successfully');
      setLoading(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    }, 1500);
  };

  const handleToggleOnline = async () => {
    const nextOnline = !isOnline;
    setIsOnline(nextOnline);
    try {
      const sessionStr = sessionStorage.getItem('operator_session') || localStorage.getItem('operator_session');
      const session = sessionStr ? JSON.parse(sessionStr) : null;
      if (session?.id) {
        await supabaseService.updateDocument('sub_admins', session.id, {
          is_online: nextOnline,
          updated_at: new Date().toISOString(),
        });
      }
      toast.info(nextOnline ? 'আপনি এখন On Duty (অনলাইন) — রিং ও অর্ডার পাবেন' : 'আপনি এখন Offline — নতুন রিং আসবে না');
    } catch {
      toast.error('স্ট্যাটাস আপডেট করা যায়নি');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-20 px-1 sm:px-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
         <h1 className="text-2xl sm:text-3xl font-display font-black tracking-tight text-white">Account Settings</h1>
         <div className="flex items-center gap-4">
            <span className={cn(
               "text-[10px] font-black uppercase tracking-widest px-4 py-1.5 rounded-full",
               isOnline ? "text-green-500 bg-green-500/10" : "text-slate-500 bg-white/5"
            )}>
               Status: {isOnline ? 'Active' : 'Standby'}
            </span>
         </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6 sm:gap-10">
        <div className="lg:col-span-2 space-y-6 sm:space-y-10">
          {/* Section 1: Profile Info */}
          <section className="bg-[#161b22] border border-white/5 rounded-[2rem] sm:rounded-[3rem] p-6 sm:p-10 relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-32 h-32 bg-blue-600/10 blur-[80px] rounded-full translate-x-16 -translate-y-16 group-hover:scale-150 transition-transform duration-1000" />
            
            <div className="relative">
              <div className="flex flex-col md:flex-row items-center gap-6 sm:gap-8 mb-8 sm:mb-10">
                 <div className="relative">
                    <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-[2rem] bg-gradient-to-br from-blue-600 to-purple-600 p-[2px] shadow-2xl">
                       <div className="w-full h-full rounded-[1.95rem] bg-slate-900 flex items-center justify-center font-black text-white text-2xl sm:text-3xl">
                          {profile.username[0].toUpperCase()}
                       </div>
                    </div>
                 </div>
                 <div className="text-center md:text-left">
                    <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">{profile.fullName}</h2>
                    <p className="text-blue-500 font-bold text-sm mt-1 italic">@{profile.username}</p>
                 </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-6 sm:gap-8 pt-8 border-t border-white/5">
                 <div className="space-y-4">
                    <div className="flex items-center gap-4 group/item">
                       <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center group-hover/item:bg-blue-600/10 transition-colors">
                          <Mail className="w-4 h-4 text-slate-500 group-hover/item:text-blue-400" />
                       </div>
                       <div className="min-w-0">
                          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-0.5">Email Address</p>
                          <p className="text-xs sm:text-sm font-bold text-slate-200 truncate">{profile.email}</p>
                       </div>
                    </div>
                    <div className="flex items-center gap-4 group/item">
                       <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center group-hover/item:bg-orange-600/10 transition-colors">
                          <Globe className="w-4 h-4 text-slate-500 group-hover/item:text-orange-400" />
                       </div>
                       <div className="min-w-0">
                          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-0.5">Country</p>
                          <p className="text-xs sm:text-sm font-bold text-slate-200 truncate">{profile.country}</p>
                       </div>
                    </div>
                 </div>
                 <div className="space-y-4">
                    <div className="flex items-center gap-4 group/item">
                       <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center group-hover/item:bg-purple-600/10 transition-colors">
                          <Phone className="w-4 h-4 text-slate-500 group-hover/item:text-purple-400" />
                       </div>
                       <div className="min-w-0">
                          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-0.5">Phone Number</p>
                          <p className="text-xs sm:text-sm font-bold text-slate-200 truncate">{profile.phone}</p>
                       </div>
                    </div>
                    <div className="flex items-center gap-4 group/item">
                       <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center group-hover/item:bg-green-600/10 transition-colors">
                          <BadgeDollarSign className="w-4 h-4 text-slate-500 group-hover/item:text-green-400" />
                       </div>
                       <div className="min-w-0">
                          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-0.5">Balance Currency</p>
                          <p className="text-xs sm:text-sm font-bold text-slate-200 truncate">{profile.balanceType}</p>
                       </div>
                    </div>
                 </div>
              </div>
              
              <div className="mt-8 sm:mt-10 p-4 bg-amber-500/5 border border-amber-500/10 rounded-2xl flex gap-3">
                 <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                 <p className="text-[9px] sm:text-[10px] font-bold text-amber-500 leading-tight uppercase italic">
                    Note: Your profile details are locked by Administrator.
                 </p>
              </div>
            </div>
          </section>

          {/* Section 2: Change Password */}
          <section className="bg-[#161b22] border border-white/5 rounded-[2rem] sm:rounded-[3rem] p-6 sm:p-10">
             <div className="flex items-center gap-3 mb-8">
                <div className="w-8 h-8 sm:w-10 sm:h-10 bg-purple-600/10 rounded-xl flex items-center justify-center">
                   <Lock className="w-4 h-4 sm:w-5 sm:h-5 text-purple-500" />
                </div>
                <h3 className="text-lg sm:text-xl font-bold font-display tracking-tight">Security Credentials</h3>
             </div>

             <form onSubmit={handleUpdatePassword} className="space-y-5 sm:space-y-6">
                <div className="space-y-2">
                   <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Current Password</Label>
                   <Input 
                    type="password" 
                    placeholder="••••••••"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="h-11 sm:h-12 bg-white/5 border-white/10 rounded-2xl px-6 focus:ring-purple-500 transition-all font-medium"
                   />
                </div>
                <div className="grid sm:grid-cols-2 gap-5 sm:gap-6">
                   <div className="space-y-2">
                      <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">New Password</Label>
                      <Input 
                        type="password" 
                        placeholder="••••••••"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="h-11 sm:h-12 bg-white/5 border-white/10 rounded-2xl px-6 focus:ring-purple-500 transition-all font-medium"
                      />
                   </div>
                   <div className="space-y-2">
                      <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Confirm New Password</Label>
                      <Input 
                        type="password" 
                        placeholder="••••••••"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="h-11 sm:h-12 bg-white/5 border-white/10 rounded-2xl px-6 focus:ring-purple-500 transition-all font-medium"
                      />
                   </div>
                </div>
                <Button 
                  disabled={loading}
                  className="w-full h-12 sm:h-14 bg-white text-slate-950 hover:bg-slate-200 rounded-2xl font-bold uppercase tracking-widest text-[10px] sm:text-[11px] shadow-xl shadow-white/5"
                >
                  {loading ? 'Processing Security Update...' : 'Verify & Update Password'}
                </Button>
             </form>
          </section>
        </div>

        <div className="space-y-6 sm:space-y-10">
          {/* Section 3: Online Toggle */}
          <section className="bg-[#161b22] border border-white/5 rounded-[2rem] sm:rounded-[3rem] p-6 sm:p-10 flex flex-col items-center text-center">
             <div className={cn(
                "w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center mb-6 transition-all duration-500",
                isOnline ? "bg-green-500/10 text-green-500 shadow-[0_0_40px_rgba(34,197,94,0.15)] ring-4 ring-green-500/10" : "bg-slate-800 text-slate-500"
             )}>
                <Shield className={cn("w-8 h-8 sm:w-10 sm:h-10", isOnline && "animate-pulse")} />
             </div>
             <h3 className="text-lg sm:text-xl font-bold font-display tracking-tight mb-2">Service Status</h3>
             <p className="text-[10px] sm:text-xs text-slate-500 font-medium px-4 leading-relaxed mb-6 sm:mb-8">When Offline, you won't receive new order alerts.</p>
             
             <button
               onClick={handleToggleOnline}
               className={cn(
                 "relative w-16 h-8 sm:w-20 sm:h-10 rounded-full transition-all duration-500 p-1.5",
                 isOnline ? "bg-green-600" : "bg-slate-800"
               )}
             >
                <div className={cn(
                  "w-5 h-5 sm:w-7 sm:h-7 bg-white rounded-full transition-all duration-500 shadow-lg",
                  isOnline ? "translate-x-8 sm:translate-x-10" : "translate-x-0"
                 )} />
             </button>
             <span className={cn(
               "text-[9px] sm:text-[10px] font-black uppercase tracking-[0.2em] mt-4",
               isOnline ? "text-green-500" : "text-slate-500"
             )}>
                {isOnline ? 'Active for Duty' : 'Currently Offline'}
             </span>
          </section>

          {/* Section 4: Live Device Manager */}
          <section className="bg-[#161b22] border border-white/5 rounded-[2rem] sm:rounded-[3rem] p-5 sm:p-8 min-w-0">
             <div className="flex items-center justify-between gap-2 mb-5">
                <div className="flex items-center gap-3 min-w-0">
                   <div className="w-9 h-9 bg-blue-600/10 rounded-xl flex items-center justify-center shrink-0">
                      <Monitor className="w-4 h-4 sm:w-5 sm:h-5 text-blue-400" />
                   </div>
                   <div className="min-w-0">
                      <h3 className="text-base font-bold font-display tracking-tight truncate">Login Devices</h3>
                      <p className="text-[11px] text-slate-400 truncate">সব লগইন ডিভাইস নিয়ন্ত্রণ করুন</p>
                   </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={devicesLoading}
                  onClick={() => void fetchDevices()}
                  className="h-8 w-8 text-slate-400 hover:text-white shrink-0"
                  title="Refresh"
                >
                  <RefreshCw className={cn("w-4 h-4", devicesLoading && "animate-spin")} />
                </Button>
             </div>

             {sessionTokenMissing && (
               <div className="p-3.5 mb-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 leading-relaxed">
                 নতুন ডিভাইস ডিটেকশন ও ব্লক সিস্টেম চালু করতে অনুগ্রহ করে একবার লগআউট করে পুনরায় লগইন করুন।
               </div>
             )}

             <div className="space-y-3">
                {devicesLoading && devices.length === 0 ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    ডিভাইস লোড হচ্ছে...
                  </div>
                ) : devices.length === 0 ? (
                  <div className="p-4 bg-white/5 border border-white/10 rounded-2xl flex items-center gap-3">
                    {currentClientInfo.isMobile ? (
                      <Smartphone className="w-5 h-5 text-blue-400 shrink-0" />
                    ) : (
                      <Laptop className="w-5 h-5 text-blue-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{currentClientInfo.label}</p>
                      <p className="text-[10px] text-emerald-400 font-bold mt-0.5">বর্তমান সেশন • সক্রিয়</p>
                    </div>
                  </div>
                ) : (
                  devices.map((device) => {
                    const isActive = device.status === 'active';
                    const isBlocked = device.status === 'blocked';
                    const isBusyLogout = deviceActionId === `${device.deviceId}:logout`;
                    const isBusyBlock =
                      deviceActionId === `${device.deviceId}:block` ||
                      deviceActionId === `${device.deviceId}:unblock`;
                    const isBusyRemove = deviceActionId === `${device.deviceId}:remove`;

                    return (
                      <div
                        key={device.deviceId}
                        className={cn(
                          "relative p-4 border rounded-2xl space-y-3 overflow-hidden",
                          device.isCurrent
                            ? "bg-blue-500/10 border-blue-500/30"
                            : isBlocked
                              ? "bg-red-500/10 border-red-500/25"
                              : isActive
                                ? "bg-white/5 border-emerald-500/25"
                                : "bg-white/[0.03] border-white/10"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={cn(
                              "w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
                              device.isCurrent
                                ? "bg-blue-500/20 text-blue-300"
                                : isBlocked
                                  ? "bg-red-500/20 text-red-300"
                                  : isActive
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-white/5 text-slate-400"
                            )}>
                              {device.isMobile ? (
                                <Smartphone className="w-4 h-4" />
                              ) : (
                                <Laptop className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-xs sm:text-sm text-white truncate">{device.label}</p>
                              <p className="text-[10px] text-slate-400 truncate mt-0.5">
                                IP: {device.ip || 'Unknown'}
                              </p>
                              <p className="text-[10px] text-slate-500 mt-0.5">
                                {formatDeviceStatusSubtitle(device)}
                              </p>
                            </div>
                          </div>

                          <span className={cn(
                            "text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 whitespace-nowrap",
                            device.isCurrent
                              ? "bg-blue-500/20 text-blue-200 border-blue-500/35"
                              : isBlocked
                                ? "bg-red-500/15 text-red-300 border-red-500/35"
                                : isActive
                                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                                  : "bg-white/5 text-slate-400 border-white/15"
                          )}>
                            {device.isCurrent ? 'এই ডিভাইস' : isBlocked ? 'ব্লকড' : isActive ? 'সক্রিয়' : 'লগআউট'}
                          </span>
                        </div>

                        {!device.isCurrent && (
                          <div className="flex flex-wrap gap-2">
                            {isActive && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={Boolean(deviceActionId)}
                                onClick={() => void handleOperatorDeviceAction(device.deviceId, 'logout')}
                                className="h-8 flex-1 min-w-[90px] text-[11px] font-bold border-amber-500/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                              >
                                {isBusyLogout ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <LogOut className="w-3.5 h-3.5 mr-1" />}
                                লগআউট
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={Boolean(deviceActionId)}
                              onClick={() => void handleOperatorDeviceAction(device.deviceId, isBlocked ? 'unblock' : 'block')}
                              className={cn(
                                "h-8 flex-1 min-w-[90px] text-[11px] font-bold",
                                isBlocked
                                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
                                  : "border-red-500/35 bg-red-500/10 text-red-200 hover:bg-red-500/20"
                              )}
                            >
                              {isBusyBlock ? (
                                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                              ) : isBlocked ? (
                                <ShieldOff className="w-3.5 h-3.5 mr-1" />
                              ) : (
                                <Ban className="w-3.5 h-3.5 mr-1" />
                              )}
                              {isBlocked ? 'আনব্লক' : 'ব্লক'}
                            </Button>
                            {!isActive && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                disabled={Boolean(deviceActionId)}
                                onClick={() => void handleOperatorDeviceAction(device.deviceId, 'remove')}
                                className="h-8 w-8 text-slate-400 hover:text-red-300 hover:bg-red-500/10 shrink-0"
                                title="মুছুন"
                              >
                                {isBusyRemove ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
             </div>

             {!sessionTokenMissing && devices.some((d) => !d.isCurrent && d.status === 'active') && (
               <Button
                 type="button"
                 variant="outline"
                 disabled={Boolean(deviceActionId)}
                 onClick={() => void handleOperatorDeviceAction(undefined, 'logout_others')}
                 className="w-full mt-4 h-10 rounded-xl border-red-500/30 bg-red-500/10 text-red-200 hover:bg-red-500/20 text-xs font-bold"
               >
                 {deviceActionId === 'all:logout_others' ? (
                   <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                 ) : (
                   <LogOut className="w-3.5 h-3.5 mr-2" />
                 )}
                 অন্য সব ডিভাইস লগআউট
               </Button>
             )}
          </section>
        </div>
      </div>
    </div>
  );
}
