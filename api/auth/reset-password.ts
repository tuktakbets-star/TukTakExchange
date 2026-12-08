import crypto from "crypto";
import { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

const getSupabaseConfig = () => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
  return { supabaseUrl, serviceRoleKey, anonKey };
};

const getSupabaseAdmin = () => {
  const { supabaseUrl, serviceRoleKey, anonKey } = getSupabaseConfig();
  const key = serviceRoleKey || anonKey;
  if (!supabaseUrl || !key) return null;
  return createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
};

const sha256Hex = (val: string): string =>
  crypto.createHash("sha256").update(val).digest("hex");

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

const getSigningSecret = (): string => {
  const material =
    process.env.AUTH_TOKEN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.GEMINI_API_KEY ||
    EPHEMERAL_FALLBACK_SECRET;
  return crypto.createHash("sha256").update(`tuktak-auth-v1:${material}`).digest("hex");
};

const verifyStatelessToken = <T extends Record<string, any>>(token: unknown): T | null => {
  if (typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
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

  try {
    const { identifier, otp, otpToken, newPassword } = req.body || {};

    if (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "Password must be between 6 and 128 characters.",
      });
    }

    const supabase = getSupabaseAdmin();
    const { serviceRoleKey } = getSupabaseConfig();
    if (!supabase || !serviceRoleKey) {
      return res.status(503).json({
        ok: false,
        success: false,
        error: "Server admin key not configured.",
      });
    }

    if (typeof identifier !== "string" || typeof otp !== "string" || !identifier.trim() || !otp.trim()) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "Verification code and account identifier are required.",
      });
    }

    const userRecord = await resolveUserByIdentifier(identifier);
    if (!userRecord?.uid) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "Invalid verification code or account.",
      });
    }

    const challenge = verifyStatelessToken<{
      typ: string;
      uid: string;
      otpHash: string;
      uAt: string;
      exp: number;
    }>(otpToken);

    if (!challenge || challenge.typ !== "otp_challenge" || challenge.uid !== userRecord.uid) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "কোডটির মেয়াদ শেষ হয়ে গেছে বা এটি অবৈধ। অনুগ্রহ করে নতুন কোড নিন।",
      });
    }

    const { data: authUserRes } = await supabase.auth.admin.getUserById(userRecord.uid);
    const currentUpdatedAt = authUserRes?.user?.updated_at || "";
    if (challenge.uAt && currentUpdatedAt && challenge.uAt !== currentUpdatedAt) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "এই কোডটি ইতোমধ্যে ব্যবহার করা হয়েছে। অনুগ্রহ করে নতুন কোড নিন।",
      });
    }

    const suppliedHash = Buffer.from(sha256Hex(`${userRecord.uid}:${otp.trim()}`), "hex");
    const storedHash = Buffer.from(challenge.otpHash, "hex");
    if (suppliedHash.length !== storedHash.length || !crypto.timingSafeEqual(suppliedHash, storedHash)) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "ভুল ভেরিফিকেশন কোড। আবার চেষ্টা করুন।",
      });
    }

    const { error } = await supabase.auth.admin.updateUserById(userRecord.uid, {
      password: newPassword,
    });

    if (error) {
      return res.status(400).json({ ok: false, success: false, error: error.message });
    }

    return res.status(200).json({ ok: true, success: true });
  } catch (err: any) {
    console.error("❌ /api/auth/reset-password error:", err);
    return res.status(500).json({
      ok: false,
      success: false,
      error: err?.message || "Failed to reset password",
    });
  }
}
