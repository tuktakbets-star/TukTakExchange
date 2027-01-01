import { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { dispatchTelegramEvent, getTelegramConfig, getTelegramTokenCandidates, sendUnclaimedOrderReminders } from './_lib/telegramHelper.js';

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
    const candidates = getTelegramTokenCandidates();
    if (candidates.length === 0) {
      return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN environment variable is not defined.' });
    }
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers.host;
    const currentBaseUrl = `${protocol}://${host}`;
    const webhookUrl = `${currentBaseUrl}/api/telegram-webhook`;

    let activeToken = TELEGRAM_BOT_TOKEN;
    let activeSource = candidates[0]?.name || '';
    let botInfo: any = null;
    let webhookInfo: any = null;
    let chatInfo: any = null;
    const failedCandidates: string[] = [];

    for (const candidate of candidates) {
      const prefix = candidate.token.includes(':') ? candidate.token.split(':')[0] : '';
      try {
        const bRes = await fetch(`https://api.telegram.org/bot${candidate.token}/getMe`);
        const bJson: any = await bRes.json().catch(() => null);
        if (bJson?.ok) {
          activeToken = candidate.token;
          activeSource = candidate.name;
          botInfo = bJson;
          break;
        }
        failedCandidates.push(`${candidate.name}${prefix ? ` (${prefix}...)` : ''}: ${bJson?.description || bRes.status}`);
        if (!botInfo) botInfo = bJson;
      } catch (e: any) {
        failedCandidates.push(`${candidate.name}${prefix ? ` (${prefix}...)` : ''}: ${e?.message || 'fetch error'}`);
      }
    }

    if (req.query.set === 'true') {
      try {
        const setRes = await fetch(`https://api.telegram.org/bot${activeToken}/setWebhook?url=${webhookUrl}`);
        const setData = await setRes.json();
        return res.status(200).json({
          message: 'Set Webhook request submitted to Telegram.',
          response: setData,
          token_source: activeSource,
          webhook_target: webhookUrl,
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
      } catch (e: any) {
        console.error('getWebhookInfo/getChat exception:', e);
      }
    }

    return res.status(200).json({
      status: 'online',
      deployment: 'Vercel (Serverless)',
      token_source: activeSource || null,
      token_prefix: activeToken ? activeToken.split(':')[0] : '',
      bot: botInfo?.ok ? 'Connected ✅' : 'Error ❌',
      bot_error: botInfo?.ok ? null : botInfo?.description || 'Invalid bot token',
      bot_details: botInfo?.result,
      chat_id: TELEGRAM_CHAT_ID,
      chat_ok: chatInfo ? Boolean(chatInfo?.ok) : true,
      chat_title: chatInfo?.result?.title || null,
      chat_error: chatInfo && !chatInfo?.ok ? chatInfo?.description || null : null,
      fallback_warnings: botInfo?.ok && failedCandidates.length > 0 ? failedCandidates : undefined,
      failed_candidates: !botInfo?.ok && failedCandidates.length > 0 ? failedCandidates : undefined,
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
