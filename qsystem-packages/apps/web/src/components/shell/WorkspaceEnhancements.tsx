'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Circle,
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { APP_MODULES, type ModuleId } from './AppLauncher';
import { listTasksPage } from '../../lib/adapters/tasks.adapter';
import type { NotificationItem } from '../../lib/adapters/notifications.adapter';
import { apiFetch } from '../../lib/api/client';
import { toast } from '../ui';

export interface CommercialProfileSummary {
  commercialStatus: 'ACTIVE' | 'GRACE_PERIOD' | 'READ_ONLY';
  seatLimit: number | null;
  activeSeats: number;
  seatWarning: boolean;
  expiresAt: string | null;
  gracePeriodDays: number;
  graceEndsAt: string | null;
  allowedEmailDomains: string[];
  logoUrl: string | null;
  primaryColor: string | null;
}

export interface MyEntitlementsResponse {
  enforced: boolean;
  tenantSlug?: string;
  productCode?: string;
  governanceMode: string;
  activeProductCount?: number;
  productEnabled?: boolean;
  enabledModules: string[];
  enabledFeatures: string[];
  commercial?: CommercialProfileSummary | null;
  viewer?: {
    email?: string | null;
    fullName?: string;
    companyOwner: boolean;
    appAdmin: boolean;
    appRole: string;
    effectiveModules: string[];
    effectiveFeatures: string[];
  };
}

const SSO_PORTAL_URL = 'https://sso.qtsgroup.vn';
const ONBOARDING_DISMISS_KEY = 'qsystem:owner-onboarding:dismissed:v1';

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function isSafeLogoUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('/');
}

export function CommercialStatusBanner({
  commercial,
  isAdmin,
}: {
  commercial?: CommercialProfileSummary | null;
  isAdmin: boolean;
}) {
  if (!commercial) return null;

  if (commercial.commercialStatus === 'READ_ONLY') {
    return (
      <div
        role="alert"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '10px 18px',
          background: '#fef2f2',
          borderBottom: '1px solid #fecaca',
          color: '#991b1b',
          fontSize: '13px',
          lineHeight: 1.45,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <ShieldAlert size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>
            <strong>Chế độ Chỉ đọc (Read-Only):</strong> Gói dịch vụ đã quá thời hạn gia hạn
            {commercial.graceEndsAt ? ` (${formatShortDate(commercial.graceEndsAt)})` : ''}. Bạn vẫn có thể xem
            và tra cứu dữ liệu; các thao tác tạo/chỉnh sửa tạm khóa cho đến khi gia hạn.
          </span>
        </div>
        <a
          href={`${SSO_PORTAL_URL}/#/governance`}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '5px 12px',
            borderRadius: '8px',
            background: '#991b1b',
            color: '#ffffff',
            fontWeight: 600,
            fontSize: '12px',
            textDecoration: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          Liên hệ gia hạn trên SSO <ExternalLink size={12} />
        </a>
      </div>
    );
  }

  if (commercial.commercialStatus === 'GRACE_PERIOD') {
    return (
      <div
        role="status"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '10px 18px',
          background: '#fffbeb',
          borderBottom: '1px solid #fde68a',
          color: '#92400e',
          fontSize: '13px',
          lineHeight: 1.45,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>
            <strong>Đang trong thời gian gia hạn (Grace Period):</strong> Gói dịch vụ đã hết hạn vào{' '}
            {formatShortDate(commercial.expiresAt)}. Hệ thống vẫn hoạt động đầy đủ đến{' '}
            <strong>{formatShortDate(commercial.graceEndsAt)}</strong> trước khi chuyển sang chế độ Chỉ đọc.
          </span>
        </div>
        {isAdmin ? (
          <a
            href={`${SSO_PORTAL_URL}/#/governance`}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 12px',
              borderRadius: '8px',
              background: '#b45309',
              color: '#ffffff',
              fontWeight: 600,
              fontSize: '12px',
              textDecoration: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            Xem gói trên SSO <ExternalLink size={12} />
          </a>
        ) : null}
      </div>
    );
  }

  if (isAdmin && commercial.seatWarning && commercial.seatLimit) {
    return (
      <div
        role="status"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '8px 18px',
          background: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          color: '#334155',
          fontSize: '12.5px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertTriangle size={15} color="#d97706" aria-hidden="true" />
          <span>
            Sắp đạt giới hạn nhân sự: <strong>{commercial.activeSeats}/{commercial.seatLimit}</strong> chỗ ngồi đang hoạt động.
          </span>
        </div>
        <a
          href={`${SSO_PORTAL_URL}/#/governance`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: '#2563eb', fontWeight: 600, textDecoration: 'none', fontSize: '12px' }}
        >
          Quản lý hạn mức →
        </a>
      </div>
    );
  }

  return null;
}

export function OwnerOnboardingChecklist({
  entitlements,
  isAdmin,
  isHomeRoute,
}: {
  entitlements: MyEntitlementsResponse | null;
  isAdmin: boolean;
  isHomeRoute: boolean;
}) {
  const [dismissed, setDismissed] = React.useState(true);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(ONBOARDING_DISMISS_KEY);
      setDismissed(saved === '1');
    } catch {
      setDismissed(false);
    }
  }, []);

  if (!isAdmin || !isHomeRoute || dismissed || !entitlements) return null;

  const activeSeats = entitlements.commercial?.activeSeats ?? 0;
  const enabledCount = entitlements.enabledModules?.length ?? 0;

  const steps = [
    {
      id: 'modules',
      done: enabledCount > 0,
      title: '1. Kiểm tra phân hệ & trần quyền doanh nghiệp',
      desc: enabledCount > 0
        ? `Đã kích hoạt ${enabledCount} phân hệ trong gói QSystem của doanh nghiệp.`
        : 'Kiểm tra các phân hệ đã được cấp phép trên SSO Portal.',
      href: `${SSO_PORTAL_URL}/#/governance`,
      external: true,
      cta: 'Mở Quản trị SSO',
    },
    {
      id: 'employees',
      done: activeSeats > 1,
      title: '2. Thêm nhân sự vào danh bạ QHRM',
      desc: activeSeats > 1
        ? `Hiện có ${activeSeats} tài khoản nhân sự đang đồng bộ hai chiều với SSO.`
        : 'Thêm nhân viên đầu tiên trong QHRM để tự động cấp tài khoản đăng nhập một lần.',
      href: '/org?muc=danh-ba',
      external: false,
      cta: 'Vào QHRM',
    },
    {
      id: 'security',
      done: false,
      title: '3. Phân quyền ứng dụng & thiết lập Passkey/MFA',
      desc: 'Cấp quyền từng phân hệ cho nhân sự và bảo vệ tài khoản bằng Passkey hoặc Authenticator.',
      href: `${SSO_PORTAL_URL}/#/governance`,
      external: true,
      cta: 'Phân quyền ngay',
    },
  ];

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(ONBOARDING_DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <section
      aria-label="Hướng dẫn thiết lập doanh nghiệp"
      style={{
        margin: '14px 20px 4px',
        padding: '16px 18px',
        borderRadius: '14px',
        border: '1px solid #e2e8f0',
        background: 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)',
        boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Sparkles size={16} color="#2563eb" aria-hidden="true" />
          <strong style={{ fontSize: '14px', color: '#0f172a' }}>
            Thiết lập nhanh doanh nghiệp ({steps.filter((s) => s.done).length}/3 bước sẵn sàng)
          </strong>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Ẩn hướng dẫn thiết lập"
          style={{
            border: 'none',
            background: 'transparent',
            color: '#64748b',
            cursor: 'pointer',
            padding: '4px',
            borderRadius: '6px',
            display: 'inline-flex',
          }}
        >
          <X size={16} />
        </button>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
          gap: '10px',
        }}
      >
        {steps.map((step) => (
          <div
            key={step.id}
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
              {step.done ? (
                <CheckCircle2 size={16} color="#16a34a" style={{ marginTop: '2px', flexShrink: 0 }} />
              ) : (
                <Circle size={16} color="#94a3b8" style={{ marginTop: '2px', flexShrink: 0 }} />
              )}
              <div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{step.title}</div>
                <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#475569', lineHeight: 1.45 }}>
                  {step.desc}
                </p>
              </div>
            </div>
            <div>
              {step.external ? (
                <a
                  href={step.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: '#2563eb',
                    textDecoration: 'none',
                  }}
                >
                  {step.cta} <ExternalLink size={12} />
                </a>
              ) : (
                <Link
                  href={step.href}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: '#2563eb',
                    textDecoration: 'none',
                  }}
                >
                  {step.cta} <ArrowRight size={12} />
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function GuidedAccessGate({
  moduleId,
  entitlements,
  fallbackHref,
}: {
  moduleId: ModuleId;
  entitlements: MyEntitlementsResponse;
  fallbackHref: string;
}) {
  const [reason, setReason] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [submitted, setSubmitted] = React.useState<{ id?: string; requestScope?: string } | null>(null);

  const modMeta = APP_MODULES.find((m) => m.id === moduleId);
  const tenantModules = new Set((entitlements.enabledModules ?? []).map((m) => m.toLowerCase()));
  const isTenantUpgrade = !tenantModules.has(moduleId.toLowerCase());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ id?: string; requestScope?: string }>('/api/registry/access-requests', {
        method: 'POST',
        body: JSON.stringify({
          moduleCode: moduleId,
          reason: reason.trim() || `Yêu cầu mở quyền phân hệ ${modMeta?.name ?? moduleId}`,
        }),
      });
      setSubmitted(res ?? { requestScope: isTenantUpgrade ? 'TENANT_PACKAGE_UPGRADE' : 'USER_FEATURE_ACCESS' });
      toast.success('Đã gửi yêu cầu mở quyền thành công.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không gửi được yêu cầu mở quyền.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      style={{
        maxWidth: '560px',
        margin: '56px auto',
        padding: '28px',
        borderRadius: '16px',
        border: '1px solid #e2e8f0',
        background: '#ffffff',
        boxShadow: '0 4px 16px rgba(15, 23, 42, 0.05)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
        <div
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '12px',
            background: '#eff6ff',
            color: '#1d4ed8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Lock size={20} />
        </div>
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>
            Phân hệ {modMeta?.name ?? moduleId.toUpperCase()} chưa được mở quyền
          </h2>
          <p style={{ margin: '3px 0 0', fontSize: '13px', color: '#475569' }}>
            {modMeta?.description ?? 'Phân hệ doanh nghiệp trên QSystem'}
          </p>
        </div>
      </div>

      <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: '#334155', lineHeight: 1.55 }}>
        {isTenantUpgrade
          ? 'Gói dịch vụ hiện tại của doanh nghiệp chưa bao gồm phân hệ này. Yêu cầu của bạn sẽ được chuyển trực tiếp tới Quản trị hệ thống (Global Admin) để phê duyệt nâng cấp.'
          : 'Doanh nghiệp đã kích hoạt phân hệ này, nhưng tài khoản của bạn chưa được cấp quyền truy cập. Yêu cầu sẽ được gửi tới Chủ doanh nghiệp / Quản trị ứng dụng để duyệt 1-click.'}
      </p>

      {submitted ? (
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '12px',
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            color: '#166534',
            fontSize: '13px',
            marginBottom: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
            <CheckCircle2 size={16} /> Yêu cầu đã được ghi nhận trên SSO!
          </div>
          <p style={{ margin: '6px 0 0', lineHeight: 1.45 }}>
            Quản trị viên sẽ nhận được yêu cầu trong hàng chờ <strong>Quản trị phân quyền</strong>. Ngay sau khi
            được duyệt, phân hệ này sẽ tự động mở mà không cần cài đặt lại.
          </p>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: '12px', marginBottom: '16px' }}>
          <label style={{ display: 'grid', gap: '6px', fontSize: '13px', fontWeight: 500, color: '#334155' }}>
            Lý do cần truy cập (tùy chọn)
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={`Ví dụ: Cần truy cập ${modMeta?.name ?? moduleId} để phối hợp công việc nhóm...`}
              style={{
                width: '100%',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                padding: '10px 12px',
                fontSize: '13px',
                fontFamily: 'inherit',
                resize: 'vertical',
                boxSizing: 'border-box',
              }}
            />
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="submit"
              disabled={submitting}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 16px',
                borderRadius: '10px',
                border: 'none',
                background: '#2563eb',
                color: '#ffffff',
                fontWeight: 600,
                fontSize: '13px',
                cursor: submitting ? 'not-allowed' : 'pointer',
                opacity: submitting ? 0.7 : 1,
              }}
            >
              <Send size={14} />
              {submitting ? 'Đang gửi yêu cầu...' : 'Gửi yêu cầu mở quyền'}
            </button>
            <Link
              href={fallbackHref}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '9px 14px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#334155',
                fontWeight: 500,
                fontSize: '13px',
                textDecoration: 'none',
              }}
            >
              Quay về không gian được phép
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}

interface QuickTaskSummary {
  id: string;
  title: string;
  status?: string;
  dueDate?: string | null;
}

export function MyDayDrawer({
  open,
  onClose,
  userId,
  userName,
  notifications,
  onRefreshEntitlements,
}: {
  open: boolean;
  onClose: () => void;
  userId?: string;
  userName: string;
  notifications: NotificationItem[];
  onRefreshEntitlements?: () => Promise<void> | void;
}) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const sheetRef = React.useRef<HTMLElement>(null);
  const titleId = React.useId();
  const [syncingPerms, setSyncingPerms] = React.useState(false);

  React.useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      if (!el.open && typeof el.showModal === 'function') {
        el.showModal();
      }
    } else if (el.open && typeof el.close === 'function') {
      el.close();
    }
  }, [open]);
  const [tasks, setTasks] = React.useState<QuickTaskSummary[]>([]);
  const [loadingTasks, setLoadingTasks] = React.useState(false);

  React.useEffect(() => {
    if (!open || !userId) return;
    let active = true;
    setLoadingTasks(true);
    void listTasksPage({ assigneeId: userId, page: 1, pageSize: 8 }).then(
      (res) => {
        if (!active) return;
        const rows = (res?.items ?? []).map((t) => ({
          id: String(t.id),
          title: String(t.title ?? 'Công việc'),
          status: typeof t.status === 'string' ? t.status : undefined,
          dueDate: typeof t.dueDate === 'string' ? t.dueDate : null,
        }));
        setTasks(rows);
        setLoadingTasks(false);
      },
      () => {
        if (active) setLoadingTasks(false);
      },
    );
    return () => {
      active = false;
    };
  }, [open, userId]);

  if (!open) return null;

  const unreadNotifs = notifications.filter((n) => !n.readAt).slice(0, 6);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
          onClose();
        }
      }}
      style={{
        inset: 0,
        width: '100dvw',
        height: '100svh',
        maxWidth: 'none',
        maxHeight: 'none',
        margin: 0,
        padding: 0,
        border: 0,
        background: 'rgba(15, 23, 42, 0.36)',
        display: 'flex',
        justifyContent: 'flex-end',
        overscrollBehavior: 'contain',
      }}
    >
      <aside
        ref={sheetRef}
        style={{
          width: 'min(420px, 92dvw)',
          height: '100svh',
          background: '#ffffff',
          boxShadow: '-8px 0 32px rgba(15, 23, 42, 0.14)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '18px 20px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Sun size={18} color="#d97706" />
            <div>
              <div id={titleId} style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>Hôm nay của tôi</div>
              <div style={{ fontSize: '12px', color: '#64748b' }}>Xin chào, {userName}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng Hôm nay"
            style={{
              border: 'none',
              background: '#f1f5f9',
              color: '#334155',
              width: '30px',
              height: '30px',
              borderRadius: '8px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'grid', gap: '18px', alignContent: 'start' }}>
          <section>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '12.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#475569' }}>
                Công việc được giao ({tasks.length})
              </h3>
              <Link href="/tasks" onClick={onClose} style={{ fontSize: '12px', fontWeight: 600, color: '#2563eb', textDecoration: 'none' }}>
                Xem tất cả →
              </Link>
            </div>
            {loadingTasks ? (
              <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>Đang tải công việc...</p>
            ) : tasks.length === 0 ? (
              <div style={{ padding: '14px', borderRadius: '10px', background: '#f8fafc', fontSize: '13px', color: '#64748b' }}>
                Bạn chưa có công việc tồn đọng nào hôm nay.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '8px' }}>
                {tasks.map((t) => (
                  <Link
                    key={t.id}
                    href={`/tasks?task=${t.id}`}
                    onClick={onClose}
                    style={{
                      display: 'block',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid #e2e8f0',
                      textDecoration: 'none',
                      color: '#0f172a',
                      background: '#ffffff',
                    }}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 600 }}>{t.title}</div>
                    <div style={{ marginTop: '4px', fontSize: '11.5px', color: '#64748b', display: 'flex', gap: '8px' }}>
                      {t.status ? <span>{t.status}</span> : null}
                      {t.dueDate ? <span>· Hạn: {formatShortDate(t.dueDate)}</span> : null}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '12.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#475569' }}>
                Thông báo chưa đọc ({unreadNotifs.length})
              </h3>
              <Link href="/notifications" onClick={onClose} style={{ fontSize: '12px', fontWeight: 600, color: '#2563eb', textDecoration: 'none' }}>
                Trung tâm thông báo →
              </Link>
            </div>
            {unreadNotifs.length === 0 ? (
              <div style={{ padding: '14px', borderRadius: '10px', background: '#f8fafc', fontSize: '13px', color: '#64748b' }}>
                Không có thông báo mới chưa đọc.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '8px' }}>
                {unreadNotifs.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                      fontSize: '12.5px',
                      color: '#1e293b',
                      display: 'flex',
                      gap: '8px',
                      alignItems: 'flex-start',
                    }}
                  >
                    <Bell size={14} color="#2563eb" style={{ marginTop: '2px', flexShrink: 0 }} />
                    <span>{String(n.payload?.title || n.payload?.message || n.payload?.body || n.payload?.text || 'Thông báo hệ thống')}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section style={{ padding: '14px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a', marginBottom: '8px' }}>
              Cổng SSO & Bảo mật tài khoản
            </div>
            <div style={{ display: 'grid', gap: '8px' }}>
              {onRefreshEntitlements ? (
                <button
                  type="button"
                  disabled={syncingPerms}
                  onClick={async () => {
                    setSyncingPerms(true);
                    try {
                      await onRefreshEntitlements();
                      toast.success('Đã đồng bộ lại quyền phân hệ mới nhất từ SSO.');
                    } finally {
                      setSyncingPerms(false);
                    }
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: '#1d4ed8',
                    cursor: syncingPerms ? 'wait' : 'pointer',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <RefreshCw size={13} />
                    {syncingPerms ? 'Đang đồng bộ quyền...' : 'Làm mới quyền từ SSO ngay'}
                  </span>
                </button>
              ) : null}
              <a
                href={SSO_PORTAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  color: '#0f172a',
                  textDecoration: 'none',
                }}
              >
                <span>Chuyển ứng dụng trên SSO Hub</span>
                <ExternalLink size={13} color="#64748b" />
              </a>
              <a
                href={`${SSO_PORTAL_URL}/#/workspace`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  color: '#0f172a',
                  textDecoration: 'none',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <KeyRound size={13} color="#2563eb" /> Cài đặt Passkey / MFA & Phiên đăng nhập
                </span>
                <ExternalLink size={13} color="#64748b" />
              </a>
            </div>
          </section>
        </div>
      </aside>
    </dialog>
  );
}
