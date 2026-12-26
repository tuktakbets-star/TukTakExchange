import React from 'react';
import { Link } from 'react-router-dom';
import { Clock, ShieldAlert, ShieldCheck, MessageSquare, LayoutDashboard, UserCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { Button } from '@/components/ui/button';

export function KycRequiredGate({ children }: { children: React.ReactNode }) {
  const { profile, isAdmin, loading } = useAuth();

  if (isAdmin) {
    return <>{children}</>;
  }

  if (loading && !profile) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center flex-col gap-3">
        <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-slate-400">Checking verification status...</p>
      </div>
    );
  }

  const status = String(profile?.kycStatus || 'none').toLowerCase();
  if (status === 'verified' || status === 'approved') {
    return <>{children}</>;
  }

  const isPending = status === 'pending' || status === 'submitted';
  const isRejected = status === 'rejected';

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="max-w-lg w-full rounded-3xl bg-slate-900/90 border border-white/10 p-8 text-center space-y-6 shadow-2xl">
        <div
          className={`w-20 h-20 mx-auto rounded-2xl flex items-center justify-center border ${
            isRejected
              ? 'bg-red-500/15 border-red-500/30 text-red-400'
              : isPending
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                : 'bg-blue-500/15 border-blue-500/30 text-blue-400'
          }`}
        >
          {isRejected ? (
            <ShieldAlert className="w-10 h-10" />
          ) : isPending ? (
            <Clock className="w-10 h-10 animate-pulse" />
          ) : (
            <ShieldCheck className="w-10 h-10" />
          )}
        </div>

        <div className="space-y-2.5">
          <h2 className="text-2xl font-display font-bold text-white">
            {isRejected
              ? 'KYC Verification Rejected'
              : 'Wait for KYC Verification Complete'}
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            {isRejected
              ? 'আপনার আগের KYC আবেদনটি বাতিল হয়েছে। কোনো সার্ভিস ব্যবহার করতে অনুগ্রহ করে প্রোফাইলে গিয়ে পুনরায় সঠিক ডকুমেন্ট জমা দিন।'
              : isPending
                ? 'আপনার KYC ডকুমেন্ট জমা হয়েছে এবং অ্যাডমিনের যাচাইয়ের অপেক্ষায় আছে। ভেরিফিকেশন সম্পন্ন না হওয়া পর্যন্ত আপনি কোনো সার্ভিস ব্যবহার করতে পারবেন না। অনুগ্রহ করে অপেক্ষা করুন।'
                : 'এই সার্ভিসটি ব্যবহার করতে হলে আগে KYC ভেরিফিকেশন সম্পন্ন হতে হবে। অনুগ্রহ করে প্রোফাইলে গিয়ে আপনার KYC ডকুমেন্ট জমা দিন এবং ভেরিফিকেশন সম্পন্ন হওয়া পর্যন্ত অপেক্ষা করুন।'}
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs font-semibold text-slate-300">
          <span>Current Status:</span>
          <span
            className={
              isRejected
                ? 'text-red-400 uppercase'
                : isPending
                  ? 'text-amber-400 uppercase'
                  : 'text-blue-400 uppercase'
            }
          >
            {isPending ? 'Pending Verification' : isRejected ? 'Rejected' : 'Not Verified'}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Button asChild className="flex-1 h-12 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold">
            <Link to="/profile">
              <UserCheck className="w-4 h-4 mr-2" />
              {isPending ? 'KYC স্ট্যাটাস দেখুন' : 'KYC ভেরিফিকেশন করুন'}
            </Link>
          </Button>
          <Button asChild variant="outline" className="flex-1 h-12 rounded-xl border-white/10 bg-white/5 hover:bg-white/10 text-white font-semibold">
            <Link to="/messages">
              <MessageSquare className="w-4 h-4 mr-2" />
              Support Chat
            </Link>
          </Button>
        </div>

        <div>
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            ড্যাশবোর্ডে ফিরে যান
          </Link>
        </div>
      </div>
    </div>
  );
}
