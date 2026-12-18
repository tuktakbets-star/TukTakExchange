import { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

const ADMIN_EMAILS = new Set([
  'tuktakbets@gmail.com',
  'shohagrana284650@gmail.com',
  'shohagrana28465@gmail.com',
  'shohagrana84650@gmail.com',
  'shohagrana4650@gmail.com',
  'shohagrana650@gmail.com',
  'shohagrana60@gmail.com',
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, X-Operator-Id, X-Operator-Username, Content-Type'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ success: false, error: 'Supabase environment not configured' });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const { key, id, value } = req.body || {};
    if (!key) {
      return res.status(400).json({ success: false, error: 'Missing key parameter' });
    }

    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    let authorized = false;

    if (token) {
      const { data: authData, error: authErr } = await supabase.auth.getUser(token);
      const caller = authData?.user;
      if (!authErr && caller) {
        if (ADMIN_EMAILS.has((caller.email || '').toLowerCase())) {
          authorized = true;
        } else {
          const { data: callerRow } = await supabase
            .from('users')
            .select('role')
            .eq('uid', caller.id)
            .maybeSingle();
          if (callerRow?.role === 'admin') authorized = true;
        }
      }
    }

    if (!authorized && key === 'add_money_settings') {
      const opId = String(req.headers['x-operator-id'] || '').trim();
      const opUsername = String(req.headers['x-operator-username'] || '').trim();
      if (opId && opUsername) {
        const { data: op } = await supabase
          .from('sub_admins')
          .select('id, status')
          .eq('id', opId)
          .eq('username', opUsername)
          .maybeSingle();
        if (op && op.status === 'active') authorized = true;
      }
    }

    if (!authorized) {
      return res.status(403).json({ success: false, error: 'Forbidden: Admin privileges required' });
    }

    let dbRes;
    if (id) {
      dbRes = await supabase
        .from('admin_settings')
        .update({ value, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .maybeSingle();
    } else {
      const { data: existing } = await supabase
        .from('admin_settings')
        .select('id')
        .eq('key', key)
        .maybeSingle();

      if (existing) {
        dbRes = await supabase
          .from('admin_settings')
          .update({ value, updated_at: new Date().toISOString() })
          .eq('id', existing.id)
          .select()
          .maybeSingle();
      } else {
        dbRes = await supabase
          .from('admin_settings')
          .insert({ key, value, updated_at: new Date().toISOString() })
          .select()
          .maybeSingle();
      }
    }

    if (dbRes.error) {
      return res.status(500).json({ success: false, error: dbRes.error.message });
    }

    return res.status(200).json({ success: true, data: dbRes.data });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Internal Server Error' });
  }
}
