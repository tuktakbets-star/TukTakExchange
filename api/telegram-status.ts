import { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Add CORS headers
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

  const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
  const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;

  if (!TELEGRAM_BOT_TOKEN) {
    return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN environment variable is not defined.' });
  }

  const protocol = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers.host;
  const currentBaseUrl = `${protocol}://${host}`;
  const webhookUrl = `${currentBaseUrl}/api/telegram-webhook`;

  // Option: Allow setting the webhook instantly if they provide dynamic actions or call GET with ?set=true
  if (req.query.set === 'true') {
    try {
      const setRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook?url=${webhookUrl}`);
      const setData = await setRes.json();
      return res.status(200).json({
        message: 'Set Webhook request submitted to Telegram.',
        response: setData,
        webhook_target: webhookUrl
      });
    } catch (e: any) {
      return res.status(500).json({ error: 'Failed to request setWebhook', details: e.message });
    }
  }

  let botInfo = null;
  let webhookInfo = null;

  try {
    const bRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe`);
    botInfo = await bRes.json();
    const wRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo`);
    webhookInfo = await wRes.json();
  } catch (e: any) {
    console.error('getWebhookInfo/getMe exception:', e);
  }

  return res.status(200).json({
    status: 'online',
    deployment: 'Vercel (Serverless)',
    bot: botInfo?.ok ? 'Connected ✅' : 'Error ❌',
    bot_details: botInfo?.result,
    webhook_active: webhookInfo?.result?.url ? 'Yes ✅' : 'No ❌',
    current_webhook_url: webhookInfo?.result?.url || 'None',
    suggested_webhook_url: webhookUrl,
    set_webhook_url: `${currentBaseUrl}/api/telegram-status?set=true`,
    instructions: {
      action_needed: webhookInfo?.result?.url === webhookUrl ? 'None, webhook is fully configured! 🎉' : 'Please configure the webhook! You can automate this by clicking the link provided in "set_webhook_url"',
      telegram_setup: `Visit: https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook?url=${webhookUrl}`
    }
  });
}
