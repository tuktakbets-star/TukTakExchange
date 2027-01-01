import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { GoogleGenAI } from "@google/genai";
import crypto from "crypto";
import { getTelegramConfig, getTelegramTokenCandidates } from "./telegramHelper.js";
import { handleGuardianAiRequest } from "./guardianAiHandler.js";

function escapeTgHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export interface SupportRingRecord {
  id: string;
  userUid: string;
  userName: string;
  userEmail: string;
  userPhone?: string;
  accountNumber?: string;
  country?: string;
  targetRole: "operator" | "admin";
  targetSubAdminId?: string | null;
  targetSubAdminName?: string | null;
  serviceCategory: string;
  issueTitle: string;
  issueSummary: string;
  relatedTxId?: string;
  relatedTxSummary?: string;
  urgency: "normal" | "high";
  status: "ringing" | "accepted" | "resolved" | "cancelled";
  answeredById?: string;
  answeredByName?: string;
  answeredByRole?: "admin" | "sub_admin";
  candidateOperatorIds?: string[];
  candidateOperatorNames?: string[];
  telegramAlerts?: Array<{ chatId: string; messageId: number; text: string }>;
  escalatedFromOperator?: boolean;
  createdAt: string;
  updatedAt: string;
  answeredAt?: string;
  resolvedAt?: string;
}

const ADMIN_EMAILS = new Set([
  "tuktakbets@gmail.com",
  "shohagrana284650@gmail.com",
  "shohagrana28465@gmail.com",
  "shohagrana84650@gmail.com",
  "shohagrana4650@gmail.com",
  "shohagrana650@gmail.com",
  "shohagrana60@gmail.com",
]);

const SUPPORT_RINGS_KEY = "support_rings";
const MAX_RINGS_STORED = 40;

export function createServiceSupabase(): SupabaseClient | null {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    "";
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function createAuthVerifyClient(): SupabaseClient | null {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key =
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "";
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const extractMissingColumn = (error: any): string | null => {
  if (!error) return null;
  const code = String(error.code || "");
  const msg = String(error.message || "");
  if (code === "PGRST204" || msg.includes("schema cache")) {
    const match = msg.match(/Could not find the '([^']+)' column/i);
    if (match?.[1]) return match[1];
  }
  const pgMatch = msg.match(/column\s+(?:[a-zA-Z0-9_]+\.)?"?([a-zA-Z0-9_]+)"?\s+(?:of relation|does not exist)/i);
  return pgMatch?.[1] || null;
};

async function schemaSafeUpsert(
  supabase: SupabaseClient,
  table: string,
  onConflict: string,
  rawPayload: Record<string, any>
) {
  const payload = { ...rawPayload };
  for (let i = 0; i < 6; i++) {
    const { error } = await supabase.from(table).upsert(payload, { onConflict });
    if (!error) return { error: null };
    const bad = extractMissingColumn(error);
    if (bad && bad in payload) {
      delete payload[bad];
      continue;
    }
    return { error };
  }
  return { error: null };
}

async function schemaSafeInsert(
  supabase: SupabaseClient,
  table: string,
  rawPayload: Record<string, any>
) {
  const payload = { ...rawPayload };
  for (let i = 0; i < 6; i++) {
    const { data, error } = await supabase.from(table).insert(payload).select().maybeSingle();
    if (!error) return { data, error: null };
    const bad = extractMissingColumn(error);
    if (bad && bad in payload) {
      delete payload[bad];
      continue;
    }
    return { data: null, error };
  }
  return { data: null, error: null };
}

async function getCallerIdentity(req: any, supabase: SupabaseClient): Promise<{
  kind: "user" | "admin" | "operator" | "none";
  uid?: string;
  email?: string;
  name?: string;
  operatorId?: string;
  operatorUsername?: string;
}> {
  const headers = req?.headers || {};
  const authHeader = String(headers.authorization || headers.Authorization || "");
  const headerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const bodyToken = typeof req?.body?.accessToken === "string" ? req.body.accessToken.trim() : "";
  const token = headerToken || bodyToken;

  if (token) {
    const authClient = createAuthVerifyClient() || supabase;
    let { data, error } = await authClient.auth.getUser(token);
    if ((error || !data?.user) && authClient !== supabase) {
      const retry = await supabase.auth.getUser(token);
      data = retry.data;
      error = retry.error;
    }

    const caller = data?.user;
    if (!error && caller) {
      let isAdmin = ADMIN_EMAILS.has((caller.email || "").toLowerCase());
      let userName = caller.user_metadata?.display_name || caller.email?.split("@")[0] || "User";

      const { data: userRow } = await supabase
        .from("users")
        .select("uid, role, display_name, full_name, email")
        .eq("uid", caller.id)
        .maybeSingle();

      if (userRow) {
        if (userRow.role === "admin") isAdmin = true;
        userName = userRow.display_name || userRow.full_name || userName;
      }

      return {
        kind: isAdmin ? "admin" : "user",
        uid: caller.id,
        email: caller.email || userRow?.email || "",
        name: userName,
      };
    } else if (error) {
      console.warn("[SupportAI Auth] getUser failed:", error.message || error);
    }
  } else {
    console.warn("[SupportAI Auth] Missing Bearer token on request");
  }

  const opId = String(headers["x-operator-id"] || "").trim();
  const opUsername = String(headers["x-operator-username"] || "").trim();
  if (opId && opUsername) {
    const { data: op } = await supabase
      .from("sub_admins")
      .select("id, username, full_name, status")
      .eq("id", opId)
      .eq("username", opUsername)
      .maybeSingle();
    if (op && op.status === "active") {
      return {
        kind: "operator",
        operatorId: String(op.id),
        operatorUsername: op.username,
        name: op.full_name || op.username,
      };
    }
  }

  return { kind: "none" };
}

async function readSupportRings(supabase: SupabaseClient): Promise<{ rowId?: string; rings: SupportRingRecord[] }> {
  const { data } = await supabase
    .from("admin_settings")
    .select("id, value")
    .eq("key", SUPPORT_RINGS_KEY)
    .maybeSingle();

  const rings = Array.isArray(data?.value?.rings) ? (data.value.rings as SupportRingRecord[]) : [];
  return { rowId: data?.id, rings };
}

async function writeSupportRings(supabase: SupabaseClient, rowId: string | undefined, rings: SupportRingRecord[]) {
  const trimmed = rings.slice(0, MAX_RINGS_STORED);
  const value = { rings: trimmed, updatedAt: new Date().toISOString() };
  if (rowId) {
    await supabase
      .from("admin_settings")
      .update({ value, updated_at: new Date().toISOString() })
      .eq("id", rowId);
  } else {
    const { data: existing } = await supabase
      .from("admin_settings")
      .select("id")
      .eq("key", SUPPORT_RINGS_KEY)
      .maybeSingle();
    if (existing?.id) {
      await supabase
        .from("admin_settings")
        .update({ value, updated_at: new Date().toISOString() })
        .eq("id", existing.id);
    } else {
      await supabase
        .from("admin_settings")
        .insert({ key: SUPPORT_RINGS_KEY, value, updated_at: new Date().toISOString() });
    }
  }
}

async function ensureChatAndAddMessage(
  supabase: SupabaseClient,
  chatUid: string,
  userMeta: { userName: string; userEmail: string; lastMessage: string; unreadIncrement?: boolean },
  messagePayload: {
    sender_id: string;
    sender_name: string;
    sender_role: string;
    text: string;
    type: string;
    url?: string;
  }
) {
  const nowIso = new Date().toISOString();
  await schemaSafeUpsert(supabase, "chats", "uid", {
    uid: chatUid,
    user_name: userMeta.userName,
    user_email: userMeta.userEmail,
    last_message: userMeta.lastMessage,
    last_message_at: nowIso,
    unread_count: userMeta.unreadIncrement ? 1 : 0,
    updated_at: nowIso,
  });

  await schemaSafeInsert(supabase, "chat_messages", {
    chat_id: chatUid,
    sender_id: messagePayload.sender_id,
    sender_name: messagePayload.sender_name,
    sender_role: messagePayload.sender_role,
    text: messagePayload.text,
    type: messagePayload.type,
    ...(messagePayload.url ? { url: messagePayload.url } : {}),
    created_at: nowIso,
    updated_at: nowIso,
  });
}

function getTelegramTokenAndGroup() {
  const { token, chatId: defaultChatId } = getTelegramConfig();
  return { token, defaultChatId };
}

async function lockTelegramRingMessages(ring: SupportRingRecord, answeredByName: string) {
  const candidates = getTelegramTokenCandidates();
  const alerts = Array.isArray(ring.telegramAlerts) ? ring.telegramAlerts : [];
  if (candidates.length === 0 || alerts.length === 0) return;

  await Promise.all(
    alerts.map(async (al) => {
      const lockedText =
        `${al.text}\n\n✅ <b>ক্লেইম করেছেন:</b> ${escapeTgHtml(answeredByName)}\n🔒 <i>অন্য অপারেটরদের আর ঢোকার প্রয়োজন নেই।</i>`;
      for (const candidate of candidates) {
        try {
          const tgRes = await fetch(`https://api.telegram.org/bot${candidate.token}/editMessageText`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: al.chatId,
              message_id: al.messageId,
              text: lockedText,
              parse_mode: "HTML",
              disable_web_page_preview: true,
            }),
          });
          const tgJson: any = await tgRes.json().catch(() => null);
          if (tgJson?.ok) break;
          if (tgRes.status === 401 || /unauthorized/i.test(String(tgJson?.description || ""))) {
            continue;
          }
          console.warn(`⚠️ Support Telegram lock failed (${al.chatId}):`, tgJson?.description || tgRes.status);
          break;
        } catch (e: any) {
          console.warn(`⚠️ Support Telegram lock error (${al.chatId}):`, e?.message || e);
          break;
        }
      }
    })
  );
}

async function dispatchSupportTelegramAlert(
  supabase: SupabaseClient,
  ring: SupportRingRecord
) {
  const candidates = getTelegramTokenCandidates();
  const { defaultChatId } = getTelegramTokenAndGroup();
  if (candidates.length === 0) {
    console.warn("⚠️ Support Telegram alert skipped: No bot token configured.");
    return;
  }

  try {
    const targetChatIds = new Set<string>();
    // Always notify the main Telegram group so calls never go unnoticed
    if (defaultChatId) {
      targetChatIds.add(defaultChatId);
    }

    if (ring.targetRole === "operator") {
      if (ring.targetSubAdminId) {
        const { data: op } = await supabase
          .from("sub_admins")
          .select("telegram_id")
          .eq("id", ring.targetSubAdminId)
          .maybeSingle();
        if (op?.telegram_id) {
          targetChatIds.add(String(op.telegram_id));
        }
      } else if (Array.isArray(ring.candidateOperatorIds) && ring.candidateOperatorIds.length > 0) {
        const { data: ops } = await supabase
          .from("sub_admins")
          .select("id, telegram_id")
          .in("id", ring.candidateOperatorIds);
        (ops || []).forEach((o: any) => {
          if (o?.telegram_id) targetChatIds.add(String(o.telegram_id));
        });
      }
    }

    if (targetChatIds.size === 0) {
      console.warn("⚠️ Support Telegram alert skipped: No target chat_id available.");
      return;
    }

    const roleText = ring.targetRole === "operator" ? "Sub-Agent (Operator)" : "Admin Agent";
    const eligibleLine =
      ring.targetRole === "operator"
        ? ring.targetSubAdminId
          ? `🎯 <b>নির্ধারিত অপারেটর:</b> ${escapeTgHtml(ring.targetSubAdminName || "Assigned")}\n`
          : ring.candidateOperatorNames?.length
          ? `👥 <b>যোগ্য অপারেটর (${ring.candidateOperatorNames.length}):</b> ${escapeTgHtml(ring.candidateOperatorNames.join(", "))}\n`
          : ""
        : "";

    const msg =
      `🔔 <b>Support Ring Alert (${roleText})</b>\n\n` +
      `👤 <b>User:</b> ${escapeTgHtml(ring.userName)}\n` +
      eligibleLine +
      `📌 <b>Issue:</b> ${escapeTgHtml(ring.issueTitle)}\n` +
      `📂 <b>Category:</b> ${escapeTgHtml(ring.serviceCategory)}\n` +
      `📝 <b>Details:</b> ${escapeTgHtml(ring.issueSummary)}\n` +
      (ring.relatedTxSummary ? `🧾 <b>Order:</b> ${escapeTgHtml(ring.relatedTxSummary)}\n` : "") +
      `\n⚡ নিচের বাটনে চাপুন বা ${ring.targetRole === "operator" ? "Operator" : "Admin"} App থেকে রিসিভ করুন (যিনি আগে ক্লেইম করবেন তিনিই সমাধান করবেন)।`;

    const plainMsg =
      `Support Ring Alert (${roleText})\n\n` +
      `User: ${ring.userName}\n` +
      `Issue: ${ring.issueTitle}\n` +
      `Category: ${ring.serviceCategory}\n` +
      `Details: ${ring.issueSummary}\n` +
      (ring.relatedTxSummary ? `Order: ${ring.relatedTxSummary}\n` : "");

    const appUrl = (process.env.APP_URL || "https://tuktakexchange.vercel.app").trim().replace(/\/+$/, "");
    const inlineButtons: any[][] = [];
    if (ring.targetRole === "operator") {
      inlineButtons.push([
        { text: "✅ আমি সমস্যাটি নিচ্ছি (Claim)", callback_data: `ringclaim_${ring.id}` },
      ]);
    }
    if (appUrl && /^https?:\/\//i.test(appUrl)) {
      const panelPath =
        ring.targetRole === "operator"
          ? `/operator/messages?uid=${encodeURIComponent(ring.userUid)}`
          : `/admin-dashboard/messages?uid=${encodeURIComponent(ring.userUid)}`;
      inlineButtons.push([{ text: "📱 অ্যাপে চ্যাট খুলুন", url: `${appUrl}${panelPath}` }]);
    }

    const sentAlerts: Array<{ chatId: string; messageId: number; text: string }> = [];
    for (const chatId of targetChatIds) {
      let delivered = false;
      for (const candidate of candidates) {
        try {
          const tgRes = await fetch(`https://api.telegram.org/bot${candidate.token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: chatId,
              text: msg,
              parse_mode: "HTML",
              disable_web_page_preview: true,
              ...(inlineButtons.length > 0 ? { reply_markup: { inline_keyboard: inlineButtons } } : {}),
            }),
          });
          let tgJson: any = await tgRes.json().catch(() => null);

          if (!tgJson?.ok && /parse|entity|button|callback|markup/i.test(String(tgJson?.description || ""))) {
            const retryRes = await fetch(`https://api.telegram.org/bot${candidate.token}/sendMessage`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chat_id: chatId,
                text: plainMsg,
                disable_web_page_preview: true,
              }),
            });
            tgJson = await retryRes.json().catch(() => null);
          }

          if (tgJson?.ok && tgJson?.result?.message_id) {
            sentAlerts.push({
              chatId: String(chatId),
              messageId: Number(tgJson.result.message_id),
              text: msg,
            });
            delivered = true;
            break;
          }

          if (tgRes.status === 401 || /unauthorized/i.test(String(tgJson?.description || ""))) {
            continue;
          }
          console.warn(`⚠️ Support Telegram send failed (${chatId}, ${candidate.name}):`, tgJson?.description || tgRes.status);
          break;
        } catch (sendErr: any) {
          console.warn(`⚠️ Support Telegram fetch error (${chatId}):`, sendErr?.message || sendErr);
          break;
        }
      }
      if (!delivered) {
        console.warn(`⚠️ Support Telegram alert could not be delivered to ${chatId}.`);
      }
    }

    if (sentAlerts.length > 0) {
      const { rowId, rings } = await readSupportRings(supabase);
      const updated = rings.map((r) =>
        r.id === ring.id ? { ...r, telegramAlerts: sentAlerts } : r
      );
      await writeSupportRings(supabase, rowId, updated);
    }
  } catch (e) {
    console.warn("Support Telegram alert skipped:", (e as any)?.message || e);
  }
}

async function createEscalationRing(
  supabase: SupabaseClient,
  params: {
    userUid: string;
    userName: string;
    userEmail: string;
    userPhone?: string;
    accountNumber?: string;
    country?: string;
    requestedRole: "operator" | "admin";
    serviceCategory: string;
    issueTitle: string;
    issueSummary: string;
    relatedTxId?: string;
    relatedTxSummary?: string;
    urgency: "normal" | "high";
    recentTxs?: any[];
  }
): Promise<SupportRingRecord> {
  const { rowId, rings } = await readSupportRings(supabase);

  // Determine operator routing if targetRole is operator
  let targetRole: "operator" | "admin" = params.requestedRole;
  let targetSubAdminId: string | null = null;
  let targetSubAdminName: string | null = null;
  let candidateOperatorIds: string[] = [];
  let candidateOperatorNames: string[] = [];

  if (targetRole === "operator") {
    // 1. Check if linked transaction already has an assigned sub-admin
    const linkedTx = params.relatedTxId
      ? (params.recentTxs || []).find((t: any) => String(t.id) === String(params.relatedTxId))
      : null;

    if (linkedTx?.assigned_sub_admin_id) {
      const { data: assignedOp } = await supabase
        .from("sub_admins")
        .select("id, full_name, username, status")
        .eq("id", linkedTx.assigned_sub_admin_id)
        .maybeSingle();
      if (assignedOp && assignedOp.status === "active") {
        targetSubAdminId = String(assignedOp.id);
        targetSubAdminName = assignedOp.full_name || assignedOp.username;
        candidateOperatorIds = [String(assignedOp.id)];
        candidateOperatorNames = [targetSubAdminName || "Assigned"];
      }
    }

    if (!targetSubAdminId) {
      const { data: activeOps } = await supabase
        .from("sub_admins")
        .select("id, full_name, username, status, allowed_services, is_online")
        .eq("status", "active");

      const ops = activeOps || [];
      const matchingOps =
        !params.serviceCategory || params.serviceCategory === "general"
          ? ops
          : ops.filter((op: any) => {
              const svcs = Array.isArray(op.allowed_services) ? op.allowed_services : [];
              return svcs.length === 0 || svcs.includes(params.serviceCategory);
            });

      // Fallback to all active operators if service-specific filter finds none (never silently divert to admin when operators exist)
      const eligibleOps = matchingOps.length > 0 ? matchingOps : ops;

      // Prefer On-Duty (is_online === true) eligible operators first; fall back to all eligible if none marked online
      const onlineMatching = eligibleOps.filter((op: any) => op.is_online === true);
      const pool = onlineMatching.length > 0 ? onlineMatching : eligibleOps;

      if (pool.length === 0) {
        // No active sub-admins exist at all, escalate directly to Admin
        targetRole = "admin";
      } else if (pool.length === 1) {
        targetSubAdminId = String(pool[0].id);
        targetSubAdminName = pool[0].full_name || pool[0].username;
        candidateOperatorIds = [String(pool[0].id)];
        candidateOperatorNames = [targetSubAdminName || "Operator"];
      } else {
        targetSubAdminId = null;
        targetSubAdminName = `${pool.length} Online Sub-Agents`;
        candidateOperatorIds = pool.map((op: any) => String(op.id));
        candidateOperatorNames = pool.map((op: any) => String(op.full_name || op.username));
      }
    }
  }

  // Cancel any stale unresolved ringing request for this exact user so they have 1 clean active ring
  const nowIso = new Date().toISOString();
  const updatedExisting = rings.map((r) =>
    r.userUid === params.userUid && r.status === "ringing"
      ? { ...r, status: "cancelled" as const, updatedAt: nowIso, resolvedAt: nowIso }
      : r
  );

  const newRing: SupportRingRecord = {
    id: `ring_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    userUid: params.userUid,
    userName: params.userName,
    userEmail: params.userEmail,
    userPhone: params.userPhone || "",
    accountNumber: params.accountNumber || "",
    country: params.country || "",
    targetRole,
    targetSubAdminId,
    targetSubAdminName,
    candidateOperatorIds,
    candidateOperatorNames,
    serviceCategory: params.serviceCategory || "general",
    issueTitle: params.issueTitle || "Support Request",
    issueSummary: params.issueSummary || "User requested live support assistance.",
    relatedTxId: params.relatedTxId || "",
    relatedTxSummary: params.relatedTxSummary || "",
    urgency: params.urgency || "normal",
    status: "ringing",
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await writeSupportRings(supabase, rowId, [newRing, ...updatedExisting]);

  // Attach structured issue card right inside the user's chat thread
  const issueCardPayload = {
    ringId: newRing.id,
    title: newRing.issueTitle,
    summary: newRing.issueSummary,
    category: newRing.serviceCategory,
    targetRole: newRing.targetRole,
    targetLabel: newRing.targetRole === "operator" ? "Sub-Agent (Operator)" : "Admin Agent",
    urgency: newRing.urgency,
    relatedTxId: newRing.relatedTxId,
    relatedTxSummary: newRing.relatedTxSummary,
    userName: newRing.userName,
    accountNumber: newRing.accountNumber,
    country: newRing.country,
    createdAt: nowIso,
  };

  await ensureChatAndAddMessage(
    supabase,
    params.userUid,
    {
      userName: params.userName,
      userEmail: params.userEmail,
      lastMessage: `🔔 ${newRing.issueTitle}`,
      unreadIncrement: true,
    },
    {
      sender_id: params.userUid,
      sender_name: params.userName,
      sender_role: "system",
      type: "issue_card",
      text: JSON.stringify(issueCardPayload),
    }
  );

  // Best-effort notification row
  try {
    await schemaSafeInsert(supabase, "notifications", {
      uid: newRing.targetRole === "admin" ? "admin" : params.userUid,
      ...(newRing.targetSubAdminId ? { sub_admin_id: newRing.targetSubAdminId } : {}),
      title: `🔔 Support Ring: ${newRing.issueTitle}`,
      message: `${newRing.userName}: ${newRing.issueSummary}`,
      type: "support_ring",
      tx_id: newRing.relatedTxId || newRing.id,
      read: false,
      created_at: nowIso,
    });
  } catch {}

  await dispatchSupportTelegramAlert(supabase, newRing);

  return newRing;
}

export async function acceptRingForResponder(
  supabase: SupabaseClient,
  params: {
    ringId: string;
    responderId: string;
    responderName: string;
    responderRole: "admin" | "sub_admin";
  }
): Promise<{ ok: boolean; status: number; error?: string; ring?: SupportRingRecord; alreadyClaimedBy?: string }> {
  const { rowId, rings } = await readSupportRings(supabase);
  const idx = rings.findIndex((r) => r.id === params.ringId);
  if (idx === -1) {
    return { ok: false, status: 404, error: "Support ring not found" };
  }

  const ring = rings[idx];
  if (ring.status === "accepted" && ring.answeredById && ring.answeredById !== params.responderId) {
    return {
      ok: false,
      status: 409,
      error: `Already answered by ${ring.answeredByName || "another agent"}`,
      alreadyClaimedBy: ring.answeredByName || "another agent",
    };
  }
  if (ring.status === "resolved" || ring.status === "cancelled") {
    return { ok: false, status: 409, error: `This ring is already ${ring.status}` };
  }

  const nowIso = new Date().toISOString();
  const updatedRing: SupportRingRecord = {
    ...ring,
    status: "accepted",
    answeredById: params.responderId,
    answeredByName: params.responderName,
    answeredByRole: params.responderRole,
    answeredAt: nowIso,
    updatedAt: nowIso,
  };
  rings[idx] = updatedRing;
  await writeSupportRings(supabase, rowId, rings);

  const joinText =
    params.responderRole === "sub_admin"
      ? `✅ সাব-এজেন্ট (${params.responderName}) আপনার রিং রিসিভ করে চ্যাটে যুক্ত হয়েছেন।`
      : `✅ অ্যাডমিন এজেন্ট (${params.responderName}) আপনার রিং রিসিভ করে চ্যাটে যুক্ত হয়েছেন।`;

  await ensureChatAndAddMessage(
    supabase,
    ring.userUid,
    {
      userName: ring.userName,
      userEmail: ring.userEmail,
      lastMessage: joinText,
      unreadIncrement: false,
    },
    {
      sender_id: params.responderId,
      sender_name: params.responderName,
      sender_role: "system",
      type: "text",
      text: joinText,
    }
  );

  await lockTelegramRingMessages(ring, params.responderName);
  return { ok: true, status: 200, ring: updatedRing };
}

const DEFAULT_USD_RATES_MAP: Record<string, number> = {
  USD: 1,
  USDT: 1,
  SAR: 3.75,
  AED: 3.6725,
  VND: 25400,
  KWD: 0.307,
  JOD: 0.709,
  BND: 1.34,
  AZN: 1.7,
  MDL: 17.85,
  BAM: 1.8,
  OMR: 0.385,
  KGS: 87.5,
  BDT: 120,
  INR: 84,
  PKR: 278,
  NPR: 134,
};

const SENDER_CURRENCY_ORDER = ["SAR", "AED", "VND", "KWD", "JOD", "BND", "AZN", "MDL", "BAM", "OMR", "KGS", "USD"];
const PAYOUT_CURRENCY_ORDER = ["BDT", "INR", "PKR", "NPR"];

function mergeLiveUsdRates(rateDocs: any[], globalSettings: any): Record<string, number> {
  const resolved: Record<string, number> = { ...DEFAULT_USD_RATES_MAP };

  const gsUsd = globalSettings?.usdRates || globalSettings?.usd_rates;
  if (gsUsd && typeof gsUsd === "object") {
    for (const [curr, val] of Object.entries(gsUsd)) {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) resolved[curr.toUpperCase()] = n;
    }
  }

  for (const doc of rateDocs) {
    const base = String(doc.base_currency || doc.baseCurrency || doc.base || "").toUpperCase();
    const target = String(doc.target_currency || doc.targetCurrency || doc.target || "").toUpperCase();
    const rateVal = Number(doc.rate || 0);

    if (doc.usdRates && typeof doc.usdRates === "object") {
      for (const [curr, val] of Object.entries(doc.usdRates)) {
        const n = Number(val);
        if (Number.isFinite(n) && n > 0) resolved[curr.toUpperCase()] = n;
      }
    }
    if (base === "USD" && target && rateVal > 0) {
      resolved[target] = rateVal;
    }
  }

  const gsRates = globalSettings?.rates;
  if (gsRates && typeof gsRates === "object") {
    const legacyUsdToVnd = Number(gsRates.USD || 0);
    if (legacyUsdToVnd > 0 && !gsUsd?.VND) resolved.VND = legacyUsdToVnd;
    const vndPerUsd = resolved.VND || DEFAULT_USD_RATES_MAP.VND;
    for (const target of PAYOUT_CURRENCY_ORDER) {
      if (!gsUsd?.[target] && Number(gsRates[target]) > 0) {
        resolved[target] = vndPerUsd / Number(gsRates[target]);
      }
    }
  }

  for (const doc of rateDocs) {
    const base = String(doc.base_currency || doc.baseCurrency || doc.base || "").toUpperCase();
    const target = String(doc.target_currency || doc.targetCurrency || doc.target || "").toUpperCase();
    const rateVal = Number(doc.rate || 0);
    if (base === "VND" && target && rateVal > 0) {
      if (target === "USD" && !gsUsd?.VND) {
        resolved.VND = rateVal;
      } else if (
        !gsUsd?.[target] &&
        !rateDocs.some(
          (d) =>
            String(d.base_currency || d.baseCurrency || "").toUpperCase() === "USD" &&
            String(d.target_currency || d.targetCurrency || "").toUpperCase() === target
        )
      ) {
        resolved[target] = (resolved.VND || DEFAULT_USD_RATES_MAP.VND) / rateVal;
      }
    }
  }

  resolved.USD = 1;
  resolved.USDT = 1;
  return resolved;
}

function buildCrossRateTable(usdRates: Record<string, number>): Record<string, Record<string, number>> {
  const table: Record<string, Record<string, number>> = {};
  for (const from of SENDER_CURRENCY_ORDER) {
    const fromPerUsd = usdRates[from];
    if (!fromPerUsd || fromPerUsd <= 0) continue;
    table[from] = {};
    for (const to of PAYOUT_CURRENCY_ORDER) {
      const toPerUsd = usdRates[to];
      if (!toPerUsd || toPerUsd <= 0) continue;
      const cross = toPerUsd / fromPerUsd;
      table[from][to] = cross < 0.1 ? Number(cross.toFixed(6)) : Number(cross.toFixed(4));
    }
  }
  return table;
}

function formatFeeTiersCompact(tiers: any): string {
  if (!Array.isArray(tiers) || tiers.length === 0) return "No tiered fee set (0)";
  return tiers
    .map((t: any) => {
      const min = Number(t.min) || 0;
      const max = Number(t.max) || 0;
      const fee = Number(t.fee) || 0;
      const unit = t.type === "percentage" ? "%" : ` ${t.currency || "USD"}`;
      return `${min}-${max === 0 ? "∞" : max}: ${fee}${unit}`;
    })
    .join(", ");
}

function extractActiveMethodNames(gs: any): Record<string, string[]> {
  if (!gs || typeof gs !== "object") return {};
  const map: Record<string, string> = {
    bangladeshBanks: "BD",
    indiaBanks: "IN",
    pakistanBanks: "PK",
    nepalBanks: "NP",
    saudiBanks: "SA",
    uaeBanks: "AE",
    vietnamBanks: "VN",
    kuwaitBanks: "KW",
    jordanBanks: "JO",
    bruneiBanks: "BN",
    azerbaijanBanks: "AZ",
    moldovaBanks: "MD",
    bosniaBanks: "BA",
    omanBanks: "OM",
    kyrgyzstanBanks: "KG",
  };
  const out: Record<string, string[]> = {};
  for (const [field, code] of Object.entries(map)) {
    const list = Array.isArray(gs[field]) ? gs[field] : [];
    const names = list
      .filter((b: any) => b && (b.bankName || b.bank_name) && b.active !== false)
      .map((b: any) => String(b.bankName || b.bank_name).trim())
      .filter(Boolean);
    if (names.length > 0) out[code] = Array.from(new Set(names));
  }
  return out;
}

export async function handleSupportAiRequest(req: any, res: any) {
  const supabase = createServiceSupabase();
  if (!supabase) {
    return res.status(500).json({ success: false, error: "Supabase environment not configured" });
  }

  try {
    const caller = await getCallerIdentity(req, supabase);
    if (caller.kind === "none" || !caller.uid) {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }

    if (req.body?.mode === "guardian") {
      return handleGuardianAiRequest(req, res, { supabase, caller });
    }

    const { message, history = [], forceEscalate = false, preferredRole } = req.body || {};
    const userMessage = typeof message === "string" ? message.trim() : "";

    if (!userMessage && !forceEscalate) {
      return res.status(400).json({ success: false, error: "Message is required" });
    }

    // Load user context + recent transactions + live app settings/rates/fees/contacts in parallel
    const [
      { data: userProfile },
      { data: recentTxs },
      { data: wallets },
      { data: globalSettingRows },
      { data: rateDocs },
    ] = await Promise.all([
      supabase
        .from("users")
        .select("uid, display_name, full_name, email, phone_number, account_number, kyc_status, role, status, kyc_data")
        .eq("uid", caller.uid)
        .maybeSingle(),
      supabase
        .from("transactions")
        .select("id, type, status, amount, currency, source_amount, source_currency, target_amount, target_currency, method, description, assigned_sub_admin_id, created_at")
        .eq("uid", caller.uid)
        .order("created_at", { ascending: false })
        .limit(8),
      supabase
        .from("wallets")
        .select("currency, balance, pending_locked")
        .eq("uid", caller.uid),
      supabase
        .from("admin_settings")
        .select("key, value, updated_at")
        .eq("key", "global_settings"),
      supabase.from("rates").select("*"),
    ]);

    const sortedSettings = Array.isArray(globalSettingRows)
      ? [...globalSettingRows].sort(
          (a: any, b: any) =>
            new Date(b?.updated_at || 0).getTime() - new Date(a?.updated_at || 0).getTime()
        )
      : [];
    const globalSettings: Record<string, any> = sortedSettings.reduce(
      (acc: Record<string, any>, row: any) => ({ ...(row?.value || {}), ...acc }),
      {}
    );
    const liveRateList = Array.isArray(rateDocs) ? rateDocs : [];
    const liveUsdRates = mergeLiveUsdRates(liveRateList, globalSettings);
    const liveCrossRates = buildCrossRateTable(liveUsdRates);
    const serviceFees = globalSettings?.serviceFees || {};
    const activeMethodsByCountry = extractActiveMethodNames(globalSettings);
    const pairFeeOverrides = liveRateList
      .filter((r: any) => Array.isArray(r.tiered_fees) && r.tiered_fees.length > 0)
      .map((r: any) => ({
        pair: `${r.base_currency || r.base || "?"}->${r.target_currency || r.target || "?"}`,
        fees: formatFeeTiersCompact(r.tiered_fees),
      }));

    const liveContacts = {
      systemName: String(globalSettings.systemName || "TukTak Exchange"),
      supportEmail: String(globalSettings.supportEmail || "").trim(),
      facebook: String(globalSettings.facebookLink || "").trim(),
      telegram: String(globalSettings.telegramLink || "").trim(),
      whatsapp: String(globalSettings.whatsappLink || "").trim(),
      communityGroup: String(globalSettings.groupLink || "").trim(),
    };

    const userName =
      userProfile?.display_name || userProfile?.full_name || caller.name || "User";
    const userEmail = userProfile?.email || caller.email || "";
    const userCountry =
      userProfile?.kyc_data?.country || userProfile?.kyc_data?.countryCode || "";

    const txList = recentTxs || [];
    const txContext = txList.map((t: any) => ({
      id: t.id,
      type: t.type,
      status: t.status,
      amount: t.amount,
      currency: t.currency,
      sourceAmount: t.source_amount,
      sourceCurrency: t.source_currency,
      targetAmount: t.target_amount,
      targetCurrency: t.target_currency,
      method: t.method,
      assignedSubAdminId: t.assigned_sub_admin_id || null,
      createdAt: t.created_at,
    }));

    // Handle direct manual escalation ("Ring Agent" button)
    if (forceEscalate) {
      const requestedRole: "operator" | "admin" =
        preferredRole === "operator" ? "operator" : "admin";
      const summary =
        userMessage ||
        (Array.isArray(history) && history.length > 0
          ? history
              .slice(-4)
              .map((h: any) => `${h.senderRole === "user" ? "User" : "AI"}: ${h.text || ""}`)
              .join(" | ")
          : "User requested live agent assistance directly.");

      const latestTx = txContext[0];
      const relatedTxSummary = latestTx
        ? `${String(latestTx.type || "").toUpperCase()} · ${latestTx.amount} ${latestTx.currency || ""} (${latestTx.status})`
        : "";

      const ring = await createEscalationRing(supabase, {
        userUid: caller.uid,
        userName,
        userEmail,
        userPhone: userProfile?.phone_number,
        accountNumber: userProfile?.account_number,
        country: userCountry,
        requestedRole,
        serviceCategory: requestedRole === "operator" && latestTx?.type ? latestTx.type : "general",
        issueTitle: "লাইভ এজেন্ট সহায়তার অনুরোধ",
        issueSummary: summary.slice(0, 500),
        relatedTxId: latestTx?.id ? String(latestTx.id) : "",
        relatedTxSummary,
        urgency: "high",
        recentTxs: txList,
      });

      const aiMsg =
        ring.targetRole === "operator"
          ? `আপনার সমস্যার বিস্তারিত সংযুক্ত করে সাব-এজেন্ট (অপারেটর)-কে রিং করা হয়েছে। অনুগ্রহ করে একটু অপেক্ষা করুন।`
          : `আপনার সমস্যার বিস্তারিত সংযুক্ত করে অ্যাডমিন এজেন্টকে রিং করা হয়েছে। অনুগ্রহ করে একটু অপেক্ষা করুন।`;

      await ensureChatAndAddMessage(
        supabase,
        caller.uid,
        { userName, userEmail, lastMessage: aiMsg, unreadIncrement: true },
        {
          sender_id: "ai_assistant",
          sender_name: "TukTak AI",
          sender_role: "ai",
          type: "text",
          text: aiMsg,
        }
      );

      return res.status(200).json({
        success: true,
        reply: aiMsg,
        escalated: true,
        ring,
      });
    }

    // Run Gemini Interactions API for AI Support
    let aiDecision: {
      reply: string;
      canSolve: boolean;
      needsEscalation: boolean;
      targetRole: "none" | "operator" | "admin";
      serviceCategory: string;
      issueTitle: string;
      issueSummary: string;
      relatedTxId: string;
      urgency: "normal" | "high";
    } | null = null;

    const apiKey = (
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      ""
    ).trim();
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.length < 15) {
      return res.status(503).json({
        success: false,
        code: "MISSING_AI_KEY",
        error: "সার্ভারে GEMINI_API_KEY সেট করা নেই। অনুগ্রহ করে Vercel → Settings → Environment Variables-এ GEMINI_API_KEY যুক্ত করে Redeploy করুন।",
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: 25_000,
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });

    const recentTranscript = Array.isArray(history)
      ? history
          .slice(-6)
          .map((m: any) => `[${m.senderRole || "user"}]: ${String(m.text || "").slice(0, 240)}`)
          .join("\n")
      : "";

    const systemInstruction = `You are TukTak AI Support, the real-time connected in-app assistant for ${liveContacts.systemName} (cross-border currency exchange & remittance platform connecting Vietnam / Gulf / Asia with South Asia: Bangladesh, India, Pakistan, Nepal).

LIVE APP KNOWLEDGE:
- Universal unit: 1 TC (Tuktak Coin) = 1 USD equivalent.
- You are DIRECTLY connected to the app's live rates, live service fees, active payment methods, and official support contact links provided below in LIVE APP DATA.
- NEVER say "check the app yourself" without giving the exact live rate/fee/link from LIVE APP DATA first! If a user asks about a rate (e.g., SAR to BDT, VND to BDT, 100 SAR in BDT, USD to INR), compute and share the exact live number right away.
- If a user asks for Facebook, Telegram, WhatsApp, group link, or support email, share the EXACT link(s) from LIVE APP DATA (never invent fake URLs; if a link is empty, honestly say it is not set yet).
- Core flows:
  1. Add Money (deposit): User deposits local currency (bank/QR) -> Sub-Agent (Operator) verifies & credits wallet.
  2. Cash In: Agent/operator local cash-in flow -> handled by Sub-Agent (Operator).
  3. Exchange: Convert wallet balance <-> TC or another currency -> handled by Sub-Agent (Operator).
  4. Withdraw / Send Money: Payout to Bangladesh/India/Pakistan/Nepal (bKash, Nagad, Rocket, Bank, UPI, etc.) -> handled by Sub-Agent (Operator).
  5. Mobile Recharge: Top-up mobile balance -> handled by Sub-Agent (Operator).
  6. KYC, Account Status, Password Recovery, Security Lock, Appeal/Dispute, Balance Mismatch, Refunds -> handled by Admin (Main Agent).

STRICT NON-ESCALATION RULE (DO NOT BOTHER ADMIN OR OPERATOR):
1. Answer in clear, helpful, natural Bengali. Always directly address the user's exact message.
2. For ALL small, general, informational, rate, fee, calculator, payment method, contact/social-link, how-to, or profile/order-status-reading questions, set:
   - canSolve = true
   - needsEscalation = false
   - targetRole = "none"
   - serviceCategory = "general"
   (Example: "SAR rate koto?", "100 VND te koto BDT?", "fee koto?", "telegram link dao", "facebook page ki?", "kivabe টাকা পাঠাবো?", "rate jana normal bisoy admin kno?", "amr balance koto?", "amr last order ki status?")
3. ONLY set needsEscalation = true when a HUMAN genuinely must take action:
   - targetRole = "operator" (Sub-Agent): stuck/delayed/unanswered/failed/wrong-amount add_money, cash_in, exchange, withdraw, or recharge order (paid but not credited, no response), OR when the user explicitly asks to talk to/call an operator, sub-agent, or agent (অপারেটর / সাব-এজেন্ট).
   - targetRole = "admin" (Main Agent): KYC rejected/blocked, account suspended/locked, balance mismatch/missing money, refund dispute, complaint about an operator, security issue, or user explicitly demanding to talk to the Main Admin (অ্যাডমিন).
4. When needsEscalation = true, briefly state in Bengali that you are attaching the issue details and ringing the Sub-Agent (অপারেটর) or Admin Agent right now, and write a concise issueTitle + informative issueSummary.
5. Set relatedTxId to an exact transaction id from Recent Transactions if applicable, or empty string "" if none matches.`;

    const compactTxs = txContext.slice(0, 5).map((t: any) => ({
      id: t.id,
      type: t.type,
      status: t.status,
      amt: t.amount,
      cur: t.currency,
      src: t.sourceAmount ? `${t.sourceAmount} ${t.sourceCurrency || ""}`.trim() : undefined,
      dst: t.targetAmount ? `${t.targetAmount} ${t.targetCurrency || ""}`.trim() : undefined,
      method: t.method || undefined,
    }));

    const promptInput = `LIVE APP DATA:
USD Base Rates (1 TC/USD = X): ${JSON.stringify(liveUsdRates)}
Cross-Rates (1 FROM = X BDT): ${JSON.stringify(Object.fromEntries(Object.entries(liveCrossRates).map(([k, v]) => [k, v.BDT])))}
Fees: Exchange=[${formatFeeTiersCompact(serviceFees.exchange)}], Withdraw=[${formatFeeTiersCompact(serviceFees.withdraw)}], Recharge=[${formatFeeTiersCompact(serviceFees.recharge)}]${pairFeeOverrides.length > 0 ? `, Overrides=${JSON.stringify(pairFeeOverrides)}` : ""}
Contacts: Email=${liveContacts.supportEmail || "N/A"}, FB=${liveContacts.facebook || "N/A"}, TG=${liveContacts.telegram || "N/A"}, WA=${liveContacts.whatsapp || "N/A"}, Group=${liveContacts.communityGroup || "N/A"}
Methods: ${JSON.stringify(activeMethodsByCountry)}

User: ${userName} | #${userProfile?.account_number || "N/A"} | KYC:${userProfile?.kyc_status || "none"} | Status:${userProfile?.status || "active"} | Country:${userCountry || "N/A"}
Wallets: ${JSON.stringify((wallets || []).map((w: any) => ({ c: w.currency, b: w.balance, p: w.pending_locked })))}
Recent Txs: ${JSON.stringify(compactTxs)}

History:
${recentTranscript || "(None)"}

User Message:
${userMessage}`;

    const attempts: Array<{ model: string; timeoutMs: number }> = [
      { model: "gemini-3.5-flash-lite", timeoutMs: 15_000 },
      { model: "gemini-3.5-flash-lite", timeoutMs: 15_000 },
      { model: "gemini-helium", timeoutMs: 22_000 },
    ];

    let lastGeminiErr: any = null;
    for (let attempt = 0; attempt < attempts.length && !aiDecision; attempt++) {
      const cfg = attempts[attempt];
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), cfg.timeoutMs);
      try {
        if (attempt > 0) {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
        const interaction = await ai.interactions.create(
          {
            model: cfg.model,
            input: promptInput,
            system_instruction: systemInstruction,
            store: false,
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: {
                type: "object",
                properties: {
                  reply: { type: "string" },
                  canSolve: { type: "boolean" },
                  needsEscalation: { type: "boolean" },
                  targetRole: { type: "string", enum: ["none", "operator", "admin"] },
                  serviceCategory: {
                    type: "string",
                    enum: [
                      "add_money",
                      "cash_in",
                      "exchange",
                      "withdraw",
                      "recharge",
                      "kyc_account",
                      "balance_dispute",
                      "general",
                    ],
                  },
                  issueTitle: { type: "string" },
                  issueSummary: { type: "string" },
                  relatedTxId: { type: "string" },
                  urgency: { type: "string", enum: ["normal", "high"] },
                },
                required: [
                  "reply",
                  "canSolve",
                  "needsEscalation",
                  "targetRole",
                  "serviceCategory",
                  "issueTitle",
                  "issueSummary",
                  "relatedTxId",
                  "urgency",
                ],
              },
            },
          },
          { signal: controller.signal }
        );

        const rawOutput = String((interaction as any).output_text || "{}")
          .replace(/^```json\s*/i, "")
          .replace(/```$/i, "")
          .trim();
        const parsed = JSON.parse(rawOutput);
        if (parsed && typeof parsed.reply === "string" && parsed.reply.trim()) {
          const rawTxId = String(parsed.relatedTxId || "").trim();
          const cleanedTxId = /^(none|n\/a|na|null|-)$/i.test(rawTxId) ? "" : rawTxId;
          aiDecision = {
            reply: parsed.reply.trim(),
            canSolve: Boolean(parsed.canSolve),
            needsEscalation: Boolean(parsed.needsEscalation),
            targetRole:
              parsed.targetRole === "operator" || parsed.targetRole === "admin"
                ? parsed.targetRole
                : "none",
            serviceCategory: parsed.serviceCategory || "general",
            issueTitle: parsed.issueTitle || "",
            issueSummary: parsed.issueSummary || "",
            relatedTxId: cleanedTxId,
            urgency: parsed.urgency === "high" ? "high" : "normal",
          };
        }
      } catch (geminiErr: any) {
        const isAbort =
          geminiErr?.name === "AbortError" ||
          String(geminiErr?.message || "").toLowerCase().includes("aborted");
        lastGeminiErr = isAbort ? new Error("Gemini support timeout") : geminiErr;
        console.warn(
          `⚠️ Gemini Support AI attempt ${attempt + 1} (${cfg.model}) failed:`,
          lastGeminiErr?.message || lastGeminiErr
        );
      } finally {
        clearTimeout(timeoutId);
      }
    }

    if (!aiDecision) {
      const errMsg = String(lastGeminiErr?.message || "AI service temporarily unavailable");
      const status = lastGeminiErr?.status === 429 ? 429 : 502;
      return res.status(status).json({
        success: false,
        error:
          status === 429
            ? "AI ব্যস্ত আছে, কিছুক্ষণ পর আবার চেষ্টা করুন।"
            : `AI সংযোগে সাময়িক সমস্যা হয়েছে (${errMsg})`,
      });
    }

    // Server-side guard: never ring Admin/Operator for minor general/info queries
    const lowerUserMsg = userMessage.toLowerCase();
    const userExplicitlyAskedHuman =
      /\b(agent|operator|opperattor|oparetor|admin|human|support team|manush|call|ring|live chat)\b/i.test(lowerUserMsg) &&
      !/\b(admin kno|admin keno|operator kno|operator keno|dake kno|dake keno|call kno|normal bisoy)\b/i.test(
        lowerUserMsg
      );
    const isMetaComplaintAboutRole =
      /(admin|operator|opperattor|oparetor|অ্যাডমিন|এডমিন|অপারেটর).*(kno|keno|কেন|কনো|birokto|বিরক্ত|normal|সাধারণ)/i.test(
        userMessage
      );
    const userAskedOperator =
      /(operator|opperattor|oparetor|sub.?agent|অপারেটর|সাব.?এজেন্ট)/i.test(userMessage) &&
      !/(admin|অ্যাডমিন|এডমিন)/i.test(userMessage) &&
      !isMetaComplaintAboutRole;

    if (userAskedOperator) {
      aiDecision.needsEscalation = true;
      aiDecision.targetRole = "operator";
      aiDecision.canSolve = false;
      if (!aiDecision.issueTitle) aiDecision.issueTitle = "অপারেটর সহায়তার অনুরোধ";
      if (!aiDecision.issueSummary) aiDecision.issueSummary = userMessage;
    } else if (
      aiDecision.needsEscalation &&
      (isMetaComplaintAboutRole ||
        (aiDecision.serviceCategory === "general" &&
          aiDecision.targetRole === "admin" &&
          !userExplicitlyAskedHuman))
    ) {
      aiDecision.needsEscalation = false;
      aiDecision.targetRole = "none";
      aiDecision.canSolve = true;
    }

    let createdRing: SupportRingRecord | null = null;
    if (aiDecision.needsEscalation) {
      const targetRole: "operator" | "admin" =
        aiDecision.targetRole === "operator" ? "operator" : "admin";
      const matchedTx =
        (aiDecision.relatedTxId
          ? txContext.find((t: any) => String(t.id) === String(aiDecision!.relatedTxId))
          : null) ||
        txContext.find((t: any) =>
          aiDecision!.serviceCategory !== "general"
            ? String(t.type || "").toLowerCase().includes(aiDecision!.serviceCategory)
            : false
        ) ||
        txContext[0];

      const relatedTxSummary = matchedTx
        ? `${String(matchedTx.type || "").toUpperCase()} · ${matchedTx.amount} ${matchedTx.currency || ""} (${matchedTx.status})`
        : "";

      createdRing = await createEscalationRing(supabase, {
        userUid: caller.uid,
        userName,
        userEmail,
        userPhone: userProfile?.phone_number,
        accountNumber: userProfile?.account_number,
        country: userCountry,
        requestedRole: targetRole,
        serviceCategory: aiDecision.serviceCategory || "general",
        issueTitle: aiDecision.issueTitle || "সাপোর্ট সহায়তা প্রয়োজন",
        issueSummary: aiDecision.issueSummary || userMessage,
        relatedTxId: matchedTx?.id ? String(matchedTx.id) : aiDecision.relatedTxId || "",
        relatedTxSummary,
        urgency: aiDecision.urgency || "normal",
        recentTxs: txList,
      });

      if (createdRing.targetRole === "operator" && /(অ্যাডমিন|এডমিন|admin)/i.test(aiDecision.reply)) {
        aiDecision.reply =
          "আপনার অনুরোধটি সাব-এজেন্ট (অপারেটর)-দের কাছে পাঠানো হয়েছে এবং টেলিগ্রাম গ্রুপে কল-অ্যাক্সেপ্ট অ্যালার্ট দেওয়া হয়েছে। অনুগ্রহ করে একটু অপেক্ষা করুন।";
      } else if (userAskedOperator && !/(রিং|পাঠানো|অপেক্ষা)/i.test(aiDecision.reply)) {
        aiDecision.reply =
          createdRing.targetRole === "operator"
            ? "আপনার অনুরোধটি সাব-এজেন্ট (অপারেটর)-এর কাছে পাঠানো হয়েছে এবং রিং করা হচ্ছে। অনুগ্রহ করে একটু অপেক্ষা করুন।"
            : "বর্তমানে কোনো সক্রিয় অপারেটর না থাকায় আপনার অনুরোধটি অ্যাডমিন এজেন্টের কাছে পাঠানো হয়েছে। অনুগ্রহ করে একটু অপেক্ষা করুন।";
      }
    }

    // Save AI reply into chat_messages so the full thread stays synced across User, Operator, and Admin
    await ensureChatAndAddMessage(
      supabase,
      caller.uid,
      {
        userName,
        userEmail,
        lastMessage: aiDecision.reply.slice(0, 140),
        unreadIncrement: Boolean(createdRing),
      },
      {
        sender_id: "ai_assistant",
        sender_name: "TukTak AI",
        sender_role: "ai",
        type: "text",
        text: aiDecision.reply,
      }
    );

    return res.status(200).json({
      success: true,
      reply: aiDecision.reply,
      escalated: Boolean(createdRing),
      ring: createdRing,
    });
  } catch (err: any) {
    console.error("❌ /api/support-ai error:", err);
    return res.status(500).json({ success: false, error: err?.message || "Support AI failed" });
  }
}

export async function handleSupportRingRequest(req: any, res: any) {
  const supabase = createServiceSupabase();
  if (!supabase) {
    return res.status(500).json({ success: false, error: "Supabase environment not configured" });
  }

  try {
    const caller = await getCallerIdentity(req, supabase);
    if (caller.kind === "none") {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }

    if (req.method === "GET") {
      const { rings } = await readSupportRings(supabase);
      if (caller.kind === "user") {
        return res.status(200).json({
          success: true,
          rings: rings.filter((r) => r.userUid === caller.uid),
        });
      }
      if (caller.kind === "operator") {
        return res.status(200).json({
          success: true,
          rings: rings.filter(
            (r) =>
              (r.targetRole === "operator" && (!r.targetSubAdminId || r.targetSubAdminId === caller.operatorId)) ||
              r.answeredById === caller.operatorId
          ),
        });
      }
      return res.status(200).json({ success: true, rings });
    }

    if (req.method !== "POST") {
      return res.status(405).json({ success: false, error: "Method not allowed" });
    }

    const { action, ringId } = req.body || {};
    const { rowId, rings } = await readSupportRings(supabase);
    const idx = rings.findIndex((r) => r.id === ringId);

    if (idx === -1) {
      return res.status(404).json({ success: false, error: "Support ring not found" });
    }

    const ring = rings[idx];
    const nowIso = new Date().toISOString();

    if (action === "accept") {
      if (caller.kind !== "admin" && caller.kind !== "operator") {
        return res.status(403).json({ success: false, error: "Only Admin or Operator can answer a ring" });
      }
      const result = await acceptRingForResponder(supabase, {
        ringId,
        responderId: caller.kind === "operator" ? caller.operatorId! : caller.uid!,
        responderName: caller.name || (caller.kind === "operator" ? "Sub-Agent" : "Admin"),
        responderRole: caller.kind === "operator" ? "sub_admin" : "admin",
      });
      if (!result.ok) {
        return res.status(result.status).json({ success: false, error: result.error });
      }
      return res.status(200).json({ success: true, ring: result.ring });
    }

    if (action === "escalate_to_admin") {
      if (caller.kind !== "operator") {
        return res.status(403).json({ success: false, error: "Only Sub-Agent can transfer to Admin" });
      }
      const updatedRing: SupportRingRecord = {
        ...ring,
        targetRole: "admin",
        targetSubAdminId: null,
        targetSubAdminName: "Admin Agent",
        status: "ringing",
        escalatedFromOperator: true,
        updatedAt: nowIso,
      };
      rings[idx] = updatedRing;
      await writeSupportRings(supabase, rowId, rings);

      await ensureChatAndAddMessage(
        supabase,
        ring.userUid,
        {
          userName: ring.userName,
          userEmail: ring.userEmail,
          lastMessage: "🔔 রিকোয়েস্টটি অ্যাডমিন এজেন্টের কাছে পাঠানো হয়েছে",
          unreadIncrement: true,
        },
        {
          sender_id: caller.uid || caller.operatorId || "system",
          sender_name: "System",
          sender_role: "system",
          type: "text",
          text: "🔔 বিষয়টি সরাসরি অ্যাডমিন এজেন্টের কাছে পাঠানো হয়েছে এবং রিং করা হচ্ছে।",
        }
      );

      await dispatchSupportTelegramAlert(supabase, updatedRing);
      return res.status(200).json({ success: true, ring: updatedRing });
    }

    if (action === "resolve") {
      if (caller.kind === "user" && ring.userUid !== caller.uid) {
        return res.status(403).json({ success: false, error: "Forbidden" });
      }
      const updatedRing: SupportRingRecord = {
        ...ring,
        status: "resolved",
        resolvedAt: nowIso,
        updatedAt: nowIso,
      };
      rings[idx] = updatedRing;
      await writeSupportRings(supabase, rowId, rings);

      await ensureChatAndAddMessage(
        supabase,
        ring.userUid,
        {
          userName: ring.userName,
          userEmail: ring.userEmail,
          lastMessage: "✅ সাপোর্ট টিকিট সমাধান হয়েছে",
          unreadIncrement: false,
        },
        {
          sender_id: "system",
          sender_name: "System",
          sender_role: "system",
          type: "text",
          text: "✅ সাপোর্ট সেশন সম্পন্ন হয়েছে। প্রয়োজনে যেকোনো সময় আবার AI সহকারী বা এজেন্টের সাথে কথা বলতে পারেন।",
        }
      );

      return res.status(200).json({ success: true, ring: updatedRing });
    }

    if (action === "cancel") {
      if (caller.kind === "user" && ring.userUid !== caller.uid) {
        return res.status(403).json({ success: false, error: "Forbidden" });
      }
      const updatedRing: SupportRingRecord = {
        ...ring,
        status: "cancelled",
        resolvedAt: nowIso,
        updatedAt: nowIso,
      };
      rings[idx] = updatedRing;
      await writeSupportRings(supabase, rowId, rings);
      return res.status(200).json({ success: true, ring: updatedRing });
    }

    return res.status(400).json({ success: false, error: "Unsupported action" });
  } catch (err: any) {
    console.error("❌ /api/support-ring error:", err);
    return res.status(500).json({ success: false, error: err?.message || "Support ring error" });
  }
}
