import { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import {
  isSmtpConfigured,
  sealLoginChallenge,
  sendEmailVerificationOtp,
  unsealLoginChallenge,
  verifyEmailOtpChallenge,
} from "../_lib/emailOtpHandler.js";

const getSupabaseConfig = () => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
  return { supabaseUrl, serviceRoleKey, anonKey };
};

const fetchWithTimeout: typeof fetch = (input, init) => {
  if (!init?.signal && typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return fetch(input, { ...init, signal: AbortSignal.timeout(10000) });
  }
  return fetch(input, init);
};

const getSupabaseAdmin = () => {
  const { supabaseUrl, serviceRoleKey, anonKey } = getSupabaseConfig();
  const key = serviceRoleKey || anonKey;
  if (!supabaseUrl || !key) return null;
  return createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchWithTimeout },
  });
};

const resolveUserByIdentifier = async (
  rawIdentifier: string
): Promise<{ uid: string; email: string; displayName: string } | null> => {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const clean = (rawIdentifier || "").trim();
  if (!clean || clean.length > 150) return null;

  if (clean.includes("@")) {
    const lowerEmail = clean.toLowerCase();
    const { data: byEmail } = await supabase
      .from("users")
      .select("uid, email, display_name")
      .ilike("email", lowerEmail)
      .limit(1)
      .maybeSingle();
    if (byEmail?.email && byEmail?.uid) {
      return { uid: byEmail.uid, email: byEmail.email, displayName: byEmail.display_name || "User" };
    }
    return { uid: "", email: lowerEmail, displayName: "User" };
  }

  const stripped = clean.replace(/[\s\-()]/g, "");

  const { data: byAccount } = await supabase
    .from("users")
    .select("uid, email, display_name, account_number, phone_number")
    .eq("account_number", clean)
    .limit(1)
    .maybeSingle();
  if (byAccount?.email) {
    return { uid: byAccount.uid, email: byAccount.email, displayName: byAccount.display_name || "User" };
  }

  const { data: byPhone } = await supabase
    .from("users")
    .select("uid, email, display_name, account_number, phone_number")
    .eq("phone_number", clean)
    .limit(1)
    .maybeSingle();
  if (byPhone?.email) {
    return { uid: byPhone.uid, email: byPhone.email, displayName: byPhone.display_name || "User" };
  }

  if (stripped && stripped !== clean) {
    const { data: byStrippedAcc } = await supabase
      .from("users")
      .select("uid, email, display_name")
      .eq("account_number", stripped)
      .limit(1)
      .maybeSingle();
    if (byStrippedAcc?.email) {
      return { uid: byStrippedAcc.uid, email: byStrippedAcc.email, displayName: byStrippedAcc.display_name || "User" };
    }

    const { data: byStrippedPhone } = await supabase
      .from("users")
      .select("uid, email, display_name")
      .eq("phone_number", stripped)
      .limit(1)
      .maybeSingle();
    if (byStrippedPhone?.email) {
      return { uid: byStrippedPhone.uid, email: byStrippedPhone.email, displayName: byStrippedPhone.display_name || "User" };
    }
  }

  const digitsOnly = clean.replace(/\D/g, "");
  if (digitsOnly.length >= 6) {
    const tailDigits = digitsOnly.slice(-6);
    const { data: candidates } = await supabase
      .from("users")
      .select("uid, email, display_name, account_number, phone_number")
      .ilike("phone_number", `%${tailDigits}%`)
      .limit(20);

    if (candidates && candidates.length > 0) {
      const match = candidates.find((u: any) => {
        const normPhone = (u.phone_number || "").replace(/[\s\-()]/g, "");
        const normAcc = (u.account_number || "").replace(/[\s\-()]/g, "");
        return normPhone === stripped || normAcc === stripped;
      });
      if (match?.email) {
        return { uid: match.uid, email: match.email, displayName: match.display_name || "User" };
      }
      if (digitsOnly.length >= 8) {
        const tail9 = digitsOnly.slice(-9);
        const digitMatches = candidates.filter((u: any) => {
          const pDigits = (u.phone_number || "").replace(/\D/g, "");
          const aDigits = (u.account_number || "").replace(/\D/g, "");
          return (pDigits.length >= 8 && pDigits.slice(-9) === tail9) || (aDigits.length >= 8 && aDigits.slice(-9) === tail9);
        });
        if (digitMatches.length === 1 && digitMatches[0]?.email) {
          return { uid: digitMatches[0].uid, email: digitMatches[0].email, displayName: digitMatches[0].display_name || "User" };
        }
      }
    }

    const { data: accCandidates } = await supabase
      .from("users")
      .select("uid, email, display_name, account_number, phone_number")
      .ilike("account_number", `%${tailDigits}%`)
      .limit(20);

    if (accCandidates && accCandidates.length > 0) {
      const match = accCandidates.find((u: any) => {
        const normPhone = (u.phone_number || "").replace(/[\s\-()]/g, "");
        const normAcc = (u.account_number || "").replace(/[\s\-()]/g, "");
        return normPhone === stripped || normAcc === stripped;
      });
      if (match?.email) {
        return { uid: match.uid, email: match.email, displayName: match.display_name || "User" };
      }
      if (digitsOnly.length >= 8) {
        const tail9 = digitsOnly.slice(-9);
        const digitMatches = accCandidates.filter((u: any) => {
          const pDigits = (u.phone_number || "").replace(/\D/g, "");
          const aDigits = (u.account_number || "").replace(/\D/g, "");
          return (pDigits.length >= 8 && pDigits.slice(-9) === tail9) || (aDigits.length >= 8 && aDigits.slice(-9) === tail9);
        });
        if (digitMatches.length === 1 && digitMatches[0]?.email) {
          return { uid: digitMatches[0].uid, email: digitMatches[0].email, displayName: digitMatches[0].display_name || "User" };
        }
      }
    }
  }

  return null;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, success: false, error: "Method not allowed" });
  }

  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");

  try {
    const body = req.body || {};
    const action = String(body.action || "login").toLowerCase().trim();

    if (action === "verify-otp") {
      const challenge = unsealLoginChallenge(body.loginChallenge);
      if (!challenge) {
        return res.status(401).json({
          ok: false,
          success: false,
          error: "লগইন সেশনের মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে আবার পাসওয়ার্ড দিয়ে লগইন করুন।",
        });
      }
      const check = verifyEmailOtpChallenge({
        otp: String(body.otp || ""),
        otpToken: body.otpToken,
        purpose: "login",
        email: challenge.email,
        uid: challenge.uid,
      });
      if (!check.ok) {
        return res.status(400).json({
          ok: false,
          success: false,
          error: check.error,
        });
      }
      return res.status(200).json({
        ok: true,
        success: true,
        session: challenge.session,
        user: challenge.user,
      });
    }

    if (action === "resend-otp") {
      const challenge = unsealLoginChallenge(body.loginChallenge);
      if (!challenge) {
        return res.status(401).json({
          ok: false,
          success: false,
          error: "লগইন সেশনের মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে আবার পাসওয়ার্ড দিয়ে লগইন করুন।",
        });
      }
      const otpRes = await sendEmailVerificationOtp({
        email: challenge.email,
        displayName: challenge.displayName,
        purpose: "login",
        uid: challenge.uid,
      });
      if (!otpRes.ok) {
        return res.status(otpRes.status || 500).json({
          ok: false,
          success: false,
          smtpConfigured: otpRes.smtpConfigured,
          error: otpRes.error,
        });
      }
      return res.status(200).json({
        ok: true,
        success: true,
        requiresEmailOtp: true,
        maskedEmail: otpRes.maskedEmail,
        otpToken: otpRes.otpToken,
        loginChallenge: body.loginChallenge,
        expiresInSec: otpRes.expiresInSec,
        message: otpRes.message,
      });
    }

    const { identifier, password } = body;
    if (typeof identifier !== "string" || typeof password !== "string" || !identifier.trim() || !password) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "Account/Phone number and password are required.",
      });
    }

    const { supabaseUrl, serviceRoleKey, anonKey } = getSupabaseConfig();
    const authKey = anonKey || serviceRoleKey;
    if (!supabaseUrl || !authKey) {
      return res.status(503).json({
        ok: false,
        success: false,
        error: "Server Supabase config unavailable",
      });
    }

    const userRecord = await resolveUserByIdentifier(identifier);
    if (!userRecord?.email) {
      return res.status(401).json({
        ok: false,
        success: false,
        error: "Invalid account/phone number or password",
      });
    }

    const ephemeralAuthClient = createClient(supabaseUrl, authKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: fetchWithTimeout },
    });

    const { data, error } = await ephemeralAuthClient.auth.signInWithPassword({
      email: userRecord.email,
      password,
    });

    if (error || !data?.session || !data?.user) {
      return res.status(401).json({
        ok: false,
        success: false,
        error: "Invalid account/phone number or password",
      });
    }

    if (!isSmtpConfigured()) {
      return res.status(503).json({
        ok: false,
        success: false,
        smtpConfigured: false,
        error:
          "লগইন ইমেইল ভেরিফিকেশন কোড পাঠানোর জন্য সার্ভারে SMTP_USER এবং SMTP_PASS সেট করা হয়নি।",
      });
    }

    const otpRes = await sendEmailVerificationOtp({
      email: userRecord.email,
      displayName: userRecord.displayName,
      purpose: "login",
      uid: data.user.id,
    });
    if (!otpRes.ok) {
      return res.status(otpRes.status || 500).json({
        ok: false,
        success: false,
        smtpConfigured: otpRes.smtpConfigured,
        error: otpRes.error,
      });
    }

    const loginChallenge = sealLoginChallenge({
      uid: data.user.id,
      email: userRecord.email,
      displayName: userRecord.displayName,
      session: data.session,
      user: data.user,
    });

    return res.status(200).json({
      ok: true,
      success: true,
      requiresEmailOtp: true,
      maskedEmail: otpRes.maskedEmail,
      otpToken: otpRes.otpToken,
      loginChallenge,
      expiresInSec: otpRes.expiresInSec,
      message: otpRes.message,
    });
  } catch (err: any) {
    const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError" || /timeout|522|524/i.test(String(err?.message || ""));
    console.error("❌ /api/auth/login error:", err);
    return res.status(isTimeout ? 504 : 500).json({
      ok: false,
      success: false,
      error: isTimeout
        ? "ডাটাবেস বা সার্ভার (Supabase) সাড়া দিতে দেরি করছে। একটু পর আবার চেষ্টা করুন।"
        : err?.message || "Authentication failed",
    });
  }
}
