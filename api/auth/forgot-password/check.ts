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

const parseImageDataUri = (raw: unknown): { mimeType: string; data: string } | null => {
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

const resolveUserReferenceFaceImages = async (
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, success: false, error: "Method not allowed" });
  }

  try {
    const { supabaseUrl, serviceRoleKey, anonKey } = getSupabaseConfig();
    if (!supabaseUrl || (!serviceRoleKey && !anonKey)) {
      return res.status(503).json({
        ok: false,
        success: false,
        error: "Server Supabase config unavailable",
      });
    }

    const { identifier } = req.body || {};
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
        error: "এই অ্যাকাউন্ট নম্বর, ফোন নম্বর বা ইমেলের সাথে কোনো অ্যাকাউন্ট পাওয়া যায়নি।",
      });
    }

    const referenceFaces = await resolveUserReferenceFaceImages(userRecord.uid, userRecord.email);
    if (referenceFaces.length === 0) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "এই অ্যাকাউন্টে ফেস ভেরিফিকেশনের জন্য কোনো রেজিস্টার্ড সেলফি বা KYC ছবি পাওয়া যায়নি। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।",
      });
    }

    return res.status(200).json({
      ok: true,
      success: true,
      hasReferencePhoto: true,
      maskedEmail: maskEmail(userRecord.email),
    });
  } catch (err: any) {
    console.error("❌ /api/auth/forgot-password/check error:", err);
    return res.status(500).json({
      ok: false,
      success: false,
      error: err?.message || "Failed to verify account.",
    });
  }
}
