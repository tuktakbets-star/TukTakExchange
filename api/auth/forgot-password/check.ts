import { VercelRequest, VercelResponse } from "@vercel/node";
import {
  getSupabaseConfig,
  maskEmail,
  resolveUserByIdentifier,
  resolveUserReferenceFaceImages,
} from "../../_lib/authHelpers.js";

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
