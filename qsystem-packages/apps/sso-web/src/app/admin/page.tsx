'use client';

import * as React from 'react';
import {
  AppWindow,
  Users,
  Activity,
  ShieldCheck,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
  ArrowLeft,
  ShieldAlert,
  BarChart3,
  ClipboardCheck,
  Webhook,
  Download,
} from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { SsoApiError, ssoFetch, ssoPath } from '../../lib/sso-api';
import { ssoStyles } from '../../styles/sso.styles';

type AdminTab = 'overview' | 'clients' | 'users' | 'keys' | 'sessions' | 'review' | 'integrations' | 'audit';

interface DashboardData {
  summary: {
    totalUsers: number;
    activeUsers: number;
    mfaAdoptionPercent: number;
    adminsWithoutMfaCount: number;
    activeSessions: number;
    totalClients: number;
    activeClients: number;
    failedLogins24h: number;
    lockedAccounts: number;
    highSeverityAlerts24h: number;
  };
  alerts: Array<{
    id: string;
    action: string;
    severity: string;
    result: string;
    ipAddress: string | null;
    createdAt: string;
  }>;
}

interface SigningKeyItem {
  kid: string;
  primary: boolean;
  alg?: string;
}

interface ClientItem {
  id: string;
  clientId: string;
  name: string;
  description: string | null;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  backchannelLogoutUri: string | null;
  allowedScopes: string[];
  trusted: boolean;
  active: boolean;
}

interface UserItem {
  id: string;
  email: string;
  name: string;
  groups: string[];
  isAdmin: boolean;
  status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  mfaEnabled: boolean;
}

interface AdminSessionItem {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  user: { id: string; email: string; name: string };
}

interface AuditLogItem {
  id: string;
  action: string;
  severity?: string;
  result?: string;
  targetType: string | null;
  targetId: string | null;
  ipAddress: string | null;
  createdAt: string;
  actorUser: { email: string; name: string } | null;
}

interface AccessReviewItem {
  id: string;
  email: string;
  name: string;
  ssoRole: string;
  status: string;
  mfaEnabled: boolean;
  activeSessionCount: number;
  lastActiveAt: string | null;
  grantedApps: Array<{ clientId: string; scopes: string[] }>;
}

interface ScimTokenItem {
  id: string;
  tenantId: string;
  name: string;
  prefix: string;
  active: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

interface WebhookItem {
  id: string;
  tenantId: string;
  name: string;
  url: string;
  events: string[];
  active: boolean;
  createdAt: string;
}

export default function AdminPortalPage() {
  const [tab, setTab] = React.useState<AdminTab>('overview');
  const [dashboard, setDashboard] = React.useState<DashboardData | null>(null);
  const [clients, setClients] = React.useState<ClientItem[]>([]);
  const [users, setUsers] = React.useState<UserItem[]>([]);
  const [keys, setKeys] = React.useState<SigningKeyItem[]>([]);
  const [sessions, setSessions] = React.useState<AdminSessionItem[]>([]);
  const [auditLogs, setAuditLogs] = React.useState<AuditLogItem[]>([]);
  const [accessReview, setAccessReview] = React.useState<AccessReviewItem[]>([]);
  const [scimTokens, setScimTokens] = React.useState<ScimTokenItem[]>([]);
  const [webhooks, setWebhooks] = React.useState<WebhookItem[]>([]);

  const [notice, setNotice] = React.useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [revealedSecret, setRevealedSecret] = React.useState<{ label: string; secret: string } | null>(null);

  // New Client form
  const [clientName, setClientName] = React.useState('');
  const [clientIdInput, setClientIdInput] = React.useState('');
  const [redirectUris, setRedirectUris] = React.useState('');
  const [postLogoutUris, setPostLogoutUris] = React.useState('');
  const [backchannelUri, setBackchannelUri] = React.useState('');
  const [trustedClient, setTrustedClient] = React.useState(false);

  // New User form
  const [newUserEmail, setNewUserEmail] = React.useState('');
  const [newUserName, setNewUserName] = React.useState('');
  const [newUserPassword, setNewUserPassword] = React.useState('');
  const [newUserAdmin, setNewUserAdmin] = React.useState(false);

  // SCIM Token & Webhook forms
  const [scimTokenName, setScimTokenName] = React.useState('');
  const [webhookName, setWebhookName] = React.useState('');
  const [webhookUrl, setWebhookUrl] = React.useState('');

  const loadAll = React.useCallback(async () => {
    try {
      const [d, c, u, k, s, a, rev, scim, wh] = await Promise.all([
        ssoFetch<DashboardData>('/sso/admin/dashboard').catch(() => null),
        ssoFetch<{ items: ClientItem[] }>('/sso/admin/clients'),
        ssoFetch<{ items: UserItem[] }>('/sso/admin/users'),
        ssoFetch<{ items: SigningKeyItem[] }>('/sso/admin/keys').catch(() => ({ items: [] })),
        ssoFetch<{ items: AdminSessionItem[] }>('/sso/admin/sessions'),
        ssoFetch<{ items: AuditLogItem[] }>('/sso/admin/audit-logs'),
        ssoFetch<{ items: AccessReviewItem[] }>('/sso/admin/access-review').catch(() => ({ items: [] })),
        ssoFetch<{ items: ScimTokenItem[] }>('/sso/admin/scim-tokens').catch(() => ({ items: [] })),
        ssoFetch<{ items: WebhookItem[] }>('/sso/admin/webhooks').catch(() => ({ items: [] })),
      ]);
      setDashboard(d);
      setClients(c.items);
      setUsers(u.items);
      setKeys(k.items);
      setSessions(s.items);
      setAuditLogs(a.items);
      setAccessReview(rev.items);
      setScimTokens(scim.items);
      setWebhooks(wh.items);
    } catch (err) {
      if (err instanceof SsoApiError && err.status === 401) {
        window.location.replace(ssoPath('/login'));
        return;
      }
      if (err instanceof SsoApiError && err.status === 403) {
        setNotice({ type: 'error', message: err.message });
        return;
      }
      setNotice({ type: 'error', message: 'Không thể tải dữ liệu quản trị SSO.' });
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateClient(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setRevealedSecret(null);
    try {
      const res = await ssoFetch<{ client: ClientItem; clientSecret: string | null }>(
        '/sso/admin/clients',
        {
          method: 'POST',
          body: JSON.stringify({
            clientId: clientIdInput.trim() || undefined,
            name: clientName,
            redirectUris: redirectUris
              .split(/[\n,]/)
              .map((s) => s.trim())
              .filter(Boolean),
            postLogoutRedirectUris: postLogoutUris
              .split(/[\n,]/)
              .map((s) => s.trim())
              .filter(Boolean),
            backchannelLogoutUri: backchannelUri.trim() || null,
            trusted: trustedClient,
          }),
        },
      );
      if (res.clientSecret) {
        setRevealedSecret({ label: `Client Secret của ${res.client.clientId}`, secret: res.clientSecret });
      }
      setClientName('');
      setClientIdInput('');
      setRedirectUris('');
      setPostLogoutUris('');
      setBackchannelUri('');
      setTrustedClient(false);
      setNotice({ type: 'success', message: `Đã tạo OAuth Client "${res.client.clientId}".` });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Tạo ứng dụng thất bại.' });
    }
  }

  async function handleRotateSecret(clientId: string) {
    setNotice(null);
    try {
      const res = await ssoFetch<{ clientId: string; clientSecret: string }>(
        `/sso/admin/clients/${encodeURIComponent(clientId)}/rotate-secret`,
        { method: 'POST' },
      );
      setRevealedSecret({ label: `Client Secret mới của ${res.clientId}`, secret: res.clientSecret });
      setNotice({ type: 'success', message: `Đã xoay vòng Client Secret cho ${clientId}.` });
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Đổi secret thất bại.' });
    }
  }

  async function handleDeleteClient(clientId: string) {
    setNotice(null);
    try {
      await ssoFetch(`/sso/admin/clients/${encodeURIComponent(clientId)}`, { method: 'DELETE' });
      setNotice({ type: 'success', message: `Đã xóa ứng dụng ${clientId}.` });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Xóa ứng dụng thất bại.' });
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      await ssoFetch('/sso/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          email: newUserEmail,
          name: newUserName,
          password: newUserPassword,
          isAdmin: newUserAdmin,
        }),
      });
      setNewUserEmail('');
      setNewUserName('');
      setNewUserPassword('');
      setNewUserAdmin(false);
      setNotice({ type: 'success', message: 'Đã tạo tài khoản SSO mới.' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Tạo tài khoản thất bại.' });
    }
  }

  async function toggleUserStatus(u: UserItem) {
    setNotice(null);
    try {
      const nextStatus = u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
      await ssoFetch(`/sso/admin/users/${encodeURIComponent(u.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Cập nhật trạng thái thất bại.' });
    }
  }

  async function revokeAdminSession(id: string) {
    await ssoFetch(`/sso/admin/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadAll();
  }

  async function handleRotateKey(emergency: boolean) {
    setNotice(null);
    try {
      const endpoint = emergency ? '/sso/admin/keys/emergency-rotate' : '/sso/admin/keys/rotate';
      const res = await ssoFetch<{ newKid: string }>(endpoint, { method: 'POST' });
      setNotice({
        type: 'success',
        message: emergency
          ? `Đã xoay khóa KHẨN CẤP sang ${res.newKid} và thu hồi ngay các khóa cũ.`
          : `Đã xoay khóa ký sang ${res.newKid} (giữ khóa cũ trong giai đoạn chuyển tiếp JWKS).`,
      });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Xoay khóa ký thất bại.' });
    }
  }

  async function handleVerifyAuditChain() {
    const res = await ssoFetch<{ valid: boolean; checked: number; brokenAtId?: string }>(
      '/sso/admin/audit-logs/verify',
    );
    setNotice({
      type: res.valid ? 'success' : 'error',
      message: res.valid
        ? `Chuỗi Audit Hash-Chain toàn vẹn (${res.checked} bản ghi đã xác minh).`
        : `CẢNH BÁO: Phát hiện sai lệch toàn vẹn Audit Log tại bản ghi ${res.brokenAtId}!`,
    });
  }

  async function handleCreateScimToken(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setRevealedSecret(null);
    try {
      const res = await ssoFetch<{ token: string; item: ScimTokenItem }>('/sso/admin/scim-tokens', {
        method: 'POST',
        body: JSON.stringify({ name: scimTokenName, expiresInDays: 180 }),
      });
      setRevealedSecret({ label: `SCIM Bearer Token (${res.item.name})`, secret: res.token });
      setScimTokenName('');
      setNotice({ type: 'success', message: 'Đã tạo SCIM Token mới.' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Tạo SCIM Token thất bại.' });
    }
  }

  async function handleRevokeScimToken(id: string) {
    setNotice(null);
    try {
      await ssoFetch(`/sso/admin/scim-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setNotice({ type: 'success', message: 'Đã thu hồi SCIM Token.' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Thu hồi SCIM Token thất bại.' });
    }
  }

  async function handleCreateWebhook(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setRevealedSecret(null);
    try {
      const res = await ssoFetch<{ signingSecret: string; item: WebhookItem }>('/sso/admin/webhooks', {
        method: 'POST',
        body: JSON.stringify({ name: webhookName, url: webhookUrl }),
      });
      setRevealedSecret({ label: `Webhook HMAC Secret (${res.item.name})`, secret: res.signingSecret });
      setWebhookName('');
      setWebhookUrl('');
      setNotice({ type: 'success', message: 'Đã đăng ký Webhook bảo mật.' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Đăng ký Webhook thất bại.' });
    }
  }

  async function handleDeleteWebhook(id: string) {
    await ssoFetch(`/sso/admin/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadAll();
  }

  return (
    <main {...stylex.props(ssoStyles.shellContainer)}>
      <VStack gap={5} width="100%">
        <section {...stylex.props(ssoStyles.rowBetween)}>
          <VStack gap={1}>
            <Heading level={1}>Cổng quản trị QSystem SSO</Heading>
            <Text color="secondary">
              OIDC Discovery: <code>/.well-known/openid-configuration</code> · JWKS:{' '}
              <code>/.well-known/jwks.json</code>
            </Text>
          </VStack>
          <Button
            variant="secondary"
            icon={<ArrowLeft size={16} aria-hidden="true" />}
            label="Về tài khoản của tôi"
            onClick={() => window.location.assign(ssoPath('/account'))}
          />
        </section>

        <nav aria-label="Điều hướng quản trị SSO" {...stylex.props(ssoStyles.tabRow)}>
          <Button
            variant={tab === 'overview' ? 'primary' : 'secondary'}
            icon={<BarChart3 size={16} aria-hidden="true" />}
            label="Tổng quan bảo mật"
            onClick={() => setTab('overview')}
          />
          <Button
            variant={tab === 'clients' ? 'primary' : 'secondary'}
            icon={<AppWindow size={16} aria-hidden="true" />}
            label={`Ứng dụng (${clients.length})`}
            onClick={() => setTab('clients')}
          />
          <Button
            variant={tab === 'users' ? 'primary' : 'secondary'}
            icon={<Users size={16} aria-hidden="true" />}
            label={`Tài khoản (${users.length})`}
            onClick={() => setTab('users')}
          />
          <Button
            variant={tab === 'keys' ? 'primary' : 'secondary'}
            icon={<KeyRound size={16} aria-hidden="true" />}
            label={`Khóa ký (${keys.length})`}
            onClick={() => setTab('keys')}
          />
          <Button
            variant={tab === 'sessions' ? 'primary' : 'secondary'}
            icon={<ShieldCheck size={16} aria-hidden="true" />}
            label={`Phiên (${sessions.length})`}
            onClick={() => setTab('sessions')}
          />
          <Button
            variant={tab === 'review' ? 'primary' : 'secondary'}
            icon={<ClipboardCheck size={16} aria-hidden="true" />}
            label="Rà soát quyền"
            onClick={() => setTab('review')}
          />
          <Button
            variant={tab === 'integrations' ? 'primary' : 'secondary'}
            icon={<Webhook size={16} aria-hidden="true" />}
            label="SCIM & Webhooks"
            onClick={() => setTab('integrations')}
          />
          <Button
            variant={tab === 'audit' ? 'primary' : 'secondary'}
            icon={<Activity size={16} aria-hidden="true" />}
            label="Nhật ký bảo mật"
            onClick={() => setTab('audit')}
          />
        </nav>

        {notice ? (
          <Banner
            status={notice.type === 'success' ? 'success' : 'error'}
            role="status"
            title={notice.message}
          />
        ) : null}

        {revealedSecret ? (
          <Card padding={4} elevation="low">
            <VStack gap={2}>
              <Text weight="semibold">
                {revealedSecret.label} (chỉ hiển thị 1 lần — hãy lưu lại ngay):
              </Text>
              <pre {...stylex.props(ssoStyles.monoBox)}>{revealedSecret.secret}</pre>
            </VStack>
          </Card>
        ) : null}

        {tab === 'overview' && dashboard ? (
          <VStack gap={5} width="100%">
            <section {...stylex.props(ssoStyles.kpiGrid)}>
              <Card padding={4} elevation="low">
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">Tài khoản hoạt động</Text>
                  <Heading level={2}>{dashboard.summary.activeUsers} / {dashboard.summary.totalUsers}</Heading>
                </VStack>
              </Card>
              <Card padding={4} elevation="low">
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">Tỷ lệ bật MFA</Text>
                  <Heading level={2}>{dashboard.summary.mfaAdoptionPercent}%</Heading>
                </VStack>
              </Card>
              <Card padding={4} elevation="low">
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">Phiên đang hoạt động</Text>
                  <Heading level={2}>{dashboard.summary.activeSessions}</Heading>
                </VStack>
              </Card>
              <Card padding={4} elevation="low">
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">Đăng nhập thất bại (24h)</Text>
                  <Heading level={2}>{dashboard.summary.failedLogins24h}</Heading>
                </VStack>
              </Card>
              <Card padding={4} elevation="low">
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">Cảnh báo HIGH/CRITICAL (24h)</Text>
                  <Heading level={2}>{dashboard.summary.highSeverityAlerts24h}</Heading>
                </VStack>
              </Card>
            </section>

            {dashboard.summary.adminsWithoutMfaCount > 0 ? (
              <Banner
                status="warning"
                role="alert"
                title={`Có ${dashboard.summary.adminsWithoutMfaCount} tài khoản quản trị chưa kích hoạt MFA/Passkey.`}
              />
            ) : null}

            <Card padding={5} elevation="low">
              <VStack gap={3} width="100%">
                <Heading level={2}>Cảnh báo bảo mật gần nhất (24h)</Heading>
                <section
                  tabIndex={0}
                  role="region"
                  aria-label="Danh sách cảnh báo bảo mật 24 giờ gần nhất"
                  {...stylex.props(ssoStyles.tableWrap)}
                >
                  <table {...stylex.props(ssoStyles.table)}>
                    <thead>
                      <tr>
                        <th {...stylex.props(ssoStyles.th)}>Thời gian</th>
                        <th {...stylex.props(ssoStyles.th)}>Mức độ</th>
                        <th {...stylex.props(ssoStyles.th)}>Sự kiện</th>
                        <th {...stylex.props(ssoStyles.th)}>IP nguồn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.alerts.length === 0 ? (
                        <tr>
                          <td colSpan={4} {...stylex.props(ssoStyles.td)}>
                            Không có cảnh báo nghiêm trọng nào trong 24 giờ qua.
                          </td>
                        </tr>
                      ) : (
                        dashboard.alerts.map((al) => (
                          <tr key={al.id}>
                            <td {...stylex.props(ssoStyles.td)}>
                              {new Date(al.createdAt).toLocaleString('vi-VN')}
                            </td>
                            <td {...stylex.props(ssoStyles.td)}><code>{al.severity}</code></td>
                            <td {...stylex.props(ssoStyles.td)}><code>{al.action}</code></td>
                            <td {...stylex.props(ssoStyles.td)}>{al.ipAddress ?? '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </section>
              </VStack>
            </Card>
          </VStack>
        ) : null}

        {tab === 'clients' ? (
          <VStack gap={5} width="100%">
            <Card padding={5} elevation="low">
              <VStack gap={4} width="100%">
                <Heading level={2}>Đăng ký Web App mới (OAuth 2.0 / OIDC Client)</Heading>
                <form onSubmit={handleCreateClient} {...stylex.props(ssoStyles.form)}>
                  <TextInput
                    id="c-name"
                    label="Tên ứng dụng"
                    placeholder="VD: Cổng ERP nội bộ"
                    isRequired
                    width="100%"
                    value={clientName}
                    onChange={(v) => setClientName(v)}
                  />
                  <TextInput
                    id="c-id"
                    label="Client ID (tùy chọn, để trống để tự sinh)"
                    placeholder="vd: erp-web"
                    width="100%"
                    value={clientIdInput}
                    onChange={(v) => setClientIdInput(v)}
                  />
                  <TextInput
                    id="c-redirects"
                    label="Redirect URIs (phân tách bằng dấu phẩy)"
                    placeholder="https://erp.congty.vn/auth/sso/callback"
                    isRequired
                    width="100%"
                    value={redirectUris}
                    onChange={(v) => setRedirectUris(v)}
                  />
                  <TextInput
                    id="c-logout"
                    label="Post-Logout Redirect URIs (tùy chọn)"
                    placeholder="https://erp.congty.vn/login"
                    width="100%"
                    value={postLogoutUris}
                    onChange={(v) => setPostLogoutUris(v)}
                  />
                  <TextInput
                    id="c-backchannel"
                    label="Back-Channel Logout URI (tùy chọn, cho Single Logout)"
                    placeholder="https://api.erp.congty.vn/auth/sso/backchannel-logout"
                    width="100%"
                    value={backchannelUri}
                    onChange={(v) => setBackchannelUri(v)}
                  />
                  <CheckboxInput
                    label="Ứng dụng nội bộ tin cậy (bỏ qua màn hình hỏi cấp quyền Consent)"
                    value={trustedClient}
                    onChange={(checked) => setTrustedClient(checked)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    icon={<Plus size={16} aria-hidden="true" />}
                    label="Tạo OAuth Client"
                  />
                </form>
              </VStack>
            </Card>

            <Card padding={5} elevation="low">
              <VStack gap={3} width="100%">
                <Heading level={2}>Danh sách ứng dụng đã tích hợp</Heading>
                <section
                  tabIndex={0}
                  role="region"
                  aria-label="Danh sách ứng dụng OAuth Client"
                  {...stylex.props(ssoStyles.tableWrap)}
                >
                  <table {...stylex.props(ssoStyles.table)}>
                    <thead>
                      <tr>
                        <th {...stylex.props(ssoStyles.th)}>Client ID / Tên</th>
                        <th {...stylex.props(ssoStyles.th)}>Redirect URIs</th>
                        <th {...stylex.props(ssoStyles.th)}>SLO Back-Channel</th>
                        <th {...stylex.props(ssoStyles.th)}>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clients.map((c) => (
                        <tr key={c.id}>
                          <td {...stylex.props(ssoStyles.td)}>
                            <strong>{c.clientId}</strong>
                            <br />
                            <Text type="supporting" color="secondary">
                              {c.name} {c.trusted ? '· Tin cậy' : ''}
                            </Text>
                          </td>
                          <td {...stylex.props(ssoStyles.td)}>{c.redirectUris.join(', ')}</td>
                          <td {...stylex.props(ssoStyles.td)}>{c.backchannelLogoutUri ?? '—'}</td>
                          <td {...stylex.props(ssoStyles.td)}>
                            <HStack gap={2}>
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={<RefreshCw size={14} aria-hidden="true" />}
                                label="Đổi Secret"
                                onClick={() => handleRotateSecret(c.clientId)}
                              />
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={<Trash2 size={14} aria-hidden="true" />}
                                label="Xóa"
                                onClick={() => handleDeleteClient(c.clientId)}
                              />
                            </HStack>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </VStack>
            </Card>
          </VStack>
        ) : null}

        {tab === 'users' ? (
          <VStack gap={5} width="100%">
            <Card padding={5} elevation="low">
              <VStack gap={4} width="100%">
                <Heading level={2}>Tạo tài khoản SSO mới</Heading>
                <form onSubmit={handleCreateUser} {...stylex.props(ssoStyles.form)}>
                  <TextInput
                    id="u-email"
                    type="email"
                    label="Email"
                    isRequired
                    width="100%"
                    value={newUserEmail}
                    onChange={(v) => setNewUserEmail(v)}
                  />
                  <TextInput
                    id="u-name"
                    label="Họ và tên"
                    isRequired
                    width="100%"
                    value={newUserName}
                    onChange={(v) => setNewUserName(v)}
                  />
                  <TextInput
                    id="u-pw"
                    type="password"
                    label="Mật khẩu khởi tạo (tối thiểu 8 ký tự)"
                    isRequired
                    width="100%"
                    value={newUserPassword}
                    onChange={(v) => setNewUserPassword(v)}
                  />
                  <CheckboxInput
                    label="Cấp quyền quản trị viên SSO (SSO Admin)"
                    value={newUserAdmin}
                    onChange={(checked) => setNewUserAdmin(checked)}
                  />
                  <Button type="submit" variant="primary" label="Tạo tài khoản" />
                </form>
              </VStack>
            </Card>

            <Card padding={5} elevation="low">
              <section
                tabIndex={0}
                role="region"
                aria-label="Danh sách tài khoản SSO"
                {...stylex.props(ssoStyles.tableWrap)}
              >
                <table {...stylex.props(ssoStyles.table)}>
                  <thead>
                    <tr>
                      <th {...stylex.props(ssoStyles.th)}>Tài khoản</th>
                      <th {...stylex.props(ssoStyles.th)}>MFA</th>
                      <th {...stylex.props(ssoStyles.th)}>Trạng thái</th>
                      <th {...stylex.props(ssoStyles.th)}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td {...stylex.props(ssoStyles.td)}>
                          <strong>{u.name}</strong> {u.isAdmin ? '(Admin)' : ''}
                          <br />
                          <Text type="supporting" color="secondary">
                            {u.email}
                          </Text>
                        </td>
                        <td {...stylex.props(ssoStyles.td)}>{u.mfaEnabled ? 'Bật' : 'Tắt'}</td>
                        <td {...stylex.props(ssoStyles.td)}>
                          {u.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm khóa'}
                        </td>
                        <td {...stylex.props(ssoStyles.td)}>
                          <Button
                            size="sm"
                            variant="secondary"
                            label={u.status === 'ACTIVE' ? 'Tạm khóa' : 'Mở khóa'}
                            onClick={() => toggleUserStatus(u)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </Card>
          </VStack>
        ) : null}

        {tab === 'sessions' ? (
          <Card padding={5} elevation="low">
            <section
              tabIndex={0}
              role="region"
              aria-label="Danh sách phiên SSO đang hoạt động"
              {...stylex.props(ssoStyles.tableWrap)}
            >
              <table {...stylex.props(ssoStyles.table)}>
                <thead>
                  <tr>
                    <th {...stylex.props(ssoStyles.th)}>Người dùng</th>
                    <th {...stylex.props(ssoStyles.th)}>IP / Thiết bị</th>
                    <th {...stylex.props(ssoStyles.th)}>Thời gian</th>
                    <th {...stylex.props(ssoStyles.th)}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td {...stylex.props(ssoStyles.td)}>
                        <strong>{s.user.name}</strong>
                        <br />
                        <Text type="supporting" color="secondary">
                          {s.user.email}
                        </Text>
                      </td>
                      <td {...stylex.props(ssoStyles.td)}>
                        {s.ipAddress ?? '—'} · {s.userAgent ?? '—'}
                      </td>
                      <td {...stylex.props(ssoStyles.td)}>
                        {new Date(s.createdAt).toLocaleString('vi-VN')}
                      </td>
                      <td {...stylex.props(ssoStyles.td)}>
                        <Button
                          size="sm"
                          variant="secondary"
                          label="Thu hồi"
                          onClick={() => revokeAdminSession(s.id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </Card>
        ) : null}

        {tab === 'keys' ? (
          <Card padding={5} elevation="low">
            <VStack gap={4} width="100%">
              <Heading level={2}>Quản lý Khóa ký RS256 (KMS Envelope + JWKS Rotation)</Heading>
              <Text color="secondary">
                Private key được mã hóa AES-256-GCM bằng KMS Master Key ngoài DB. Thao tác xoay khóa yêu cầu Step-Up Auth.
              </Text>
              <HStack gap={2}>
                <Button
                  variant="primary"
                  icon={<RefreshCw size={16} aria-hidden="true" />}
                  label="Xoay khóa tiêu chuẩn (K1 → K2)"
                  onClick={() => handleRotateKey(false)}
                />
                <Button
                  variant="secondary"
                  icon={<ShieldAlert size={16} aria-hidden="true" />}
                  label="Xoay khóa KHẨN CẤP"
                  onClick={() => handleRotateKey(true)}
                />
              </HStack>
              <section
                tabIndex={0}
                role="region"
                aria-label="Danh sách khóa ký RS256"
                {...stylex.props(ssoStyles.tableWrap)}
              >
                <table {...stylex.props(ssoStyles.table)}>
                  <thead>
                    <tr>
                      <th {...stylex.props(ssoStyles.th)}>Key ID (kid)</th>
                      <th {...stylex.props(ssoStyles.th)}>Thuật toán</th>
                      <th {...stylex.props(ssoStyles.th)}>Vai trò</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keys.map((k) => (
                      <tr key={k.kid}>
                        <td {...stylex.props(ssoStyles.td)}>
                          <code>{k.kid}</code>
                        </td>
                        <td {...stylex.props(ssoStyles.td)}>{k.alg ?? 'RS256'}</td>
                        <td {...stylex.props(ssoStyles.td)}>
                          {k.primary ? 'Khóa ký chính (Primary)' : 'Khóa chuyển tiếp (Verify-only)'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </VStack>
          </Card>
        ) : null}

        {tab === 'review' ? (
          <Card padding={5} elevation="low">
            <VStack gap={3} width="100%">
              <Heading level={2}>Rà soát quyền truy cập định kỳ (Access Review)</Heading>
              <section
                tabIndex={0}
                role="region"
                aria-label="Bảng rà soát quyền truy cập người dùng"
                {...stylex.props(ssoStyles.tableWrap)}
              >
                <table {...stylex.props(ssoStyles.table)}>
                  <thead>
                    <tr>
                      <th {...stylex.props(ssoStyles.th)}>Người dùng</th>
                      <th {...stylex.props(ssoStyles.th)}>Vai trò SSO</th>
                      <th {...stylex.props(ssoStyles.th)}>MFA</th>
                      <th {...stylex.props(ssoStyles.th)}>Ứng dụng đã cấp quyền</th>
                      <th {...stylex.props(ssoStyles.th)}>Phiên hoạt động</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accessReview.map((r) => (
                      <tr key={r.id}>
                        <td {...stylex.props(ssoStyles.td)}>
                          <strong>{r.name}</strong>
                          <br />
                          <Text type="supporting" color="secondary">{r.email}</Text>
                        </td>
                        <td {...stylex.props(ssoStyles.td)}><code>{r.ssoRole}</code></td>
                        <td {...stylex.props(ssoStyles.td)}>{r.mfaEnabled ? 'Bật' : 'Tắt'}</td>
                        <td {...stylex.props(ssoStyles.td)}>
                          {r.grantedApps.length > 0
                            ? r.grantedApps.map((a) => a.clientId).join(', ')
                            : 'Chưa có'}
                        </td>
                        <td {...stylex.props(ssoStyles.td)}>{r.activeSessionCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </VStack>
          </Card>
        ) : null}

        {tab === 'integrations' ? (
          <VStack gap={5} width="100%">
            <Card padding={5} elevation="low">
              <VStack gap={4} width="100%">
                <Heading level={2}>SCIM 2.0 Provisioning Tokens (Multi-Tenant)</Heading>
                <form onSubmit={handleCreateScimToken} {...stylex.props(ssoStyles.form)}>
                  <TextInput
                    id="scim-name"
                    label="Tên SCIM Token"
                    placeholder="VD: HRIS Joiner/Mover/Leaver Sync"
                    isRequired
                    width="100%"
                    value={scimTokenName}
                    onChange={(v) => setScimTokenName(v)}
                  />
                  <Button type="submit" variant="primary" label="Tạo SCIM Token (cần Step-Up)" />
                </form>
                <section
                  tabIndex={0}
                  role="region"
                  aria-label="Danh sách SCIM Tokens"
                  {...stylex.props(ssoStyles.tableWrap)}
                >
                  <table {...stylex.props(ssoStyles.table)}>
                    <thead>
                      <tr>
                        <th {...stylex.props(ssoStyles.th)}>Tên / Prefix</th>
                        <th {...stylex.props(ssoStyles.th)}>Trạng thái</th>
                        <th {...stylex.props(ssoStyles.th)}>Lần dùng gần nhất</th>
                        <th {...stylex.props(ssoStyles.th)}>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scimTokens.map((t) => (
                        <tr key={t.id}>
                          <td {...stylex.props(ssoStyles.td)}>
                            <strong>{t.name}</strong> (<code>{t.prefix}…</code>)
                          </td>
                          <td {...stylex.props(ssoStyles.td)}>{t.active ? 'Hoạt động' : 'Đã thu hồi'}</td>
                          <td {...stylex.props(ssoStyles.td)}>
                            {t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString('vi-VN') : '—'}
                          </td>
                          <td {...stylex.props(ssoStyles.td)}>
                            {t.active ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                label="Thu hồi"
                                onClick={() => handleRevokeScimToken(t.id)}
                              />
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </VStack>
            </Card>

            <Card padding={5} elevation="low">
              <VStack gap={4} width="100%">
                <Heading level={2}>Security & Lifecycle Webhooks (HMAC-SHA256)</Heading>
                <form onSubmit={handleCreateWebhook} {...stylex.props(ssoStyles.form)}>
                  <TextInput
                    id="wh-name"
                    label="Tên Webhook"
                    placeholder="VD: SIEM Alert Receiver"
                    isRequired
                    width="100%"
                    value={webhookName}
                    onChange={(v) => setWebhookName(v)}
                  />
                  <TextInput
                    id="wh-url"
                    label="HTTPS Endpoint URL (chống SSRF)"
                    placeholder="https://siem.congty.vn/hooks/sso"
                    isRequired
                    width="100%"
                    value={webhookUrl}
                    onChange={(v) => setWebhookUrl(v)}
                  />
                  <Button type="submit" variant="primary" label="Đăng ký Webhook" />
                </form>
                <section
                  tabIndex={0}
                  role="region"
                  aria-label="Danh sách Webhooks"
                  {...stylex.props(ssoStyles.tableWrap)}
                >
                  <table {...stylex.props(ssoStyles.table)}>
                    <thead>
                      <tr>
                        <th {...stylex.props(ssoStyles.th)}>Tên</th>
                        <th {...stylex.props(ssoStyles.th)}>URL</th>
                        <th {...stylex.props(ssoStyles.th)}>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {webhooks.map((w) => (
                        <tr key={w.id}>
                          <td {...stylex.props(ssoStyles.td)}><strong>{w.name}</strong></td>
                          <td {...stylex.props(ssoStyles.td)}><code>{w.url}</code></td>
                          <td {...stylex.props(ssoStyles.td)}>
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<Trash2 size={14} aria-hidden="true" />}
                              label="Xóa"
                              onClick={() => handleDeleteWebhook(w.id)}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </VStack>
            </Card>
          </VStack>
        ) : null}

        {tab === 'audit' ? (
          <Card padding={5} elevation="low">
            <VStack gap={3} width="100%">
              <section {...stylex.props(ssoStyles.rowBetween)}>
                <Heading level={2}>Nhật ký bảo mật (Hash-Chain chống sửa/xóa)</Heading>
                <HStack gap={2}>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Download size={14} aria-hidden="true" />}
                    label="Xuất CSV"
                    onClick={() => window.open('/sso/admin/audit-logs/export?format=csv', '_blank')}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Download size={14} aria-hidden="true" />}
                    label="Xuất JSON"
                    onClick={() => window.open('/sso/admin/audit-logs/export?format=json', '_blank')}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<ShieldCheck size={14} aria-hidden="true" />}
                    label="Kiểm tra toàn vẹn Hash-Chain"
                    onClick={handleVerifyAuditChain}
                  />
                </HStack>
              </section>
              <section
                tabIndex={0}
                role="region"
                aria-label="Nhật ký bảo mật SSO"
                {...stylex.props(ssoStyles.tableWrap)}
              >
                <table {...stylex.props(ssoStyles.table)}>
                  <thead>
                    <tr>
                      <th {...stylex.props(ssoStyles.th)}>Thời gian</th>
                      <th {...stylex.props(ssoStyles.th)}>Mức độ</th>
                      <th {...stylex.props(ssoStyles.th)}>Hành động</th>
                      <th {...stylex.props(ssoStyles.th)}>Người thực hiện</th>
                      <th {...stylex.props(ssoStyles.th)}>Đối tượng / IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td {...stylex.props(ssoStyles.td)}>
                          {new Date(log.createdAt).toLocaleString('vi-VN')}
                        </td>
                        <td {...stylex.props(ssoStyles.td)}>
                          <code>{log.severity ?? 'INFO'}</code>
                        </td>
                        <td {...stylex.props(ssoStyles.td)}>
                          <code>{log.action}</code>
                        </td>
                        <td {...stylex.props(ssoStyles.td)}>{log.actorUser?.email ?? 'Hệ thống'}</td>
                        <td {...stylex.props(ssoStyles.td)}>
                          {log.targetId ?? '—'} · {log.ipAddress ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </VStack>
          </Card>
        ) : null}
      </VStack>
    </main>
  );
}
