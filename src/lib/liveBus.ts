import { supabase } from './supabase';

export interface DeviceControlSignal {
  scope: 'user' | 'operator';
  ownerId: string;
  action: 'logout' | 'logout_others' | 'logout_all' | 'block';
  targetDeviceId?: string;
  actorDeviceId: string;
  ts: number;
}

const LIVE_TABLES = new Set([
  'messages',
  'chats',
  'transactions',
  'notifications',
  'sub_admins',
  'users',
  'kyc_submissions',
  'login_requests',
  'admin_settings',
  'wallets',
]);

type VoidFn = () => void;
type DeviceSignalHandler = (signal: DeviceControlSignal) => void;

const tableListeners = new Map<string, Set<VoidFn>>();
const deviceListeners = new Set<DeviceSignalHandler>();

let sharedChannel: any = null;
let channelReady = false;

function notifyLocalTable(table: string) {
  const set = tableListeners.get(table);
  if (!set || set.size === 0) return;
  set.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

function notifyLocalDevice(signal: DeviceControlSignal) {
  deviceListeners.forEach((fn) => {
    try {
      fn(signal);
    } catch {}
  });
}

function ensureChannel() {
  if (typeof window === 'undefined') return null;
  if (sharedChannel) return sharedChannel;
  try {
    sharedChannel = (supabase as any)
      .channel('tuktak_live_bus_v1', {
        config: {
          broadcast: { self: false, ack: false },
        },
      })
      .on('broadcast', { event: 'table_changed' }, (msg: any) => {
        const table = String(msg?.payload?.table || '');
        if (table) notifyLocalTable(table);
      })
      .on('broadcast', { event: 'device_ctrl' }, (msg: any) => {
        const signal = msg?.payload as DeviceControlSignal | undefined;
        if (signal?.scope && signal?.ownerId && signal?.action) {
          notifyLocalDevice(signal);
        }
      })
      .subscribe((status: string) => {
        channelReady = status === 'SUBSCRIBED';
      });
  } catch {
    sharedChannel = null;
  }
  return sharedChannel;
}

export function emitTableChanged(table: string) {
  if (!table || !LIVE_TABLES.has(table)) return;
  // 0ms same-tab update
  notifyLocalTable(table);

  // Instant cross-device broadcast (~100ms, zero DB publication required)
  const ch = ensureChannel();
  if (ch && channelReady) {
    try {
      void ch.send({
        type: 'broadcast',
        event: 'table_changed',
        payload: { table, ts: Date.now() },
      });
    } catch {}
  } else if (ch) {
    // Channel still connecting; fire shortly after handshake
    setTimeout(() => {
      try {
        void ch.send({
          type: 'broadcast',
          event: 'table_changed',
          payload: { table, ts: Date.now() },
        });
      } catch {}
    }, 350);
  }
}

export function onTableChanged(table: string, handler: VoidFn): VoidFn {
  ensureChannel();
  let set = tableListeners.get(table);
  if (!set) {
    set = new Set();
    tableListeners.set(table, set);
  }
  set.add(handler);
  return () => {
    const current = tableListeners.get(table);
    if (!current) return;
    current.delete(handler);
    if (current.size === 0) tableListeners.delete(table);
  };
}

export function emitDeviceControlSignal(signal: Omit<DeviceControlSignal, 'ts'>) {
  const payload: DeviceControlSignal = { ...signal, ts: Date.now() };
  const ch = ensureChannel();
  if (ch && channelReady) {
    try {
      void ch.send({
        type: 'broadcast',
        event: 'device_ctrl',
        payload,
      });
    } catch {}
  } else if (ch) {
    setTimeout(() => {
      try {
        void ch.send({
          type: 'broadcast',
          event: 'device_ctrl',
          payload,
        });
      } catch {}
    }, 350);
  }
}

export function onDeviceControlSignal(handler: DeviceSignalHandler): VoidFn {
  ensureChannel();
  deviceListeners.add(handler);
  return () => {
    deviceListeners.delete(handler);
  };
}
