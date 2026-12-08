import crypto from "crypto";
import { VercelRequest, VercelResponse } from "@vercel/node";
import {
  getSupabaseAdmin,
  getSupabaseConfig,
  resolveUserByIdentifier,
  sha256Hex,
  verifyStatelessToken,
} from "../_lib/authHelpers.js";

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

    // Verify single-use by comparing user's current updated_at in Supabase Auth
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
