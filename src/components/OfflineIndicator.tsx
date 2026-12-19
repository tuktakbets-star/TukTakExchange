import React from 'react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[95] flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-xl border border-amber-400/40">
      <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
      <span>অফলাইন মোড — ইন্টারনেট সংযোগ পরীক্ষা করুন</span>
    </div>
  );
};
