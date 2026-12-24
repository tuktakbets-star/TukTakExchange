import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { supabaseService, where, select } from '../lib/supabaseService';
import { supabase, primeAuthUserCache, clearAuthUserCache } from '../lib/supabase';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Wallet, 
  Mail, 
  Lock, 
  ArrowRight, 
  Chrome, 
  ShieldCheck,
  Phone,
  User,
  CheckCircle2,
  ArrowLeft,
  FileText,
  Camera,
  Gift,
  KeyRound,
  RefreshCw,
  ScanFace,
  Globe2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import BackButton from '../components/BackButton';
import { SENDER_COUNTRIES, PAYOUT_CURRENCIES, getCountryByCodeOrName } from '../lib/currencyConfig';

import { useAuth } from '../hooks/useAuth';

export default function Auth({ defaultAdminMode = false }: { defaultAdminMode?: boolean }) {
  const { user, isAdmin } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const registrationInFlightRef = useRef(false);
  const mfaChallengeRef = useRef(false);
  const { t } = useTranslation();
  const urlRefParam = (!defaultAdminMode ? searchParams.get('ref') : null) || '';
  const [isRegister, setIsRegister] = useState(
    !defaultAdminMode && (searchParams.get('mode') === 'register' || Boolean(urlRefParam))
  );
  const [isForgotMode, setIsForgotMode] = useState(!defaultAdminMode && searchParams.get('mode') === 'forgot');
  const [forgotStep, setForgotStep] = useState<'identifier' | 'face' | 'otp'>('identifier');
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [mfaState, setMfaState] = useState<{ factorId: string; sbUser: any } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [emailOtpState, setEmailOtpState] = useState<{
    purpose: 'login' | 'register';
    email: string;
    maskedEmail: string;
    otpToken: string;
    loginChallenge?: string;
    pendingRegister?: {
      cleanEmail: string;
      cleanPhone: string;
      cleanPassport: string;
    };
  } | null>(null);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailOtpCooldown, setEmailOtpCooldown] = useState(0);

  useEffect(() => {
    if (emailOtpCooldown <= 0) return;
    const id = window.setInterval(() => {
      setEmailOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [emailOtpCooldown]);

  useEffect(() => {
    // If user is already logged in, redirect them based on the entry mode (never interrupt active registration, MFA, or email OTP)
    const mode = searchParams.get('mode');
    if (
      user &&
      mode !== 'register' &&
      !isRegister &&
      !registrationInFlightRef.current &&
      !mfaChallengeRef.current &&
      !mfaState &&
      !emailOtpState
    ) {
      if (defaultAdminMode) {
        if (isAdmin) {
          navigate('/admin-dashboard', { replace: true });
        }
      } else {
        navigate('/dashboard', { replace: true });
      }
    }
  }, [user, isAdmin, navigate, defaultAdminMode, searchParams, isRegister, mfaState, emailOtpState]);
  
  // Form State
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [selectedCountryCode, setSelectedCountryCode] = useState('SA');
  const [nationalityCurrency, setNationalityCurrency] = useState('BDT');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [passportNumber, setPassportNumber] = useState('');
  const [referralCode, setReferralCode] = useState(() => {
    const clean = urlRefParam.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean) {
      try {
        localStorage.setItem('tuktak_pending_ref', clean);
      } catch {}
      return clean;
    }
    try {
      return localStorage.getItem('tuktak_pending_ref') || '';
    } catch {
      return '';
    }
  });
  const [passportPhoto, setPassportPhoto] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);

  const selectedCountry =
    getCountryByCodeOrName(selectedCountryCode) || SENDER_COUNTRIES[0];

  // Forgot Password + Face Verification State
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState('');
  const [faceVerificationToken, setFaceVerificationToken] = useState('');
  const [resetOtpToken, setResetOtpToken] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setCameraStarting(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraError(null);
    setCameraStarting(true);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(t('camera_permission_error'));
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraReady(true);
    } catch (err: any) {
      console.warn('Camera start failed:', err?.message || err);
      setCameraError(t('camera_permission_error'));
    } finally {
      setCameraStarting(false);
    }
  }, [stopCamera, t]);

  useEffect(() => {
    if (isForgotMode && forgotStep === 'face') {
      startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [isForgotMode, forgotStep, startCamera, stopCamera]);

  // Helper to compress and convert image file to Base64 (prevents multi-MB uploads timing out on mobile networks)
  const toBase64 = (file: File): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = error => reject(error);
  });

  const compressImageToDataUrl = async (file: File, maxDim = 1200, quality = 0.78): Promise<string> => {
    try {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Invalid image file'));
          el.src = objectUrl;
        });

        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const targetW = Math.max(1, Math.round((img.width || maxDim) * scale));
        const targetH = Math.max(1, Math.round((img.height || maxDim) * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return await toBase64(file);

        ctx.drawImage(img, 0, 0, targetW, targetH);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        if (compressed && compressed.startsWith('data:image/')) {
          return compressed;
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      // Fall back to raw base64 only if small enough
    }
    return await toBase64(file);
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setAuthError(null);
    try {
      if (isRegister) {
        if (!passportPhoto || !selfie) {
          toast.error(t('kyc_files_required') || 'Please upload both Passport and Selfie');
          return;
        }

        const cleanEmail = email.toLowerCase().trim();
        const cleanPhone = phoneNumber.trim();
        const cleanPassport = passportNumber.trim();

        // Step 1 of Registration: Send 6-digit email verification code from Tuktak Exchange
        const otpResp = await fetch('/api/auth/email-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'send',
            purpose: 'register',
            email: cleanEmail,
            fullName: fullName.trim(),
          }),
          signal: AbortSignal.timeout(20000),
        });
        const otpJson = await otpResp.json().catch(() => null);
        if (!otpResp.ok || !otpJson?.ok || !otpJson?.otpToken) {
          throw new Error(
            otpJson?.error || `ইমেইল ভেরিফিকেশন কোড পাঠানো যায়নি (HTTP ${otpResp.status})`
          );
        }

        setEmailOtpCode('');
        setEmailOtpCooldown(60);
        setEmailOtpState({
          purpose: 'register',
          email: cleanEmail,
          maskedEmail: otpJson.maskedEmail || cleanEmail,
          otpToken: otpJson.otpToken,
          pendingRegister: { cleanEmail, cleanPhone, cleanPassport },
        });
        toast.success(otpJson.message || 'আপনার ইমেইলে ভেরিফিকেশন কোড পাঠানো হয়েছে।');
        return;
      } else {
        // LOGIN MODE (user & admin both verify via email OTP)
        const cleanIdentifier = (defaultAdminMode ? email : loginIdentifier).trim();
        const resp = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: cleanIdentifier, password }),
          signal: AbortSignal.timeout(22000),
        });
        const resJson = await resp.json().catch(() => null);

        if (!resp.ok || !resJson?.ok) {
          if (!resJson && resp.status === 404) {
            throw new Error('Auth API route not found on server (404). Please deploy the latest code.');
          }
          throw new Error(
            resJson?.error ||
              (resp.status >= 500 ? `Server login error (HTTP ${resp.status})` : t('invalid_account_or_password'))
          );
        }

        if (resJson.requiresEmailOtp && resJson.otpToken && resJson.loginChallenge) {
          setEmailOtpCode('');
          setEmailOtpCooldown(60);
          setEmailOtpState({
            purpose: 'login',
            email: cleanIdentifier,
            maskedEmail: resJson.maskedEmail || cleanIdentifier,
            otpToken: resJson.otpToken,
            loginChallenge: resJson.loginChallenge,
          });
          toast.success(resJson.message || 'আপনার ইমেইলে লগইন ভেরিফিকেশন কোড পাঠানো হয়েছে।');
          return;
        }

        if (!resJson.session) {
          throw new Error('Login failed');
        }

        const verifiedAccessToken = resJson.session.access_token;
        if (verifiedAccessToken && resJson.user) {
          primeAuthUserCache(verifiedAccessToken, resJson.user, 20000);
        }
        try {
          const { data: sessData, error: sessError } = await supabase.auth.setSession({
            access_token: verifiedAccessToken,
            refresh_token: resJson.session.refresh_token,
          });
          if (sessError) throw sessError;
          const sbUser = sessData.user || resJson.user;
          if (!sbUser) throw new Error('Login failed');
          await handlePostPasswordAuth(sbUser);
        } finally {
          clearAuthUserCache(verifiedAccessToken);
        }
        return;
      }
    } catch (error: any) {
      const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      const msg = isTimeout
        ? 'সার্ভার/ডাটাবেস থেকে উত্তর আসতে দেরি হচ্ছে। ইন্টারনেট সংযোগ চেক করে আবার চেষ্টা করুন।'
        : error?.message || t('auth_failed');
      if (msg.toLowerCase().includes('invalid') || msg.toLowerCase().includes('password') || msg.toLowerCase().includes('credentials')) {
        console.warn('Auth attempt rejected:', msg);
      } else {
        console.error(error);
      }
      if (msg.includes('already registered')) {
        toast.error(t('email_already_in_use'));
      } else {
        setAuthError(msg);
        toast.error(msg);
      }
    } finally {
      registrationInFlightRef.current = false;
      try {
        sessionStorage.removeItem('tuktak_registering');
      } catch {}
      setLoading(false);
    }
  };

  const handlePostPasswordAuth = async (sbUser: any) => {
    // Skip redundant /auth/v1/user lookup when fresh user payload already shows no verified TOTP factor
    const hasKnownFactors = Array.isArray(sbUser?.factors);
    const knownVerifiedTotp = hasKnownFactors
      ? sbUser.factors.find((f: any) => f?.factor_type === 'totp' && f?.status === 'verified')
      : null;

    if (!hasKnownFactors || knownVerifiedTotp) {
      // Check if account requires TOTP 2FA verification (aal2)
      try {
        const aalResult = await Promise.race([
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
          new Promise<{ data: null }>((resolve) => setTimeout(() => resolve({ data: null }), 4000)),
        ]);
        const aalData = aalResult?.data;
        if (aalData?.nextLevel === 'aal2' && aalData?.currentLevel !== 'aal2') {
          const { data: factors } = await supabase.auth.mfa.listFactors();
          const totpFactor = factors?.totp?.find((f) => f.status === 'verified');
          if (totpFactor) {
            mfaChallengeRef.current = true;
            setMfaCode('');
            setMfaState({ factorId: totpFactor.id, sbUser });
            return;
          }
        }
      } catch {
        // Proceed normally if MFA check is unavailable
      }
    }

    await completeLoginAfterAuth(sbUser);
  };

  const finalizeVerifiedRegistration = async (
    cleanEmail: string,
    cleanPhone: string,
    cleanPassport: string,
    emailOtpVerifiedToken: string
  ) => {
    if (!passportPhoto || !selfie) {
      throw new Error(t('kyc_files_required') || 'Please upload both Passport and Selfie');
    }

    const [passportBase64, selfieBase64] = await Promise.all([
      compressImageToDataUrl(passportPhoto),
      compressImageToDataUrl(selfie),
    ]);

    registrationInFlightRef.current = true;
    try {
      sessionStorage.setItem('tuktak_registering', '1');
      localStorage.setItem('tuktak_nationality_currency', nationalityCurrency);
    } catch {}

    let localSessionId = sessionStorage.getItem('sessionId');
    if (!localSessionId) {
      localSessionId = Math.random().toString(36).substring(2, 15);
      try {
        sessionStorage.setItem('sessionId', localSessionId);
      } catch {}
    }

    const resp = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: cleanEmail,
        password,
        fullName: fullName.trim(),
        phoneNumber: cleanPhone,
        passportNumber: cleanPassport,
        referralCode: referralCode.trim(),
        countryCode: selectedCountry.code,
        country: selectedCountry.name,
        currency: selectedCountry.currency,
        nationalityCurrency,
        passportUrl: passportBase64,
        selfieUrl: selfieBase64,
        localSessionId,
        emailOtpVerifiedToken,
      }),
      signal: AbortSignal.timeout(35000),
    });
    const resJson = await resp.json().catch(() => null);

    if (resp.ok && resJson?.ok && resJson?.session) {
      try {
        sessionStorage.removeItem('tuktak_registering');
        localStorage.removeItem('tuktak_pending_ref');
      } catch {}
      const verifiedRegToken = resJson.session.access_token;
      if (verifiedRegToken && resJson.user) {
        primeAuthUserCache(verifiedRegToken, resJson.user, 20000);
      }
      try {
        const { error: sessErr } = await supabase.auth.setSession({
          access_token: verifiedRegToken,
          refresh_token: resJson.session.refresh_token,
        });
        if (sessErr) throw sessErr;
      } finally {
        clearAuthUserCache(verifiedRegToken);
      }
      setEmailOtpState(null);
      setEmailOtpCode('');
      toast.success(t('register_success'));
      navigate('/dashboard', { replace: true });
      return;
    }

    throw new Error(resJson?.error || `Registration failed (HTTP ${resp.status})`);
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailOtpState) return;
    const cleanCode = emailOtpCode.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      toast.error('অনুগ্রহ করে ৬-সংখ্যার সঠিক কোড লিখুন।');
      return;
    }
    setLoading(true);
    setAuthError(null);
    try {
      if (emailOtpState.purpose === 'login') {
        const resp = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'verify-otp',
            otp: cleanCode,
            otpToken: emailOtpState.otpToken,
            loginChallenge: emailOtpState.loginChallenge,
          }),
          signal: AbortSignal.timeout(15000),
        });
        const resJson = await resp.json().catch(() => null);
        if (!resp.ok || !resJson?.ok || !resJson?.session) {
          throw new Error(resJson?.error || 'কোডটি সঠিক নয়। আবার চেষ্টা করুন।');
        }
        const verifiedAccessToken = resJson.session.access_token;
        if (verifiedAccessToken && resJson.user) {
          primeAuthUserCache(verifiedAccessToken, resJson.user, 20000);
        }
        try {
          const { data: sessData, error: sessError } = await supabase.auth.setSession({
            access_token: verifiedAccessToken,
            refresh_token: resJson.session.refresh_token,
          });
          if (sessError) throw sessError;
          const sbUser = sessData.user || resJson.user;
          if (!sbUser) throw new Error('Login failed');
          setEmailOtpState(null);
          setEmailOtpCode('');
          await handlePostPasswordAuth(sbUser);
        } finally {
          clearAuthUserCache(verifiedAccessToken);
        }
        return;
      }

      // Registration OTP verification
      const verifyResp = await fetch('/api/auth/email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          purpose: 'register',
          email: emailOtpState.email,
          otp: cleanCode,
          otpToken: emailOtpState.otpToken,
        }),
      });
      const verifyJson = await verifyResp.json().catch(() => null);
      if (!verifyResp.ok || !verifyJson?.ok || !verifyJson?.verifiedEmailToken) {
        throw new Error(verifyJson?.error || 'কোডটি সঠিক নয়। আবার চেষ্টা করুন।');
      }

      const pending = emailOtpState.pendingRegister;
      if (!pending) throw new Error('Registration session expired. Please try again.');
      await finalizeVerifiedRegistration(
        pending.cleanEmail,
        pending.cleanPhone,
        pending.cleanPassport,
        verifyJson.verifiedEmailToken
      );
    } catch (err: any) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      const msg = isTimeout
        ? 'সার্ভার থেকে উত্তর আসতে দেরি হচ্ছে। ইন্টারনেট সংযোগ চেক করে আবার চেষ্টা করুন।'
        : err?.message || 'ভেরিফিকেশন ব্যর্থ হয়েছে।';
      setAuthError(msg);
      toast.error(msg);
    } finally {
      registrationInFlightRef.current = false;
      try {
        sessionStorage.removeItem('tuktak_registering');
      } catch {}
      setLoading(false);
    }
  };

  const handleResendEmailOtp = async () => {
    if (!emailOtpState || emailOtpCooldown > 0) return;
    setLoading(true);
    setAuthError(null);
    try {
      if (emailOtpState.purpose === 'login') {
        const resp = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'resend-otp',
            loginChallenge: emailOtpState.loginChallenge,
          }),
        });
        const resJson = await resp.json().catch(() => null);
        if (!resp.ok || !resJson?.ok || !resJson?.otpToken) {
          throw new Error(resJson?.error || 'নতুন কোড পাঠানো যায়নি।');
        }
        setEmailOtpState({
          ...emailOtpState,
          otpToken: resJson.otpToken,
          maskedEmail: resJson.maskedEmail || emailOtpState.maskedEmail,
        });
        setEmailOtpCooldown(60);
        toast.success(resJson.message || 'নতুন ভেরিফিকেশন কোড পাঠানো হয়েছে।');
        return;
      }

      const resp = await fetch('/api/auth/email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send',
          purpose: 'register',
          email: emailOtpState.email,
          fullName: fullName.trim(),
        }),
      });
      const resJson = await resp.json().catch(() => null);
      if (!resp.ok || !resJson?.ok || !resJson?.otpToken) {
        throw new Error(resJson?.error || 'নতুন কোড পাঠানো যায়নি।');
      }
      setEmailOtpState({
        ...emailOtpState,
        otpToken: resJson.otpToken,
        maskedEmail: resJson.maskedEmail || emailOtpState.maskedEmail,
      });
      setEmailOtpCooldown(60);
      toast.success(resJson.message || 'নতুন ভেরিফিকেশন কোড পাঠানো হয়েছে।');
    } catch (err: any) {
      const msg = err?.message || 'নতুন কোড পাঠানো যায়নি।';
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckForgotAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotIdentifier.trim()) {
      toast.error(t('account_or_phone_or_email_placeholder'));
      return;
    }
    setLoading(true);
    setAuthError(null);
    try {
      const resp = await fetch('/api/auth/forgot-password/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        if (!data && resp.status === 404) {
          throw new Error('Auth API (/api/auth) is not deployed yet on this host (404). Push to GitHub & redeploy.');
        }
        throw new Error(data?.error || `Account check failed (HTTP ${resp.status})`);
      }
      setForgotMaskedEmail(data.maskedEmail || '');
      setForgotStep('face');
    } catch (err: any) {
      console.warn('Forgot account check:', err?.message || err);
      toast.error(err?.message || 'Account check failed');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyFaceAndSendCode = async () => {
    if (!videoRef.current || !cameraReady) {
      toast.error(t('camera_permission_error'));
      return;
    }
    setLoading(true);
    setAuthError(null);
    try {
      const video = videoRef.current;
      const srcWidth = video.videoWidth || 640;
      const srcHeight = video.videoHeight || 480;
      const maxWidth = 420;
      const scale = srcWidth > maxWidth ? maxWidth / srcWidth : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(srcWidth * scale);
      canvas.height = Math.round(srcHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to capture image');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const liveSelfie = canvas.toDataURL('image/jpeg', 0.82);

      const resp = await fetch('/api/auth/forgot-password/verify-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: forgotIdentifier.trim(),
          liveSelfie,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || `Face verification failed (HTTP ${resp.status})`);
      }

      setFaceVerificationToken(data.faceVerificationToken || '');
      if (data.otpToken) setResetOtpToken(data.otpToken);
      if (data.maskedEmail) setForgotMaskedEmail(data.maskedEmail);
      stopCamera();
      setForgotStep('otp');
      toast.success(data.message || t('face_verified_code_sent'));
    } catch (err: any) {
      console.warn('Face verification rejected:', err?.message || err);
      toast.error(err?.message || 'Face verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: forgotIdentifier.trim(),
          faceVerificationToken,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || t('reset_link_failed'));
      }
      if (data.otpToken) setResetOtpToken(data.otpToken);
      toast.success(data.message || t('password_reset_otp_sent'));
    } catch (err: any) {
      toast.error(err?.message || t('reset_link_failed'));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast.error(t('password_too_short'));
      return;
    }
    if (newPassword !== confirmNewPassword) {
      toast.error(t('passwords_do_not_match'));
      return;
    }
    setLoading(true);
    try {
      const resp = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: forgotIdentifier.trim(),
          otp: resetOtp.trim(),
          otpToken: resetOtpToken || undefined,
          newPassword,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || `Failed to update password (HTTP ${resp.status})`);
      }
      toast.success(t('password_updated_success'));
      setIsForgotMode(false);
      setForgotStep('identifier');
      setResetOtp('');
      setResetOtpToken('');
      setNewPassword('');
      setConfirmNewPassword('');
      setFaceVerificationToken('');
    } catch (err: any) {
      console.warn('Reset password error:', err?.message || err);
      toast.error(err?.message || 'Failed to update password');
    } finally {
      setLoading(false);
    }
  };

  const completeLoginAfterAuth = async (sbUser: any) => {
    const profileRes = await Promise.race([
      supabaseService.getUserProfileSummary(sbUser.id).catch(() => ({ data: null, error: null })),
      new Promise<{ data: null; error: null }>((resolve) =>
        setTimeout(() => resolve({ data: null, error: null }), 4000)
      ),
    ]);
    const userData = profileRes?.data || null;
    const localSessionId = sessionStorage.getItem('sessionId');

    if (
      !supabaseService.isTableMissing('login_requests') &&
      userData?.sessionStatus === 'active' &&
      userData?.currentSessionId !== localSessionId
    ) {
      const requestId = await supabaseService.addDocument('login_requests', {
        uid: sbUser.id,
        email: sbUser.email,
        device_info: {
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          timestamp: new Date().toISOString()
        },
        status: 'pending'
      });

      if (!requestId) {
        supabaseService.updateDocument('users', sbUser.id, {
          currentSessionId: localSessionId,
          sessionStatus: 'active',
          lastActiveAt: new Date().toISOString()
        }).catch(() => {});
        toast.success(t('login_success'));
        finalizeLogin(sbUser, userData);
        return;
      }

      setLoading(true);
      toast.info("Active session detected. Please approve this login from your other device.");

      const checkApproval = setInterval(async () => {
        const { data: req } = await supabaseService.getDocument('login_requests', requestId);
        if (req?.status === 'approved') {
          clearInterval(checkApproval);
          await supabaseService.updateDocument('users', sbUser.id, {
            currentSessionId: localSessionId,
            sessionStatus: 'active',
            lastActiveAt: new Date().toISOString()
          });
          toast.success(t('login_success'));
          finalizeLogin(sbUser, userData);
        } else if (req?.status === 'rejected') {
          clearInterval(checkApproval);
          setLoading(false);
          toast.error("Login request rejected by the other device.");
          await supabaseService.signOut();
        }
      }, 3000);

      setTimeout(() => {
        clearInterval(checkApproval);
        setLoading(false);
      }, 120000);

      return;
    }

    supabaseService.updateDocument('users', sbUser.id, {
      currentSessionId: localSessionId,
      sessionStatus: 'active',
      lastActiveAt: new Date().toISOString()
    }).catch(() => {});

    toast.success(t('login_success'));
    finalizeLogin(sbUser, userData);
  };

  const handleVerifyMfaLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaState) return;
    const cleanCode = mfaCode.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      toast.error('অনুগ্রহ করে ৬ সংখ্যার সঠিক কোড লিখুন।');
      return;
    }
    setLoading(true);
    setAuthError(null);
    try {
      const { data: challengeData, error: challengeErr } = await supabase.auth.mfa.challenge({
        factorId: mfaState.factorId,
      });
      if (challengeErr || !challengeData?.id) throw challengeErr || new Error('Challenge failed');

      const { error: verifyErr } = await supabase.auth.mfa.verify({
        factorId: mfaState.factorId,
        challengeId: challengeData.id,
        code: cleanCode,
      });
      if (verifyErr) throw verifyErr;

      const sbUser = mfaState.sbUser;
      mfaChallengeRef.current = false;
      setMfaState(null);
      setMfaCode('');
      await completeLoginAfterAuth(sbUser);
    } catch (err: any) {
      setAuthError('কোডটি সঠিক নয়। আপনার অথেনটিকেটর অ্যাপ থেকে নতুন ৬ সংখ্যার কোড দিন।');
      toast.error(err?.message || '2FA verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelMfaLogin = async () => {
    mfaChallengeRef.current = false;
    setMfaState(null);
    setMfaCode('');
    setAuthError(null);
    await supabaseService.signOut().catch(() => {});
  };

  const finalizeLogin = (sbUser: any, userData: any) => {
    if (defaultAdminMode) {
      const adminEmails = [
        'tuktakbets@gmail.com', 
        'shohagrana284650@gmail.com', 
        'shohagrana28465@gmail.com',
        'shohagrana84650@gmail.com', 
        'shohagrana4650@gmail.com', 
        'shohagrana650@gmail.com', 
        'shohagrana60@gmail.com'
      ];
      if (userData?.role === 'admin' || adminEmails.includes(sbUser.email || '')) {
        navigate('/admin-dashboard', { replace: true });
      } else {
        toast.error(t('access_denied_admin'));
        supabaseService.signOut();
      }
    } else {
      navigate('/dashboard', { replace: true });
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    try {
      const { error } = await supabaseService.signInWithGoogle();
      if (error) throw error;
      // Redirect happens via Supabase
    } catch (error: any) {
      console.error(error);
      toast.error(t('google_signin_failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 lg:p-8 relative overflow-x-hidden overflow-y-auto">
      {/* Top Bar for Back Button */}
      <div className="fixed top-0 left-0 w-full p-4 z-50">
        <BackButton />
      </div>

      {/* Background Orbs */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-1/4 -left-20 w-96 h-96 bg-blue-600/20 rounded-full blur-[120px]"></div>
        <div className="absolute bottom-1/4 -right-20 w-96 h-96 bg-purple-600/20 rounded-full blur-[120px]"></div>
      </div>

      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full relative z-10 py-4 md:py-8"
      >
        <Link to="/" className="inline-flex items-center gap-2 text-slate-400 hover:text-white transition-colors mb-8 group">
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
          <span className="text-sm font-bold">{t('backToHome')}</span>
        </Link>

        <div className="text-center mb-10">
          <div className="w-16 h-16 bg-gradient-to-br from-blue-600 to-purple-600 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-2xl shadow-blue-600/20">
            {emailOtpState ? (
              <Mail className="w-8 h-8 text-white" />
            ) : isForgotMode ? (
              forgotStep === 'face' ? <ScanFace className="w-8 h-8 text-white" /> : <KeyRound className="w-8 h-8 text-white" />
            ) : (
              <Wallet className="w-8 h-8 text-white" />
            )}
          </div>
          <h1 className="text-2xl md:text-3xl font-display font-bold text-white mb-2">
            {emailOtpState
              ? 'ইমেইল ভেরিফিকেশন'
              : isForgotMode
              ? forgotStep === 'face'
                ? t('face_verification_title')
                : t('forgot_password')
              : isRegister
              ? t('register_welcome')
              : t('login_welcome')}
          </h1>
          <p className="text-sm md:text-base text-slate-400">
            {emailOtpState
              ? emailOtpState.purpose === 'register'
                ? 'অ্যাকাউন্ট তৈরি সম্পন্ন করতে ইমেইলে পাঠানো ৬-সংখ্যার কোডটি দিন।'
                : 'লগইন সম্পন্ন করতে ইমেইলে পাঠানো ৬-সংখ্যার কোডটি দিন।'
              : isForgotMode
              ? forgotStep === 'face'
                ? t('face_verification_desc')
                : forgotStep === 'otp'
                ? t('password_reset_otp_sent')
                : t('forgot_password_desc')
              : isRegister
              ? t('register_subtitle')
              : t('welcomeMsg')}
          </p>
        </div>

        <div className="glass-dark rounded-[2rem] p-6 md:p-8 border-white/10 shadow-2xl">
          {authError && (
            <div className="mb-6 p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs leading-relaxed">
              <p className="font-bold mb-1">{t('action_required')}:</p>
              {authError}
            </div>
          )}

          {emailOtpState ? (
            <form onSubmit={handleVerifyEmailOtp} className="space-y-5">
              <div className="p-4 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs text-sky-100 flex items-start gap-3">
                <Mail className="w-5 h-5 shrink-0 mt-0.5 text-sky-400" />
                <div className="space-y-1">
                  <p className="font-bold text-white">Tuktak Exchange ভেরিফিকেশন কোড পাঠানো হয়েছে</p>
                  <p className="text-sky-100/85 leading-relaxed">
                    আপনার ইমেইল <span className="font-mono font-bold text-sky-300">{emailOtpState.maskedEmail}</span>-এ একটি ৬-সংখ্যার কোড পাঠানো হয়েছে। কোডটি আগামী ১০ মিনিট কার্যকর থাকবে। ইনবক্সে না পেলে Spam/Junk ফোল্ডার চেক করুন।
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="emailOtpCode" className="text-slate-300 ml-1">
                  ৬-সংখ্যার ইমেইল ভেরিফিকেশন কোড
                </Label>
                <Input
                  id="emailOtpCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={6}
                  placeholder="• • • • • •"
                  required
                  value={emailOtpCode}
                  onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="bg-white/5 border-white/15 h-14 text-center text-2xl font-mono tracking-[0.5em] text-white placeholder:tracking-[0.3em] placeholder:text-slate-600 rounded-xl"
                />
              </div>

              <Button
                type="submit"
                disabled={loading || emailOtpCode.length !== 6}
                className="w-full h-12 bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white rounded-xl font-bold"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : emailOtpState.purpose === 'register' ? (
                  'ভেরিফাই ও অ্যাকাউন্ট তৈরি করুন'
                ) : (
                  'ভেরিফাই ও লগইন করুন'
                )}
              </Button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  disabled={loading || emailOtpCooldown > 0}
                  onClick={handleResendEmailOtp}
                  className="font-semibold text-sky-400 hover:text-sky-300 disabled:text-slate-500 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {emailOtpCooldown > 0
                    ? `${emailOtpCooldown} সেকেন্ড পর আবার পাঠান`
                    : 'নতুন কোড পাঠান'}
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setEmailOtpState(null);
                    setEmailOtpCode('');
                    setAuthError(null);
                  }}
                  className="font-semibold text-slate-400 hover:text-white inline-flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  ফিরে যান
                </button>
              </div>
            </form>
          ) : mfaState ? (
            <form onSubmit={handleVerifyMfaLogin} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                <div>
                  <p className="font-bold">টু-ফ্যাক্টর ভেরিফিকেশন (2FA)</p>
                  <p className="text-emerald-200/80 mt-0.5">
                    আপনার Google Authenticator / Authy অ্যাপ থেকে ৬ সংখ্যার কোড দিন।
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="mfaCode" className="text-slate-300 ml-1">
                  ৬ সংখ্যার কোড
                </Label>
                <Input
                  id="mfaCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="bg-white/5 border-white/15 h-12 text-center text-xl font-mono tracking-[0.45em] text-white"
                />
              </div>
              <Button
                type="submit"
                disabled={loading || mfaCode.length !== 6}
                className="w-full h-12 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl font-bold"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  'যাচাই করে লগইন করুন'
                )}
              </Button>
              <button
                type="button"
                disabled={loading}
                onClick={handleCancelMfaLogin}
                className="w-full text-center text-xs font-bold text-slate-400 hover:text-white py-1"
              >
                বাতিল করে ফিরে যান
              </button>
            </form>
          ) : isForgotMode ? (
            <div className="space-y-5">
              {forgotStep === 'identifier' && (
                <form onSubmit={handleCheckForgotAccount} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="forgotIdentifier" className="text-slate-300 ml-1">
                      {t('account_or_phone_or_email')}
                    </Label>
                    <div className="relative">
                      <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <Input
                        id="forgotIdentifier"
                        type="text"
                        placeholder={t('account_or_phone_or_email_placeholder')}
                        required
                        value={forgotIdentifier}
                        onChange={(e) => setForgotIdentifier(e.target.value)}
                        className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white placeholder:text-slate-600"
                      />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full h-12 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white rounded-xl font-bold group"
                  >
                    {loading ? (
                      <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    ) : (
                      <>
                        <ScanFace className="mr-2 w-4 h-4" />
                        {t('verify_face_btn')}
                        <ArrowRight className="ml-2 w-4 h-4 group-hover:translate-x-1 transition-transform" />
                      </>
                    )}
                  </Button>
                </form>
              )}

              {forgotStep === 'face' && (
                <div className="space-y-4">
                  {forgotMaskedEmail && (
                    <div className="px-4 py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-300 text-center">
                      Account Email: <span className="font-bold text-white">{forgotMaskedEmail}</span>
                    </div>
                  )}

                  <div className="relative w-full aspect-[4/3] bg-slate-900 rounded-2xl overflow-hidden border border-white/10 flex items-center justify-center">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover scale-x-[-1]"
                    />
                    {cameraReady && !cameraError && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <div className="w-44 h-56 rounded-full border-2 border-dashed border-blue-400/70 shadow-[0_0_0_9999px_rgba(2,6,23,0.35)]" />
                      </div>
                    )}
                    {cameraStarting && (
                      <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs">
                        <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                        <span>{t('camera_starting')}</span>
                      </div>
                    )}
                    {cameraError && (
                      <div className="absolute inset-0 bg-slate-950/90 p-6 flex flex-col items-center justify-center text-center gap-3">
                        <Camera className="w-8 h-8 text-red-400" />
                        <p className="text-xs text-red-300 leading-relaxed">{cameraError}</p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={startCamera}
                          className="border-white/15 bg-white/5 hover:bg-white/10 text-white rounded-xl"
                        >
                          <RefreshCw className="w-3.5 h-3.5 mr-2" />
                          {t('retry_camera')}
                        </Button>
                      </div>
                    )}
                  </div>

                  <Button
                    type="button"
                    disabled={loading || !cameraReady || !!cameraError}
                    onClick={handleVerifyFaceAndSendCode}
                    className="w-full h-12 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white rounded-xl font-bold"
                  >
                    {loading ? (
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>{t('verifying_face')}</span>
                      </div>
                    ) : (
                      <>
                        <ShieldCheck className="mr-2 w-4 h-4" />
                        {t('face_verify_and_send_btn')}
                      </>
                    )}
                  </Button>

                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      setForgotStep('identifier');
                    }}
                    className="w-full text-center text-xs text-slate-400 hover:text-white transition-colors py-1"
                  >
                    {t('change_account')}
                  </button>
                </div>
              )}

              {forgotStep === 'otp' && (
                <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300 flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                    <div>
                      <p className="font-bold text-emerald-200">{t('reset_otp_sent_title')}</p>
                      <p className="mt-0.5 text-emerald-300/90">
                        {forgotMaskedEmail ? `${forgotMaskedEmail} - ` : ''}
                        {t('password_reset_otp_sent')}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="resetOtp" className="text-slate-300 ml-1">
                      {t('enter_otp_code')}
                    </Label>
                    <div className="relative">
                      <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <Input
                        id="resetOtp"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder={t('otp_code_placeholder')}
                        required
                        value={resetOtp}
                        onChange={(e) => setResetOtp(e.target.value)}
                        className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white tracking-widest font-mono placeholder:text-slate-600 placeholder:tracking-normal"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="newPassword" className="text-slate-300 ml-1">
                      {t('new_password')}
                    </Label>
                    <div className="relative">
                      <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <Input
                        id="newPassword"
                        type="password"
                        placeholder="••••••••"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white placeholder:text-slate-600"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="confirmNewPassword" className="text-slate-300 ml-1">
                      {t('confirm_password')}
                    </Label>
                    <div className="relative">
                      <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <Input
                        id="confirmNewPassword"
                        type="password"
                        placeholder="••••••••"
                        required
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white placeholder:text-slate-600"
                      />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full h-12 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white rounded-xl font-bold"
                  >
                    {loading ? (
                      <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    ) : (
                      t('update_password_btn')
                    )}
                  </Button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleResendOtp}
                    className="w-full text-center text-xs font-bold text-blue-400 hover:underline py-1"
                  >
                    {t('resend_otp_code')}
                  </button>
                </form>
              )}

              <div className="pt-2 border-t border-white/5 text-center">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setIsForgotMode(false);
                    setForgotStep('identifier');
                  }}
                  className="text-xs font-bold text-slate-400 hover:text-white inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {t('back_to_login')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <form onSubmit={handleAuth} className="space-y-4">
                {isRegister && (
                  <div className="space-y-2">
                    <Label htmlFor="fullName" className="text-slate-300 ml-1">{t('fullName')}</Label>
                    <div className="relative">
                      <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <Input 
                        id="fullName" 
                        type="text" 
                        placeholder="John Doe" 
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white placeholder:text-slate-600"
                      />
                    </div>
                  </div>
                )}

                {isRegister || defaultAdminMode ? (
                  <div className="space-y-2">
                    <Label htmlFor="email" className="text-slate-300 ml-1">{t('email')}</Label>
                    <div className="relative">
                      <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <Input 
                        id="email" 
                        type="email" 
                        placeholder="name@example.com" 
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white placeholder:text-slate-600"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label htmlFor="loginIdentifier" className="text-slate-300 ml-1">{t('account_or_phone')}</Label>
                    <div className="relative">
                      <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <Input 
                        id="loginIdentifier" 
                        type="text" 
                        placeholder={t('account_or_phone_placeholder')} 
                        required
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white placeholder:text-slate-600"
                      />
                    </div>
                  </div>
                )}

                {isRegister && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="countrySelect" className="text-slate-300 ml-1">
                        {t('residence_country') || 'Country of Residence'} ({selectedCountry.currency})
                      </Label>
                      <div className="relative">
                        <Globe2 className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                        <select
                          id="countrySelect"
                          value={selectedCountryCode}
                          onChange={(e) => setSelectedCountryCode(e.target.value)}
                          required
                          className="w-full h-12 pl-12 pr-4 bg-slate-900/90 border border-white/10 rounded-xl text-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-blue"
                        >
                          {SENDER_COUNTRIES.map((country) => (
                            <option key={country.code} value={country.code} className="bg-slate-900 text-white">
                              {country.flag} {country.name} — {country.currency} ({country.symbol})
                            </option>
                          ))}
                        </select>
                      </div>
                      <p className="text-[11px] text-amber-400/90 ml-1 flex items-center gap-1.5">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>
                          {t('country_locked_registration_hint') ||
                            `Wallet will be permanently locked to ${selectedCountry.currency} (${selectedCountry.name}).`}
                        </span>
                      </p>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="nationalityCurrencySelect" className="text-slate-300 ml-1">
                        {t('nationality_currency', 'Nationality Currency')} ({nationalityCurrency})
                      </Label>
                      <select
                        id="nationalityCurrencySelect"
                        value={nationalityCurrency}
                        onChange={(e) => setNationalityCurrency(e.target.value)}
                        className="w-full h-12 px-4 bg-slate-900/90 border border-white/10 rounded-xl text-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-blue"
                      >
                        {PAYOUT_CURRENCIES.map((curr) => (
                          <option key={curr.code} value={curr.code} className="bg-slate-900 text-white">
                            {curr.flag} {curr.name} — {curr.code} ({curr.symbol})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="phone" className="text-slate-300 ml-1">{t('phoneNumber')}</Label>
                      <div className="relative">
                        <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                        <Input 
                          id="phone" 
                          type="tel" 
                          placeholder={selectedCountry.phonePlaceholder} 
                          required
                          value={phoneNumber}
                          onChange={(e) => setPhoneNumber(e.target.value)}
                          className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white placeholder:text-slate-600"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="passport" className="text-slate-300 ml-1">{t('passportNumber')}</Label>
                      <div className="relative">
                        <FileText className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                        <Input 
                          id="passport" 
                          type="text" 
                          placeholder="P1234567" 
                          required
                          value={passportNumber}
                          onChange={(e) => setPassportNumber(e.target.value)}
                          className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white placeholder:text-slate-600"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className="text-slate-300 ml-1">{t('passportPhoto')}</Label>
                        <label className="flex flex-col items-center justify-center h-24 w-full bg-white/5 border border-dashed border-white/10 rounded-xl cursor-pointer hover:bg-white/10 transition-colors">
                          <Camera className="w-5 h-5 text-slate-500 mb-1" />
                          <span className="text-[10px] text-slate-400 text-center px-2">{passportPhoto ? passportPhoto.name : t('upload_photo')}</span>
                          <input type="file" className="hidden" accept="image/*" onChange={(e) => setPassportPhoto(e.target.files?.[0] || null)} required />
                        </label>
                      </div>
                      <div className="space-y-2">
                        <Label className="text-slate-300 ml-1">{t('selfiePhoto')}</Label>
                        <label className="flex flex-col items-center justify-center h-24 w-full bg-white/5 border border-dashed border-white/10 rounded-xl cursor-pointer hover:bg-white/10 transition-colors">
                          <Camera className="w-5 h-5 text-slate-500 mb-1" />
                          <span className="text-[10px] text-slate-400 text-center px-2">{selfie ? selfie.name : t('upload_selfie')}</span>
                          <input type="file" className="hidden" accept="image/*" onChange={(e) => setSelfie(e.target.files?.[0] || null)} required />
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="referral" className="text-slate-300 ml-1">{t('referralCode')} (Optional)</Label>
                      <div className="relative">
                        <Gift className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400" />
                        <Input 
                          id="referral" 
                          type="text" 
                          placeholder="TTXA1B2C3" 
                          value={referralCode}
                          onChange={(e) =>
                            setReferralCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16))
                          }
                          className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white font-mono tracking-wider placeholder:text-slate-600 placeholder:font-sans placeholder:tracking-normal"
                        />
                      </div>
                      {referralCode && (
                        <p className="text-[11px] text-emerald-400 ml-1 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>রেফারেল কোড যুক্ত হয়েছে: {referralCode}</span>
                        </p>
                      )}
                    </div>
                  </>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between ml-1">
                    <Label htmlFor="password" className="text-slate-300">{t('password')}</Label>
                    {!isRegister && !defaultAdminMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setForgotIdentifier(loginIdentifier);
                          setForgotStep('identifier');
                          setIsForgotMode(true);
                        }}
                        className="text-xs font-semibold text-blue-400 hover:text-blue-300 hover:underline transition-colors"
                      >
                        {t('forgot_password')}?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                    <Input 
                      id="password" 
                      type="password" 
                      placeholder="••••••••" 
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="bg-white/5 border-white/10 h-12 pl-12 rounded-xl focus:ring-brand-blue text-white placeholder:text-slate-600"
                    />
                  </div>
                </div>

                <Button 
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white rounded-xl font-bold group"
                >
                  {loading ? (
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <>
                      {isRegister ? t('getStarted') : t('login')}
                      <ArrowRight className="ml-2 w-4 h-4 group-hover:translate-x-1 transition-transform" />
                    </>
                  )}
                </Button>
              </form>

              {!isRegister && (
                <>
                  <div className="relative py-4">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-white/5"></div>
                    </div>
                    <div className="relative flex justify-center text-xs uppercase">
                      <span className="bg-slate-900 px-2 text-slate-500">{t('or_continue_with')}</span>
                    </div>
                  </div>

                  <Button 
                    variant="outline" 
                    onClick={handleGoogleSignIn}
                    disabled={loading}
                    className="w-full h-12 border-white/10 bg-white/5 hover:bg-white/10 text-white rounded-xl flex items-center justify-center gap-3"
                  >
                    <Chrome className="w-5 h-5" />
                    {t('sign_in_google')}
                  </Button>
                </>
              )}
            </>
          )}
        </div>

        {!isForgotMode && (
          <div className="mt-8 text-center">
            <p className="text-slate-400 text-sm">
              {isRegister ? t('already_have_account') : t('dont_have_account')}{' '}
              <button 
                onClick={() => {
                  setIsRegister(!isRegister);
                  setEmailOtpState(null);
                  setEmailOtpCode('');
                  setAuthError(null);
                }}
                className="text-brand-blue font-bold hover:underline"
              >
                {isRegister ? t('login') : t('register')}
              </button>
            </p>
          </div>
        )}

        <div className="mt-12 flex items-center justify-center gap-8 opacity-50 grayscale">
          <img src="https://upload.wikimedia.org/wikipedia/commons/5/5e/Visa_Inc._logo.svg" alt="Visa" className="h-4" />
          <img src="https://upload.wikimedia.org/wikipedia/commons/2/2a/Mastercard-logo.svg" alt="Mastercard" className="h-6" />
          <img src="https://upload.wikimedia.org/wikipedia/commons/b/b5/PayPal.svg" alt="PayPal" className="h-4" />
        </div>
      </motion.div>
    </div>
  );
}
