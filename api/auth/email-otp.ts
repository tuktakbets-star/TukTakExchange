import { VercelRequest, VercelResponse } from "@vercel/node";
import { handleEmailOtpRoute } from "../_lib/emailOtpHandler.js";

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
    const result = await handleEmailOtpRoute((req.body as Record<string, any>) || {});
    return res.status(result.status).json(result.body);
  } catch (err: any) {
    console.error("❌ /api/auth/email-otp error:", err);
    return res.status(500).json({
      ok: false,
      success: false,
      error: err?.message || "Email verification failed",
    });
  }
}
