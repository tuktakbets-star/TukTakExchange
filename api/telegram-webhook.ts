import { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { getTelegramConfig, checkOperatorBalanceForTx, checkOperatorCountryMatchForTx } from './_lib/telegramHelper.js';
import { acceptRingForResponder } from './_lib/supportAiHandler.js';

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

  const { token: TELEGRAM_BOT_TOKEN, chatId: TELEGRAM_CHAT_ID } = getTelegramConfig();

  if (!TELEGRAM_BOT_TOKEN) {
    console.warn('Missing TELEGRAM_BOT_TOKEN / TUKTAK_TELEGRAM_BOT_TOKEN on Vercel');
    return res.status(503).json({ error: 'Missing TELEGRAM_BOT_TOKEN' });
  }

  // Support GET method to test if the webhook endpoint is up and running
  if (req.method === 'GET') {
    return res.status(200).json({
      status: 'Telegram webhook API is online 🚀',
      config: {
        token_configured: !!TELEGRAM_BOT_TOKEN,
        chat_id_configured: !!TELEGRAM_CHAT_ID,
      },
      note: 'Point your Telegram webhook here using: https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<your-vercel-domain>/api/telegram-webhook'
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Initialize Supabase Admin/Anon Client
  const supabaseUrl = process.env.VITE_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

  if (!supabaseUrl || !supabaseKey) {
    console.error('Missing Supabase configuration on Vercel API');
    return res.status(500).json({ error: 'Missing Supabase credentials' });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const body = req.body;
    if (!body) {
      return res.status(400).json({ error: 'No payload received' });
    }

    console.log('Incoming Telegram Update via Webhook:', JSON.stringify(body));

    // --- 1. REGISTRATION HANDLER ---
    const msg = body.message || body.edited_message;
    if (msg?.text) {
      const text = msg.text;
      const chatId = msg.chat.id;
      const telegramId = msg.from.id.toString();

      if (text.includes('/start_')) {
        const username = text.split('_')[1]?.split(' ')[0].trim();
        console.log(`👤 Registration attempt on Vercel Webhook: ${username} (ID: ${telegramId})`);

        // Clear existing conflicts
        await supabase.from('sub_admins').update({ telegram_id: null }).eq('telegram_id', telegramId);

        // Map and update the telegram_id of the sub-admin
        const { data: subAdmin, error } = await supabase
          .from('sub_admins')
          .update({ telegram_id: telegramId })
          .eq('username', username)
          .select()
          .maybeSingle();
        
        if (error || !subAdmin) {
          console.error(`❌ Registration failed for ${username}:`, error);
          await sendMsg(TELEGRAM_BOT_TOKEN, chatId, `❌ <b>Error:</b> আপনার ইউজারনেম (<b>${username}</b>) ডাটাবেসে পাওয়া যায়নি। সঠিক ইউজারনেম দিয়ে আবার ট্রাই করুন।`);
        } else {
          console.log(`✅ Registration success: ${subAdmin.full_name}`);
          await sendMsg(TELEGRAM_BOT_TOKEN, chatId, `✅ <b>অভিনন্দন ${subAdmin.full_name}!</b>\nরেজিস্ট্রেশন সফল হয়েছে। এখন আপনি গ্রুপ থেকে অর্ডার ক্লেইম করতে পারবেন।`);
        }
        return res.status(200).json({ success: true, processed: 'registration' });
      }

      const trimmedText = String(text || '').trim();
      if (/^\/start(?:@[a-zA-Z0-9_]+)?$/i.test(trimmedText)) {
        console.log(`👋 Start received from ${telegramId}`);
        await sendMsg(TELEGRAM_BOT_TOKEN, chatId, "👋 স্বাগতম! রেজিস্ট্রেশন করতে লিখুন: <code>/start_your_username</code>\n\nউদাহরণ: <code>/start_shohag</code>");
        return res.status(200).json({ success: true, processed: 'welcome' });
      }
    }

    // --- 2. CLAIM BUTTON CALLBACK HANDLER ---
    if (body.callback_query) {
      const cb = body.callback_query;
      const telegramId = cb.from.id.toString();
      const cbData = cb.data;

      console.log(`🖱 Button Click: ${cbData} by ${telegramId}`);

      if (cbData.startsWith('claim_')) {
        const txId = cbData.replace('claim_', '');
        
        // Find sub_admin by telegram_id
        const { data: subAdmin } = await supabase
          .from('sub_admins')
          .select('*')
          .eq('telegram_id', telegramId)
          .maybeSingle();
        
        if (!subAdmin) {
          console.warn(`⚠️ Unregistered click from ${telegramId}`);
          await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "❌ আপনি নিবন্ধিত নন! আগে প্রাইভেট বটে রেজিস্ট্রেশন করুন।", true);
          await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "❌ আপনি নিবন্ধিত নন! দয়া করে আপনার প্রাইভেট বটে রেজিস্ট্রেশন সম্পন্ন করুন।");
          return res.status(200).json({ success: false, reason: 'unregistered_user' });
        }

        // Fetch transaction details
        const { data: tx } = await supabase.from('transactions').select('*').eq('id', txId).maybeSingle();
        if (!tx) {
          await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "❌ অর্ডার পাওয়া যায়নি।", true);
          await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "❌ Order পাওয়া যায়নি।");
          return res.status(200).json({ success: false, reason: 'order_not_found' });
        }

        // Check if already claimed OR if status is not pending/waiting_payment_info
        const currentAssignee = tx.assigned_sub_admin_id || tx.assignedSubAdminId;
        const isValidStatus = tx.status === 'pending' || tx.status === 'waiting_payment_info';
        if (currentAssignee || !isValidStatus) {
          console.log(`⏳ Already claimed or processing: ${txId} (Status: ${tx.status}, Assigned: ${currentAssignee})`);
          await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "⏳ এটি অলরেডি অন্য একজন ক্লেইম করেছেন বা প্রসেসিং হচ্ছে।", true);
          await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "⏳ দুঃখিত, এটি অলরেডি অন্য একজন ক্লেইম করেছেন বা প্রোসেসিং হচ্ছে।");
          return res.status(200).json({ success: false, reason: 'already_claimed' });
        }

        // Service permission validation
        const allowedServices = subAdmin.allowed_services || [];
        const txType = tx.type?.toLowerCase(); 
        if (allowedServices.length > 0 && !allowedServices.includes(txType)) {
          console.log(`🚫 Access Denied: ${subAdmin.username} attempted to claim service ${txType}`);
          await answerCb(TELEGRAM_BOT_TOKEN, cb.id, `❌ আপনি ${String(txType || '').replace('_', ' ').toUpperCase()} অর্ডার নেওয়ার জন্য অনুমোদিত নন।`, true);
          await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, `❌ <b>নিষেধাজ্ঞা:</b> আপনি ${txType.replace('_', ' ').toUpperCase()} অর্ডার ক্লেইম করার জন্য অনুমোদিত নন।`);
          return res.status(200).json({ success: false, reason: 'unallowed_service' });
        }

        // Same-country validation BEFORE claiming Add Money / Deposit orders
        const countryCheck = await checkOperatorCountryMatchForTx(supabase, subAdmin, tx);
        if (!countryCheck.ok) {
          console.log(`🌍 Country mismatch: ${subAdmin.username} (${countryCheck.operatorCountry}) vs tx (${countryCheck.userCountry})`);
          await answerCb(
            TELEGRAM_BOT_TOKEN,
            cb.id,
            `❌ দেশ মিলেনি! ইউজার: ${countryCheck.userCountry || 'Unknown'}, আপনার দেশ: ${countryCheck.operatorCountry || 'Not Set'}।`,
            true
          );
          await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, countryCheck.message || '❌ ইউজার ও অপারেটরের বর্তমান দেশ এক না হলে Add Money অর্ডার ক্লেইম করা যাবে না।');
          return res.status(200).json({ success: false, reason: 'country_mismatch' });
        }

        // Balance validation BEFORE claiming so underfunded operators cannot lock orders or accept user funds
        const balCheck = await checkOperatorBalanceForTx(supabase, subAdmin, tx);
        if (!balCheck.ok) {
          console.log(`💰 Insufficient balance: ${subAdmin.username} needs ${balCheck.requiredAmount} ${balCheck.opCurr}, available ${balCheck.availableBalance}`);
          await answerCb(
            TELEGRAM_BOT_TOKEN,
            cb.id,
            balCheck.popupText || `❌ পর্যাপ্ত ব্যালেন্স নেই! প্রয়োজন ${balCheck.requiredAmount} ${balCheck.opCurr}, আছে ${balCheck.availableBalance} ${balCheck.opCurr}।`,
            true
          );
          await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, balCheck.message || '❌ পর্যাপ্ত ব্যালেন্স নেই! দয়া করে আগে ওয়ালেট রিফিল করুন।');
          return res.status(200).json({ success: false, reason: 'insufficient_balance' });
        }

        // Update database with assignment details
        console.log(`✍️ Updating DB for Claim: ${txId} by ${subAdmin.full_name}`);
        let targetClaimStatus = 'accepted';
        if (txType === 'add_money' || txType === 'deposit') {
          if (tx.method === 'ADD_MONEY_S2') {
            targetClaimStatus = 'waiting_payment_info';
          } else {
            const [{ data: addMoneyCfg }, { data: globalCfg }] = await Promise.all([
              supabase.from('admin_settings').select('value').eq('key', 'add_money_settings').maybeSingle(),
              supabase.from('admin_settings').select('value').eq('key', 'global_settings').maybeSingle()
            ]);
            if (addMoneyCfg?.value?.systemType === 'system2') {
              targetClaimStatus = 'waiting_payment_info';
            } else {
              const fallbackUsdRates: Record<string, number> = {
                USD: 1, USDT: 1,
                SAR: 3.75, AED: 3.6725, VND: 25400, KWD: 0.307, JOD: 0.709,
                BND: 1.34, AZN: 1.7, MDL: 17.85, BAM: 1.8, OMR: 0.385, KGS: 87.5,
                BDT: 120, INR: 84, PKR: 278, NPR: 134,
                ...(globalCfg?.value?.usdRates || {})
              };
              const curr = String(tx.currency || 'USD').toUpperCase();
              const rate = Number(fallbackUsdRates[curr] || 1);
              const usdVal = Number(tx.usd_amount || tx.usdAmount || (rate > 0 ? Number(tx.amount || 0) / rate : 0));
              if (usdVal >= 40) {
                targetClaimStatus = 'waiting_payment_info';
              }
            }
          }
        }

        const { data: claimedRows, error: upError } = await supabase
          .from('transactions')
          .update({ 
            assigned_sub_admin_id: subAdmin.id, 
            status: targetClaimStatus, 
            claim_time: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            reclaim_notified: false
          })
          .eq('id', txId)
          .is('assigned_sub_admin_id', null)
          .in('status', ['pending', 'waiting_payment_info'])
          .select('id');

        if (!upError && claimedRows && claimedRows.length > 0) {
          await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "✅ অর্ডার ক্লেইম সফল হয়েছে!", false);
          const originalText = cb.message.text || "";
          const updatedText = originalText + `\n\n📌 <b>Claimed By:</b> ${subAdmin.full_name}\n⏳ <b>Status:</b> Claimed (Please Accept in Panel)`;
          
          await editMsg(TELEGRAM_BOT_TOKEN, cb.message.chat.id, cb.message.message_id, updatedText);
          await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, `✅ আপনি অর্ডারটি (ID: ${txId}) ক্লেইম করেছেন। প্যানেলে গিয়ে ৫ মিনিটের মধ্যে একশন না নিলে এটি পুনরায় ওপেন হয়ে যাবে।`);
          console.log(`🎉 Order ${txId} successfully claimed by ${subAdmin.username}`);
          return res.status(200).json({ success: true, processed: 'claimed_order' });
        } else if (!upError) {
          await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "⏳ এটি অলরেডি অন্য একজন ক্লেইম করেছেন।", true);
          return res.status(200).json({ success: false, reason: 'already_claimed' });
        } else {
          await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "❌ ক্লেইম করতে সমস্যা হয়েছে।", true);
          console.error(`🔥 DB Update Error:`, upError);
          return res.status(500).json({ error: upError.message });
        }
      }

      if (cbData.startsWith('ringclaim_')) {
        await answerCb(TELEGRAM_BOT_TOKEN, cb.id, "প্রসেসিং হচ্ছে...", false);
        const ringId = cbData.replace('ringclaim_', '');
        const { data: subAdmin } = await supabase
          .from('sub_admins')
          .select('id, full_name, username, status')
          .eq('telegram_id', telegramId)
          .maybeSingle();

        if (!subAdmin || subAdmin.status !== 'active') {
          await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, "❌ আপনি নিবন্ধিত সক্রিয় অপারেটর নন! প্রাইভেট বটে <code>/start_username</code> লিখে রেজিস্ট্রেশন করুন।");
          return res.status(200).json({ success: false, reason: 'unregistered_operator' });
        }

        const result = await acceptRingForResponder(supabase, {
          ringId,
          responderId: String(subAdmin.id),
          responderName: subAdmin.full_name || subAdmin.username,
          responderRole: 'sub_admin',
        });

        if (!result.ok) {
          await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, `⏳ ${result.error || 'অন্য অপারেটর ইতিমধ্যেই রিসিভ করেছেন।'}`);
          return res.status(200).json({ success: false, reason: 'ring_unavailable' });
        }

        await sendMsg(TELEGRAM_BOT_TOKEN, cb.from.id, `✅ আপনি সাপোর্ট রিংটি রিসিভ করেছেন! এখন Operator Panel → Messages-এ গিয়ে ইউজারকে উত্তর দিন।`);
        return res.status(200).json({ success: true, processed: 'ring_claimed' });
      }
    }

    return res.status(200).json({ success: true, reason: 'unhandled_event' });
  } catch (error: any) {
    console.error('Webhook processing exception:', error);
    return res.status(500).json({ error: error.message });
  }
}

// Helpers mirroring server.ts logic for seamless operations
async function sendMsg(token: string, chatId: any, text: string, mode = "HTML") {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { 
    method: "POST", 
    headers: { "Content-Type": "application/json" }, 
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: mode }) 
  });
  const data = await res.json();
  if (!data.ok) console.error("❌ sendMsg Error:", data);
  return data;
}

async function answerCb(token: string, id: string, text: string, show: boolean) {
  const res = await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, { 
    method: "POST", 
    headers: { "Content-Type": "application/json" }, 
    body: JSON.stringify({ callback_query_id: id, text, show_alert: show }) 
  });
  const data = await res.json();
  if (!data.ok) console.error("❌ answerCb Error:", data);
  return data;
}

async function editMsg(token: string, chatId: any, messageId: any, text: string) {
  const res = await fetch(`https://api.telegram.org/bot${token}/editMessageText`, { 
    method: "POST", 
    headers: { "Content-Type": "application/json" }, 
    body: JSON.stringify({ 
      chat_id: chatId, 
      message_id: messageId, 
      text, 
      parse_mode: "HTML", 
      reply_markup: { 
        inline_keyboard: [[{ text: "✅ Claimed (Action Required)", callback_data: `claimed_lock` }]] 
      } 
    }) 
  });
  const data = await res.json();
  if (!data.ok) console.error("❌ editMsg Error:", data);
  return data;
}
