/// <reference types="vite/client" />
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

const isSupabaseConfigured = !!(supabaseUrl && supabaseAnonKey && supabaseUrl.startsWith('http'));

if (!isSupabaseConfigured) {
  console.warn('Supabase credentials missing or invalid. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.');
}

// Short-lived in-memory cache for a freshly verified server login session user.
// Avoids a redundant hanging GET /auth/v1/user round-trip inside supabase.auth.setSession().
let primedAuthUser: { token: string; user: any; expiresAt: number } | null = null;

export const primeAuthUserCache = (accessToken: string, user: any, ttlMs = 20000) => {
  if (!accessToken || !user) return;
  primedAuthUser = {
    token: accessToken,
    user,
    expiresAt: Date.now() + ttlMs,
  };
};

export const clearAuthUserCache = (accessToken?: string) => {
  if (!primedAuthUser) return;
  if (!accessToken || primedAuthUser.token === accessToken) {
    primedAuthUser = null;
  }
};

const getHeaderValue = (headers: HeadersInit | undefined, name: string): string => {
  if (!headers) return '';
  const target = name.toLowerCase();
  if (headers instanceof Headers) return headers.get(target) || '';
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => String(k).toLowerCase() === target);
    return found ? String(found[1]) : '';
  }
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && v != null) return String(v);
  }
  return '';
};

const supabaseFetch: typeof fetch = async (input, init) => {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();

  const isAuthUserGet = method === 'GET' && /\/auth\/v1\/user(?:\?|$)/.test(urlStr);
  if (isAuthUserGet && primedAuthUser && Date.now() < primedAuthUser.expiresAt) {
    const authHeader =
      getHeaderValue(init?.headers, 'authorization') ||
      (input instanceof Request ? input.headers.get('authorization') || '' : '');
    if (authHeader === `Bearer ${primedAuthUser.token}`) {
      return new Response(JSON.stringify(primedAuthUser.user), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  const isAuthEndpoint = /\/auth\/v1\//.test(urlStr);
  if (isAuthEndpoint && !init?.signal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return fetch(input, { ...init, signal: AbortSignal.timeout(12000) });
  }

  return fetch(input, init);
};

// In-process serialized lock queue so suspended background tabs can never deadlock login on navigator.locks
const processLockQueues = new Map<string, Promise<any>>();
const runProcessLock = async <R>(name: string, fn: () => Promise<R>): Promise<R> => {
  const prev = processLockQueues.get(name) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  processLockQueues.set(name, next);
  try {
    return await next;
  } finally {
    if (processLockQueues.get(name) === next) {
      processLockQueues.delete(name);
    }
  }
};

// Create a dummy client if not configured to prevent crashes during module initialization
export const supabase = isSupabaseConfigured 
  ? createClient(supabaseUrl, supabaseAnonKey, {
      global: { fetch: supabaseFetch },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        lock: async <R>(name: string, _acquireTimeout: number, fn: () => Promise<R>): Promise<R> => {
          return runProcessLock(name, fn);
        },
      },
    })
  : {
      auth: {
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
        getSession: async () => ({ data: { session: null }, error: null }),
        getUser: async () => ({ data: { user: null }, error: null }),
        signInWithPassword: async () => ({ data: { user: null, session: null }, error: new Error('Supabase not configured') }),
        signUp: async () => ({ data: { user: null, session: null }, error: new Error('Supabase not configured') }),
        signOut: async () => ({ error: null }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: null }), single: async () => ({ data: null, error: null }) }),
          order: () => ({ limit: async () => ({ data: [], error: null }) }),
        }),
        insert: async () => ({ data: null, error: new Error('Supabase not configured') }),
        update: async () => ({ data: null, error: new Error('Supabase not configured') }),
        upsert: async () => ({ data: null, error: new Error('Supabase not configured') }),
        delete: async () => ({ data: null, error: new Error('Supabase not configured') }),
      }),
      channel: () => ({ on: () => ({ subscribe: () => {} }) }),
      removeChannel: () => {},
    } as any;
