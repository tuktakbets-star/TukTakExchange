export type TelegramEventType = "order" | "registration" | "kyc" | "support";

const notifiedKeys = new Map<string, number>();

export function cleanTelegramSecret(raw?: string): string {
  return String(raw || "")
    .trim()
    .replace(/^['":\s]+|['"\s]+$/g, "");
}

export function getTelegramTokenCandidates(): Array<{ name: string; token: string }> {
  const candidates: Array<{ name: string; token: string }> = [];
  const tuktak = cleanTelegramSecret(process.env.TUKTAK_TELEGRAM_BOT_TOKEN);
  const standard = cleanTelegramSecret(process.env.TELEGRAM_BOT_TOKEN);
  if (tuktak) candidates.push({ name: "TUKTAK_TELEGRAM_BOT_TOKEN", token: tuktak });
  if (standard && standard !== tuktak) candidates.push({ name: "TELEGRAM_BOT_TOKEN", token: standard });
  return candidates;
}

export function getTelegramConfig() {
  const candidates = getTelegramTokenCandidates();
  const token = candidates[0]?.token || "";
  const tokenSource = candidates[0]?.name || "";
  const chatId = cleanTelegramSecret(
    process.env.TELEGRAM_CHAT_ID || "-1003961332934"
  );
  return { token, tokenSource, chatId, candidateCount: candidates.length };
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function safeCallbackData(txId: string): string {
  const clean = String(txId || "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 56);
  return `claim_${clean || Date.now()}`;
}

export function detectTelegramEventType(raw: Record<string, any>): TelegramEventType {
  const explicit = String(raw?.eventType || raw?.event_type || "").toLowerCase().trim();
  if (explicit === "registration" || explicit === "register" || explicit === "new_user") {
    return "registration";
  }
  if (explicit === "kyc" || explicit === "kyc_submission" || explicit === "kyc_request") {
    return "kyc";
  }
  if (explicit === "support" || explicit === "support_message" || explicit === "chat_message") {
    return "support";
  }
  const typeField = String(raw?.type || raw?.order_type || "").toLowerCase();
  if (typeField === "registration" || typeField === "kyc" || typeField === "support") {
    return typeField;
  }
  return "order";
}

function resolveAppUrl(rawBaseUrl?: string): string {
  const base =
    process.env.APP_URL ||
    rawBaseUrl ||
    "https://tuktakexchange.vercel.app";
  return String(base).trim().replace(/\/+$/, "");
}

function formatTelegramAlert(
  eventType: TelegramEventType,
  record: Record<string, any>,
  appUrl: string
): {
  dedupeKey: string;
  recordId: string;
  html: string;
  plain: string;
  replyMarkup?: Record<string, any>;
} {
  const timeStr = new Date().toLocaleString("en-GB", { timeZone: "Asia/Dhaka" });

  if (eventType === "registration") {
    const uid = String(record.uid || record.id || "reg_" + Date.now());
    const name = record.full_name || record.fullName || record.display_name || record.displayName || record.user_name || "New User";
    const email = record.email || "N/A";
    const phone = record.phone_number || record.phoneNumber || "N/A";
    const country = record.country || record.country_code || record.countryCode || "Global";
    const currency = record.currency || "USD";
    const passport = record.passport_number || record.passportNumber || "N/A";
    const referral = record.referral_code || record.referralCode || "";

    const html =
      `🆕 <b>নতুন রেজিস্ট্রেশন ও KYC রিকোয়েস্ট!</b>\n\n` +
      `👤 <b>Name:</b> ${escapeHtml(name)}\n` +
      `📧 <b>Email:</b> <code>${escapeHtml(email)}</code>\n` +
      `📱 <b>Phone:</b> <code>${escapeHtml(phone)}</code>\n` +
      `🌍 <b>Country:</b> ${escapeHtml(country)} (${escapeHtml(currency)})\n` +
      `🛂 <b>Passport:</b> <code>${escapeHtml(passport)}</code>\n` +
      (referral ? `🎁 <b>Referral:</b> <code>${escapeHtml(referral)}</code>\n` : "") +
      `🆔 <b>UID:</b> <code>${escapeHtml(uid)}</code>\n` +
      `⏰ <b>Time:</b> ${escapeHtml(timeStr)}\n\n` +
      `<a href="${escapeHtml(appUrl)}/admin-dashboard/kyc">🪪 KYC যাচাই করুন (Open Admin)</a>`;

    const plain =
      `New User Registration & KYC!\n` +
      `Name: ${name}\nEmail: ${email}\nPhone: ${phone}\nCountry: ${country} (${currency})\nPassport: ${passport}\nUID: ${uid}\nTime: ${timeStr}\n${appUrl}/admin-dashboard/kyc`;

    return { dedupeKey: `reg:${uid}`, recordId: uid, html, plain };
  }

  if (eventType === "kyc") {
    const kycId = String(record.id || record.uid || "kyc_" + Date.now());
    const name = record.user_name || record.userName || record.full_name || record.fullName || "Customer";
    const email = record.user_email || record.userEmail || record.email || "N/A";
    const passport = record.passport_number || record.passportNumber || "N/A";
    const status = String(record.status || "pending").toUpperCase();

    const html =
      `🪪 <b>নতুন KYC ভেরিফিকেশন রিকোয়েস্ট!</b>\n\n` +
      `👤 <b>User:</b> ${escapeHtml(name)}\n` +
      `📧 <b>Email:</b> <code>${escapeHtml(email)}</code>\n` +
      `🛂 <b>Passport:</b> <code>${escapeHtml(passport)}</code>\n` +
      `📌 <b>Status:</b> ${escapeHtml(status)}\n` +
      `🆔 <b>ID:</b> <code>${escapeHtml(kycId)}</code>\n` +
      `⏰ <b>Time:</b> ${escapeHtml(timeStr)}\n\n` +
      `<a href="${escapeHtml(appUrl)}/admin-dashboard/kyc">✅ KYC রিভিউ করুন (Open Admin)</a>`;

    const plain =
      `New KYC Request!\nUser: ${name}\nEmail: ${email}\nPassport: ${passport}\nStatus: ${status}\nID: ${kycId}\nTime: ${timeStr}\n${appUrl}/admin-dashboard/kyc`;

    return { dedupeKey: `kyc:${kycId}`, recordId: kycId, html, plain };
  }

  if (eventType === "support") {
    const msgId = String(record.id || "sup_" + Date.now());
    const userUid = String(record.chat_id || record.chatId || record.uid || record.sender_id || record.senderId || "");
    const userName = record.sender_name || record.senderName || record.user_name || record.userName || "Customer";
    const msgType = String(record.type || "text").toLowerCase();
    const rawText = String(record.text || record.message || "").trim();
    const preview =
      rawText.length > 400
        ? `${rawText.slice(0, 400)}...`
        : rawText || (msgType !== "text" ? `[${msgType.toUpperCase()} attachment]` : "New support message");

    const chatLink = userUid
      ? `${appUrl}/admin-dashboard/messages?uid=${encodeURIComponent(userUid)}`
      : `${appUrl}/admin-dashboard/messages`;

    const html =
      `💬 <b>নতুন সাপোর্ট মেসেজ!</b>\n\n` +
      `👤 <b>User:</b> ${escapeHtml(userName)}\n` +
      (userUid ? `🆔 <b>User ID:</b> <code>${escapeHtml(userUid)}</code>\n` : "") +
      `📝 <b>Message:</b> ${escapeHtml(preview)}\n` +
      `⏰ <b>Time:</b> ${escapeHtml(timeStr)}\n\n` +
      `<a href="${escapeHtml(chatLink)}">📩 উত্তর দিন (Open Chat)</a>`;

    const plain =
      `New Support Message!\nUser: ${userName}\nMessage: ${preview}\nTime: ${timeStr}\n${chatLink}`;

    return { dedupeKey: `sup:${msgId}`, recordId: msgId, html, plain };
  }

  // Default: Order notification
  const txId = String(record.id || record.tx_id || record.uid || "tx_" + Date.now());
  const userName = record.user_name || record.userName || record.full_name || record.customer_name || record.name || "Customer";
  const orderType = String(record.type || record.order_type || "Transaction").replace(/_/g, " ").toUpperCase();
  const amount = Number(record.amount || record.source_amount || record.total_amount || 0);
  const currency = String(record.currency || (String(record.type || "").includes("withdraw") ? "BDT" : "USD"));
  const country = record.country || record.target_country || "Global";
  const usdAmount = Number(record.usd_amount || record.usdAmount || 0);

  let bankInfo: any = {};
  try {
    bankInfo =
      typeof record.bank_info === "string"
        ? JSON.parse(record.bank_info)
        : record.bank_info || record.bankInfo || record.receiver_info || {};
  } catch {
    bankInfo = {};
  }

  const bankName = bankInfo?.bankName || bankInfo?.bank_name || record.method || record.account_type || "N/A";
  const holderName = bankInfo?.accountName || bankInfo?.account_name || bankInfo?.name || record.receiverName || record.receiver_name || "N/A";
  const accNumber = bankInfo?.accountNumber || bankInfo?.account_number || record.receiver_number || record.receiverPhone || record.receiver_phone || bankInfo?.account_no || "N/A";

  const html =
    `🚀 <b>New ${escapeHtml(orderType)} Received!</b>\n\n` +
    `👤 <b>User:</b> ${escapeHtml(userName)}\n` +
    `🌍 <b>Country:</b> ${escapeHtml(country)}\n` +
    `💰 <b>Amount:</b> ${escapeHtml(amount.toLocaleString())} ${escapeHtml(currency === "USD" ? "TC" : currency)}` +
    (usdAmount > 0 ? ` (≈ ${usdAmount.toFixed(2)} TC)` : "") +
    `\n` +
    (record.target_currency && record.target_amount
      ? `🎯 <b>Target:</b> ${escapeHtml(Number(record.target_amount).toLocaleString())} ${escapeHtml(record.target_currency)}\n`
      : "") +
    `💳 <b>Method:</b> ${escapeHtml(bankName)}\n` +
    `🔢 <b>Number:</b> <code>${escapeHtml(accNumber)}</code>\n` +
    `👤 <b>Holder:</b> ${escapeHtml(holderName)}\n` +
    `🆔 <b>ID:</b> <code>${escapeHtml(txId)}</code>\n` +
    `⏰ <b>Time:</b> ${escapeHtml(timeStr)}\n\n` +
    `<a href="${escapeHtml(appUrl)}/admin-dashboard">📥 ক্লেইম করুন (View Admin)</a>`;

  const plain =
    `New ${orderType} Received!\n` +
    `User: ${userName}\nCountry: ${country}\nAmount: ${amount.toLocaleString()} ${currency === "USD" ? "TC" : currency}\n` +
    `Method: ${bankName}\nNumber: ${accNumber}\nHolder: ${holderName}\nID: ${txId}\nTime: ${timeStr}\n${appUrl}/admin-dashboard`;

  return {
    dedupeKey: `order:${txId}`,
    recordId: txId,
    html,
    plain,
    replyMarkup: {
      inline_keyboard: [[{ text: "📥 ক্লেইম করুন (Claim Now)", callback_data: safeCallbackData(txId) }]],
    },
  };
}

export async function dispatchTelegramEvent(
  rawPayload: Record<string, any>,
  options?: { baseUrl?: string; skipDedupe?: boolean }
): Promise<{
  ok: boolean;
  status: number;
  code?: string;
  tokenSource?: string;
  deduplicated?: boolean;
  record_id?: string;
  event_type?: TelegramEventType;
  error?: string;
  tg?: any;
}> {
  const candidates = getTelegramTokenCandidates();
  const { chatId } = getTelegramConfig();
  if (candidates.length === 0 || !chatId) {
    return {
      ok: false,
      status: 503,
      code: "TELEGRAM_NOT_CONFIGURED",
      error: "TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not configured on the server.",
    };
  }

  const record = rawPayload?.record || rawPayload?.new || rawPayload?.data || rawPayload || {};
  const eventType = detectTelegramEventType({
    ...record,
    eventType: rawPayload?.eventType || rawPayload?.event_type || record?.eventType || record?.event_type,
  });

  if (!record || (typeof record === "object" && Object.keys(record).length < 1)) {
    return { ok: true, status: 200, error: "no_data_found" };
  }

  const appUrl = resolveAppUrl(options?.baseUrl);
  const formatted = formatTelegramAlert(eventType, record, appUrl);

  const nowTs = Date.now();
  for (const [k, ts] of notifiedKeys.entries()) {
    if (nowTs - ts > 10 * 60_000) notifiedKeys.delete(k);
  }

  const isEphemeralId =
    !formatted.recordId ||
    formatted.recordId.startsWith("tx_") ||
    formatted.recordId.startsWith("test_") ||
    formatted.recordId.startsWith("reg_") ||
    formatted.recordId.startsWith("kyc_") ||
    formatted.recordId.startsWith("sup_");

  if (!options?.skipDedupe && !isEphemeralId && notifiedKeys.has(formatted.dedupeKey)) {
    return {
      ok: true,
      status: 200,
      deduplicated: true,
      record_id: formatted.recordId,
      event_type: eventType,
    };
  }

  let lastData: any = null;
  let lastStatus = 502;
  let usedSource = "";

  for (const candidate of candidates) {
    usedSource = candidate.name;
    const tgUrl = `https://api.telegram.org/bot${candidate.token}/sendMessage`;
    const primaryBody: Record<string, any> = {
      chat_id: chatId,
      text: formatted.html,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };
    if (formatted.replyMarkup) {
      primaryBody.reply_markup = formatted.replyMarkup;
    }

    const primaryRes = await fetch(tgUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(primaryBody),
    });
    let data: any = await primaryRes
      .json()
      .catch(() => ({ ok: false, description: "Invalid Telegram JSON response" }));

    // Fallback to plain text without inline markup if Telegram rejected HTML entities or callback data
    if (!data?.ok && /parse|entity|button|callback|markup/i.test(String(data?.description || ""))) {
      const retryRes = await fetch(tgUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: formatted.plain,
          disable_web_page_preview: true,
        }),
      });
      data = await retryRes
        .json()
        .catch(() => ({ ok: false, description: "Invalid Telegram retry response" }));
    }

    if (data?.ok) {
      if (!isEphemeralId) {
        notifiedKeys.set(formatted.dedupeKey, Date.now());
      }
      return {
        ok: true,
        status: 200,
        tokenSource: candidate.name,
        record_id: formatted.recordId,
        event_type: eventType,
        tg: data,
      };
    }

    lastData = data;
    lastStatus = primaryRes.status === 401 ? 401 : 502;
    // Try next token candidate if this token was revoked/invalid
    if (primaryRes.status === 401 || /unauthorized/i.test(String(data?.description || ""))) {
      continue;
    }
    break;
  }

  const errDesc = lastData?.description || "Telegram rejected the request";
  const isUnauth = lastStatus === 401 || /unauthorized/i.test(String(errDesc));
  console.warn(`⚠️ Telegram [${eventType}] skipped (${usedSource}): ${errDesc}`);
  return {
    ok: false,
    status: isUnauth ? 401 : lastStatus,
    code: isUnauth ? "TELEGRAM_UNAUTHORIZED" : "TELEGRAM_SEND_FAILED",
    tokenSource: usedSource,
    record_id: formatted.recordId,
    event_type: eventType,
    error: isUnauth
      ? "Telegram Bot Token invalid or revoked (401 Unauthorized). Update TELEGRAM_BOT_TOKEN / TUKTAK_TELEGRAM_BOT_TOKEN from @BotFather."
      : errDesc,
    tg: lastData,
  };
}
