// Phone OS Notification & Vibration helper via Service Worker (works without Telegram)

export function isPhoneNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getPhoneNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPhoneNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestPhoneNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isPhoneNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function showPhoneAlertNotification(params: {
  title: string;
  body: string;
  tag: string;
  url?: string;
  icon?: string;
  requireInteraction?: boolean;
}) {
  if (!isPhoneNotificationSupported() || Notification.permission !== 'granted') return;

  try {
    if ('vibrate' in navigator) {
      navigator.vibrate([250, 120, 250, 120, 350]);
    }
  } catch {}

  const resolvedIcon = params.icon || '/operator-192x192.png';
  const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: params.body,
    icon: resolvedIcon,
    badge: resolvedIcon,
    tag: params.tag,
    renotify: true,
    requireInteraction: params.requireInteraction ?? true,
    vibrate: [250, 120, 250, 120, 350],
    data: { url: params.url || '/operator/dashboard' },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(params.title, options);
        return;
      }
    }
    const notif = new Notification(params.title, options);
    notif.onclick = () => {
      try {
        window.focus();
        if (params.url) window.location.href = params.url;
      } catch {}
      notif.close();
    };
  } catch {
    // ignore OS notification block inside sandboxed iframe
  }
}
