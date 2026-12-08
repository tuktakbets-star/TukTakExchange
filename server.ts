import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import cors from "cors";
import fileUpload from "express-fileupload";
import fs from "fs";
import crypto from "crypto";
import nodemailer from "nodemailer";
import { GoogleGenAI, Type } from "@google/genai";
import { verifyFaceLocally } from "./api/_lib/localFaceVerify.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json({ limit: "6mb" }));

  // Setup local uploads storage directory
  const uploadsDir = path.join(process.cwd(), "uploads");
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  // Use fileUpload middleware specifically for the /api/upload route
  app.use("/api/upload", fileUpload({
    limits: { fileSize: 100 * 1024 * 1024 } // 100MB limit for tutorial video and images
  }));

  // Endpoint to handle video and image uploads
  app.post("/api/upload", (req, res) => {
    try {
      if (!req.files || Object.keys(req.files).length === 0) {
        return res.status(400).json({ error: "No files were uploaded." });
      }

      const uploadedFile = req.files.file;
      if (!uploadedFile) {
        return res.status(400).json({ error: "Missing file field." });
      }

      const file = Array.isArray(uploadedFile) ? uploadedFile[0] : uploadedFile;
      const fileExt = path.extname(file.name);
      
      // Use clean unique name
      const uniqueName = `${Date.now()}-${Math.random().toString(36).substring(2, 11)}${fileExt}`;
      const uploadPath = path.join(uploadsDir, uniqueName);

      // Save file data using buffer to avoid cross-device EXDEV rename errors
      if (file.data && Buffer.isBuffer(file.data)) {
        fs.writeFileSync(uploadPath, file.data);
        const fileUrl = `/uploads/${uniqueName}`;
        console.log(`[File Uploaded Success] Name: ${file.name} -> Size: ${file.data.length} bytes -> URL: ${fileUrl}`);
        return res.json({ url: fileUrl });
      } else {
        // Fallback to mv in case data remains empty (e.g. if some options change)
        file.mv(uploadPath, (err) => {
          if (err) {
            console.error("❌ mv error:", err);
            return res.status(500).json({ error: "File move failed", details: err });
          }
          const fileUrl = `/uploads/${uniqueName}`;
          console.log(`[File Uploaded Success via mv] Name: ${file.name} -> Size: ${file.size} bytes -> URL: ${fileUrl}`);
          return res.json({ url: fileUrl });
        });
      }
    } catch (err: any) {
      console.error("❌ Upload endpoint error:", err);
      res.status(500).json({ error: "Server upload error", details: err.message });
    }
  });

  // Serve static uploads
  app.use('/uploads', express.static(uploadsDir));

  // Global Request Logger to help debug API reaching issues
  app.use((req, res, next) => {
    if (req.path.startsWith('/api')) {
      log(`[API Request] ${req.method} ${req.path}`);
    }
    next();
  });

  // Supabase Admin Client
  const supabaseUrl = process.env.VITE_SUPABASE_URL || "";
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "8057725957:AAHTq11nuL7JPjz_t-7OsuvZvfZIVDeEYGU";
  const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || "-1003961332934";

  // Health check
  app.get("/api/health", (req, res) => {
    console.log("HEALTH CHECK REQUEST");
    res.json({ status: "ok", message: "Server is running" });
  });

  // Admin settings update route to bypass RLS using the service role key
  app.post("/api/admin-settings", async (req, res) => {
    try {
      const { key, id, value } = req.body;
      if (!key) {
        return res.status(400).json({ success: false, error: "Missing key parameter" });
      }

      console.log(`[API Admin Settings Server-Side Update] Key: ${key}, ID: ${id}`);

      let dbRes;
      if (id) {
        dbRes = await supabase
          .from("admin_settings")
          .update({ value, updated_at: new Date().toISOString() })
          .eq("id", id)
          .select()
          .maybeSingle();
      } else {
        // Double-check check if key already exists to prevent duplicate key constraints
        const { data: existing } = await supabase
          .from("admin_settings")
          .select("id")
          .eq("key", key)
          .maybeSingle();

        if (existing) {
          dbRes = await supabase
            .from("admin_settings")
            .update({ value, updated_at: new Date().toISOString() })
            .eq("id", existing.id)
            .select()
            .maybeSingle();
        } else {
          dbRes = await supabase
            .from("admin_settings")
            .insert({ key, value, updated_at: new Date().toISOString() })
            .select()
            .maybeSingle();
        }
      }

      if (dbRes.error) {
        console.error("❌ Supabase DB error saving setting:", dbRes.error);
        return res.status(500).json({ success: false, error: dbRes.error.message });
      }

      console.log(`[API Admin Settings Server-Side Success] Saved key: ${key}`);
      return res.json({ success: true, data: dbRes.data });
    } catch (err: any) {
      console.error("❌ Error updating admin setting via server endpoint:", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Admin override user country & wallet currency route
  app.post("/api/admin/override-country", async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const { data: authData, error: authErr } = await supabase.auth.getUser(token);
      const caller = authData?.user;
      if (authErr || !caller) {
        return res.status(401).json({ success: false, error: "Invalid session token" });
      }

      const adminEmails = new Set([
        "tuktakbets@gmail.com",
        "shohagrana284650@gmail.com",
        "shohagrana28465@gmail.com",
        "shohagrana84650@gmail.com",
        "shohagrana4650@gmail.com",
        "shohagrana650@gmail.com",
        "shohagrana60@gmail.com",
      ]);

      let isCallerAdmin = adminEmails.has((caller.email || "").toLowerCase());
      if (!isCallerAdmin) {
        const { data: callerRow } = await supabase
          .from("users")
          .select("role")
          .eq("uid", caller.id)
          .maybeSingle();
        isCallerAdmin = callerRow?.role === "admin";
      }

      if (!isCallerAdmin) {
        return res.status(403).json({ success: false, error: "Forbidden: Admin access required" });
      }

      const { targetUid, countryCode, country, currency } = req.body || {};
      if (!targetUid || !countryCode || !country || !currency) {
        return res.status(400).json({ success: false, error: "Missing required country fields" });
      }

      const { data: existingUser, error: fetchErr } = await supabase
        .from("users")
        .select("uid, kyc_data")
        .eq("uid", targetUid)
        .maybeSingle();

      if (fetchErr || !existingUser) {
        return res.status(404).json({ success: false, error: fetchErr?.message || "User not found" });
      }

      const existingKycData =
        existingUser.kyc_data && typeof existingUser.kyc_data === "object"
          ? existingUser.kyc_data
          : {};

      const mergedKycData = {
        ...existingKycData,
        country_code: countryCode,
        countryCode,
        country,
        currency,
        country_locked: true,
        countryLocked: true,
        country_updated_at: new Date().toISOString(),
      };

      const { data: updatedUser, error: updateErr } = await supabase
        .from("users")
        .update({ kyc_data: mergedKycData })
        .eq("uid", targetUid)
        .select("uid, kyc_data")
        .maybeSingle();

      if (updateErr || !updatedUser) {
        return res.status(500).json({
          success: false,
          error: updateErr?.message || "Failed to update user country in database",
        });
      }

      // Ensure target currency wallet exists
      const targetWalletId = `${targetUid}_${currency}`;
      const { data: existingWallet } = await supabase
        .from("wallets")
        .select("id")
        .eq("id", targetWalletId)
        .maybeSingle();

      if (!existingWallet) {
        await supabase.from("wallets").insert({
          id: targetWalletId,
          uid: targetUid,
          currency,
          balance: 0,
        });
      }

      return res.json({ success: true, kycData: mergedKycData });
    } catch (err: any) {
      console.error("❌ Error overriding user country:", err);
      return res.status(500).json({ success: false, error: err?.message || "Internal server error" });
    }
  });

  // Fast lightweight users + wallets list for AdminUsers (avoids downloading MBs of base64 images on list load)
  let cachedUserSummaryCols: string[] | null = null;
  app.get("/api/admin/users-list", async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const { data: authData, error: authErr } = await supabase.auth.getUser(token);
      const caller = authData?.user;
      if (authErr || !caller) {
        return res.status(401).json({ success: false, error: "Invalid session token" });
      }

      const adminEmails = new Set([
        "tuktakbets@gmail.com",
        "shohagrana284650@gmail.com",
        "shohagrana28465@gmail.com",
        "shohagrana84650@gmail.com",
        "shohagrana4650@gmail.com",
        "shohagrana650@gmail.com",
        "shohagrana60@gmail.com",
      ]);

      let isCallerAdmin = adminEmails.has((caller.email || "").toLowerCase());
      if (!isCallerAdmin) {
        const { data: callerRow } = await supabase
          .from("users")
          .select("role")
          .eq("uid", caller.id)
          .maybeSingle();
        isCallerAdmin = callerRow?.role === "admin";
      }

      if (!isCallerAdmin) {
        return res.status(403).json({ success: false, error: "Forbidden: Admin access required" });
      }

      let cols = cachedUserSummaryCols
        ? [...cachedUserSummaryCols]
        : [
            "uid",
            "email",
            "display_name",
            "full_name",
            "phone_number",
            "account_number",
            "passport_number",
            "role",
            "status",
            "kyc_status",
            "created_at",
            "kyc_country_code:kyc_data->>countryCode",
            "kyc_country_code_alt:kyc_data->>country_code",
            "kyc_country:kyc_data->>country",
            "kyc_currency:kyc_data->>currency",
          ];

      const walletsPromise = supabase
        .from("wallets")
        .select("id, uid, currency, balance, pending_locked");

      let usersRows: any[] = [];
      let usersErr: any = null;

      for (let attempt = 0; attempt < 6; attempt++) {
        const { data, error } = await supabase
          .from("users")
          .select(cols.join(","))
          .order("created_at", { ascending: false });

        if (!error) {
          usersRows = data || [];
          usersErr = null;
          cachedUserSummaryCols = cols;
          break;
        }

        const msg = String(error.message || "");
        const colMatch =
          msg.match(/column\s+(?:users\.)?"?([a-zA-Z0-9_]+)"?\s+does not exist/i) ||
          msg.match(/Could not find the '([^']+)' column/i);

        if (colMatch?.[1]) {
          const badCol = colMatch[1];
          if (badCol === "kyc_data") {
            cols = cols.filter((c) => !c.includes("kyc_data"));
          } else {
            cols = cols.filter((c) => c !== badCol && !c.startsWith(`${badCol}:`));
          }
          usersErr = error;
          continue;
        }

        usersErr = error;
        break;
      }

      if (usersErr) {
        return res.status(500).json({ success: false, error: usersErr.message });
      }

      const { data: walletsRows, error: walletsErr } = await walletsPromise;
      if (walletsErr) {
        console.warn("Wallets query warning in /api/admin/users-list:", walletsErr.message);
      }

      const users = usersRows.map((u: any) => {
        const countryCode = u.country_code || u.kyc_country_code || u.kyc_country_code_alt || undefined;
        const country = u.country || u.kyc_country || undefined;
        const currency = u.currency || u.kyc_currency || undefined;
        const hasCountry = Boolean(countryCode || country || currency);
        return {
          uid: u.uid,
          email: u.email,
          displayName: u.display_name || u.full_name || "",
          fullName: u.full_name || u.display_name || "",
          phoneNumber: u.phone_number || "",
          accountNumber: u.account_number || "",
          passportNumber: u.passport_number || "",
          role: u.role || "user",
          status: u.status || "active",
          kycStatus: u.kyc_status || "none",
          createdAt: u.created_at,
          ...(countryCode ? { countryCode, country_code: countryCode } : {}),
          ...(country ? { country } : {}),
          ...(currency ? { currency } : {}),
          ...(hasCountry
            ? {
                kycData: {
                  ...(countryCode ? { countryCode } : {}),
                  ...(country ? { country } : {}),
                  ...(currency ? { currency } : {}),
                },
              }
            : {}),
        };
      });

      const wallets = (walletsRows || []).map((w: any) => ({
        id: w.id,
        uid: w.uid,
        currency: w.currency,
        balance: Number(w.balance || 0),
        pendingLocked: Number(w.pending_locked || 0),
      }));

      return res.json({ success: true, users, wallets });
    } catch (err: any) {
      console.error("❌ Error in /api/admin/users-list:", err);
      return res.status(500).json({ success: false, error: err?.message || "Internal server error" });
    }
  });

  // Helper to resolve user record from Account Number, Phone Number, or Email
  const resolveUserByIdentifier = async (rawIdentifier: string): Promise<{ uid: string; email: string; displayName: string } | null> => {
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

    // 1. Exact match on account_number or phone_number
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

    // 2. Stripped match (without spaces/dashes/parens)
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

    // 3. Normalized digits match (in case DB stores "+84 123 456 789" and user enters "+84123456789")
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

  const maskEmail = (email: string): string => {
    const parts = email.split("@");
    if (parts.length !== 2) return "***";
    const [local, domain] = parts;
    if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
    return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
  };

  const sha256Hex = (val: string): string => crypto.createHash("sha256").update(val).digest("hex");

  const escapeHtml = (unsafe: string): string =>
    unsafe
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");

  const resolveSafeAppOrigin = (req: express.Request, clientRedirectTo?: unknown): string | undefined => {
    const originHeader = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    const appUrlEnv = process.env.APP_URL && process.env.APP_URL !== "MY_APP_URL" ? process.env.APP_URL : undefined;
    const protocol = (req.headers["x-forwarded-proto"] as string)?.split(",")[0]?.trim() || req.protocol || "https";
    const forwardedHost = (req.headers["x-forwarded-host"] as string)?.split(",")[0]?.trim();
    const hostHeader = req.headers.host;

    const trustedOrigins = new Set<string>();
    if (originHeader) {
      try { trustedOrigins.add(new URL(originHeader).origin); } catch {}
    }
    if (appUrlEnv) {
      try { trustedOrigins.add(new URL(appUrlEnv).origin); } catch {}
    }
    if (forwardedHost) {
      trustedOrigins.add(`${protocol}://${forwardedHost}`);
    }
    if (hostHeader && !hostHeader.startsWith("localhost") && !hostHeader.startsWith("127.0.0.1")) {
      trustedOrigins.add(`${protocol}://${hostHeader}`);
    }

    if (typeof clientRedirectTo === "string") {
      try {
        const parsed = new URL(clientRedirectTo);
        if ((parsed.protocol === "http:" || parsed.protocol === "https:") && trustedOrigins.has(parsed.origin)) {
          return parsed.origin;
        }
      } catch {}
    }

    if (originHeader) {
      try { return new URL(originHeader).origin; } catch {}
    }
    if (appUrlEnv) {
      try { return new URL(appUrlEnv).origin; } catch {}
    }
    if (forwardedHost) return `${protocol}://${forwardedHost}`;
    if (hostHeader) return `${protocol}://${hostHeader}`;
    return undefined;
  };

  // In-memory store for custom SMTP password reset OTPs, tokens, and face verification proofs (hashed with SHA-256)
  const passwordResetStore = new Map<
    string,
    { uid: string; email: string; otpHash: string; tokenHash: string; expiresAt: number; attempts: number; lastRequestedAt: number }
  >();
  const resetTokenToUid = new Map<string, string>();
  const faceVerifiedStore = new Map<
    string,
    { uid: string; tokenHash: string; expiresAt: number }
  >();
  const faceVerificationAttemptStore = new Map<
    string,
    { count: number; windowStart: number; lastAttemptAt: number }
  >();

  const getGeminiClient = () => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      return null;
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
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

    if (trimmed.startsWith("/uploads/")) {
      const fileName = path.basename(trimmed);
      const resolvedPath = path.resolve(uploadsDir, fileName);
      if (!resolvedPath.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolvedPath)) {
        return null;
      }
      const ext = path.extname(fileName).toLowerCase();
      const mimeMap: Record<string, string> = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
      };
      const mimeType = mimeMap[ext];
      if (!mimeType) return null;
      const buf = fs.readFileSync(resolvedPath);
      if (buf.length < 1024 || buf.length > 4 * 1024 * 1024) return null;
      return { mimeType, data: buf.toString("base64") };
    }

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

  const issueAndSendPasswordReset = async (
    userRecord: { uid: string; email: string; displayName: string },
    safeRedirectUrl?: string
  ): Promise<{ status: number; body: Record<string, any> }> => {
    const authKey = process.env.VITE_SUPABASE_ANON_KEY || supabaseServiceKey;
    if (!supabaseUrl || !authKey) {
      return { status: 503, body: { success: false, fallback: true, error: "Server Supabase config unavailable" } };
    }

    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;
    const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    const smtpFromName = process.env.SMTP_FROM_NAME || "Tuktak Exchange";
    const smtpFromAddress = process.env.SMTP_FROM || smtpUser;
    const hasAdminKey = !!process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (smtpUser && smtpPass && hasAdminKey && userRecord.uid) {
      const existing = passwordResetStore.get(userRecord.uid);
      if (existing && Date.now() - existing.lastRequestedAt < 30_000) {
        return {
          status: 429,
          body: {
            success: false,
            error: "অনুগ্রহ করে ৩০ সেকেন্ড অপেক্ষা করে আবার চেষ্টা করুন। (Please wait 30 seconds before requesting again.)",
          },
        };
      }

      if (existing) {
        resetTokenToUid.delete(existing.tokenHash);
      }

      const otp = crypto.randomInt(100000, 1000000).toString();
      const token = crypto.randomBytes(32).toString("hex");
      const otpHash = sha256Hex(otp);
      const tokenHash = sha256Hex(token);

      passwordResetStore.set(userRecord.uid, {
        uid: userRecord.uid,
        email: userRecord.email,
        otpHash,
        tokenHash,
        expiresAt: Date.now() + 15 * 60 * 1000,
        attempts: 0,
        lastRequestedAt: Date.now(),
      });
      resetTokenToUid.set(tokenHash, userRecord.uid);

      const safeName = escapeHtml(userRecord.displayName || "গ্রাহক");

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
          message: `আপনার ইমেলে (${masked}) ৬-সংখ্যার পাসওয়ার্ড রিসেট কোড পাঠানো হয়েছে।`,
        },
      };
    }

    // Fallback: Supabase built-in resetPasswordForEmail
    const ephemeralAuthClient = createClient(supabaseUrl, authKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { error } = await ephemeralAuthClient.auth.resetPasswordForEmail(
      userRecord.email,
      safeRedirectUrl ? { redirectTo: safeRedirectUrl } : undefined
    );

    if (error) {
      return { status: 400, body: { success: false, error: error.message } };
    }

    return {
      status: 200,
      body: {
        ok: true,
        success: true,
        mode: "supabase",
        maskedEmail: maskEmail(userRecord.email),
      },
    };
  };

  // Login endpoint supporting Account Number, Phone Number, or Email
  app.post("/api/auth/login", async (req, res) => {
    try {
      const { identifier, password } = req.body || {};
      if (typeof identifier !== "string" || typeof password !== "string" || !identifier.trim() || !password) {
        return res.status(400).json({ success: false, error: "Account/Phone number and password are required." });
      }

      const authKey = process.env.VITE_SUPABASE_ANON_KEY || supabaseServiceKey;
      if (!supabaseUrl || !authKey) {
        return res.status(503).json({ success: false, fallback: true, error: "Server Supabase config unavailable" });
      }

      const userRecord = await resolveUserByIdentifier(identifier);
      if (!userRecord?.email) {
        return res.status(401).json({ success: false, error: "Invalid account/phone number or password" });
      }

      // Use an ephemeral client with persistSession: false so server admin client is untouched
      const ephemeralAuthClient = createClient(supabaseUrl, authKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });

      const { data, error } = await ephemeralAuthClient.auth.signInWithPassword({
        email: userRecord.email,
        password
      });

      if (error || !data?.session || !data?.user) {
        return res.status(401).json({ success: false, error: "Invalid account/phone number or password" });
      }

      return res.json({
        ok: true,
        success: true,
        session: data.session,
        user: data.user
      });
    } catch (err: any) {
      console.error("❌ /api/auth/login error:", err);
      return res.status(500).json({ success: false, error: err.message || "Authentication failed" });
    }
  });

  // Step 1 of Forgot Password: Check account existence & registered face photo availability (never exposes the reference photo)
  app.post("/api/auth/forgot-password/check", async (req, res) => {
    try {
      const { identifier } = req.body || {};
      if (typeof identifier !== "string" || !identifier.trim()) {
        return res.status(400).json({ success: false, error: "Please enter your account number, phone number, or email." });
      }

      const userRecord = await resolveUserByIdentifier(identifier);
      if (!userRecord?.email || !userRecord?.uid) {
        return res.status(404).json({
          success: false,
          error: "এই অ্যাকাউন্ট নম্বর, ফোন নম্বর বা ইমেলের সাথে কোনো অ্যাকাউন্ট পাওয়া যায়নি।",
        });
      }

      const referenceFaces = await resolveUserReferenceFaceImages(userRecord.uid, userRecord.email);
      if (referenceFaces.length === 0) {
        return res.status(400).json({
          success: false,
          error: "এই অ্যাকাউন্টে ফেস ভেরিফিকেশনের জন্য কোনো রেজিস্টার্ড সেলফি বা KYC ছবি পাওয়া যায়নি। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।",
        });
      }

      return res.json({
        ok: true,
        success: true,
        hasReferencePhoto: true,
        maskedEmail: maskEmail(userRecord.email),
      });
    } catch (err: any) {
      console.error("❌ /api/auth/forgot-password/check error:", err);
      return res.status(500).json({ success: false, error: err.message || "Failed to verify account." });
    }
  });

  // Step 2 of Forgot Password: Compare live camera selfie against stored KYC/profile face using Gemini Vision, then send OTP on match
  app.post("/api/auth/forgot-password/verify-face", async (req, res) => {
    try {
      const { identifier, liveSelfie, liveSelfieBase64, redirectTo } = req.body || {};
      if (typeof identifier !== "string" || !identifier.trim()) {
        return res.status(400).json({ ok: false, success: false, error: "Account number, phone number, or email is required." });
      }

      const liveImage = parseImageDataUri(liveSelfie ?? liveSelfieBase64);
      if (!liveImage) {
        return res.status(400).json({ success: false, error: "অনুগ্রহ করে ক্যামেরা দিয়ে একটি স্পষ্ট ছবি তুলুন।" });
      }

      const userRecord = await resolveUserByIdentifier(identifier);
      if (!userRecord?.email || !userRecord?.uid) {
        return res.status(404).json({
          success: false,
          error: "এই অ্যাকাউন্ট নম্বর, ফোন নম্বর বা ইমেলের সাথে কোনো অ্যাকাউন্ট পাওয়া যায়নি।",
        });
      }

      // Rate limit face verification attempts per user
      const now = Date.now();
      const attemptInfo = faceVerificationAttemptStore.get(userRecord.uid);
      if (attemptInfo) {
        if (now - attemptInfo.windowStart > 15 * 60 * 1000) {
          faceVerificationAttemptStore.delete(userRecord.uid);
        } else {
          if (now - attemptInfo.lastAttemptAt < 4000) {
            return res.status(429).json({
              success: false,
              error: "অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করে আবার চেষ্টা করুন।",
            });
          }
          if (attemptInfo.count >= 6) {
            return res.status(429).json({
              success: false,
              error: "অনেকবার ব্যর্থ চেষ্টা করা হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।",
            });
          }
        }
      }

      const referenceFaces = await resolveUserReferenceFaceImages(userRecord.uid, userRecord.email);
      if (referenceFaces.length === 0) {
        return res.status(400).json({
          success: false,
          error: "এই অ্যাকাউন্টে ফেস ভেরিফিকেশনের জন্য কোনো রেজিস্টার্ড সেলফি বা KYC ছবি পাওয়া যায়নি।",
        });
      }

      let liveOk = false;
      let samePerson = false;
      let confidence = 0;
      let usedLocalFallback = false;
      let refUnreadable = false;

      const ai = getGeminiClient();
      if (ai) {
        try {
          const refLabels = referenceFaces
            .map((r, idx) => `Image ${idx + 1} is the user's registered ${r.source} photo on file.`)
            .join(" ");
          const liveImageNumber = referenceFaces.length + 1;

          const response = await ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: {
              parts: [
                ...referenceFaces.map((r) => ({
                  inlineData: { mimeType: r.image.mimeType, data: r.image.data },
                })),
                { inlineData: { mimeType: liveImage.mimeType, data: liveImage.data } },
                {
                  text:
                    "You are an accurate KYC identity & face verification engine. " +
                    `${refLabels} Image ${liveImageNumber} is a live webcam selfie captured right now. ` +
                    "Important real-world notes: front cameras may horizontally mirror photos; lighting, webcam resolution, hairstyle, facial hair, or glasses may differ between registration/ID photos and a live webcam; and a KYC selfie may show the user holding their passport/ID card. " +
                    `Check carefully: (1) Does Image ${liveImageNumber} show one real, reasonably visible human face looking toward the camera (not blank, covered, or an obvious spoof photo of a screen)? ` +
                    `(2) Is the person in Image ${liveImageNumber} the same individual as the account holder shown in the registered reference image(s) based on facial structure, eyes, nose, mouth, and proportions? ` +
                    "Respond strictly using the JSON schema.",
                },
              ],
            },
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  liveHasClearRealFace: {
                    type: Type.BOOLEAN,
                    description: "True if the live webcam image clearly shows one real human face looking toward the camera.",
                  },
                  isSamePerson: {
                    type: Type.BOOLEAN,
                    description: "True if the live webcam image and the registered reference image(s) depict the same person.",
                  },
                  confidence: {
                    type: Type.NUMBER,
                    description: "Facial match confidence score from 0 to 100.",
                  },
                  reason: {
                    type: Type.STRING,
                    description: "Short plain-language reason for the verification decision.",
                  },
                },
                required: ["liveHasClearRealFace", "isSamePerson", "confidence", "reason"],
              },
            },
          });

          const parsedResult = JSON.parse((response.text ?? "{}").trim());
          liveOk = parsedResult?.liveHasClearRealFace === true;
          samePerson = parsedResult?.isSamePerson === true;
          confidence = Number(parsedResult?.confidence || 0);
        } catch (geminiErr: any) {
          console.warn("⚠️ Gemini face verification unavailable, falling back to local neural verifier:", geminiErr?.message || geminiErr);
          usedLocalFallback = true;
        }
      } else {
        usedLocalFallback = true;
      }

      if (usedLocalFallback) {
        const localResult = await verifyFaceLocally(referenceFaces, liveImage);
        liveOk = localResult.liveHasClearRealFace;
        samePerson = localResult.isSamePerson;
        confidence = localResult.confidence;
        refUnreadable = localResult.reasonCode === "no_ref_face";
      }

      console.log(
        `[FaceVerify] uid=${userRecord.uid} engine=${usedLocalFallback ? "local-neural" : "gemini"} refs=${referenceFaces.map((r) => r.source).join(",")} liveOk=${liveOk} samePerson=${samePerson} confidence=${confidence}`
      );

      if (refUnreadable) {
        return res.status(400).json({
          ok: false,
          success: false,
          faceVerified: false,
          error: "রেজিস্টার্ড KYC ছবিটি স্পষ্ট নয় বা সাপোর্টেড ফরম্যাটে নেই। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।",
        });
      }

      if (!liveOk || !samePerson || confidence < 60) {
        const cur = faceVerificationAttemptStore.get(userRecord.uid);
        faceVerificationAttemptStore.set(userRecord.uid, {
          count: (cur && now - cur.windowStart <= 15 * 60 * 1000 ? cur.count : 0) + 1,
          windowStart: cur && now - cur.windowStart <= 15 * 60 * 1000 ? cur.windowStart : now,
          lastAttemptAt: now,
        });

        const failMessage = !liveOk
          ? "ক্যামেরায় আপনার মুখ স্পষ্টভাবে দেখা যাচ্ছে না। অনুগ্রহ করে পর্যাপ্ত আলোতে ক্যামেরার দিকে তাকিয়ে আবার চেষ্টা করুন।"
          : "ফেস ম্যাচ করেনি। অনুগ্রহ করে অ্যাকাউন্টের মূল মালিকের চেহারা স্পষ্টভাবে দেখিয়ে আবার চেষ্টা করুন।";

        return res.status(401).json({
          ok: false,
          success: false,
          faceVerified: false,
          error: failMessage,
        });
      }

      // Face verification succeeded! Clear failed attempt counter and issue a 10-minute verification proof token
      faceVerificationAttemptStore.delete(userRecord.uid);
      const faceVerificationToken = crypto.randomBytes(32).toString("hex");
      faceVerifiedStore.set(userRecord.uid, {
        uid: userRecord.uid,
        tokenHash: sha256Hex(faceVerificationToken),
        expiresAt: now + 10 * 60 * 1000,
      });

      const safeOrigin = resolveSafeAppOrigin(req, redirectTo);
      const safeRedirectUrl = safeOrigin ? `${safeOrigin}/auth?mode=reset-password` : undefined;
      const dispatchResult = await issueAndSendPasswordReset(userRecord, safeRedirectUrl);

      return res.status(dispatchResult.status).json({
        ...dispatchResult.body,
        ok: dispatchResult.status < 400,
        faceVerified: true,
        faceVerificationToken,
      });
    } catch (err: any) {
      console.error("❌ /api/auth/forgot-password/verify-face error:", err);
      const status = err?.status === 429 ? 429 : 500;
      return res.status(status).json({
        success: false,
        error: err?.message || "Face verification failed. Please try again.",
      });
    }
  });

  // Forgot Password / Resend OTP endpoint (requires completed faceVerificationToken)
  app.post("/api/auth/forgot-password", async (req, res) => {
    try {
      const { identifier, redirectTo, faceVerificationToken } = req.body || {};
      if (typeof identifier !== "string" || !identifier.trim()) {
        return res.status(400).json({ success: false, error: "Please enter your account number, phone number, or email." });
      }

      const userRecord = await resolveUserByIdentifier(identifier);
      if (!userRecord?.email || !userRecord?.uid) {
        return res.status(404).json({ success: false, error: "No account found with this account number, phone number, or email." });
      }

      // Enforce face verification proof before issuing/resending reset code
      if (typeof faceVerificationToken !== "string" || !faceVerificationToken.trim()) {
        return res.status(403).json({
          success: false,
          requireFaceVerification: true,
          error: "প্রথমে ফেস ভেরিফিকেশন সম্পন্ন করুন। (Please complete face verification first.)",
        });
      }

      const proof = faceVerifiedStore.get(userRecord.uid);
      if (!proof || Date.now() > proof.expiresAt) {
        if (proof) faceVerifiedStore.delete(userRecord.uid);
        return res.status(403).json({
          success: false,
          requireFaceVerification: true,
          error: "ফেস ভেরিফিকেশনের সময় শেষ হয়েছে। অনুগ্রহ করে আবার ফেস ভেরিফিকেশন করুন।",
        });
      }

      const suppliedHash = Buffer.from(sha256Hex(faceVerificationToken.trim()), "hex");
      const storedHash = Buffer.from(proof.tokenHash, "hex");
      if (suppliedHash.length !== storedHash.length || !crypto.timingSafeEqual(suppliedHash, storedHash)) {
        return res.status(403).json({
          success: false,
          requireFaceVerification: true,
          error: "অবৈধ ফেস ভেরিফিকেশন টোকেন। অনুগ্রহ করে আবার ফেস ভেরিফিকেশন করুন।",
        });
      }

      const safeOrigin = resolveSafeAppOrigin(req, redirectTo);
      const safeRedirectUrl = safeOrigin ? `${safeOrigin}/auth?mode=reset-password` : undefined;
      const dispatchResult = await issueAndSendPasswordReset(userRecord, safeRedirectUrl);

      return res.status(dispatchResult.status).json(dispatchResult.body);
    } catch (err: any) {
      console.error("❌ /api/auth/forgot-password error:", err);
      return res.status(500).json({ success: false, error: err.message || "Failed to send verification code" });
    }
  });

  // Verify OTP or Token and update password via Supabase Admin SDK
  app.post("/api/auth/reset-password", async (req, res) => {
    try {
      const { identifier, otp, token, newPassword } = req.body || {};

      if (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 128) {
        return res.status(400).json({ success: false, error: "Password must be between 6 and 128 characters." });
      }

      if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return res.status(503).json({ success: false, error: "Server admin key not configured." });
      }

      let targetRecord: { uid: string; email: string; otpHash: string; tokenHash: string; expiresAt: number; attempts: number; lastRequestedAt: number } | undefined;

      if (typeof token === "string" && token.trim()) {
        const tHash = sha256Hex(token.trim());
        const uid = resetTokenToUid.get(tHash);
        if (uid) {
          targetRecord = passwordResetStore.get(uid);
        }
        if (!targetRecord || Date.now() > targetRecord.expiresAt) {
          if (targetRecord) {
            passwordResetStore.delete(targetRecord.uid);
            resetTokenToUid.delete(targetRecord.tokenHash);
          }
          return res.status(400).json({ success: false, error: "রিসেট লিঙ্কটির মেয়াদ শেষ হয়ে গেছে বা এটি অবৈধ।" });
        }
        const a = Buffer.from(tHash, "hex");
        const b = Buffer.from(targetRecord.tokenHash, "hex");
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          return res.status(400).json({ success: false, error: "Invalid reset token." });
        }
      } else if (typeof identifier === "string" && typeof otp === "string" && identifier.trim() && otp.trim()) {
        const userRecord = await resolveUserByIdentifier(identifier);
        if (!userRecord?.uid) {
          return res.status(400).json({ success: false, error: "Invalid verification code or account." });
        }
        targetRecord = passwordResetStore.get(userRecord.uid);
        if (!targetRecord || Date.now() > targetRecord.expiresAt) {
          if (targetRecord) {
            passwordResetStore.delete(targetRecord.uid);
            resetTokenToUid.delete(targetRecord.tokenHash);
          }
          return res.status(400).json({ success: false, error: "কোডটির মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে নতুন কোড নিন।" });
        }
        if (targetRecord.attempts >= 5) {
          passwordResetStore.delete(targetRecord.uid);
          resetTokenToUid.delete(targetRecord.tokenHash);
          return res.status(429).json({ success: false, error: "অনেকবার ভুল কোড দেওয়া হয়েছে। অনুগ্রহ করে নতুন কোড নিন।" });
        }

        const oHash = sha256Hex(otp.trim());
        const a = Buffer.from(oHash, "hex");
        const b = Buffer.from(targetRecord.otpHash, "hex");
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          targetRecord.attempts += 1;
          return res.status(400).json({ success: false, error: "ভুল ভেরিফিকেশন কোড। আবার চেষ্টা করুন।" });
        }
      } else {
        return res.status(400).json({ success: false, error: "Verification code or reset token is required." });
      }

      // Consume token/OTP and face verification proof immediately before updating password
      passwordResetStore.delete(targetRecord.uid);
      resetTokenToUid.delete(targetRecord.tokenHash);
      faceVerifiedStore.delete(targetRecord.uid);

      const { error } = await supabase.auth.admin.updateUserById(targetRecord.uid, {
        password: newPassword
      });

      if (error) {
        return res.status(400).json({ success: false, error: error.message });
      }

      return res.json({ ok: true, success: true });
    } catch (err: any) {
      console.error("❌ /api/auth/reset-password error:", err);
      return res.status(500).json({ success: false, error: err.message || "Failed to reset password" });
    }
  });

  // Debug tracking
  const eventLogs: string[] = [];
  const log = (msg: string) => {
    const time = new Date().toLocaleTimeString();
    const entry = `[${time}] ${msg}`;
    eventLogs.push(entry);
    if (eventLogs.length > 20) eventLogs.shift();
    console.log(entry);
    
    // Skip file logging in production/Vercel (read-only FS)
    if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
      try {
        import('fs').then(fs => {
          fs.appendFileSync('server_logs.txt', entry + '\n');
        });
      } catch(e) {}
    }
  };

  // Debug storage and last updates
  let lastUpdate: any = null;
  const webhookLogs: any[] = [];
  const logWebhook = (data: any) => {
    webhookLogs.unshift({ time: new Date().toISOString(), data });
    if (webhookLogs.length > 10) webhookLogs.pop();
  };

  // API 0: Status Check with Debug Logs
  app.get("/api/telegram-status", async (req, res) => {
    let botInfo = null;
    let webhookInfo = null;
    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const host = req.headers.host;
    const currentBaseUrl = `${protocol}://${host}`;
    const webhookUrl = `${currentBaseUrl}/api/telegram-webhook`;

    if (req.query.set === 'true') {
      try {
        const setRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook?url=${webhookUrl}`);
        const setData = await setRes.json();
        return res.json({
          message: 'Set Webhook request submitted to Telegram.',
          response: setData,
          webhook_target: webhookUrl
        });
      } catch (e: any) {
        return res.status(500).json({ error: 'Failed to request setWebhook', details: e.message });
      }
    }

    try {
      const bRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe`);
      botInfo = await bRes.json();
      const wRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo`);
      webhookInfo = await wRes.json();
    } catch (e) {}

    res.json({
      status: "online",
      deployment: process.env.VERCEL ? "Vercel (Polling Disabled)" : "Local/Generic",
      bot: botInfo?.ok ? "Connected ✅" : "Error ❌",
      bot_details: botInfo?.result,
      webhook_active: webhookInfo?.result?.url ? "Yes ✅" : "No ❌",
      current_webhook_url: webhookInfo?.result?.url || "None",
      suggested_webhook_url: webhookUrl,
      last_webhook_hits: webhookLogs,
      recent_logs: eventLogs, 
      instructions: {
        notifier_url: `${currentBaseUrl}/api/telegram-notifier`,
        setup_webhook: `To enable bot replies on Vercel, visit: https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook?url=${webhookUrl}`,
        troubleshooting: "If messages are not sending, ensure TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set in Vercel Environment Variables."
      }
    });
  });

  // API 1: Transaction Notifier (Called by Supabase Webhook OR Frontend)
  // Support both POST (from Supabase) and GET (for browser testing)
  app.all("/api/telegram-notifier", async (req, res) => {
    try {
      // Process payload from various sources
      const payload = { ...(req.body || {}), ...(req.query || {}) };
      log(`🔔 NOTIFIER: Received ${req.method} call to /api/telegram-notifier`);
      
      let record = payload.record || payload.new || payload.data || payload;
      
      // Handle Supabase Webhook wrapper
      if (payload.content && typeof payload.content === 'object') {
        record = payload.content.record || payload.content;
      }

      // Manual GET test fallback
      if (req.method === 'GET' && req.query.user_name) {
        record = req.query;
      }

      if (!record || (typeof record === 'object' && Object.keys(record).length < 2)) {
        log(`⚠️ NOTIFIER: Ignored empty/invalid payload. Method: ${req.method}`);
        return res.status(200).json({ status: "ignored", reason: "no_data_found", received: req.method });
      }

      const userName = record.user_name || record.userName || record.full_name || record.customer_name || record.name || "Customer";
      const orderType = (record.type || record.order_type || "Transaction").replace('_', ' ').toUpperCase();
      const amount = record.amount || record.source_amount || record.total_amount || 0;
      const currency = record.currency || (record.type?.includes('withdraw') ? 'BDT' : 'VND');
      const country = record.country || record.target_country || "Bangladesh";
      const txId = record.id || record.uid || record.tx_id || "test_" + Date.now();
      
      let bankInfo: any = {};
      try {
        bankInfo = typeof record.bank_info === 'string' ? JSON.parse(record.bank_info) : (record.bank_info || record.bankInfo || record.receiver_info || {});
      } catch (e) {
        bankInfo = record;
      }
      
      const bankName = (bankInfo as any).bankName || (bankInfo as any).bank_name || record.method || record.account_type || record.receiverName || record.receiver_name || "N/A";
      const holderName = (bankInfo as any).accountName || (bankInfo as any).account_name || (bankInfo as any).name || (bankInfo as any).receiverName || (bankInfo as any).receiver_name || record.receiverName || "N/A";
      const accNumber = (bankInfo as any).accountNumber || (bankInfo as any).account_number || record.receiver_number || record.receiverPhone || record.receiver_phone || (bankInfo as any).account_no || "N/A";

      const now = new Date();
      const timeStr = now.toLocaleDateString('en-GB') + ' ' + now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

      const protocol = req.headers['x-forwarded-proto'] || 'https';
      const host = req.headers.host;
      const currentBaseUrl = `${protocol}://${host}`;
      const appUrl = process.env.APP_URL || currentBaseUrl;

      let message = `🚀 <b>New ${orderType} Received!</b>\n\n` +
                      `👤 <b>User:</b> ${userName}\n` +
                      `🌍 <b>Country:</b> ${country}\n` +
                      `💰 <b>Amount:</b> ${Number(amount).toLocaleString()} ${currency}\n`;
      
      if (record.target_currency && record.target_amount) {
        message += `🎯 <b>Target:</b> ${Number(record.target_amount).toLocaleString()} ${record.target_currency}\n`;
      }

      message += `💳 <b>Method:</b> ${bankName}\n` +
                 `🔢 <b>Number:</b> <code>${accNumber}</code>\n` +
                 `👤 <b>Holder:</b> ${holderName}\n` +
                 `🆔 <b>ID:</b> <code>${txId}</code>\n` +
                 `⏰ <b>Time:</b> ${timeStr}\n\n` +
                 `<a href="${appUrl}/admin-dashboard">📥 ক্লেইম করুন (View Admin)</a>`;

      log(`📤 NOTIFIER: Attempting to send to Telegram chat ${TELEGRAM_CHAT_ID}...`);
      
      const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text: message,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          reply_markup: {
            inline_keyboard: [[{ text: "📥 ক্লেইম করুন (Claim Now)", callback_data: `claim_${txId}` }]]
          }
        }),
      });

      const data: any = await response.json();
      if (!data.ok) {
        log(`❌ NOTIFIER: Telegram Send Failed: ${data.description}`);
      } else {
        log(`✅ NOTIFIER: Telegram Message Sent Successfully.`);
      }

      res.json({ success: data.ok, record_id: txId, method: req.method, tg: data });
    } catch (error: any) {
      log(`❌ NOTIFIER: Exception: ${error.message}`);
      res.status(500).json({ error: error.message });
    }
  });

  // API 2: Telegram Webhook Handler (Button clicks & Registration)
  app.post("/api/telegram-webhook", async (req, res) => {
    log(`Incoming POST to webhook from ${req.ip}`);
    res.sendStatus(200); // Always OK immediately
    await processTelegramUpdate(req.body);
  });

  // API 3: Manual Logic Simulator (Test registration logic via browser)
  app.get("/api/simulate-register", async (req, res) => {
    const { username, chat_id, telegram_id } = req.query;
    if (!username || !chat_id || !telegram_id) {
      return res.status(400).send("Missing username, chat_id or telegram_id");
    }

    log(`🧪 Simulation: Registering ${username} with ID ${telegram_id}`);
    const { data, error } = await supabase
      .from('sub_admins')
      .update({ telegram_id: telegram_id as string })
      .eq('username', username as string)
      .select()
      .single();

    if (!error && data) {
      await sendMsg(TELEGRAM_BOT_TOKEN, chat_id as string, `✅ <b>[TEST]</b> অভিনন্দন ${data.full_name}! রেজিস্ট্রেশন সফল।`);
      res.json({ success: true, user: data });
    } else {
      res.json({ success: false, error: error?.message || "User not found" });
    }
  });

  // API 3: Manual Testing (Verify group button)
  app.get("/api/test-telegram", async (req, res) => {
    try {
      const now = new Date();
      const timeStr = now.toLocaleDateString('en-GB') + ' ' + now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' });

      const message = `🚨 <b>[V3-FINAL] TEST: New Order Available!</b>\n\n` +
                      `👤 <b>User:</b> Test User\n` +
                      `🌍 <b>Country:</b> Bangladesh\n` +
                      `💱 <b>Type:</b> EXCHANGE\n` +
                      `💰 <b>Amount:</b> 5000 BDT\n` +
                      `💳 <b>Account:</b> Test Name (Bkash)\n` +
                      `⏰ <b>Time:</b> ${timeStr}`;

      const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text: message,
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [[{ text: "📥 ক্লেইম করুন (Claim Test)", callback_data: "claim_test_123" }]]
          }
        }),
      });
      const data = await response.json();
      res.json({ instruction: "Check Telegram Group for [V3-FINAL] message", data });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // --- TELEGRAM POLLING ENGINE ---
  // Since AI Studio security blocks incoming Webhooks, we use Polling as a reliable alternative.
  let offset = 0;
  let lastSettingsCheckTime = 0;
  let isPollingDeactivated = false;

  const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 10000) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timeoutId);
    }
  };

  async function pollUpdates() {
    log("📡 Polling Engine Ready. Checking Mode...");
    
    // Clear any existing Webhook first to allow polling only if in polling mode
    try {
      const { data: dbSettings } = await supabase
        .from('admin_settings')
        .select('*')
        .eq('key', 'global_settings')
        .maybeSingle();

      const telegramMode = dbSettings?.value?.telegramMode || 'polling';
      if (telegramMode === 'webhook') {
        log("ℹ️ Telegram Bot Mode is WEBHOOK. Skipping initial webhook deletion & polling.");
        isPollingDeactivated = true;
      } else {
        await fetchWithTimeout(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/deleteWebhook?drop_pending_updates=true`, {}, 8000);
        log("✅ Webhook deleted for polling (Polling Mode Active)");
      }
    } catch (e: any) {
      const errMsg = e?.name === 'AbortError' ? 'request timed out' : (e?.message || 'network unavailable');
      if (errMsg.includes('fetch failed') || errMsg.includes('timed out') || errMsg.includes('ECONNRESET')) {
        log(`ℹ️ Telegram initial check skipped (${errMsg}); polling will retry automatically.`);
      } else {
        log(`⚠️ Could not check initial Telegram mode: ${errMsg}`);
      }
    }

    // Background task for timeouts (Every 30 seconds)
    setInterval(async () => {
      try {
        const now = new Date();
        const fiveMinsAgo = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
        
        log(`🔍 Checking for abandoned orders (Before ${fiveMinsAgo})...`);

        // 1. Find orders claimed from Telegram (pending + assigned) but not accepted in panel
        const { data: abandonedPending, error: e1 } = await supabase
          .from('transactions')
          .select('id, type, amount, currency, country, bank_info, method, reclaim_notified')
          .eq('status', 'pending')
          .not('assigned_sub_admin_id', 'is', null)
          .lte('claim_time', fiveMinsAgo)
          .eq('reclaim_notified', false);

        // 2. Find orders accepted in panel but not started/processed within 5 mins
        const { data: abandonedAccepted, error: e2 } = await supabase
          .from('transactions')
          .select('id, type, amount, currency, country, bank_info, method, reclaim_notified')
          .eq('status', 'accepted')
          .lte('updated_at', fiveMinsAgo)
          .eq('reclaim_notified', false);

        if (e1 || e2) log(`❌ Timeout Query Error: ${e1?.message || e2?.message}`);

        const allAbandoned = [...(abandonedPending || []), ...(abandonedAccepted || [])];

        if (allAbandoned.length > 0) {
          log(`⏰ Found ${allAbandoned.length} abandoned orders. Resetting...`);
          for (const tx of allAbandoned) {
            const { error: upError } = await supabase.from('transactions')
              .update({ 
                status: 'pending',
                assigned_sub_admin_id: null,
                claim_time: null,
                reclaim_notified: true, 
                updated_at: new Date().toISOString()
              })
              .eq('id', tx.id);

            if (upError) {
              log(`❌ Failed to reset TX ${tx.id}: ${upError.message}`);
              continue;
            }

            let bankInfo = {};
            try {
              bankInfo = typeof tx.bank_info === 'string' ? JSON.parse(tx.bank_info) : (tx.bank_info || (tx as any).bankInfo || {});
            } catch (e) {
              bankInfo = tx.bank_info || (tx as any).bankInfo || {};
            }
            
            const country = tx.country || "Unknown";
            const accName = (bankInfo as any).accountName || (bankInfo as any).account_name || "N/A";
            const accNumberOrType = (bankInfo as any).accountType || (bankInfo as any).account_type || tx.method || "N/A";

            const message = `⚠️ <b>অর্ডার রিসেট (Timeout)</b>\n\n` +
                            `🌍 <b>Country:</b> ${country}\n` +
                            `💰 <b>পরিমান:</b> ${tx.amount} ${tx.currency}\n` +
                            `🛠 <b>টাইপ:</b> ${tx.type?.replace('_', ' ').toUpperCase()}\n` +
                            `💳 <b>Account:</b> ${accName} (${accNumberOrType})\n\n` +
                            `নির্ধারিত ৫ মিনিটের মধ্যে এজেন্ট অর্ডারটি শুরু না করায় এটি পুনরায় সবার জন্য উন্মুক্ত করা হয়েছে।`;
            const keyboard = {
              inline_keyboard: [[{ text: "📥 পুনরায় ক্লেইম করুন", callback_data: `claim_${tx.id}` }]]
            };

            await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: message, parse_mode: 'HTML', reply_markup: keyboard })
            });

            log(`📢 Transaction ${tx.id} has been reset due to timeout.`);
          }
        }
      } catch (e: any) {
        log(`❌ Global Timeout Logic Error: ${e.message}`);
      }
    }, 30000);

    while (true) {
      try {
        const nowMs = Date.now();
        // Check database settings every 15 seconds to see if mode changed
        if (nowMs - lastSettingsCheckTime > 15000) {
          lastSettingsCheckTime = nowMs;
          const { data: dbSettings } = await supabase
            .from('admin_settings')
            .select('*')
            .eq('key', 'global_settings')
            .maybeSingle();

          const telegramMode = dbSettings?.value?.telegramMode || 'polling';
          if (telegramMode === 'webhook') {
            if (!isPollingDeactivated) {
              log("ℹ️ Telegram Bot Mode changed to Webhook. Background polling PAUSED.");
              isPollingDeactivated = true;
            }
          } else {
            if (isPollingDeactivated) {
              log("📡 Telegram Bot Mode changed to Polling. Resuming background polling...");
              isPollingDeactivated = false;
              // Clear webhook
              try {
                await fetchWithTimeout(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/deleteWebhook?drop_pending_updates=true`, {}, 8000);
                log("✅ Webhook deleted to resume polling");
              } catch (e) {}
            }
          }
        }

        if (isPollingDeactivated) {
          await new Promise(r => setTimeout(r, 5000));
          continue;
        }

        const response = await fetchWithTimeout(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates?offset=${offset}&timeout=30`, {}, 40000);
        const data: any = await response.json();
        
        if (data.ok && data.result.length > 0) {
          log(`📥 Received ${data.result.length} updates via Polling`);
          for (const update of data.result) {
            offset = update.update_id + 1;
            await processTelegramUpdate(update);
          }
        }
      } catch (e: any) {
        const msg = e?.name === 'AbortError' ? 'timeout' : (e?.message || 'network error');
        if (!msg.includes('fetch failed') && msg !== 'timeout' && !msg.includes('ECONNRESET')) {
          log(`❌ Polling Error: ${msg}`);
        }
        await new Promise(r => setTimeout(r, 5000));
      }
      await new Promise(r => setTimeout(r, 100));
    }
  }

  // Main Update Processor
  async function processTelegramUpdate(body: any) {
    try {
      if (!body) return;
      lastUpdate = body; 
      
      // 1. REGISTRATION HANDLER
      const msg = body.message || body.edited_message;
      if (msg?.text) {
        const text = msg.text;
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (text.includes("/start_")) {
          const username = text.split("_")[1]?.split(" ")[0].trim();
          log(`👤 Registration attempt: ${username} (ID: ${telegramId})`);

          // Clear conflicts
          await supabase.from('sub_admins').update({ telegram_id: null }).eq('telegram_id', telegramId);

          const { data: subAdmin, error } = await supabase
            .from('sub_admins')
            .update({ telegram_id: telegramId })
            .eq('username', username)
            .select()
            .maybeSingle();
          
          if (error || !subAdmin) {
            log(`❌ Registration failed for ${username}: ${error?.message || 'Not found'}`);
            await sendMsg(TELEGRAM_BOT_TOKEN, chatId, `❌ <b>Error:</b> আপনার ইউজারনেম (<b>${username}</b>) ডাটাবেসে পাওয়া যায়নি। সঠিক ইউজারনেম দিয়ে আবার ট্রাই করুন।`);
          } else {
            log(`✅ Registration success: ${subAdmin.full_name}`);
            await sendMsg(TELEGRAM_BOT_TOKEN, chatId, `✅ <b>অভিনন্দন ${subAdmin.full_name}!</b>\nরেজিস্ট্রেশন সফল হয়েছে। এখন আপনি গ্রুপ থেকে অর্ডার ক্লেইম করতে পারবেন।`);
          }
          return;
        }

        if (text === "/start" || text === "/start@TukTakExchangeBot") {
          log(`👋 Start received from ${telegramId}`);
          await sendMsg(TELEGRAM_BOT_TOKEN, chatId, "👋 স্বাগতম! রেজিস্ট্রেশন করতে লিখুন: <code>/start_your_username</code>\n\nউদাহরণ: <code>/start_shohag</code>");
          return;
        }
      }

      // 2. CLAIM BUTTON HANDLER
      if (body.callback_query) {
        const cb = body.callback_query;
        const telegramId = cb.from.id.toString();
        const cbData = cb.data;

        log(`🖱 Button Click: ${cbData} by ${telegramId}`);

        // STOP LOADING SPINNER
        await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "প্রসেসিং হচ্ছে...", false);

        if (cbData.startsWith("claim_")) {
          const txId = cbData.split("_")[1];
          const { data: subAdmin } = await supabase
            .from('sub_admins')
            .select('*')
            .eq('telegram_id', telegramId)
            .maybeSingle();
          
          if (!subAdmin) {
            log(`⚠️ Unregistered click from ${telegramId}`);
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "❌ আপনি নিবন্ধিত নন! দয়া করে আপনার প্রাইভেট বটে রেজিস্ট্রেশন সম্পন্ন করুন।");
            return;
          }

          const { data: tx } = await supabase.from('transactions').select('*').eq('id', txId).maybeSingle();
          if (!tx) {
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "❌ Order পাওয়া যায়নি।");
            return;
          }

          // Check if already claimed OR no longer pending/waiting_payment_info
          const currentAssignee = tx.assigned_sub_admin_id || tx.assignedSubAdminId;
          const isValidStatus = tx.status === 'pending' || tx.status === 'waiting_payment_info';
          if (currentAssignee || !isValidStatus) {
            log(`⏳ Already claimed or processing: ${txId} (Status: ${tx.status}, Assigned: ${currentAssignee})`);
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "⏳ দুঃখিত, এটি অলরেডি অন্য একজন ক্লেইম করেছেন বা প্রোসেসিং হচ্ছে।");
            return;
          }

          // PERMISSION CHECK (Restored)
          const allowedServices = subAdmin.allowed_services || [];
          const txType = tx.type?.toLowerCase(); 
          if (allowedServices.length > 0 && !allowedServices.includes(txType)) {
            log(`🚫 Access Denied: ${subAdmin.username} attempted to claim ${txType}`);
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, `❌ <b>নিষেধাজ্ঞা:</b> আপনি ${txType.replace('_', ' ').toUpperCase()} অর্ডার ক্লেইম করার জন্য অনুমোদিত নন।`);
            return;
          }

          // DB Update
          log(`✍️ Updating DB for Claim: ${txId} by ${subAdmin.full_name}`);
          let targetClaimStatus = 'accepted';
          if (txType === 'add_money' || txType === 'deposit') {
            if (tx.method === 'ADD_MONEY_S2') {
              targetClaimStatus = 'waiting_payment_info';
            } else if (Number(tx.amount || 0) >= 1000000) {
              targetClaimStatus = 'waiting_payment_info';
            }
          }

          const { error: upError } = await supabase.from('transactions').update({ 
            assigned_sub_admin_id: subAdmin.id, 
            status: targetClaimStatus, 
            claim_time: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            reclaim_notified: false
          }).eq('id', txId);

          if (!upError) {
            const originalText = cb.message.text || "";
            const updatedText = originalText + `\n\n📌 <b>Claimed By:</b> ${subAdmin.full_name}\n⏳ <b>Status:</b> Claimed (Please Accept in Panel)`;
            
            await editMsg(TELEGRAM_BOT_TOKEN, cb.message.chat.id, cb.message.message_id, updatedText);
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, `✅ আপনি অর্ডারটি (ID: ${txId}) ক্লেইম করেছেন। প্যানেলে গিয়ে ৫ মিনিটের মধ্যে একশন না নিলে এটি পুনরায় ওপেন হয়ে যাবে।`);
            log(`🎉 Order ${txId} claimed by agent via Telegram`);
          } else {
            log(`🔥 DB Update Error: ${upError.message}`);
          }
        }
      }
    } catch (e: any) {
      log(`🔥 Update Process Error: ${e.message}`);
    }
  }

  // Start Polling in background (Only if NOT on Vercel)
  if (!process.env.VERCEL) {
    pollUpdates();
  } else {
    log("⚠️ Vercel detected: Polling Disabled. Set up a Webhook at /api/telegram-webhook to handle updates.");
  }

  // Serve Frontend
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => res.sendFile(path.join(distPath, "index.html")));
  }

  app.listen(PORT, "0.0.0.0", () => console.log(`🚀 Server on port ${PORT}`));
}

// Helpers
const sendMsg = async (t: string, c: any, text: string, mode = "HTML") => {
  const res = await fetch(`https://api.telegram.org/bot${t}/sendMessage`, { 
    method: "POST", 
    headers: { "Content-Type": "application/json" }, 
    body: JSON.stringify({ chat_id: c, text, parse_mode: mode }) 
  });
  const data = await res.json();
  if (!data.ok) console.error("❌ sendMsg Error:", data);
  return data;
};

const answerCb = async (t: string, id: string, text: string, show: boolean) => {
  const res = await fetch(`https://api.telegram.org/bot${t}/answerCallbackQuery`, { 
    method: "POST", 
    headers: { "Content-Type": "application/json" }, 
    body: JSON.stringify({ callback_query_id: id, text, show_alert: show }) 
  });
  const data = await res.json();
  if (!data.ok) console.error("❌ answerCb Error:", data);
  return data;
};

const editMsg = async (t: string, c: any, m: any, text: string) => {
  const res = await fetch(`https://api.telegram.org/bot${t}/editMessageText`, { 
    method: "POST", 
    headers: { "Content-Type": "application/json" }, 
    body: JSON.stringify({ 
      chat_id: c, 
      message_id: m, 
      text, 
      parse_mode: "HTML", 
      reply_markup: { 
        inline_keyboard: [[{ text: "✅ Claimed (Action Required)", callback_data: `claimed_lock` }]] 
      } 
    }) 
  });
  const data = await res.json();
  if (!data.ok) console.error("❌ editMsg Error:", data);
  return data;
};

startServer();
