import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './lib/i18n';
import { hydrateOperatorSession } from './lib/operatorSession';

hydrateOperatorSession();

if (typeof document !== 'undefined') {
  const gfontsLink = document.getElementById('tuktak-gfonts') as HTMLLinkElement | null;
  if (gfontsLink && gfontsLink.media !== 'all') {
    gfontsLink.media = 'all';
  }
}

if (typeof document !== 'undefined' && window.location.pathname.startsWith('/operator')) {
  const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifestLink) {
    manifestLink.href = '/operator-manifest.webmanifest';
  }
  const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (appleIcon) {
    appleIcon.href = '/operator-apple-touch-icon.png';
  }
  const appTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (appTitle) {
    appTitle.content = 'TukTak Op';
  }
  document.title = 'TukTak Operator';
} else if (typeof document !== 'undefined' && window.location.pathname.startsWith('/admin-dashboard')) {
  const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifestLink) {
    manifestLink.href = '/admin-manifest.webmanifest';
  }
  const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (appleIcon) {
    appleIcon.href = '/admin-apple-touch-icon.png';
  }
  const appTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (appTitle) {
    appTitle.content = 'TukTak Admin';
  }
  document.title = 'TukTak Admin';
}

if (import.meta.env.PROD) {
  import('virtual:pwa-register')
    .then(({ registerSW }) => {
      registerSW({
        immediate: true,
        onRegisterError() {
          // ignore SW registration failure in restricted preview frames
        },
      });
    })
    .catch(() => {});
} else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    })
    .catch(() => {});
  if (typeof caches !== 'undefined') {
    caches
      .keys()
      .then((keys) => {
        keys
          .filter((k) => k.includes('workbox') || k.includes('precache'))
          .forEach((k) => {
            void caches.delete(k);
          });
      })
      .catch(() => {});
  }
}

const bootStage = (window as unknown as { __tuktakBootStage?: (label: string) => void }).__tuktakBootStage;
if (typeof bootStage === 'function') {
  bootStage('Starting interface...');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
