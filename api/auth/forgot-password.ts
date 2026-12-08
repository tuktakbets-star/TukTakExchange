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

const maskEmail = (email: string): string => {
  const parts = email.split("@");
  if (parts.length !== 2) return "***";
  const [local, domain] = parts;
  if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
};

const escapeHtml = (unsafe: string): string =>
  unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

const getSigningSecret = (): string => {
  const material =
    process.env.AUTH_TOKEN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.GEMINI_API_KEY ||
    EPHEMERAL_FALLBACK_SECRET;
  return crypto.createHash("sha256").update(`tuktak-auth-v1:${material}`).digest("hex");
};

const signStatelessToken = (payload: Record<string, any>): string => {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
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

const issueAndSendOtpEmail = async (userRecord: {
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
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, success: false, error: "Method not allowed" });
  }

  try {
    const { identifier, faceVerificationToken } = req.body || {};
    if (typeof identifier !== "string" || !identifier.trim()) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "Please enter your account number, phone number, or email.",
      });
    }

    const userRecord = await resolveUserByIdentifier(identifier);
    if (!userRecord?.email || !userRecord?.uid) {
      return res.status(404).json({
        ok: false,
        success: false,
        error: "No account found with this account number, phone number, or email.",
      });
    }

    const proof = verifyStatelessToken<{ typ: string; uid: string; exp: number }>(faceVerificationToken);
    if (!proof || proof.typ !== "face_ok" || proof.uid !== userRecord.uid) {
      return res.status(403).json({
        ok: false,
        success: false,
        requireFaceVerification: true,
        error: "প্রথমে ফেস ভেরিফিকেশন সম্পন্ন করুন। (Please complete face verification first.)",
      });
    }

    const dispatchResult = await issueAndSendOtpEmail(userRecord);
    return res.status(dispatchResult.status).json(dispatchResult.body);
  } catch (err: any) {
    console.error("❌ /api/auth/forgot-password error:", err);
    return res.status(500).json({
      ok: false,
      success: false,
      error: err?.message || "Failed to send verification code",
    });
  }
}
