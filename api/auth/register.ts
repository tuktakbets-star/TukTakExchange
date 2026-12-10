import { VercelRequest, VercelResponse } from "@vercel/node";
import { handleRegisterRequest } from "../_lib/registerHandler.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, success: false, error: "Method not allowed" });
  }

  try {
    const result = await handleRegisterRequest((req.body as Record<string, any>) || {});
    return res.status(result.status).json(result.body);
  } catch (err: any) {
    console.error("❌ /api/auth/register error:", err);
    return res.status(500).json({
      ok: false,
      success: false,
      error: err?.message || "Registration failed",
    });
  }
}
