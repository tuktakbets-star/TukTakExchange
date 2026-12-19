import { NavLink } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { 
  LayoutDashboard, 
  Wallet, 
  Send, 
  RefreshCw, 
  User, 
  Settings, 
  ShieldCheck,
  X,
  TrendingUp,
  MessageSquare,
  Bell,
  Gift
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface SidebarProps {
  className?: string;
  isOpen?: boolean;
  onClose?: () => void;
}

export default function Sidebar({ className, isOpen, onClose }: SidebarProps) {
  const { profile } = useAuth();
  const { t, i18n } = useTranslation();

  const navItems = [
    { icon: LayoutDashboard, label: t('dashboard'), path: '/dashboard' },
    { icon: Wallet, label: t('wallet'), path: '/wallet' },
    { icon: Send, label: t('sendMoney'), path: '/send' },
    { icon: Gift, label: i18n.language === 'bn' ? 'রেফার ও আয়' : 'Refer & Earn', path: '/referrals' },
    { icon: TrendingUp, label: t('liveRates'), path: '/live-rates' },
    { icon: MessageSquare, label: t('messages'), path: '/messages' },
    { icon: Bell, label: t('notifications'), path: '/notifications' },
    { icon: User, label: t('profile'), path: '/profile' },
    { icon: Settings, label: t('settings'), path: '/settings' },
  ];

  return (
    <aside className={cn(
      "fixed lg:static inset-y-0 left-0 z-50 w-64 max-w-[82vw] border-r border-white/10 bg-[#040917]/95 backdrop-blur-2xl flex flex-col transition-transform duration-300 ease-in-out lg:translate-x-0",
      className
    )}>
      <div className="flex items-center justify-between gap-2 px-4 py-4 border-b border-white/5 lg:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-lg flex items-center justify-center shrink-0 overflow-hidden border border-white/15">
            <img src="/logo.png" alt="Logo" className="w-full h-full object-cover" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-white truncate">
            Tuktak<span className="text-brand-blue">Exchange</span>
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="text-slate-400 hover:text-white shrink-0 h-9 w-9"
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </Button>
      </div>

      <div className="flex-1 py-5 px-3.5 space-y-1.5 overflow-y-auto">
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            onClick={onClose}
            className={({ isActive }) => cn(
              "flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium transition-all duration-200 group min-h-[44px]",
              isActive 
                ? "bg-blue-600/15 text-blue-300 border border-blue-500/25" 
                : "text-slate-300 hover:text-white hover:bg-white/[0.06] border border-transparent"
            )}
          >
            <item.icon className="w-5 h-5 shrink-0 transition-transform duration-200 group-hover:scale-105" />
            <span className="truncate">{item.label}</span>
          </NavLink>
        ))}
      </div>

      <div className="p-4 border-t border-white/5">
        <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 space-y-1.5">
          <p className="text-xs font-medium text-slate-400">{t('kycStatus')}</p>
          <div className="flex items-center gap-2">
            <ShieldCheck className={cn(
              "w-4 h-4 shrink-0",
              profile?.kycStatus === 'verified' ? "text-emerald-400" :
              profile?.kycStatus === 'pending' || profile?.kycStatus === 'submitted' ? "text-amber-400" : "text-slate-400"
            )} />
            <span className={cn(
              "text-sm font-semibold capitalize",
              profile?.kycStatus === 'verified' ? "text-emerald-300" :
              profile?.kycStatus === 'pending' || profile?.kycStatus === 'submitted' ? "text-amber-300" : "text-slate-200"
            )}>
              {profile?.kycStatus || t('none')}
            </span>
          </div>
          {profile?.kycStatus !== 'verified' && (
            <NavLink to="/profile" onClick={onClose} className="text-xs text-blue-400 hover:text-blue-300 hover:underline pt-1 inline-block">
              {t('completeVerification')} →
            </NavLink>
          )}
        </div>
      </div>
    </aside>
  );
}
