import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabaseService, where } from '../lib/supabaseService';
import { supabase } from '../lib/supabase';
import { User as SupabaseUser } from '@supabase/supabase-js';
import { toast } from 'sonner';
import {
  getOrCreateDeviceId,
  getOrCreateSessionId,
  registerUserDevice,
  heartbeatUserDevice,
  manageUserDevice,
} from '../lib/deviceTracker';
import { onDeviceControlSignal } from '../lib/liveBus';
import {
  getCountryByCodeOrName,
  hasExplicitCountry,
  PAYOUT_CURRENCIES,
  resolveUserCountry,
  SENDER_COUNTRIES,
  SupportedCountry,
} from '../lib/currencyConfig';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  phoneNumber?: string;
  accountNumber?: string;
  countryCode?: string;
  country?: string;
  currency?: string;
  nationalityCurrency?: string;
  role: 'user' | 'admin' | 'client';
  kycStatus: 'none' | 'pending' | 'submitted' | 'verified' | 'rejected';
  createdAt: string;
  notificationsEnabled?: boolean;
  twoFactorEnabled?: boolean;
  currentSessionId?: string;
  sessionStatus?: 'active' | 'inactive';
  lastActiveAt?: string;
  paymentMethods?: Array<{
    id: string;
    bankName: string;
    accountNumber: string;
    createdAt: string;
  }>;
  kycData?: {
    passportUrl: string;
    selfieUrl: string;
    submittedAt?: string;
    countryCode?: string;
    country?: string;
    currency?: string;
    nationalityCurrency?: string;
  };
}

interface AuthContextType {
  user: SupabaseUser | null;
  profile: UserProfile | null;
  loading: boolean;
  isAdmin: boolean;
  isAuthReady: boolean;
  userCountry: SupportedCountry;
  userCurrency: string;
  nationalityCurrency: string;
  setNationalityCurrency: (curr: string) => Promise<void>;
  needsCountrySelection: boolean;
  lockInitialCountry: (countryCode: string) => Promise<boolean>;
  logout: (soft?: boolean) => Promise<void>;
  pendingLoginRequest: any | null;
  approveLoginRequest: (requestId: string) => Promise<void>;
  rejectLoginRequest: (requestId: string) => Promise<void>;
}

const DEFAULT_COUNTRY = SENDER_COUNTRIES.find((c) => c.code === 'VN')!;

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  isAdmin: false,
  isAuthReady: false,
  userCountry: DEFAULT_COUNTRY,
  userCurrency: DEFAULT_COUNTRY.currency,
  nationalityCurrency: 'BDT',
  setNationalityCurrency: async () => {},
  needsCountrySelection: false,
  lockInitialCountry: async () => false,
  logout: async () => {},
  pendingLoginRequest: null,
  approveLoginRequest: async () => {},
  rejectLoginRequest: async () => {},
});

const ADMIN_EMAILS = [
  'tuktakbets@gmail.com',
  'shohagrana284650@gmail.com',
  'shohagrana28465@gmail.com',
  'shohagrana84650@gmail.com',
  'shohagrana4650@gmail.com',
  'shohagrana650@gmail.com',
  'shohagrana60@gmail.com',
];

const PROFILE_CACHE_PREFIX = 'tuktak_profile_cache_v1_';

function readCachedProfile(uid: string): UserProfile | null {
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.uid === uid) return parsed as UserProfile;
  } catch {}
  return null;
}

function writeCachedProfile(profile: UserProfile | null) {
  if (!profile?.uid) return;
  try {
    const safeSummary: UserProfile = {
      uid: profile.uid,
      email: profile.email,
      displayName: profile.displayName,
      photoURL: profile.photoURL && !profile.photoURL.startsWith('data:') ? profile.photoURL : '',
      phoneNumber: profile.phoneNumber,
      accountNumber: profile.accountNumber,
      countryCode: profile.countryCode,
      country: profile.country,
      currency: profile.currency,
      nationalityCurrency: profile.nationalityCurrency,
      role: profile.role,
      kycStatus: profile.kycStatus,
      createdAt: profile.createdAt,
      notificationsEnabled: profile.notificationsEnabled,
      twoFactorEnabled: profile.twoFactorEnabled,
    };
    localStorage.setItem(`${PROFILE_CACHE_PREFIX}${profile.uid}`, JSON.stringify(safeSummary));
  } catch {}
}

function clearCachedProfile(uid?: string) {
  try {
    if (uid) {
      localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    } else {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(PROFILE_CACHE_PREFIX))
        .forEach((k) => localStorage.removeItem(k));
    }
  } catch {}
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [userWallets, setUserWallets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [pendingLoginRequest, setPendingLoginRequest] = useState<any | null>(null);
  const [localNationalityCurr, setLocalNationalityCurr] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('tuktak_nationality_currency');
      if (saved && PAYOUT_CURRENCIES.some((p) => p.code === saved.toUpperCase())) {
        return saved.toUpperCase();
      }
      const lng = (localStorage.getItem('i18nextLng') || '').toLowerCase();
      if (lng.startsWith('hi') || lng.startsWith('ta')) return 'INR';
      if (lng.startsWith('ur')) return 'PKR';
      if (lng.startsWith('ne')) return 'NPR';
    } catch {}
    return 'BDT';
  });

  const logout = async (soft = false, skipDeviceLogout = false) => {
    try {
      if (!skipDeviceLogout) {
        const { data: sessData } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
        const accessToken = sessData?.session?.access_token;
        if (accessToken) {
          await manageUserDevice(accessToken, 'logout').catch(() => {});
        }
      }
      await supabaseService.signOut();
      clearCachedProfile(user?.id);
      localStorage.removeItem('user');
      localStorage.removeItem('token');
      sessionStorage.removeItem('sessionId');

      if (soft) {
        navigate('/overview');
      } else {
        window.location.href = '/overview';
      }
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  const approveLoginRequest = async (requestId: string) => {
    try {
      await supabaseService.updateDocument('login_requests', requestId, { status: 'approved' });
      setPendingLoginRequest(null);
      await logout(true);
    } catch (error) {
      console.error('Error approving request:', error);
    }
  };

  const rejectLoginRequest = async (requestId: string) => {
    try {
      await supabaseService.updateDocument('login_requests', requestId, { status: 'rejected' });
      setPendingLoginRequest(null);
    } catch (error) {
      console.error('Error rejecting request:', error);
    }
  };

  const setNationalityCurrency = async (curr: string): Promise<void> => {
    const upper = String(curr || 'BDT').toUpperCase();
    const valid = PAYOUT_CURRENCIES.some((p) => p.code === upper) ? upper : 'BDT';
    setLocalNationalityCurr(valid);
    try {
      localStorage.setItem('tuktak_nationality_currency', valid);
    } catch {}

    if (user && profile) {
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              nationalityCurrency: valid,
              kycData: {
                ...(prev.kycData || { passportUrl: '', selfieUrl: '' }),
                nationalityCurrency: valid,
              },
            }
          : prev
      );
      try {
        const { data: fullUser } = await supabaseService.getDocument('users', user.id);
        const existingKyc = fullUser?.kycData || fullUser?.kyc_data || profile.kycData || { passportUrl: '', selfieUrl: '' };
        const updatedKycData = {
          ...existingKyc,
          nationalityCurrency: valid,
        };
        await supabaseService.updateDocument('users', user.id, {
          kycData: updatedKycData,
        });
      } catch (err) {
        console.warn('Failed to persist nationality currency:', err);
      }
    }
  };

  const lockInitialCountry = async (countryCode: string): Promise<boolean> => {
    if (!user || !profile) return false;
    // Prevent non-admin re-selection if country is already explicitly set
    if (hasExplicitCountry(profile)) return false;

    const selected = getCountryByCodeOrName(countryCode);
    if (!selected) return false;

    let baseKycData: any = profile.kycData || { passportUrl: '', selfieUrl: '' };
    try {
      const { data: fullUser } = await supabaseService.getDocument('users', user.id);
      if (fullUser?.kycData || fullUser?.kyc_data) {
        baseKycData = fullUser.kycData || fullUser.kyc_data;
      }
    } catch {}

    const updatedKycData = {
      ...baseKycData,
      countryCode: selected.code,
      country: selected.name,
      currency: selected.currency,
    };

    const res = await supabaseService.updateDocument('users', user.id, {
      countryCode: selected.code,
      country: selected.name,
      currency: selected.currency,
      kycData: updatedKycData,
      updatedAt: new Date().toISOString(),
    });

    if (res.success) {
      await supabaseService.setDocument('wallets', `${user.id}_${selected.currency}`, {
        uid: user.id,
        currency: selected.currency,
        balance: 0,
        updatedAt: new Date().toISOString(),
      });

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              countryCode: selected.code,
              country: selected.name,
              currency: selected.currency,
              kycData: updatedKycData,
            }
          : prev
      );
      return true;
    }
    return false;
  };

  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;
    let unsubscribeRequests: (() => void) | null = null;
    let unsubscribeWallets: (() => void) | null = null;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;
    let authInitTimer: ReturnType<typeof setTimeout> | null = null;
    let deviceHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let unsubscribeDeviceBus: (() => void) | null = null;
    let registeredForToken: string | null = null;
    let cleanupDeviceListeners: (() => void) | null = null;

    getOrCreateSessionId();
    const myDeviceId = getOrCreateDeviceId();

    // Guarantee app boot never stalls forever if Supabase session restore/refresh hangs
    authInitTimer = setTimeout(() => {
      setIsAuthReady(true);
      setLoading(false);
    }, 2200);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (authInitTimer) {
        clearTimeout(authInitTimer);
        authInitTimer = null;
      }
      const sbUser = session?.user || null;
      setUser(sbUser);
      setIsAuthReady(true);

      if (safetyTimer) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }

      if (sbUser) {
        if (unsubscribeProfile) unsubscribeProfile();
        if (unsubscribeRequests) unsubscribeRequests();
        if (unsubscribeWallets) unsubscribeWallets();
        if (deviceHeartbeatTimer) clearInterval(deviceHeartbeatTimer);
        if (cleanupDeviceListeners) {
          cleanupDeviceListeners();
          cleanupDeviceListeners = null;
        }

        const accessToken = session?.access_token || '';
        if (accessToken) {
          let hbInFlight = false;
          let kickedOut = false;

          const checkDeviceAccess = async (isInitial: boolean) => {
            if (kickedOut || (!isInitial && hbInFlight)) return true;
            if (!isInitial) hbInFlight = true;
            try {
              const res = isInitial
                ? await registerUserDevice(accessToken)
                : await heartbeatUserDevice(accessToken);
              if (res.status === 403 && res.data?.code === 'DEVICE_BLOCKED') {
                kickedOut = true;
                toast.error('এই ডিভাইসটি ব্লক করা আছে। অন্য ডিভাইস থেকে আনব্লক করুন।');
                await logout(false, true);
                return false;
              }
              if (res.status === 401 && res.data?.code === 'SESSION_REVOKED') {
                kickedOut = true;
                toast.error('অন্য একটি ডিভাইস থেকে আপনাকে লগআউট করা হয়েছে।');
                await logout(false, true);
                return false;
              }
              return true;
            } finally {
              if (!isInitial) hbInFlight = false;
            }
          };

          if (registeredForToken !== accessToken) {
            registeredForToken = accessToken;
            void checkDeviceAccess(true);
          }

          // Instant < 500ms remote logout/block trigger (always server-verified before kicking out)
          unsubscribeDeviceBus = onDeviceControlSignal((signal) => {
            if (signal.scope !== 'user' || signal.ownerId !== sbUser.id) return;
            const targetsMe =
              signal.action === 'logout_all' ||
              (signal.action === 'logout_others' && signal.actorDeviceId !== myDeviceId) ||
              signal.targetDeviceId === myDeviceId;
            if (targetsMe) {
              void checkDeviceAccess(false);
            }
          });

          // Gentle 30s safety heartbeat fallback while tab is visible (live broadcast handles instant logout)
          deviceHeartbeatTimer = setInterval(() => {
            if (document.visibilityState === 'visible') {
              void checkDeviceAccess(false);
            }
          }, 30_000);
          const onFocus = () => void checkDeviceAccess(false);
          const onVisibility = () => {
            if (document.visibilityState === 'visible') {
              void checkDeviceAccess(false);
            }
          };
          const onPageShow = () => void checkDeviceAccess(false);
          const onOnline = () => void checkDeviceAccess(false);
          window.addEventListener('focus', onFocus);
          document.addEventListener('visibilitychange', onVisibility);
          window.addEventListener('pageshow', onPageShow);
          window.addEventListener('online', onOnline);
          cleanupDeviceListeners = () => {
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pageshow', onPageShow);
            window.removeEventListener('online', onOnline);
          };
        }

        const buildFallbackProfile = (): UserProfile => {
          const metaCountryCode = sbUser.user_metadata?.country_code || sbUser.user_metadata?.country;
          const resolvedMetaCountry = getCountryByCodeOrName(metaCountryCode);
          return {
            uid: sbUser.id,
            email: sbUser.email || '',
            displayName: sbUser.user_metadata?.full_name || sbUser.email?.split('@')[0] || '',
            photoURL: sbUser.user_metadata?.avatar_url || '',
            phoneNumber: '',
            accountNumber: '',
            ...(resolvedMetaCountry
              ? {
                  countryCode: resolvedMetaCountry.code,
                  country: resolvedMetaCountry.name,
                  currency: resolvedMetaCountry.currency,
                  kycData: {
                    passportUrl: '',
                    selfieUrl: '',
                    countryCode: resolvedMetaCountry.code,
                    country: resolvedMetaCountry.name,
                    currency: resolvedMetaCountry.currency,
                  },
                }
              : {}),
            role: ADMIN_EMAILS.includes(sbUser.email || '') ? 'admin' : 'user',
            kycStatus: 'none',
            createdAt: new Date().toISOString(),
          };
        };

        // Hydrate immediately from cached lightweight summary so returning users skip the blocking spinner
        const cached = readCachedProfile(sbUser.id);
        if (cached) {
          setProfile((prev) => prev || cached);
          setLoading(false);
        } else {
          // Never leave cold visitors stuck on "Securing Connection" if network is slow
          safetyTimer = setTimeout(() => {
            setProfile((prev) => prev || buildFallbackProfile());
            setLoading(false);
          }, 1800);
        }

        unsubscribeWallets = supabaseService.subscribeToCollection(
          'wallets',
          [where('uid', '==', sbUser.id)],
          (wData) => {
            setUserWallets(wData || []);
          }
        );

        const applyProfile = async (data: any, error?: any) => {
          if (safetyTimer) {
            clearTimeout(safetyTimer);
            safetyTimer = null;
          }

          if (data) {
            const profileData = data as UserProfile;
            const serverSessionId = profileData.currentSessionId;
            const currentLocalSessionId = sessionStorage.getItem('sessionId');

            if (serverSessionId && currentLocalSessionId && serverSessionId !== currentLocalSessionId) {
              logout(true);
              return;
            }

            setProfile(profileData);
            writeCachedProfile(profileData);
            setLoading(false);

            if (!unsubscribeRequests && !supabaseService.isTableMissing('login_requests')) {
              unsubscribeRequests = supabaseService.subscribeToCollection(
                'login_requests',
                [where('uid', '==', sbUser.id), where('status', '==', 'pending')],
                (requests) => {
                  if (requests && requests.length > 0) {
                    setPendingLoginRequest(requests[0]);
                  } else {
                    setPendingLoginRequest(null);
                  }
                }
              );
            }
          } else if (!error) {
            if (sessionStorage.getItem('tuktak_registering') === '1') {
              return;
            }
            const newProfile = buildFallbackProfile();
            await supabaseService.setDocument('users', sbUser.id, newProfile);
            setProfile(newProfile);
            setLoading(false);
          } else {
            // Network/read error: fall back cleanly without overwriting DB row
            setProfile((prev) => prev || buildFallbackProfile());
            setLoading(false);
          }
        };

        // Fast lightweight fetch (omits multi-MB base64 KYC/passport blobs)
        supabaseService.getUserProfileSummary(sbUser.id).then(({ data, error }) => {
          applyProfile(data, error);
        });

        const profileChannel = (supabase as any)
          .channel(`users:summary:${sbUser.id}:${Math.random().toString(36).slice(2)}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'users', filter: `uid=eq.${sbUser.id}` },
            () => {
              supabaseService.getUserProfileSummary(sbUser.id).then(({ data, error }) => {
                if (data) applyProfile(data, error);
              });
            }
          )
          .subscribe();

        unsubscribeProfile = () => (supabase as any).removeChannel(profileChannel);
      } else {
        if (unsubscribeProfile) unsubscribeProfile();
        if (unsubscribeRequests) unsubscribeRequests();
        if (unsubscribeWallets) unsubscribeWallets();
        if (deviceHeartbeatTimer) clearInterval(deviceHeartbeatTimer);
        if (unsubscribeDeviceBus) unsubscribeDeviceBus();
        if (cleanupDeviceListeners) cleanupDeviceListeners();
        deviceHeartbeatTimer = null;
        unsubscribeDeviceBus = null;
        cleanupDeviceListeners = null;
        registeredForToken = null;
        unsubscribeProfile = null;
        unsubscribeRequests = null;
        unsubscribeWallets = null;
        setUserWallets([]);
        setProfile(null);
        setLoading(false);
      }
    });

    return () => {
      if (authInitTimer) clearTimeout(authInitTimer);
      if (safetyTimer) clearTimeout(safetyTimer);
      if (deviceHeartbeatTimer) clearInterval(deviceHeartbeatTimer);
      if (unsubscribeDeviceBus) unsubscribeDeviceBus();
      if (cleanupDeviceListeners) cleanupDeviceListeners();
      subscription.unsubscribe();
      if (unsubscribeProfile) unsubscribeProfile();
      if (unsubscribeRequests) unsubscribeRequests();
      if (unsubscribeWallets) unsubscribeWallets();
    };
  }, []);

  const isAdmin =
    profile?.role === 'admin' || ADMIN_EMAILS.includes(user?.email || '');

  const userCountry = useMemo(
    () => resolveUserCountry(profile, userWallets),
    [profile, userWallets]
  );

  // Prompt Google OAuth or incomplete new users (never submitted KYC, no explicit country, no pre-existing sender wallet)
  const needsCountrySelection = useMemo(() => {
    if (!user || !profile || isAdmin || loading) return false;
    if (hasExplicitCountry(profile)) return false;
    if (profile.kycStatus && profile.kycStatus !== 'none') return false;
    if (userWallets.some((w) => Number(w.balance || 0) > 0 || w.currency === 'VND')) return false;
    return true;
  }, [user, profile, isAdmin, loading, userWallets]);

  const nationalityCurrency = useMemo(() => {
    const fromProfile =
      profile?.nationalityCurrency ||
      profile?.kycData?.nationalityCurrency ||
      (profile as any)?.kyc_data?.nationalityCurrency ||
      (profile as any)?.kyc_data?.nationality_currency;
    if (fromProfile && PAYOUT_CURRENCIES.some((p) => p.code === String(fromProfile).toUpperCase())) {
      return String(fromProfile).toUpperCase();
    }
    return localNationalityCurr;
  }, [profile, localNationalityCurr]);

  const value: AuthContextType = {
    user,
    profile,
    loading,
    isAdmin,
    isAuthReady,
    userCountry,
    userCurrency: userCountry.currency,
    nationalityCurrency,
    setNationalityCurrency,
    needsCountrySelection,
    lockInitialCountry,
    logout,
    pendingLoginRequest,
    approveLoginRequest,
    rejectLoginRequest,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
