import { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { dispatchTelegramEvent, getTelegramConfig, sendUnclaimedOrderReminders } from './_lib/telegramHelper.js';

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

  const { token: TELEGRAM_BOT_TOKEN, chatId: TELEGRAM_CHAT_ID } = getTelegramConfig();

  // --- Merged /api/telegram-status & /api/telegram-remind routes ---
  const routeParam = String(req.query?.__route || '').toLowerCase();
  const pathname = String(req.url || '').split('?')[0];
  if (routeParam === 'remind-unclaimed' || pathname === '/api/telegram-remind') {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      '';
    if (!supabaseUrl || !supabaseKey) {
      return res.status(503).json({ ok: false, error: 'Supabase configuration missing' });
    }
    const supabase = createClient(supabaseUrl, supabaseKey);
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers.host;
    const currentBaseUrl = `${protocol}://${host}`;
    const result = await sendUnclaimedOrderReminders(supabase, { baseUrl: currentBaseUrl });
    return res.status(200).json(result);
  }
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
    console.warn('Missing Telegram configuration on Vercel');
    return res.status(503).json({
      success: false,
      ok: false,
      code: 'TELEGRAM_NOT_CONFIGURED',
      error: 'Missing Telegram configuration',
      details: 'Ensure TELEGRAM_BOT_TOKEN (or TUKTAK_TELEGRAM_BOT_TOKEN) and TELEGRAM_CHAT_ID are set in Vercel Env Vars',
    });
  }

  try {
    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers.host;
    const currentBaseUrl = `${protocol}://${host}`;

    const result = await dispatchTelegramEvent(payload, {
      baseUrl: currentBaseUrl,
      skipDedupe: Boolean(payload?.skipDedupe || payload?.skip_dedupe || payload?.waitRetry || payload?.wait_retry),
    });
    if (!result.ok) {
      return res.status(result.status || 502).json({
        success: false,
        ok: false,
        code: result.code,
        token_source: result.tokenSource,
        event_type: result.event_type,
        error: result.error || 'Failed to send Telegram message',
      });
    }

    return res.status(200).json({
      success: true,
      ok: true,
      deduplicated: result.deduplicated,
      record_id: result.record_id,
      event_type: result.event_type,
      token_source: result.tokenSource,
    });
  } catch (error: any) {
    console.error('Vercel API Notifier Error:', error);
    return res.status(500).json({ error: error.message });
  }
}
