'use client';

import * as React from 'react';
import { Bell, Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'qsystem_pwa_install_dismissed_at';
const DISMISS_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

function isStandalone(): boolean {
  if (typeof window === 'undefined') return true;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
  );
}

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
}

export function PwaSupport() {
  const [deferredPrompt, setDeferredPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(true);
  const [notifPerm, setNotifPerm] = React.useState<string>('default');

  React.useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
    if (typeof Notification !== 'undefined') {
      setNotifPerm(Notification.permission);
    }

    let recentlyDismissed = false;
    try {
      const raw = window.localStorage.getItem(DISMISS_KEY);
      recentlyDismissed = Boolean(raw && Date.now() - Number(raw) < DISMISS_DAYS_MS);
    } catch {
      recentlyDismissed = false;
    }

    if (isStandalone() || recentlyDismissed) {
      return;
    }

    if (isIosSafari()) {
      setShowIosHint(true);
      setDismissed(false);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setDismissed(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  function dismissBanner() {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  }

  async function installApp() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDismissed(true);
    }
    setDeferredPrompt(null);
  }

  async function enableNotifications() {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  }

  if (dismissed || (!deferredPrompt && !showIosHint)) {
    return null;
  }

  return (
    <aside
      data-testid="qsystem-pwa-install-banner"
      aria-label="Cài đặt ứng dụng QSystem"
      style={{
        position: 'fixed',
        left: 12,
        right: 12,
        bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))',
        maxWidth: 420,
        marginInline: 'auto',
        zIndex: 44,
        borderRadius: 16,
        border: '1px solid var(--color-border)',
        background: 'var(--color-background-card)',
        color: 'var(--color-text-primary)',
        padding: '12px 14px',
        boxShadow: '0 14px 34px rgba(15, 23, 42, 0.16)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <img
          src="/qts-logo.png"
          alt="QSystem"
          width={32}
          height={32}
          style={{ width: 32, height: 32, objectFit: 'contain', flexShrink: 0 }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>Cài QSystem ra Màn hình chính</div>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.45 }}>
            {deferredPrompt
              ? 'Mở nhanh 1 chạm như ứng dụng gốc và nhận thông báo công việc tức thì.'
              : "Trên iPhone/iPad: chạm Chia sẻ (↑) rồi chọn 'Thêm vào MH chính'."}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {deferredPrompt ? (
              <button
                type="button"
                onClick={() => void installApp()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 36,
                  padding: '0 12px',
                  borderRadius: 10,
                  border: 0,
                  background: 'var(--color-accent, #2563eb)',
                  color: '#ffffff',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Download size={14} aria-hidden="true" />
                Cài đặt ngay
              </button>
            ) : null}
            {notifPerm === 'default' ? (
              <button
                type="button"
                onClick={() => void enableNotifications()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 36,
                  padding: '0 12px',
                  borderRadius: 10,
                  border: '1px solid var(--color-border)',
                  background: 'transparent',
                  color: 'var(--color-text-primary)',
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <Bell size={14} aria-hidden="true" />
                Bật thông báo
              </button>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={dismissBanner}
          aria-label="Đóng gợi ý cài ứng dụng"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 32,
            height: 32,
            borderRadius: 8,
            border: 0,
            background: 'transparent',
            color: 'var(--color-text-secondary)',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
