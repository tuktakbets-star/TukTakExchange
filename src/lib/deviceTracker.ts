import { emitDeviceControlSignal } from './liveBus';

const DEVICE_ID_KEY = 'tuktak_device_id_v1';
const SESSION_ID_KEY = 'tuktak_session_id_v1';

export type TrackedDeviceStatus = 'active' | 'logged_out' | 'blocked';

export interface TrackedDeviceRecord {
  deviceId: string;
  sessionId: string;
  label: string;
  browser: string;
  os: string;
  isMobile: boolean;
  isStandalone: boolean;
  ip: string;
  firstLoginAt: string;
  lastActiveAt: string;
  status: TrackedDeviceStatus;
  loggedOutAt?: string;
  blockedAt?: string;
  isCurrent?: boolean;
}

export interface ClientDeviceInfo {
  deviceId: string;
  sessionId: string;
  browser: string;
  os: string;
  isMobile: boolean;
  isStandalone: boolean;
  label: string;
}

function generateId(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    }
  } catch {}
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'dev_ssr';
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const created = generateId('dev');
    localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return generateId('dev');
  }
}

export function getOrCreateSessionId(): string {
  if (typeof window === 'undefined') return 'sess_ssr';
  try {
    const existingSess = sessionStorage.getItem('sessionId');
    if (existingSess && existingSess.length >= 6) {
      localStorage.setItem(SESSION_ID_KEY, existingSess);
      return existingSess;
    }
    const existingLocal = localStorage.getItem(SESSION_ID_KEY);
    if (existingLocal && existingLocal.length >= 6) {
      sessionStorage.setItem('sessionId', existingLocal);
      return existingLocal;
    }
    const created = generateId('sess');
    sessionStorage.setItem('sessionId', created);
    localStorage.setItem(SESSION_ID_KEY, created);
    return created;
  } catch {
    return generateId('sess');
  }
}

export function rotateSessionId(): string {
  const created = generateId('sess');
  try {
    sessionStorage.setItem('sessionId', created);
    localStorage.setItem(SESSION_ID_KEY, created);
  } catch {}
  return created;
}

export function parseDeviceFromUA(uaRaw?: string, platformRaw?: string, isStandalone = false) {
  const ua = String(uaRaw || '');
  const platform = String(platformRaw || '');

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Windows/i.test(ua) || /Win/i.test(platform)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua) || /Mac/i.test(platform)) os = 'macOS';
  else if (/Linux/i.test(ua) || /Linux/i.test(platform)) os = 'Linux';
  else if (platform) os = platform;

  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const label = isStandalone ? `${browser} • ${os} App` : `${browser} • ${os}`;

  return { browser, os, isMobile, isStandalone, label };
}

export function detectClientDeviceInfo(): ClientDeviceInfo {
  const deviceId = getOrCreateDeviceId();
  const sessionId = getOrCreateSessionId();
  if (typeof navigator === 'undefined') {
    return {
      deviceId,
      sessionId,
      browser: 'Browser',
      os: 'Device',
      isMobile: false,
      isStandalone: false,
      label: 'Current Device',
    };
  }
  let isStandalone = false;
  try {
    isStandalone =
      Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
      Boolean((navigator as any).standalone);
  } catch {}
  const parsed = parseDeviceFromUA(navigator.userAgent, navigator.platform, isStandalone);
  return { deviceId, sessionId, ...parsed };
}

export function formatRelativeDeviceTime(iso?: string, isActive = true): string {
  if (!iso) return isActive ? 'এখন সক্রিয়' : 'এইমাত্র';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return isActive ? 'এখন সক্রিয়' : 'এইমাত্র';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 90) return isActive ? 'এখন সক্রিয়' : 'এইমাত্র';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} মিনিট আগে`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} ঘণ্টা আগে`;
  return date.toLocaleString('bn-BD', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDeviceStatusSubtitle(device: TrackedDeviceRecord): string {
  if (device.status === 'blocked') {
    return `ব্লকড • ${formatRelativeDeviceTime(device.blockedAt || device.lastActiveAt, false)}`;
  }
  if (device.status === 'logged_out') {
    return `লগআউট • ${formatRelativeDeviceTime(device.loggedOutAt || device.lastActiveAt, false)}`;
  }
  return formatRelativeDeviceTime(device.lastActiveAt, true);
}

export interface DeviceApiResponse {
  ok: boolean;
  code?: string;
  error?: string;
  sessionToken?: string;
  device?: TrackedDeviceRecord;
  devices?: TrackedDeviceRecord[];
}

async function postDeviceApi(
  payload: Record<string, any>,
  headers: Record<string, string> = {}
): Promise<{ status: number; data: DeviceApiResponse }> {
  try {
    const res = await fetch('/api/devices', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        ...headers,
      },
      body: JSON.stringify(payload),
      ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? { signal: AbortSignal.timeout(8000) }
        : {}),
    });
    const data = (await res.json().catch(() => ({ ok: false, error: 'Invalid response' }))) as DeviceApiResponse;
    return { status: res.status, data };
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      status: 0,
      data: { ok: false, error: isTimeout ? 'Request timeout' : err?.message || 'Network error' },
    };
  }
}

// --- User Panel Helpers (Supabase Bearer Auth) ---
export async function registerUserDevice(accessToken: string) {
  const info = detectClientDeviceInfo();
  return postDeviceApi(
    {
      scope: 'user',
      action: 'register',
      ...info,
    },
    { Authorization: `Bearer ${accessToken}` }
  );
}

export async function heartbeatUserDevice(accessToken: string) {
  const info = detectClientDeviceInfo();
  return postDeviceApi(
    {
      scope: 'user',
      action: 'heartbeat',
      deviceId: info.deviceId,
      sessionId: info.sessionId,
    },
    { Authorization: `Bearer ${accessToken}` }
  );
}

export async function listUserDevices(accessToken: string) {
  const info = detectClientDeviceInfo();
  return postDeviceApi(
    {
      scope: 'user',
      action: 'list',
      deviceId: info.deviceId,
    },
    { Authorization: `Bearer ${accessToken}` }
  );
}

export async function manageUserDevice(
  accessToken: string,
  action: 'logout' | 'logout_others' | 'logout_all' | 'block' | 'unblock' | 'remove',
  targetDeviceId?: string,
  ownerId?: string
) {
  const info = detectClientDeviceInfo();
  const res = await postDeviceApi(
    {
      scope: 'user',
      action,
      deviceId: info.deviceId,
      targetDeviceId,
    },
    { Authorization: `Bearer ${accessToken}` }
  );
  if (
    res.data?.ok &&
    ownerId &&
    (action === 'logout' || action === 'logout_others' || action === 'logout_all' || action === 'block')
  ) {
    emitDeviceControlSignal({
      scope: 'user',
      ownerId,
      action,
      targetDeviceId,
      actorDeviceId: info.deviceId,
    });
  }
  return res;
}

// --- Operator Panel Helpers (Server-verified Operator Session Token) ---
export async function registerOperatorDevice(username: string, password: string) {
  const info = detectClientDeviceInfo();
  return postDeviceApi({
    scope: 'operator',
    action: 'register',
    username,
    password,
    ...info,
  });
}

function buildOperatorHeaders(operatorId: string | number, sessionToken: string, deviceId: string) {
  return {
    'X-Operator-Id': String(operatorId),
    'X-Operator-Session': sessionToken,
    'X-Device-Id': deviceId,
  };
}

export async function heartbeatOperatorDevice(operatorId: string | number, sessionToken: string) {
  const info = detectClientDeviceInfo();
  return postDeviceApi(
    {
      scope: 'operator',
      action: 'heartbeat',
      deviceId: info.deviceId,
      sessionId: info.sessionId,
    },
    buildOperatorHeaders(operatorId, sessionToken, info.deviceId)
  );
}

export async function listOperatorDevices(operatorId: string | number, sessionToken: string) {
  const info = detectClientDeviceInfo();
  return postDeviceApi(
    {
      scope: 'operator',
      action: 'list',
      deviceId: info.deviceId,
    },
    buildOperatorHeaders(operatorId, sessionToken, info.deviceId)
  );
}

export async function manageOperatorDevice(
  operatorId: string | number,
  sessionToken: string,
  action: 'logout' | 'logout_others' | 'logout_all' | 'block' | 'unblock' | 'remove',
  targetDeviceId?: string
) {
  const info = detectClientDeviceInfo();
  const res = await postDeviceApi(
    {
      scope: 'operator',
      action,
      deviceId: info.deviceId,
      targetDeviceId,
    },
    buildOperatorHeaders(operatorId, sessionToken, info.deviceId)
  );
  if (
    res.data?.ok &&
    (action === 'logout' || action === 'logout_others' || action === 'logout_all' || action === 'block')
  ) {
    emitDeviceControlSignal({
      scope: 'operator',
      ownerId: String(operatorId),
      action,
      targetDeviceId,
      actorDeviceId: info.deviceId,
    });
  }
  return res;
}
