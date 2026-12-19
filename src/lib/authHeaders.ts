import { supabase } from './supabase';

function readStoredAccessToken(): { token: string | null; isFresh: boolean } {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const sessionObj = parsed?.currentSession || parsed;
        const token = sessionObj?.access_token;
        const expiresAt = Number(sessionObj?.expires_at || 0);
        if (typeof token === 'string' && token.length > 20) {
          const isFresh = expiresAt === 0 || expiresAt * 1000 > Date.now() + 30_000;
          return { token, isFresh };
        }
      }
    }
  } catch {}
  return { token: null, isFresh: false };
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

export async function getFreshSupabaseAccessToken(): Promise<string | null> {
  // Fast zero-lock path: use cached valid JWT immediately
  const stored = readStoredAccessToken();
  if (stored.token && stored.isFresh) {
    return stored.token;
  }

  try {
    const sessRes = await withTimeout(supabase.auth.getSession(), 1800, null as any);
    const session = sessRes?.data?.session;

    if (session?.access_token) {
      const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0;
      if (expiresAtMs === 0 || expiresAtMs > Date.now() + 30_000) {
        return session.access_token;
      }
    }

    const refreshed = await withTimeout(supabase.auth.refreshSession(), 2500, null as any);
    if (refreshed?.data?.session?.access_token) {
      return refreshed.data.session.access_token;
    }

    if (session?.access_token) {
      return session.access_token;
    }
  } catch {}

  return stored.token;
}

export async function getFreshAuthHeaders(
  extra?: Record<string, string>,
  preloadedToken?: string | null
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extra || {}),
  };
  const token = preloadedToken !== undefined ? preloadedToken : await getFreshSupabaseAccessToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}
