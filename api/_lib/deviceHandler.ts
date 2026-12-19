import crypto from "crypto";
import bcrypt from "bcryptjs";
import { createClient } from "@supabase/supabase-js";

const MAX_DEVICES_PER_ACCOUNT = 25;

type DeviceStatus = "active" | "logged_out" | "blocked";

interface StoredDeviceRecord {
  deviceId: string;
  sessionId: string;
  label: string;
  browser: string;
  os: string;
  isMobile: boolean;
  isStandalone: boolean;
  ip: string;
  firstLoginAt: string;
  lastActiveAt: string;
  status: DeviceStatus;
  loggedOutAt?: string;
  blockedAt?: string;
  sessionTokenHash?: string;
}

const ALLOWED_ACTIONS = new Set([
  "register",
  "heartbeat",
  "list",
  "logout",
  "logout_others",
  "logout_all",
  "block",
  "unblock",
  "remove",
]);

function getEnv(name: string): string {
  return process.env[name] || "";
}

function getAdminClient() {
  const supabaseUrl = getEnv("VITE_SUPABASE_URL") || getEnv("SUPABASE_URL");
  const serviceRoleKey =
    getEnv("SUPABASE_SERVICE_ROLE_KEY") || getEnv("VITE_SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function sanitizeStr(val: unknown, maxLen: number): string {
  return String(val ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

function sanitizeDeviceId(val: unknown): string {
  return String(val ?? "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
}

function extractClientIp(req: any): string {
  const xff = req.headers?.["x-forwarded-for"];
  const raw = Array.isArray(xff) ? xff[0] : typeof xff === "string" ? xff : "";
  let ip = raw.split(",")[0]?.trim() || "";
  if (!ip) {
    ip = String(req.headers?.["x-real-ip"] || req.socket?.remoteAddress || "").trim();
  }
  ip = ip.replace(/^::ffff:/i, "");
  if (!ip || ip === "::1") return "127.0.0.1";
  return ip.slice(0, 64);
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function safeEqualHex(a?: string, b?: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

function toPublicDevices(list: StoredDeviceRecord[], currentDeviceId: string) {
  return list
    .slice()
    .sort((a, b) => {
      if (a.deviceId === currentDeviceId) return -1;
      if (b.deviceId === currentDeviceId) return 1;
      return new Date(b.lastActiveAt || 0).getTime() - new Date(a.lastActiveAt || 0).getTime();
    })
    .map(({ sessionTokenHash: _hidden, ...rest }) => ({
      ...rest,
      isCurrent: Boolean(currentDeviceId && rest.deviceId === currentDeviceId),
    }));
}

function trimDevices(list: StoredDeviceRecord[], protectDeviceId?: string): StoredDeviceRecord[] {
  if (list.length <= MAX_DEVICES_PER_ACCOUNT) return list;
  const sorted = list.slice().sort((a, b) => {
    // Keep current & blocked devices first, then most recently active
    if (a.deviceId === protectDeviceId) return -1;
    if (b.deviceId === protectDeviceId) return 1;
    if (a.status === "blocked" && b.status !== "blocked") return -1;
    if (b.status === "blocked" && a.status !== "blocked") return 1;
    return new Date(b.lastActiveAt || 0).getTime() - new Date(a.lastActiveAt || 0).getTime();
  });
  return sorted.slice(0, MAX_DEVICES_PER_ACCOUNT);
}

async function readDeviceRegistry(supabase: any, key: string): Promise<StoredDeviceRecord[]> {
  const { data, error } = await supabase
    .from("admin_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error || !data?.value) return [];
  const raw = Array.isArray(data.value?.devices) ? data.value.devices : [];
  return raw.filter((item: any) => item && typeof item.deviceId === "string");
}

async function writeDeviceRegistry(
  supabase: any,
  key: string,
  devices: StoredDeviceRecord[]
): Promise<boolean> {
  const payload = { devices, updatedAt: new Date().toISOString() };
  const { data: existing } = await supabase
    .from("admin_settings")
    .select("id")
    .eq("key", key)
    .maybeSingle();

  if (existing?.id) {
    const { error } = await supabase
      .from("admin_settings")
      .update({ value: payload, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    return !error;
  }

  const { error } = await supabase
    .from("admin_settings")
    .insert({ key, value: payload, updated_at: new Date().toISOString() });
  return !error;
}

export async function handleDeviceRequest(req: any, res: any) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const supabase = getAdminClient();
  if (!supabase) {
    return res.status(503).json({ ok: false, error: "Server database unavailable" });
  }

  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const scope = sanitizeStr(body.scope, 16).toLowerCase();
    const action = sanitizeStr(body.action, 24).toLowerCase();
    const deviceId = sanitizeDeviceId(body.deviceId || req.headers?.["x-device-id"]);
    const targetDeviceId = sanitizeDeviceId(body.targetDeviceId);
    const clientIp = extractClientIp(req);
    const nowIso = new Date().toISOString();

    if (scope !== "user" && scope !== "operator") {
      return res.status(400).json({ ok: false, error: "Invalid scope" });
    }
    if (!ALLOWED_ACTIONS.has(action)) {
      return res.status(400).json({ ok: false, error: "Invalid action" });
    }
    if (!deviceId) {
      return res.status(400).json({ ok: false, error: "Missing deviceId" });
    }

    let registryKey = "";
    let authenticatedOperatorId: string | null = null;
    let issuedSessionToken: string | undefined;
    let requireActiveExistingDevice = false;

    if (scope === "user") {
      const authHeader = String(req.headers?.authorization || "");
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        return res.status(401).json({ ok: false, error: "Authentication required" });
      }
      const { data: authData, error: authErr } = await supabase.auth.getUser(token);
      if (authErr || !authData?.user?.id) {
        return res.status(401).json({ ok: false, error: "Invalid session token" });
      }
      registryKey = `user_devices_${authData.user.id}`;
    } else {
      // Operator scope
      if (action === "register") {
        const username = sanitizeStr(body.username, 64);
        const password = String(body.password ?? "");
        if (!username || !password) {
          return res.status(401).json({ ok: false, error: "Username and password required" });
        }
        const { data: subAdmin, error: opErr } = await supabase
          .from("sub_admins")
          .select("id, username, password, status")
          .eq("username", username)
          .maybeSingle();

        if (opErr || !subAdmin) {
          return res.status(401).json({ ok: false, error: "Invalid username or password" });
        }
        if (subAdmin.status !== "active") {
          return res.status(403).json({ ok: false, error: "Account suspended. Contact admin." });
        }
        const isMatch = await bcrypt.compare(password, String(subAdmin.password || ""));
        if (!isMatch) {
          return res.status(401).json({ ok: false, error: "Invalid username or password" });
        }
        authenticatedOperatorId = String(subAdmin.id);
        registryKey = `operator_devices_${authenticatedOperatorId}`;
        issuedSessionToken = crypto.randomBytes(24).toString("hex");
      } else {
        const opId = sanitizeStr(req.headers?.["x-operator-id"], 64);
        const opSession = sanitizeStr(req.headers?.["x-operator-session"], 128);
        if (!opId || !opSession) {
          return res.status(401).json({
            ok: false,
            code: "SESSION_MISSING",
            error: "Operator session verification required",
          });
        }
        const { data: opRow } = await supabase
          .from("sub_admins")
          .select("id, status")
          .eq("id", opId)
          .maybeSingle();

        if (!opRow || opRow.status !== "active") {
          return res.status(403).json({
            ok: false,
            code: "ACCOUNT_SUSPENDED",
            error: "Operator account is not active",
          });
        }
        authenticatedOperatorId = String(opRow.id);
        registryKey = `operator_devices_${authenticatedOperatorId}`;
        requireActiveExistingDevice = true;
      }
    }

    const devices = await readDeviceRegistry(supabase, registryKey);
    const existingIdx = devices.findIndex((d) => d.deviceId === deviceId);
    const existing = existingIdx >= 0 ? devices[existingIdx] : undefined;

    if (scope === "operator" && requireActiveExistingDevice) {
      const providedToken = sanitizeStr(req.headers?.["x-operator-session"], 128);
      const providedHash = sha256Hex(providedToken);
      if (!existing) {
        return res.status(401).json({
          ok: false,
          code: "SESSION_REVOKED",
          error: "Device session not found. Please log in again.",
        });
      }
      if (existing.status === "blocked") {
        return res.status(403).json({
          ok: false,
          code: "DEVICE_BLOCKED",
          error: "এই ডিভাইসটি ব্লক করা হয়েছে।",
        });
      }
      if (existing.status === "logged_out" || !safeEqualHex(existing.sessionTokenHash, providedHash)) {
        return res.status(401).json({
          ok: false,
          code: "SESSION_REVOKED",
          error: "অন্য ডিভাইস থেকে এই সেশনটি লগআউট করা হয়েছে।",
        });
      }
    }

    if (action === "register") {
      if (existing?.status === "blocked") {
        return res.status(403).json({
          ok: false,
          code: "DEVICE_BLOCKED",
          error: "এই ডিভাইসটি ব্লক করা আছে। অন্য ডিভাইস থেকে আনব্লক করুন।",
        });
      }

      const nextRecord: StoredDeviceRecord = {
        deviceId,
        sessionId: sanitizeDeviceId(body.sessionId) || existing?.sessionId || deviceId,
        label: sanitizeStr(body.label, 80) || existing?.label || "Browser Device",
        browser: sanitizeStr(body.browser, 40) || existing?.browser || "Browser",
        os: sanitizeStr(body.os, 40) || existing?.os || "Device",
        isMobile: Boolean(body.isMobile),
        isStandalone: Boolean(body.isStandalone),
        ip: clientIp,
        firstLoginAt: existing?.firstLoginAt || nowIso,
        lastActiveAt: nowIso,
        status: "active",
        loggedOutAt: undefined,
        blockedAt: undefined,
        ...(issuedSessionToken ? { sessionTokenHash: sha256Hex(issuedSessionToken) } : {}),
      };

      const nextList = trimDevices(
        existingIdx >= 0
          ? devices.map((d, i) => (i === existingIdx ? nextRecord : d))
          : [nextRecord, ...devices],
        deviceId
      );

      await writeDeviceRegistry(supabase, registryKey, nextList);

      return res.status(200).json({
        ok: true,
        sessionToken: issuedSessionToken,
        device: toPublicDevices([nextRecord], deviceId)[0],
        devices: toPublicDevices(nextList, deviceId),
      });
    }

    if (action === "heartbeat") {
      if (!existing) {
        return res.status(200).json({ ok: true, code: "NOT_REGISTERED" });
      }
      if (existing.status === "blocked") {
        return res.status(403).json({
          ok: false,
          code: "DEVICE_BLOCKED",
          error: "এই ডিভাইসটি ব্লক করা হয়েছে।",
        });
      }
      if (existing.status === "logged_out") {
        return res.status(401).json({
          ok: false,
          code: "SESSION_REVOKED",
          error: "অন্য ডিভাইস থেকে এই সেশনটি লগআউট করা হয়েছে।",
        });
      }

      // Only persist heartbeat write if older than 45s or IP changed (saves DB quota at scale!)
      const lastMs = new Date(existing.lastActiveAt || 0).getTime();
      if (Date.now() - lastMs > 45_000 || existing.ip !== clientIp) {
        const updated = devices.map((d) =>
          d.deviceId === deviceId
            ? {
                ...d,
                lastActiveAt: nowIso,
                ip: clientIp,
                sessionId: sanitizeDeviceId(body.sessionId) || d.sessionId,
              }
            : d
        );
        await writeDeviceRegistry(supabase, registryKey, updated);
      }

      return res.status(200).json({ ok: true, status: "active" });
    }

    if (action === "list") {
      return res.status(200).json({
        ok: true,
        devices: toPublicDevices(devices, deviceId),
      });
    }

    if (action === "logout") {
      const target = targetDeviceId || deviceId;
      const updated = devices.map((d) =>
        d.deviceId === target
          ? {
              ...d,
              status: "logged_out" as DeviceStatus,
              loggedOutAt: nowIso,
              sessionTokenHash: undefined,
            }
          : d
      );
      await writeDeviceRegistry(supabase, registryKey, updated);
      return res.status(200).json({
        ok: true,
        devices: toPublicDevices(updated, deviceId),
      });
    }

    if (action === "logout_others") {
      const updated = devices.map((d) => {
        if (d.deviceId === deviceId || d.status === "blocked") return d;
        return {
          ...d,
          status: "logged_out" as DeviceStatus,
          loggedOutAt: nowIso,
          sessionTokenHash: undefined,
        };
      });
      await writeDeviceRegistry(supabase, registryKey, updated);
      return res.status(200).json({
        ok: true,
        devices: toPublicDevices(updated, deviceId),
      });
    }

    if (action === "logout_all") {
      const updated = devices.map((d) => {
        if (d.status === "blocked") return d;
        return {
          ...d,
          status: "logged_out" as DeviceStatus,
          loggedOutAt: nowIso,
          sessionTokenHash: undefined,
        };
      });
      await writeDeviceRegistry(supabase, registryKey, updated);
      return res.status(200).json({
        ok: true,
        devices: toPublicDevices(updated, deviceId),
      });
    }

    if (action === "block") {
      if (!targetDeviceId) {
        return res.status(400).json({ ok: false, error: "Missing targetDeviceId" });
      }
      if (targetDeviceId === deviceId) {
        return res.status(400).json({
          ok: false,
          error: "বর্তমান ডিভাইসটি ব্লক করা যাবে না। অন্য ডিভাইস থেকে চেষ্টা করুন।",
        });
      }
      const updated = devices.map((d) =>
        d.deviceId === targetDeviceId
          ? {
              ...d,
              status: "blocked" as DeviceStatus,
              blockedAt: nowIso,
              loggedOutAt: nowIso,
              sessionTokenHash: undefined,
            }
          : d
      );
      await writeDeviceRegistry(supabase, registryKey, updated);
      return res.status(200).json({
        ok: true,
        devices: toPublicDevices(updated, deviceId),
      });
    }

    if (action === "unblock") {
      if (!targetDeviceId) {
        return res.status(400).json({ ok: false, error: "Missing targetDeviceId" });
      }
      const updated = devices.map((d) =>
        d.deviceId === targetDeviceId
          ? {
              ...d,
              status: "logged_out" as DeviceStatus,
              blockedAt: undefined,
            }
          : d
      );
      await writeDeviceRegistry(supabase, registryKey, updated);
      return res.status(200).json({
        ok: true,
        devices: toPublicDevices(updated, deviceId),
      });
    }

    if (action === "remove") {
      if (!targetDeviceId) {
        return res.status(400).json({ ok: false, error: "Missing targetDeviceId" });
      }
      if (targetDeviceId === deviceId) {
        return res.status(400).json({
          ok: false,
          error: "বর্তমান ডিভাইস মুছে ফেলা যাবে না।",
        });
      }
      const updated = devices.filter((d) => d.deviceId !== targetDeviceId);
      await writeDeviceRegistry(supabase, registryKey, updated);
      return res.status(200).json({
        ok: true,
        devices: toPublicDevices(updated, deviceId),
      });
    }

    return res.status(400).json({ ok: false, error: "Unhandled action" });
  } catch (err: any) {
    console.error("[deviceHandler] Error:", err?.message || err);
    return res.status(500).json({ ok: false, error: "Device service error" });
  }
}
