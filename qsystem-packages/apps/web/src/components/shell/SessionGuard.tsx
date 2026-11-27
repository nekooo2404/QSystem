'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import * as stylex from '@stylexjs/stylex';
import { MeResponseSchema, type MeResponse } from '@qsystem/contracts';
import { apiFetch, ensureAccessToken, getAccessToken } from '../../lib/api/client';
import { AppWorkspaceShell } from './AppWorkspaceShell';
import { LoadingSkeleton } from '../ui';
import { shellStyles } from './shell.styles';
import { SessionProvider } from '../../lib/auth/session-context';

/**
 * Middleware only verifies token shape; this resolves the real caller via API
 * and bounces back to /login when authentication fails.
 */
export function SessionGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = React.useState<MeResponse | null>(null);

  React.useEffect(() => {
    let active = true;

    void (async () => {
      try {
        if (!getAccessToken()) {
          await ensureAccessToken();
        }
        const response = await apiFetch('/api/me', { schema: MeResponseSchema });
        if (active) setMe(response);
      } catch {
        if (!active) return;
        const next = window.location.pathname + window.location.search;
        router.replace(`/login?next=${encodeURIComponent(next)}`);
      }
    })();

    return () => {
      active = false;
    };
  }, [router]);

  // Rendering the shell before the session lands would flash an empty account
  // menu; the page area renders a clean loading skeleton for the round-trip.
  if (!me) {
    return (
      <div {...stylex.props(shellStyles.sessionLoading)}>
        <LoadingSkeleton rows={5} label="Đang xác nhận phiên đăng nhập" />
      </div>
    );
  }

  return (
    <SessionProvider me={me}>
      <React.Suspense fallback={null}>
        <AppWorkspaceShell me={me}>{children}</AppWorkspaceShell>
      </React.Suspense>
    </SessionProvider>
  );
}
