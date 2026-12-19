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
  Settings,
  Globe,
  MessageSquare,
  ChevronDown,
  Eye,
  EyeOff,
  Coins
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
  const [hideBalances, setHideBalances] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tuktak_hide_balance') === 'true';
    } catch {
      return false;
    }
  });

  const toggleHideBalances = () => {
    setHideBalances((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('tuktak_hide_balance', String(next));
      } catch {}
      return next;
    });
  };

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

        {/* Selected Country Balance + Tuktak Coin + Nationality Currency (Desktop & Tablet Crystal Dock) */}
        <div className="hidden sm:flex items-center rounded-2xl p-[1px] bg-gradient-to-r from-cyan-400/40 via-blue-500/25 to-fuchsia-500/40 shadow-[0_6px_24px_rgba(6,182,212,0.14)] shrink min-w-0">
          <div className="flex items-center gap-2 md:gap-3 px-2.5 md:px-3.5 py-1.5 rounded-[calc(1rem-1px)] bg-[#060d28]/95 backdrop-blur-xl min-w-0">
            <Link
              to="/wallet"
              title={t('wallet')}
              className="flex items-center gap-2 px-1.5 py-0.5 rounded-lg hover:bg-white/[0.06] transition-colors shrink-0"
            >
              <span className="text-sm leading-none">{userCountry.flag}</span>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{userCurrency}</span>
              <span className="text-xs md:text-sm font-mono font-bold tabular-nums text-white">
                {hideBalances ? '••••••' : formatCurrencyAmount(localBalance, userCurrency)}
              </span>
            </Link>

            <div className="w-px h-4 bg-white/10 shrink-0" />

            <Link
              to="/exchange"
              title="Tuktak Coin (TC)"
              className="flex items-center gap-1.5 px-1.5 py-0.5 rounded-lg hover:bg-cyan-400/10 transition-colors shrink-0"
            >
              <Coins className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span className="text-[10px] font-bold text-cyan-300 uppercase tracking-wider">TC</span>
              <span className="text-xs md:text-sm font-mono font-bold tabular-nums text-cyan-100">
                {hideBalances
                  ? '••••'
                  : tuktakCoinEquiv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </Link>

            <div className="w-px h-4 bg-white/10 shrink-0" />

            <DropdownMenu>
              <DropdownMenuTrigger
                className="flex items-center gap-1.5 shrink-0 rounded-lg px-1.5 py-0.5 hover:bg-emerald-400/10 transition-colors outline-none cursor-pointer"
                title={t('nationality_currency', 'Nationality Currency')}
              >
                <span className="text-sm leading-none">{natMeta.flag}</span>
                <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">{natMeta.code}</span>
                <span className="text-xs md:text-sm font-mono font-bold tabular-nums text-emerald-100">
                  {hideBalances ? '••••••' : formatCurrencyAmount(nationalityEquiv, natMeta.code)}
                </span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="bg-[#070f2e] border-cyan-400/25 text-white z-[60] min-w-[175px]" align="center">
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
                        "cursor-pointer focus:bg-white/10 flex items-center justify-between gap-2",
                        natMeta.code === curr.code && "bg-emerald-500/15 text-emerald-300 font-bold"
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

            <div className="w-px h-4 bg-white/10 shrink-0" />

            <button
              type="button"
              onClick={toggleHideBalances}
              aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
              title={hideBalances ? 'Show balances' : 'Hide balances'}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            >
              {hideBalances ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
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

        {/* Mobile Crystal-Glass 3-Zone Balance Dock (Zero Horizontal Scrollbar) */}
        <div className="sm:hidden px-2.5 pb-2.5 pt-0.5">
          <div className="rounded-2xl p-[1px] bg-gradient-to-r from-cyan-400/45 via-blue-500/30 to-fuchsia-500/45 shadow-[0_8px_24px_rgba(3,7,30,0.65)]">
            <div className="flex items-stretch rounded-[calc(1rem-1px)] bg-[#060d28]/95 backdrop-blur-xl overflow-hidden">
              <div className="grid grid-cols-3 flex-1 min-w-0 divide-x divide-white/10">
                {/* Local Sender Currency */}
                <Link
                  to="/wallet"
                  className="px-2 py-1.5 flex flex-col justify-center min-w-0 hover:bg-white/[0.04] transition-colors"
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-[11px] leading-none shrink-0">{userCountry.flag}</span>
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider truncate">
                      {userCurrency}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono font-bold tabular-nums text-white truncate mt-0.5">
                    {hideBalances ? '••••••' : formatCurrencyAmount(localBalance, userCurrency)}
                  </div>
                </Link>

                {/* Universal Tuktak Coin */}
                <Link
                  to="/exchange"
                  className="px-2 py-1.5 flex flex-col justify-center min-w-0 bg-cyan-500/[0.04] hover:bg-cyan-500/10 transition-colors"
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <Coins className="w-3 h-3 text-cyan-300 shrink-0" />
                    <span className="text-[9px] font-bold text-cyan-300 uppercase tracking-wider truncate">
                      TC
                    </span>
                  </div>
                  <div className="text-[11px] font-mono font-bold tabular-nums text-cyan-100 truncate mt-0.5">
                    {hideBalances
                      ? '••••'
                      : tuktakCoinEquiv.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                  </div>
                </Link>

                {/* Nationality / Payout Currency Dropdown */}
                <DropdownMenu>
                  <DropdownMenuTrigger className="px-2 py-1.5 flex flex-col justify-center min-w-0 text-left hover:bg-emerald-500/[0.06] transition-colors outline-none cursor-pointer">
                    <div className="flex items-center justify-between gap-1 w-full min-w-0">
                      <span className="flex items-center gap-1 min-w-0">
                        <span className="text-[11px] leading-none shrink-0">{natMeta.flag}</span>
                        <span className="text-[9px] font-bold text-emerald-400 uppercase tracking-wider truncate">
                          {natMeta.code}
                        </span>
                      </span>
                      <ChevronDown className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                    </div>
                    <div className="text-[11px] font-mono font-bold tabular-nums text-emerald-100 truncate mt-0.5">
                      {hideBalances ? '••••••' : formatCurrencyAmount(nationalityEquiv, natMeta.code)}
                    </div>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="bg-[#070f2e] border-cyan-400/25 text-white z-[60] min-w-[165px]" align="end">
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
                            "cursor-pointer focus:bg-white/10 flex items-center justify-between",
                            natMeta.code === curr.code && "bg-emerald-500/15 text-emerald-300 font-bold"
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

              {/* Compact Privacy Eye Toggle */}
              <button
                type="button"
                onClick={toggleHideBalances}
                aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
                className="w-9 border-l border-white/10 flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
              >
                {hideBalances ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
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
