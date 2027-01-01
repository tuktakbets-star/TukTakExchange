import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import fileUpload from "express-fileupload";
import fs from "fs";
import crypto from "crypto";
import nodemailer from "nodemailer";
import { GoogleGenAI, Type } from "@google/genai";
import { verifyFaceLocally } from "./api/_lib/localFaceVerify.js";
import { handleRegisterRequest } from "./api/_lib/registerHandler.js";
import { securityShield } from "./api/_lib/securityShield.js";
import { vaultEngine } from "./api/_lib/vaultEngine.js";
import { handleSupportAiRequest, handleSupportRingRequest, acceptRingForResponder } from "./api/_lib/supportAiHandler.js";
import { handleReferralRequest } from "./api/_lib/referralHandler.js";
import { handleDeviceRequest } from "./api/_lib/deviceHandler.js";
import {
  handleEmailOtpRoute,
  isSmtpConfigured,
  sealLoginChallenge,
  sendEmailVerificationOtp,
  unsealLoginChallenge,
  verifyEmailOtpChallenge,
} from "./api/_lib/emailOtpHandler.js";
import { dispatchTelegramEvent, checkOperatorBalanceForTx, checkOperatorCountryMatchForTx, sendUnclaimedOrderReminders, getTelegramTokenCandidates } from "./api/_lib/telegramHelper.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(securityShield.securityHeadersAndCors);
  app.use(express.json({ limit: "6mb" }));
  app.use(securityShield.apiShieldMiddleware);

  // Supabase Admin Client
  const supabaseUrl = process.env.VITE_SUPABASE_URL || "";
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  const TELEGRAM_BOT_TOKEN = (
    process.env.TUKTAK_TELEGRAM_BOT_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    ""
  )
    .trim()
    .replace(/^['":\s]+|['"\s]+$/g, "");
  const TELEGRAM_CHAT_ID = (process.env.TELEGRAM_CHAT_ID || "-1003961332934").trim().replace(/^['"]|['"]$/g, "");

  const ADMIN_EMAILS = new Set([
    "tuktakbets@gmail.com",
    "shohagrana284650@gmail.com",
    "shohagrana28465@gmail.com",
    "shohagrana84650@gmail.com",
    "shohagrana4650@gmail.com",
    "shohagrana650@gmail.com",
    "shohagrana60@gmail.com",
  ]);

  const verifyAdminCaller = async (req: express.Request, res: express.Response): Promise<{ uid: string; email: string } | null> => {
    const authHeader = String(req.headers.authorization || "");
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      res.status(401).json({ ok: false, success: false, error: "Unauthorized" });
      return null;
    }
    const { data: authData, error: authErr } = await supabase.auth.getUser(token);
    const caller = authData?.user;
    if (authErr || !caller) {
      res.status(401).json({ ok: false, success: false, error: "Invalid session token" });
      return null;
    }
    let isCallerAdmin = ADMIN_EMAILS.has((caller.email || "").toLowerCase());
    if (!isCallerAdmin) {
      const { data: callerRow } = await supabase
        .from("users")
        .select("role")
        .eq("uid", caller.id)
        .maybeSingle();
      isCallerAdmin = callerRow?.role === "admin";
    }
    if (!isCallerAdmin) {
      res.status(403).json({ ok: false, success: false, error: "Forbidden: Admin access required" });
      return null;
    }
    return { uid: caller.id, email: caller.email || caller.id };
  };

  const verifyAuthenticatedOrOperator = async (req: express.Request): Promise<boolean> => {
    const authHeader = String(req.headers.authorization || "");
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (token) {
      const { data, error } = await supabase.auth.getUser(token);
      if (!error && data?.user) return true;
    }
    const opId = String(req.headers["x-operator-id"] || "").trim();
    const opUsername = String(req.headers["x-operator-username"] || "").trim();
    if (opId && opUsername) {
      const { data: op } = await supabase
        .from("sub_admins")
        .select("id, status")
        .eq("id", opId)
        .eq("username", opUsername)
        .maybeSingle();
      if (op && op.status === "active") return true;
    }
    return false;
  };

  // Setup local uploads storage directory
  const uploadsDir = path.join(process.cwd(), "uploads");
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const uploadLimiter = securityShield.createRouteLimiter("upload", 30, 60_000);
  const ALLOWED_UPLOAD_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".mp4", ".webm", ".mov"]);

  // Use fileUpload middleware specifically for the /api/upload route
  app.use("/api/upload", uploadLimiter, fileUpload({
    limits: { fileSize: 100 * 1024 * 1024 } // 100MB limit for tutorial video and images
  }));

  // Endpoint to handle verified media uploads only
  app.post("/api/upload", async (req, res) => {
    try {
      const isAuthed = await verifyAuthenticatedOrOperator(req);
      if (!isAuthed) {
        return res.status(401).json({ error: "Authentication required for file uploads." });
      }

      if (!req.files || Object.keys(req.files).length === 0) {
        return res.status(400).json({ error: "No files were uploaded." });
      }

      const uploadedFile = req.files.file;
      if (!uploadedFile) {
        return res.status(400).json({ error: "Missing file field." });
      }

      const file = Array.isArray(uploadedFile) ? uploadedFile[0] : uploadedFile;
      const fileExt = path.extname(file.name || "").toLowerCase();
      if (!ALLOWED_UPLOAD_EXTS.has(fileExt)) {
        return res.status(400).json({ error: "Unsupported file type. Only JPG, PNG, WebP, GIF, MP4, WebM, MOV allowed." });
      }
      
      const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
      const mimeByExt: Record<string, string> = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
        ".gif": "image/gif",
      };

      // Return portable base64 data URLs for images <= 3MB so they work across Vercel, preview, and restarts
      if (IMAGE_EXTS.has(fileExt) && file.data && Buffer.isBuffer(file.data) && file.data.length <= 3 * 1024 * 1024) {
        const mime = mimeByExt[fileExt] || file.mimetype || "image/jpeg";
        const dataUrl = `data:${mime};base64,${file.data.toString("base64")}`;
        console.log(`[Image Uploaded as Data URL] Name: ${file.name} -> Size: ${file.data.length} bytes`);
        return res.json({ url: dataUrl });
      }

      // Use clean unique name for videos or larger files
      const uniqueName = `${Date.now()}-${Math.random().toString(36).substring(2, 11)}${fileExt}`;
      const uploadPath = path.join(uploadsDir, uniqueName);
      if (!uploadPath.startsWith(uploadsDir + path.sep)) {
        return res.status(400).json({ error: "Invalid file path." });
      }

      // Save file data using buffer to avoid cross-device EXDEV rename errors
      if (file.data && Buffer.isBuffer(file.data)) {
        fs.writeFileSync(uploadPath, file.data);
        const fileUrl = `/uploads/${uniqueName}`;
        console.log(`[File Uploaded Success] Name: ${file.name} -> Size: ${file.data.length} bytes -> URL: ${fileUrl}`);
        return res.json({ url: fileUrl });
      } else {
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

  // Serve static uploads safely
  app.use('/uploads', express.static(uploadsDir, { dotfiles: 'deny' }));

  // Global Request Logger to help debug API reaching issues
  app.use((req, res, next) => {
    if (req.path.startsWith('/api')) {
      log(`[API Request] ${req.method} ${req.path}`);
    }
    next();
  });

  // Health & public system status check (used for high-traffic readiness & maintenance banner)
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", message: "Server is running" });
  });

  app.get("/api/system/status", (req, res) => {
    const lockdown = securityShield.getLockdownState();
    res.json({
      ok: true,
      status: lockdown.emergencyLockdown ? "maintenance" : "online",
      ...lockdown,
      backupHealthy: vaultEngine.hasHealthyBackup(),
    });
  });

  // High-traffic cached public rates endpoint
  app.get("/api/public/rates", async (req, res) => {
    try {
      const rates = await vaultEngine.getCachedRates();
      res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
      res.json({ ok: true, rates });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to load rates" });
    }
  });

  // AI Support & Real-Time Agent/Operator Ring Routing
  const supportAiLimiter = securityShield.createRouteLimiter("support-ai", 40, 60_000);
  app.post("/api/support-ai", supportAiLimiter, (req, res) => void handleSupportAiRequest(req, res));
  app.all("/api/support-ring", (req, res) => void handleSupportRingRequest(req, res));

  // Referral System Endpoints (Summary, Apply Code, Claim Bonus)
  const referralLimiter = securityShield.createRouteLimiter("referrals", 40, 60_000);
  app.all("/api/referrals", referralLimiter, (req, res) => void handleReferralRequest(req, res));
  app.get("/api/referrals/summary", referralLimiter, (req, res) => void handleReferralRequest(req, res, "summary"));
  app.post("/api/referrals/apply", referralLimiter, (req, res) => void handleReferralRequest(req, res, "apply"));
  app.post("/api/referrals/claim", referralLimiter, (req, res) => void handleReferralRequest(req, res, "claim"));

  // Multi-Device Tracking, Logout & Block Endpoint (User & Operator)
  const deviceLimiter = securityShield.createRouteLimiter("devices", 80, 60_000);
  app.all("/api/devices", deviceLimiter, (req, res) => void handleDeviceRequest(req, res));

  // Admin settings update route (verified Admin OR verified active Operator for add_money_settings only)
  app.post("/api/admin-settings", async (req, res) => {
    try {
      const { key, id, value } = req.body || {};
      if (!key) {
        return res.status(400).json({ success: false, error: "Missing key parameter" });
      }

      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      let authorized = false;

      if (token) {
        const { data: authData, error: authErr } = await supabase.auth.getUser(token);
        const caller = authData?.user;
        if (!authErr && caller) {
          if (ADMIN_EMAILS.has((caller.email || "").toLowerCase())) {
            authorized = true;
          } else {
            const { data: callerRow } = await supabase.from("users").select("role").eq("uid", caller.id).maybeSingle();
            if (callerRow?.role === "admin") authorized = true;
          }
        }
      }

      const isAdmin = authorized;
      let operatorId: string | null = null;

      if (!authorized && (key === "add_money_settings" || key === "operator_exchange_payment_requests")) {
        const opId = String(req.headers["x-operator-id"] || "").trim();
        const opUsername = String(req.headers["x-operator-username"] || "").trim();
        if (opId && opUsername) {
          const { data: op } = await supabase
            .from("sub_admins")
            .select("id, status")
            .eq("id", opId)
            .eq("username", opUsername)
            .maybeSingle();
          if (op && String(op.status || "").toLowerCase() === "active") {
            authorized = true;
            operatorId = String(op.id);
          }
        }
      }

      if (!authorized) {
        return res.status(403).json({ success: false, error: "Forbidden: Admin privileges required" });
      }

      console.log(`[API Admin Settings Server-Side Update] Key: ${key}, ID: ${id}`);

      let finalValue = value;
      let targetId = isAdmin ? id : null;

      const { data: existingByKey } = await supabase
        .from("admin_settings")
        .select("id, value")
        .eq("key", key)
        .maybeSingle();

      if (!targetId && existingByKey?.id) {
        targetId = existingByKey.id;
      }

      if (!isAdmin && key === "operator_exchange_payment_requests" && operatorId) {
        const currentMap =
          existingByKey?.value && typeof existingByKey.value === "object" ? { ...existingByKey.value } : {};
        const incoming = value && typeof value === "object" ? value : {};

        const entries: Array<[string, any]> =
          incoming.txId && typeof incoming.txId === "string" && !incoming[incoming.txId]
            ? [[incoming.txId, incoming]]
            : Object.entries(incoming);

        let mergedAny = false;
        for (const [txId, rawEntry] of entries) {
          if (!rawEntry || typeof rawEntry !== "object") continue;
          if (String(rawEntry.operatorId || "") !== operatorId) continue;
          const prev = currentMap[txId];
          if (prev && (prev.status === "paid" || prev.status === "rejected")) continue;
          currentMap[txId] = {
            ...rawEntry,
            txId,
            operatorId,
            status: "requested",
            adminProofUrl: undefined,
            adminNote: undefined,
            paidAt: undefined,
            requestedAt: rawEntry.requestedAt || new Date().toISOString(),
          };
          mergedAny = true;
        }

        if (!mergedAny) {
          return res.status(400).json({ success: false, error: "No valid operator payment request to save" });
        }
        finalValue = currentMap;
      }

      let dbRes;
      if (targetId) {
        dbRes = await supabase
          .from("admin_settings")
          .update({ value: finalValue, updated_at: new Date().toISOString() })
          .eq("id", targetId)
          .select()
          .maybeSingle();
      } else {
        dbRes = await supabase
          .from("admin_settings")
          .insert({ key, value: finalValue, updated_at: new Date().toISOString() })
          .select()
          .maybeSingle();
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

  // ==================== ADMIN SECURITY, BACKUP & DISASTER RECOVERY ROUTES ====================
  app.get("/api/admin/security/overview", async (req, res) => {
    try {
      const admin = await verifyAdminCaller(req, res);
      if (!admin) return;
      const telemetry = securityShield.getTelemetry();
      const backupStatus = vaultEngine.getBackupStatus();
      const snapshots = vaultEngine.listSnapshots();
      const journal = vaultEngine.readJournal(40);
      const lastAudit = vaultEngine.getLastAuditReport();
      return res.json({
        ok: true,
        telemetry,
        backupStatus,
        snapshots,
        journal,
        lastAudit,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load security overview" });
    }
  });

  app.post("/api/admin/security/backup", async (req, res) => {
    try {
      const admin = await verifyAdminCaller(req, res);
      if (!admin) return;
      const { reason, pushOffsite } = req.body || {};
      const snap = await vaultEngine.createBackup(
        "manual",
        typeof reason === "string" && reason.trim() ? reason.trim() : `Manual backup by ${admin.email}`,
        Boolean(pushOffsite)
      );
      return res.json({
        ok: Boolean(snap),
        snapshotId: snap?.id || null,
        offsitePush: snap?.storageLocations?.offsitePush ?? false,
        offsiteError: snap?.storageLocations?.offsiteError || null,
        backupStatus: vaultEngine.getBackupStatus(),
        snapshots: vaultEngine.listSnapshots(),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Backup failed" });
    }
  });

  app.post("/api/admin/security/lockdown", async (req, res) => {
    try {
      const admin = await verifyAdminCaller(req, res);
      if (!admin) return;
      const { enabled, reason } = req.body || {};
      const turnOn = Boolean(enabled);
      securityShield.setEmergencyLockdown(
        turnOn,
        typeof reason === "string" && reason.trim() ? reason.trim() : "Emergency Security Freeze activated by Admin",
        admin.email
      );
      if (turnOn) {
        await vaultEngine.createBackup("lockdown", `Pre-lockdown emergency vault by ${admin.email}`, true);
      }
      return res.json({
        ok: true,
        ...securityShield.getLockdownState(),
        backupStatus: vaultEngine.getBackupStatus(),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to toggle lockdown" });
    }
  });

  app.post("/api/admin/security/unblock-ip", async (req, res) => {
    try {
      const admin = await verifyAdminCaller(req, res);
      if (!admin) return;
      const { ip, action, reason } = req.body || {};
      if (typeof ip !== "string" || !ip.trim()) {
        return res.status(400).json({ ok: false, error: "Valid IP address required" });
      }
      if (action === "block") {
        securityShield.blockIp(ip.trim(), typeof reason === "string" && reason.trim() ? reason.trim() : `Manually blocked by ${admin.email}`, null);
      } else {
        securityShield.unblockIp(ip.trim());
      }
      return res.json({ ok: true, telemetry: securityShield.getTelemetry() });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to update IP block" });
    }
  });

  app.get("/api/admin/security/snapshots", async (req, res) => {
    try {
      const admin = await verifyAdminCaller(req, res);
      if (!admin) return;
      const id = typeof req.query.id === "string" ? req.query.id : "latest";
      const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
      const snap = vaultEngine.getSnapshotById(id);
      if (!snap) {
        return res.json({ ok: true, snapshot: null, users: [], pendingTransactions: [] });
      }
      const users = (snap.data.users || []).filter((u) => {
        if (!q) return true;
        return (
          u.registrationNumber.toLowerCase().includes(q) ||
          u.phoneNumber.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.passportNumber.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q)
        );
      });
      return res.json({
        ok: true,
        snapshot: {
          id: snap.id,
          createdAt: snap.createdAt,
          reason: snap.reason,
          triggerType: snap.triggerType,
          stats: snap.stats,
          integrityValid: vaultEngine.verifySnapshotIntegrity(snap),
          sha256: snap.integrity.sha256,
          storageLocations: snap.storageLocations,
        },
        users: users.slice(0, 200),
        totalMatchingUsers: users.length,
        pendingTransactions: (snap.data.pendingTransactions || []).slice(0, 100),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to read snapshot" });
    }
  });

  app.get("/api/admin/security/snapshots/:id/download", async (req, res) => {
    try {
      const admin = await verifyAdminCaller(req, res);
      if (!admin) return;
      const snap = vaultEngine.getSnapshotById(req.params.id);
      if (!snap) {
        return res.status(404).json({ ok: false, error: "Snapshot not found" });
      }
      const format = String(req.query.format || "json").toLowerCase();
      if (format === "csv") {
        const csv = vaultEngine.snapshotToCsv(snap);
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${snap.id}.csv"`);
        return res.send("\uFEFF" + csv);
      }
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${snap.id}.json"`);
      return res.send(JSON.stringify(snap, null, 2));
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to download snapshot" });
    }
  });

  app.post("/api/admin/security/restore", async (req, res) => {
    try {
      const admin = await verifyAdminCaller(req, res);
      if (!admin) return;
      const { snapshotId, mode, targetUid } = req.body || {};
      if (!snapshotId || !mode) {
        return res.status(400).json({ ok: false, error: "snapshotId and mode are required" });
      }
      const result = await vaultEngine.restoreFromSnapshot(snapshotId, mode, targetUid, admin.email);
      return res.status(result.ok ? 200 : 400).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Restore failed" });
    }
  });

  app.post("/api/admin/security/audit", async (req, res) => {
    try {
      const admin = await verifyAdminCaller(req, res);
      if (!admin) return;
      const report = await vaultEngine.runLiveIntegrityAudit();
      return res.json({ ok: true, report });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Integrity audit failed" });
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

  const authRegisterLimiter = securityShield.createRouteLimiter("auth_register", 12, 10 * 60_000);
  const authLoginLimiter = securityShield.createRouteLimiter("auth_login", 20, 5 * 60_000);
  const authRecoveryLimiter = securityShield.createRouteLimiter("auth_recovery", 10, 10 * 60_000);

  // Atomic Registration endpoint (prevents orphan email/phone lockouts on network drop & repairs incomplete registrations)
  app.post("/api/auth/register", authRegisterLimiter, async (req, res) => {
    try {
      const result = await handleRegisterRequest((req.body as Record<string, any>) || {});
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("❌ /api/auth/register error:", err);
      return res.status(500).json({ ok: false, success: false, error: err?.message || "Registration failed" });
    }
  });

  // Email Verification OTP endpoint (for Registration & general email checks)
  app.post("/api/auth/email-otp", authRecoveryLimiter, async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    try {
      const result = await handleEmailOtpRoute((req.body as Record<string, any>) || {});
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("❌ /api/auth/email-otp error:", err);
      return res.status(500).json({ ok: false, success: false, error: err?.message || "Email verification failed" });
    }
  });

  // Login endpoint supporting Account Number, Phone Number, or Email with brute-force protection & Email OTP verification
  app.post("/api/auth/login", authLoginLimiter, async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    try {
      const body = req.body || {};
      const action = String(body.action || "login").toLowerCase().trim();

      if (action === "verify-otp") {
        const challenge = unsealLoginChallenge(body.loginChallenge);
        if (!challenge) {
          return res.status(401).json({
            ok: false,
            success: false,
            error: "লগইন সেশনের মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে আবার পাসওয়ার্ড দিয়ে লগইন করুন।",
          });
        }
        const check = verifyEmailOtpChallenge({
          otp: String(body.otp || ""),
          otpToken: body.otpToken,
          purpose: "login",
          email: challenge.email,
          uid: challenge.uid,
        });
        if (!check.ok) {
          return res.status(400).json({ ok: false, success: false, error: check.error });
        }
        return res.json({
          ok: true,
          success: true,
          session: challenge.session,
          user: challenge.user,
        });
      }

      if (action === "resend-otp") {
        const challenge = unsealLoginChallenge(body.loginChallenge);
        if (!challenge) {
          return res.status(401).json({
            ok: false,
            success: false,
            error: "লগইন সেশনের মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে আবার পাসওয়ার্ড দিয়ে লগইন করুন।",
          });
        }
        const otpRes = await sendEmailVerificationOtp({
          email: challenge.email,
          displayName: challenge.displayName,
          purpose: "login",
          uid: challenge.uid,
        });
        if (!otpRes.ok) {
          return res.status(otpRes.status || 500).json({
            ok: false,
            success: false,
            smtpConfigured: otpRes.smtpConfigured,
            error: otpRes.error,
          });
        }
        return res.json({
          ok: true,
          success: true,
          requiresEmailOtp: true,
          maskedEmail: otpRes.maskedEmail,
          otpToken: otpRes.otpToken,
          loginChallenge: body.loginChallenge,
          expiresInSec: otpRes.expiresInSec,
          message: otpRes.message,
        });
      }

      const { identifier, password } = body;
      if (typeof identifier !== "string" || typeof password !== "string" || !identifier.trim() || !password) {
        return res.status(400).json({ success: false, error: "Account/Phone number and password are required." });
      }

      const ip = securityShield.getClientIp(req);
      const lockKey = `${ip}:${identifier.trim().toLowerCase()}`;
      const lockCheck = securityShield.isAuthLocked(lockKey);
      if (lockCheck.locked) {
        return res.status(429).json({
          success: false,
          error: `অনেকবার ভুল পাসওয়ার্ড দেওয়ার কারণে সাময়িকভাবে লক করা হয়েছে। ${Math.ceil(lockCheck.retryAfterSec / 60)} মিনিট পর চেষ্টা করুন।`,
        });
      }

      const authKey = process.env.VITE_SUPABASE_ANON_KEY || supabaseServiceKey;
      if (!supabaseUrl || !authKey) {
        return res.status(503).json({ success: false, fallback: true, error: "Server Supabase config unavailable" });
      }

      const userRecord = await resolveUserByIdentifier(identifier);
      if (!userRecord?.email) {
        securityShield.recordAuthFailure(lockKey, ip, req.path);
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
        securityShield.recordAuthFailure(lockKey, ip, req.path);
        return res.status(401).json({ success: false, error: "Invalid account/phone number or password" });
      }

      securityShield.clearAuthFailure(lockKey);

      if (!isSmtpConfigured()) {
        return res.status(503).json({
          ok: false,
          success: false,
          smtpConfigured: false,
          error: "লগইন ইমেইল ভেরিফিকেশন কোড পাঠানোর জন্য সার্ভারে SMTP_USER এবং SMTP_PASS সেট করা হয়নি।",
        });
      }

      const otpRes = await sendEmailVerificationOtp({
        email: userRecord.email,
        displayName: userRecord.displayName,
        purpose: "login",
        uid: data.user.id,
      });
      if (!otpRes.ok) {
        return res.status(otpRes.status || 500).json({
          ok: false,
          success: false,
          smtpConfigured: otpRes.smtpConfigured,
          error: otpRes.error,
        });
      }

      const loginChallenge = sealLoginChallenge({
        uid: data.user.id,
        email: userRecord.email,
        displayName: userRecord.displayName,
        session: data.session,
        user: data.user,
      });

      return res.json({
        ok: true,
        success: true,
        requiresEmailOtp: true,
        maskedEmail: otpRes.maskedEmail,
        otpToken: otpRes.otpToken,
        loginChallenge,
        expiresInSec: otpRes.expiresInSec,
        message: otpRes.message,
      });
    } catch (err: any) {
      console.error("❌ /api/auth/login error:", err);
      return res.status(500).json({ success: false, error: err.message || "Authentication failed" });
    }
  });

  // Step 1 of Forgot Password: Check account existence & registered face photo availability (never exposes the reference photo)
  app.post("/api/auth/forgot-password/check", authRecoveryLimiter, async (req, res) => {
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
  app.post("/api/auth/forgot-password/verify-face", authRecoveryLimiter, async (req, res) => {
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
  app.post("/api/auth/forgot-password", authRecoveryLimiter, async (req, res) => {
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
  app.post("/api/auth/reset-password", authRecoveryLimiter, async (req, res) => {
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

  // API 0: Status Check with Debug Logs (tries all configured token candidates)
  app.get("/api/telegram-status", async (req, res) => {
    const candidates = getTelegramTokenCandidates();
    let activeToken = candidates[0]?.token || "";
    let activeSource = candidates[0]?.name || "";
    let botInfo: any = null;
    let webhookInfo: any = null;
    let chatInfo: any = null;
    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const host = req.headers.host;
    const currentBaseUrl = `${protocol}://${host}`;
    const webhookUrl = `${currentBaseUrl}/api/telegram-webhook`;

    const failedCandidates: string[] = [];
    for (const candidate of candidates) {
      const prefix = candidate.token.includes(":") ? candidate.token.split(":")[0] : "";
      try {
        const bRes = await fetch(`https://api.telegram.org/bot${candidate.token}/getMe`);
        const bJson: any = await bRes.json().catch(() => null);
        if (bJson?.ok) {
          activeToken = candidate.token;
          activeSource = candidate.name;
          botInfo = bJson;
          break;
        }
        failedCandidates.push(`${candidate.name}${prefix ? ` (${prefix}...)` : ""}: ${bJson?.description || bRes.status}`);
        if (!botInfo) botInfo = bJson;
      } catch (e: any) {
        failedCandidates.push(`${candidate.name}${prefix ? ` (${prefix}...)` : ""}: ${e?.message || "fetch error"}`);
      }
    }

    if (req.query.set === 'true') {
      try {
        const setRes = await fetch(`https://api.telegram.org/bot${activeToken}/setWebhook?url=${webhookUrl}`);
        const setData = await setRes.json();
        return res.json({
          message: 'Set Webhook request submitted to Telegram.',
          response: setData,
          token_source: activeSource,
          webhook_target: webhookUrl
        });
      } catch (e: any) {
        return res.status(500).json({ error: 'Failed to request setWebhook', details: e.message });
      }
    }

    if (botInfo?.ok && activeToken) {
      try {
        const [wRes, cRes] = await Promise.all([
          fetch(`https://api.telegram.org/bot${activeToken}/getWebhookInfo`),
          TELEGRAM_CHAT_ID
            ? fetch(`https://api.telegram.org/bot${activeToken}/getChat?chat_id=${encodeURIComponent(TELEGRAM_CHAT_ID)}`)
            : Promise.resolve(null),
        ]);
        webhookInfo = await wRes.json().catch(() => null);
        if (cRes) chatInfo = await cRes.json().catch(() => null);
      } catch (e) {}
    }

    const tokenFormatValid = /^\d{6,15}:[A-Za-z0-9_-]{20,}$/.test(activeToken);

    res.json({
      status: "online",
      deployment: process.env.VERCEL ? "Vercel (Polling Disabled)" : "Local/Generic",
      token_configured: Boolean(activeToken),
      token_source: activeSource || null,
      token_format_valid: tokenFormatValid,
      token_length: activeToken.length,
      token_prefix: activeToken ? activeToken.split(":")[0] : "",
      bot: botInfo?.ok ? "Connected ✅" : `Error ❌ (${botInfo?.description || "Unauthorized / Invalid Token"})`,
      bot_error: botInfo?.ok ? null : (botInfo?.description || "TELEGRAM_BOT_TOKEN invalid or revoked"),
      bot_details: botInfo?.result,
      chat_id: TELEGRAM_CHAT_ID,
      chat_ok: chatInfo ? Boolean(chatInfo?.ok) : true,
      chat_title: chatInfo?.result?.title || null,
      chat_error: chatInfo && !chatInfo?.ok ? (chatInfo?.description || null) : null,
      fallback_warnings: botInfo?.ok && failedCandidates.length > 0 ? failedCandidates : undefined,
      failed_candidates: !botInfo?.ok && failedCandidates.length > 0 ? failedCandidates : undefined,
      webhook_active: webhookInfo?.result?.url ? "Yes ✅" : "No ❌",
      current_webhook_url: webhookInfo?.result?.url || "None",
      suggested_webhook_url: webhookUrl,
      last_webhook_hits: webhookLogs,
      recent_logs: eventLogs,
      instructions: {
        notifier_url: `${currentBaseUrl}/api/telegram-notifier`,
        setup_webhook: `To enable bot replies on Vercel, visit: https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook?url=${webhookUrl}`,
        troubleshooting: "If messages fail with 401 Unauthorized, generate/copy a valid Bot Token from @BotFather and set TELEGRAM_BOT_TOKEN in Environment Variables."
      }
    });
  });

  const notifiedTxIds = new Map<string, number>();

  app.all("/api/telegram-remind", async (req, res) => {
    try {
      const protocol = req.headers["x-forwarded-proto"] || "https";
      const host = req.headers.host;
      const currentBaseUrl = `${protocol}://${host}`;
      const result = await sendUnclaimedOrderReminders(supabase, { baseUrl: currentBaseUrl });
      return res.json(result);
    } catch (err: any) {
      log(`⚠️ Telegram reminder error: ${err?.message || err}`);
      return res.status(500).json({ ok: false, error: err?.message || "Reminder error" });
    }
  });

  // API 1: Transaction Notifier (Called by Supabase Webhook OR Frontend)
  // Support both POST (from app/Supabase) and GET (for browser testing)
  app.all("/api/telegram-notifier", async (req, res) => {
    try {
      const payload: Record<string, any> = { ...(req.body || {}), ...(req.query || {}) };
      log(`🔔 NOTIFIER: Received ${req.method} call to /api/telegram-notifier`);

      const protocol = req.headers["x-forwarded-proto"] || "https";
      const host = req.headers.host;
      const currentBaseUrl = `${protocol}://${host}`;

      const result = await dispatchTelegramEvent(payload, {
        baseUrl: currentBaseUrl,
        skipDedupe: Boolean(payload?.skipDedupe || payload?.skip_dedupe || payload?.waitRetry || payload?.wait_retry),
      });
      if (!result.ok) {
        log(`⚠️ NOTIFIER: Telegram [${result.event_type || "alert"}] skipped (${result.code || result.status}): ${result.error}`);
        return res.status(result.status || 502).json({
          success: false,
          ok: false,
          code: result.code,
          token_source: result.tokenSource,
          event_type: result.event_type,
          error: result.error,
        });
      }

      log(`✅ NOTIFIER: Telegram [${result.event_type}] Message Sent Successfully.`);
      return res.json({
        success: true,
        ok: true,
        deduplicated: result.deduplicated,
        record_id: result.record_id,
        event_type: result.event_type,
        method: req.method,
        tg: result.tg,
      });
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
      if (!TELEGRAM_BOT_TOKEN) {
        return res.status(503).json({ error: "TELEGRAM_BOT_TOKEN is not set in Environment Variables." });
      }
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
  let isTokenInvalid = false;
  let isWebhookProtected = false;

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
    if (!TELEGRAM_BOT_TOKEN) {
      log("ℹ️ TELEGRAM_BOT_TOKEN not configured — Telegram polling skipped.");
      return;
    }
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
        const infoRes = await fetchWithTimeout(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo`, {}, 8000);
        const infoJson: any = await infoRes.json().catch(() => null);
        if (infoRes.status === 401 || infoJson?.error_code === 401) {
          log("⚠️ Telegram bot token rejected (Unauthorized). Polling paused — set valid TELEGRAM_BOT_TOKEN in Secrets.");
          isPollingDeactivated = true;
          isTokenInvalid = true;
        } else if (infoJson?.result?.url && /^https:\/\//i.test(String(infoJson.result.url))) {
          log(`ℹ️ Live webhook active (${infoJson.result.url}). Keeping webhook intact & skipping polling.`);
          isPollingDeactivated = true;
          isWebhookProtected = true;
        } else {
          const delRes = await fetchWithTimeout(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/deleteWebhook?drop_pending_updates=true`, {}, 8000);
          const delJson: any = await delRes.json().catch(() => null);
          if (delJson?.ok) {
            log("✅ Webhook deleted for polling (Polling Mode Active)");
          } else {
            log(`⚠️ Telegram bot token rejected (${delJson?.description || delRes.status}). Set valid TELEGRAM_BOT_TOKEN in Secrets.`);
            if (delRes.status === 401 || delJson?.error_code === 401) {
              isPollingDeactivated = true;
              isTokenInvalid = true;
            }
          }
        }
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

        // 3. Send 5-minute repeating Telegram reminders for orders nobody has accepted yet
        if (!isTokenInvalid) {
          const remRes = await sendUnclaimedOrderReminders(supabase);
          if (remRes.reminded > 0) {
            log(`⏰ Sent ${remRes.reminded} unclaimed order reminder(s) to Telegram.`);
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
          } else if (!isTokenInvalid && !isWebhookProtected) {
            if (isPollingDeactivated) {
              log("📡 Telegram Bot Mode changed to Polling. Resuming background polling...");
              try {
                const infoRes = await fetchWithTimeout(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo`, {}, 8000);
                const infoJson: any = await infoRes.json().catch(() => null);
                if (infoRes.status === 401 || infoJson?.error_code === 401) {
                  isTokenInvalid = true;
                  log("⚠️ Telegram token unauthorized — polling remains paused.");
                } else if (infoJson?.result?.url && /^https:\/\//i.test(String(infoJson.result.url))) {
                  isWebhookProtected = true;
                  log(`ℹ️ Keeping live webhook active (${infoJson.result.url}).`);
                } else {
                  const delRes = await fetchWithTimeout(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/deleteWebhook?drop_pending_updates=true`, {}, 8000);
                  const delJson: any = await delRes.json().catch(() => null);
                  if (delJson?.ok) {
                    isPollingDeactivated = false;
                    log("✅ Webhook deleted to resume polling");
                  }
                }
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
        } else if (!data.ok) {
          if (data.error_code === 401 || data.error_code === 409) {
            await new Promise(r => setTimeout(r, 30000));
          } else {
            await new Promise(r => setTimeout(r, 5000));
          }
        }
      } catch (e: any) {
        const msg = e?.name === 'AbortError' ? 'timeout' : (e?.message || 'network error');
        if (!msg.includes('fetch failed') && msg !== 'timeout' && !msg.includes('ECONNRESET')) {
          log(`❌ Polling Error: ${msg}`);
        }
        await new Promise(r => setTimeout(r, 5000));
      }
      await new Promise(r => setTimeout(r, 250));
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

        if (/^\/start(?:@[a-zA-Z0-9_]+)?$/i.test(String(text || "").trim())) {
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

        if (cbData.startsWith("claim_")) {
          const txId = cbData.slice("claim_".length);
          const { data: subAdmin } = await supabase
            .from('sub_admins')
            .select('*')
            .eq('telegram_id', telegramId)
            .maybeSingle();
          
          if (!subAdmin) {
            log(`⚠️ Unregistered click from ${telegramId}`);
            await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "❌ আপনি নিবন্ধিত নন! আগে প্রাইভেট বটে রেজিস্ট্রেশন করুন।", true);
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "❌ আপনি নিবন্ধিত নন! দয়া করে আপনার প্রাইভেট বটে রেজিস্ট্রেশন সম্পন্ন করুন।");
            return;
          }

          const { data: tx } = await supabase.from('transactions').select('*').eq('id', txId).maybeSingle();
          if (!tx) {
            await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "❌ অর্ডার পাওয়া যায়নি।", true);
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "❌ Order পাওয়া যায়নি।");
            return;
          }

          // Check if already claimed OR no longer pending/waiting_payment_info
          const currentAssignee = tx.assigned_sub_admin_id || tx.assignedSubAdminId;
          const isValidStatus = tx.status === 'pending' || tx.status === 'waiting_payment_info';
          if (currentAssignee || !isValidStatus) {
            log(`⏳ Already claimed or processing: ${txId} (Status: ${tx.status}, Assigned: ${currentAssignee})`);
            await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "⏳ এটি অলরেডি অন্য একজন ক্লেইম করেছেন বা প্রসেসিং হচ্ছে।", true);
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "⏳ দুঃখিত, এটি অলরেডি অন্য একজন ক্লেইম করেছেন বা প্রোসেসিং হচ্ছে।");
            return;
          }

          // PERMISSION CHECK (Restored)
          const allowedServices = subAdmin.allowed_services || [];
          const txType = tx.type?.toLowerCase(); 
          if (allowedServices.length > 0 && !allowedServices.includes(txType)) {
            log(`🚫 Access Denied: ${subAdmin.username} attempted to claim ${txType}`);
            await answerCb(TELEGRAM_BOT_TOKEN, cb.id, `❌ আপনি ${String(txType || '').replace('_', ' ').toUpperCase()} অর্ডার নেওয়ার জন্য অনুমোদিত নন।`, true);
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, `❌ <b>নিষেধাজ্ঞা:</b> আপনি ${txType.replace('_', ' ').toUpperCase()} অর্ডার ক্লেইম করার জন্য অনুমোদিত নন।`);
            return;
          }

          // Same-country validation BEFORE claiming Add Money / Deposit orders
          const countryCheck = await checkOperatorCountryMatchForTx(supabase, subAdmin, tx);
          if (!countryCheck.ok) {
            log(`🌍 Country mismatch: ${subAdmin.username} (${countryCheck.operatorCountry}) vs tx (${countryCheck.userCountry})`);
            await answerCb(
              TELEGRAM_BOT_TOKEN,
              cb.id,
              `❌ দেশ মিলেনি! ইউজার: ${countryCheck.userCountry || 'Unknown'}, আপনার দেশ: ${countryCheck.operatorCountry || 'Not Set'}।`,
              true
            );
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, countryCheck.message || '❌ ইউজার ও অপারেটরের বর্তমান দেশ এক না হলে Add Money অর্ডার ক্লেইম করা যাবে না।');
            return;
          }

          // Balance validation BEFORE claiming
          const balCheck = await checkOperatorBalanceForTx(supabase, subAdmin, tx);
          if (!balCheck.ok) {
            log(`💰 Insufficient balance: ${subAdmin.username} needs ${balCheck.requiredAmount} ${balCheck.opCurr}, available ${balCheck.availableBalance}`);
            await answerCb(
              TELEGRAM_BOT_TOKEN,
              cb.id,
              balCheck.popupText || `❌ পর্যাপ্ত ব্যালেন্স নেই! প্রয়োজন ${balCheck.requiredAmount} ${balCheck.opCurr}, আছে ${balCheck.availableBalance} ${balCheck.opCurr}।`,
              true
            );
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, balCheck.message || '❌ পর্যাপ্ত ব্যালেন্স নেই! দয়া করে আগে ওয়ালেট রিফিল করুন।');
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

          const { data: claimedRows, error: upError } = await supabase
            .from('transactions')
            .update({ 
              assigned_sub_admin_id: subAdmin.id, 
              status: targetClaimStatus, 
              claim_time: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              reclaim_notified: false
            })
            .eq('id', txId)
            .is('assigned_sub_admin_id', null)
            .in('status', ['pending', 'waiting_payment_info'])
            .select('id');

          if (!upError && claimedRows && claimedRows.length > 0) {
            await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "✅ অর্ডার ক্লেইম সফল হয়েছে!", false);
            const originalText = cb.message.text || "";
            const updatedText = originalText + `\n\n📌 <b>Claimed By:</b> ${subAdmin.full_name}\n⏳ <b>Status:</b> Claimed (Please Accept in Panel)`;
            
            await editMsg(TELEGRAM_BOT_TOKEN, cb.message.chat.id, cb.message.message_id, updatedText);
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, `✅ আপনি অর্ডারটি (ID: ${txId}) ক্লেইম করেছেন। প্যানেলে গিয়ে ৫ মিনিটের মধ্যে একশন না নিলে এটি পুনরায় ওপেন হয়ে যাবে।`);
            log(`🎉 Order ${txId} claimed by agent via Telegram`);
          } else if (!upError) {
            await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "⏳ এটি অলরেডি অন্য একজন ক্লেইম করেছেন।", true);
          } else {
            await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "❌ ক্লেইম করতে সমস্যা হয়েছে।", true);
            log(`🔥 DB Update Error: ${upError.message}`);
          }
        } else if (cbData.startsWith("ringclaim_")) {
          await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "প্রসেসিং হচ্ছে...", false);
          const ringId = cbData.slice("ringclaim_".length).trim();
          const { data: subAdmin } = await supabase
            .from('sub_admins')
            .select('*')
            .eq('telegram_id', telegramId)
            .maybeSingle();

          if (!subAdmin || subAdmin.status !== 'active') {
            await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "❌ আপনি নিবন্ধিত সক্রিয় অপারেটর নন! বটে <code>/start_your_username</code> পাঠিয়ে যুক্ত হোন।");
            return;
          }

          const opName = subAdmin.full_name || subAdmin.username;
          const claimRes = await acceptRingForResponder(supabase, {
            ringId,
            responderId: String(subAdmin.id),
            responderName: opName,
            responderRole: "sub_admin",
          });

          if (!claimRes.ok) {
            await sendMsg(
              TELEGRAM_BOT_TOKEN,
              cb.from.id,
              claimRes.alreadyClaimedBy
                ? `⏳ দুঃখিত, এই সমস্যাটি ইতিমধ্যে <b>${claimRes.alreadyClaimedBy}</b> রিসিভ করেছেন।`
                : `❌ ${claimRes.error || "সমস্যাটি ক্লেইম করা যায়নি"}`
            );
            return;
          }

          const appUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
          const chatPath = `/operator/messages?uid=${encodeURIComponent(claimRes.ring?.userUid || "")}`;
          const openLine = appUrl && /^https?:\/\//i.test(appUrl)
            ? `\n🔗 <a href="${appUrl}${chatPath}">সরাসরি Operator App চ্যাটে যান</a>`
            : "\n📱 Operator App খুলে Messages এ গিয়ে ইউজারের সাথে কথা বলুন।";
          await sendMsg(
            TELEGRAM_BOT_TOKEN,
            cb.from.id,
            `✅ আপনি সমস্যাটি (<b>${claimRes.ring?.issueTitle || "Support"}</b>) ক্লেইম করেছেন!${openLine}`
          );
        }
      }
    } catch (e: any) {
      log(`🔥 Update Process Error: ${e.message}`);
    }
  }

  // Serve Frontend
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    const assetsPath = path.join(distPath, "assets");
    app.use(
      "/assets",
      express.static(assetsPath, {
        maxAge: "365d",
        immutable: true,
      })
    );
    app.use("/assets", (_req, res) => {
      res.status(404).type("text/plain").send("Asset not found");
    });
    app.use(
      express.static(distPath, {
        index: false,
        maxAge: "1h",
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith(".html") ||
            filePath.endsWith("sw.js") ||
            filePath.endsWith("registerSW.js") ||
            filePath.endsWith(".webmanifest")
          ) {
            res.setHeader("Cache-Control", "no-cache");
          }
        },
      })
    );
    app.get("/api/*", (_req, res) => {
      res.status(404).json({ ok: false, error: "API route not found" });
    });
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 Server on port ${PORT}`);
    setTimeout(() => {
      // Start Multi-Location Auto-Backup & Pre-Crash Recovery Engine after port 3000 is ready
      void vaultEngine.init(supabase, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID);

      // Start Polling in background (Only if NOT on Vercel)
      if (!process.env.VERCEL) {
        pollUpdates();
      } else {
        log("⚠️ Vercel detected: Polling Disabled. Set up a Webhook at /api/telegram-webhook to handle updates.");
      }
    }, 1500).unref();
  });

  // Graceful Pre-Crash & Shutdown Emergency Snapshot Hooks
  let shuttingDown = false;
  const emergencySaveAndExit = async (signal: string, exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.warn(`⚠️ [${signal}] Saving emergency pre-crash vault snapshot...`);
    try {
      await Promise.race([
        vaultEngine.createBackup("pre_crash", `Emergency snapshot on ${signal}`, true),
        new Promise((r) => setTimeout(r, 4000)),
      ]);
    } catch {}
    server.close(() => process.exit(exitCode));
    setTimeout(() => process.exit(exitCode), 4500).unref();
  };

  process.on("SIGTERM", () => void emergencySaveAndExit("SIGTERM", 0));
  process.on("SIGINT", () => void emergencySaveAndExit("SIGINT", 0));
  process.on("uncaughtException", (err) => {
    console.error("🔥 Uncaught Exception:", err);
    securityShield.logEvent("critical", "crash_detect", "process", "/process", `Uncaught exception: ${err?.message || err}`);
    void vaultEngine.createBackup("pre_crash", `UncaughtException: ${err?.message || "error"}`, true);
  });
  process.on("unhandledRejection", (reason: any) => {
    console.error("🔥 Unhandled Rejection:", reason);
    securityShield.logEvent("warning", "crash_detect", "process", "/process", `Unhandled rejection: ${reason?.message || reason}`);
  });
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
