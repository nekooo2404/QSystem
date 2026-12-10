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
  Copy,
  Check,
  Code2,
  Pencil,
  Power,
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
import { SsoModalDialog } from '../../components/SsoModalDialog';
import {
  buildIntegrationEnvSnippet,
  resolvePublicIssuer,
  type OidcDiscoveryMeta,
} from '../../lib/oidc-integration';
import { SsoApiError, ssoFetch, ssoPath } from '../../lib/sso-api';
import { ssoStyles } from '../../styles/sso.styles';

type AdminTab = 'overview' | 'clients' | 'users' | 'keys' | 'sessions' | 'review' | 'integrations' | 'audit';

const ALL_SCOPES = ['openid', 'profile', 'email', 'groups', 'offline_access'] as const;
const VALID_TABS: readonly AdminTab[] = [
  'overview',
  'clients',
  'users',
  'keys',
  'sessions',
  'review',
  'integrations',
  'audit',
];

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
  ownerEmail?: string | null;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  backchannelLogoutUri: string | null;
  allowedScopes: string[];
  mfaPolicy?: 'NONE' | 'OPTIONAL' | 'REQUIRED';
  isConfidential?: boolean;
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

interface ClientFormState {
  mode: 'create' | 'edit';
  clientId: string;
  name: string;
  description: string;
  confidential: boolean;
  redirectUris: string;
  postLogoutUris: string;
  backchannelUri: string;
  allowedScopes: string[];
  mfaPolicy: 'NONE' | 'OPTIONAL' | 'REQUIRED';
  trusted: boolean;
  active: boolean;
}

const EMPTY_CLIENT_FORM: ClientFormState = {
  mode: 'create',
  clientId: '',
  name: '',
  description: '',
  confidential: true,
  redirectUris: '',
  postLogoutUris: '',
  backchannelUri: '',
  allowedScopes: ['openid', 'profile', 'email', 'groups', 'offline_access'],
  mfaPolicy: 'OPTIONAL',
  trusted: false,
  active: true,
};

interface ConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

function splitUris(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function AdminPortalPage() {
  const [tab, setTab] = React.useState<AdminTab>('overview');
  const [loading, setLoading] = React.useState(true);
  const [discovery, setDiscovery] = React.useState<OidcDiscoveryMeta | null>(null);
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
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  // Filters
  const [clientQuery, setClientQuery] = React.useState('');
  const [userQuery, setUserQuery] = React.useState('');

  // Dialog states
  const [clientModalOpen, setClientModalOpen] = React.useState(false);
  const [clientForm, setClientForm] = React.useState<ClientFormState>(EMPTY_CLIENT_FORM);
  const [clientSaving, setClientSaving] = React.useState(false);
  const [integrationClient, setIntegrationClient] = React.useState<ClientItem | null>(null);
  const [userModalOpen, setUserModalOpen] = React.useState(false);
  const [confirmState, setConfirmState] = React.useState<ConfirmState | null>(null);

  // New User form
  const [newUserEmail, setNewUserEmail] = React.useState('');
  const [newUserName, setNewUserName] = React.useState('');
  const [newUserPassword, setNewUserPassword] = React.useState('');
  const [newUserAdmin, setNewUserAdmin] = React.useState(false);

  // SCIM Token & Webhook forms
  const [scimTokenName, setScimTokenName] = React.useState('');
  const [webhookName, setWebhookName] = React.useState('');
  const [webhookUrl, setWebhookUrl] = React.useState('');

  const tabButtonRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});

  // Sync initial tab from URL query (?tab=...)
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qTab = params.get('tab') as AdminTab | null;
    if (qTab && VALID_TABS.includes(qTab)) {
      setTab(qTab);
    }
  }, []);

  function selectTab(next: AdminTab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url.toString());
    tabButtonRefs.current[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setNotice({ type: 'error', message: 'Trình duyệt không cho phép sao chép tự động.' });
    }
  }

  const loadAll = React.useCallback(async () => {
    try {
      const [disc, d, c, u, k, s, a, rev, scim, wh] = await Promise.all([
        fetch('/.well-known/openid-configuration')
          .then((r) => (r.ok ? (r.json() as Promise<OidcDiscoveryMeta>) : null))
          .catch(() => null),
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
      setDiscovery(disc);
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
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function openCreateClientModal() {
    setClientForm(EMPTY_CLIENT_FORM);
    setClientModalOpen(true);
  }

  function openEditClientModal(c: ClientItem) {
    setClientForm({
      mode: 'edit',
      clientId: c.clientId,
      name: c.name,
      description: c.description ?? '',
      confidential: c.isConfidential !== false,
      redirectUris: c.redirectUris.join('\n'),
      postLogoutUris: c.postLogoutRedirectUris.join('\n'),
      backchannelUri: c.backchannelLogoutUri ?? '',
      allowedScopes: c.allowedScopes.length ? c.allowedScopes : ['openid', 'profile', 'email'],
      mfaPolicy: c.mfaPolicy ?? 'OPTIONAL',
      trusted: c.trusted,
      active: c.active,
    });
    setClientModalOpen(true);
  }

  async function handleSaveClient(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setRevealedSecret(null);
    setClientSaving(true);
    try {
      const redirects = splitUris(clientForm.redirectUris);
      const postLogouts = splitUris(clientForm.postLogoutUris);
      const scopes = Array.from(new Set(['openid', ...clientForm.allowedScopes]));

      if (clientForm.mode === 'create') {
        const res = await ssoFetch<{ client: ClientItem; clientSecret: string | null }>(
          '/sso/admin/clients',
          {
            method: 'POST',
            body: JSON.stringify({
              clientId: clientForm.clientId.trim() || undefined,
              name: clientForm.name.trim(),
              description: clientForm.description.trim() || undefined,
              confidential: clientForm.confidential,
              redirectUris: redirects,
              postLogoutRedirectUris: postLogouts,
              backchannelLogoutUri: clientForm.backchannelUri.trim() || null,
              allowedScopes: scopes,
              mfaPolicy: clientForm.mfaPolicy,
              trusted: clientForm.trusted,
            }),
          },
        );
        if (res.clientSecret) {
          setRevealedSecret({ label: `Client Secret của ${res.client.clientId}`, secret: res.clientSecret });
        }
        setNotice({ type: 'success', message: `Đã đăng ký ứng dụng "${res.client.name}" (${res.client.clientId}).` });
        setClientModalOpen(false);
        setIntegrationClient(res.client);
      } else {
        await ssoFetch<{ client: ClientItem }>(
          `/sso/admin/clients/${encodeURIComponent(clientForm.clientId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name: clientForm.name.trim(),
              description: clientForm.description.trim() || null,
              redirectUris: redirects,
              postLogoutRedirectUris: postLogouts,
              backchannelLogoutUri: clientForm.backchannelUri.trim() || null,
              allowedScopes: scopes,
              mfaPolicy: clientForm.mfaPolicy,
              trusted: clientForm.trusted,
              active: clientForm.active,
            }),
          },
        );
        setNotice({ type: 'success', message: `Đã cập nhật cấu hình ứng dụng "${clientForm.clientId}".` });
        setClientModalOpen(false);
      }
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Lưu ứng dụng thất bại.' });
    } finally {
      setClientSaving(false);
    }
  }

  async function handleToggleClientActive(c: ClientItem) {
    setNotice(null);
    try {
      await ssoFetch(`/sso/admin/clients/${encodeURIComponent(c.clientId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !c.active }),
      });
      setNotice({
        type: 'success',
        message: !c.active ? `Đã kích hoạt ứng dụng ${c.clientId}.` : `Đã tạm ngưng ứng dụng ${c.clientId}.`,
      });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Cập nhật trạng thái thất bại.' });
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
      setUserModalOpen(false);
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

  const publicIssuer = resolvePublicIssuer(discovery);
  const discoveryUrl = publicIssuer ? `${publicIssuer}/.well-known/openid-configuration` : '/.well-known/openid-configuration';
  const jwksUrl = publicIssuer ? `${publicIssuer}/.well-known/jwks.json` : '/.well-known/jwks.json';

  const filteredClients = React.useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.clientId.toLowerCase().includes(q) ||
        (c.description ?? '').toLowerCase().includes(q),
    );
  }, [clients, clientQuery]);

  const filteredUsers = React.useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    );
  }, [users, userQuery]);

  const tabItems: Array<{ id: AdminTab; label: string; count?: number; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Tổng quan', icon: <BarChart3 size={15} aria-hidden="true" /> },
    { id: 'clients', label: 'Ứng dụng', count: clients.length, icon: <AppWindow size={15} aria-hidden="true" /> },
    { id: 'users', label: 'Tài khoản', count: users.length, icon: <Users size={15} aria-hidden="true" /> },
    { id: 'keys', label: 'Khóa ký', count: keys.length, icon: <KeyRound size={15} aria-hidden="true" /> },
    { id: 'sessions', label: 'Phiên', count: sessions.length, icon: <ShieldCheck size={15} aria-hidden="true" /> },
    { id: 'review', label: 'Rà soát quyền', icon: <ClipboardCheck size={15} aria-hidden="true" /> },
    { id: 'integrations', label: 'SCIM & Webhooks', icon: <Webhook size={15} aria-hidden="true" /> },
    { id: 'audit', label: 'Nhật ký bảo mật', icon: <Activity size={15} aria-hidden="true" /> },
  ];

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const idx = tabItems.findIndex((t) => t.id === tab);
    if (idx < 0) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabItems.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabItems.length) % tabItems.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabItems.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const target = tabItems[nextIdx].id;
      selectTab(target);
      tabButtonRefs.current[target]?.focus();
    }
  }

  return (
    <main {...stylex.props(ssoStyles.shellContainer)}>
      <VStack gap={5} width="100%">
        <header {...stylex.props(ssoStyles.headerBar)}>
          <VStack gap={2}>
            <Heading level={1}>Cổng quản trị SSO</Heading>
            <div {...stylex.props(ssoStyles.endpointStrip)}>
              <span>OIDC Discovery:</span>
              <span {...stylex.props(ssoStyles.endpointChip)}>
                <code>/.well-known/openid-configuration</code>
                <button
                  type="button"
                  aria-label="Sao chép đường dẫn OIDC Discovery"
                  onClick={() => void copyText('disc', discoveryUrl)}
                  style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: 2, display: 'inline-flex', color: 'inherit' }}
                >
                  {copiedKey === 'disc' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                </button>
              </span>
              <span>JWKS:</span>
              <span {...stylex.props(ssoStyles.endpointChip)}>
                <code>/.well-known/jwks.json</code>
                <button
                  type="button"
                  aria-label="Sao chép đường dẫn JWKS"
                  onClick={() => void copyText('jwks', jwksUrl)}
                  style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: 2, display: 'inline-flex', color: 'inherit' }}
                >
                  {copiedKey === 'jwks' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                </button>
              </span>
            </div>
          </VStack>
          <HStack gap={2}>
            <Button
              variant="primary"
              icon={<Plus size={15} aria-hidden="true" />}
              label="Đăng ký ứng dụng"
              onClick={() => {
                selectTab('clients');
                openCreateClientModal();
              }}
            />
            <Button
              variant="secondary"
              icon={<ArrowLeft size={15} aria-hidden="true" />}
              label="Tài khoản của tôi"
              onClick={() => window.location.assign(ssoPath('/account'))}
            />
          </HStack>
        </header>

        <div
          role="tablist"
          aria-label="Điều hướng quản trị SSO"
          className="sso-tablist"
          onKeyDown={handleTabKeyDown}
        >
          {tabItems.map((item) => {
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  tabButtonRefs.current[item.id] = el;
                }}
                id={`sso-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className="sso-tab"
                onClick={() => selectTab(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.count !== undefined ? <span className="sso-tab-count">{item.count}</span> : null}
              </button>
            );
          })}
        </div>

        {notice ? (
          <Banner
            status={notice.type === 'success' ? 'success' : 'error'}
            role="status"
            title={notice.message}
          />
        ) : null}

        {revealedSecret ? (
          <Card padding={4} elevation="low">
            <VStack gap={3} width="100%">
              <div {...stylex.props(ssoStyles.rowBetween)}>
                <Text weight="semibold">
                  {revealedSecret.label} (chỉ hiển thị 1 lần — hãy lưu lại ngay)
                </Text>
                <HStack gap={2}>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={copiedKey === 'secret' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    label={copiedKey === 'secret' ? 'Đã sao chép' : 'Sao chép'}
                    onClick={() => void copyText('secret', revealedSecret.secret)}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    label="Đã lưu, ẩn đi"
                    onClick={() => setRevealedSecret(null)}
                  />
                </HStack>
              </div>
              <pre {...stylex.props(ssoStyles.monoBox)}>{revealedSecret.secret}</pre>
            </VStack>
          </Card>
        ) : null}

        {loading ? (
          <Text color="secondary">Đang tải dữ liệu Cổng quản trị SSO…</Text>
        ) : null}

        {/* OVERVIEW */}
        {!loading && tab === 'overview' && dashboard ? (
          <div role="tabpanel" aria-labelledby="sso-tab-overview" style={{ width: '100%' }}>
            <VStack gap={5} width="100%">
              <section aria-label="Chỉ số vận hành SSO" {...stylex.props(ssoStyles.metricStrip)}>
                <div {...stylex.props(ssoStyles.metricCell)}>
                  <span {...stylex.props(ssoStyles.metricLabel)}>Ứng dụng đang kết nối</span>
                  <span {...stylex.props(ssoStyles.metricValue)}>
                    {dashboard.summary.activeClients} / {dashboard.summary.totalClients}
                  </span>
                </div>
                <div {...stylex.props(ssoStyles.metricCell)}>
                  <span {...stylex.props(ssoStyles.metricLabel)}>Tài khoản hoạt động</span>
                  <span {...stylex.props(ssoStyles.metricValue)}>
                    {dashboard.summary.activeUsers} / {dashboard.summary.totalUsers}
                  </span>
                </div>
                <div {...stylex.props(ssoStyles.metricCell)}>
                  <span {...stylex.props(ssoStyles.metricLabel)}>Tỷ lệ bật MFA</span>
                  <span {...stylex.props(ssoStyles.metricValue)}>{dashboard.summary.mfaAdoptionPercent}%</span>
                </div>
                <div {...stylex.props(ssoStyles.metricCell)}>
                  <span {...stylex.props(ssoStyles.metricLabel)}>Phiên đang hoạt động</span>
                  <span {...stylex.props(ssoStyles.metricValue)}>{dashboard.summary.activeSessions}</span>
                </div>
                <div {...stylex.props(ssoStyles.metricCell)}>
                  <span {...stylex.props(ssoStyles.metricLabel)}>Đăng nhập thất bại (24h)</span>
                  <span {...stylex.props(ssoStyles.metricValue)}>{dashboard.summary.failedLogins24h}</span>
                </div>
                <div {...stylex.props(ssoStyles.metricCell)}>
                  <span {...stylex.props(ssoStyles.metricLabel)}>Cảnh báo HIGH/CRITICAL (24h)</span>
                  <span {...stylex.props(ssoStyles.metricValue)}>{dashboard.summary.highSeverityAlerts24h}</span>
                </div>
              </section>

              {dashboard.summary.adminsWithoutMfaCount > 0 ? (
                <Banner
                  status="warning"
                  role="alert"
                  title={`Có ${dashboard.summary.adminsWithoutMfaCount} tài khoản quản trị chưa kích hoạt MFA/Passkey.`}
                />
              ) : null}

              <VStack gap={3} width="100%">
                <div {...stylex.props(ssoStyles.rowBetween)}>
                  <Heading level={2}>Cảnh báo bảo mật gần nhất (24h)</Heading>
                  <Button
                    size="sm"
                    variant="secondary"
                    label="Quản lý ứng dụng"
                    onClick={() => selectTab('clients')}
                  />
                </div>
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Danh sách cảnh báo bảo mật 24 giờ gần nhất"
                  className="sso-table-wrap"
                >
                  <table className="sso-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Mức độ</th>
                        <th>Sự kiện</th>
                        <th>IP nguồn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.alerts.length === 0 ? (
                        <tr>
                          <td colSpan={4}>Không có cảnh báo nghiêm trọng nào trong 24 giờ qua.</td>
                        </tr>
                      ) : (
                        dashboard.alerts.map((al) => (
                          <tr key={al.id}>
                            <td>{new Date(al.createdAt).toLocaleString('vi-VN')}</td>
                            <td>
                              <span
                                {...stylex.props(
                                  ssoStyles.statusBadge,
                                  al.severity === 'CRITICAL' || al.severity === 'HIGH'
                                    ? ssoStyles.statusDanger
                                    : ssoStyles.statusWarn,
                                )}
                              >
                                {al.severity}
                              </span>
                            </td>
                            <td><code {...stylex.props(ssoStyles.codeInline)}>{al.action}</code></td>
                            <td>{al.ipAddress ?? '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </VStack>
            </VStack>
          </div>
        ) : null}

        {/* CLIENTS (MULTI-APP OIDC) */}
        {!loading && tab === 'clients' ? (
          <div role="tabpanel" aria-labelledby="sso-tab-clients" style={{ width: '100%' }}>
            <VStack gap={4} width="100%">
              <div {...stylex.props(ssoStyles.rowBetween)}>
                <VStack gap={1}>
                  <Heading level={2}>Ứng dụng tích hợp SSO ({clients.length})</Heading>
                  <Text type="supporting" color="secondary">
                    Mỗi ứng dụng Web, SPA hoặc Mobile được cấp Client ID riêng và tự động cho phép gọi OIDC Discovery / Token (PKCE S256).
                  </Text>
                </VStack>
                <HStack gap={2}>
                  <TextInput
                    id="filter-clients"
                    label="Tìm kiếm ứng dụng"
                    isLabelHidden
                    placeholder="Tìm theo tên hoặc Client ID…"
                    value={clientQuery}
                    onChange={(v) => setClientQuery(v)}
                  />
                  <Button
                    variant="primary"
                    icon={<Plus size={15} aria-hidden="true" />}
                    label="Đăng ký ứng dụng"
                    onClick={openCreateClientModal}
                  />
                </HStack>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Danh sách ứng dụng tích hợp SSO"
                className="sso-table-wrap"
              >
                <table className="sso-table">
                  <thead>
                    <tr>
                      <th>Ứng dụng / Client ID</th>
                      <th>Loại & Chính sách</th>
                      <th>Redirect URIs</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredClients.length === 0 ? (
                      <tr>
                        <td colSpan={5}>
                          {clientQuery
                            ? 'Không tìm thấy ứng dụng phù hợp với từ khóa.'
                            : 'Chưa có ứng dụng nào được đăng ký. Bấm "Đăng ký ứng dụng" để kết nối app mới.'}
                        </td>
                      </tr>
                    ) : (
                      filteredClients.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <VStack gap={1}>
                              <Text weight="semibold">{c.name}</Text>
                              <HStack gap={2}>
                                <code {...stylex.props(ssoStyles.codeInline)}>{c.clientId}</code>
                                <button
                                  type="button"
                                  aria-label={`Sao chép Client ID ${c.clientId}`}
                                  onClick={() => void copyText(`cid-${c.clientId}`, c.clientId)}
                                  style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: 2, display: 'inline-flex', color: 'var(--sso-text-muted)' }}
                                >
                                  {copiedKey === `cid-${c.clientId}` ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                                </button>
                              </HStack>
                              {c.description ? (
                                <Text type="supporting" color="secondary">{c.description}</Text>
                              ) : null}
                            </VStack>
                          </td>
                          <td>
                            <VStack gap={1}>
                              <span {...stylex.props(ssoStyles.statusBadge)}>
                                {c.isConfidential !== false ? 'Web Backend (Secret)' : 'SPA / Mobile (PKCE)'}
                              </span>
                              <Text type="supporting" color="secondary">
                                MFA: {c.mfaPolicy ?? 'OPTIONAL'} {c.trusted ? '· Nội bộ tin cậy' : ''}
                              </Text>
                            </VStack>
                          </td>
                          <td>
                            <VStack gap={1}>
                              {c.redirectUris.map((uri) => (
                                <code key={uri} {...stylex.props(ssoStyles.codeInline)}>{uri}</code>
                              ))}
                              {c.backchannelLogoutUri ? (
                                <Text type="supporting" color="secondary">
                                  SLO: <code {...stylex.props(ssoStyles.codeInline)}>{c.backchannelLogoutUri}</code>
                                </Text>
                              ) : null}
                            </VStack>
                          </td>
                          <td>
                            <span
                              {...stylex.props(
                                ssoStyles.statusBadge,
                                c.active ? ssoStyles.statusOk : ssoStyles.statusWarn,
                              )}
                            >
                              {c.active ? 'Đang hoạt động' : 'Tạm ngưng'}
                            </span>
                          </td>
                          <td>
                            <HStack gap={2}>
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={<Code2 size={14} aria-hidden="true" />}
                                label="Tích hợp"
                                onClick={() => setIntegrationClient(c)}
                              />
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={<Pencil size={14} aria-hidden="true" />}
                                label="Sửa"
                                onClick={() => openEditClientModal(c)}
                              />
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={<Power size={14} aria-hidden="true" />}
                                label={c.active ? 'Tạm ngưng' : 'Kích hoạt'}
                                onClick={() => void handleToggleClientActive(c)}
                              />
                              {c.isConfidential !== false ? (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  icon={<RefreshCw size={14} aria-hidden="true" />}
                                  label="Đổi Secret"
                                  onClick={() =>
                                    setConfirmState({
                                      title: `Xoay vòng Secret của ${c.clientId}?`,
                                      description: 'Secret cũ sẽ ngừng hoạt động ngay sau khi xoay vòng. Bạn cần cập nhật Secret mới vào biến môi trường của ứng dụng.',
                                      confirmLabel: 'Xoay vòng Secret',
                                      onConfirm: () => handleRotateSecret(c.clientId),
                                    })
                                  }
                                />
                              ) : null}
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={<Trash2 size={14} aria-hidden="true" />}
                                label="Xóa"
                                onClick={() =>
                                  setConfirmState({
                                    title: `Xóa ứng dụng "${c.name}"?`,
                                    description: `Người dùng sẽ không thể đăng nhập SSO vào "${c.clientId}" nữa. Thao tác này yêu cầu Step-Up và không thể hoàn tác.`,
                                    confirmLabel: 'Xóa ứng dụng',
                                    onConfirm: () => handleDeleteClient(c.clientId),
                                  })
                                }
                              />
                            </HStack>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </VStack>
          </div>
        ) : null}

        {/* USERS */}
        {!loading && tab === 'users' ? (
          <div role="tabpanel" aria-labelledby="sso-tab-users" style={{ width: '100%' }}>
            <VStack gap={4} width="100%">
              <div {...stylex.props(ssoStyles.rowBetween)}>
                <Heading level={2}>Tài khoản SSO ({users.length})</Heading>
                <HStack gap={2}>
                  <TextInput
                    id="filter-users"
                    label="Tìm tài khoản"
                    isLabelHidden
                    placeholder="Tìm theo tên hoặc email…"
                    value={userQuery}
                    onChange={(v) => setUserQuery(v)}
                  />
                  <Button
                    variant="primary"
                    icon={<Plus size={15} aria-hidden="true" />}
                    label="Tạo tài khoản"
                    onClick={() => setUserModalOpen(true)}
                  />
                </HStack>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Danh sách tài khoản SSO"
                className="sso-table-wrap"
              >
                <table className="sso-table">
                  <thead>
                    <tr>
                      <th>Tài khoản</th>
                      <th>MFA</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={4}>Không có tài khoản phù hợp.</td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <Text weight="semibold">
                              {u.name} {u.isAdmin ? '(Admin)' : ''}
                            </Text>
                            <br />
                            <Text type="supporting" color="secondary">{u.email}</Text>
                          </td>
                          <td>
                            <span
                              {...stylex.props(
                                ssoStyles.statusBadge,
                                u.mfaEnabled ? ssoStyles.statusOk : ssoStyles.statusWarn,
                              )}
                            >
                              {u.mfaEnabled ? 'Đã bật MFA' : 'Chưa bật'}
                            </span>
                          </td>
                          <td>
                            <span
                              {...stylex.props(
                                ssoStyles.statusBadge,
                                u.status === 'ACTIVE' ? ssoStyles.statusOk : ssoStyles.statusDanger,
                              )}
                            >
                              {u.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm khóa'}
                            </span>
                          </td>
                          <td>
                            <Button
                              size="sm"
                              variant="secondary"
                              label={u.status === 'ACTIVE' ? 'Tạm khóa' : 'Mở khóa'}
                              onClick={() => void toggleUserStatus(u)}
                            />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </VStack>
          </div>
        ) : null}

        {/* SESSIONS */}
        {!loading && tab === 'sessions' ? (
          <div role="tabpanel" aria-labelledby="sso-tab-sessions" style={{ width: '100%' }}>
            <VStack gap={3} width="100%">
              <Heading level={2}>Phiên SSO đang hoạt động ({sessions.length})</Heading>
              <div
                tabIndex={0}
                role="region"
                aria-label="Danh sách phiên SSO đang hoạt động"
                className="sso-table-wrap"
              >
                <table className="sso-table">
                  <thead>
                    <tr>
                      <th>Người dùng</th>
                      <th>IP / Thiết bị</th>
                      <th>Thời gian</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.length === 0 ? (
                      <tr>
                        <td colSpan={4}>Không có phiên nào đang hoạt động.</td>
                      </tr>
                    ) : (
                      sessions.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <Text weight="semibold">{s.user.name}</Text>
                            <br />
                            <Text type="supporting" color="secondary">{s.user.email}</Text>
                          </td>
                          <td>
                            {s.ipAddress ?? '—'} · {s.userAgent ?? '—'}
                          </td>
                          <td>{new Date(s.createdAt).toLocaleString('vi-VN')}</td>
                          <td>
                            <Button
                              size="sm"
                              variant="secondary"
                              label="Thu hồi"
                              onClick={() => void revokeAdminSession(s.id)}
                            />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </VStack>
          </div>
        ) : null}

        {/* SIGNING KEYS */}
        {!loading && tab === 'keys' ? (
          <div role="tabpanel" aria-labelledby="sso-tab-keys" style={{ width: '100%' }}>
            <VStack gap={4} width="100%">
              <div {...stylex.props(ssoStyles.rowBetween)}>
                <VStack gap={1}>
                  <Heading level={2}>Khóa ký RS256 (KMS Envelope + JWKS Rotation)</Heading>
                  <Text type="supporting" color="secondary">
                    Private key được mã hóa AES-256-GCM bằng KMS Master Key ngoài DB. Thao tác xoay khóa yêu cầu Step-Up Auth.
                  </Text>
                </VStack>
                <HStack gap={2}>
                  <Button
                    variant="primary"
                    icon={<RefreshCw size={15} aria-hidden="true" />}
                    label="Xoay khóa tiêu chuẩn"
                    onClick={() => void handleRotateKey(false)}
                  />
                  <Button
                    variant="secondary"
                    icon={<ShieldAlert size={15} aria-hidden="true" />}
                    label="Xoay khóa KHẨN CẤP"
                    onClick={() =>
                      setConfirmState({
                        title: 'Xoay khóa ký KHẨN CẤP?',
                        description: 'Toàn bộ khóa cũ sẽ bị thu hồi ngay khỏi JWKS, các token đã ký bằng khóa cũ sẽ bị từ chối tức thì trên mọi ứng dụng.',
                        confirmLabel: 'Xác nhận xoay khẩn cấp',
                        onConfirm: () => handleRotateKey(true),
                      })
                    }
                  />
                </HStack>
              </div>
              <div
                tabIndex={0}
                role="region"
                aria-label="Danh sách khóa ký RS256"
                className="sso-table-wrap"
              >
                <table className="sso-table">
                  <thead>
                    <tr>
                      <th>Key ID (kid)</th>
                      <th>Thuật toán</th>
                      <th>Vai trò</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keys.map((k) => (
                      <tr key={k.kid}>
                        <td><code {...stylex.props(ssoStyles.codeInline)}>{k.kid}</code></td>
                        <td>{k.alg ?? 'RS256'}</td>
                        <td>
                          <span {...stylex.props(ssoStyles.statusBadge, k.primary ? ssoStyles.statusOk : undefined)}>
                            {k.primary ? 'Khóa ký chính (Primary)' : 'Khóa chuyển tiếp (Verify-only)'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </VStack>
          </div>
        ) : null}

        {/* ACCESS REVIEW */}
        {!loading && tab === 'review' ? (
          <div role="tabpanel" aria-labelledby="sso-tab-review" style={{ width: '100%' }}>
            <VStack gap={3} width="100%">
              <Heading level={2}>Rà soát quyền truy cập định kỳ (Access Review)</Heading>
              <div
                tabIndex={0}
                role="region"
                aria-label="Bảng rà soát quyền truy cập người dùng"
                className="sso-table-wrap"
              >
                <table className="sso-table">
                  <thead>
                    <tr>
                      <th>Người dùng</th>
                      <th>Vai trò SSO</th>
                      <th>MFA</th>
                      <th>Ứng dụng đã cấp quyền</th>
                      <th>Phiên hoạt động</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accessReview.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <Text weight="semibold">{r.name}</Text>
                          <br />
                          <Text type="supporting" color="secondary">{r.email}</Text>
                        </td>
                        <td><code {...stylex.props(ssoStyles.codeInline)}>{r.ssoRole}</code></td>
                        <td>{r.mfaEnabled ? 'Bật' : 'Tắt'}</td>
                        <td>
                          {r.grantedApps.length > 0
                            ? r.grantedApps.map((a) => a.clientId).join(', ')
                            : 'Chưa có'}
                        </td>
                        <td>{r.activeSessionCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </VStack>
          </div>
        ) : null}

        {/* SCIM & WEBHOOKS */}
        {!loading && tab === 'integrations' ? (
          <div role="tabpanel" aria-labelledby="sso-tab-integrations" style={{ width: '100%' }}>
            <VStack gap={5} width="100%">
              <Card padding={5} elevation="low">
                <VStack gap={4} width="100%">
                  <Heading level={2}>SCIM 2.0 Provisioning Tokens</Heading>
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
                    <HStack gap={2}>
                      <Button type="submit" variant="primary" label="Tạo SCIM Token (cần Step-Up)" />
                    </HStack>
                  </form>
                  <div tabIndex={0} role="region" aria-label="Danh sách SCIM Tokens" className="sso-table-wrap">
                    <table className="sso-table">
                      <thead>
                        <tr>
                          <th>Tên / Prefix</th>
                          <th>Trạng thái</th>
                          <th>Lần dùng gần nhất</th>
                          <th>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {scimTokens.length === 0 ? (
                          <tr>
                            <td colSpan={4}>Chưa có SCIM Token nào.</td>
                          </tr>
                        ) : (
                          scimTokens.map((t) => (
                            <tr key={t.id}>
                              <td>
                                <strong>{t.name}</strong> (<code {...stylex.props(ssoStyles.codeInline)}>{t.prefix}…</code>)
                              </td>
                              <td>{t.active ? 'Hoạt động' : 'Đã thu hồi'}</td>
                              <td>{t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString('vi-VN') : '—'}</td>
                              <td>
                                {t.active ? (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    label="Thu hồi"
                                    onClick={() => void handleRevokeScimToken(t.id)}
                                  />
                                ) : null}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </VStack>
              </Card>

              <Card padding={5} elevation="low">
                <VStack gap={4} width="100%">
                  <Heading level={2}>Security & Lifecycle Webhooks (HMAC-SHA256)</Heading>
                  <form onSubmit={handleCreateWebhook} {...stylex.props(ssoStyles.form)}>
                    <div {...stylex.props(ssoStyles.formGrid2)}>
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
                    </div>
                    <HStack gap={2}>
                      <Button type="submit" variant="primary" label="Đăng ký Webhook" />
                    </HStack>
                  </form>
                  <div tabIndex={0} role="region" aria-label="Danh sách Webhooks" className="sso-table-wrap">
                    <table className="sso-table">
                      <thead>
                        <tr>
                          <th>Tên</th>
                          <th>URL</th>
                          <th>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {webhooks.length === 0 ? (
                          <tr>
                            <td colSpan={3}>Chưa có Webhook nào được đăng ký.</td>
                          </tr>
                        ) : (
                          webhooks.map((w) => (
                            <tr key={w.id}>
                              <td><strong>{w.name}</strong></td>
                              <td><code {...stylex.props(ssoStyles.codeInline)}>{w.url}</code></td>
                              <td>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  icon={<Trash2 size={14} aria-hidden="true" />}
                                  label="Xóa"
                                  onClick={() => void handleDeleteWebhook(w.id)}
                                />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </VStack>
              </Card>
            </VStack>
          </div>
        ) : null}

        {/* AUDIT LOGS */}
        {!loading && tab === 'audit' ? (
          <div role="tabpanel" aria-labelledby="sso-tab-audit" style={{ width: '100%' }}>
            <VStack gap={3} width="100%">
              <div {...stylex.props(ssoStyles.rowBetween)}>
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
                    onClick={() => void handleVerifyAuditChain()}
                  />
                </HStack>
              </div>
              <div tabIndex={0} role="region" aria-label="Nhật ký bảo mật SSO" className="sso-table-wrap">
                <table className="sso-table">
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Mức độ</th>
                      <th>Hành động</th>
                      <th>Người thực hiện</th>
                      <th>Đối tượng / IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td>{new Date(log.createdAt).toLocaleString('vi-VN')}</td>
                        <td><code {...stylex.props(ssoStyles.codeInline)}>{log.severity ?? 'INFO'}</code></td>
                        <td><code {...stylex.props(ssoStyles.codeInline)}>{log.action}</code></td>
                        <td>{log.actorUser?.email ?? 'Hệ thống'}</td>
                        <td>
                          {log.targetId ?? '—'} · {log.ipAddress ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </VStack>
          </div>
        ) : null}
      </VStack>

      {/* CREATE / EDIT MULTI-APP CLIENT DIALOG */}
      <SsoModalDialog
        open={clientModalOpen}
        title={clientForm.mode === 'create' ? 'Đăng ký ứng dụng mới (OIDC Client)' : `Chỉnh sửa ứng dụng ${clientForm.clientId}`}
        onClose={() => setClientModalOpen(false)}
      >
        <form id="sso-client-form" onSubmit={handleSaveClient} {...stylex.props(ssoStyles.form)}>
          <div {...stylex.props(ssoStyles.formGrid2)}>
            <TextInput
              id="c-name"
              label="Tên ứng dụng"
              placeholder="VD: Cổng ERP nội bộ"
              isRequired
              width="100%"
              value={clientForm.name}
              onChange={(v) => setClientForm((prev) => ({ ...prev, name: v }))}
            />
            <TextInput
              id="c-id"
              label="Client ID (để trống để tự sinh)"
              placeholder="vd: erp-web"
              isDisabled={clientForm.mode === 'edit'}
              width="100%"
              value={clientForm.clientId}
              onChange={(v) => setClientForm((prev) => ({ ...prev, clientId: v }))}
            />
          </div>

          <TextInput
            id="c-desc"
            label="Mô tả ngắn (tùy chọn)"
            placeholder="Hiển thị trên màn hình đăng nhập / cấp quyền"
            width="100%"
            value={clientForm.description}
            onChange={(v) => setClientForm((prev) => ({ ...prev, description: v }))}
          />

          <div {...stylex.props(ssoStyles.formGrid2)}>
            <div {...stylex.props(ssoStyles.fieldGroup)}>
              <label htmlFor="c-type" {...stylex.props(ssoStyles.fieldLabel)}>
                Loại ứng dụng
              </label>
              <select
                id="c-type"
                className="sso-select"
                disabled={clientForm.mode === 'edit'}
                value={clientForm.confidential ? 'confidential' : 'public'}
                onChange={(e) =>
                  setClientForm((prev) => ({ ...prev, confidential: e.target.value === 'confidential' }))
                }
              >
                <option value="confidential">Web Backend (Confidential — có Client Secret)</option>
                <option value="public">SPA / Mobile App (Public — chỉ dùng PKCE S256)</option>
              </select>
            </div>

            <div {...stylex.props(ssoStyles.fieldGroup)}>
              <label htmlFor="c-mfa" {...stylex.props(ssoStyles.fieldLabel)}>
                Chính sách MFA
              </label>
              <select
                id="c-mfa"
                className="sso-select"
                value={clientForm.mfaPolicy}
                onChange={(e) =>
                  setClientForm((prev) => ({
                    ...prev,
                    mfaPolicy: e.target.value as 'NONE' | 'OPTIONAL' | 'REQUIRED',
                  }))
                }
              >
                <option value="OPTIONAL">Tùy chọn (OPTIONAL)</option>
                <option value="REQUIRED">Bắt buộc MFA/Passkey (REQUIRED)</option>
                <option value="NONE">Không yêu cầu (NONE)</option>
              </select>
            </div>
          </div>

          <div {...stylex.props(ssoStyles.fieldGroup)}>
            <label htmlFor="c-redirects" {...stylex.props(ssoStyles.fieldLabel)}>
              Redirect URIs (mỗi dòng 1 URI hoặc cách nhau bằng dấu phẩy) *
            </label>
            <textarea
              id="c-redirects"
              className="sso-textarea"
              rows={3}
              required
              placeholder={'https://app.congty.vn/api/auth/callback\nhttp://localhost:3000/api/auth/callback'}
              value={clientForm.redirectUris}
              onChange={(e) => setClientForm((prev) => ({ ...prev, redirectUris: e.target.value }))}
            />
            <span {...stylex.props(ssoStyles.fieldHint)}>
              Origin từ danh sách này được tự động cấp CORS cho `/oauth/token`, `/oauth/userinfo` và `/oauth/revoke`.
            </span>
          </div>

          <div {...stylex.props(ssoStyles.fieldGroup)}>
            <label htmlFor="c-logout" {...stylex.props(ssoStyles.fieldLabel)}>
              Post-Logout Redirect URIs (tùy chọn)
            </label>
            <textarea
              id="c-logout"
              className="sso-textarea"
              rows={2}
              placeholder="https://app.congty.vn/login"
              value={clientForm.postLogoutUris}
              onChange={(e) => setClientForm((prev) => ({ ...prev, postLogoutUris: e.target.value }))}
            />
          </div>

          <TextInput
            id="c-backchannel"
            label="Back-Channel Logout URI (tùy chọn, cho Single Logout)"
            placeholder="https://api.app.congty.vn/auth/sso/backchannel-logout"
            width="100%"
            value={clientForm.backchannelUri}
            onChange={(v) => setClientForm((prev) => ({ ...prev, backchannelUri: v }))}
          />

          <div {...stylex.props(ssoStyles.fieldGroup)}>
            <span {...stylex.props(ssoStyles.fieldLabel)}>Phạm vi quyền (Allowed Scopes)</span>
            <div {...stylex.props(ssoStyles.scopeGrid)}>
              {ALL_SCOPES.map((sc) => {
                const checked = sc === 'openid' || clientForm.allowedScopes.includes(sc);
                return (
                  <CheckboxInput
                    key={sc}
                    label={sc}
                    value={checked}
                    isDisabled={sc === 'openid'}
                    onChange={(next) => {
                      setClientForm((prev) => ({
                        ...prev,
                        allowedScopes: next
                          ? Array.from(new Set([...prev.allowedScopes, sc]))
                          : prev.allowedScopes.filter((item) => item !== sc),
                      }));
                    }}
                  />
                );
              })}
            </div>
          </div>

          <CheckboxInput
            label="Ứng dụng nội bộ tin cậy (bỏ qua màn hình hỏi cấp quyền Consent)"
            value={clientForm.trusted}
            onChange={(checked) => setClientForm((prev) => ({ ...prev, trusted: checked }))}
          />

          {clientForm.mode === 'edit' ? (
            <CheckboxInput
              label="Ứng dụng đang hoạt động (tắt để tạm ngưng đăng nhập mới)"
              value={clientForm.active}
              onChange={(checked) => setClientForm((prev) => ({ ...prev, active: checked }))}
            />
          ) : null}

          <div {...stylex.props(ssoStyles.rowBetween)}>
            <span />
            <HStack gap={2}>
              <Button
                type="button"
                variant="secondary"
                label="Hủy"
                onClick={() => setClientModalOpen(false)}
              />
              <Button
                type="submit"
                variant="primary"
                isDisabled={clientSaving}
                label={
                  clientSaving
                    ? 'Đang lưu…'
                    : clientForm.mode === 'create'
                      ? 'Đăng ký ứng dụng'
                      : 'Lưu thay đổi'
                }
              />
            </HStack>
          </div>
        </form>
      </SsoModalDialog>

      {/* MULTI-APP OIDC INTEGRATION MODAL */}
      <SsoModalDialog
        open={Boolean(integrationClient)}
        title={integrationClient ? `Tích hợp OIDC — ${integrationClient.name}` : 'Tích hợp OIDC'}
        onClose={() => setIntegrationClient(null)}
        footer={
          <Button
            type="button"
            variant="primary"
            label="Đóng"
            onClick={() => setIntegrationClient(null)}
          />
        }
      >
        {integrationClient ? (
          <VStack gap={4} width="100%">
            <Text color="secondary">
              Dùng các thông số chuẩn OpenID Connect 1.0 + PKCE S256 dưới đây để kết nối bất kỳ ứng dụng web, SPA hoặc mobile nào vào hệ thống SSO.
            </Text>

            <VStack gap={2} width="100%">
              <Text weight="semibold">Endpoints dùng chung</Text>
              <pre {...stylex.props(ssoStyles.monoBox)}>
                {[
                  `Issuer:                 ${publicIssuer}`,
                  `Discovery URL:          ${publicIssuer}/.well-known/openid-configuration`,
                  `Authorization Endpoint: ${publicIssuer}/oauth/authorize`,
                  `Token Endpoint:         ${publicIssuer}/oauth/token`,
                  `UserInfo Endpoint:      ${publicIssuer}/oauth/userinfo`,
                  `JWKS URI:               ${publicIssuer}/.well-known/jwks.json`,
                  `End Session (SLO):      ${publicIssuer}/oauth/logout`,
                ].join('\n')}
              </pre>
            </VStack>

            <VStack gap={2} width="100%">
              <div {...stylex.props(ssoStyles.rowBetween)}>
                <Text weight="semibold">Mẫu biến môi trường (.env)</Text>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={copiedKey === 'env' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  label={copiedKey === 'env' ? 'Đã sao chép' : 'Sao chép .env'}
                  onClick={() =>
                    void copyText('env', buildIntegrationEnvSnippet(integrationClient, discovery))
                  }
                />
              </div>
              <pre {...stylex.props(ssoStyles.monoBox)}>
                {buildIntegrationEnvSnippet(integrationClient, discovery)}
              </pre>
            </VStack>
          </VStack>
        ) : null}
      </SsoModalDialog>

      {/* CREATE USER DIALOG */}
      <SsoModalDialog
        open={userModalOpen}
        title="Tạo tài khoản SSO mới"
        onClose={() => setUserModalOpen(false)}
      >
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
          <div {...stylex.props(ssoStyles.rowBetween)}>
            <span />
            <HStack gap={2}>
              <Button type="button" variant="secondary" label="Hủy" onClick={() => setUserModalOpen(false)} />
              <Button type="submit" variant="primary" label="Tạo tài khoản" />
            </HStack>
          </div>
        </form>
      </SsoModalDialog>

      {/* DESTRUCTIVE CONFIRMATION DIALOG */}
      <SsoModalDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? 'Xác nhận thao tác'}
        onClose={() => setConfirmState(null)}
        footer={
          confirmState ? (
            <>
              <Button
                type="button"
                variant="secondary"
                label="Hủy"
                onClick={() => setConfirmState(null)}
              />
              <Button
                type="button"
                variant="primary"
                label={confirmState.confirmLabel}
                onClick={() => {
                  const action = confirmState.onConfirm;
                  setConfirmState(null);
                  void action();
                }}
              />
            </>
          ) : null
        }
      >
        <Text color="secondary">{confirmState?.description}</Text>
      </SsoModalDialog>
    </main>
  );
}
