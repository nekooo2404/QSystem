'use client';

import * as React from 'react';
import { ShieldAlert, Check, X } from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { SsoApiError, ssoFetch } from '../../lib/sso-api';
import { ssoStyles } from '../../styles/sso.styles';

const SCOPE_LABELS: Record<string, string> = {
  openid: 'Xác thực danh tính cơ bản (OpenID)',
  profile: 'Xem họ tên và ảnh đại diện',
  email: 'Xem địa chỉ email công việc',
  groups: 'Xem nhóm/phòng ban SSO',
  offline_access: 'Duy trì đăng nhập nền (Refresh Token)',
};

export default function ConsentPage() {
  const [interactionId, setInteractionId] = React.useState<string | null>(null);
  const [clientName, setClientName] = React.useState('');
  const [clientDesc, setClientDesc] = React.useState<string | null>(null);
  const [scopes, setScopes] = React.useState<string[]>([]);
  const [userEmail, setUserEmail] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  React.useEffect(() => {
    const inter = new URLSearchParams(window.location.search).get('interaction');
    setInteractionId(inter);
    if (!inter) {
      setError('Thiếu mã phiên cấp quyền (interaction).');
      return;
    }
    ssoFetch<{
      client: { name: string; description: string | null };
      scopes: string[];
      user: { email: string } | null;
    }>(`/oauth/interactions/${encodeURIComponent(inter)}`)
      .then((res) => {
        setClientName(res.client.name);
        setClientDesc(res.client.description);
        setScopes(res.scopes);
        setUserEmail(res.user?.email ?? null);
      })
      .catch((err) => {
        setError(err instanceof SsoApiError ? err.message : 'Không tải được thông tin cấp quyền.');
      });
  }, []);

  async function decide(decision: 'approve' | 'deny') {
    if (!interactionId) return;
    setPending(true);
    setError(null);
    try {
      const { redirectTo } = await ssoFetch<{ redirectTo: string }>(
        `/oauth/interactions/${encodeURIComponent(interactionId)}/consent`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        },
      );
      window.location.assign(redirectTo);
    } catch (err) {
      setError(err instanceof SsoApiError ? err.message : 'Không thể xử lý yêu cầu.');
      setPending(false);
    }
  }

  return (
    <main {...stylex.props(ssoStyles.pageCenter)}>
      <Card padding={6} elevation="low" xstyle={ssoStyles.authCard}>
        <VStack gap={5} width="100%">
          <VStack gap={2}>
            <ShieldAlert size={28} strokeWidth={1.7} aria-hidden="true" />
            <Heading level={1}>Cấp quyền truy cập</Heading>
            <Text color="secondary">
              Ứng dụng <strong>{clientName || 'Web App'}</strong> muốn đăng nhập bằng tài khoản{' '}
              <strong>{userEmail ?? 'SSO của bạn'}</strong>.
            </Text>
            {clientDesc ? (
              <Text type="supporting" color="secondary">
                {clientDesc}
              </Text>
            ) : null}
          </VStack>

          <VStack gap={2} width="100%">
            <Text weight="semibold">Ứng dụng yêu cầu các quyền sau:</Text>
            {scopes.map((s) => (
              <Text key={s} type="supporting">
                • {SCOPE_LABELS[s] ?? s}
              </Text>
            ))}
          </VStack>

          {error ? <Banner status="error" role="alert" title={error} /> : null}

          <HStack gap={3} width="100%">
            <Button
              variant="secondary"
              width="100%"
              isDisabled={pending}
              icon={<X size={16} aria-hidden="true" />}
              label="Từ chối"
              onClick={() => decide('deny')}
            />
            <Button
              variant="primary"
              width="100%"
              isLoading={pending}
              icon={<Check size={16} aria-hidden="true" />}
              label="Cho phép"
              onClick={() => decide('approve')}
            />
          </HStack>
        </VStack>
      </Card>
    </main>
  );
}
