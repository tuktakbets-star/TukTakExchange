import { VercelRequest, VercelResponse } from '@vercel/node';

const notifiedTxIds = new Map<string, number>();

function cleanSecret(raw?: string): string {
  return String(raw || '')
    .trim()
    .replace(/^['":\s]+|['"\s]+$/g, '');
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeCallbackData(txId: string): string {
  const clean = String(txId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 56);
  return `claim_${clean || Date.now()}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const TELEGRAM_BOT_TOKEN = cleanSecret(
    process.env.TUKTAK_TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN
  );
  const TELEGRAM_CHAT_ID = cleanSecret(
    process.env.TELEGRAM_CHAT_ID || '-1003961332934'
  );

  // --- Merged /api/telegram-status route ---
  const routeParam = String(req.query?.__route || '').toLowerCase();
  const pathname = String(req.url || '').split('?')[0];
  if (routeParam === 'status' || pathname === '/api/telegram-status') {
    if (!TELEGRAM_BOT_TOKEN) {
      return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN environment variable is not defined.' });
    }
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers.host;
    const currentBaseUrl = `${protocol}://${host}`;
    const webhookUrl = `${currentBaseUrl}/api/telegram-webhook`;

    if (req.query.set === 'true') {
      try {
        const setRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook?url=${webhookUrl}`);
        const setData = await setRes.json();
        return res.status(200).json({
          message: 'Set Webhook request submitted to Telegram.',
          response: setData,
          webhook_target: webhookUrl,
        });
      } catch (e: any) {
        return res.status(500).json({ error: 'Failed to request setWebhook', details: e.message });
      }
    }

    let botInfo: any = null;
    let webhookInfo: any = null;
    let chatInfo: any = null;
    try {
      const [bRes, wRes, cRes] = await Promise.all([
        fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe`),
        fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo`),
        fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getChat?chat_id=${encodeURIComponent(TELEGRAM_CHAT_ID)}`),
      ]);
      botInfo = await bRes.json();
      webhookInfo = await wRes.json();
      chatInfo = await cRes.json();
    } catch (e: any) {
      console.error('getWebhookInfo/getMe exception:', e);
    }

    return res.status(200).json({
      status: 'online',
      deployment: 'Vercel (Serverless)',
      bot: botInfo?.ok ? 'Connected ✅' : 'Error ❌',
      bot_error: botInfo?.ok ? null : botInfo?.description || 'Invalid bot token',
      bot_details: botInfo?.result,
      chat_id: TELEGRAM_CHAT_ID,
      chat_ok: Boolean(chatInfo?.ok),
      chat_title: chatInfo?.result?.title || null,
      chat_error: chatInfo?.ok ? null : chatInfo?.description || null,
      webhook_active: webhookInfo?.result?.url ? 'Yes ✅' : 'No ❌',
      current_webhook_url: webhookInfo?.result?.url || 'None',
      suggested_webhook_url: webhookUrl,
      set_webhook_url: `${currentBaseUrl}/api/telegram-status?set=true`,
    });
  }

  // --- GET Method for Testing ---
  if (req.method === 'GET') {
    const token = TELEGRAM_BOT_TOKEN ? 'Set (Hidden)' : 'NOT SET ❌';
    const chatId = TELEGRAM_CHAT_ID ? 'Set (Hidden)' : 'NOT SET ❌';
    return res.status(200).json({
      status: 'API is online 🚀',
      config: { token, chatId },
      note: 'Send a POST request with order data to notify Telegram.',
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.error('Missing Telegram configuration on Vercel');
    return res.status(500).json({
      error: 'Missing Telegram configuration',
      details: 'Ensure TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set in Vercel Env Vars',
    });
  }

  try {
    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const record = payload.record || payload.new || payload.data || payload;

    if (!record || (typeof record === 'object' && Object.keys(record).length < 2)) {
      return res.status(200).json({ status: 'ignored', reason: 'no_data_found' });
    }

    const txId = String(record.id || record.uid || record.tx_id || 'tx_' + Date.now());
    const nowTs = Date.now();
    for (const [k, ts] of notifiedTxIds.entries()) {
      if (nowTs - ts > 10 * 60_000) notifiedTxIds.delete(k);
    }
    if (txId && !txId.startsWith('tx_') && !txId.startsWith('test_') && notifiedTxIds.has(txId)) {
      return res.status(200).json({ success: true, deduplicated: true, record_id: txId });
    }

    const userName = record.user_name || record.userName || record.full_name || record.customer_name || record.name || 'Customer';
    const orderType = String(record.type || record.order_type || 'Transaction').replace(/_/g, ' ').toUpperCase();
    const amount = Number(record.amount || record.source_amount || record.total_amount || 0);
    const currency = String(record.currency || (String(record.type || '').includes('withdraw') ? 'BDT' : 'USD'));
    const country = record.country || record.target_country || 'Global';
    const usdAmount = Number(record.usd_amount || record.usdAmount || 0);

    let bankInfo: any = {};
    try {
      bankInfo =
        typeof record.bank_info === 'string'
          ? JSON.parse(record.bank_info)
          : record.bank_info || record.bankInfo || record.receiver_info || {};
    } catch {
      bankInfo = {};
    }

    const bankName = bankInfo?.bankName || bankInfo?.bank_name || record.method || record.account_type || 'N/A';
    const holderName = bankInfo?.accountName || bankInfo?.account_name || bankInfo?.name || record.receiverName || record.receiver_name || 'N/A';
    const accNumber = bankInfo?.accountNumber || bankInfo?.account_number || record.receiver_number || record.receiverPhone || record.receiver_phone || bankInfo?.account_no || 'N/A';

    const timeStr = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers.host;
    const currentBaseUrl = `${protocol}://${host}`;
    const appUrl = (process.env.APP_URL || currentBaseUrl).replace(/\/$/, '');

    const message =
      `🚀 <b>New ${escapeHtml(orderType)} Received!</b>\n\n` +
      `👤 <b>User:</b> ${escapeHtml(userName)}\n` +
      `🌍 <b>Country:</b> ${escapeHtml(country)}\n` +
      `💰 <b>Amount:</b> ${escapeHtml(amount.toLocaleString())} ${escapeHtml(currency === 'USD' ? 'TC' : currency)}` +
      (usdAmount > 0 ? ` (≈ ${usdAmount.toFixed(2)} TC)` : '') +
      `\n` +
      (record.target_currency && record.target_amount
        ? `🎯 <b>Target:</b> ${escapeHtml(Number(record.target_amount).toLocaleString())} ${escapeHtml(record.target_currency)}\n`
        : '') +
      `💳 <b>Method:</b> ${escapeHtml(bankName)}\n` +
      `🔢 <b>Number:</b> <code>${escapeHtml(accNumber)}</code>\n` +
      `👤 <b>Holder:</b> ${escapeHtml(holderName)}\n` +
      `🆔 <b>ID:</b> <code>${escapeHtml(txId)}</code>\n` +
      `⏰ <b>Time:</b> ${escapeHtml(timeStr)}\n\n` +
      `<a href="${escapeHtml(appUrl)}/admin-dashboard">📥 ক্লেইম করুন (View Admin)</a>`;

    const tgUrl = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
    const primaryRes = await fetch(tgUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text: message,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: {
          inline_keyboard: [[{ text: '📥 ক্লেইম করুন (Claim Now)', callback_data: safeCallbackData(txId) }]],
        },
      }),
    });

    let data: any = await primaryRes.json();

    // Fallback: retry as plain text without markup if Telegram rejected HTML entities or button data
    if (!data.ok && /parse|entity|button|callback|markup/i.test(String(data.description || ''))) {
      const plainText =
        `New ${orderType} Received!\n` +
        `User: ${userName}\n` +
        `Country: ${country}\n` +
        `Amount: ${amount.toLocaleString()} ${currency === 'USD' ? 'TC' : currency}\n` +
        `Method: ${bankName}\n` +
        `Number: ${accNumber}\n` +
        `Holder: ${holderName}\n` +
        `ID: ${txId}\n` +
        `Time: ${timeStr}\n` +
        `${appUrl}/admin-dashboard`;
      const retryRes = await fetch(tgUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text: plainText,
          disable_web_page_preview: true,
        }),
      });
      data = await retryRes.json();
    }

    if (!data.ok) {
      return res.status(502).json({ success: false, error: data.description });
    }

    if (txId && !txId.startsWith('tx_') && !txId.startsWith('test_')) {
      notifiedTxIds.set(txId, Date.now());
    }

    return res.status(200).json({ success: true, record_id: txId });
  } catch (error: any) {
    console.error('Vercel API Notifier Error:', error);
    return res.status(500).json({ error: error.message });
  }
}
