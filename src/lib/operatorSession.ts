// Keeps operator_session synchronized across both localStorage (survives standalone app restarts) and sessionStorage

const KEY = 'operator_session';

export interface StoredOperatorSession {
  id?: string | number;
  username?: string;
  fullName?: string;
  role?: string;
  allowedServices?: string[];
  sessionToken?: string;
  at?: number;
}

export function hydrateOperatorSession(): StoredOperatorSession | null {
  try {
    const sessRaw = sessionStorage.getItem(KEY);
    if (sessRaw && sessRaw !== '{}' && sessRaw !== 'null') {
      const parsed = JSON.parse(sessRaw);
      if (parsed?.id) {
        localStorage.setItem(KEY, sessRaw);
        return parsed;
      }
    }
    const localRaw = localStorage.getItem(KEY);
    if (localRaw && localRaw !== '{}' && localRaw !== 'null') {
      const parsed = JSON.parse(localRaw);
      if (parsed?.id) {
        sessionStorage.setItem(KEY, localRaw);
        return parsed;
      }
    }
  } catch {}
  return null;
}

export function saveOperatorSession(session: StoredOperatorSession) {
  const json = JSON.stringify(session);
  try {
    sessionStorage.setItem(KEY, json);
  } catch {}
  try {
    localStorage.setItem(KEY, json);
  } catch {}
}

export function clearOperatorSession() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
