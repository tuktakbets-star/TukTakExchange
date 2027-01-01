import { GoogleGenAI } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { securityShield } from "./securityShield.js";
import { vaultEngine } from "./vaultEngine.js";
import {
  dispatchTelegramEvent,
  getTelegramConfig,
  getTelegramTokenCandidates,
} from "./telegramHelper.js";

export interface GuardianCaller {
  kind: "user" | "admin" | "operator" | "none";
  uid?: string;
  email?: string;
  name?: string;
}

const ALLOWED_ADMIN_ROUTES = new Set([
  "/admin-dashboard",
  "/admin-dashboard/guardian",
  "/admin-dashboard/deposits",
  "/admin-dashboard/send-money",
  "/admin-dashboard/exchange",
  "/admin-dashboard/withdraw",
  "/admin-dashboard/recharge",
  "/admin-dashboard/sub-admins",
  "/admin-dashboard/sub-admin-logs",
  "/admin-dashboard/users",
  "/admin-dashboard/visitors",
  "/admin-dashboard/rates",
  "/admin-dashboard/notifications",
  "/admin-dashboard/messages",
  "/admin-dashboard/disputes",
  "/admin-dashboard/security",
  "/admin-dashboard/settings",
]);

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/aac",
]);

let cachedSnapshot: { data: any; expiresAt: number } | null = null;
let cachedTgStatus: { data: any; expiresAt: number } | null = null;

async function getLiveTelegramStatus(forceFresh = false): Promise<{
  healthy: boolean;
  configured: boolean;
  botOk: boolean;
  chatOk: boolean;
  username: string;
  chatTitle: string;
  tokenSource: string;
  error: string | null;
}> {
  const nowMs = Date.now();
  if (!forceFresh && cachedTgStatus && cachedTgStatus.expiresAt > nowMs) {
    return cachedTgStatus.data;
  }

  const candidates = getTelegramTokenCandidates();
  const { chatId } = getTelegramConfig();

  if (candidates.length === 0 || !chatId) {
    const res = {
      healthy: false,
      configured: false,
      botOk: false,
      chatOk: false,
      username: "",
      chatTitle: "",
      tokenSource: "",
      error: "TELEGRAM_BOT_TOKEN বা TELEGRAM_CHAT_ID সেট করা নেই।",
    };
    cachedTgStatus = { data: res, expiresAt: nowMs + 15_000 };
    return res;
  }

  let activeToken = "";
  let activeSource = "";
  let username = "";
  let lastErr = "Unauthorized";

  for (const candidate of candidates) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    try {
      const bRes = await fetch(`https://api.telegram.org/bot${candidate.token}/getMe`, {
        signal: ctrl.signal,
      });
      const bJson: any = await bRes.json().catch(() => null);
      if (bJson?.ok) {
        activeToken = candidate.token;
        activeSource = candidate.name;
        username = String(bJson?.result?.username || "");
        break;
      }
      lastErr = String(bJson?.description || `HTTP ${bRes.status}`);
    } catch (e: any) {
      lastErr = String(e?.name === "AbortError" ? "Timeout" : e?.message || "Fetch error");
    } finally {
      clearTimeout(timer);
    }
  }

  if (!activeToken) {
    const res = {
      healthy: false,
      configured: true,
      botOk: false,
      chatOk: false,
      username: "",
      chatTitle: "",
      tokenSource: candidates[0]?.name || "",
      error: lastErr,
    };
    cachedTgStatus = { data: res, expiresAt: nowMs + 15_000 };
    return res;
  }

  let chatOk = true;
  let chatTitle = "";
  let chatErr: string | null = null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const cRes = await fetch(
      `https://api.telegram.org/bot${activeToken}/getChat?chat_id=${encodeURIComponent(chatId)}`,
      { signal: ctrl.signal }
    );
    const cJson: any = await cRes.json().catch(() => null);
    if (cJson) {
      chatOk = Boolean(cJson.ok);
      chatTitle = String(cJson?.result?.title || "");
      if (!cJson.ok) chatErr = String(cJson?.description || "Chat error");
    }
  } catch {
    // Keep botOk true if getChat timed out transiently
  } finally {
    clearTimeout(timer);
  }

  const res = {
    healthy: chatOk,
    configured: true,
    botOk: true,
    chatOk,
    username,
    chatTitle,
    tokenSource: activeSource,
    error: chatErr,
  };
  cachedTgStatus = { data: res, expiresAt: nowMs + 15_000 };
  return res;
}

function getApiKey(): string {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    ""
  ).trim();
}

function createTextAi(apiKey: string) {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 18_000,
      headers: { "User-Agent": "aistudio-build" },
    },
  });
}

function createAudioAi(apiKey: string) {
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      timeout: 18_000,
      headers: { "User-Agent": "aistudio-build" },
    },
  });
}

function sanitizeRoute(route: unknown): string | undefined {
  if (typeof route !== "string") return undefined;
  const trimmed = route.trim();
  return ALLOWED_ADMIN_ROUTES.has(trimmed) ? trimmed : undefined;
}

function safeTimestampMs(row: any): number {
  const raw = row?.created_at || row?.createdAt || row?.updated_at || row?.submitted_at || row?.lastVisitAt;
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function isSameUtcDay(iso: string | undefined, startOfDayMs: number): boolean {
  if (!iso) return false;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) && ms >= startOfDayMs;
}

async function safeLightSelect(
  supabase: SupabaseClient,
  table: string,
  primaryCols: string,
  fallbackCols: string,
  opts?: { orderCol?: string; limit?: number; eqCol?: string; eqVal?: string }
): Promise<{ data: any[]; error: { table: string; code: string; message: string } | null }> {
  const run = async (cols: string) => {
    let q: any = supabase.from(table).select(cols);
    if (opts?.eqCol && opts?.eqVal !== undefined) {
      q = q.eq(opts.eqCol, opts.eqVal);
    }
    if (opts?.orderCol) {
      q = q.order(opts.orderCol, { ascending: false });
    }
    if (opts?.limit) {
      q = q.limit(opts.limit);
    }
    return q;
  };

  let res = await run(primaryCols);
  if (res.error) {
    // Fallback to minimal safe columns (handles missing optional columns cleanly)
    res = await run(fallbackCols);
  }

  if (res.error) {
    return {
      data: [],
      error: {
        table,
        code: String(res.error.code || "ERR"),
        message: String(res.error.message || "Query failed").slice(0, 180),
      },
    };
  }
  return { data: Array.isArray(res.data) ? res.data : [], error: null };
}

async function gatherLiveAdminSnapshot(supabase: SupabaseClient, forceFresh = false) {
  const nowMs = Date.now();
  if (!forceFresh && cachedSnapshot && cachedSnapshot.expiresAt > nowMs) {
    return cachedSnapshot.data;
  }

  const startOfTodayMs = nowMs - 24 * 60 * 60 * 1000;
  const startOfUtcTodayMs = new Date(new Date().setUTCHours(0, 0, 0, 0)).getTime();
  // Use whichever covers today reliably (UTC day start for consistency on cloud servers)
  const dayStartMs = Math.min(startOfUtcTodayMs, nowMs);

  const [txRes, opRes, kycRes, usersRes, notifRes, settingsRes, tgStatus] = await Promise.all([
    safeLightSelect(
      supabase,
      "transactions",
      "id, type, status, amount, currency, source_amount, source_currency, user_name, assigned_sub_admin_id, created_at",
      "id, type, status, amount, currency, created_at",
      { orderCol: "created_at", limit: 80 }
    ),
    safeLightSelect(
      supabase,
      "sub_admins",
      "id, username, full_name, status, is_online, wallet_balance, balance_type",
      "id, username, status"
    ),
    safeLightSelect(
      supabase,
      "kyc_submissions",
      "id, uid, status, user_name, user_email, submitted_at",
      "id, uid, status",
      { limit: 150 }
    ),
    safeLightSelect(
      supabase,
      "users",
      "uid, display_name, full_name, email, role, kyc_status, status, created_at",
      "uid, email, role",
      { orderCol: "created_at", limit: 50 }
    ),
    safeLightSelect(
      supabase,
      "notifications",
      "id, uid, title, message, type, read, created_at",
      "id, uid, title, read",
      { eqCol: "uid", eqVal: "admin", orderCol: "created_at", limit: 8 }
    ),
    supabase
      .from("admin_settings")
      .select("key, value")
      .in("key", ["support_rings", "site_account_visitors", "site_guest_visitors"]),
    getLiveTelegramStatus(forceFresh),
  ]);

  const txs = txRes.data;
  const ops = opRes.data;
  const kycs = kycRes.data;
  const users = usersRes.data;
  const adminNotifs = notifRes.data;

  const settingsRows = Array.isArray(settingsRes.data) ? settingsRes.data : [];
  const settingsMap = new Map<string, any>();
  for (const row of settingsRows) {
    if (row?.key) settingsMap.set(row.key, row.value);
  }

  const supportRings: any[] = Array.isArray(settingsMap.get("support_rings")?.rings)
    ? settingsMap.get("support_rings").rings
    : [];
  const accountVisitors: any[] = Array.isArray(settingsMap.get("site_account_visitors")?.visitors)
    ? settingsMap.get("site_account_visitors").visitors
    : [];
  const guestVisitors: any[] = Array.isArray(settingsMap.get("site_guest_visitors")?.visitors)
    ? settingsMap.get("site_guest_visitors").visitors
    : [];

  const todayAccountVisitors = accountVisitors.filter((v) => isSameUtcDay(v?.lastVisitAt, dayStartMs));
  const last24hAccountVisitors = accountVisitors.filter((v) => safeTimestampMs(v) >= startOfTodayMs);
  const googleAccountVisitors = accountVisitors.filter((v) => Boolean(v?.isGoogle));
  const todayGuestVisitors = guestVisitors.filter((v) => isSameUtcDay(v?.lastVisitAt, dayStartMs));
  const last24hGuestVisitors = guestVisitors.filter((v) => safeTimestampMs(v) >= startOfTodayMs);

  const pendingStatuses = new Set([
    "pending",
    "waiting_payment_info",
    "waiting_confirmation",
    "mark_as_paid",
    "processing",
    "accepted",
    "requested",
    "paid",
  ]);
  const disputeStatuses = new Set(["disputed", "dispute", "appealed", "appeal", "open_dispute"]);

  const pendingByType: Record<string, number> = {};
  let totalPending = 0;
  let stuckOver15m = 0;
  let openDisputes = 0;
  let todayOrders = 0;
  let todayCompleted = 0;
  let todayCompletedUsdApprox = 0;
  let todayRejected = 0;

  for (const tx of txs) {
    const status = String(tx?.status || "").toLowerCase().trim();
    const type = String(tx?.type || "other").toLowerCase().trim();
    const createdMs = safeTimestampMs(tx);

    if (createdMs >= dayStartMs) {
      todayOrders += 1;
      if (status === "completed" || status === "approved" || status === "success") {
        todayCompleted += 1;
        const amt = Number(tx?.source_amount || tx?.amount || 0);
        const cur = String(tx?.currency || tx?.source_currency || "USD").toUpperCase();
        if (cur === "USD" || cur === "USDT" || cur === "TC") {
          todayCompletedUsdApprox += amt;
        }
      } else if (status === "rejected" || status === "cancelled" || status === "failed") {
        todayRejected += 1;
      }
    }

    if (disputeStatuses.has(status) || tx?.is_disputed === true || tx?.appeal_status === "pending") {
      openDisputes += 1;
    }

    if (pendingStatuses.has(status)) {
      totalPending += 1;
      pendingByType[type] = (pendingByType[type] || 0) + 1;
      const ageMin = createdMs ? (nowMs - createdMs) / 60000 : 0;
      const assigned = tx?.assigned_sub_admin_id || tx?.assignedSubAdminId;
      if (ageMin >= 15 && (!assigned || status === "pending" || status === "waiting_payment_info")) {
        stuckOver15m += 1;
      }
    }
  }

  const activeOps = ops.filter((o: any) => String(o?.status || "").toLowerCase() === "active");
  const onlineOps = activeOps.filter((o: any) => o?.is_online === true);
  const lockedOps = ops.filter((o: any) => {
    const s = String(o?.status || "").toLowerCase();
    return s === "locked" || s === "suspended" || s === "banned" || s === "disabled";
  });
  const negativeOps = ops.filter((o: any) => {
    const bal = Number(o?.wallet_balance ?? o?.balance ?? 0);
    return Number.isFinite(bal) && bal < 0;
  });

  const userKycMap = new Map<string, string>();
  for (const u of users) {
    if (u?.uid) userKycMap.set(String(u.uid), String(u.kyc_status || "none").toLowerCase());
  }
  const rawPendingKycs = kycs.filter((k: any) => {
    const st = String(k?.status || "").toLowerCase();
    return st === "pending" || st === "submitted";
  });
  const pendingKycs: any[] = [];
  const stalePendingKycs: any[] = [];
  for (const k of rawPendingKycs) {
    const uStatus = userKycMap.get(String(k?.uid || ""));
    if (userKycMap.size > 0 && (!uStatus || uStatus === "verified" || uStatus === "rejected")) {
      stalePendingKycs.push({ ...k, userStatus: uStatus || "deleted_user" });
    } else {
      pendingKycs.push(k);
    }
  }
  const ringingSupport = supportRings.filter((r: any) => r?.status === "ringing");

  const security = securityShield.getTelemetry();
  let backupHealthy = true;
  try {
    backupHealthy = vaultEngine.hasHealthyBackup();
  } catch {
    backupHealthy = false;
  }

  const dbErrorDetails = [
    txRes.error,
    opRes.error,
    kycRes.error,
    usersRes.error,
    notifRes.error,
    settingsRes.error
      ? {
          table: "admin_settings",
          code: String(settingsRes.error.code || "ERR"),
          message: String(settingsRes.error.message || "Query failed").slice(0, 180),
        }
      : null,
  ].filter(Boolean) as Array<{ table: string; code: string; message: string }>;

  const dbErrors = dbErrorDetails.map((e) => e.table);

  const snapshot = {
    capturedAt: new Date().toISOString(),
    dbHealthy: dbErrors.length === 0,
    dbErrors,
    dbErrorDetails,
    serviceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
    telegram: tgStatus,
    server: {
      emergencyLockdown: security.emergencyLockdown,
      lockdownReason: security.lockdownReason || "",
      backupHealthy,
      reqsLastMin: security.reqsLastMin,
      rateLimitsLastMin: security.rateLimitsLastMin,
      errors5xxLastMin: security.errors5xxLastMin,
      blockedIpCount: security.activeBlockedIps.length,
      lastAnomalyReason: security.lastAnomalyReason || "",
      totalBlockedRequests: security.totalBlockedRequests,
      recentSecurityEvents: security.recentEvents.slice(0, 5).map((e) => ({
        severity: e.severity,
        category: e.category,
        path: e.path,
        message: e.message,
        time: e.timestamp,
      })),
    },
    visitors: {
      totalAccounts: accountVisitors.length,
      todayAccounts: todayAccountVisitors.length,
      last24hAccounts: last24hAccountVisitors.length,
      googleAccounts: googleAccountVisitors.length,
      totalGuests: guestVisitors.length,
      todayGuests: todayGuestVisitors.length,
      last24hGuests: last24hGuestVisitors.length,
      totalCombined: accountVisitors.length + guestVisitors.length,
      todayCombined: todayAccountVisitors.length + todayGuestVisitors.length,
      recentAccounts: accountVisitors.slice(0, 5).map((v: any) => ({
        name: v?.displayName || v?.email || "User",
        email: v?.email || "",
        isGoogle: Boolean(v?.isGoogle),
        lastPath: v?.lastPath || "/",
        visits: v?.visitCount || 1,
        lastVisitAt: v?.lastVisitAt,
      })),
      recentGuests: guestVisitors.slice(0, 5).map((g: any) => ({
        country: g?.country || "Unknown",
        city: g?.city || "",
        device: g?.deviceLabel || "Device",
        lastPath: g?.lastPath || "/",
        visits: g?.visitCount || 1,
        lastVisitAt: g?.lastVisitAt,
      })),
    },
    orders: {
      totalScanned: txs.length,
      totalPending,
      pendingByType,
      stuckOver15m,
      openDisputes,
      todayOrders,
      todayCompleted,
      todayRejected,
      todayCompletedUsdApprox: Number(todayCompletedUsdApprox.toFixed(2)),
      recent: txs.slice(0, 6).map((t: any) => ({
        id: String(t.id || "").slice(0, 10),
        type: t.type,
        status: t.status,
        amount: t.amount,
        currency: t.currency,
        user: t.user_name || "",
        assignedOp: Boolean(t.assigned_sub_admin_id),
        createdAt: t.created_at,
      })),
    },
    operators: {
      total: ops.length,
      active: activeOps.length,
      online: onlineOps.length,
      locked: lockedOps.length,
      lockedNames: lockedOps.slice(0, 5).map((o: any) => o.full_name || o.username || "Operator"),
      negativeBalanceCount: negativeOps.length,
      list: ops.slice(0, 8).map((o: any) => ({
        name: o.full_name || o.username || "Operator",
        status: o.status,
        online: Boolean(o.is_online),
        balance: o.wallet_balance ?? null,
      })),
    },
    kyc: {
      pendingCount: pendingKycs.length,
      stalePendingCount: stalePendingKycs.length,
      pendingNames: pendingKycs
        .slice(0, 5)
        .map((k: any) => k.user_name || k.user_email || "User"),
      stalePendingDetails: stalePendingKycs
        .slice(0, 5)
        .map((k: any) => ({
          name: k.user_name || k.user_email || "User",
          userStatus: k.userStatus,
        })),
    },
    users: {
      recentCountSample: users.length,
      newest: users.slice(0, 4).map((u: any) => ({
        name: u.display_name || u.full_name || u.email || "User",
        kyc: u.kyc_status || "none",
        status: u.status || "active",
      })),
    },
    supportRingsRinging: ringingSupport.length,
    recentAdminAlerts: adminNotifs.slice(0, 5).map((n: any) => ({
      title: String(n.title || "").slice(0, 90),
      message: String(n.message || "").slice(0, 140),
      read: Boolean(n.read),
      createdAt: n.created_at,
    })),
  };

  cachedSnapshot = { data: snapshot, expiresAt: nowMs + 10_000 };
  return snapshot;
}

async function runDbDiagnostic(supabase: SupabaseClient) {
  const checks = [
    { table: "transactions", cols: "id, status" },
    { table: "kyc_submissions", cols: "id, status" },
    { table: "sub_admins", cols: "id, status" },
    { table: "users", cols: "uid, role" },
    { table: "notifications", cols: "id, uid" },
    { table: "admin_settings", cols: "key" },
  ];

  const results = await Promise.all(
    checks.map(async (c) => {
      const t0 = Date.now();
      const { error, count } = await supabase
        .from(c.table)
        .select(c.cols, { count: "exact", head: false })
        .limit(1);
      const latencyMs = Date.now() - t0;
      return {
        table: c.table,
        ok: !error,
        latencyMs,
        rowCount: typeof count === "number" ? count : null,
        errorCode: error ? String(error.code || "ERR") : null,
        errorMessage: error ? String(error.message || "Unknown error").slice(0, 180) : null,
      };
    })
  );

  const failing = results.filter((r) => !r.ok);
  const serviceRoleConfigured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const fixSteps: string[] = [];
  let sqlSnippet = "";

  if (!serviceRoleConfigured) {
    fixSteps.push(
      "সার্ভারে SUPABASE_SERVICE_ROLE_KEY সেট করা নেই — Vercel Environment Variables / Settings > Secrets-এ এটি যোগ করলে সার্ভার সব টেবিল নিরাপদে ও দ্রুত পড়তে পারবে।"
    );
  }

  for (const f of failing) {
    if (f.errorCode === "42501" || /permission|policy|rls/i.test(f.errorMessage || "")) {
      fixSteps.push(
        `${f.table} টেবিলে পারমিশন/RLS ব্লক আছে। SUPABASE_SERVICE_ROLE_KEY সেট করুন অথবা Supabase SQL Editor-এ অ্যাডমিন রিড পলিসি চালু করুন।`
      );
      sqlSnippet += `-- ${f.table} diagnostic note: RLS/permission (${f.errorCode})\nALTER TABLE public.${f.table} ENABLE ROW LEVEL SECURITY;\n`;
    } else if (f.errorCode === "42P01" || /does not exist/i.test(f.errorMessage || "")) {
      fixSteps.push(`${f.table} টেবিলটি ডাটাবেসে পাওয়া যায়নি। Supabase Table Editor চেক করুন।`);
    } else {
      fixSteps.push(`${f.table} চেক ব্যর্থ (${f.errorCode || "ERR"}): ${f.errorMessage}`);
    }
  }

  if (failing.length === 0 && serviceRoleConfigured) {
    fixSteps.push("সব ডাটাবেস টেবিল ও সার্ভার পারমিশন সম্পূর্ণ সুস্থ ও দ্রুত কাজ করছে।");
  } else if (failing.length === 0 && !serviceRoleConfigured) {
    fixSteps.push("সব টেবিল এখন রিড করা যাচ্ছে, তবে আরও স্থায়ী নিরাপত্তার জন্য সার্ভারে SUPABASE_SERVICE_ROLE_KEY যুক্ত করা ভালো।");
  }

  // Refresh snapshot cache so UI updates right away
  cachedSnapshot = null;

  return {
    checkedAt: new Date().toISOString(),
    allHealthy: failing.length === 0,
    serviceRoleConfigured,
    results,
    fixSteps,
    sqlSnippet: sqlSnippet.trim() || null,
    summary:
      failing.length === 0
        ? `সব ${results.length}টি ডাটাবেস টেবিল সুস্থ আছে!`
        : `${failing.length}টি টেবিলে সমস্যা পাওয়া গেছে: ${failing.map((f) => f.table).join(", ")}`,
  };
}

function sanitizeClientChecks(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 10).map((c: any) => ({
    label: String(c?.label || "").slice(0, 50),
    status: String(c?.status || "healthy").slice(0, 20),
    value: String(c?.value || "").slice(0, 50),
    detail: String(c?.detail || "").slice(0, 120),
  }));
}

function sanitizeClientAlerts(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 6).map((a: any) => ({
    severity: String(a?.severity || "warning").slice(0, 20),
    title: String(a?.title || "").slice(0, 90),
    message: String(a?.message || "").slice(0, 140),
    acknowledged: Boolean(a?.acknowledged),
  }));
}

export async function handleGuardianAiRequest(
  req: any,
  res: any,
  deps: { supabase: SupabaseClient; caller: GuardianCaller }
) {
  const { supabase, caller } = deps;

  if (caller.kind !== "admin") {
    return res.status(403).json({
      success: false,
      error: "শুধুমাত্র অ্যাডমিন এই Guardian AI অ্যাসিস্ট্যান্ট ব্যবহার করতে পারবেন।",
    });
  }

  const body = req.body || {};
  const action = String(body.action || "chat").toLowerCase().trim();

  // Fast read-only snapshot (no Gemini API call)
  if (action === "snapshot") {
    try {
      const snapshot = await gatherLiveAdminSnapshot(supabase, Boolean(body.forceFresh));
      return res.status(200).json({ success: true, snapshot });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "লাইভ স্ট্যাটাস আনতে সমস্যা হয়েছে।",
      });
    }
  }

  // 1-click self-healing sync for stale pending kyc_submissions rows
  if (action === "sync_kyc") {
    try {
      const [kycRes, usersRes] = await Promise.all([
        supabase.from("kyc_submissions").select("id, uid, status").in("status", ["pending", "submitted"]),
        supabase.from("users").select("uid, kyc_status"),
      ]);
      if (kycRes.error) {
        return res.status(500).json({
          success: false,
          error: `kyc_submissions পড়া যায়নি: ${kycRes.error.message}`,
        });
      }
      if (usersRes.error) {
        return res.status(500).json({
          success: false,
          error: `users পড়া যায়নি: ${usersRes.error.message}`,
        });
      }

      const userStatusMap = new Map<string, string>();
      (usersRes.data || []).forEach((u: any) => {
        if (u?.uid) userStatusMap.set(String(u.uid), String(u.kyc_status || "none").toLowerCase());
      });

      const nowIso = new Date().toISOString();
      let syncedVerified = 0;
      let syncedRejected = 0;
      let syncedOrphan = 0;
      let failed = 0;

      for (const row of kycRes.data || []) {
        const uStatus = userStatusMap.get(String(row.uid || ""));
        if (uStatus === "verified") {
          const { error } = await supabase
            .from("kyc_submissions")
            .update({ status: "verified", verified_at: nowIso })
            .eq("id", row.id);
          if (error) {
            const retry = await supabase
              .from("kyc_submissions")
              .update({ status: "verified" })
              .eq("id", row.id);
            if (retry.error) failed += 1;
            else syncedVerified += 1;
          } else {
            syncedVerified += 1;
          }
        } else if (uStatus === "rejected") {
          const { error } = await supabase
            .from("kyc_submissions")
            .update({ status: "rejected", rejected_at: nowIso })
            .eq("id", row.id);
          if (error) {
            const retry = await supabase
              .from("kyc_submissions")
              .update({ status: "rejected" })
              .eq("id", row.id);
            if (retry.error) failed += 1;
            else syncedRejected += 1;
          } else {
            syncedRejected += 1;
          }
        } else if (!uStatus) {
          const { error } = await supabase
            .from("kyc_submissions")
            .update({ status: "cancelled" })
            .eq("id", row.id);
          if (error) failed += 1;
          else syncedOrphan += 1;
        }
      }

      cachedSnapshot = null;
      const snapshot = await gatherLiveAdminSnapshot(supabase, true);
      const totalFixed = syncedVerified + syncedRejected + syncedOrphan;

      return res.status(200).json({
        success: true,
        fixed: totalFixed,
        syncedVerified,
        syncedRejected,
        syncedOrphan,
        failed,
        snapshot,
        message:
          totalFixed > 0
            ? `${totalFixed}টি পুরোনো KYC রেকর্ড সিঙ্ক করে ঠিক করা হয়েছে (${syncedVerified} verified, ${syncedRejected} rejected, ${syncedOrphan} মুছে যাওয়া ইউজার)।`
            : "সিঙ্ক করার মতো কোনো পুরোনো অসামঞ্জস্যপূর্ণ KYC রেকর্ড নেই।",
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "KYC সিঙ্ক করা যায়নি।",
      });
    }
  }

  // Real-time per-table DB diagnostic & actionable fix guide
  if (action === "diagnose_db") {
    try {
      const diagnostic = await runDbDiagnostic(supabase);
      const snapshot = await gatherLiveAdminSnapshot(supabase, true);
      return res.status(200).json({ success: true, diagnostic, snapshot });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "ডাটাবেস ডায়াগনস্টিক চালানো যায়নি।",
      });
    }
  }

  // Send a real emergency test alert to the configured Telegram group/owner
  if (action === "test_telegram") {
    try {
      cachedTgStatus = null;
      cachedSnapshot = null;
      const tgResult = await dispatchTelegramEvent(
        {
          eventType: "system_alert",
          id: `test_guardian_${Date.now()}`,
          severity: "critical",
          title: "Guardian AI টেস্ট ইমার্জেন্সি অ্যালার্ট",
          message:
            typeof body.message === "string" && body.message.trim()
              ? body.message.trim().slice(0, 600)
              : "অ্যাডমিনের নির্দেশে এই টেস্ট জরুরি অ্যালার্টটি পাঠানো হয়েছে। Telegram অ্যালার্ট সিস্টেম সঠিকভাবে কাজ করছে!",
          advice: "এটি একটি টেস্ট অ্যালার্ট — কোনো আসল সমস্যা নেই।",
        },
        { skipDedupe: true }
      );
      const snapshot = await gatherLiveAdminSnapshot(supabase, true);
      if (tgResult.ok) {
        return res.status(200).json({
          success: true,
          message: `✅ Telegram-এ টেস্ট ইমার্জেন্সি অ্যালার্ট পাঠানো হয়েছে${snapshot.telegram?.username ? ` (@${snapshot.telegram.username})` : ""}${snapshot.telegram?.chatTitle ? ` → ${snapshot.telegram.chatTitle}` : ""}!`,
          telegramTestResult: { ok: true, error: null },
          snapshot,
        });
      }
      return res.status(200).json({
        success: false,
        error: tgResult.error || "Telegram অ্যালার্ট পাঠানো যায়নি।",
        telegramTestResult: { ok: false, error: tgResult.error || "Telegram error" },
        snapshot,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Telegram টেস্ট অ্যালার্ট পাঠানো যায়নি।",
      });
    }
  }

  const apiKey = getApiKey();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.length < 15) {
    return res.status(503).json({
      success: false,
      code: "MISSING_AI_KEY",
      error:
        "সার্ভারে GEMINI_API_KEY সেট করা নেই। Settings > Secrets বা Vercel Environment Variables-এ GEMINI_API_KEY যুক্ত করুন।",
    });
  }

  // Audio transcription fallback for voice input on browsers without Web Speech API
  if (action === "transcribe") {
    const rawBase64 = typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
    const rawMime = String(body.mimeType || "audio/webm").split(";")[0].trim().toLowerCase();
    const mimeType = ALLOWED_AUDIO_MIMES.has(rawMime) ? rawMime : "audio/webm";

    if (!rawBase64 || rawBase64.length < 100) {
      return res.status(400).json({ success: false, error: "ভয়েস অডিও পাওয়া যায়নি।" });
    }
    if (rawBase64.length > 5_500_000) {
      return res.status(413).json({ success: false, error: "অডিও ফাইলটি অনেক বড়। ছোট করে বলুন।" });
    }

    try {
      const audioAi = createAudioAi(apiKey);
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.5-transcribe",
        input: [
          {
            type: "audio",
            data: rawBase64,
            mime_type: mimeType,
          },
          {
            type: "text",
            text: "Transcribe this spoken message accurately. The speaker is speaking Bengali, Banglish, or English about an admin dashboard. Return only the transcribed text.",
          },
        ],
        store: false,
      });
      const transcript = String(interaction.output_text || "").trim();
      return res.status(200).json({ success: true, text: transcript });
    } catch (err: any) {
      console.error("[GuardianAI transcribe]", err?.message || err);
      return res.status(500).json({
        success: false,
        error: "ভয়েস লেখা হিসেবে বুঝতে সমস্যা হয়েছে। আবার চেষ্টা করুন।",
      });
    }
  }

  // Optional HD Bengali voice reply via Gemini TTS (used on-demand so chat stays ultra fast)
  if (action === "tts") {
    const text = typeof body.text === "string" ? body.text.trim().slice(0, 500) : "";
    if (!text) {
      return res.status(400).json({ success: false, error: "পড়ার মতো টেক্সট নেই।" });
    }
    try {
      const audioAi = createAudioAi(apiKey);
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.8-flash-lite-tts",
        input: [
          {
            type: "text",
            text,
            annotations: [
              {
                type: "speech_metadata",
                style: "Calm, clear, trustworthy personal assistant speaking natural Bengali",
              },
            ],
          },
        ],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: [{ voice: "Kore" }],
        },
        store: false,
      });
      const audio = interaction.output_audio;
      if (!audio?.data) {
        return res.status(502).json({ success: false, error: "অডিও তৈরি করা যায়নি।" });
      }
      return res.status(200).json({
        success: true,
        audioBase64: audio.data,
        mimeType: audio.mime_type || "audio/wav",
      });
    } catch (err: any) {
      console.error("[GuardianAI tts]", err?.message || err);
      return res.status(500).json({
        success: false,
        error: "ভয়েস প্লে করা যায়নি।",
      });
    }
  }

  // Fast live conversational status check & advice
  const userMessage = typeof body.message === "string" ? body.message.trim().slice(0, 1500) : "";
  if (!userMessage) {
    return res.status(400).json({ success: false, error: "অনুগ্রহ করে কিছু লিখুন বা বলুন।" });
  }

  const history = Array.isArray(body.history)
    ? body.history.slice(-6).map((m: any) => {
        const role = m?.role === "assistant" ? "Guardian" : "Admin";
        const content = String(m?.text || "").slice(0, 350);
        return `${role}: ${content}`;
      })
    : [];

  const clientChecks = sanitizeClientChecks(body.guardianChecks);
  const clientAlerts = sanitizeClientAlerts(body.recentAlerts);

  let snapshot: any;
  try {
    snapshot = await gatherLiveAdminSnapshot(supabase, Boolean(body.forceFresh));
  } catch (err: any) {
    snapshot = {
      capturedAt: new Date().toISOString(),
      dbHealthy: false,
      dbErrors: ["snapshot_failed"],
      dbErrorDetails: [{ table: "snapshot", code: "ERR", message: String(err?.message || "Failed") }],
    };
  }

  const systemInstruction = `You are "Guardian AI", the dedicated Personal AI Assistant for the Admin (owner) of TukTak Exchange.

STYLE & SPEED:
- Reply in crisp, natural, polite Bengali (you may address admin as "স্যার" or "বস" naturally).
- Understand Bengali script, Banglish, and English seamlessly.
- Keep answers direct and easy to listen to aloud (2-4 concise sentences). Avoid markdown tables or symbols.

STRICT LIVE DATA RULES:
- Use ONLY real numbers and statuses from LIVE APP SNAPSHOT below. Never guess or invent numbers.
- IMPORTANT — TELEGRAM STATUS: ALWAYS trust snapshot.telegram (LIVE server check right now) over ANY old messages in HISTORY or ALERTS!
  * If snapshot.telegram.healthy is true, Telegram IS WORKING AND CONNECTED right now (bot username = snapshot.telegram.username, group = snapshot.telegram.chatTitle). NEVER say Telegram is Unauthorized or ask to fix the token/chat ID if snapshot.telegram.healthy is true — even if older messages in HISTORY or ALERTS mention "Unauthorized"!
  * If the admin asks to test, send an emergency alert, notify, or "call" the owner on Telegram (e.g. "teligram owner ke call koro", "test alert pathao", "emergency message pathao"), set sendTelegramTest = true!
  * Also remember honestly: a Telegram bot sends instant urgent text/push alerts (not a literal voice phone call).
- Visitors data IS available in snapshot.visitors:
  * todayAccounts = today's logged-in/Google account visitors
  * todayGuests = today's unknown/guest visitors
  * todayCombined = today's total visitors
  * totalAccounts, totalGuests, totalCombined, googleAccounts
- If dbHealthy is false, mention the exact table error from dbErrorDetails briefly, and set runDbDiagnostic = true so the admin immediately gets a 1-click "ডাটাবেস ডায়াগনস্টিক চালান" fix button!
- For suggestedActionRoute, pick ONLY one exact route from:
  /admin-dashboard, /admin-dashboard/guardian, /admin-dashboard/deposits, /admin-dashboard/send-money, /admin-dashboard/exchange, /admin-dashboard/withdraw, /admin-dashboard/recharge, /admin-dashboard/sub-admins, /admin-dashboard/sub-admin-logs, /admin-dashboard/users, /admin-dashboard/visitors, /admin-dashboard/rates, /admin-dashboard/notifications, /admin-dashboard/messages, /admin-dashboard/disputes, /admin-dashboard/security, /admin-dashboard/settings
  (or "" if none fits).`;

  // Strip stale Telegram errors from client history/alerts when live Telegram is healthy
  const tgHealthyNow = Boolean(snapshot?.telegram?.healthy);
  const effectiveClientAlerts = tgHealthyNow
    ? clientAlerts.filter((a) => !/telegram|unauthorized/i.test(`${a.title} ${a.message}`))
    : clientAlerts;
  const effectiveHistory = tgHealthyNow
    ? history.filter((line) => !/telegram.*unauthorized|টেলিগ্রাম.*আনঅথরাইজড/i.test(line))
    : history;

  const promptInput = `SNAPSHOT (${snapshot.capturedAt}):
${JSON.stringify(snapshot)}
CLIENT CHECKS: ${JSON.stringify(clientChecks)}
ALERTS: ${JSON.stringify(effectiveClientAlerts)}
HISTORY: ${effectiveHistory.length > 0 ? effectiveHistory.join(" | ") : "None"}
ADMIN: ${userMessage}`;

  const ai = createTextAi(apiKey);
  const attempts: Array<{ model: string; thinking: "minimal" | "low"; timeoutMs: number }> = [
    { model: "gemini-3.5-flash-lite", thinking: "minimal", timeoutMs: 12_000 },
    { model: "gemini-helium", thinking: "minimal", timeoutMs: 15_000 },
  ];

  let lastErr: any = null;
  for (let i = 0; i < attempts.length; i++) {
    const cfg = attempts[i];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    try {
      const interaction = await ai.interactions.create(
        {
          model: cfg.model,
          input: promptInput,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: cfg.thinking },
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                reply: { type: "string" },
                spokenSummary: { type: "string" },
                urgency: { type: "string", enum: ["normal", "warning", "critical"] },
                suggestedActionLabel: { type: "string" },
                suggestedActionRoute: { type: "string" },
                runDbDiagnostic: { type: "boolean" },
                sendTelegramTest: { type: "boolean" },
              },
              required: [
                "reply",
                "spokenSummary",
                "urgency",
                "suggestedActionLabel",
                "suggestedActionRoute",
                "runDbDiagnostic",
                "sendTelegramTest",
              ],
            },
          },
        },
        { signal: controller.signal }
      );
      clearTimeout(timer);

      const raw = String(interaction.output_text || "{}")
        .replace(/^```json\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const parsed = JSON.parse(raw);

      const safeRoute = sanitizeRoute(parsed?.suggestedActionRoute);
      const safeLabel =
        safeRoute && typeof parsed?.suggestedActionLabel === "string"
          ? parsed.suggestedActionLabel.trim().slice(0, 60)
          : "";

      const needsDbDiag = Boolean(parsed?.runDbDiagnostic) || snapshot.dbHealthy === false;
      const wantsTelegramTest = Boolean(parsed?.sendTelegramTest);
      let replyText = String(parsed?.reply || "এই মুহূর্তে লাইভ তথ্য চেক করেছি।");
      let spokenText = String(parsed?.spokenSummary || replyText).slice(0, 450);
      let urgency: "normal" | "warning" | "critical" =
        parsed?.urgency === "critical" || parsed?.urgency === "warning"
          ? parsed.urgency
          : snapshot.dbHealthy === false
            ? "warning"
            : "normal";
      let telegramTestResult: { ok: boolean; error: string | null } | null = null;

      if (wantsTelegramTest) {
        const tgRes = await dispatchTelegramEvent(
          {
            eventType: "system_alert",
            id: `guardian_cmd_${Date.now()}`,
            severity: "critical",
            title: "Guardian AI জরুরি টেস্ট অ্যালার্ট",
            message:
              `অ্যাডমিনের নির্দেশে Guardian AI এই টেস্ট অ্যালার্টটি পাঠিয়েছে।\n` +
              `নির্দেশ: "${userMessage.slice(0, 220)}"`,
            advice: "Telegram বট সরাসরি জরুরি মেসেজ পাঠায় (ভয়েস কল নয়)। সিস্টেম সচল আছে।",
          },
          { skipDedupe: true }
        );
        if (tgRes.ok) {
          telegramTestResult = { ok: true, error: null };
          const botTag = snapshot?.telegram?.username ? `@${snapshot.telegram.username}` : "Telegram বট";
          const groupTag = snapshot?.telegram?.chatTitle ? ` (${snapshot.telegram.chatTitle} গ্রুপে)` : "";
          replyText =
            `জি বস! আমি এইমাত্র ${botTag}${groupTag}-এর মাধ্যমে একটি জরুরি টেস্ট অ্যালার্ট পাঠিয়ে দিয়েছি। ` +
            `(নোট: Telegram বট দিয়ে সরাসরি ভয়েস কল করা যায় না, তবে জরুরি পুশ মেসেজ সাথে সাথে পৌঁছে গেছে।)`;
          spokenText = `জি বস, এইমাত্র টেলিগ্রাম গ্রুপে একটি জরুরি টেস্ট অ্যালার্ট পাঠিয়ে দিয়েছি।`;
          urgency = "normal";
        } else {
          telegramTestResult = { ok: false, error: tgRes.error || "Telegram send failed" };
          replyText = `দুঃখিত বস, Telegram-এ টেস্ট অ্যালার্ট পাঠানো যায়নি: ${tgRes.error || "বট ত্রুটি"}`;
          spokenText = `দুঃখিত বস, টেলিগ্রামে টেস্ট অ্যালার্ট পাঠানো যায়নি।`;
          urgency = "warning";
        }
      }

      return res.status(200).json({
        success: true,
        reply: replyText,
        spokenSummary: spokenText,
        urgency,
        suggestedAction:
          safeRoute && safeLabel && !(wantsTelegramTest && telegramTestResult?.ok)
            ? { label: safeLabel, route: safeRoute }
            : null,
        offerDbDiagnostic: needsDbDiag,
        offerTelegramTest: Boolean(snapshot?.telegram?.healthy) && !telegramTestResult,
        telegramTestResult,
        snapshot,
      });
    } catch (err: any) {
      clearTimeout(timer);
      lastErr = err;
      console.warn(`[GuardianAI chat attempt ${i + 1} (${cfg.model})]`, err?.message || err);
    }
  }

  return res.status(502).json({
    success: false,
    error:
      lastErr?.message?.includes("API_KEY") || lastErr?.status === 403
        ? "API কী যাচাই করা যায়নি। Settings > Secrets চেক করুন।"
        : "Guardian AI এখন উত্তর দিতে পারেনি। একটু পর আবার চেষ্টা করুন।",
  });
}
