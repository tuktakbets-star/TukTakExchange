import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldCheck,
  ArrowRight,
  ChevronDown,
  Lock,
  MessageCircle,
  Globe,
  Facebook,
  Send,
  Rocket,
  UserPlus,
  TrendingUp,
  Zap,
  Headphones,
  Users,
  Handshake,
  Database,
  CloudUpload,
  HelpCircle,
  CreditCard,
  ArrowUp,
  Menu,
  X,
  UserRound,
  Crown,
  Diamond,
  Check,
  Trophy,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';
import { useUsdRates } from '../hooks/useUsdRates';
import { cn } from '@/lib/utils';
import { SENDER_COUNTRIES, formatCurrencyAmount } from '../lib/currencyConfig';
import {
  HeaderLogoTMark,
  FlagBadgeSvg,
  WorldDotsSvg,
  ServiceSecurityIcon,
  ServiceBoltIcon,
  ServiceGlobeIcon,
  ServiceSupportIcon,
  GlowingChartSvg,
  HeroPaperPlaneArcSvg,
  HeroLandmarksHorizonSvg,
} from '../components/landing/CosmicIllustrations';
import InstantRateCalculator from '../components/landing/InstantRateCalculator';
import heroCosmicRemitImg from '../assets/images/hero_cosmic_remit_1797058891294.jpg';
import trophyGoldImg from '../assets/images/trophy_gold_glow_1797058891960.jpg';
import shieldLockImg from '../assets/images/shield_lock_glow_1797058891150.jpg';
import footerSkylineImg from '../assets/images/footer_skyline_glow_1797059311426.jpg';

const CRYSTAL_CARD_INNER_STYLE: React.CSSProperties = {
  backgroundColor: '#050b24',
  backgroundImage:
    'radial-gradient(circle at 6% 50%, rgba(14,165,233,0.26) 0%, transparent 46%), radial-gradient(circle at 94% 50%, rgba(192,38,211,0.28) 0%, transparent 46%)',
};

export default function Landing() {
  const { t, i18n } = useTranslation();
  const { user, userCurrency } = useAuth();
  const { usdRates, globalSettings, crossRate, usdToLocal } = useUsdRates();
  const navigate = useNavigate();

  const [logoClicks, setLogoClicks] = useState(0);
  const [lastClickTime, setLastClickTime] = useState(0);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [opSecretClicks, setOpSecretClicks] = useState(0);
  const [lastOpClickTime, setLastOpClickTime] = useState(0);
  const [showOperatorModal, setShowOperatorModal] = useState(false);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [activeFaqIdx, setActiveFaqIdx] = useState<number | null>(null);
  const [infoModal, setInfoModal] = useState<'about' | 'contact' | 'terms' | 'privacy' | null>(null);

  const [heroImgErr, setHeroImgErr] = useState(false);
  const [trophyImgErr, setTrophyImgErr] = useState(false);
  const [shieldImgErr, setShieldImgErr] = useState(false);
  const [skylineImgErr, setSkylineImgErr] = useState(false);

  const [rateBaseCurrency, setRateBaseCurrency] = useState<string>('USD');
  const [calcFromCurrency, setCalcFromCurrency] = useState<string>(userCurrency || 'SAR');
  const [calcToCurrency, setCalcToCurrency] = useState<string>('BDT');
  const [calcAmount, setCalcAmount] = useState<string>('100');

  useEffect(() => {
    if (userCurrency && SENDER_COUNTRIES.some((c) => c.currency === userCurrency)) {
      setCalcFromCurrency(userCurrency);
      setCalcAmount(String(usdToLocal(100, userCurrency) || 100));
    }
  }, [userCurrency, usdToLocal]);

  const handleLogoClick = (e: React.MouseEvent) => {
    const now = Date.now();
    if (now - lastClickTime > 2000) {
      setLogoClicks(1);
    } else {
      const newCount = logoClicks + 1;
      if (newCount >= 5) {
        setLogoClicks(0);
        e.preventDefault();
        setShowRoleModal(true);
        return;
      }
      setLogoClicks(newCount);
    }
    setLastClickTime(now);
  };

  const handleOperatorSecretTap = () => {
    const now = Date.now();
    if (now - lastOpClickTime > 2000) {
      setOpSecretClicks(1);
    } else {
      const nextCount = opSecretClicks + 1;
      if (nextCount >= 5) {
        setOpSecretClicks(0);
        setShowOperatorModal(true);
        return;
      }
      setOpSecretClicks(nextCount);
    }
    setLastOpClickTime(now);
  };

  const languages = [
    { code: 'bn', name: 'বাংলা (Bengali)' },
    { code: 'en', name: 'English' },
    { code: 'hi', name: 'हिन्दी (Hindi)' },
    { code: 'ne', name: 'नेपाली (Nepali)' },
    { code: 'ta', name: 'தமிழ் (Tamil)' },
    { code: 'ur', name: 'اردو (Urdu)' },
    { code: 'vi', name: 'Tiếng Việt (Vietnamese)' },
  ];

  const isBn = (i18n.language || 'bn').startsWith('bn');

  const handleLoginNav = () => {
    navigate('/auth');
  };

  const handleRegisterNav = () => {
    navigate('/auth?mode=register');
  };

  const handleStartTransfer = () => {
    setShowDemoModal(false);
    if (user) {
      navigate('/exchange');
    } else {
      navigate('/auth?mode=register');
    }
  };

  const openCalculatorForPayout = (payoutCode: string) => {
    setCalcToCurrency(payoutCode);
    setShowDemoModal(true);
  };

  const payoutRateCards = [
    { code: 'BDT', countryLabel: isBn ? 'বাংলাদেশ (BDT)' : 'Bangladesh (BDT)' },
    { code: 'INR', countryLabel: isBn ? 'ভারত (INR)' : 'India (INR)' },
    { code: 'PKR', countryLabel: isBn ? 'পাকিস্তান (PKR)' : 'Pakistan (PKR)' },
    { code: 'NPR', countryLabel: isBn ? 'নেপাল (NPR)' : 'Nepal (NPR)' },
  ];

  const serviceCards = [
    {
      title: t('feature_secure_title').replace(/^🔐\s*/, ''),
      subtitle: isBn ? 'আপনার অর্থ সর্বদা সুরক্ষিত' : 'Your money is always protected',
      IconSvg: ServiceSecurityIcon,
      action: () => setInfoModal('privacy'),
    },
    {
      title: t('feature_fast_title').replace(/^⚡\s*/, ''),
      subtitle: isBn ? 'কয়েক মিনিটেই পাঠান' : 'Send within minutes',
      IconSvg: ServiceBoltIcon,
      action: () => setShowDemoModal(true),
    },
    {
      title: t('feature_global_title').replace(/^🌍\s*/, ''),
      subtitle: isBn ? 'বিশ্বজুড়ে আপনার পাশে' : 'Connected across 10+ countries',
      IconSvg: ServiceGlobeIcon,
      action: () => navigate('/live-rates'),
    },
    {
      title: isBn ? '২৪/৭ সাপোর্ট' : '24/7 Support',
      subtitle: isBn ? 'সবসময় সহায়তায়' : 'Always ready to assist',
      IconSvg: ServiceSupportIcon,
      action: () => setInfoModal('contact'),
    },
  ];

  const faqs = [
    {
      icon: Send,
      question: isBn ? 'কীভাবে টাকা পাঠাবেন?' : 'How do I send money?',
      answer: isBn
        ? 'লগইন করে Add Money বা Cash In অপশনের মাধ্যমে আপনার লোকাল কারেন্সি দিয়ে Tuktak Coin (TC) যোগ করুন। এরপর Exchange / Send Money পেজে প্রাপকের নম্বর ও পরিমাণ লিখে সাবমিট করলেই অর্ডার সম্পন্ন হবে।'
        : 'Sign in, add funds in your local currency via Add Money or Cash In, then submit an Exchange / Send Money request with your recipient details.',
    },
    {
      icon: CreditCard,
      question: isBn ? 'কীভাবে টাকা গ্রহণ করবেন?' : 'How does the recipient receive money?',
      answer: isBn
        ? 'অর্ডার অনুমোদন হওয়ার কয়েক মিনিটের মধ্যেই প্রাপকের বিকাশ (bKash), নগদ (Nagad), ব্যাংক অ্যাকাউন্ট অথবা UPI-তে সরাসরি টাকা পৌঁছে যাবে।'
        : 'Once approved, recipients receive funds within minutes directly into mobile wallets (bKash, Nagad, UPI) or local bank accounts.',
    },
    {
      icon: Headphones,
      question: isBn ? 'যোগাযোগ করবেন কীভাবে?' : 'How can I contact support?',
      answer: isBn
        ? 'যেকোনো সহায়তার জন্য অ্যাকাউন্টের ইন-অ্যাপ মেসেজ ব্যবহার করুন অথবা নিচে থাকা অফিশিয়াল Telegram, WhatsApp ও Facebook লিংকে ২৪/৭ যোগাযোগ করুন।'
        : 'Reach our support team 24/7 via in-app Messages after signing in, or use our official Telegram, WhatsApp, and Facebook links below.',
    },
  ];

  const normalizeContactUrl = (
    rawValue: unknown,
    platform: 'facebook' | 'telegram' | 'whatsapp' | 'group'
  ): string | null => {
    const raw = typeof rawValue === 'string' ? rawValue.trim() : '';
    if (!raw || raw === '#') return null;

    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^\/\//.test(raw)) return `https:${raw}`;

    const clean = raw.replace(/^@+/, '');
    if (platform === 'whatsapp') {
      if (/^(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|whatsapp\.com)/i.test(raw)) {
        return `https://${raw}`;
      }
      const digits = raw.replace(/[^\d]/g, '');
      if (digits.length >= 6) {
        const normalizedDigits = /^01\d{9}$/.test(digits) ? `88${digits}` : digits;
        return `https://wa.me/${normalizedDigits}`;
      }
      return `https://${raw}`;
    }

    if (platform === 'telegram') {
      if (/^(t\.me|telegram\.me|telegram\.dog)/i.test(raw)) {
        return `https://${raw}`;
      }
      return `https://t.me/${clean}`;
    }

    if (platform === 'facebook') {
      if (/^(facebook\.com|www\.facebook\.com|m\.facebook\.com|fb\.com|fb\.me)/i.test(raw)) {
        return `https://${raw}`;
      }
      return `https://facebook.com/${clean}`;
    }

    return `https://${raw}`;
  };

  const facebookHref =
    normalizeContactUrl(
      globalSettings?.facebookLink || globalSettings?.facebook_link || globalSettings?.facebook,
      'facebook'
    ) || 'https://facebook.com';
  const telegramHref =
    normalizeContactUrl(
      globalSettings?.telegramLink || globalSettings?.telegram_link || globalSettings?.telegram,
      'telegram'
    ) || 'https://t.me';
  const whatsappHref =
    normalizeContactUrl(
      globalSettings?.whatsappLink || globalSettings?.whatsapp_link || globalSettings?.whatsapp,
      'whatsapp'
    ) || 'https://wa.me';
  const groupHref = normalizeContactUrl(
    globalSettings?.groupLink || globalSettings?.group_link,
    'group'
  );
  const supportEmailAddr = String(
    globalSettings?.supportEmail || globalSettings?.support_email || ''
  ).trim();

  const socialLinks = [
    {
      icon: Facebook,
      label: 'Facebook',
      url: facebookHref,
      bg: 'bg-[#1877F2] border-sky-200/75 text-white hover:brightness-110 shadow-[0_0_20px_rgba(24,119,242,0.85)]',
    },
    {
      icon: Send,
      label: 'Telegram',
      url: telegramHref,
      bg: 'bg-[#229ED9] border-cyan-100/75 text-white hover:brightness-110 shadow-[0_0_20px_rgba(34,211,238,0.85)]',
    },
    {
      icon: MessageCircle,
      label: 'WhatsApp',
      url: whatsappHref,
      bg: 'bg-[#25D366] border-emerald-200/75 text-white hover:brightness-110 shadow-[0_0_20px_rgba(37,211,102,0.85)]',
    },
  ];

  return (
    <div className="min-h-dvh w-full bg-[#03061a] text-white selection:bg-cyan-400/30 overflow-x-hidden relative flex flex-col">
      {/* Stationary Full-Bleed Cosmic Nebula & Natural Scattered Starfield (Zero rigid grid lines) */}
      <div
        className="fixed inset-0 pointer-events-none overflow-hidden"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 65% 55% at 72% 24%, rgba(14,165,233,0.22) 0%, transparent 65%), radial-gradient(ellipse 55% 60% at 92% 38%, rgba(192,38,211,0.26) 0%, transparent 65%), radial-gradient(ellipse 55% 50% at 14% 72%, rgba(37,99,235,0.20) 0%, transparent 65%), radial-gradient(ellipse 90% 35% at 50% 100%, rgba(34,211,238,0.22) 0%, rgba(168,85,247,0.16) 45%, transparent 80%), linear-gradient(180deg, #03061a 0%, #050c2b 52%, #03061a 100%)',
        }}
      >
        <div
          className="absolute inset-0 opacity-45"
          style={{
            backgroundImage:
              'radial-gradient(1.2px 1.2px at 17% 23%, rgba(186,230,253,0.9), transparent), radial-gradient(1.4px 1.4px at 79% 67%, rgba(232,121,249,0.75), transparent), radial-gradient(1px 1px at 43% 81%, rgba(125,211,252,0.8), transparent)',
            backgroundSize: '211px 197px, 277px 251px, 163px 179px',
            backgroundPosition: '0 0, 53px 71px, 109px 29px',
          }}
        />
        {/* Crisp 4-point star sparkles */}
        <svg viewBox="0 0 1200 800" className="absolute inset-0 w-full h-full opacity-75" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g fill="#bae6fd">
            <path d="M90 120 L92 128 L100 130 L92 132 L90 140 L88 132 L80 130 L88 128 Z" />
            <path d="M510 80 L511.5 86 L517 87.5 L511.5 89 L510 95 L508.5 89 L503 87.5 L508.5 86 Z" />
            <path d="M1075 140 L1077 148 L1085 150 L1077 152 L1075 160 L1073 152 L1065 150 L1073 148 Z" fill="#e879f9" />
            <path d="M350 280 L351.2 285 L356 286.2 L351.2 287.4 L350 292 L348.8 287.4 L344 286.2 L348.8 285 Z" />
            <path d="M960 440 L961.5 446 L967 447.5 L961.5 449 L960 455 L958.5 449 L953 447.5 L958.5 446 Z" />
          </g>
        </svg>
      </div>

      {/* Main Responsive Full-Viewport Wrapper (Native 1:1 Scale, Zero Zoom Distortion) */}
      <div className="relative flex-1 w-full max-w-6xl xl:max-w-[1200px] mx-auto px-3.5 sm:px-6 lg:px-8 flex flex-col justify-between min-h-dvh">
        {/* Top Navigation Header */}
        <header className="shrink-0 h-13 sm:h-15 flex items-center justify-between gap-2 pt-2 relative z-30">
          <Link
            to="/"
            onClick={handleLogoClick}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 min-w-0"
          >
            <HeaderLogoTMark className="w-8 h-8 sm:w-10 sm:h-10 drop-shadow-[0_0_16px_rgba(56,189,248,0.9)]" />
            <div className="flex flex-col leading-none">
              <span className="text-[17px] sm:text-xl font-display font-extrabold tracking-tight text-white">
                Tuktak
                <span className="bg-gradient-to-r from-cyan-300 via-sky-400 to-fuchsia-400 bg-clip-text text-transparent">
                  Exchange
                </span>
              </span>
              <span className="text-[8.5px] sm:text-[10px] text-sky-200/80 font-medium mt-0.5">
                Send Money • Live Better
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Select language"
                className="flex h-7 sm:h-8 items-center gap-1 sm:gap-1.5 rounded-full bg-[#071135]/90 border border-cyan-300/35 px-2.5 sm:px-3 text-white hover:bg-white/[0.12] transition-colors outline-none whitespace-nowrap shrink-0 cursor-pointer shadow-[0_0_16px_rgba(56,189,248,0.22)]"
              >
                <Globe className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-300" />
                <span className="uppercase text-[11px] sm:text-xs font-bold">
                  {(i18n.language || 'bn').split('-')[0]}
                </span>
                <ChevronDown className="w-3 h-3 text-cyan-200" />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="bg-[#071030] border-cyan-300/30 text-white max-h-[300px] overflow-y-auto w-[210px]">
                {languages.map((lang) => (
                  <DropdownMenuItem
                    key={lang.code}
                    onClick={() => i18n.changeLanguage(lang.code)}
                    className={cn(
                      'cursor-pointer',
                      i18n.language.startsWith(lang.code) && 'bg-blue-600/35 text-cyan-300'
                    )}
                  >
                    {lang.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <Link
              to={user ? '/dashboard' : '/auth'}
              className="h-7 sm:h-8 px-3.5 sm:px-5 rounded-full bg-gradient-to-r from-cyan-400 via-blue-600 to-fuchsia-600 hover:brightness-110 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 border border-cyan-100/60 shadow-[0_0_26px_rgba(34,211,238,0.65),0_0_14px_rgba(217,70,239,0.5)] transition-all whitespace-nowrap shrink-0"
            >
              <UserRound className="w-3.5 h-3.5" />
              <span>{user ? t('dashboard') : t('login')}</span>
            </Link>

            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="h-7 w-7 sm:h-8 sm:w-8 rounded-lg bg-[#071135]/90 border border-cyan-300/30 flex items-center justify-center text-white hover:bg-white/[0.15] cursor-pointer shrink-0"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>

          {/* Quick Navigation Drawer */}
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="absolute top-12 sm:top-14 right-0 z-50 w-56 rounded-2xl border border-cyan-400/50 bg-[#060f30]/95 backdrop-blur-xl p-2 shadow-[0_12px_40px_rgba(0,0,0,0.75)] space-y-1"
              >
                <Link
                  to="/live-rates"
                  onClick={() => setMobileMenuOpen(false)}
                  className="block px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-white hover:bg-white/10"
                >
                  {t('live_rate_view')}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setShowDemoModal(true);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-cyan-300 hover:bg-white/10 cursor-pointer"
                >
                  {isBn ? 'ক্যালকুলেটর / ডেমো' : 'Rate Calculator'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setInfoModal('about');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-white hover:bg-white/10 cursor-pointer"
                >
                  {t('about_us')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setInfoModal('contact');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-white hover:bg-white/10 cursor-pointer"
                >
                  {t('contact')}
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* Main Content Stack (Balanced on Mobile & Wide Responsive Grid on Laptop) */}
        <main className="flex-1 flex flex-col justify-evenly gap-2.5 sm:gap-3 lg:gap-3.5 py-2">
          {/* 1. Hero Section */}
          <section className="grid grid-cols-12 items-center gap-2 sm:gap-4 shrink-0 relative pt-2 pb-2 sm:pt-3 sm:pb-3">
            <div className="col-span-7 sm:col-span-7 space-y-3 sm:space-y-3.5 lg:space-y-4 relative z-20">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#09153c]/95 border border-cyan-300/45 px-3 py-1 sm:px-4 sm:py-1.5 text-[10.5px] sm:text-sm font-semibold text-white shadow-[0_0_24px_rgba(34,211,238,0.3)]">
                <span className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-emerald-400 flex items-center justify-center shrink-0 shadow-[0_0_10px_rgba(52,211,153,0.9)]">
                  <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-slate-950 stroke-[3]" />
                </span>
                <span>Trusted by 10,000+ Users</span>
                <Crown className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300 fill-amber-300 shrink-0" />
              </div>

              <h1 className="font-display font-extrabold tracking-tight leading-[1.06]">
                <span className="text-white block text-[26px] sm:text-[42px] lg:text-[48px] drop-shadow-[0_0_16px_rgba(255,255,255,0.25)]">
                  {t('hero_title_1')}
                </span>
                <span className="bg-gradient-to-r from-cyan-300 via-sky-400 to-fuchsia-400 bg-clip-text text-transparent block mt-1 text-[22px] sm:text-[36px] lg:text-[41px] drop-shadow-[0_0_22px_rgba(56,189,248,0.45)]">
                  {t('hero_title_2')}
                </span>
              </h1>

              <div className="flex items-stretch gap-2.5 max-w-full sm:max-w-xl">
                <div className="w-1 rounded-full bg-gradient-to-b from-cyan-300 via-sky-400 to-fuchsia-500 shadow-[0_0_12px_rgba(34,211,238,0.85)] shrink-0" />
                <p className="text-[12.5px] sm:text-base lg:text-lg text-sky-100/95 leading-snug font-semibold">
                  {isBn
                    ? 'দ্রুত, নিরাপদ এবং নির্ভরযোগ্য মানি ট্রান্সফার সেবা'
                    : 'Fast, secure and reliable money transfer service'}
                </p>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3.5 pt-1">
                <button
                  type="button"
                  onClick={handleLoginNav}
                  className="h-9 sm:h-11 px-4 sm:px-7 rounded-full bg-gradient-to-r from-cyan-400 via-blue-600 to-fuchsia-600 hover:brightness-110 text-white font-extrabold text-xs sm:text-base inline-flex items-center gap-2 border border-cyan-100/60 shadow-[0_0_30px_rgba(34,211,238,0.7),0_0_18px_rgba(217,70,239,0.55)] transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Rocket className="w-4 h-4 shrink-0" />
                  <span>{t('login')}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={handleRegisterNav}
                  className="h-9 sm:h-11 px-3.5 sm:px-6 rounded-full bg-[#08133d]/95 hover:bg-[#102163] border border-cyan-300/65 text-white font-bold text-[11px] sm:text-sm inline-flex items-center gap-2 shadow-[0_0_24px_rgba(34,211,238,0.42)] transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-cyan-400/25 border border-cyan-200/75 flex items-center justify-center shrink-0">
                    <UserPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-cyan-200" />
                  </span>
                  <span>{isBn ? 'শুরু করুন / রেজিস্ট্রেশন' : 'Get Started / Register'}</span>
                </button>
              </div>
            </div>

            {/* Hero Holographic Globe + 3D Tilted Tuktak Phone + Glowing Landmarks + Paper Plane */}
            <div className="col-span-5 sm:col-span-5 relative flex items-center justify-center pointer-events-none select-none">
              <div className="relative w-[135%] sm:w-[115%] max-w-[330px] sm:max-w-[360px] lg:max-w-[390px] aspect-square -ml-3 sm:ml-0">
                {!heroImgErr ? (
                  <img
                    src={heroCosmicRemitImg}
                    alt="TuktakExchange Global Money Transfer"
                    decoding="async"
                    fetchPriority="high"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgErr(true)}
                    className="w-full h-full object-cover mix-blend-screen brightness-115 contrast-110"
                    style={{
                      maskImage:
                        'radial-gradient(ellipse 52% 52% at 52% 50%, #000 44%, rgba(0,0,0,0.82) 64%, rgba(0,0,0,0) 93%)',
                      WebkitMaskImage:
                        'radial-gradient(ellipse 52% 52% at 52% 50%, #000 44%, rgba(0,0,0,0.82) 64%, rgba(0,0,0,0) 93%)',
                    }}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                    <Globe className="w-16 h-16 text-cyan-300 mb-2 drop-shadow-[0_0_20px_rgba(34,211,238,0.8)]" />
                    <span className="text-xs font-bold text-white">Tuktak Exchange</span>
                  </div>
                )}

                <HeroLandmarksHorizonSvg className="absolute bottom-[13%] left-[2%] w-[78%] opacity-85 mix-blend-screen" />
                <HeroPaperPlaneArcSvg className="absolute top-[22%] left-[10%] w-[56%] opacity-95" />

                <div className="hidden sm:flex flex-col items-center text-center absolute top-[54%] right-[16%] w-[24%] rotate-[10deg] -skew-y-3">
                  <span className="text-[9px] font-display font-bold text-white leading-tight drop-shadow-[0_0_8px_rgba(56,189,248,0.9)]">
                    Tuktak
                  </span>
                  <span className="text-[7px] font-semibold text-cyan-200 leading-tight">
                    Global Transfer
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Live Exchange Rate Card */}
          <section id="live-rates" className="shrink-0 relative z-10">
            <div className="rounded-2xl p-[1.5px] bg-gradient-to-r from-cyan-300 via-blue-500 to-fuchsia-500 shadow-[0_0_32px_rgba(34,211,238,0.3),0_0_22px_rgba(217,70,239,0.24)]">
              <div
                style={CRYSTAL_CARD_INNER_STYLE}
                className="relative overflow-hidden rounded-[14.5px] px-3 py-2 sm:px-5 sm:py-2.5"
              >
                <WorldDotsSvg />

                <div className="relative z-10 flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-5 h-5 sm:w-7 sm:h-7 rounded-md bg-cyan-400/20 border border-cyan-300/60 flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(34,211,238,0.55)]">
                      <TrendingUp className="w-3 h-3 sm:w-4 sm:h-4 text-cyan-200" />
                    </div>
                    <h2 className="text-xs sm:text-base font-display font-bold text-white tracking-tight">
                      Live Exchange Rate
                    </h2>
                  </div>

                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <select
                      aria-label="Base currency for live rates"
                      value={rateBaseCurrency}
                      onChange={(e) => setRateBaseCurrency(e.target.value)}
                      className="h-6 sm:h-7 rounded-full bg-[#091847]/95 border border-cyan-300/45 px-2 sm:px-2.5 text-[10px] sm:text-xs font-semibold text-cyan-200 outline-none cursor-pointer"
                    >
                      <option value="USD" className="bg-slate-900">
                        1 TC
                      </option>
                      {SENDER_COUNTRIES.map((c) => (
                        <option key={c.code} value={c.currency} className="bg-slate-900">
                          1 {c.currency} ({c.flag})
                        </option>
                      ))}
                    </select>

                    <Link
                      to="/live-rates"
                      className="h-6 sm:h-7 px-2.5 sm:px-3.5 rounded-full bg-gradient-to-r from-blue-600/70 to-fuchsia-600/70 hover:brightness-115 border border-cyan-200/60 text-[10px] sm:text-xs font-semibold text-white inline-flex items-center gap-1 shadow-[0_0_16px_rgba(34,211,238,0.4)] transition-all whitespace-nowrap"
                    >
                      <span>{isBn ? 'সব দেখুন' : 'View All'}</span>
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                </div>

                <div className="relative z-10 grid grid-cols-4">
                  {payoutRateCards.map((item, idx) => {
                    const liveRate = crossRate(rateBaseCurrency, item.code);
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => openCalculatorForPayout(item.code)}
                        className={cn(
                          'relative py-1 sm:py-1.5 px-1 sm:px-2 flex flex-col items-center text-center hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer group',
                          idx > 0 &&
                            'before:content-[""] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-px before:bg-gradient-to-b before:from-transparent before:via-cyan-300/60 before:to-transparent'
                        )}
                      >
                        <FlagBadgeSvg
                          code={item.code}
                          className="w-7 h-[18px] sm:w-9 sm:h-6 mb-1"
                        />
                        <span className="text-[9px] sm:text-xs font-medium text-sky-100 leading-tight truncate max-w-full">
                          {item.countryLabel}
                        </span>
                        <span className="font-mono tabular-nums text-[12px] sm:text-lg font-extrabold text-white mt-0.5 leading-none drop-shadow-[0_0_12px_rgba(56,189,248,0.45)]">
                          {formatCurrencyAmount(liveRate, item.code)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* 3 & 4 & 5. Stacked on Mobile, Side-by-Side Balanced Grid on Laptop */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 sm:gap-3 lg:gap-4 items-stretch shrink-0">
            {/* আমাদের সেবাসমূহ */}
            <section id="services" className="lg:col-span-6 flex flex-col justify-between space-y-1.5 sm:space-y-2">
              <div className="flex items-center justify-center gap-2.5 sm:gap-3">
                <div className="h-[1.5px] flex-1 max-w-[80px] sm:max-w-[140px] bg-gradient-to-r from-transparent via-cyan-300 to-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.85)]" />
                <div className="flex items-center gap-1.5 text-xs sm:text-base font-display font-bold text-white drop-shadow-[0_0_14px_rgba(56,189,248,0.45)]">
                  <Diamond className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-300 fill-cyan-400/75" />
                  <h2>{isBn ? 'আমাদের সেবাসমূহ' : 'Our Services'}</h2>
                </div>
                <div className="h-[1.5px] flex-1 max-w-[80px] sm:max-w-[140px] bg-gradient-to-l from-transparent via-cyan-300 to-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.85)]" />
              </div>

              <div className="grid grid-cols-2 gap-2 sm:gap-2.5 flex-1">
                {serviceCards.map((service, idx) => {
                  const IconSvg = service.IconSvg;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={service.action}
                      className="rounded-xl sm:rounded-2xl p-[1.5px] bg-gradient-to-r from-cyan-300 via-blue-500 to-fuchsia-500 shadow-[0_0_24px_rgba(34,211,238,0.28),0_0_14px_rgba(168,85,247,0.24)] hover:brightness-115 transition-all cursor-pointer group text-left"
                    >
                      <div
                        style={CRYSTAL_CARD_INNER_STYLE}
                        className="h-full rounded-[10.5px] sm:rounded-[14.5px] px-2 py-1.5 sm:px-3.5 sm:py-2 flex items-center justify-between gap-1.5 sm:gap-2"
                      >
                        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
                          <IconSvg className="w-7 h-7 sm:w-9 sm:h-9 shrink-0 drop-shadow-[0_0_14px_rgba(34,211,238,0.7)]" />
                          <div className="min-w-0">
                            <h3 className="text-[10.5px] sm:text-[13px] font-bold text-white leading-tight truncate">
                              {service.title}
                            </h3>
                            <p className="text-[8.5px] sm:text-[11px] text-sky-100/85 mt-0.5 leading-tight truncate">
                              {service.subtitle}
                            </p>
                          </div>
                        </div>

                        <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-white/[0.12] border border-cyan-200/45 flex items-center justify-center shrink-0 group-hover:bg-cyan-400/35 transition-colors">
                          <ArrowRight className="w-3 h-3 text-white" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Stats + Security Highlights Stacked Right on Laptop */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-2 sm:gap-2.5">
              {/* Stats Banner */}
              <section className="shrink-0">
                <div className="rounded-2xl p-[1.5px] bg-gradient-to-r from-cyan-300 via-blue-500 to-fuchsia-500 shadow-[0_0_28px_rgba(34,211,238,0.28),0_0_18px_rgba(168,85,247,0.24)]">
                  <div
                    style={CRYSTAL_CARD_INNER_STYLE}
                    className="rounded-[14.5px] px-2.5 py-1.5 sm:px-4 sm:py-2 flex items-center justify-between gap-1.5 sm:gap-3 relative overflow-hidden"
                  >
                    <GlowingChartSvg className="w-8 h-8 sm:w-10 sm:h-10 shrink-0 drop-shadow-[0_0_14px_rgba(56,189,248,0.8)]" />

                    <div className="grid grid-cols-3 gap-1 sm:gap-3 flex-1 items-center">
                      <div className="flex items-center justify-center gap-1 sm:gap-1.5 px-1">
                        <Users className="w-4 h-4 sm:w-5 sm:h-5 text-cyan-300 shrink-0" />
                        <div className="text-left leading-none">
                          <div className="font-mono tabular-nums text-[11px] sm:text-base font-extrabold text-white">
                            10,000+
                          </div>
                          <div className="text-[8px] sm:text-[10.5px] text-sky-100/90 mt-0.5">
                            {t('stats_customers')}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-center gap-1 sm:gap-1.5 px-1 border-x border-cyan-300/35">
                        <Handshake className="w-4 h-4 sm:w-5 sm:h-5 text-sky-300 shrink-0" />
                        <div className="text-left leading-none">
                          <div className="font-mono tabular-nums text-[11px] sm:text-base font-extrabold text-white">
                            50+
                          </div>
                          <div className="text-[8px] sm:text-[10.5px] text-sky-100/90 mt-0.5">
                            {isBn ? 'এজেন্ট' : t('stats_agents')}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-center gap-1 sm:gap-1.5 px-1">
                        <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 fill-amber-300 shrink-0 drop-shadow-[0_0_10px_rgba(252,211,77,0.85)]" />
                        <div className="text-left leading-none">
                          <div className="font-mono tabular-nums text-[11px] sm:text-base font-extrabold text-white">
                            100%
                          </div>
                          <div className="text-[8px] sm:text-[10.5px] text-sky-100/90 mt-0.5">
                            {t('stats_secure')}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="relative w-11 h-11 sm:w-14 sm:h-14 shrink-0 -my-1.5 pointer-events-none select-none">
                      {!trophyImgErr ? (
                        <img
                          src={trophyGoldImg}
                          alt="Award-Winning Service"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() => setTrophyImgErr(true)}
                          className="w-full h-full object-cover mix-blend-screen brightness-115 contrast-110"
                          style={{
                            maskImage:
                              'radial-gradient(circle at 50% 50%, #000 44%, rgba(0,0,0,0.65) 68%, rgba(0,0,0,0) 95%)',
                            WebkitMaskImage:
                              'radial-gradient(circle at 50% 50%, #000 44%, rgba(0,0,0,0.65) 68%, rgba(0,0,0,0) 95%)',
                          }}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Trophy className="w-7 h-7 text-amber-300" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </section>

              {/* Security Highlight Banner */}
              <section id="security" className="shrink-0">
                <div className="rounded-2xl p-[1.5px] bg-gradient-to-r from-cyan-300 via-indigo-500 to-fuchsia-500 shadow-[0_0_28px_rgba(34,211,238,0.28),0_0_18px_rgba(217,70,239,0.24)]">
                  <div
                    style={CRYSTAL_CARD_INNER_STYLE}
                    className="rounded-[14.5px] px-2.5 py-1.5 sm:px-4 sm:py-2 flex items-center justify-between gap-2 sm:gap-3"
                  >
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                      <div className="relative w-11 h-11 sm:w-13 sm:h-13 shrink-0 -my-1 pointer-events-none select-none">
                        {!shieldImgErr ? (
                          <img
                            src={shieldLockImg}
                            alt="Encrypted Protection"
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={() => setShieldImgErr(true)}
                            className="w-full h-full object-cover mix-blend-screen brightness-115 contrast-110"
                            style={{
                              maskImage:
                                'radial-gradient(circle at 50% 50%, #000 46%, rgba(0,0,0,0.65) 70%, rgba(0,0,0,0) 96%)',
                              WebkitMaskImage:
                                'radial-gradient(circle at 50% 50%, #000 46%, rgba(0,0,0,0.65) 70%, rgba(0,0,0,0) 96%)',
                            }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <ShieldCheck className="w-7 h-7 text-cyan-300" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-[12px] sm:text-base font-display font-extrabold leading-tight">
                          <span className="text-white block sm:inline">
                            {isBn ? 'আপনার নিরাপত্তাই' : 'Your Security'}{' '}
                          </span>
                          <span className="text-emerald-400 block sm:inline drop-shadow-[0_0_12px_rgba(52,211,153,0.55)]">
                            {isBn ? 'আমাদের অগ্রাধিকার' : 'Is Our Priority'}
                          </span>
                        </h2>
                        <p className="text-[8.5px] sm:text-[11px] text-sky-100/85 mt-0.5 leading-tight truncate">
                          {isBn
                            ? 'আধুনিক প্রযুক্তিতে, নিরাপদ লেনদেন'
                            : 'Modern encryption for every transaction'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 shrink-0">
                      <div className="flex flex-col items-center text-center gap-0.5 px-1">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-cyan-400/20 border border-cyan-200/60 flex items-center justify-center shadow-[0_0_14px_rgba(34,211,238,0.45)]">
                          <Database className="w-3.5 h-3.5 text-cyan-200" />
                        </div>
                        <span className="text-[7px] sm:text-[9px] font-semibold text-white leading-tight max-w-[48px] sm:max-w-none">
                          Data Encryption
                        </span>
                      </div>
                      <div className="flex flex-col items-center text-center gap-0.5 px-1 border-x border-cyan-300/25">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-sky-400/20 border border-sky-200/60 flex items-center justify-center shadow-[0_0_14px_rgba(56,189,248,0.45)]">
                          <CloudUpload className="w-3.5 h-3.5 text-sky-200" />
                        </div>
                        <span className="text-[7px] sm:text-[9px] font-semibold text-white leading-tight max-w-[48px] sm:max-w-none">
                          Secure Backup
                        </span>
                      </div>
                      <div className="flex flex-col items-center text-center gap-0.5 px-1">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-emerald-400/20 border border-emerald-200/60 flex items-center justify-center shadow-[0_0_14px_rgba(16,185,129,0.45)]">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                        </div>
                        <span className="text-[7px] sm:text-[9px] font-semibold text-white leading-tight max-w-[48px] sm:max-w-none">
                          Fraud Protection
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          </div>

          {/* 6. সাধারণ জিজ্ঞাসা (FAQ) -> Stacked on Mobile, 3-Column Strip on Laptop */}
          <section id="faq" className="shrink-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-gradient-to-br from-fuchsia-400 to-indigo-600 flex items-center justify-center shadow-[0_0_16px_rgba(217,70,239,0.75)]">
                <HelpCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-white" />
              </div>
              <h2 className="text-xs sm:text-base font-display font-bold text-white">
                {isBn ? 'সাধারণ জিজ্ঞাসা (FAQ)' : 'Frequently Asked Questions'}
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-1.5 lg:gap-3">
              {faqs.map((faq, idx) => {
                const Icon = faq.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveFaqIdx(idx)}
                    style={CRYSTAL_CARD_INNER_STYLE}
                    className="w-full h-8 sm:h-9 px-3 sm:px-3.5 rounded-xl border border-cyan-300/40 hover:border-cyan-200/80 flex items-center justify-between gap-2 text-left shadow-[0_0_18px_rgba(56,189,248,0.2)] transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-md bg-cyan-400/20 border border-cyan-200/50 flex items-center justify-center shrink-0">
                        <Icon className="w-3 h-3 text-cyan-200" />
                      </span>
                      <span className="text-[11px] sm:text-xs font-semibold text-white truncate">
                        {faq.question}
                      </span>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 text-cyan-200 shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>
        </main>

        {/* 7. Radiant Glowing Horizon City Skyline + Laser Horizon Beam + Footer */}
        <footer className="shrink-0 pb-2 sm:pb-3">
          <div className="relative w-full h-10 sm:h-12 pointer-events-none select-none -mb-0.5">
            {!skylineImgErr ? (
              <img
                src={footerSkylineImg}
                alt="Glowing Horizon Skyline"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setSkylineImgErr(true)}
                className="w-full h-full object-cover object-[center_45%] mix-blend-screen brightness-125 contrast-115"
                style={{
                  maskImage:
                    'linear-gradient(to right, rgba(0,0,0,0) 0%, #000 12%, #000 88%, rgba(0,0,0,0) 100%), linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.92) 28%, #000 65%, rgba(0,0,0,0) 100%)',
                  WebkitMaskImage:
                    'linear-gradient(to right, rgba(0,0,0,0) 0%, #000 12%, #000 88%, rgba(0,0,0,0) 100%), linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.92) 28%, #000 65%, rgba(0,0,0,0) 100%)',
                  maskComposite: 'intersect',
                  WebkitMaskComposite: 'source-in',
                }}
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent" />
            )}
            <div className="absolute bottom-1 inset-x-0 h-[2px] bg-gradient-to-r from-transparent via-cyan-300 to-fuchsia-400 shadow-[0_0_24px_rgba(34,211,238,0.95),0_0_16px_rgba(217,70,239,0.8)]" />
          </div>

          <div className="pt-1 space-y-1.5">
            <div className="flex items-center justify-center gap-2.5 text-[10px] sm:text-xs text-white font-semibold">
              <span className="h-[1.5px] w-10 sm:w-20 bg-gradient-to-r from-transparent to-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.85)]" />
              <span onClick={handleOperatorSecretTap} className="select-none cursor-default">
                {t('copy_rights')}
              </span>
              <span className="h-[1.5px] w-10 sm:w-20 bg-gradient-to-l from-transparent to-fuchsia-400 shadow-[0_0_8px_rgba(217,70,239,0.85)]" />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                {socialLinks.map((item, idx) => {
                  const IconComponent = item.icon;
                  return (
                    <a
                      key={idx}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={item.label}
                      className={cn(
                        'w-7 h-7 sm:w-8 sm:h-8 rounded-full border flex items-center justify-center transition-all',
                        item.bg
                      )}
                    >
                      <IconComponent className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </a>
                  );
                })}
                {groupHref && (
                  <a
                    href={groupHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={isBn ? 'কমিউনিটি গ্রুপ' : 'Community Group'}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full border bg-violet-600 border-fuchsia-200/75 text-white hover:brightness-110 shadow-[0_0_20px_rgba(168,85,247,0.85)] flex items-center justify-center transition-all"
                  >
                    <Globe className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </a>
                )}
              </div>

              <div className="flex items-center justify-center gap-x-1.5 sm:gap-x-3 text-[9px] sm:text-xs text-sky-100 min-w-0 truncate">
                <button
                  type="button"
                  onClick={() => setInfoModal('about')}
                  className="hover:text-cyan-300 transition-colors cursor-pointer truncate"
                >
                  {t('about_us')}
                </button>
                <span aria-hidden="true" className="text-cyan-400/60">
                  |
                </span>
                <button
                  type="button"
                  onClick={() => setInfoModal('contact')}
                  className="hover:text-cyan-300 transition-colors cursor-pointer truncate"
                >
                  {t('contact')}
                </button>
                <span aria-hidden="true" className="text-cyan-400/60">
                  |
                </span>
                <button
                  type="button"
                  onClick={() => setInfoModal('terms')}
                  className="hover:text-cyan-300 transition-colors cursor-pointer truncate"
                >
                  {t('terms')}
                </button>
                <span aria-hidden="true" className="text-cyan-400/60">
                  |
                </span>
                <button
                  type="button"
                  onClick={() => setInfoModal('privacy')}
                  className="hover:text-cyan-300 transition-colors cursor-pointer truncate"
                >
                  {t('privacy_policy')}
                </button>
              </div>

              <button
                type="button"
                aria-label="Scroll to top"
                onClick={() => {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  setActiveFaqIdx(null);
                  setMobileMenuOpen(false);
                }}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-gradient-to-br from-cyan-300 via-sky-400 to-blue-600 text-white border border-cyan-100/80 flex items-center justify-center shadow-[0_0_24px_rgba(34,211,238,0.95)] hover:scale-105 transition-transform cursor-pointer shrink-0"
              >
                <ArrowUp className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* FAQ Floating Answer Modal */}
      <AnimatePresence>
        {activeFaqIdx !== null && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveFaqIdx(null)}
              className="absolute inset-0 bg-slate-950/85 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="relative w-full max-w-md bg-[#091542] border border-cyan-300/50 rounded-2xl p-5 sm:p-6 shadow-[0_0_40px_rgba(34,211,238,0.3)] space-y-3 z-10"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-cyan-400/25 border border-cyan-300/50 flex items-center justify-center shrink-0">
                    <HelpCircle className="w-4 h-4 text-cyan-200" />
                  </span>
                  <h3 className="text-base font-display font-bold text-white">
                    {faqs[activeFaqIdx].question}
                  </h3>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setActiveFaqIdx(null)}
                  className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white hover:bg-white/20 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-sky-50 leading-relaxed">
                {faqs[activeFaqIdx].answer}
              </p>
              <div className="pt-2 flex justify-end">
                <Button
                  type="button"
                  onClick={() => setActiveFaqIdx(null)}
                  className="rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 text-white font-bold"
                >
                  {isBn ? 'বুঝেছি' : 'Close'}
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Interactive Rate Calculator Modal */}
      <AnimatePresence>
        {showDemoModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowDemoModal(false)}
              className="absolute inset-0 bg-slate-950/85 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              className="relative w-full max-w-md z-10"
            >
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowDemoModal(false)}
                className="absolute -top-3 -right-3 z-20 w-9 h-9 rounded-full bg-[#091233] border border-cyan-300/40 text-white flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <InstantRateCalculator
                amount={calcAmount}
                onAmountChange={setCalcAmount}
                fromCurrency={calcFromCurrency}
                onFromCurrencyChange={(next) => {
                  setCalcFromCurrency(next);
                  setCalcAmount(String(usdToLocal(100, next) || 100));
                }}
                toCurrency={calcToCurrency}
                onToCurrencyChange={setCalcToCurrency}
                usdRates={usdRates}
                isAuthenticated={Boolean(user)}
                onStartTransfer={handleStartTransfer}
                onViewAllRates={() => {
                  setShowDemoModal(false);
                  navigate('/live-rates');
                }}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Footer Info Modal (About / Contact / Terms / Privacy) */}
      <AnimatePresence>
        {infoModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setInfoModal(null)}
              className="absolute inset-0 bg-slate-950/85 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              className="relative w-full max-w-md bg-[#091542] border border-cyan-300/45 rounded-3xl p-6 sm:p-7 shadow-[0_0_40px_rgba(34,211,238,0.28)] space-y-4 z-10"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-display font-bold text-white">
                  {infoModal === 'about' && t('about_us')}
                  {infoModal === 'contact' && t('contact')}
                  {infoModal === 'terms' && t('terms')}
                  {infoModal === 'privacy' && t('privacy_policy')}
                </h3>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setInfoModal(null)}
                  className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white hover:bg-white/20 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-sky-50 leading-relaxed">
                {infoModal === 'about' && `${t('footer_desc')} ${t('trust_message')}`}
                {infoModal === 'contact' && `${faqs[2].answer} ${t('honesty_motto')}`}
                {infoModal === 'terms' &&
                  (isBn
                    ? 'সকল লেনদেন যাচাইকৃত অ্যাকাউন্ট এবং রিয়েল-টাইম এক্সচেঞ্জ রেটের ভিত্তিতে সম্পন্ন হয়। অর্ডার নিশ্চিত করার আগে প্রাপকের অ্যাকাউন্ট নম্বর ও পরিমাণ যাচাই করুন।'
                    : 'All transfers are processed through verified accounts using live exchange rates. Please verify recipient account numbers and payout amounts before placing an order.')}
                {infoModal === 'privacy' &&
                  `${t('feature_secure_desc')} ${t('fully_verified_hub')}.`}
              </p>
              {infoModal === 'contact' && (
                <div className="flex flex-wrap gap-2">
                  {socialLinks.map((item) => {
                    const Icon = item.icon;
                    return (
                      <a
                        key={item.label}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 rounded-xl border border-cyan-300/35 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20"
                      >
                        <Icon className="w-4 h-4 text-cyan-300" />
                        {item.label}
                      </a>
                    );
                  })}
                  {groupHref && (
                    <a
                      href={groupHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl border border-cyan-300/35 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20"
                    >
                      <Globe className="w-4 h-4 text-cyan-300" />
                      {isBn ? 'কমিউনিটি গ্রুপ' : 'Community Group'}
                    </a>
                  )}
                  {supportEmailAddr && (
                    <a
                      href={`mailto:${supportEmailAddr}`}
                      className="inline-flex items-center gap-2 rounded-xl border border-cyan-300/35 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20"
                    >
                      <span>{supportEmailAddr}</span>
                    </a>
                  )}
                </div>
              )}
              <div className="pt-2 flex justify-end">
                <Button
                  type="button"
                  onClick={() => setInfoModal(null)}
                  className="rounded-xl bg-gradient-to-r from-cyan-400 via-blue-600 to-fuchsia-600 text-white font-bold"
                >
                  {isBn ? 'বুঝেছি' : 'Close'}
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Role Selection Modal (Secret 5-click Logo Entry) */}
      <AnimatePresence>
        {showRoleModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowRoleModal(false)}
              className="absolute inset-0 bg-slate-950/90 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="relative w-full max-w-md bg-[#091542] border border-cyan-300/40 rounded-[2rem] p-8 shadow-2xl overflow-hidden"
            >
              <div className="text-center mb-8">
                <div className="w-14 h-14 bg-gradient-to-br from-cyan-400 to-fuchsia-600 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-cyan-500/30">
                  <Lock className="w-7 h-7 text-white" />
                </div>
                <h2 className="text-2xl font-display font-bold tracking-tight text-white">
                  {t('restrictedArea') || 'Secure Access'}
                </h2>
                <p className="text-sky-200/80 text-xs mt-1 font-medium">
                  {t('authorized_personnel_only')}
                </p>
              </div>

              <div className="mb-6">
                <button
                  type="button"
                  onClick={() => navigate('/secure-admin-login-987')}
                  className="w-full flex flex-col items-center justify-center p-5 bg-white/[0.06] border border-cyan-300/30 rounded-2xl hover:bg-blue-600/20 hover:border-cyan-300/70 transition-all cursor-pointer"
                >
                  <span className="text-2xl mb-2">👑</span>
                  <span className="font-semibold text-sm text-white">{t('admin_panel')}</span>
                </button>
              </div>

              <Button
                variant="ghost"
                onClick={() => setShowRoleModal(false)}
                className="w-full text-sky-200 hover:text-white"
              >
                ← {t('back_to_site')}
              </Button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Hidden Operator Secure Portal Modal (triggered by 5 taps on footer copyright) */}
      <AnimatePresence>
        {showOperatorModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowOperatorModal(false)}
              className="absolute inset-0 bg-slate-950/90 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="relative w-full max-w-sm bg-[#120b2d] border border-fuchsia-400/40 rounded-[2rem] p-8 shadow-2xl overflow-hidden"
            >
              <div className="text-center mb-6">
                <div className="w-14 h-14 bg-gradient-to-br from-fuchsia-500 to-indigo-600 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-fuchsia-500/30">
                  <ShieldCheck className="w-7 h-7 text-white" />
                </div>
                <h2 className="text-xl font-display font-bold tracking-tight text-white">
                  {t('operator_panel') || 'Operator Secure Portal'}
                </h2>
                <p className="text-fuchsia-200/75 text-xs mt-1 font-medium">
                  {t('authorized_personnel_only')}
                </p>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowOperatorModal(false);
                    navigate('/secure-operator-portal-742');
                  }}
                  className="w-full h-12 rounded-2xl bg-gradient-to-r from-fuchsia-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white font-bold text-sm transition-all cursor-pointer shadow-lg shadow-fuchsia-600/25"
                >
                  Enter Operator Portal →
                </button>
                <Button
                  variant="ghost"
                  onClick={() => setShowOperatorModal(false)}
                  className="w-full text-slate-300 hover:text-white"
                >
                  ← {t('back_to_site')}
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
