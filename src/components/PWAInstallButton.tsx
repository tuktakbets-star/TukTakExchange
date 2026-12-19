import React, { useState } from 'react';
import { Download, Smartphone, X, Share } from 'lucide-react';
import { usePWAInstall } from '@/hooks/usePWAInstall';

interface PWAInstallButtonProps {
  label?: string;
  compact?: boolean;
  className?: string;
  alwaysShowGuide?: boolean;
  guideAppName?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  label = 'অ্যাপ ইনস্টল করুন',
  compact = false,
  className = '',
  alwaysShowGuide = false,
  guideAppName = 'TukTak Op',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  if (!isInstallable && !isIOS && !alwaysShowGuide) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={
          className ||
          `inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition shadow-lg shadow-emerald-600/20 whitespace-nowrap ${
            compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-xs sm:text-sm'
          }`
        }
      >
        {isIOS ? <Smartphone className="w-4 h-4 shrink-0" /> : <Download className="w-4 h-4 shrink-0" />}
        <span>{label}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-white/10 p-6 shadow-2xl text-white space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center">
                  <Smartphone className="w-5 h-5 text-emerald-400" />
                </div>
                <h3 className="text-base font-bold">ফোনে অ্যাপ হিসেবে ইনস্টল করুন</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="text-xs sm:text-sm text-slate-300 space-y-2 leading-relaxed">
                <p>১. Safari ব্রাউজারের নিচে <span className="inline-flex items-center gap-1 font-bold text-white"><Share className="w-3.5 h-3.5" /> Share</span> বাটনে ট্যাপ করুন।</p>
                <p>২. নিচে স্ক্রল করে <strong className="text-emerald-400">Add to Home Screen</strong> সিলেক্ট করুন এবং <strong>Add</strong> চাপুন।</p>
              </div>
            ) : (
              <div className="text-xs sm:text-sm text-slate-300 space-y-2 leading-relaxed">
                <p>১. ফোনের Chrome ব্রাউজারে এই লিঙ্কটি সরাসরি ওপেন করুন (প্রিভিউ ফ্রেমের ভেতর নয়)।</p>
                <p>২. উপরের ডানদিকে <strong className="text-white">⋮ মেনু</strong> থেকে <strong className="text-emerald-400">Install app / Add to Home screen</strong> ট্যাপ করুন।</p>
                <p className="text-[11px] text-slate-400 pt-1">একবার ইনস্টল করলে আলাদা <strong className="text-white">{guideAppName}</strong> অ্যাপ আইকন তৈরি হবে এবং রিং/নোটিফিকেশন ফোনে সরাসরি আসবে।</p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white transition"
            >
              বুঝেছি
            </button>
          </div>
        </div>
      )}
    </>
  );
};
