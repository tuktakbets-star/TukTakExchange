import { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig, resolveUserByIdentifier } from "../_lib/authHelpers.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, success: false, error: "Method not allowed" });
  }

  try {
    const { identifier, password } = req.body || {};
    if (typeof identifier !== "string" || typeof password !== "string" || !identifier.trim() || !password) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "Account/Phone number and password are required.",
      });
    }

    const { supabaseUrl, serviceRoleKey, anonKey } = getSupabaseConfig();
    const authKey = anonKey || serviceRoleKey;
    if (!supabaseUrl || !authKey) {
      return res.status(503).json({
        ok: false,
        success: false,
        error: "Server Supabase config unavailable",
      });
    }

    const userRecord = await resolveUserByIdentifier(identifier);
    if (!userRecord?.email) {
      return res.status(401).json({
        ok: false,
        success: false,
        error: "Invalid account/phone number or password",
      });
    }

    const ephemeralAuthClient = createClient(supabaseUrl, authKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await ephemeralAuthClient.auth.signInWithPassword({
      email: userRecord.email,
      password,
    });

    if (error || !data?.session || !data?.user) {
      return res.status(401).json({
        ok: false,
        success: false,
        error: "Invalid account/phone number or password",
      });
    }

    return res.status(200).json({
      ok: true,
      success: true,
      session: data.session,
      user: data.user,
    });
  } catch (err: any) {
    console.error("❌ /api/auth/login error:", err);
    return res.status(500).json({
      ok: false,
      success: false,
      error: err?.message || "Authentication failed",
    });
  }
}
