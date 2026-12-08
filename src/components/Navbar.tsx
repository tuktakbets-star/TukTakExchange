import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useUsdRates } from '../hooks/useUsdRates';
import { formatCurrencyAmount, PAYOUT_CURRENCIES } from '../lib/currencyConfig';
import { supabaseService, where } from '../lib/supabaseService';
import { useTranslation } from 'react-i18next';
import AdminLoginModal from './AdminLoginModal';
import BackButton from './BackButton';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { 
  Bell, 
  Search, 
  User, 
  LogOut, 
  Menu,
  Wallet as WalletIcon,
  Settings,
  Globe,
  MessageSquare,
  ChevronDown
} from 'lucide-react';
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuGroup,
  DropdownMenuItem, 
  DropdownMenuLabel, 
  DropdownMenuSeparator, 
  DropdownMenuTrigger 
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

interface NavbarProps {
  onMenuClick?: () => void;
}

export default function Navbar({ onMenuClick }: NavbarProps) {
  const { profile, logout, userCountry, userCurrency, nationalityCurrency, setNationalityCurrency } = useAuth();
  const { localToUsd, convert } = useUsdRates();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [logoClicks, setLogoClicks] = useState(0);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isFirstLoad, setIsFirstLoad] = useState(false);
  const [wallets, setWallets] = useState<any[]>([]);

  useEffect(() => {
    if (!profile?.uid) return;
    const unsub = supabaseService.subscribeToCollection('wallets', [where('uid', '==', profile.uid)], (data) => {
      setWallets(data);
    });
    return () => unsub();
  }, [profile?.uid]);

  const localBalance = wallets.find(w => w.currency === userCurrency)?.balance || 0;
  const tuktakCoinEquiv = localToUsd(localBalance, userCurrency);
  const natMeta = PAYOUT_CURRENCIES.find((p) => p.code === nationalityCurrency) || PAYOUT_CURRENCIES[0];
  const natWalletBalance = Number(wallets.find((w) => w.currency === natMeta.code)?.balance || 0);
  const nationalityEquiv = localBalance > 0 ? convert(localBalance, userCurrency, natMeta.code) : natWalletBalance;

  useEffect(() => {
    const shown = sessionStorage.getItem('logo_animated');
    if (!shown) {
      setIsFirstLoad(true);
      sessionStorage.setItem('logo_animated', 'true');
    }
  }, []);

  const changeLanguage = (lng: string) => {
    i18n.changeLanguage(lng);
  };

  // Secret admin access logic
  const handleLogoClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setLogoClicks(prev => {
      const next = prev + 1;
      if (next >= 5) {
        toast.success(t('accessing_admin'), { id: 'admin-hint' });
      }
      return next;
    });
  };

  useEffect(() => {
    if (logoClicks >= 5) {
      setLogoClicks(0);
      setIsAdminModalOpen(true);
    }
    const timer = setTimeout(() => setLogoClicks(0), 3000);
    return () => clearTimeout(timer);
  }, [logoClicks]);

  return (
    <>
      <nav className="border-b border-white/5 bg-slate-950/60 backdrop-blur-xl sticky top-0 z-50">
        <div className="h-14 sm:h-16 px-2.5 sm:px-4 lg:px-8 flex items-center justify-between flex-nowrap gap-2">
        <div className="flex items-center gap-1 sm:gap-4 shrink-0">
          <BackButton />
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={onMenuClick}
            className="lg:hidden text-slate-400 hover:text-white h-8 w-8 sm:h-9 sm:w-9"
          >
            <Menu className="w-5 h-5" />
          </Button>

          <Link to="/" onClick={handleLogoClick} className="cursor-pointer select-none shrink-0">
            <motion.div 
              initial={isFirstLoad ? { opacity: 0 } : { opacity: 1 }}
              animate={{ opacity: 1 }}
              transition={{ duration: isFirstLoad ? 2.5 : 0 }}
              className="flex items-center gap-2"
            >
              <div className="w-7 h-7 sm:w-8 sm:h-8 bg-gradient-to-br from-blue-600 to-purple-600 rounded-lg flex items-center justify-center shrink-0 shadow-lg shadow-blue-600/20 overflow-hidden">
                <img 
                  src="/logo.png" 
                  alt="Logo" 
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    e.currentTarget.parentElement!.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-wallet text-white"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/></svg>';
                  }}
                />
              </div>
              <span className="font-display font-bold text-sm sm:text-lg tracking-tight whitespace-nowrap hidden xs:block">
                Tuktak<span className="text-brand-blue">Exchange</span>
              </span>
            </motion.div>
          </Link>
        </div>

        {/* Selected Country Balance + Tuktak Coin + Nationality Currency (Desktop & Tablet) */}
        <div className="hidden sm:flex items-center gap-3 md:gap-4 px-3 md:px-4 py-1.5 bg-white/5 border border-white/10 rounded-full shrink min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-sm">{userCountry.flag}</span>
            <span className="text-[8px] md:text-[10px] font-bold text-slate-400 uppercase tracking-widest">{userCurrency}</span>
            <span className="text-xs md:text-sm font-mono font-bold tabular-nums">
              {formatCurrencyAmount(localBalance, userCurrency)}
            </span>
          </div>
          <div className="w-px h-3 md:h-4 bg-white/10 shrink-0" />
          <div className="flex items-center gap-1.5 shrink-0" title="Tuktak Coin (TC)">
            <span className="text-[8px] md:text-[10px] font-bold text-blue-400 uppercase tracking-widest">TC</span>
            <span className="text-xs md:text-sm font-mono font-bold tabular-nums text-slate-200">
              {tuktakCoinEquiv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="w-px h-3 md:h-4 bg-white/10 shrink-0" />
          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex items-center gap-1.5 shrink-0 rounded-full px-1.5 py-0.5 hover:bg-white/10 transition-colors outline-none cursor-pointer"
              title="Nationality Currency"
            >
              <span className="text-sm">{natMeta.flag}</span>
              <span className="text-[8px] md:text-[10px] font-bold text-emerald-400 uppercase tracking-widest">{natMeta.code}</span>
              <span className="text-xs md:text-sm font-mono font-bold tabular-nums text-slate-100">
                {formatCurrencyAmount(nationalityEquiv, natMeta.code)}
              </span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="bg-slate-900 border-white/10 text-white z-[60] min-w-[170px]" align="center">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-slate-400">
                  {t('nationality_currency', 'Nationality Currency')}
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-white/10" />
                {PAYOUT_CURRENCIES.map((curr) => (
                  <DropdownMenuItem
                    key={curr.code}
                    onClick={() => setNationalityCurrency(curr.code)}
                    className={cn(
                      "cursor-pointer focus:bg-white/5 flex items-center justify-between gap-2",
                      natMeta.code === curr.code && "bg-emerald-500/10 text-emerald-400 font-bold"
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span>{curr.flag}</span>
                      <span>{curr.code}</span>
                    </span>
                    <span className="text-xs text-slate-400">{curr.symbol}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center gap-1 sm:gap-2 lg:gap-4 shrink-0">
          <div className="hidden xl:flex items-center bg-white/5 border border-white/10 rounded-full px-3 py-1.5 w-48 xl:w-64">
            <Search className="w-4 h-4 text-slate-400 mr-2" />
            <input 
              type="text" 
              placeholder={t('search')}
              className="bg-transparent border-none outline-none text-sm w-full text-slate-200 placeholder:text-slate-500"
            />
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/5 h-8 w-8 sm:h-10 sm:w-10 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand-blue">
              <Globe className="w-4 h-4 sm:w-5 sm:h-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="bg-slate-900 border-white/10 text-white z-[60]">
              <DropdownMenuItem onClick={() => changeLanguage('en')} className="cursor-pointer focus:bg-white/5">English</DropdownMenuItem>
              <DropdownMenuItem onClick={() => changeLanguage('bn')} className="cursor-pointer focus:bg-white/5">বাংলা (Bengali)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => changeLanguage('hi')} className="cursor-pointer focus:bg-white/5">हिन्दी (Hindi)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => changeLanguage('ne')} className="cursor-pointer focus:bg-white/5">नेपाली (Nepali)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => changeLanguage('ta')} className="cursor-pointer focus:bg-white/5">தமிழ் (Tamil)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => changeLanguage('ur')} className="cursor-pointer focus:bg-white/5">اردو (Urdu)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => changeLanguage('vi')} className="cursor-pointer focus:bg-white/5">Tiếng Việt (Vietnamese)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Link to="/messages" className="hidden xs:block">
            <Button variant="ghost" size="icon" className="text-slate-400 hover:text-white hover:bg-white/5 h-8 w-8 sm:h-10 sm:w-10">
              <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5" />
            </Button>
          </Link>

          <Link to="/notifications">
            <Button variant="ghost" size="icon" className="text-slate-400 hover:text-white hover:bg-white/5 h-8 w-8 sm:h-10 sm:w-10 relative">
              <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
              <span className="absolute top-1.5 right-1.5 sm:top-2.5 sm:right-2.5 w-1.5 h-1.5 sm:w-2 sm:h-2 bg-red-500 rounded-full border border-slate-950" />
            </Button>
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-1 sm:gap-2 p-0.5 sm:p-1 rounded-full hover:bg-white/5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand-blue">
              <Avatar className="h-7 w-7 sm:h-8 sm:w-8 border border-white/10">
                <AvatarImage src={profile?.photoURL} alt={profile?.displayName} />
                <AvatarFallback className="bg-brand-blue/20 text-brand-blue text-[10px] sm:text-xs">
                  {profile?.displayName?.charAt(0) || 'U'}
                </AvatarFallback>
              </Avatar>
              <ChevronDown className="w-3 h-3 sm:w-4 sm:h-4 text-slate-500 hidden sm:block" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56 bg-slate-900 border-slate-800 text-slate-200" align="end">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium leading-none truncate">{profile?.displayName}</p>
                    <p className="text-xs leading-none text-slate-400 truncate">{profile?.email}</p>
                  </div>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator className="bg-slate-800" />
              <DropdownMenuItem render={<Link to="/profile" />} className="focus:bg-white/5 focus:text-white cursor-pointer">
                  <User className="mr-2 h-4 w-4" />
                  <span>{t('profile')}</span>
              </DropdownMenuItem>
              <DropdownMenuItem render={<Link to="/settings" />} className="focus:bg-white/5 focus:text-white cursor-pointer">
                  <Settings className="mr-2 h-4 w-4" />
                  <span>{t('settings')}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-slate-800" />
              <DropdownMenuItem 
                className="focus:bg-red-500/10 focus:text-red-500 cursor-pointer text-red-400"
                onClick={logout}
              >
                <LogOut className="mr-2 h-4 w-4" />
                <span>{t('logout')}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        </div>

        {/* Mobile 3-Currency Balance Sub-Bar (no wrapping, no right-side clipping) */}
        <div className="flex sm:hidden items-center justify-center px-2.5 pb-2.5 pt-0.5">
          <div className="flex items-center justify-center gap-2.5 px-3 py-1 bg-white/5 border border-white/10 rounded-full max-w-full overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1 shrink-0 whitespace-nowrap">
              <span className="text-xs">{userCountry.flag}</span>
              <span className="text-[9px] font-bold text-slate-400 uppercase">{userCurrency}</span>
              <span className="text-[11px] font-mono font-bold tabular-nums text-white">
                {formatCurrencyAmount(localBalance, userCurrency)}
              </span>
            </div>
            <div className="w-px h-3 bg-white/10 shrink-0" />
            <div className="flex items-center gap-1 shrink-0 whitespace-nowrap">
              <span className="text-[9px] font-bold text-blue-400 uppercase">TC</span>
              <span className="text-[11px] font-mono font-bold tabular-nums text-slate-200">
                {tuktakCoinEquiv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="w-px h-3 bg-white/10 shrink-0" />
            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-1 shrink-0 whitespace-nowrap outline-none cursor-pointer">
                <span className="text-xs">{natMeta.flag}</span>
                <span className="text-[9px] font-bold text-emerald-400 uppercase">{natMeta.code}</span>
                <span className="text-[11px] font-mono font-bold tabular-nums text-slate-100">
                  {formatCurrencyAmount(nationalityEquiv, natMeta.code)}
                </span>
                <ChevronDown className="w-2.5 h-2.5 text-slate-400" />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="bg-slate-900 border-white/10 text-white z-[60] min-w-[165px]" align="center">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-slate-400">
                    {t('nationality_currency', 'Nationality Currency')}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator className="bg-white/10" />
                  {PAYOUT_CURRENCIES.map((curr) => (
                    <DropdownMenuItem
                      key={curr.code}
                      onClick={() => setNationalityCurrency(curr.code)}
                      className={cn(
                        "cursor-pointer focus:bg-white/5 flex items-center justify-between",
                        natMeta.code === curr.code && "bg-emerald-500/10 text-emerald-400 font-bold"
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <span>{curr.flag}</span>
                        <span>{curr.code}</span>
                      </span>
                      <span className="text-xs text-slate-400">{curr.symbol}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </nav>

      <AdminLoginModal 
        isOpen={isAdminModalOpen} 
        onClose={() => setIsAdminModalOpen(false)} 
      />
    </>
  );
}
