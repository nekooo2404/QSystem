'use client';

import * as React from 'react';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { AuthShell } from '../../../../components/auth/AuthShell';
import { apiFetch, setAccessToken } from '../../../../lib/api/client';

export default function SsoCallbackPage() {
  const [statusMessage, setStatusMessage] = React.useState('Đang hoàn tất đăng nhập SSO…');

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    const safeNext =
      next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
        ? next
        : '/?muc=tong-quan';

    apiFetch<{ accessToken: string }>('/api/auth/refresh', { method: 'POST' })
      .then(({ accessToken }) => {
        const secureFlag = window.location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = `qsystem_logged_out=; path=/; max-age=0; SameSite=Lax${secureFlag}`;
        try {
          window.sessionStorage.removeItem('qsystem_sso_auto_retry');
        } catch {
          // ignore storage errors
        }
        setAccessToken(accessToken);
        window.location.replace(safeNext);
      })
      .catch(() => {
        setStatusMessage('Phiên SSO không hợp lệ. Đang chuyển về trang đăng nhập…');
        window.location.replace('/login?sso_error=refresh_failed');
      });
  }, []);

  return (
    <AuthShell>
      <Card padding={6} elevation="low">
        <VStack gap={3}>
          <Heading level={1}>QSystem SSO</Heading>
          <Text color="secondary">{statusMessage}</Text>
        </VStack>
      </Card>
    </AuthShell>
  );
}
