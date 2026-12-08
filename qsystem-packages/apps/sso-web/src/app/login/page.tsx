'use client';

import * as React from 'react';
import { ShieldCheck, LogIn, KeyRound, Globe, Fingerprint } from 'lucide-react';
import {
  browserSupportsWebAuthn,
  startAuthentication,
} from '@simplewebauthn/browser';

type AuthOptionsJSON = Parameters<typeof startAuthentication>[0];
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { SsoApiError, ssoFetch, ssoPath } from '../../lib/sso-api';
import { ssoStyles } from '../../styles/sso.styles';

interface FederationProvider {
  id: 'google' | 'microsoft';
  name: string;
}

interface PasskeyOptionsResponse {
  challengeId: string;
  options: AuthOptionsJSON;
}

async function signalUnknownPasskey(rpId: string | undefined, credentialId: string): Promise<void> {
  if (!rpId || typeof PublicKeyCredential === 'undefined') return;
  const pkc = PublicKeyCredential as unknown as {
    signalUnknownCredential?: (opts: { rpId: string; credentialId: string }) => Promise<void>;
  };
  if (typeof pkc.signalUnknownCredential === 'function') {
    await pkc.signalUnknownCredential({ rpId, credentialId }).catch(() => undefined);
  }
}

export default function SsoLoginPage() {
  const [interactionId, setInteractionId] = React.useState<string | null>(null);
  const [clientName, setClientName] = React.useState<string | null>(null);
  const [providers, setProviders] = React.useState<FederationProvider[]>([]);
  const [passkeySupported, setPasskeySupported] = React.useState(false);

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [mfaToken, setMfaToken] = React.useState<string | null>(null);
  const [mfaCode, setMfaCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  const conditionalAbortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inter = params.get('interaction');
    setInteractionId(inter);
    setPasskeySupported(browserSupportsWebAuthn());

    if (inter) {
      ssoFetch<{ client: { name: string } }>(`/oauth/interactions/${encodeURIComponent(inter)}`)
        .then((res) => setClientName(res.client.name))
        .catch(() => undefined);
    }

    ssoFetch<{ providers: FederationProvider[] }>('/sso/federation/providers')
      .then((res) => setProviders(res.providers ?? []))
      .catch(() => undefined);

    return () => {
      conditionalAbortRef.current?.abort();
    };
  }, []);

  async function finishAfterAuth() {
    if (interactionId) {
      const { redirectTo } = await ssoFetch<{ redirectTo: string }>(
        `/oauth/interactions/${encodeURIComponent(interactionId)}/resume`,
        { method: 'POST' },
      );
      window.location.assign(redirectTo);
      return;
    }
    window.location.assign(ssoPath('/account'));
  }

  async function handlePasskeyLogin() {
    setError(null);
    setPending(true);
    // Abort any pending conditional mediation request before explicit click
    conditionalAbortRef.current?.abort();
    conditionalAbortRef.current = null;

    let challengeId = '';
    let rpId: string | undefined;
    let credentialId = '';
    try {
      const init = await ssoFetch<PasskeyOptionsResponse>('/sso/auth/passkey/options', {
        method: 'POST',
        body: '{}',
      });
      challengeId = init.challengeId;
      rpId = init.options.rpId;

      const assertion = await startAuthentication(init.options);
      credentialId = assertion.id;

      await ssoFetch('/sso/auth/passkey/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, response: assertion }),
      });
      await finishAfterAuth();
    } catch (err) {
      // User dismissed or cancelled browser prompt — swallow silently
      if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
        setPending(false);
        return;
      }
      // Server returned 404 (credential deleted/revoked) -> notify authenticator via Signal API
      if (err instanceof SsoApiError && err.status === 404 && credentialId) {
        await signalUnknownPasskey(rpId, credentialId);
      }
      setError(err instanceof SsoApiError ? err.message : 'Đăng nhập bằng Passkey thất bại.');
      setPending(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await ssoFetch<
        { status: 'MFA_REQUIRED'; mfaToken: string } | { status: 'AUTHENTICATED' }
      >('/sso/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      if (res.status === 'MFA_REQUIRED') {
        setMfaToken(res.mfaToken);
        setPending(false);
        return;
      }
      await finishAfterAuth();
    } catch (err) {
      setError(err instanceof SsoApiError ? err.message : 'Không thể kết nối máy chủ SSO.');
      setPending(false);
    }
  }

  async function handleMfaSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!mfaToken) return;
    setError(null);
    setPending(true);
    try {
      await ssoFetch('/sso/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ mfaToken, code: mfaCode }),
      });
      await finishAfterAuth();
    } catch (err) {
      setError(err instanceof SsoApiError ? err.message : 'Xác thực 2 bước thất bại.');
      setPending(false);
    }
  }

  return (
    <main {...stylex.props(ssoStyles.pageCenter)}>
      <Card padding={6} elevation="low" xstyle={ssoStyles.authCard}>
        <VStack gap={5} width="100%">
          <VStack gap={2}>
            <ShieldCheck size={28} strokeWidth={1.7} aria-hidden="true" />
            <Heading level={1}>QSystem SSO</Heading>
            <Text color="secondary" type="supporting">
              {clientName
                ? `Đăng nhập để tiếp tục vào ${clientName}`
                : 'Đăng nhập một lần cho toàn bộ ứng dụng công ty.'}
            </Text>
          </VStack>

          {!mfaToken ? (
            <form onSubmit={handleLogin} {...stylex.props(ssoStyles.form)}>
              <TextInput
                id="sso-email"
                type="email"
                label="Email công việc"
                placeholder="ten@congty.vn"
                autoComplete="username webauthn"
                isRequired
                width="100%"
                value={email}
                onChange={(v) => setEmail(v)}
              />
              <TextInput
                id="sso-password"
                type="password"
                label="Mật khẩu"
                placeholder="Nhập mật khẩu"
                autoComplete="current-password"
                isRequired
                width="100%"
                value={password}
                onChange={(v) => setPassword(v)}
              />
              {error ? <Banner status="error" role="alert" title={error} /> : null}
              <Button
                type="submit"
                variant="primary"
                size="lg"
                width="100%"
                isLoading={pending}
                icon={<LogIn size={18} aria-hidden="true" />}
                label={pending ? 'Đang đăng nhập…' : 'Đăng nhập'}
              />
              {passkeySupported ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  width="100%"
                  isDisabled={pending}
                  icon={<Fingerprint size={18} aria-hidden="true" />}
                  label="Đăng nhập bằng Passkey (FIDO2)"
                  onClick={handlePasskeyLogin}
                />
              ) : null}
            </form>
          ) : (
            <form onSubmit={handleMfaSubmit} {...stylex.props(ssoStyles.form)}>
              <Text color="secondary">
                Nhập mã 6 chữ số từ ứng dụng Authenticator (hoặc mã khôi phục) để hoàn tất đăng nhập.
              </Text>
              <TextInput
                id="sso-mfa"
                label="Mã xác thực 2 bước (TOTP)"
                placeholder="123456"
                autoComplete="one-time-code"
                isRequired
                width="100%"
                value={mfaCode}
                onChange={(v) => setMfaCode(v)}
              />
              {error ? <Banner status="error" role="alert" title={error} /> : null}
              <Button
                type="submit"
                variant="primary"
                size="lg"
                width="100%"
                isLoading={pending}
                icon={<KeyRound size={18} aria-hidden="true" />}
                label={pending ? 'Đang xác minh…' : 'Xác minh & tiếp tục'}
              />
              <Button
                type="button"
                variant="secondary"
                width="100%"
                label="Quay lại đăng nhập"
                onClick={() => {
                  setMfaToken(null);
                  setMfaCode('');
                  setError(null);
                }}
              />
            </form>
          )}

          {!mfaToken && providers.length > 0 ? (
            <VStack gap={2} width="100%">
              <Text type="supporting" color="secondary" justify="center">
                Hoặc đăng nhập nhanh bằng
              </Text>
              {providers.map((p) => (
                <Button
                  key={p.id}
                  type="button"
                  variant="secondary"
                  width="100%"
                  icon={<Globe size={16} aria-hidden="true" />}
                  label={`Tiếp tục với ${p.name}`}
                  onClick={() => {
                    const qs = interactionId
                      ? `?interaction=${encodeURIComponent(interactionId)}`
                      : '';
                    window.location.assign(`/sso/federation/${p.id}/start${qs}`);
                  }}
                />
              ))}
            </VStack>
          ) : null}
        </VStack>
      </Card>
    </main>
  );
}
