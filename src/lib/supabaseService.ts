import { supabase } from './supabase';
import { toast } from 'sonner';
import { computeCountryBdtProfitSplit, convertViaUsd, CountryBdtRateRule, DEFAULT_USD_RATES, isAllCountriesValue, normalizeCountryIdentity, roundByCurrency } from './currencyConfig';
import { emitTableChanged, onTableChanged } from './liveBus';

export { supabase };

export const OPERATOR_MAX_MINUS_BALANCE_TC = -500;

export interface OperatorExchangePaymentRequest {
  txId: string;
  orderType: string;
  operatorId: string;
  operatorUsername: string;
  operatorName?: string;
  userUid: string;
  userName?: string;
  amount: number;
  currency: string;
  usdAmount: number;
  targetAmount?: number;
  targetCurrency?: string;
  receiverInfo?: any;
  method?: string;
  country?: string;
  note?: string;
  status: 'requested' | 'paid' | 'rejected';
  adminProofUrl?: string;
  adminNote?: string;
  requestedAt: string;
  paidAt?: string;
  rejectedAt?: string;
  rejectedReason?: string;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

// Helpers to mimic Firestore constraints
export const where = (column: string, operator: string, value: any) => ({ type: 'where', column, operator, value });
export const orderBy = (column: string, direction: 'asc' | 'desc' = 'asc') => ({ type: 'orderBy', column, direction });
export const limit = (count: number) => ({ type: 'limit', count });
export const select = (columns: string) => ({ type: 'select', columns });
// Helper for Firebase compatibility
const wrapData = (data: any) => {
  if (!data) return data;
  const wrapped = { ...data };
  // Add toDate to timestamp strings if they look like dates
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

export const serverTimestamp = () => new Date().toISOString();

// Utility to convert object keys
const camelToSnake = (obj: any): any => {
  if (Array.isArray(obj)) return obj.map(camelToSnake);
  if (obj !== null && typeof obj === 'object' && !(obj instanceof Date)) {
    return Object.keys(obj).reduce((acc: any, key) => {
      // Special cases for common fields to avoid weird conversions like photo_u_r_l (from photoURL)
      let snakeKey: string;
      if (key === 'photoUrl' || key === 'photoURL') {
        snakeKey = 'photo_url';
      } else if (key === 'phoneNumber') {
        snakeKey = 'phone_number';
      } else if (key === 'accountNumber') {
        snakeKey = 'account_number';
      } else if (key === 'kycStatus') {
        snakeKey = 'kyc_status';
      } else if (key === 'displayName') {
        snakeKey = 'display_name';
      } else if (key === 'fullName') {
        snakeKey = 'full_name';
      } else if (key === 'passportNumber') {
        snakeKey = 'passport_number';
      } else if (key === 'referralCode') {
        snakeKey = 'referral_code';
      } else if (key === 'passportImage') {
        snakeKey = 'passport_image';
      } else if (key === 'selfieImage') {
        snakeKey = 'selfie_image';
      } else if (key === 'kycData') {
        snakeKey = 'kyc_data';
      } else if (key === 'effectiveDate') {
        snakeKey = 'effective_date';
      } else if (key === 'tieredRates') {
        snakeKey = 'tiered_rates';
      } else if (key === 'accountTypes') {
        snakeKey = 'account_types';
      } else {
        snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      }
      if (obj[key] === undefined) return acc;
      acc[snakeKey] = camelToSnake(obj[key]);
      return acc;
    }, {});
  }
  return obj;
};

const snakeToCamel = (obj: any): any => {
  if (Array.isArray(obj)) return obj.map(snakeToCamel);
  if (obj !== null && typeof obj === 'object' && !(obj instanceof Date)) {
    return Object.keys(obj).reduce((acc: any, key) => {
      // Manual overrides for snake to camel
      let camelKey: string;
      if (key === 'photo_url') {
        camelKey = 'photoURL';
      } else if (key === 'phone_number') {
        camelKey = 'phoneNumber';
      } else if (key === 'account_number') {
        camelKey = 'accountNumber';
      } else if (key === 'kyc_status') {
        camelKey = 'kycStatus';
      } else if (key === 'display_name') {
        camelKey = 'displayName';
      } else if (key === 'full_name') {
        camelKey = 'fullName';
      } else if (key === 'passport_number') {
        camelKey = 'passportNumber';
      } else if (key === 'referral_code') {
        camelKey = 'referralCode';
      } else if (key === 'effective_date') {
        camelKey = 'effectiveDate';
      } else if (key === 'tiered_rates') {
        camelKey = 'tieredRates';
      } else if (key === 'account_types') {
        camelKey = 'accountTypes';
      } else {
        camelKey = key.replace(/(_\w)/g, m => m[1].toUpperCase());
      }
      acc[camelKey] = snakeToCamel(obj[key]);
      return acc;
    }, {});
  }
  return obj;
};

const missingTables = new Set<string>();
const missingColumnsByTable = new Map<string, Set<string>>();
const inFlightCollections = new Map<string, Promise<any[]>>();
const collectionCache = new Map<string, { data: any[]; timestamp: number }>();
const COLLECTION_CACHE_TTL_MS = 6000;

const isTableMissingError = (error: any): boolean => {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    (msg.includes('could not find the table') && msg.includes('schema cache')) ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
};

const extractMissingColumn = (error: any): string | null => {
  if (!error) return null;
  const code = String(error.code || '');
  const msg = String(error.message || '');
  if (code === 'PGRST204' || msg.includes('schema cache')) {
    const match = msg.match(/Could not find the '([^']+)' column/i);
    if (match?.[1]) return match[1];
  }
  const pgMatch = msg.match(/column "?([a-zA-Z0-9_]+)"? of relation/i);
  return pgMatch?.[1] || null;
};

const isStatementTimeoutError = (error: any): boolean => {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === '57014' || msg.includes('statement timeout');
};

const isNetworkFetchError = (error: any): boolean => {
  if (!error) return false;
  const msg = String(error.message || error.details || '').toLowerCase();
  return msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('load failed');
};

const getClientAuthHeaders = async (): Promise<Record<string, string>> => {
  const headers: Record<string, string> = {};
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (sess?.session?.access_token) {
      headers['Authorization'] = `Bearer ${sess.session.access_token}`;
    }
  } catch {}
  try {
    const rawOp = sessionStorage.getItem('operator_session') || localStorage.getItem('operator_session');
    if (rawOp) {
      const parsed = JSON.parse(rawOp);
      if (parsed?.id && parsed?.username) {
        headers['X-Operator-Id'] = String(parsed.id);
        headers['X-Operator-Username'] = String(parsed.username);
      }
    }
  } catch {}
  return headers;
};

const invalidateCollectionCache = (table: string) => {
  for (const key of collectionCache.keys()) {
    if (key.startsWith(`${table}:`)) {
      collectionCache.delete(key);
    }
  }
};

const stripKnownMissingColumns = (table: string, payload: Record<string, any>) => {
  const missingCols = missingColumnsByTable.get(table);
  if (!missingCols || missingCols.size === 0) return payload;
  const copy = { ...payload };
  missingCols.forEach((col) => {
    delete copy[col];
  });
  return copy;
};

const isGatewayOrTimeoutError = (error: any): boolean => {
  if (!error) return false;
  const msg = String(error.message || error.details || '').toLowerCase();
  const status = Number(error.status || error.statusCode || 0);
  return (
    status === 520 ||
    status === 521 ||
    status === 522 ||
    status === 524 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('error 522') ||
    msg.includes('errorcode_522') ||
    msg.includes('cf-error') ||
    msg.includes('cloudflare') ||
    msg.includes('<!doctype html') ||
    msg.includes('connection timed out') ||
    msg.includes('gateway time-out')
  );
};

async function runWithNetworkRetry<T = any>(fn: () => Promise<T>, retries = 1): Promise<T> {
  let lastResult: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const result: any = await fn();
      if (
        result &&
        result.error &&
        isNetworkFetchError(result.error) &&
        !isGatewayOrTimeoutError(result.error) &&
        attempt < retries
      ) {
        lastResult = result;
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      return result;
    } catch (err: any) {
      if (isNetworkFetchError(err) && !isGatewayOrTimeoutError(err) && attempt < retries) {
        lastResult = { data: null, error: err };
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  return lastResult;
}

export const supabaseService = {
  client: supabase,
  isTableMissing(path: string): boolean {
    const { table } = this.resolvePath(path);
    return missingTables.has(table);
  },
  // Simple path to table mapper
  // "chats/123/messages" -> { table: "chats_messages", filter: "chatId=eq.123" }
  resolvePath(path: string) {
    const parts = path.split('/').filter(Boolean);
    let table = path;
    let parentFilter: { column: string; value: string } | null = null;
    let pkName = 'id';

    if (parts.length === 3) {
      const parentTable = parts[0];
      const parentId = parts[1];
      const subCollection = parts[2];
      
      if (subCollection === 'messages' && parentTable === 'chats') {
        table = 'chat_messages';
        parentFilter = { column: 'chat_id', value: parentId };
      } else if (subCollection === 'dispute_messages' && parentTable === 'transactions') {
        table = 'dispute_messages';
        parentFilter = { column: 'tx_id', value: parentId };
      } else {
        table = `${parentTable.slice(0, -1)}_${subCollection}`;
        parentFilter = { column: `${parentTable.slice(0, -1)}_id`, value: parentId };
      }
    }

    // Manual overrides for standard collections used in the app
    const overrides: Record<string, string> = {
      'chat_messages': 'chat_messages',
      'dis_messages': 'dispute_messages',
      'transactions': 'transactions',
      'notifications': 'notifications',
      'wallets': 'wallets',
      'users': 'users',
      'kyc_requests': 'kyc_requests',
      'kycSubmissions': 'kyc_submissions',
      'sub_admin_login_attempts': 'sub_admin_login_attempts',
      'rates': 'rates',
      'exchange_rates': 'rates',
      'all_rates': 'rates',
      'admin_settings': 'admin_settings',
      'adminSettings': 'admin_settings'
    };

    if (overrides[table]) {
      table = overrides[table];
    } else if (!table.includes('_') && table !== 'chats' && table !== 'rates' && table !== 'users') {
      // Auto snake_case if not already handled
      table = table.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
    }

    // Set primary key name
    if (table === 'users') {
      pkName = 'uid';
    } else if (table === 'sub_admin_login_attempts') {
      pkName = 'username';
    }

    return { table, parentFilter, pkName };
  },

  async getDocument(path: string, id: string) {
    try {
      const { table, pkName } = this.resolvePath(path);
      if (missingTables.has(table)) {
        return { data: null, error: null };
      }
      const { data, error } = await runWithNetworkRetry(() =>
        (supabase as any)
          .from(table)
          .select('*')
          .eq(pkName, id)
          .maybeSingle()
      );
      
      if (error) {
        if (isTableMissingError(error)) {
          missingTables.add(table);
          return { data: null, error: null };
        }
        throw error;
      }
      const camelled = snakeToCamel(data);
      return { data: Array.isArray(camelled) ? camelled.map(wrapData) : wrapData(camelled), error: null };
    } catch (error: any) {
      if (isGatewayOrTimeoutError(error)) {
        console.warn(`[Supabase] Server busy/timeout on ${path}/${id} (522/5xx).`);
      } else if (!isNetworkFetchError(error)) {
        console.warn(`Supabase Warning [GET] ${path}/${id}:`, String(error?.message || error).slice(0, 180));
      }
      return { data: null, error };
    }
  },

  async getUserProfileSummary(uid: string) {
    try {
      if (missingTables.has('users')) {
        return { data: null, error: null };
      }

      const cacheKey = '__users_summary_cols__';
      const cachedCols: string[] | null = (this as any)[cacheKey] || null;
      let cols = cachedCols
        ? [...cachedCols]
        : [
            'uid',
            'email',
            'display_name',
            'full_name',
            'photo_url',
            'phone_number',
            'account_number',
            'role',
            'status',
            'kyc_status',
            'created_at',
            'current_session_id',
            'session_status',
            'last_active_at',
            'payment_methods',
            'kyc_country_code:kyc_data->>countryCode',
            'kyc_country_code_alt:kyc_data->>country_code',
            'kyc_country:kyc_data->>country',
            'kyc_currency:kyc_data->>currency',
            'kyc_nationality_currency:kyc_data->>nationalityCurrency',
            'kyc_nationality_currency_alt:kyc_data->>nationality_currency',
          ];

      for (let attempt = 0; attempt < 8; attempt++) {
        const { data, error } = await runWithNetworkRetry(() =>
          (supabase as any)
            .from('users')
            .select(cols.join(','))
            .eq('uid', uid)
            .maybeSingle()
        );

        if (!error) {
          (this as any)[cacheKey] = cols;
          if (!data) return { data: null, error: null };

          const countryCode = data.country_code || data.kyc_country_code || data.kyc_country_code_alt || undefined;
          const country = data.country || data.kyc_country || undefined;
          const currency = data.currency || data.kyc_currency || undefined;
          const nationalityCurrency = data.kyc_nationality_currency || data.kyc_nationality_currency_alt || undefined;

          const base = wrapData(snakeToCamel(data));
          const merged = {
            ...base,
            ...(countryCode ? { countryCode, country_code: countryCode } : {}),
            ...(country ? { country } : {}),
            ...(currency ? { currency } : {}),
            ...(nationalityCurrency ? { nationalityCurrency } : {}),
            ...(countryCode || country || currency || nationalityCurrency
              ? {
                  kycData: {
                    ...(countryCode ? { countryCode } : {}),
                    ...(country ? { country } : {}),
                    ...(currency ? { currency } : {}),
                    ...(nationalityCurrency ? { nationalityCurrency } : {}),
                  },
                }
              : {}),
          };
          return { data: merged, error: null };
        }

        if (isTableMissingError(error)) {
          missingTables.add('users');
          return { data: null, error: null };
        }

        const msg = String(error.message || '');
        const colMatch =
          msg.match(/column\s+(?:users\.)?"?([a-zA-Z0-9_]+)"?\s+does not exist/i) ||
          msg.match(/Could not find the '([^']+)' column/i);
        if (colMatch?.[1]) {
          const badCol = colMatch[1];
          if (badCol === 'kyc_data') {
            cols = cols.filter((c) => !c.includes('kyc_data'));
          } else {
            cols = cols.filter((c) => c !== badCol && !c.startsWith(`${badCol}:`));
          }
          continue;
        }

        throw error;
      }

      return { data: null, error: new Error('Unable to resolve user summary columns') };
    } catch (error: any) {
      if (!isNetworkFetchError(error)) {
        console.warn(`Supabase Warning [GET_SUMMARY] users/${uid}:`, error?.message || error);
      }
      return { data: null, error };
    }
  },

  async setDocument(path: string, id: string, data: any) {
    try {
      const { table, parentFilter, pkName } = this.resolvePath(path);
      if (missingTables.has(table)) return false;

      let payload = { ...camelToSnake(data) };
      payload[pkName] = id;
      if (parentFilter) {
        payload[parentFilter.column] = parentFilter.value;
      }
      payload = stripKnownMissingColumns(table, payload);

      let lastError: any = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const { error } = await runWithNetworkRetry(() =>
          (supabase as any)
            .from(table)
            .upsert(payload, { onConflict: pkName })
        );
        if (!error) {
          invalidateCollectionCache(table);
          emitTableChanged(table);
          return true;
        }
        if (isTableMissingError(error)) {
          missingTables.add(table);
          return false;
        }
        const missingCol = extractMissingColumn(error);
        if (missingCol && missingCol in payload) {
          if (!missingColumnsByTable.has(table)) missingColumnsByTable.set(table, new Set());
          missingColumnsByTable.get(table)!.add(missingCol);
          delete payload[missingCol];
          lastError = error;
          continue;
        }
        lastError = error;
        break;
      }
      if (lastError) throw lastError;
      return true;
    } catch (error) {
      console.error(`Supabase Error [SET] ${path}/${id}:`, error);
      return false;
    }
  },

  async updateDocument(path: string, id: string, data: any) {
    try {
      const { table, pkName } = this.resolvePath(path);
      if (missingTables.has(table)) {
        return { success: true, error: null };
      }
      
      // Transparently intercept and route writes to admin_settings table to the secure server API
      if (table === 'admin_settings') {
        const settingKey = data.key || 'global_settings';
        const settingValue = data.value !== undefined ? data.value : data;
        const authHeaders = await getClientAuthHeaders();
        const response = await fetch('/api/admin-settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            id: id,
            key: settingKey,
            value: settingValue
          })
        });

        if (response.status === 404 || response.status === 405) {
          const { error: directErr } = await (supabase as any)
            .from('admin_settings')
            .update({ value: settingValue, updated_at: new Date().toISOString() })
            .eq('id', id);
          if (directErr) throw directErr;
          invalidateCollectionCache(table);
          return { success: true, error: null };
        }

        if (!response.ok) {
          const text = await response.text();
          throw new Error(`Server admin settings sync failed: ${text}`);
        }

        const resJson = await response.json();
        if (!resJson.success) {
          throw new Error(resJson.error || 'Server rejected settings update');
        }

        invalidateCollectionCache(table);
        emitTableChanged(table);
        return { success: true, error: null };
      }

      let payload = stripKnownMissingColumns(table, camelToSnake(data));
      let lastError: any = null;

      for (let attempt = 0; attempt < 6; attempt++) {
        if (Object.keys(payload).length === 0) {
          return { success: true, error: null };
        }

        const { error } = await runWithNetworkRetry(() =>
          (supabase as any)
            .from(table)
            .update(payload)
            .eq(pkName, id)
        );

        if (!error) {
          invalidateCollectionCache(table);
          emitTableChanged(table);
          return { success: true, error: null };
        }

        if (isTableMissingError(error)) {
          missingTables.add(table);
          return { success: true, error: null };
        }

        const missingCol = extractMissingColumn(error);
        if (missingCol && missingCol in payload) {
          if (!missingColumnsByTable.has(table)) missingColumnsByTable.set(table, new Set());
          missingColumnsByTable.get(table)!.add(missingCol);
          delete payload[missingCol];
          lastError = error;
          continue;
        }

        lastError = error;
        break;
      }

      if (lastError) {
        if (isNetworkFetchError(lastError)) {
          console.warn(`Supabase Network Warning [UPDATE] ${path}/${id}:`, lastError?.message || lastError);
          return { success: false, error: lastError };
        }
        console.error(`Supabase Error [UPDATE] ${path}/${id}:`, lastError);
        if (lastError.code === '42501') {
          toast.error(`Permission denied on "${table}". Check your RLS policies.`);
        } else if (lastError.message?.includes('payload too large')) {
          toast.error('Data too large. Try uploading a smaller image.');
        } else {
          toast.error(`Database error: ${lastError.message}`);
        }
        return { success: false, error: lastError };
      }

      return { success: true, error: null };
    } catch (error: any) {
      if (!isNetworkFetchError(error)) {
        console.error(`Supabase Error [UPDATE] ${path}/${id}:`, error);
        toast.error(`Unexpected update error: ${error.message || 'Unknown error'}`);
      }
      return { success: false, error };
    }
  },

  async addDocument(path: string, data: any) {
    try {
      const { table, parentFilter, pkName } = this.resolvePath(path);
      if (missingTables.has(table)) return null;

      // Transparently intercept and route writes to admin_settings table to the secure server API
      if (table === 'admin_settings') {
        const settingKey = data.key || 'global_settings';
        const settingValue = data.value !== undefined ? data.value : data;
        const authHeaders = await getClientAuthHeaders();
        const response = await fetch('/api/admin-settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            key: settingKey,
            value: settingValue
          })
        });

        if (response.status === 404 || response.status === 405) {
          const { data: inserted, error: directErr } = await (supabase as any)
            .from('admin_settings')
            .insert({ key: settingKey, value: settingValue, updated_at: new Date().toISOString() })
            .select('id')
            .maybeSingle();
          if (directErr) throw directErr;
          invalidateCollectionCache(table);
          return inserted?.id || 'admin_settings_success';
        }

        if (!response.ok) {
          const text = await response.text();
          throw new Error(`Server admin settings insert sync failed: ${text}`);
        }

        const resJson = await response.json();
        if (!resJson.success) {
          throw new Error(resJson.error || 'Server rejected settings creation');
        }

        invalidateCollectionCache(table);
        emitTableChanged(table);
        return resJson.data?.id || 'admin_settings_success';
      }

      let payload = { ...camelToSnake(data) };
      if (parentFilter) {
        payload[parentFilter.column] = parentFilter.value;
      }
      payload = stripKnownMissingColumns(table, payload);

      let result: any = null;
      let error: any = null;

      for (let attempt = 0; attempt < 5; attempt++) {
        const res = await runWithNetworkRetry(() =>
          (supabase as any)
            .from(table)
            .insert(payload)
            .select(pkName)
        );
        result = res.data;
        error = res.error;
        if (!error) break;

        if (isTableMissingError(error)) {
          missingTables.add(table);
          return null;
        }
        const missingCol = extractMissingColumn(error);
        if (missingCol && missingCol in payload) {
          if (!missingColumnsByTable.has(table)) missingColumnsByTable.set(table, new Set());
          missingColumnsByTable.get(table)!.add(missingCol);
          delete payload[missingCol];
          continue;
        }
        break;
      }
      
      if (error) {
        console.error(`[Supabase] Insert Error [${table}]:`, error);
        if (error.code === '42P01') {
          toast.error(`Database table "${table}" not found. Please run the SQL setup script.`);
        } else if (error.code === '42501') {
          toast.error(`Permission denied on "${table}". Check your RLS policies.`);
        } else {
          toast.error(`Database error: ${error.message}`);
        }
        return null;
      }
      
      invalidateCollectionCache(table);
      emitTableChanged(table);
      if (!result || result.length === 0) {
        return null;
      }
      const createdId = result[0][pkName];

      // Auto-trigger Telegram group notifications (deduplicated server-side by eventType + ID)
      if (createdId) {
        if (table === 'transactions') {
          const txType = String(data?.type || '').toLowerCase();
          const txStatus = String(data?.status || 'pending').toLowerCase();
          const isOrderType = [
            'deposit',
            'add_money',
            'cash_in',
            'cashin',
            'cash_out',
            'send_money',
            'exchange',
            'withdraw',
            'recharge',
          ].includes(txType);
          const isInitialPending = ['pending', 'waiting_payment_info'].includes(txStatus);
          if (isOrderType && isInitialPending) {
            void this.sendTelegramNotification({ ...data, id: createdId, eventType: 'order' });
          }
        } else if (table === 'kyc_submissions' || table === 'kyc_requests') {
          void this.sendTelegramNotification({ ...data, id: createdId, eventType: 'kyc' });
        }
        // Normal user chat messages are handled by TukTak AI (supportAiHandler.ts),
        // which only alerts Telegram/Admin/Operator when human escalation is actually requested.
      }

      return createdId;
    } catch (error) {
      console.error(`[Supabase] Exception [CREATE] ${path}:`, error);
      return null;
    }
  },

  async deleteDocument(path: string, id: string) {
    try {
      const { table, pkName } = this.resolvePath(path);
      if (missingTables.has(table)) return;
      const { error } = await runWithNetworkRetry(() =>
        (supabase as any)
          .from(table)
          .delete()
          .eq(pkName, id)
      );
      
      if (error) {
        if (isTableMissingError(error)) {
          missingTables.add(table);
          return;
        }
        throw error;
      }
      invalidateCollectionCache(table);
      emitTableChanged(table);
    } catch (error) {
      console.error(`Supabase Error [DELETE] ${path}/${id}:`, error);
    }
  },

  async getCollection(path: string, constraints: any[] = [], bypassCache: boolean = false) {
    const { table, parentFilter } = this.resolvePath(path);
    if (missingTables.has(table)) return [];

    const cacheKey = `${table}:${parentFilter?.column || ''}:${parentFilter?.value || ''}:${JSON.stringify(constraints)}`;
    if (!bypassCache) {
      const cached = collectionCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < COLLECTION_CACHE_TTL_MS) {
        return cached.data;
      }
    }

    const existingPromise = inFlightCollections.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }

    const buildQuery = (overrideLimit?: number, rangeStart?: number, rangeEnd?: number) => {
      const selectConstraint = constraints.find((c: any) => c?.type === 'select');
      const selectColumns = selectConstraint?.columns || '*';
      let queryBuilder = ((supabase as any).from(table).select(selectColumns) as any);

      if (parentFilter) {
        queryBuilder = queryBuilder.eq(parentFilter.column, parentFilter.value);
      }

      let explicitLimit: number | undefined = undefined;
      constraints.forEach((c: any) => {
        if (!c) return;
        if (c.type === 'where') {
          const { column, operator, value } = c;
          const dbColumn = column.replace(/[A-Z]/g, (l: string) => `_${l.toLowerCase()}`);
          if (operator === '==' || operator === '===') queryBuilder = queryBuilder.eq(dbColumn, value);
          else if (operator === '!=') queryBuilder = queryBuilder.neq(dbColumn, value);
          else if (operator === '>') queryBuilder = queryBuilder.gt(dbColumn, value);
          else if (operator === '>=') queryBuilder = queryBuilder.gte(dbColumn, value);
          else if (operator === '<') queryBuilder = queryBuilder.lt(dbColumn, value);
          else if (operator === '<=') queryBuilder = queryBuilder.lte(dbColumn, value);
          else if (operator === 'in') queryBuilder = queryBuilder.in(dbColumn, value);
          else if (operator === 'array-contains') queryBuilder = queryBuilder.contains(dbColumn, [value]);
        } else if (c.type === 'orderBy') {
          const dbColumn = c.column.replace(/[A-Z]/g, (l: string) => `_${l.toLowerCase()}`);
          queryBuilder = queryBuilder.order(dbColumn, { ascending: c.direction === 'asc' });
        } else if (c.type === 'limit') {
          explicitLimit = c.count;
        }
      });

      if (rangeStart !== undefined && rangeEnd !== undefined) {
        queryBuilder = queryBuilder.range(rangeStart, rangeEnd);
      } else if (overrideLimit !== undefined) {
        queryBuilder = queryBuilder.limit(overrideLimit);
      } else if (explicitLimit !== undefined) {
        queryBuilder = queryBuilder.limit(explicitLimit);
      }

      return queryBuilder;
    };

    const fetchPromise = (async () => {
      try {
        const { data, error } = await runWithNetworkRetry(() => buildQuery());

        if (error) {
          if (isTableMissingError(error)) {
            missingTables.add(table);
            return [];
          }

          // Fallback chunked pagination on statement timeout (57014)
          if (isStatementTimeoutError(error)) {
            console.warn(`[Supabase] Statement timeout on ${table}, falling back to chunked range reads...`);
            const limitConstraint = constraints.find((c: any) => c?.type === 'limit');
            const maxRows = limitConstraint?.count || 200;
            const collected: any[] = [];
            let batchSize = 20;
            let offset = 0;

            while (offset < maxRows) {
              const end = Math.min(offset + batchSize - 1, maxRows - 1);
              const chunkRes = await runWithNetworkRetry(() => buildQuery(undefined, offset, end), 1);
              if (chunkRes.error) {
                if (isStatementTimeoutError(chunkRes.error) && batchSize > 1) {
                  batchSize = Math.max(1, Math.floor(batchSize / 2));
                  continue;
                }
                break;
              }
              const rows = chunkRes.data || [];
              collected.push(...rows);
              if (rows.length < batchSize) break;
              offset += rows.length;
            }

            const camelledFallback = (snakeToCamel(collected) || []).map(wrapData);
            collectionCache.set(cacheKey, { data: camelledFallback, timestamp: Date.now() });
            return camelledFallback;
          }

          throw error;
        }

        const camelled = (snakeToCamel(data) || []).map(wrapData);
        collectionCache.set(cacheKey, { data: camelled, timestamp: Date.now() });
        return camelled;
      } catch (error: any) {
        if (isGatewayOrTimeoutError(error)) {
          console.warn(`[Supabase] Server busy/timeout on ${path} (522/5xx); keeping cached data.`);
          const stale = collectionCache.get(cacheKey);
          if (stale?.data) return stale.data;
          return [];
        }
        if (!isNetworkFetchError(error)) {
          console.warn(`Supabase Warning [LIST] ${path}:`, String(error?.message || error).slice(0, 180));
        }
        return [];
      } finally {
        inFlightCollections.delete(cacheKey);
      }
    })();

    inFlightCollections.set(cacheKey, fetchPromise);
    return fetchPromise;
  },

  subscribeToDocument(path: string, id: string, callback: (data: any) => void) {
    const { table, pkName } = this.resolvePath(path);
    if (missingTables.has(table)) {
      callback(null);
      return () => {};
    }

    let isDisposed = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const refetch = () => {
      if (isDisposed || missingTables.has(table)) return;
      this.getDocument(path, id).then(({ data }: any) => {
        if (!isDisposed) callback(data);
      });
    };

    const channel = (supabase as any)
      .channel(`${table}:${id}:${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `${pkName}=eq.${id}` },
        (payload: any) => {
          if (payload.new && !isDisposed) {
            callback(wrapData(snakeToCamel(payload.new)));
          }
        }
      )
      .subscribe();

    const unsubBus = onTableChanged(table, () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(refetch, 120);
    });

    refetch();
    return () => {
      isDisposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubBus();
      (supabase as any).removeChannel(channel);
    };
  },

  subscribeToCollection(path: string, constraints: any[], callback: (data: any[]) => void) {
    const { table } = this.resolvePath(path);
    if (missingTables.has(table)) {
      callback([]);
      return () => {};
    }

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let isDisposed = false;

    const refresh = (force = false) => {
      if (isDisposed || missingTables.has(table)) return;
      if (force) {
        invalidateCollectionCache(table);
      }
      this.getCollection(path, constraints).then((rows) => {
        if (!isDisposed) callback(rows);
      });
    };

    const scheduleRefresh = (delayMs = 200) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => refresh(true), delayMs);
    };

    // 1. Database-level postgres_changes trigger (when replication is enabled)
    const channel = (supabase as any)
      .channel(`${table}:list:${Math.random()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        () => scheduleRefresh(280)
      )
      .subscribe();

    // 2. Instant shared Broadcast bus (0ms same-tab + ~100ms cross-device, zero SQL replication needed)
    const unsubBus = onTableChanged(table, () => scheduleRefresh(120));

    // 3. Gentle visibility-aware safety poll (shares cache across subscribers to prevent DB storms)
    const pollMs =
      table === 'messages'
        ? 15_000
        : table === 'transactions'
          ? 15_000
          : table === 'chats' || table === 'notifications'
            ? 30_000
            : 0;
    const forceFreshPoll = table === 'transactions' || table === 'notifications';
    const pollTimer =
      pollMs > 0
        ? window.setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
              refresh(forceFreshPoll);
            }
          }, pollMs)
        : null;

    const onFocus = () => {
      if (pollMs > 0) refresh(forceFreshPoll);
    };
    if (typeof window !== 'undefined' && pollMs > 0) {
      window.addEventListener('focus', onFocus);
    }

    this.getCollection(path, constraints).then((rows) => {
      if (!isDisposed) callback(rows);
    });

    return () => {
      isDisposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (typeof window !== 'undefined' && pollMs > 0) {
        window.removeEventListener('focus', onFocus);
      }
      unsubBus();
      (supabase as any).removeChannel(channel);
    };
  },

  async updateWalletBalance(uid: string, currency: string, balanceDelta: number, lockedDelta: number) {
    const walletId = `${uid}_${currency}`;
    try {
      const { data: wallet } = await (supabase as any)
        .from('wallets')
        .select('*')
        .eq('id', walletId)
        .maybeSingle();

      if (wallet) {
        const { error } = await (supabase as any)
          .from('wallets')
          .update({
            balance: (wallet.balance || 0) + balanceDelta,
            pending_locked: (wallet.pending_locked || 0) + lockedDelta,
            updated_at: new Date().toISOString()
          })
          .eq('id', walletId);
        if (error) throw error;
      } else if (balanceDelta > 0) {
        const { error } = await (supabase as any)
          .from('wallets')
          .insert({
            id: walletId,
            uid,
            currency,
            balance: balanceDelta,
            pending_locked: lockedDelta,
            updated_at: new Date().toISOString(),
            created_at: new Date().toISOString()
          });
        if (error) throw error;
      }
      return true;
    } catch (error: any) {
      console.error(`Supabase Error [Update Wallet] ${walletId}:`, error);
      toast.error(`Wallet update failed: ${error.message}`);
      return false;
    }
  },

  async uploadFile(file: File): Promise<string> {
    const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
    const isImage =
      String(file.type || '').startsWith('image/') ||
      ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext);

    const readAsDataUrl = (blob: Blob): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(blob);
      });

    const compressImageToDataUrl = async (imgFile: File): Promise<string> => {
      // Keep small images and GIFs lossless so QR codes stay razor sharp
      if (imgFile.size <= 350 * 1024 || (ext === 'gif' && imgFile.size <= 2 * 1024 * 1024)) {
        return readAsDataUrl(imgFile);
      }

      try {
        const objectUrl = URL.createObjectURL(imgFile);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Failed to decode image'));
            el.src = objectUrl;
          });

          const maxDim = 1400;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return readAsDataUrl(imgFile);

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          if (dataUrl.length > 900 * 1024) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.68);
          }
          return dataUrl;
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      } catch (compressErr) {
        console.warn('Image compression fallback to raw Data URL:', compressErr);
        if (imgFile.size < 3 * 1024 * 1024) {
          return readAsDataUrl(imgFile);
        }
        throw new Error('Image is too large. Please upload a smaller image (under 3MB).');
      }
    };

    // Always store images as portable data URLs so they work reliably across Vercel, AI Studio preview, and mobile PWAs
    // (Local /uploads/... disk files are ephemeral and fail when opened on another host or after restart)
    if (isImage) {
      return await compressImageToDataUrl(file);
    }

    const formData = new FormData();
    formData.append('file', file);
    
    try {
      const authHeaders = await getClientAuthHeaders();
      const response = await fetch('/api/upload', {
        method: 'POST',
        headers: authHeaders,
        body: formData
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Upload failed with status ${response.status}: ${text}`);
      }
      const data = await response.json();
      if (data && data.url) {
        return data.url;
      }
      throw new Error('No URL returned from server');
    } catch (err: any) {
      console.warn('Failed to upload file via server API. Checking fallback...', err);
      if (file.size < 3 * 1024 * 1024) {
        return readAsDataUrl(file);
      } else {
        throw new Error(`File is too large (${(file.size / (1024 * 1024)).toFixed(1)}MB). Direct upload failed: ${err.message}`);
      }
    }
  },

  // Auth Helpers
  async signUp(email: string, password: string, options?: any) {
    return await supabase.auth.signUp({
      email,
      password,
      options: {
        data: options?.data || {}
      }
    });
  },

  async signIn(email: string, password: string) {
    return await supabase.auth.signInWithPassword({
      email,
      password
    });
  },

  async signInWithGoogle() {
    return await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + '/dashboard'
      }
    });
  },

  async updatePassword(password: string) {
    return await supabase.auth.updateUser({
      password: password
    });
  },

  async getPrimaryAdminUid(): Promise<string | null> {
    try {
      const { data: rows } = await (supabase as any)
        .from('users')
        .select('uid, email, role')
        .eq('role', 'admin')
        .limit(5);
      if (Array.isArray(rows) && rows.length > 0) {
        const primary = rows.find((r: any) => String(r.email || '').toLowerCase() === 'tuktakbets@gmail.com') || rows[0];
        return primary?.uid || null;
      }
      const { data: byEmail } = await (supabase as any)
        .from('users')
        .select('uid')
        .eq('email', 'tuktakbets@gmail.com')
        .maybeSingle();
      return byEmail?.uid || null;
    } catch {
      return null;
    }
  },

  async processSubAdminCommission(
    tx: any,
    latestBalance?: number,
    usdRates: Record<string, number> = DEFAULT_USD_RATES,
    options?: { isAdminHandover?: boolean }
  ) {
    if (!tx || (!tx.assignedSubAdminId && !tx.assigned_sub_admin_id)) return;
    if (tx.commission_processed === true || tx.commissionProcessed === true) {
      return 0;
    }

    const saId = tx.assignedSubAdminId || tx.assigned_sub_admin_id;
    const { data: subAdmin } = await this.getDocument('sub_admins', saId);
    if (!subAdmin) return;

    const serviceType = tx.type?.toLowerCase() || 'exchange';
    const saCurrency = String(subAdmin.balanceType || subAdmin.balance_type || 'USD').toUpperCase();

    // Detect if this exchange order was handed over to Admin
    let isAdminHandover = Boolean(options?.isAdminHandover);
    if (options?.isAdminHandover === undefined && (serviceType === 'exchange' || serviceType === 'exchange_money') && tx.id) {
      try {
        const { map: payReqMap } = await this.getExchangePaymentRequests();
        const payReq = payReqMap[tx.id];
        if (payReq && (payReq.status === 'paid' || payReq.status === 'requested')) {
          isAdminHandover = true;
        }
      } catch {}
    }

    let calculationAmount = Number(tx.amount || tx.source_amount || tx.sourceAmount || 0);
    let baseCurrency = String(tx.currency || 'USD').toUpperCase();

    if (serviceType === 'exchange' || serviceType === 'exchange_money') {
       calculationAmount = Number(tx.amount || 0);
       baseCurrency = String(tx.currency || 'USD').toUpperCase();
    } else if (serviceType === 'cash_in' || serviceType === 'cashin' || serviceType === 'recharge') {
       const hasSource = Number(tx.sourceAmount || tx.source_amount || 0) > 0 && (tx.sourceCurrency || tx.source_currency);
       if (hasSource) {
         calculationAmount = Number(tx.sourceAmount || tx.source_amount || 0);
         baseCurrency = String(tx.sourceCurrency || tx.source_currency).toUpperCase();
       } else {
         calculationAmount = Number(tx.amount || 0);
         baseCurrency = String(tx.currency || 'USD').toUpperCase();
       }
    } else if (serviceType === 'add_money' || serviceType === 'withdraw') {
       calculationAmount = Number(tx.amount || 0);
       baseCurrency = String(tx.currency || 'USD').toUpperCase();
    }

    let commissionAmount = 0;
    let reasonText = `Commission for ${serviceType} #${tx.id}`;

    // 1. Check Country BDT Auto-Profit Rule first (Admin sets Actual / Operator / Public BDT once per country)
    try {
      const ruleDocs = await this.getCollection('admin_settings', [where('key', '==', 'country_bdt_rate_rules')]);
      const rulesMap: Record<string, CountryBdtRateRule> = ruleDocs?.[0]?.value || {};
      const countryRule = rulesMap[baseCurrency];
      if (countryRule && countryRule.enabled !== false && calculationAmount > 0) {
        const split = computeCountryBdtProfitSplit(
          countryRule,
          Number(countryRule.bdtPerTc || usdRates?.BDT || 100)
        );
        if (split.isValid && split.operatorProfitTc > 0) {
          const scale = calculationAmount / Number(countryRule.baseAmount);
          const operatorProfitTc = split.operatorProfitTc * scale;
          const adminProfitTc = split.adminProfitTc * scale;
          const operatorProfitBdt = split.operatorProfitBdt * scale;
          const adminProfitBdt = split.adminProfitBdt * scale;
          const rawInSaCurr =
            saCurrency === 'USD' || saCurrency === 'TC' || saCurrency === 'USDT'
              ? operatorProfitTc
              : convertViaUsd(operatorProfitTc, 'USD', saCurrency, usdRates);
          commissionAmount = roundByCurrency(rawInSaCurr, saCurrency);
          reasonText = `Auto-profit (${baseCurrency} rule): Op ৳${operatorProfitBdt.toFixed(2)} (${operatorProfitTc.toFixed(2)} TC) • Admin ৳${adminProfitBdt.toFixed(2)} (${adminProfitTc.toFixed(2)} TC) #${tx.id}`;
          console.log(`[Commission][AutoRule] ${reasonText}`);
        }
      }
    } catch (ruleErr) {
      console.warn('[Commission] Country BDT rule lookup skipped:', ruleErr);
    }

    // 2. Fallback to per-operator service commission config if no country BDT auto-profit rule applied
    if (commissionAmount <= 0) {
      const commissions = subAdmin.service_commissions || subAdmin.serviceCommissions || {};
      const camelServiceType = serviceType.replace(/(_\w)/g, (m: string) => m[1].toUpperCase());
      const config = commissions[serviceType] || commissions[camelServiceType];

      console.log(`[Commission] Service: ${serviceType}, SA Currency: ${saCurrency}, Config Found:`, config);

      const configValue = Number(config?.value ?? config?.rate ?? 0);
      if (!config || configValue <= 0) {
        console.warn(`[Commission] No valid configuration value found for ${serviceType}.`);
        return;
      }

      if (config.type === 'percent' || config.type === 'percentage') {
        const rawComm = (calculationAmount * configValue) / 100;
        commissionAmount = roundByCurrency(convertViaUsd(rawComm, baseCurrency, saCurrency, usdRates), saCurrency);
      } else {
        commissionAmount = roundByCurrency(configValue, saCurrency);
      }
      console.log(`[Commission] Base: ${calculationAmount} ${baseCurrency}, Value: ${configValue}, Result: ${commissionAmount} ${saCurrency}`);
    }

    if (commissionAmount <= 0) {
      console.warn(`[Commission] Calculated amount is 0 or less.`);
      return;
    }

    // Admin handover rule: Operator receives 80% of their commission, Admin keeps 20%
    const fullCommissionAmount = commissionAmount;
    let adminShare = 0;
    if (isAdminHandover) {
      commissionAmount = roundByCurrency(fullCommissionAmount * 0.8, saCurrency);
      adminShare = roundByCurrency(fullCommissionAmount - commissionAmount, saCurrency);
      reasonText = `Handover 80% Commission (Full: ${fullCommissionAmount} ${saCurrency} • Admin 20%: ${adminShare} ${saCurrency}) for ${serviceType} #${tx.id}`;
    }

    // Update sub admin balance using authoritative ledger balance when latestBalance is not supplied
    let currentBalance = latestBalance;
    if (currentBalance === undefined) {
      const ledger = await this.getOperatorLedgerBalance(saId, usdRates);
      currentBalance = ledger.totalBalance;
    }
    const newBalance = roundByCurrency(currentBalance + commissionAmount, saCurrency);

    await this.updateDocument('sub_admins', saId, {
      walletBalance: newBalance,
      wallet_balance: newBalance,
      ...(saCurrency === 'VND' ? { vndBalance: newBalance, vnd_balance: newBalance } : {}),
      updatedAt: new Date().toISOString()
    });

    // Record commission transaction (operator's actual credited share)
    await this.addDocument('sub_admin_wallet_transactions', {
      subAdminId: saId,
      sub_admin_id: saId,
      type: 'commission',
      amount: commissionAmount,
      currency: saCurrency,
      reason: reasonText,
      orderId: tx.id,
      balanceAfter: newBalance,
      balance_after: newBalance,
      createdAt: new Date().toISOString()
    });

    // Notify admin about the 20% commission share on handover orders
    if (isAdminHandover && adminShare > 0) {
      try {
        await this.addDocument('notifications', {
          uid: 'admin',
          title: 'Handover Commission Split (80/20)',
          message: `Order #${String(tx.id).slice(0, 8)}: Operator got 80% (${commissionAmount} ${saCurrency}), Admin kept 20% (${adminShare} ${saCurrency}). Full commission: ${fullCommissionAmount} ${saCurrency}.`,
          type: 'transaction',
          tx_id: tx.id,
          read: false,
          created_at: new Date().toISOString(),
        });
      } catch {}
    }

    // ALSO update the transaction record itself with the operator's credited commission amount for history tracking
    await this.updateDocument('transactions', tx.id, {
      commission_amount: commissionAmount,
      commission_currency: saCurrency,
      commission_processed: true,
      updated_at: new Date().toISOString()
    });

    console.log(`[Commission] Order #${tx.id} updated with commission_amount: ${commissionAmount} ${saCurrency}${isAdminHandover ? ` (80% split; Admin 20%: ${adminShare} ${saCurrency})` : ''}`);
    return commissionAmount;
  },

  async sendTelegramNotification(payload: any) {
    try {
      // Strip heavy media/base64 fields so Vercel's 4.5MB limit or slow mobile networks never drop the notification
      const compactPayload: Record<string, any> = {};
      if (payload && typeof payload === 'object') {
        const isSystemAlert = payload.eventType === 'system_alert' || payload.type === 'system_alert';
        const maxLen = isSystemAlert ? 1800 : 500;
        Object.entries(payload).forEach(([k, v]) => {
          if (/proof|receipt|selfie|passport|screenshot|qr|image|video|avatar/i.test(k)) return;
          if (typeof v === 'string' && (v.startsWith('data:') || v.length > maxLen)) return;
          compactPayload[k] = v;
        });
      }

      console.log('[Telegram] Attempting notification via /api/telegram-notifier...');
      const res = await fetch('/api/telegram-notifier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(compactPayload),
        keepalive: true,
      });

      const rawText = await res.text().catch(() => '');
      let data: any = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = { error: rawText || `HTTP ${res.status}` };
      }

      if (res.ok && (data.success || data.ok)) {
        return { success: true, data };
      }

      const isConfigOrAuthIssue =
        res.status === 401 ||
        res.status === 503 ||
        data?.code === 'TELEGRAM_UNAUTHORIZED' ||
        data?.code === 'TELEGRAM_NOT_CONFIGURED' ||
        /unauthorized|not configured/i.test(String(data?.error || ''));

      if (isConfigOrAuthIssue) {
        console.warn('[Telegram] Alert skipped — update valid Bot Token from @BotFather:', data?.error || res.status);
        return { success: false, code: data?.code || 'TELEGRAM_UNAUTHORIZED', error: data?.error || 'Telegram token unauthorized' };
      }

      console.warn('[Telegram] API Error:', data?.error || res.status);

      // Try Edge Function Fallback only for transient network/gateway errors
      const edge = await supabase.functions.invoke('telegram-notifier', { body: compactPayload }).catch(() => ({ error: true, data: null }));
      if (!edge.error) return { success: true, data: edge.data };

      return { success: false, error: data.error || 'Failed to send notification' };
    } catch (e: any) {
      console.warn('[Telegram] Network Error:', e?.message || e);
      return { success: false, error: e?.message || 'Network error' };
    }
  },

  async checkOperatorAvailableBalance(
    operatorId: string,
    tx: any,
    usdRatesOverride?: Record<string, number>
  ): Promise<{
    ok: boolean;
    opCurr: string;
    totalBalance: number;
    reservedBalance: number;
    availableBalance: number;
    requiredAmount: number;
    message?: string;
    skipped?: boolean;
  }> {
    const txType = String(tx?.type || '').toLowerCase();
    // Withdraw & Exchange deduct from the user and credit the operator's wallet on completion,
    // so operator wallet balance is not required to accept them.
    if (txType === 'withdraw' || txType === 'exchange' || txType === 'exchange_money') {
      return {
        ok: true,
        skipped: true,
        opCurr: 'USD',
        totalBalance: 0,
        reservedBalance: 0,
        availableBalance: 0,
        requiredAmount: 0,
      };
    }

    return this.checkOperatorAvailableBalanceWithHelper(operatorId, tx, usdRatesOverride);
  },

  async getOperatorLedgerBalance(
    operatorId: string | number,
    usdRatesOverride?: Record<string, number>
  ): Promise<{
    opCurr: string;
    totalBalance: number;
    balanceTc: number;
    profileBalance: number;
    creditTc: number;
    debitTc: number;
    hasLedger: boolean;
  }> {
    const { data: opRow, error: opErr } = await (supabase as any)
      .from('sub_admins')
      .select('*')
      .eq('id', operatorId)
      .maybeSingle();

    if (opErr) {
      console.warn('[getOperatorLedgerBalance] sub_admins query error:', opErr.message || opErr);
    }

    const opCurr = String(opRow?.balance_type || opRow?.balanceType || 'USD').toUpperCase();
    const profileBalance = Number(
      opRow?.wallet_balance ?? opRow?.walletBalance ?? opRow?.vnd_balance ?? opRow?.vndBalance ?? 0
    );
    const safeProfileBal = Number.isFinite(profileBalance) ? profileBalance : 0;

    let rates: Record<string, number> = { ...DEFAULT_USD_RATES, ...(usdRatesOverride || {}) };
    if (!usdRatesOverride) {
      try {
        const { data: gs } = await (supabase as any)
          .from('admin_settings')
          .select('value')
          .eq('key', 'global_settings')
          .maybeSingle();
        if (gs?.value?.usdRates && typeof gs.value.usdRates === 'object') {
          rates = { ...rates, ...gs.value.usdRates };
        }
      } catch {}
    }

    const toTc = (val: number, curr: string) => {
      const code = String(curr || opCurr || 'USD').toUpperCase();
      if (!code || code === 'USD' || code === 'TC' || code === 'USDT') return Number(val || 0);
      return convertViaUsd(Number(val || 0), code, 'USD', rates);
    };

    let hasLedger = false;
    let creditInOpCurr = 0;
    let debitInOpCurr = 0;
    let creditTc = 0;
    let debitTc = 0;

    try {
      const { data: ledgerRows, error: ledgerErr } = await (supabase as any)
        .from('sub_admin_wallet_transactions')
        .select('*')
        .eq('sub_admin_id', !isNaN(Number(operatorId)) && String(operatorId).trim() !== '' ? Number(operatorId) : operatorId);

      if (ledgerErr) {
        console.warn('[getOperatorLedgerBalance] ledger query error:', ledgerErr.message || ledgerErr);
      }

      if (Array.isArray(ledgerRows) && ledgerRows.length > 0) {
        hasLedger = true;
        const creditTypes = new Set(['credit', 'deposit', 'refill', 'adjustment_add', 'bonus', 'commission']);
        const debitTypes = new Set(['debit', 'withdraw', 'adjustment_sub', 'fee']);
        for (const r of ledgerRows) {
          const amt = Number(r?.amount || 0);
          if (!Number.isFinite(amt)) continue;
          const rowCurr = String(r?.currency || opCurr || 'USD').toUpperCase();
          const rowInOpCurr = rowCurr === opCurr ? amt : convertViaUsd(amt, rowCurr, opCurr, rates);
          const rowInTc = toTc(amt, rowCurr);
          const typeKey = String(r?.type || '').toLowerCase();
          if (creditTypes.has(typeKey)) {
            creditInOpCurr += rowInOpCurr;
            creditTc += rowInTc;
          } else if (debitTypes.has(typeKey)) {
            debitInOpCurr += rowInOpCurr;
            debitTc += rowInTc;
          }
        }
      }
    } catch {}

    const ledgerBalanceInOpCurr = roundByCurrency(creditInOpCurr - debitInOpCurr, opCurr);
    const totalBalance = hasLedger ? ledgerBalanceInOpCurr : safeProfileBal;
    const balanceTc = hasLedger
      ? roundByCurrency(creditTc - debitTc, 'USD')
      : roundByCurrency(toTc(safeProfileBal, opCurr), 'USD');

    return {
      opCurr,
      totalBalance,
      balanceTc,
      profileBalance: safeProfileBal,
      creditTc: roundByCurrency(creditTc, 'USD'),
      debitTc: roundByCurrency(debitTc, 'USD'),
      hasLedger,
    };
  },

  async checkOperatorAvailableBalanceWithHelper(
    operatorId: string | number,
    tx: any,
    usdRatesOverride?: Record<string, number>
  ): Promise<{
    ok: boolean;
    opCurr: string;
    totalBalance: number;
    reservedBalance: number;
    availableBalance: number;
    requiredAmount: number;
    message?: string;
  }> {
    const ledger = await this.getOperatorLedgerBalance(operatorId, usdRatesOverride);
    const opCurr = ledger.opCurr;
    const totalBalance = ledger.totalBalance;

    let rates: Record<string, number> = { ...DEFAULT_USD_RATES, ...(usdRatesOverride || {}) };
    if (!usdRatesOverride) {
      try {
        const { data: gs } = await (supabase as any)
          .from('admin_settings')
          .select('value')
          .eq('key', 'global_settings')
          .maybeSingle();
        if (gs?.value?.usdRates && typeof gs.value.usdRates === 'object') {
          rates = { ...rates, ...gs.value.usdRates };
        }
      } catch {}
    }

    const getTxAmountAndCurr = (row: any) => {
      const rawAmt = Number(row?.amount || row?.source_amount || row?.sourceAmount || 0);
      const curr = String(row?.currency || row?.source_currency || row?.sourceCurrency || 'USD').toUpperCase();
      const usdAmt = Number(row?.usd_amount || row?.usdAmount || 0);
      return { rawAmt, curr, usdAmt };
    };

    const { rawAmt, curr: txCurr, usdAmt: txUsd } = getTxAmountAndCurr(tx);
    const requiredAmount =
      txUsd > 0 && txCurr !== opCurr
        ? roundByCurrency(convertViaUsd(txUsd, 'USD', opCurr, rates), opCurr)
        : roundByCurrency(convertViaUsd(rawAmt, txCurr, opCurr, rates), opCurr);

    // Reserve amounts already committed to other active orders that require operator balance
    // (Exclude withdraw/exchange since those credit the operator's wallet instead of deducting it)
    let reservedBalance = 0;
    try {
      const { data: activeOrders, error: activeErr } = await (supabase as any)
        .from('transactions')
        .select('*')
        .eq('assigned_sub_admin_id', operatorId)
        .in('status', ['accepted', 'waiting_payment_info', 'waiting_user_payment', 'processing', 'waiting_confirmation']);

      if (activeErr) {
        console.warn('[checkOperatorAvailableBalance] activeOrders query error:', activeErr.message || activeErr);
      }

      for (const row of activeOrders || []) {
        if (String(row.id) === String(tx?.id)) continue;
        const rType = String(row?.type || '').toLowerCase();
        if (rType === 'withdraw' || rType === 'exchange' || rType === 'exchange_money') continue;
        const { rawAmt: rAmt, curr: rCurr, usdAmt: rUsd } = getTxAmountAndCurr(row);
        if (rUsd > 0 && rCurr !== opCurr) {
          reservedBalance += convertViaUsd(rUsd, 'USD', opCurr, rates);
        } else if (rAmt > 0) {
          reservedBalance += convertViaUsd(rAmt, rCurr, opCurr, rates);
        }
      }
      reservedBalance = roundByCurrency(reservedBalance, opCurr);
    } catch {}

    const availableBalance = Math.max(0, roundByCurrency(totalBalance - reservedBalance, opCurr));

    if (totalBalance <= 0 || availableBalance + 0.0001 < requiredAmount) {
      const toTcMsg = (v: number) =>
        opCurr === 'USD' || opCurr === 'TC' || opCurr === 'USDT'
          ? v
          : convertViaUsd(v, opCurr, 'USD', rates);
      const fmtTcMsg = (v: number) =>
        `${toTcMsg(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TC`;
      const reservedNote =
        reservedBalance > 0
          ? ` (অন্যান্য অর্ডারে রিজার্ভ: ${fmtTcMsg(reservedBalance)})`
          : '';
      return {
        ok: false,
        opCurr: 'TC',
        totalBalance,
        reservedBalance,
        availableBalance,
        requiredAmount,
        message: `পর্যাপ্ত ব্যালেন্স নেই! এই অর্ডারের জন্য প্রয়োজন ${fmtTcMsg(requiredAmount)}, কিন্তু আপনার অ্যাভেইলেবল ব্যালেন্স ${fmtTcMsg(availableBalance)}${reservedNote}। দয়া করে আগে ওয়ালেট রিফিল করুন।`,
      };
    }

    return {
      ok: true,
      opCurr: 'TC',
      totalBalance,
      reservedBalance,
      availableBalance,
      requiredAmount,
    };
  },

  async expireStaleUserPaymentOrders(uid: string, timeoutMs: number = 10 * 60 * 1000): Promise<number> {
    if (!uid) return 0;
    let cancelledCount = 0;
    try {
      const { data: rows, error } = await (supabase as any)
        .from('transactions')
        .select('id, type, status, amount, total_to_deduct, currency, uid, admin_payment_info_submitted_at, updated_at, created_at')
        .eq('uid', uid)
        .eq('status', 'waiting_user_payment')
        .limit(20);

      if (error || !rows || rows.length === 0) return 0;
      const nowMs = Date.now();

      for (const row of rows) {
        const startedStr =
          row.admin_payment_info_submitted_at ||
          row.updated_at ||
          row.created_at;
        const startedMs = startedStr ? new Date(startedStr).getTime() : 0;
        if (!startedMs || Number.isNaN(startedMs) || nowMs - startedMs < timeoutMs) {
          continue;
        }

        const { data: updatedRows, error: upErr } = await (supabase as any)
          .from('transactions')
          .update({
            status: 'cancelled',
            updated_at: new Date(nowMs).toISOString(),
          })
          .eq('id', row.id)
          .eq('uid', uid)
          .eq('status', 'waiting_user_payment')
          .select('id');

        if (upErr || !updatedRows || updatedRows.length === 0) continue;
        cancelledCount += 1;

        const txType = String(row.type || '').toLowerCase();
        const needsRefund = txType === 'withdraw' || txType === 'exchange' || txType === 'recharge' || txType === 'cash_out';
        if (needsRefund) {
          const refundAmt = Number(row.total_to_deduct || row.amount || 0);
          if (refundAmt > 0 && row.currency) {
            await this.updateWalletBalance(uid, row.currency, 0, -refundAmt);
          }
        }
      }

      if (cancelledCount > 0) {
        invalidateCollectionCache('transactions');
        emitTableChanged('transactions');
      }
    } catch (err) {
      console.warn('[Supabase] expireStaleUserPaymentOrders error:', err);
    }
    return cancelledCount;
  },

  async checkOperatorCountryMatch(
    operatorId: string,
    tx: any
  ): Promise<{
    ok: boolean;
    skipped?: boolean;
    operatorCountry?: string;
    userCountry?: string;
    message?: string;
  }> {
    const txType = String(tx?.type || '').toLowerCase();
    const needsSameCountry =
      txType === 'add_money' ||
      txType === 'deposit' ||
      txType === 'withdraw' ||
      txType === 'exchange' ||
      txType === 'exchange_money';
    if (txType && !needsSameCountry) {
      return { ok: true, skipped: true };
    }

    const { data: opRow } = await (supabase as any)
      .from('sub_admins')
      .select('*')
      .eq('id', operatorId)
      .maybeSingle();

    const opRawCountry =
      opRow?.current_country ||
      opRow?.currentCountry ||
      opRow?.country_code ||
      opRow?.countryCode ||
      opRow?.country ||
      '';
    if (isAllCountriesValue(opRawCountry)) {
      return { ok: true, skipped: true, operatorCountry: 'All Countries' };
    }
    const opNorm = normalizeCountryIdentity(opRawCountry);

    if (!opNorm) {
      return {
        ok: false,
        operatorCountry: 'Not Set',
        message:
          'আপনার প্রোফাইলে Current Country সেট করা নেই! এই অর্ডার অ্যাক্সেপ্ট করার আগে অ্যাডমিনকে দিয়ে আপনার Current Country আপডেট করুন।',
      };
    }

    let userRawCountry = '';
    const userUid = tx?.uid || tx?.user_id || tx?.userId;
    if (userUid) {
      try {
        const { data: userProfile } = await this.getDocument('users', String(userUid));
        userRawCountry =
          userProfile?.countryCode ||
          userProfile?.country_code ||
          userProfile?.country ||
          userProfile?.kycData?.countryCode ||
          userProfile?.kycData?.country_code ||
          userProfile?.kycData?.country ||
          userProfile?.kyc_data?.countryCode ||
          userProfile?.kyc_data?.country_code ||
          userProfile?.kyc_data?.country ||
          '';
      } catch {}
    }

    const txFallbackCountry =
      userRawCountry ||
      tx?.country_code ||
      tx?.countryCode ||
      tx?.country ||
      tx?.target_country ||
      tx?.currency ||
      tx?.source_currency ||
      tx?.sourceCurrency ||
      '';

    const userNorm = normalizeCountryIdentity(txFallbackCountry);
    if (!userNorm) {
      return {
        ok: false,
        operatorCountry: opNorm.label,
        userCountry: 'Unknown',
        message:
          'ইউজারের বর্তমান দেশ (Country) যাচাই করা যায়নি, তাই এই অর্ডার অ্যাক্সেপ্ট করা যাচ্ছে না।',
      };
    }

    if (opNorm.key !== userNorm.key) {
      const typeLabel =
        txType === 'withdraw'
          ? 'Withdraw'
          : txType === 'exchange' || txType === 'exchange_money'
          ? 'Exchange'
          : 'Add Money';
      return {
        ok: false,
        operatorCountry: opNorm.label,
        userCountry: userNorm.label,
        message: `দেশ মিলেনি! এই ${typeLabel} অর্ডারের ইউজারের দেশ ${userNorm.label}, কিন্তু আপনার বর্তমান দেশ ${opNorm.label}। ইউজার ও অপারেটরের দেশ এক না হলে অর্ডার অ্যাক্সেপ্ট করা যাবে না।`,
      };
    }

    return {
      ok: true,
      operatorCountry: opNorm.label,
      userCountry: userNorm.label,
    };
  },

  async getExchangePaymentRequests(): Promise<{ docId: string | null; map: Record<string, OperatorExchangePaymentRequest> }> {
    try {
      const docs = await this.getCollection('admin_settings', [where('key', '==', 'operator_exchange_payment_requests')], true);
      const doc = docs?.[0];
      return {
        docId: doc?.id || null,
        map: (doc?.value && typeof doc.value === 'object') ? doc.value : {},
      };
    } catch {
      return { docId: null, map: {} };
    }
  },

  async saveExchangePaymentRequest(
    txId: string,
    payload: OperatorExchangePaymentRequest
  ): Promise<boolean> {
    try {
      const now = new Date().toISOString();
      const { docId, map } = await this.getExchangePaymentRequests();
      const nextMap: Record<string, OperatorExchangePaymentRequest> = {
        ...map,
        [txId]: { ...payload, txId },
      };
      if (docId) {
        const res = await this.updateDocument('admin_settings', docId, {
          key: 'operator_exchange_payment_requests',
          value: nextMap,
          updated_at: now,
        });
        return Boolean(res?.success);
      } else {
        const added = await this.addDocument('admin_settings', {
          key: 'operator_exchange_payment_requests',
          value: nextMap,
          updated_at: now,
        });
        return Boolean(added);
      }
    } catch (err) {
      console.error('[Supabase] saveExchangePaymentRequest error:', err);
      return false;
    }
  },

  async checkAndLockOperatorMinusLimit(
    operatorId: string,
    newBalance: number,
    saCurrency: string = 'USD',
    usdRates: Record<string, number> = DEFAULT_USD_RATES
  ): Promise<{ locked: boolean; balanceTc: number }> {
    const code = String(saCurrency || 'USD').toUpperCase();
    const balanceTc =
      code === 'USD' || code === 'TC' || code === 'USDT'
        ? Number(newBalance || 0)
        : convertViaUsd(Number(newBalance || 0), code, 'USD', usdRates);

    if (balanceTc < OPERATOR_MAX_MINUS_BALANCE_TC) {
      const now = new Date().toISOString();
      try {
        await this.updateDocument('sub_admins', operatorId, {
          status: 'suspended',
          updated_at: now,
        });
        await this.addDocument('notifications', {
          uid: operatorId,
          title: 'Account Locked (Minus Balance Limit)',
          message: `আপনার TC ব্যালেন্স ${balanceTc.toFixed(2)} TC হয়েছে যা সর্বোচ্চ সীমা (${OPERATOR_MAX_MINUS_BALANCE_TC.toLocaleString()} TC)-এর বেশি। রিফিল না করা পর্যন্ত অ্যাকাউন্ট লক থাকবে।`,
          type: 'system',
          read: false,
          created_at: now,
        });
        await this.addDocument('notifications', {
          uid: 'admin',
          title: `Operator Auto-Locked (${OPERATOR_MAX_MINUS_BALANCE_TC.toLocaleString()} TC Limit)`,
          message: `Operator #${String(operatorId).slice(0, 8)} account auto-locked at ${balanceTc.toFixed(2)} TC (limit: ${OPERATOR_MAX_MINUS_BALANCE_TC.toLocaleString()} TC).`,
          type: 'system',
          read: false,
          created_at: now,
        });
      } catch (err) {
        console.warn('[Supabase] auto-lock operator error:', err);
      }
      return { locked: true, balanceTc };
    }
    return { locked: false, balanceTc };
  },

  async claimOrder(orderId: string, operatorId: string, usdRates?: Record<string, number>) {
    try {
      // Check if operator account is locked / suspended or beyond -500 TC limit
      const { data: opCheck, error: opCheckErr } = await (supabase as any)
        .from('sub_admins')
        .select('*')
        .eq('id', operatorId)
        .maybeSingle();
      if (opCheckErr) {
        console.warn('[claimOrder] sub_admins query error:', opCheckErr.message || opCheckErr);
      }
      if (opCheck) {
        if (String(opCheck.status || '').toLowerCase() !== 'active') {
          return {
            success: false,
            code: 'ACCOUNT_LOCKED',
            message: 'আপনার অ্যাকাউন্ট লক/সাসপেন্ড আছে। অ্যাডমিনের সাথে যোগাযোগ করে রিফিল ও আনলক করুন।',
          };
        }
        const ledger = await this.getOperatorLedgerBalance(operatorId, usdRates);
        const opBalTc = ledger.balanceTc;
        if (opBalTc < OPERATOR_MAX_MINUS_BALANCE_TC) {
          await this.checkAndLockOperatorMinusLimit(operatorId, ledger.totalBalance, ledger.opCurr, usdRates || DEFAULT_USD_RATES);
          return {
            success: false,
            code: 'MINUS_LIMIT_LOCKED',
            message: `মাইনাস ব্যালেন্স সীমা (${OPERATOR_MAX_MINUS_BALANCE_TC.toLocaleString()} TC) অতিক্রম করায় অ্যাকাউন্ট লক হয়েছে (${opBalTc.toFixed(2)} TC)। আগে রিফিল করুন।`,
          };
        }
      }

      // First, find the order to check current status, assignee, country, amount, and type
      const { data: tx, error: fetchError } = await (supabase as any)
        .from('transactions')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (fetchError) throw fetchError;
      if (!tx) return { success: false, message: 'Order not found.' };

      const isAlreadyAssignedToMe = tx.assigned_sub_admin_id === operatorId;
      const isUnassigned = !tx.assigned_sub_admin_id;

      if (tx.status !== 'pending') {
        return { success: false, message: `This order is already ${tx.status}.` };
      }

      if (!isAlreadyAssignedToMe && !isUnassigned) {
        return { success: false, message: 'This order has already been claimed by another operator.' };
      }

      // Enforce same-country rule for Add Money / Deposit / Withdraw / Exchange orders BEFORE accepting
      const txType = tx.type?.toLowerCase();
      const requiresSameCountry =
        txType === 'add_money' ||
        txType === 'deposit' ||
        txType === 'withdraw' ||
        txType === 'exchange' ||
        txType === 'exchange_money';
      if (requiresSameCountry) {
        const countryCheck = await this.checkOperatorCountryMatch(operatorId, tx);
        if (!countryCheck.ok) {
          return {
            success: false,
            code: 'COUNTRY_MISMATCH',
            message: countryCheck.message || 'User and operator country must match for this order.',
          };
        }
      }

      // Enforce fresh balance check ONLY for orders funded by the operator (NOT withdraw/exchange,
      // which deduct from the user and credit the operator's wallet when completed)
      const isOperatorCreditOrder =
        txType === 'withdraw' || txType === 'exchange' || txType === 'exchange_money';
      if (!isOperatorCreditOrder) {
        const balCheck = await this.checkOperatorAvailableBalance(operatorId, tx, usdRates);
        if (!balCheck.ok) {
          return {
            success: false,
            code: 'INSUFFICIENT_BALANCE',
            message: balCheck.message || 'Insufficient operator wallet balance to accept this order.',
          };
        }
      }

      let targetStatus = 'accepted';
      if (txType === 'add_money' || txType === 'deposit') {
        if (tx.method === 'ADD_MONEY_S2') {
          targetStatus = 'waiting_payment_info';
        } else {
          const { data: settings } = await (supabase as any)
            .from('admin_settings')
            .select('value')
            .eq('key', 'add_money_settings')
            .maybeSingle();
          if (settings?.value?.systemType === 'system2') {
            targetStatus = 'waiting_payment_info';
          }
        }
      }

      const { data: updatedRows, error } = await (supabase as any)
        .from('transactions')
        .update({
          status: targetStatus,
          assigned_sub_admin_id: operatorId,
          claim_time: new Date().toISOString(),
          sub_admin_action: targetStatus,
          sub_admin_actioned_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', orderId)
        .eq('status', 'pending')
        .select('id');

      if (error) throw error;
      if (!updatedRows || updatedRows.length === 0) {
        return { success: false, message: 'This order has already been claimed by another operator.' };
      }

      return { success: true };
    } catch (error: any) {
      console.error('Claim Order Error:', error);
      return { success: false, message: error.message };
    }
  },

  async signOut() {
    return await supabase.auth.signOut();
  }
};
