import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseAnonKey);

const snakeToCamel = (obj: any): any => {
  if (Array.isArray(obj)) return obj.map(snakeToCamel);
  if (obj !== null && typeof obj === 'object' && !(obj instanceof Date)) {
    return Object.keys(obj).reduce((acc: any, key) => {
      let camelKey = key.replace(/(_\w)/g, m => m[1].toUpperCase());
      acc[camelKey] = snakeToCamel(obj[key]);
      return acc;
    }, {});
  }
  return obj;
};

const wrapData = (data: any) => {
  if (!data) return data;
  const wrapped = { ...data };
  Object.keys(wrapped).forEach(key => {
    const val = wrapped[key];
    if (typeof val === 'string' && (key.toLowerCase().includes('at') || key.toLowerCase().includes('time') || key.toLowerCase().includes('date'))) {
      const date = new Date(val);
      if (!isNaN(date.getTime())) {
        wrapped[key] = {
          toDate: () => date,
          seconds: Math.floor(date.getTime() / 1000),
          nanoseconds: (date.getTime() % 1000) * 1e6,
          toString: () => val,
          valueOf: () => date.getTime()
        };
      }
    }
  });
  return wrapped;
};

async function run() {
  console.log("Simulating AdminDeposits logic...");
  const { data: dbData, error } = await supabase.from('transactions').select('*');
  if (error) {
    console.error("DB Error:", error);
    return;
  }

  // Convert and wrap
  const requests = snakeToCamel(dbData || []).map(wrapData).filter((tx: any) => {
    const type = tx.type?.toLowerCase();
    return type === 'deposit' || type === 'cash_in' || type === 'add_money' || type === 'cashin';
  });

  console.log("Matching requests in AdminDeposits list before sorting:", requests.length);

  try {
    const filteredRequests = [...requests]
      .sort((a, b) => {
        const timeB = new Date(b.createdAt || b.created_at || 0).getTime() || 0;
        const timeA = new Date(a.createdAt || a.created_at || 0).getTime() || 0;
        return timeB - timeA;
      })
      .filter(req => {
        const typeLower = req.type?.toLowerCase() || '';
        const matchesTab = (typeLower === 'deposit' || typeLower === 'add_money'); // activeTab === 'add_money'
        return matchesTab;
      });

    console.log("Filtered requests for activeTab='add_money':", filteredRequests.length);
    if (filteredRequests.length > 0) {
      console.log("Sorted & Filtered IDs:", filteredRequests.map(r => ({ id: r.id, status: r.status, type: r.type, amount: r.amount })));
    }
  } catch (e) {
    console.error("CRITICAL! Rendering/Sorting crashed:", e);
  }
}

run();
