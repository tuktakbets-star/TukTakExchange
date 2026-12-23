import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

export type EmailOtpPurpose = "login" | "register";

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const VERIFIED_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_CHALLENGE_TTL_MS = 12 * 60 * 1000; // 12 minutes

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

const getSigningMaterial = (): string =>
  process.env.AUTH_TOKEN_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.GEMINI_API_KEY ||
  EPHEMERAL_FALLBACK_SECRET;

const getSigningSecret = (): string =>
  crypto.createHash("sha256").update(`tuktak-email-otp-v1:${getSigningMaterial()}`).digest("hex");

const getEncryptionKey = (): Buffer =>
  crypto.createHash("sha256").update(`tuktak-login-enc-v1:${getSigningMaterial()}`).digest();

export const sha256Hex = (val: string): string =>
  crypto.createHash("sha256").update(val).digest("hex");

export const maskEmail = (email: string): string => {
  const parts = String(email || "").split("@");
  if (parts.length !== 2) return "***";
  const [local, domain] = parts;
  if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
};

const escapeHtml = (unsafe: string): string =>
  String(unsafe || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

export const isValidEmailFormat = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 150;

export const isSmtpConfigured = (): boolean =>
  Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());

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

/**
 * Encrypts a pending login session strictly on the server using AES-256-GCM.
 * The client only holds opaque ciphertext until the 6-digit email OTP is verified.
 */
export const sealLoginChallenge = (data: {
  uid: string;
  email: string;
  displayName: string;
  session: any;
  user: any;
}): string => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const payload = JSON.stringify({
    ...data,
    exp: Date.now() + LOGIN_CHALLENGE_TTL_MS,
  });
  const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
};

export const unsealLoginChallenge = (
  token: unknown
): { uid: string; email: string; displayName: string; session: any; user: any; exp: number } | null => {
  if (typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const encrypted = Buffer.from(dataB64, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decrypted);
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    if (!parsed.uid || !parsed.email || !parsed.session) return null;
    return parsed;
  } catch {
    return null;
  }
};

const getSupabaseReader = () => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    "";
  if (!supabaseUrl || !key) return null;
  return createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
};

export const checkEmailAvailableForRegistration = async (
  rawEmail: string
): Promise<{ ok: boolean; error?: string }> => {
  const cleanEmail = rawEmail.trim().toLowerCase();
  if (!isValidEmailFormat(cleanEmail)) {
    return { ok: false, error: "সঠিক ইমেইল ঠিকানা দিন।" };
  }
  const supabase = getSupabaseReader();
  if (!supabase) return { ok: true };

  try {
    const { data: matches } = await supabase
      .from("users")
      .select("uid, email, kyc_status, phone_number, role")
      .ilike("email", cleanEmail)
      .limit(3);

    if (matches && matches.length > 0) {
      const existing = matches[0];
      if (existing.role === "admin") {
        return { ok: false, error: "এই ইমেইলটি ইতিমধ্যে ব্যবহৃত হয়েছে।" };
      }
      const isIncomplete = !existing.kyc_status || existing.kyc_status === "none" || !existing.phone_number;
      if (!isIncomplete) {
        return { ok: false, error: "এই ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট খোলা আছে।" };
      }
    }
  } catch {
    // Allow register handler to perform definitive check
  }
  return { ok: true };
};

export interface SendEmailOtpResult {
  ok: boolean;
  otpToken?: string;
  maskedEmail?: string;
  expiresInSec?: number;
  message?: string;
  status?: number;
  smtpConfigured?: boolean;
  error?: string;
}

export interface VerifyEmailOtpResult {
  ok: boolean;
  verifiedEmailToken?: string;
  error?: string;
}

export const sendEmailVerificationOtp = async (params: {
  email: string;
  displayName?: string;
  purpose: EmailOtpPurpose;
  uid?: string;
}): Promise<SendEmailOtpResult> => {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!isValidEmailFormat(cleanEmail)) {
    return {
      ok: false,
      status: 400,
      smtpConfigured: isSmtpConfigured(),
      error: "সঠিক ইমেইল ঠিকানা দিন।",
    };
  }

  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpFromName = process.env.SMTP_FROM_NAME?.trim() || "Tuktak Exchange";
  const smtpFromAddress = process.env.SMTP_FROM?.trim() || smtpUser;

  if (!smtpUser || !smtpPass) {
    return {
      ok: false,
      status: 503,
      smtpConfigured: false,
      error:
        "ইমেইল ভেরিফিকেশন কোড পাঠানোর জন্য সার্ভারে SMTP_USER এবং SMTP_PASS সেট করা হয়নি। অনুগ্রহ করে অ্যাডমিন সেটিংসে SMTP কনফিগার করুন।",
    };
  }

  const otp = crypto.randomInt(100000, 1000000).toString();
  const uidPart = params.uid || "";
  const otpHash = sha256Hex(`${params.purpose}:${cleanEmail}:${uidPart}:${otp}`);
  const otpToken = signStatelessToken({
    typ: "email_otp_challenge",
    purpose: params.purpose,
    email: cleanEmail,
    uid: uidPart,
    otpHash,
    exp: Date.now() + OTP_TTL_MS,
  });

  const isLogin = params.purpose === "login";
  const subject = isLogin
    ? "Tuktak Exchange — আপনার লগইন ভেরিফিকেশন কোড"
    : "Tuktak Exchange — আপনার রেজিস্ট্রেশন ইমেইল ভেরিফিকেশন কোড";
  const heading = isLogin ? "লগইন ইমেইল ভেরিফিকেশন" : "রেজিস্ট্রেশন ইমেইল ভেরিফিকেশন";
  const bodyText = isLogin
    ? "আপনার <strong>Tuktak Exchange</strong> অ্যাকাউন্টে নতুন লগইন অনুরোধ শনাক্ত করা হয়েছে। লগইন সম্পন্ন করতে নিচের ৬-সংখ্যার কোডটি অ্যাপে লিখুন:"
    : "<strong>Tuktak Exchange</strong>-এ অ্যাকাউন্ট খোলার জন্য ধন্যবাদ! আপনার ইমেইল নিশ্চিত করতে নিচের ৬-সংখ্যার ভেরিফিকেশন কোডটি অ্যাপে লিখুন:";
  const safeName = escapeHtml(params.displayName?.trim() || "গ্রাহক");

  try {
    const nodemailerMod = await import("nodemailer");
    const nodemailer = (nodemailerMod as any).default || nodemailerMod;
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 12000,
    });

    await transporter.sendMail({
      from: `"${smtpFromName}" <${smtpFromAddress}>`,
      to: cleanEmail,
      subject,
      html: `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #0f172a; color: #f8fafc; border-radius: 16px; overflow: hidden; border: 1px solid #1e293b;">
          <div style="background: linear-gradient(135deg, #2563eb, #0ea5e9); padding: 24px 28px; text-align: center;">
            <h1 style="margin: 0; font-size: 22px; color: #ffffff; letter-spacing: 0.5px;">Tuktak Exchange</h1>
            <p style="margin: 6px 0 0; font-size: 13px; color: #dbeafe;">${heading}</p>
          </div>
          <div style="padding: 28px;">
            <p style="margin: 0 0 12px; font-size: 15px; color: #e2e8f0;">আসসালামু আলাইকুম <strong>${safeName}</strong>,</p>
            <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.65; color: #cbd5e1;">
              ${bodyText}
            </p>
            <div style="background: #1e293b; border: 1px dashed #38bdf8; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 22px;">
              <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #94a3b8; margin-bottom: 6px;">আপনার ভেরিফিকেশন কোড</div>
              <div style="font-size: 34px; font-weight: 800; letter-spacing: 10px; color: #38bdf8; font-family: monospace;">${otp}</div>
            </div>
            <p style="margin: 0 0 8px; font-size: 12px; color: #94a3b8; line-height: 1.5;">
              এই কোডটি আগামী <strong>১০ মিনিট</strong> পর্যন্ত কার্যকর থাকবে।
            </p>
            <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
              নিরাপত্তার স্বার্থে এই কোডটি কখনো কারো সাথে শেয়ার করবেন না। আপনি এই অনুরোধ না করে থাকলে ইমেলটি উপেক্ষা করুন।
            </p>
          </div>
          <div style="background: #020617; padding: 14px 28px; text-align: center; font-size: 11px; color: #64748b;">
            © ${new Date().getFullYear()} Tuktak Exchange. All rights reserved.
          </div>
        </div>
      `,
    });
  } catch (mailErr: any) {
    console.error("❌ Email OTP send failed:", mailErr?.message || mailErr);
    return {
      ok: false,
      status: 502,
      smtpConfigured: true,
      error: "ইমেইল পাঠানো সম্ভব হয়নি। SMTP সেটিংস বা ইমেইল ঠিকানা যাচাই করে আবার চেষ্টা করুন।",
    };
  }

  const masked = maskEmail(cleanEmail);
  return {
    ok: true,
    otpToken,
    maskedEmail: masked,
    expiresInSec: Math.floor(OTP_TTL_MS / 1000),
    message: `Tuktak Exchange থেকে আপনার ইমেইলে (${masked}) ৬-সংখ্যার ভেরিফিকেশন কোড পাঠানো হয়েছে।`,
  };
};

export const verifyEmailOtpChallenge = (params: {
  otp: string;
  otpToken: unknown;
  purpose: EmailOtpPurpose;
  email: string;
  uid?: string;
}): VerifyEmailOtpResult => {
  const cleanOtp = String(params.otp || "").replace(/\D/g, "").trim();
  const cleanEmail = String(params.email || "").trim().toLowerCase();
  const uidPart = params.uid || "";

  if (cleanOtp.length !== 6) {
    return { ok: false, error: "অনুগ্রহ করে ৬-সংখ্যার সঠিক কোড লিখুন।" };
  }

  const challenge = verifyStatelessToken<{
    typ: string;
    purpose: EmailOtpPurpose;
    email: string;
    uid: string;
    otpHash: string;
    exp: number;
  }>(params.otpToken);

  if (!challenge || challenge.typ !== "email_otp_challenge") {
    return { ok: false, error: "ভেরিফিকেশন কোডের মেয়াদ শেষ হয়ে গেছে। নতুন কোড পাঠান।" };
  }
  if (challenge.purpose !== params.purpose || challenge.email !== cleanEmail) {
    return { ok: false, error: "ভেরিফিকেশন তথ্য মেলেনি। আবার নতুন কোড পাঠান।" };
  }
  if (uidPart && challenge.uid && challenge.uid !== uidPart) {
    return { ok: false, error: "ভেরিফিকেশন তথ্য মেলেনি। আবার লগইন করুন।" };
  }

  const suppliedHash = Buffer.from(sha256Hex(`${params.purpose}:${cleanEmail}:${challenge.uid || ""}:${cleanOtp}`), "hex");
  const storedHash = Buffer.from(String(challenge.otpHash || ""), "hex");
  if (
    suppliedHash.length !== storedHash.length ||
    !crypto.timingSafeEqual(suppliedHash, storedHash)
  ) {
    return { ok: false, error: "ভেরিফিকেশন কোডটি সঠিক নয়। ইমেইল দেখে আবার চেষ্টা করুন।" };
  }

  const verifiedEmailToken = signStatelessToken({
    typ: "email_otp_verified",
    purpose: params.purpose,
    email: cleanEmail,
    uid: challenge.uid || uidPart,
    exp: Date.now() + VERIFIED_TOKEN_TTL_MS,
  });

  return { ok: true, verifiedEmailToken };
};

export const isEmailVerifiedTokenValid = (params: {
  token: unknown;
  purpose: EmailOtpPurpose;
  email: string;
  uid?: string;
}): boolean => {
  const cleanEmail = String(params.email || "").trim().toLowerCase();
  const parsed = verifyStatelessToken<{
    typ: string;
    purpose: EmailOtpPurpose;
    email: string;
    uid?: string;
    exp: number;
  }>(params.token);
  if (!parsed || parsed.typ !== "email_otp_verified") return false;
  if (parsed.purpose !== params.purpose || parsed.email !== cleanEmail) return false;
  if (params.uid && parsed.uid && parsed.uid !== params.uid) return false;
  return true;
};

export const handleEmailOtpRoute = async (body: Record<string, any>): Promise<{
  status: number;
  body: Record<string, any>;
}> => {
  const action = String(body?.action || "send").toLowerCase().trim();
  const purpose = String(body?.purpose || "register").toLowerCase().trim() as EmailOtpPurpose;

  if (purpose !== "register" && purpose !== "login") {
    return { status: 400, body: { ok: false, success: false, error: "Invalid verification purpose." } };
  }

  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!isValidEmailFormat(email)) {
    return { status: 400, body: { ok: false, success: false, error: "সঠিক ইমেইল ঠিকানা দিন।" } };
  }

  if (action === "send") {
    if (purpose === "register") {
      const avail = await checkEmailAvailableForRegistration(email);
      if (!avail.ok) {
        return { status: 409, body: { ok: false, success: false, error: avail.error } };
      }
    }
    const result = await sendEmailVerificationOtp({
      email,
      displayName: typeof body?.fullName === "string" ? body.fullName : undefined,
      purpose,
    });
    if (!result.ok) {
      return {
        status: result.status || 500,
        body: {
          ok: false,
          success: false,
          smtpConfigured: result.smtpConfigured,
          error: result.error,
        },
      };
    }
    return {
      status: 200,
      body: {
        ok: true,
        success: true,
        otpToken: result.otpToken,
        maskedEmail: result.maskedEmail,
        expiresInSec: result.expiresInSec,
        message: result.message,
      },
    };
  }

  if (action === "verify") {
    const check = verifyEmailOtpChallenge({
      otp: String(body?.otp || ""),
      otpToken: body?.otpToken,
      purpose,
      email,
    });
    if (!check.ok) {
      return { status: 400, body: { ok: false, success: false, error: check.error } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        success: true,
        verifiedEmailToken: check.verifiedEmailToken,
        message: "ইমেইল সফলভাবে ভেরিফাই হয়েছে।",
      },
    };
  }

  return { status: 400, body: { ok: false, success: false, error: "Invalid action." } };
};
