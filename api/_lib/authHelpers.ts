import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

export const getSupabaseConfig = () => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
  return { supabaseUrl, serviceRoleKey, anonKey };
};

export const getSupabaseAdmin = () => {
  const { supabaseUrl, serviceRoleKey, anonKey } = getSupabaseConfig();
  const key = serviceRoleKey || anonKey;
  if (!supabaseUrl || !key) return null;
  return createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
};

export const sha256Hex = (val: string): string =>
  crypto.createHash("sha256").update(val).digest("hex");

export const maskEmail = (email: string): string => {
  const parts = email.split("@");
  if (parts.length !== 2) return "***";
  const [local, domain] = parts;
  if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
};

export const escapeHtml = (unsafe: string): string =>
  unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

// Ephemeral in-memory fallback only if no env secret exists locally;
// on Vercel, SUPABASE_SERVICE_ROLE_KEY / AUTH_TOKEN_SECRET ensures identical key across invocations.
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

const getSigningSecret = (): string => {
  const material =
    process.env.AUTH_TOKEN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.GEMINI_API_KEY ||
    EPHEMERAL_FALLBACK_SECRET;
  return crypto.createHash("sha256").update(`tuktak-auth-v1:${material}`).digest("hex");
};

export const signStatelessToken = (payload: Record<string, any>): string => {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
};

export const verifyStatelessToken = <T extends Record<string, any>>(token: unknown): T | null => {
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

export const getGeminiClient = async () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
};

export const resolveUserByIdentifier = async (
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

export const parseImageDataUri = (raw: unknown): { mimeType: string; data: string } | null => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const data = match[2].replace(/\s+/g, "");
  const approxBytes = Buffer.byteLength(data, "base64");
  if (approxBytes < 1024 || approxBytes > 4 * 1024 * 1024) {
    return null;
  }
  return { mimeType, data };
};

const isPrivateOrLocalHostname = (hostname: string): boolean => {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "0.0.0.0" ||
    lower.endsWith(".local")
  ) {
    return true;
  }
  if (/^10\./.test(lower) || /^192\.168\./.test(lower) || /^169\.254\./.test(lower)) {
    return true;
  }
  const octets = lower.match(/^172\.(\d+)\./);
  if (octets && Number(octets[1]) >= 16 && Number(octets[1]) <= 31) {
    return true;
  }
  return false;
};

const loadImageCandidate = async (candidate: unknown): Promise<{ mimeType: string; data: string } | null> => {
  if (typeof candidate !== "string" || !candidate.trim()) return null;
  const trimmed = candidate.trim();

  if (trimmed.startsWith("data:image/")) {
    return parseImageDataUri(trimmed);
  }

  const { supabaseUrl } = getSupabaseConfig();
  if (trimmed.startsWith("https://")) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" || isPrivateOrLocalHostname(parsed.hostname)) {
        return null;
      }
      const allowedHosts = new Set<string>(["lh3.googleusercontent.com"]);
      if (supabaseUrl) {
        try {
          allowedHosts.add(new URL(supabaseUrl).hostname);
        } catch {}
      }
      if (!allowedHosts.has(parsed.hostname) && !parsed.hostname.endsWith(".googleusercontent.com")) {
        return null;
      }
      const resp = await fetch(parsed.toString(), { signal: AbortSignal.timeout(8000) });
      if (!resp.ok) return null;
      const contentType = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(contentType)) {
        return null;
      }
      const arr = await resp.arrayBuffer();
      if (arr.byteLength < 1024 || arr.byteLength > 4 * 1024 * 1024) return null;
      return {
        mimeType: contentType === "image/jpg" ? "image/jpeg" : contentType,
        data: Buffer.from(arr).toString("base64"),
      };
    } catch {
      return null;
    }
  }

  return null;
};

export const resolveUserReferenceFaceImages = async (
  uid: string,
  email: string
): Promise<Array<{ image: { mimeType: string; data: string }; source: "selfie" | "passport" | "avatar" }>> => {
  const supabase = getSupabaseAdmin();
  if (!supabase) return [];

  let userRow: any = null;
  if (uid) {
    const { data } = await supabase
      .from("users")
      .select("uid, email, kyc_data, selfie_image, photo_url")
      .eq("uid", uid)
      .limit(1)
      .maybeSingle();
    userRow = data;
  } else if (email) {
    const { data } = await supabase
      .from("users")
      .select("uid, email, kyc_data, selfie_image, photo_url")
      .ilike("email", email)
      .limit(1)
      .maybeSingle();
    userRow = data;
  }

  let kycRow: any = null;
  const targetUid = uid || userRow?.uid;
  if (targetUid) {
    const { data } = await supabase
      .from("kyc_submissions")
      .select("selfie_url, passport_url, submitted_at")
      .eq("uid", targetUid)
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    kycRow = data;
  }

  const kycData = userRow?.kyc_data || {};
  const candidates: Array<{ raw: unknown; source: "selfie" | "passport" | "avatar" }> = [
    { raw: kycData.selfieUrl, source: "selfie" },
    { raw: kycData.selfie_url, source: "selfie" },
    { raw: kycData.selfieImage, source: "selfie" },
    { raw: userRow?.selfie_image, source: "selfie" },
    { raw: kycRow?.selfie_url, source: "selfie" },
    { raw: kycData.passportUrl, source: "passport" },
    { raw: kycData.passport_url, source: "passport" },
    { raw: kycRow?.passport_url, source: "passport" },
    { raw: userRow?.photo_url, source: "avatar" },
  ];

  const results: Array<{ image: { mimeType: string; data: string }; source: "selfie" | "passport" | "avatar" }> = [];
  const seenHashes = new Set<string>();

  for (const c of candidates) {
    const loaded = await loadImageCandidate(c.raw);
    if (loaded) {
      const hash = sha256Hex(loaded.data);
      if (!seenHashes.has(hash)) {
        seenHashes.add(hash);
        results.push({ image: loaded, source: c.source });
        if (results.length >= 2) break;
      }
    }
  }

  return results;
};

export const issueAndSendOtpEmail = async (userRecord: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<{ status: number; body: Record<string, any> }> => {
  const supabase = getSupabaseAdmin();
  const { serviceRoleKey } = getSupabaseConfig();
  if (!supabase || !serviceRoleKey) {
    return {
      status: 503,
      body: {
        ok: false,
        success: false,
        error: "Server Supabase service key is not configured.",
      },
    };
  }

  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpFromName = process.env.SMTP_FROM_NAME || "Tuktak Exchange";
  const smtpFromAddress = process.env.SMTP_FROM || smtpUser;

  if (!smtpUser || !smtpPass) {
    return {
      status: 503,
      body: {
        ok: false,
        success: false,
        error: "SMTP email settings (SMTP_USER / SMTP_PASS) are not configured on the server.",
      },
    };
  }

  // Fetch user's current updated_at to bind OTP token as single-use across stateless serverless functions
  const { data: authUserRes } = await supabase.auth.admin.getUserById(userRecord.uid);
  const uAt = authUserRes?.user?.updated_at || "";

  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = sha256Hex(`${userRecord.uid}:${otp}`);
  const otpToken = signStatelessToken({
    typ: "otp_challenge",
    uid: userRecord.uid,
    otpHash,
    uAt,
    exp: Date.now() + 15 * 60 * 1000,
  });

  const safeName = escapeHtml(userRecord.displayName || "গ্রাহক");

  const nodemailerMod = await import("nodemailer");
  const nodemailer = nodemailerMod.default || nodemailerMod;
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });

  await transporter.sendMail({
    from: `"${smtpFromName}" <${smtpFromAddress}>`,
    to: userRecord.email,
    subject: "আপনার Tuktak Exchange-এর পাসওয়ার্ড রিসেট করুন",
    html: `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #0f172a; color: #f8fafc; border-radius: 16px; overflow: hidden; border: 1px solid #1e293b;">
        <div style="background: linear-gradient(135deg, #2563eb, #7c3aed); padding: 24px 28px; text-align: center;">
          <h1 style="margin: 0; font-size: 22px; color: #ffffff; letter-spacing: 0.5px;">Tuktak Exchange</h1>
          <p style="margin: 6px 0 0; font-size: 13px; color: #dbeafe;">পাসওয়ার্ড রিসেট ভেরিফিকেশন কোড</p>
        </div>
        <div style="padding: 28px;">
          <p style="margin: 0 0 12px; font-size: 15px; color: #e2e8f0;">আসসালামু আলাইকুম <strong>${safeName}</strong>,</p>
          <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
            আপনার <strong>Tuktak Exchange</strong> অ্যাকাউন্টের পাসওয়ার্ড রিসেট করুন। নিচের ৬-সংখ্যার ভেরিফিকেশন কোডটি অ্যাপে দিয়ে আপনার নতুন পাসওয়ার্ড সেট করুন:
          </p>
          <div style="background: #1e293b; border: 1px dashed #3b82f6; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 22px;">
            <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #94a3b8; margin-bottom: 6px;">আপনার রিসেট কোড (OTP)</div>
            <div style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #60a5fa; font-family: monospace;">${otp}</div>
          </div>
          <p style="margin: 0 0 8px; font-size: 12px; color: #94a3b8; line-height: 1.5;">
            এই কোডটি আগামী <strong>১৫ মিনিট</strong> পর্যন্ত কার্যকর থাকবে।
          </p>
          <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
            আপনি যদি পাসওয়ার্ড রিসেটের অনুরোধ না করে থাকেন, তবে এই ইমেলটি উপেক্ষা করুন — আপনার অ্যাকাউন্ট সুরক্ষিত থাকবে।
          </p>
        </div>
        <div style="background: #020617; padding: 14px 28px; text-align: center; font-size: 11px; color: #64748b;">
          © ${new Date().getFullYear()} Tuktak Exchange. All rights reserved.
        </div>
      </div>
    `,
  });

  const masked = maskEmail(userRecord.email);
  return {
    status: 200,
    body: {
      ok: true,
      success: true,
      mode: "otp",
      maskedEmail: masked,
      otpToken,
      message: `আপনার ইমেলে (${masked}) ৬-সংখ্যার পাসওয়ার্ড রিসেট কোড পাঠানো হয়েছে।`,
    },
  };
};
