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
  "record_visit",
  "record_guest_visit",
  "list_visitors",
]);

const VISITOR_REGISTRY_KEY = "site_account_visitors";
const GUEST_VISITOR_REGISTRY_KEY = "site_guest_visitors";
const MAX_STORED_VISITORS = 500;
const ADMIN_EMAILS = new Set([
  "tuktakbets@gmail.com",
  "shohagrana284650@gmail.com",
  "shohagrana28465@gmail.com",
  "shohagrana84650@gmail.com",
  "shohagrana4650@gmail.com",
  "shohagrana650@gmail.com",
  "shohagrana60@gmail.com",
]);

interface StoredVisitorRecord {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  provider: string;
  providers: string[];
  isGoogle: boolean;
  firstVisitAt: string;
  lastVisitAt: string;
  lastSignInAt?: string;
  createdAt?: string;
  visitCount: number;
  lastPath: string;
  ip: string;
  deviceLabel: string;
}

async function readVisitorRegistry(supabase: any): Promise<StoredVisitorRecord[]> {
  const { data, error } = await supabase
    .from("admin_settings")
    .select("value")
    .eq("key", VISITOR_REGISTRY_KEY)
    .maybeSingle();
  if (error || !data?.value) return [];
  const raw = Array.isArray(data.value?.visitors) ? data.value.visitors : [];
  return raw.filter((item: any) => item && typeof item.uid === "string");
}

async function writeVisitorRegistry(supabase: any, visitors: StoredVisitorRecord[]): Promise<boolean> {
  const trimmed = visitors
    .slice()
    .sort((a, b) => new Date(b.lastVisitAt || 0).getTime() - new Date(a.lastVisitAt || 0).getTime())
    .slice(0, MAX_STORED_VISITORS);
  const payload = { visitors: trimmed, updatedAt: new Date().toISOString() };
  const { data: existing } = await supabase
    .from("admin_settings")
    .select("id")
    .eq("key", VISITOR_REGISTRY_KEY)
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
    .insert({ key: VISITOR_REGISTRY_KEY, value: payload, updated_at: new Date().toISOString() });
  return !error;
}

interface StoredGuestVisitorRecord {
  visitorId: string;
  ip: string;
  country?: string;
  city?: string;
  deviceLabel: string;
  isMobile: boolean;
  referrer: string;
  firstVisitAt: string;
  lastVisitAt: string;
  visitCount: number;
  lastPath: string;
}

async function readGuestVisitorRegistry(supabase: any): Promise<StoredGuestVisitorRecord[]> {
  const { data, error } = await supabase
    .from("admin_settings")
    .select("value")
    .eq("key", GUEST_VISITOR_REGISTRY_KEY)
    .maybeSingle();
  if (error || !data?.value) return [];
  const raw = Array.isArray(data.value?.visitors) ? data.value.visitors : [];
  return raw.filter((item: any) => item && typeof item.visitorId === "string");
}

async function writeGuestVisitorRegistry(supabase: any, visitors: StoredGuestVisitorRecord[]): Promise<boolean> {
  const trimmed = visitors
    .slice()
    .sort((a, b) => new Date(b.lastVisitAt || 0).getTime() - new Date(a.lastVisitAt || 0).getTime())
    .slice(0, MAX_STORED_VISITORS);
  const payload = { visitors: trimmed, updatedAt: new Date().toISOString() };
  const { data: existing } = await supabase
    .from("admin_settings")
    .select("id")
    .eq("key", GUEST_VISITOR_REGISTRY_KEY)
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
    .insert({ key: GUEST_VISITOR_REGISTRY_KEY, value: payload, updated_at: new Date().toISOString() });
  return !error;
}

function extractGeoFromHeaders(req: any): { country: string; city: string } {
  const rawCountry = String(
    req.headers?.["x-vercel-ip-country"] || req.headers?.["cf-ipcountry"] || ""
  ).trim();
  const rawCity = String(req.headers?.["x-vercel-ip-city"] || "").trim();
  let city = rawCity;
  try {
    if (rawCity) city = decodeURIComponent(rawCity);
  } catch {}
  return {
    country: sanitizeStr(rawCountry, 16).toUpperCase(),
    city: sanitizeStr(city, 64),
  };
}

function extractReferrerHost(rawRef: unknown): string {
  const s = sanitizeStr(rawRef, 300);
  if (!s) return "Direct";
  try {
    const u = new URL(s);
    return sanitizeStr(u.hostname.replace(/^www\./i, ""), 80) || "Direct";
  } catch {
    return "Direct";
  }
}

function extractUserProviders(authUser: any): { provider: string; providers: string[]; isGoogle: boolean } {
  const providerSet = new Set<string>();
  const primary = sanitizeStr(authUser?.app_metadata?.provider, 32).toLowerCase();
  if (primary) providerSet.add(primary);
  if (Array.isArray(authUser?.app_metadata?.providers)) {
    for (const p of authUser.app_metadata.providers) {
      const clean = sanitizeStr(p, 32).toLowerCase();
      if (clean) providerSet.add(clean);
    }
  }
  if (Array.isArray(authUser?.identities)) {
    for (const id of authUser.identities) {
      const clean = sanitizeStr(id?.provider, 32).toLowerCase();
      if (clean) providerSet.add(clean);
    }
  }
  const providers = Array.from(providerSet);
  const isGoogle = providers.includes("google");
  const provider = isGoogle ? "google" : primary || providers[0] || "email";
  return { provider, providers, isGoogle };
}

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

    if (!ALLOWED_ACTIONS.has(action)) {
      return res.status(400).json({ ok: false, error: "Invalid action" });
    }

    // Anonymous / Unknown Visitor Tracking (records non-logged-in visitors without personal email/identity)
    if (action === "record_guest_visit") {
      const visitorId = sanitizeDeviceId(body.deviceId || body.visitorId || req.headers?.["x-device-id"]);
      if (!visitorId) {
        return res.status(400).json({ ok: false, error: "Missing visitorId" });
      }
      const ua = String(req.headers?.["user-agent"] || "");
      // Skip common automated health checks / bots so real human visits stay clear
      if (/bot|crawler|spider|headless|uptime|pingdom|curl|wget/i.test(ua)) {
        return res.status(200).json({ ok: true, skipped: "bot" });
      }

      const lastPath = sanitizeStr(body.path || "/", 120) || "/";
      const deviceLabel = sanitizeStr(body.deviceLabel || "Browser", 80) || "Browser";
      const isMobile = Boolean(body.isMobile);
      const referrer = extractReferrerHost(body.referrer);
      const { country, city } = extractGeoFromHeaders(req);

      const guests = await readGuestVisitorRegistry(supabase);
      const idx = guests.findIndex((g) => g.visitorId === visitorId);
      const prev = idx >= 0 ? guests[idx] : undefined;

      const nextGuest: StoredGuestVisitorRecord = {
        visitorId,
        ip: clientIp,
        country: country || prev?.country || "",
        city: city || prev?.city || "",
        deviceLabel: deviceLabel || prev?.deviceLabel || "Browser",
        isMobile: isMobile || Boolean(prev?.isMobile),
        referrer: prev?.referrer && prev.referrer !== "Direct" ? prev.referrer : referrer,
        firstVisitAt: prev?.firstVisitAt || nowIso,
        lastVisitAt: nowIso,
        visitCount: (prev?.visitCount || 0) + 1,
        lastPath,
      };

      const nextGuests =
        idx >= 0
          ? guests.map((g, i) => (i === idx ? nextGuest : g))
          : [nextGuest, ...guests];

      await writeGuestVisitorRegistry(supabase, nextGuests);
      return res.status(200).json({ ok: true, recorded: true });
    }

    // Account Visitor Tracking (records authenticated Google / Email account visits)
    if (action === "record_visit") {
      const authHeader = String(req.headers?.authorization || "");
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        return res.status(401).json({ ok: false, error: "Authentication required" });
      }
      const { data: authData, error: authErr } = await supabase.auth.getUser(token);
      const authUser = authData?.user;
      if (authErr || !authUser?.id) {
        return res.status(401).json({ ok: false, error: "Invalid session token" });
      }

      const { provider, providers, isGoogle } = extractUserProviders(authUser);
      const email = sanitizeStr(authUser.email, 160);
      const displayName = sanitizeStr(
        authUser.user_metadata?.full_name ||
          authUser.user_metadata?.name ||
          (email ? email.split("@")[0] : "User"),
        100
      );
      const avatarUrl = sanitizeStr(
        authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || "",
        400
      );
      const safeAvatar = avatarUrl.startsWith("http") ? avatarUrl : "";
      const lastPath = sanitizeStr(body.path || "/", 120) || "/";
      const deviceLabel = sanitizeStr(body.deviceLabel || "Browser", 80) || "Browser";

      const visitors = await readVisitorRegistry(supabase);
      const idx = visitors.findIndex((v) => v.uid === authUser.id);
      const prev = idx >= 0 ? visitors[idx] : undefined;

      const nextVisitor: StoredVisitorRecord = {
        uid: authUser.id,
        email: email || prev?.email || "",
        displayName: displayName || prev?.displayName || "User",
        avatarUrl: safeAvatar || prev?.avatarUrl || "",
        provider,
        providers: Array.from(new Set([...(prev?.providers || []), ...providers])),
        isGoogle: Boolean(isGoogle || prev?.isGoogle),
        firstVisitAt: prev?.firstVisitAt || nowIso,
        lastVisitAt: nowIso,
        lastSignInAt: authUser.last_sign_in_at || prev?.lastSignInAt || nowIso,
        createdAt: authUser.created_at || prev?.createdAt || nowIso,
        visitCount: (prev?.visitCount || 0) + 1,
        lastPath,
        ip: clientIp,
        deviceLabel,
      };

      const nextVisitors =
        idx >= 0
          ? visitors.map((v, i) => (i === idx ? nextVisitor : v))
          : [nextVisitor, ...visitors];

      await writeVisitorRegistry(supabase, nextVisitors);
      return res.status(200).json({ ok: true, recorded: true });
    }

    // Admin-only Visitor List (merges live visitor log with Supabase Auth users so past Google accounts show too)
    if (action === "list_visitors") {
      const authHeader = String(req.headers?.authorization || "");
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        return res.status(401).json({ ok: false, error: "Authentication required" });
      }
      const { data: authData, error: authErr } = await supabase.auth.getUser(token);
      const caller = authData?.user;
      if (authErr || !caller?.id) {
        return res.status(401).json({ ok: false, error: "Invalid session token" });
      }
      let isAdminCaller = ADMIN_EMAILS.has(String(caller.email || "").toLowerCase());
      if (!isAdminCaller) {
        const { data: callerRow } = await supabase
          .from("users")
          .select("role")
          .eq("uid", caller.id)
          .maybeSingle();
        isAdminCaller = callerRow?.role === "admin";
      }
      if (!isAdminCaller) {
        return res.status(403).json({ ok: false, error: "Forbidden: Admin access required" });
      }

      const storedVisitors = await readVisitorRegistry(supabase);
      const byUid = new Map<string, StoredVisitorRecord>();
      for (const v of storedVisitors) {
        byUid.set(v.uid, v);
      }

      // Also enrich from Supabase Auth users so previous Google/Email logins appear immediately
      try {
        const { data: listData } = await supabase.auth.admin.listUsers({ page: 1, perPage: 300 });
        for (const u of listData?.users || []) {
          if (!u?.id) continue;
          const { provider, providers, isGoogle } = extractUserProviders(u);
          const existingRec = byUid.get(u.id);
          const email = sanitizeStr(u.email, 160);
          const displayName = sanitizeStr(
            u.user_metadata?.full_name || u.user_metadata?.name || (email ? email.split("@")[0] : "User"),
            100
          );
          const rawAvatar = sanitizeStr(
            u.user_metadata?.avatar_url || u.user_metadata?.picture || "",
            400
          );
          const safeAvatar = rawAvatar.startsWith("http") ? rawAvatar : "";

          if (existingRec) {
            byUid.set(u.id, {
              ...existingRec,
              email: existingRec.email || email,
              displayName: existingRec.displayName || displayName,
              avatarUrl: existingRec.avatarUrl || safeAvatar,
              provider: isGoogle ? "google" : existingRec.provider || provider,
              providers: Array.from(new Set([...(existingRec.providers || []), ...providers])),
              isGoogle: Boolean(existingRec.isGoogle || isGoogle),
              lastSignInAt: u.last_sign_in_at || existingRec.lastSignInAt,
              createdAt: u.created_at || existingRec.createdAt,
            });
          } else {
            byUid.set(u.id, {
              uid: u.id,
              email,
              displayName,
              avatarUrl: safeAvatar,
              provider,
              providers,
              isGoogle,
              firstVisitAt: u.created_at || nowIso,
              lastVisitAt: u.last_sign_in_at || u.created_at || nowIso,
              lastSignInAt: u.last_sign_in_at || u.created_at || undefined,
              createdAt: u.created_at || undefined,
              visitCount: 1,
              lastPath: "/dashboard",
              ip: "—",
              deviceLabel: "Previous login",
            });
          }
        }
      } catch (listErr: any) {
        console.warn("[list_visitors] auth.admin.listUsers skipped:", listErr?.message || listErr);
      }

      const visitors = Array.from(byUid.values()).sort(
        (a, b) => new Date(b.lastVisitAt || 0).getTime() - new Date(a.lastVisitAt || 0).getTime()
      );
      const guestVisitors = (await readGuestVisitorRegistry(supabase)).sort(
        (a, b) => new Date(b.lastVisitAt || 0).getTime() - new Date(a.lastVisitAt || 0).getTime()
      );
      return res.status(200).json({ ok: true, visitors, guestVisitors });
    }

    if (scope !== "user" && scope !== "operator") {
      return res.status(400).json({ ok: false, error: "Invalid scope" });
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
