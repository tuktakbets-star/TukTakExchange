import { toast } from 'sonner';
import { playNewOrderChime } from './ringtone';
import { showPhoneAlertNotification } from './phoneAlerts';

export type OrderServiceKey =
  | 'add_money'
  | 'cash_in'
  | 'exchange'
  | 'withdraw'
  | 'recharge'
  | 'send_money'
  | 'other';

export function mapOrderServiceType(rawType?: string): OrderServiceKey {
  const t = String(rawType || '').toLowerCase().trim();
  if (t.includes('cash_in') || t.includes('cashin')) return 'cash_in';
  if (t.includes('add') || t.includes('deposit')) return 'add_money';
  if (t.includes('exchange') || t.includes('swap')) return 'exchange';
  if (t.includes('withdraw')) return 'withdraw';
  if (t.includes('recharge') || t.includes('mobile')) return 'recharge';
  if (t.includes('send')) return 'send_money';
  return 'other';
}

export function getOrderServiceLabel(key: OrderServiceKey): string {
  switch (key) {
    case 'add_money':
      return 'Add Money';
    case 'cash_in':
      return 'Cash In';
    case 'exchange':
      return 'Exchange';
    case 'withdraw':
      return 'Withdraw';
    case 'recharge':
      return 'Recharge';
    case 'send_money':
      return 'Send Money';
    default:
      return 'Order';
  }
}

export function getAdminOrderPath(key: OrderServiceKey): string {
  switch (key) {
    case 'add_money':
    case 'cash_in':
      return '/admin-dashboard/deposits';
    case 'exchange':
      return '/admin-dashboard/exchange';
    case 'withdraw':
      return '/admin-dashboard/withdraw';
    case 'recharge':
      return '/admin-dashboard/recharge';
    case 'send_money':
      return '/admin-dashboard/send-money';
    default:
      return '/admin-dashboard/notifications';
  }
}

export function getOperatorOrderPath(key: OrderServiceKey): string {
  switch (key) {
    case 'add_money':
      return '/operator/orders/add-money';
    case 'cash_in':
      return '/operator/orders/cash-in';
    case 'exchange':
      return '/operator/orders/exchange';
    case 'withdraw':
      return '/operator/orders/withdraw';
    case 'recharge':
      return '/operator/orders/recharge';
    default:
      return '/operator/dashboard';
  }
}

export function formatOrderSummary(order: any): string {
  const amount =
    order?.amount ??
    order?.fromAmount ??
    order?.from_amount ??
    order?.sendAmount ??
    order?.send_amount ??
    '';
  const currency =
    order?.currency ??
    order?.fromCurrency ??
    order?.from_currency ??
    order?.sendCurrency ??
    order?.send_currency ??
    '';
  const userName =
    order?.userName ||
    order?.user_name ||
    order?.senderName ||
    order?.sender_name ||
    order?.userEmail ||
    order?.user_email ||
    '';
  const parts: string[] = [];
  if (amount !== '' && Number(amount) > 0) {
    parts.push(`${Number(amount).toLocaleString()} ${String(currency).toUpperCase()}`.trim());
  }
  if (userName) parts.push(String(userName));
  return parts.join(' • ') || `অর্ডার #${String(order?.id || '').slice(0, 6)}`;
}

export function triggerIncomingOrderAlert(params: {
  order: any;
  role: 'admin' | 'operator';
  onOpen: (path: string) => void;
}) {
  const serviceKey = mapOrderServiceType(params.order?.type);
  const serviceLabel = getOrderServiceLabel(serviceKey);
  const summary = formatOrderSummary(params.order);
  const targetPath =
    params.role === 'admin'
      ? getAdminOrderPath(serviceKey)
      : getOperatorOrderPath(serviceKey);
  const title =
    params.role === 'admin'
      ? `নতুন ${serviceLabel} অর্ডার`
      : `নতুন ${serviceLabel} অর্ডার এসেছে`;

  playNewOrderChime();

  toast.info(title, {
    description: summary,
    duration: 9000,
    action: {
      label: 'দেখুন',
      onClick: () => params.onOpen(targetPath),
    },
  });

  void showPhoneAlertNotification({
    title: `${title} — TukTak ${params.role === 'admin' ? 'Admin' : 'Operator'}`,
    body: summary,
    tag: `new_order_${params.role}_${String(params.order?.id || Date.now())}`,
    url: targetPath,
    icon: params.role === 'admin' ? '/admin-192x192.png' : '/operator-192x192.png',
    requireInteraction: true,
  });
}

export function getOrderCreatedMs(order: any): number {
  const raw =
    order?.created_at ??
    order?.createdAt ??
    order?.timestamp ??
    order?.updated_at ??
    order?.updatedAt;
  if (!raw) return 0;
  if (typeof raw === 'number') return raw > 1e12 ? raw : raw * 1000;
  const parsed = new Date(raw).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

export function triggerUnclaimedOrderReminder(params: {
  order: any;
  role: 'admin' | 'operator';
  waitingMinutes: number;
  onOpen: (path: string) => void;
}) {
  const serviceKey = mapOrderServiceType(params.order?.type);
  const serviceLabel = getOrderServiceLabel(serviceKey);
  const summary = formatOrderSummary(params.order);
  const targetPath =
    params.role === 'admin'
      ? getAdminOrderPath(serviceKey)
      : getOperatorOrderPath(serviceKey);
  const mins = Math.max(5, Math.floor(params.waitingMinutes || 5));
  const title = `⏰ ${mins} মিনিট ধরে পেন্ডিং: ${serviceLabel}`;
  const body = `${summary} — এখনো কেউ অ্যাক্সেপ্ট করেননি!`;

  playNewOrderChime();

  toast.warning(title, {
    description: body,
    duration: 10000,
    action: {
      label: 'দেখুন',
      onClick: () => params.onOpen(targetPath),
    },
  });

  void showPhoneAlertNotification({
    title: `${title} — TukTak ${params.role === 'admin' ? 'Admin' : 'Operator'}`,
    body,
    tag: `remind_order_${params.role}_${String(params.order?.id || Date.now())}_${Math.floor(Date.now() / 60000)}`,
    url: targetPath,
    icon: params.role === 'admin' ? '/admin-192x192.png' : '/operator-192x192.png',
    requireInteraction: true,
  });
}
