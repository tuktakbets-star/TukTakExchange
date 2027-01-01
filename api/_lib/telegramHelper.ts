export type TelegramEventType = "order" | "registration" | "kyc" | "support" | "system_alert";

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
  if (explicit === "system_alert" || explicit === "guardian_alert" || explicit === "emergency") {
    return "system_alert";
  }
  const typeField = String(raw?.type || raw?.order_type || "").toLowerCase();
  if (typeField === "registration" || typeField === "kyc" || typeField === "support" || typeField === "system_alert") {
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

  if (eventType === "system_alert") {
    const alertId = String(record.id || "sys_" + Date.now());
    const severity = String(record.severity || "warning").toUpperCase();
    const title = String(record.title || "Guardian System Alert").trim();
    const message = String(record.message || "").trim();
    const advice = String(record.advice || "").trim();
    const guardianLink = `${appUrl}/admin-dashboard/guardian`;

    const icon = severity === "CRITICAL" ? "🚨" : "⚠️";
    const html =
      `${icon} <b>${escapeHtml(title)}</b>\n\n` +
      (message ? `<b>বিস্তারিত:</b> ${escapeHtml(message)}\n` : "") +
      (advice ? `<b>করণীয়:</b> ${escapeHtml(advice)}\n` : "") +
      `<b>সময়:</b> ${escapeHtml(timeStr)}\n\n` +
      `<a href="${escapeHtml(guardianLink)}">🛡️ Guardian খুলুন</a>`;

    const plain =
      `${title}\n${message}\n${advice ? `Action: ${advice}\n` : ""}Time: ${timeStr}\n${guardianLink}`;

    return { dedupeKey: `sys:${alertId}`, recordId: alertId, html, plain };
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

  const isWaitRetry = Boolean(record.waitRetry || record.wait_retry);
  const retryCount = Number(record.retryCount || record.retry_count || 0);
  const isPreviewOnly = txId.startsWith("preview_wait_");

  if (isWaitRetry) {
    const countLabel = retryCount > 0 ? ` (#${retryCount})` : "";
    const html =
      `🔁 <b>User Wait Again${escapeHtml(countLabel)} — দ্রুত অ্যাক্সেপ্ট করুন!</b>\n\n` +
      `👤 <b>User:</b> ${escapeHtml(userName)}\n` +
      `🛠 <b>Type:</b> ${escapeHtml(orderType)}\n` +
      `🌍 <b>Country:</b> ${escapeHtml(country)}\n` +
      `💰 <b>Amount:</b> ${escapeHtml(amount.toLocaleString())} ${escapeHtml(currency === "USD" ? "TC" : currency)}` +
      (usdAmount > 0 ? ` (= ${usdAmount.toFixed(2)} TC)` : "") +
      `\n` +
      (isPreviewOnly ? `📝 <b>Status:</b> প্রি-অর্ডার ওয়েটিং স্ক্রিনে আবার অপেক্ষা করছেন\n` : `🆔 <b>ID:</b> <code>${escapeHtml(txId)}</code>\n`) +
      `⏰ <b>Time:</b> ${escapeHtml(timeStr)}\n\n` +
      `ইউজার আবার <b>Wait Again</b>-এ ক্লিক করেছেন!`;

    const plain =
      `User Wait Again${countLabel}!\n` +
      `User: ${userName}\nType: ${orderType}\nCountry: ${country}\n` +
      `Amount: ${amount.toLocaleString()} ${currency === "USD" ? "TC" : currency}` +
      (usdAmount > 0 ? ` (= ${usdAmount.toFixed(2)} TC)` : "") +
      `\nID: ${txId}\nTime: ${timeStr}\n${appUrl}/operator/dashboard`;

    return {
      dedupeKey: `wait_retry:${txId}:${Date.now()}`,
      recordId: txId,
      html,
      plain,
      replyMarkup: isPreviewOnly
        ? { inline_keyboard: [[{ text: "🔗 প্যানেল ওপেন করুন", url: `${appUrl}/operator/dashboard` }]] }
        : {
            inline_keyboard: [
              [
                { text: "📥 ক্লেইম করুন (Claim Now)", callback_data: safeCallbackData(txId) },
                { text: "🔗 ওপেন করুন", url: `${appUrl}/operator/dashboard` },
              ],
            ],
          },
    };
  }

  const html =
    `🚀 <b>New ${escapeHtml(orderType)} Received!</b>\n\n` +
    `👤 <b>User:</b> ${escapeHtml(userName)}\n` +
    `🌍 <b>Country:</b> ${escapeHtml(country)}\n` +
    `💰 <b>Amount:</b> ${escapeHtml(amount.toLocaleString())} ${escapeHtml(currency === "USD" ? "TC" : currency)}` +
    (usdAmount > 0 ? ` (= ${usdAmount.toFixed(2)} TC)` : "") +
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

  const isWaitRetry = Boolean(
    rawPayload?.waitRetry || rawPayload?.wait_retry || record?.waitRetry || record?.wait_retry
  );
  const retryCount = Number(rawPayload?.retryCount || rawPayload?.retry_count || record?.retryCount || 0);
  const shouldSkipDedupe = Boolean(
    options?.skipDedupe || rawPayload?.skipDedupe || rawPayload?.skip_dedupe || isWaitRetry
  );

  const appUrl = resolveAppUrl(options?.baseUrl);
  const formatted = formatTelegramAlert(
    eventType,
    isWaitRetry ? { ...record, waitRetry: true, retryCount } : record,
    appUrl
  );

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
    formatted.recordId.startsWith("sup_") ||
    formatted.recordId.startsWith("preview_wait_");

  if (!shouldSkipDedupe && !isEphemeralId && notifiedKeys.has(formatted.dedupeKey)) {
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

const DEFAULT_RATES_USD: Record<string, number> = {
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

function convertAmountViaUsd(
  amount: number,
  fromCurr: string,
  toCurr: string,
  usdRates: Record<string, number>
): number {
  const f = String(fromCurr || "USD").toUpperCase();
  const t = String(toCurr || "USD").toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0 || f === t) return amount || 0;
  const fromRate = Number(usdRates[f] || DEFAULT_RATES_USD[f] || 1);
  const toRate = Number(usdRates[t] || DEFAULT_RATES_USD[t] || 1);
  if (fromRate <= 0 || toRate <= 0) return amount;
  return (amount / fromRate) * toRate;
}

export async function checkOperatorBalanceForTx(
  supabase: any,
  subAdmin: any,
  tx: any
): Promise<{
  ok: boolean;
  opCurr: string;
  totalBalance: number;
  reservedBalance: number;
  availableBalance: number;
  requiredAmount: number;
  message?: string;
  popupText?: string;
  skipped?: boolean;
}> {
  const txTypeCheck = String(tx?.type || "").toLowerCase();
  // Withdraw & Exchange deduct from the user and credit the operator wallet upon completion
  if (txTypeCheck === "withdraw" || txTypeCheck === "exchange" || txTypeCheck === "exchange_money") {
    return {
      ok: true,
      skipped: true,
      opCurr: String(subAdmin?.balance_type || subAdmin?.balanceType || "USD").toUpperCase(),
      totalBalance: 0,
      reservedBalance: 0,
      availableBalance: 0,
      requiredAmount: 0,
    };
  }

  const opCurr = String(subAdmin?.balance_type || subAdmin?.balanceType || "USD").toUpperCase();
  const profileBalance = Number(
    subAdmin?.wallet_balance ?? subAdmin?.walletBalance ?? subAdmin?.vnd_balance ?? subAdmin?.vndBalance ?? 0
  );

  let usdRates: Record<string, number> = { ...DEFAULT_RATES_USD };
  try {
    const { data: globalCfg } = await supabase
      .from("admin_settings")
      .select("value")
      .eq("key", "global_settings")
      .maybeSingle();
    if (globalCfg?.value?.usdRates && typeof globalCfg.value.usdRates === "object") {
      usdRates = { ...usdRates, ...globalCfg.value.usdRates };
    }
  } catch {}

  // Compute authoritative live ledger balance from sub_admin_wallet_transactions (same source of truth as Operator Wallet & Header)
  let totalBalance = Number.isFinite(profileBalance) ? profileBalance : 0;
  try {
    const { data: ledgerRows, error: ledgerErr } = await supabase
      .from("sub_admin_wallet_transactions")
      .select("*")
      .eq("sub_admin_id", !isNaN(Number(subAdmin.id)) && String(subAdmin.id).trim() !== "" ? Number(subAdmin.id) : subAdmin.id);

    if (ledgerErr) {
      console.warn("[checkOperatorBalanceForTx] ledger query error:", ledgerErr.message || ledgerErr);
    }

    if (Array.isArray(ledgerRows) && ledgerRows.length > 0) {
      const creditTypes = new Set(["credit", "deposit", "refill", "adjustment_add", "bonus", "commission"]);
      const debitTypes = new Set(["debit", "withdraw", "adjustment_sub", "fee"]);
      let credit = 0;
      let debit = 0;
      for (const r of ledgerRows) {
        const amt = Number(r?.amount || 0);
        if (!Number.isFinite(amt)) continue;
        const rowCurr = String(r?.currency || opCurr || "USD").toUpperCase();
        const rowAmt = rowCurr === opCurr ? amt : convertAmountViaUsd(amt, rowCurr, opCurr, usdRates);
        const tKey = String(r?.type || "").toLowerCase();
        if (creditTypes.has(tKey)) credit += rowAmt;
        else if (debitTypes.has(tKey)) debit += rowAmt;
      }
      totalBalance = Math.round((credit - debit) * 100) / 100;
    }
  } catch {}

  const rawAmt = Number(tx?.amount || tx?.source_amount || tx?.sourceAmount || 0);
  const txCurr = String(tx?.currency || tx?.source_currency || tx?.sourceCurrency || "USD").toUpperCase();
  const savedUsd = Number(tx?.usd_amount || tx?.usdAmount || 0);
  const requiredAmount =
    savedUsd > 0 && txCurr !== opCurr
      ? Math.round(convertAmountViaUsd(savedUsd, "USD", opCurr, usdRates) * 100) / 100
      : Math.round(convertAmountViaUsd(rawAmt, txCurr, opCurr, usdRates) * 100) / 100;

  let reservedBalance = 0;
  try {
    const { data: activeOrders, error: activeErr } = await supabase
      .from("transactions")
      .select("*")
      .eq("assigned_sub_admin_id", subAdmin.id)
      .in("status", ["accepted", "waiting_payment_info", "waiting_user_payment", "processing", "waiting_confirmation"]);

    if (activeErr) {
      console.warn("[checkOperatorBalanceForTx] activeOrders query error:", activeErr.message || activeErr);
    }

    for (const row of activeOrders || []) {
      if (String(row.id) === String(tx?.id)) continue;
      const rType = String(row?.type || "").toLowerCase();
      if (rType === "withdraw" || rType === "exchange" || rType === "exchange_money") continue;
      const rAmt = Number(row?.amount || row?.source_amount || 0);
      const rCurr = String(row?.currency || row?.source_currency || "USD").toUpperCase();
      const rUsd = Number(row?.usd_amount || 0);
      if (rUsd > 0 && rCurr !== opCurr) {
        reservedBalance += convertAmountViaUsd(rUsd, "USD", opCurr, usdRates);
      } else if (rAmt > 0) {
        reservedBalance += convertAmountViaUsd(rAmt, rCurr, opCurr, usdRates);
      }
    }
    reservedBalance = Math.round(reservedBalance * 100) / 100;
  } catch {}

  const availableBalance = Math.max(0, Math.round((totalBalance - reservedBalance) * 100) / 100);

  if (totalBalance <= 0 || availableBalance + 0.0001 < requiredAmount) {
    const toTcMsg = (v: number) =>
      opCurr === "USD" || opCurr === "TC" || opCurr === "USDT"
        ? v
        : convertAmountViaUsd(v, opCurr, "USD", usdRates);
    const fmtTcMsg = (v: number) =>
      `${toTcMsg(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`;
    const reservedLine =
      reservedBalance > 0 ? `\nঅন্যান্য অর্ডারে রিজার্ভ: <b>${fmtTcMsg(reservedBalance)}</b>` : "";
    return {
      ok: false,
      opCurr: "TC",
      totalBalance,
      reservedBalance,
      availableBalance,
      requiredAmount,
      popupText: `❌ পর্যাপ্ত ব্যালেন্স নেই! প্রয়োজন ${fmtTcMsg(requiredAmount)}, অ্যাভেইলেবল ${fmtTcMsg(availableBalance)}। আগে ওয়ালেট রিফিল করুন।`,
      message:
        `❌ <b>পর্যাপ্ত ব্যালেন্স নেই!</b>\n\n` +
        `এই অর্ডারের জন্য প্রয়োজন: <b>${fmtTcMsg(requiredAmount)}</b>\n` +
        `মোট ব্যালেন্স: <b>${fmtTcMsg(totalBalance)}</b>` +
        reservedLine +
        `\nঅ্যাভেইলেবল ব্যালেন্স: <b>${fmtTcMsg(availableBalance)}</b>\n\n` +
        `দয়া করে আগে আপনার ওয়ালেট রিফিল করুন, তারপর অর্ডার ক্লেইম করুন।`,
    };
  }

  return {
    ok: true,
    opCurr: "TC",
    totalBalance,
    reservedBalance,
    availableBalance,
    requiredAmount,
  };
}

const COUNTRY_ALIAS_GROUPS: Array<{ key: string; label: string; aliases: string[] }> = [
  { key: "SA", label: "Saudi Arabia", aliases: ["SA", "SAR", "SAUDI", "KSA", "SAUDI ARABIA", "KINGDOM OF SAUDI ARABIA"] },
  { key: "AE", label: "Dubai (UAE)", aliases: ["AE", "AED", "DUBAI", "UAE", "UNITED ARAB EMIRATES", "DUBAI (UAE)"] },
  { key: "VN", label: "Vietnam", aliases: ["VN", "VND", "VIETNAM", "VIET NAM"] },
  { key: "KW", label: "Kuwait", aliases: ["KW", "KWD", "KUWAIT"] },
  { key: "JO", label: "Jordan", aliases: ["JO", "JOD", "JORDAN"] },
  { key: "BN", label: "Brunei", aliases: ["BN", "BND", "BRUNEI", "BRUNAI", "BRUNEI DARUSSALAM"] },
  { key: "AZ", label: "Azerbaijan", aliases: ["AZ", "AZN", "AZERBAIJAN"] },
  { key: "MD", label: "Moldova", aliases: ["MD", "MDL", "MOLDOVA"] },
  { key: "BA", label: "Bosnia & Herzegovina", aliases: ["BA", "BAM", "BOSNIA", "BOSNIA AND HERZEGOVINA", "BOSNIA & HERZEGOVINA"] },
  { key: "OM", label: "Oman", aliases: ["OM", "OMR", "OMAN"] },
  { key: "KG", label: "Kyrgyzstan", aliases: ["KG", "KGS", "KYRGYZ", "KYRGYZ REPUBLIC", "KYRGYZSTAN"] },
  { key: "BD", label: "Bangladesh", aliases: ["BD", "BDT", "BANGLADESH", "BANGLADESHI TAKA"] },
  { key: "IN", label: "India", aliases: ["IN", "INR", "INDIA", "BHARAT", "INDIAN RUPEE"] },
  { key: "PK", label: "Pakistan", aliases: ["PK", "PKR", "PAKISTAN", "PAKISTANI RUPEE"] },
  { key: "NP", label: "Nepal", aliases: ["NP", "NPR", "NEPAL", "NEPALESE RUPEE"] },
  { key: "MY", label: "Malaysia", aliases: ["MY", "MYR", "MALAYSIA"] },
  { key: "SG", label: "Singapore", aliases: ["SG", "SGD", "SINGAPORE"] },
  { key: "QA", label: "Qatar", aliases: ["QA", "QAR", "QATAR"] },
  { key: "BH", label: "Bahrain", aliases: ["BH", "BHD", "BAHRAIN"] },
  { key: "US", label: "United States", aliases: ["US", "USA", "UNITED STATES", "UNITED STATES OF AMERICA"] },
  { key: "GB", label: "United Kingdom", aliases: ["GB", "UK", "GBP", "UNITED KINGDOM", "BRITAIN", "ENGLAND"] },
];

function isAllCountriesServer(input?: string | null): boolean {
  if (!input) return false;
  const norm = String(input).trim().toUpperCase().replace(/\s+/g, " ");
  return (
    norm === "ALL" ||
    norm === "ALL COUNTRY" ||
    norm === "ALL COUNTRIES" ||
    norm === "ALL COUNTRIES (GLOBAL)" ||
    norm === "GLOBAL" ||
    norm === "ANY" ||
    norm === "*"
  );
}

function normalizeCountryServer(input?: string | null): { key: string; label: string } | null {
  if (!input) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const norm = raw.toUpperCase().replace(/\s+/g, " ");
  if (norm === "GLOBAL" || norm === "UNKNOWN" || norm === "N/A" || norm === "NOT SET" || isAllCountriesServer(norm)) {
    return null;
  }
  const matched = COUNTRY_ALIAS_GROUPS.find((g) => g.aliases.includes(norm));
  if (matched) return { key: matched.key, label: matched.label };
  return { key: norm, label: raw };
}

export async function checkOperatorCountryMatchForTx(
  supabase: any,
  subAdmin: any,
  tx: any
): Promise<{
  ok: boolean;
  skipped?: boolean;
  operatorCountry?: string;
  userCountry?: string;
  message?: string;
}> {
  const txType = String(tx?.type || "").toLowerCase();
  const needsSameCountry =
    txType === "add_money" ||
    txType === "deposit" ||
    txType === "withdraw" ||
    txType === "exchange" ||
    txType === "exchange_money";
  if (!needsSameCountry) {
    return { ok: true, skipped: true };
  }

  const opRawCountry =
    subAdmin?.current_country ||
    subAdmin?.currentCountry ||
    subAdmin?.country_code ||
    subAdmin?.countryCode ||
    subAdmin?.country ||
    "";
  if (isAllCountriesServer(opRawCountry)) {
    return { ok: true, skipped: true, operatorCountry: "All Countries" };
  }
  const opNorm = normalizeCountryServer(opRawCountry);

  if (!opNorm) {
    return {
      ok: false,
      operatorCountry: "Not Set",
      message:
        `❌ <b>Current Country সেট করা নেই!</b>\n\n` +
        `এই অর্ডার ক্লেইম করার আগে অ্যাডমিনকে দিয়ে আপনার প্রোফাইলে <b>Current Country</b> সেট করে নিন।`,
    };
  }

  let userRawCountry = "";
  const userUid = tx?.uid || tx?.user_id || tx?.userId;
  if (userUid) {
    try {
      const { data: userRow, error: userErr } = await supabase
        .from("users")
        .select("uid, country, country_code, currency, kyc_data")
        .eq("uid", userUid)
        .maybeSingle();

      if (!userErr && userRow) {
        userRawCountry =
          userRow?.country_code ||
          userRow?.country ||
          userRow?.kyc_data?.countryCode ||
          userRow?.kyc_data?.country_code ||
          userRow?.kyc_data?.country ||
          "";
      } else {
        const { data: fallbackUser } = await supabase
          .from("users")
          .select("uid, kyc_data")
          .eq("uid", userUid)
          .maybeSingle();
        userRawCountry =
          fallbackUser?.kyc_data?.countryCode ||
          fallbackUser?.kyc_data?.country_code ||
          fallbackUser?.kyc_data?.country ||
          "";
      }
    } catch {}
  }

  const txFallbackCountry =
    userRawCountry ||
    tx?.country_code ||
    tx?.countryCode ||
    tx?.country ||
    tx?.target_country ||
    tx?.currency ||
    tx?.source_currency ||
    tx?.sourceCurrency ||
    "";
  const userNorm = normalizeCountryServer(txFallbackCountry);

  if (!userNorm) {
    return {
      ok: false,
      operatorCountry: opNorm.label,
      userCountry: "Unknown",
      message:
        `❌ <b>ইউজারের দেশ পাওয়া যায়নি!</b>\n\n` +
        `ইউজারের বর্তমান দেশ (Country) যাচাই করা যায়নি, তাই এই অর্ডার ক্লেইম করা যাবে না।`,
    };
  }

  if (opNorm.key !== userNorm.key) {
    const typeLabel =
      txType === "withdraw"
        ? "Withdraw"
        : txType === "exchange" || txType === "exchange_money"
        ? "Exchange"
        : "Add Money";
    return {
      ok: false,
      operatorCountry: opNorm.label,
      userCountry: userNorm.label,
      message:
        `❌ <b>দেশ মিলেনি (Country Mismatch)!</b>\n\n` +
        `ইউজারের দেশ: <b>${escapeHtml(userNorm.label)}</b>\n` +
        `আপনার বর্তমান দেশ: <b>${escapeHtml(opNorm.label)}</b>\n\n` +
        `${typeLabel} অর্ডারে ইউজার ও অপারেটরের বর্তমান দেশ এক না হলে অর্ডার ক্লেইম বা অ্যাক্সেপ্ট করা যাবে না।`,
    };
  }

  return {
    ok: true,
    operatorCountry: opNorm.label,
    userCountry: userNorm.label,
  };
}

let reminderInFlight = false;
const STALE_ACCEPTED_TIMEOUT_MS = 15 * 60 * 1000;

export async function releaseStaleAcceptedOrders(
  supabase: any,
  options?: {
    baseUrl?: string;
    candidates?: Array<{ name: string; token: string }>;
    chatId?: string;
    usdRates?: Record<string, number>;
    nowMs?: number;
  }
): Promise<{ released: number }> {
  if (!supabase) return { released: 0 };
  const nowMs = options?.nowMs ?? Date.now();
  const candidates = options?.candidates ?? getTelegramTokenCandidates();
  const chatId = options?.chatId ?? getTelegramConfig().chatId;
  const appUrl = resolveAppUrl(options?.baseUrl);

  let released = 0;
  try {
    const { data: activeRows, error } = await supabase
      .from("transactions")
      .select(
        "id, type, status, amount, currency, usd_amount, country, user_name, assigned_sub_admin_id, claim_time, sub_admin_actioned_at, updated_at, created_at"
      )
      .in("type", ["withdraw", "exchange", "exchange_money"])
      .in("status", ["accepted", "processing"])
      .not("assigned_sub_admin_id", "is", null)
      .limit(40);

    if (error || !activeRows || activeRows.length === 0) {
      return { released: 0 };
    }

    let usdRates: Record<string, number> = { ...DEFAULT_RATES_USD, ...(options?.usdRates || {}) };
    if (!options?.usdRates) {
      try {
        const { data: globalCfg } = await supabase
          .from("admin_settings")
          .select("value")
          .eq("key", "global_settings")
          .maybeSingle();
        if (globalCfg?.value?.usdRates && typeof globalCfg.value.usdRates === "object") {
          usdRates = { ...usdRates, ...globalCfg.value.usdRates };
        }
      } catch {}
    }

    for (const tx of activeRows) {
      const prevOpId = tx.assigned_sub_admin_id;
      if (!prevOpId) continue;
      const acceptedTsRaw = tx.sub_admin_actioned_at || tx.claim_time || tx.updated_at || tx.created_at;
      const acceptedMs = acceptedTsRaw ? new Date(acceptedTsRaw).getTime() : NaN;
      if (!Number.isFinite(acceptedMs) || nowMs - acceptedMs < STALE_ACCEPTED_TIMEOUT_MS) {
        continue;
      }

      const { data: updatedRows, error: upErr } = await supabase
        .from("transactions")
        .update({
          status: "pending",
          assigned_sub_admin_id: null,
          claim_time: null,
          sub_admin_actioned_at: null,
          reclaim_notified: true,
          updated_at: new Date(nowMs).toISOString(),
        })
        .eq("id", tx.id)
        .eq("assigned_sub_admin_id", prevOpId)
        .in("status", ["accepted", "processing"])
        .select("id");

      if (upErr || !updatedRows || updatedRows.length === 0) {
        continue;
      }

      released += 1;

      let prevOpLabel = "আগের অপারেটর";
      try {
        const { data: opRow } = await supabase
          .from("sub_admins")
          .select("username, full_name")
          .eq("id", prevOpId)
          .maybeSingle();
        if (opRow?.username || opRow?.full_name) {
          prevOpLabel = opRow.full_name
            ? `${opRow.full_name} (@${opRow.username || ""})`
            : `@${opRow.username}`;
        }
      } catch {}

      const amount = Number(tx.amount || 0);
      const currency = String(tx.currency || "USD").toUpperCase();
      const savedUsd = Number(tx.usd_amount || 0);
      const tcVal =
        savedUsd > 0
          ? savedUsd
          : currency === "USD" || currency === "TC" || currency === "USDT"
            ? amount
            : convertAmountViaUsd(amount, currency, "USD", usdRates);
      const tcText = `${tcVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`;
      const txType = String(tx.type || "order").replace(/_/g, " ").toUpperCase();
      const country = String(tx.country || "Global");
      const userName = String(tx.user_name || "Customer");

      // Send Telegram alert so another operator can immediately claim it
      if (candidates.length > 0 && chatId) {
        const html =
          `🔄 <b>অর্ডার পুনরায় ওপেন হয়েছে (১৫ মিনিট টাইমআউট)</b>\n` +
          `━━━━━━━━━━━━━━━━━━\n` +
          `👤 <b>User:</b> ${escapeHtml(userName)}\n` +
          `🛠 <b>Type:</b> ${escapeHtml(txType)}\n` +
          `🌍 <b>Country:</b> ${escapeHtml(country)}\n` +
          `💰 <b>Amount:</b> ${escapeHtml(amount.toLocaleString())} ${escapeHtml(currency === "USD" ? "TC" : currency)}\n` +
          `🪙 <b>TC Value:</b> = ${escapeHtml(tcText)}\n` +
          `👷 <b>Released from:</b> ${escapeHtml(prevOpLabel)}\n` +
          `🆔 <b>ID:</b> <code>${escapeHtml(tx.id)}</code>\n` +
          `━━━━━━━━━━━━━━━━━━\n` +
          `⚠️ ১৫ মিনিটের মধ্যে অর্ডার কমপ্লিট না হওয়ায় এটি অটো-রিলিজ হয়েছে। অন্য যেকোনো যোগ্য অপারেটর এখন অ্যাক্সেপ্ট করে কমপ্লিট করুন!`;

        const plain =
          `Order Re-opened (15 min timeout)\n` +
          `User: ${userName}\nType: ${txType}\nCountry: ${country}\n` +
          `Amount: ${amount.toLocaleString()} ${currency === "USD" ? "TC" : currency} (= ${tcText})\n` +
          `Released from: ${prevOpLabel}\nID: ${tx.id}\n${appUrl}/operator/dashboard`;

        const replyMarkup = {
          inline_keyboard: [
            [
              { text: "📥 ক্লেইম করুন", callback_data: safeCallbackData(String(tx.id)) },
              { text: "🔗 ওপেন করুন", url: `${appUrl}/operator/dashboard` },
            ],
          ],
        };

        for (const candidate of candidates) {
          const tgUrl = `https://api.telegram.org/bot${candidate.token}/sendMessage`;
          try {
            const res = await fetch(tgUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chat_id: chatId,
                text: html,
                parse_mode: "HTML",
                disable_web_page_preview: true,
                reply_markup: replyMarkup,
              }),
            });
            let data: any = await res.json().catch(() => null);
            if (!data?.ok && /parse|entity|button|callback|markup/i.test(String(data?.description || ""))) {
              const retryRes = await fetch(tgUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: chatId, text: plain, disable_web_page_preview: true }),
              });
              data = await retryRes.json().catch(() => null);
            }
            if (data?.ok) break;
            if (res.status === 401 || /unauthorized/i.test(String(data?.description || ""))) continue;
            break;
          } catch {
            continue;
          }
        }
      }

      // Broadcast an in-app notification for operators (best-effort)
      try {
        await supabase.from("notifications").insert({
          uid: "operators",
          title: `🔄 অর্ডার পুনরায় ওপেন (${txType})`,
          message: `১৫ মিনিটে কমপ্লিট না হওয়ায় অর্ডার #${String(tx.id).slice(0, 8)} (${tcText}) রিলিজ হয়েছে। অন্য অপারেটর এখন অ্যাক্সেপ্ট করতে পারবেন।`,
          type: "order_released",
          is_read: false,
          created_at: new Date(nowMs).toISOString(),
        });
      } catch {}
    }
  } catch (err) {
    console.error("releaseStaleAcceptedOrders error:", err);
  }
  return { released };
}

export async function sendUnclaimedOrderReminders(
  supabase: any,
  options?: { baseUrl?: string; intervalMs?: number; maxAgeMs?: number; maxPerRun?: number }
): Promise<{ ok: boolean; checked: number; reminded: number; released?: number; skipped?: string; error?: string }> {
  if (!supabase) return { ok: false, checked: 0, reminded: 0, error: "Supabase client unavailable" };
  if (reminderInFlight) return { ok: true, checked: 0, reminded: 0, skipped: "in_flight" };

  const candidates = getTelegramTokenCandidates();
  const { chatId } = getTelegramConfig();

  reminderInFlight = true;
  try {
    const nowMs = Date.now();
    // 1. Always release accepted Withdraw/Exchange orders older than 15 minutes first
    const releaseRes = await releaseStaleAcceptedOrders(supabase, {
      baseUrl: options?.baseUrl,
      candidates,
      chatId,
      nowMs,
    });

    if (candidates.length === 0 || !chatId) {
      return { ok: true, checked: 0, reminded: 0, released: releaseRes.released, skipped: "telegram_not_configured" };
    }

    const intervalMs = options?.intervalMs ?? 5 * 60 * 1000;
    const maxAgeMs = options?.maxAgeMs ?? 24 * 60 * 60 * 1000;
    const maxPerRun = options?.maxPerRun ?? 5;
    const olderThanIso = new Date(nowMs - intervalMs).toISOString();
    const newestBoundIso = new Date(nowMs - maxAgeMs).toISOString();

    const { data: openOrders, error: qErr } = await supabase
      .from("transactions")
      .select("*")
      .in("status", ["pending", "waiting_payment_info"])
      .is("assigned_sub_admin_id", null)
      .lte("created_at", olderThanIso)
      .gte("created_at", newestBoundIso)
      .order("created_at", { ascending: true })
      .limit(40);

    if (qErr) {
      return { ok: false, checked: 0, reminded: 0, released: releaseRes.released, error: qErr.message };
    }

    const orders = openOrders || [];
    if (orders.length === 0) {
      return { ok: true, checked: 0, reminded: 0, released: releaseRes.released };
    }

    const [{ data: remRow }, { data: globalCfg }] = await Promise.all([
      supabase.from("admin_settings").select("id, value").eq("key", "unclaimed_order_reminders").maybeSingle(),
      supabase.from("admin_settings").select("value").eq("key", "global_settings").maybeSingle(),
    ]);

    const usdRates: Record<string, number> = {
      ...DEFAULT_RATES_USD,
      ...(globalCfg?.value?.usdRates && typeof globalCfg.value.usdRates === "object"
        ? globalCfg.value.usdRates
        : {}),
    };

    const prevMap: Record<string, number> =
      remRow?.value && typeof remRow.value === "object" ? { ...remRow.value } : {};

    // Prune stale entries older than 48 hours
    const nextMap: Record<string, number> = {};
    for (const [k, ts] of Object.entries(prevMap)) {
      const n = Number(ts);
      if (Number.isFinite(n) && nowMs - n < 48 * 60 * 60 * 1000) {
        nextMap[k] = n;
      }
    }

    const dueOrders = orders.filter((tx: any) => {
      const id = String(tx.id);
      const lastTs = Number(nextMap[id] || 0);
      if (!lastTs) {
        // First reminder triggers once the order has already waited >= 5 minutes
        return true;
      }
      return nowMs - lastTs >= intervalMs;
    });

    if (dueOrders.length === 0) {
      return { ok: true, checked: orders.length, reminded: 0 };
    }

    const toSend = dueOrders.slice(0, maxPerRun);
    // Reserve timestamps in DB BEFORE sending so concurrent invocations don't duplicate
    for (const tx of toSend) {
      nextMap[String(tx.id)] = nowMs;
    }

    if (remRow?.id) {
      await supabase
        .from("admin_settings")
        .update({ value: nextMap, updated_at: new Date().toISOString() })
        .eq("id", remRow.id);
    } else {
      await supabase
        .from("admin_settings")
        .insert({ key: "unclaimed_order_reminders", value: nextMap, updated_at: new Date().toISOString() });
    }

    const appUrl = resolveAppUrl(options?.baseUrl);
    let reminded = 0;

    for (const tx of toSend) {
      const createdMs = new Date(tx.created_at).getTime();
      const waitMins = Math.max(5, Math.floor((nowMs - createdMs) / 60000));
      const amount = Number(tx.amount || 0);
      const currency = String(tx.currency || "USD").toUpperCase();
      const savedUsd = Number(tx.usd_amount || 0);
      const tcVal =
        savedUsd > 0
          ? savedUsd
          : currency === "USD" || currency === "TC" || currency === "USDT"
            ? amount
            : convertAmountViaUsd(amount, currency, "USD", usdRates);
      const tcText = `${tcVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`;
      const txType = String(tx.type || "order").replace(/_/g, " ").toUpperCase();
      const country = String(tx.country || "Global");
      const userName = String(tx.user_name || "Customer");

      const html =
        `⏰ <b>পেন্ডিং অর্ডার রিমাইন্ডার (${waitMins} মিনিট)</b>\n` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `👤 <b>User:</b> ${escapeHtml(userName)}\n` +
        `🛠 <b>Type:</b> ${escapeHtml(txType)}\n` +
        `🌍 <b>Country:</b> ${escapeHtml(country)}\n` +
        `💰 <b>Amount:</b> ${escapeHtml(amount.toLocaleString())} ${escapeHtml(currency === "USD" ? "TC" : currency)}\n` +
        `🪙 <b>TC Value:</b> = ${escapeHtml(tcText)}\n` +
        `🆔 <b>ID:</b> <code>${escapeHtml(tx.id)}</code>\n` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `⚠️ এখনো কেউ এই অর্ডারটি অ্যাক্সেপ্ট করেননি! দ্রুত ক্লেইম করে প্রসেস করুন।`;

      const plain =
        `Pending Order Reminder (${waitMins} min)\n` +
        `User: ${userName}\nType: ${txType}\nCountry: ${country}\n` +
        `Amount: ${amount.toLocaleString()} ${currency === "USD" ? "TC" : currency} (= ${tcText})\n` +
        `ID: ${tx.id}\n${appUrl}/operator/dashboard`;

      const replyMarkup = {
        inline_keyboard: [
          [
            { text: "📥 ক্লেইম করুন", callback_data: safeCallbackData(String(tx.id)) },
            { text: "🔗 ওপেন করুন", url: `${appUrl}/operator/dashboard` },
          ],
        ],
      };

      let sent = false;
      for (const candidate of candidates) {
        const tgUrl = `https://api.telegram.org/bot${candidate.token}/sendMessage`;
        const res = await fetch(tgUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: html,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: replyMarkup,
          }),
        });
        let data: any = await res.json().catch(() => null);
        if (!data?.ok && /parse|entity|button|callback|markup/i.test(String(data?.description || ""))) {
          const retryRes = await fetch(tgUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text: plain, disable_web_page_preview: true }),
          });
          data = await retryRes.json().catch(() => null);
        }
        if (data?.ok) {
          sent = true;
          break;
        }
        if (res.status === 401 || /unauthorized/i.test(String(data?.description || ""))) {
          continue;
        }
        break;
      }

      if (sent) reminded += 1;
    }

    return { ok: true, checked: orders.length, reminded };
  } catch (err: any) {
    console.error("sendUnclaimedOrderReminders error:", err);
    return { ok: false, checked: 0, reminded: 0, error: err?.message || "Unknown error" };
  } finally {
    reminderInFlight = false;
  }
}
