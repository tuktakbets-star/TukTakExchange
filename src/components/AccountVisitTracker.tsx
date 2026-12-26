import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { supabase } from '../lib/supabase';
import { detectClientDeviceInfo, getOrCreateDeviceId } from '../lib/deviceTracker';

const VISIT_STORAGE_PREFIX = 'tuktak_visit_ping_';
const THROTTLE_MS = 3 * 60 * 1000;

export function AccountVisitTracker() {
  const { user, loading } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (loading) return;
    if (
      location.pathname.startsWith('/admin-dashboard') ||
      location.pathname.startsWith('/operator') ||
      location.pathname.startsWith('/secure-admin-login') ||
      location.pathname.startsWith('/secure-operator-portal')
    ) {
      return;
    }

    const identityKey = user?.id ? `u_${user.id}` : 'guest';
    const pingKey = `${VISIT_STORAGE_PREFIX}${identityKey}_${location.pathname}`;
    try {
      const lastRaw = sessionStorage.getItem(pingKey);
      if (lastRaw && Date.now() - Number(lastRaw) < THROTTLE_MS) {
        return;
      }
      sessionStorage.setItem(pingKey, String(Date.now()));
    } catch {}

    let cancelled = false;
    (async () => {
      try {
        const device = detectClientDeviceInfo();

        if (user?.id) {
          const { data } = await supabase.auth.getSession();
          const token = data?.session?.access_token;
          if (!token || cancelled) return;

          await fetch('/api/devices', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
              'X-Device-Id': getOrCreateDeviceId(),
            },
            body: JSON.stringify({
              scope: 'user',
              action: 'record_visit',
              deviceId: device.deviceId,
              path: location.pathname,
              deviceLabel: device.label,
            }),
          });
        } else {
          if (cancelled) return;
          await fetch('/api/devices', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Device-Id': device.deviceId,
            },
            body: JSON.stringify({
              scope: 'guest',
              action: 'record_guest_visit',
              deviceId: device.deviceId,
              path: location.pathname,
              deviceLabel: device.label,
              isMobile: device.isMobile,
              referrer: document.referrer || '',
            }),
          });
        }
      } catch {
        // Silent best-effort analytics ping
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, loading, location.pathname]);

  return null;
}
