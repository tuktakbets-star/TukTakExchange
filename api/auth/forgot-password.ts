import { VercelRequest, VercelResponse } from "@vercel/node";
import {
  issueAndSendOtpEmail,
  resolveUserByIdentifier,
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
