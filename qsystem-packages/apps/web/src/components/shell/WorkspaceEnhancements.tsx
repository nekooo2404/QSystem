'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  Circle,
  ExternalLink,
  FolderKanban,
  KeyRound,
  Lock,
  Menu,
  Newspaper,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  SquareCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { APP_MODULES, canAccessModule, type ModuleId } from './AppLauncher';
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
      <div role="alert" className="qts-commercial-banner qts-commercial-banner--readonly">
        <div className="qts-commercial-banner-text">
          <ShieldAlert size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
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
          className="qts-commercial-banner-cta"
        >
          Liên hệ gia hạn trên SSO <ExternalLink size={12} aria-hidden="true" />
        </a>
      </div>
    );
  }

  if (commercial.commercialStatus === 'GRACE_PERIOD') {
    return (
      <div role="status" className="qts-commercial-banner qts-commercial-banner--grace">
        <div className="qts-commercial-banner-text">
          <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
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
            className="qts-commercial-banner-cta"
          >
            Xem gói trên SSO <ExternalLink size={12} aria-hidden="true" />
          </a>
        ) : null}
      </div>
    );
  }

  if (isAdmin && commercial.seatWarning && commercial.seatLimit) {
    return (
      <div role="status" className="qts-commercial-banner qts-commercial-banner--seat">
        <div className="qts-commercial-banner-text">
          <AlertTriangle size={15} color="#d97706" aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>
            Sắp đạt giới hạn nhân sự: <strong>{commercial.activeSeats}/{commercial.seatLimit}</strong> chỗ ngồi đang hoạt động.
          </span>
        </div>
        <a
          href={`${SSO_PORTAL_URL}/#/governance`}
          target="_blank"
          rel="noopener noreferrer"
          className="qts-commercial-banner-cta"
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
    <section aria-label="Hướng dẫn thiết lập doanh nghiệp" className="qts-onboarding-card">
      <div className="qts-onboarding-header">
        <div className="qts-onboarding-title">
          <Sparkles size={16} style={{ color: 'var(--color-accent)', flexShrink: 0 }} aria-hidden="true" />
          <span>Thiết lập nhanh doanh nghiệp ({steps.filter((s) => s.done).length}/3 bước sẵn sàng)</span>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Ẩn hướng dẫn thiết lập"
          className="qts-onboarding-dismiss"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="qts-onboarding-grid">
        {steps.map((step) => (
          <div key={step.id} className="qts-onboarding-step">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0 }}>
              {step.done ? (
                <CheckCircle2 size={16} color="#16a34a" style={{ marginTop: '2px', flexShrink: 0 }} aria-hidden="true" />
              ) : (
                <Circle size={16} style={{ marginTop: '2px', flexShrink: 0, color: 'var(--color-text-secondary)' }} aria-hidden="true" />
              )}
              <div style={{ minWidth: 0 }}>
                <div className="qts-onboarding-step-title">{step.title}</div>
                <p className="qts-onboarding-step-desc">{step.desc}</p>
              </div>
            </div>
            <div>
              {step.external ? (
                <a
                  href={step.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="qts-onboarding-cta"
                >
                  {step.cta} <ExternalLink size={12} aria-hidden="true" />
                </a>
              ) : (
                <Link href={step.href} className="qts-onboarding-cta">
                  {step.cta} <ArrowRight size={12} aria-hidden="true" />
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
    <div className="qts-access-gate">
      <div className="qts-access-gate-head">
        <div className="qts-access-gate-icon">
          <Lock size={20} aria-hidden="true" />
        </div>
        <div style={{ minWidth: 0 }}>
          <h2 className="qts-access-gate-title">
            Phân hệ {modMeta?.name ?? moduleId.toUpperCase()} chưa được mở quyền
          </h2>
          <p className="qts-access-gate-subtitle">
            {modMeta?.description ?? 'Phân hệ doanh nghiệp trên QSystem'}
          </p>
        </div>
      </div>

      <p className="qts-access-gate-desc">
        {isTenantUpgrade
          ? 'Gói dịch vụ hiện tại của doanh nghiệp chưa bao gồm phân hệ này. Yêu cầu của bạn sẽ được chuyển trực tiếp tới Quản trị hệ thống (Global Admin) để phê duyệt nâng cấp.'
          : 'Doanh nghiệp đã kích hoạt phân hệ này, nhưng tài khoản của bạn chưa được cấp quyền truy cập. Yêu cầu sẽ được gửi tới Chủ doanh nghiệp / Quản trị ứng dụng để duyệt 1-click.'}
      </p>

      {submitted ? (
        <div className="qts-access-gate-success">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
            <CheckCircle2 size={16} aria-hidden="true" /> Yêu cầu đã được ghi nhận trên SSO!
          </div>
          <p style={{ margin: '6px 0 0', lineHeight: 1.45 }}>
            Quản trị viên sẽ nhận được yêu cầu trong hàng chờ <strong>Quản trị phân quyền</strong>. Ngay sau khi
            được duyệt, phân hệ này sẽ tự động mở mà không cần cài đặt lại.
          </p>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: '12px', marginBottom: '12px' }}>
          <label className="qts-access-gate-label">
            Lý do cần truy cập (tùy chọn)
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={`Ví dụ: Cần truy cập ${modMeta?.name ?? moduleId} để phối hợp công việc nhóm...`}
              className="qts-access-gate-textarea"
            />
          </label>
          <div className="qts-access-gate-actions">
            <button type="submit" disabled={submitting} className="qts-access-gate-primary">
              <Send size={14} aria-hidden="true" />
              {submitting ? 'Đang gửi yêu cầu...' : 'Gửi yêu cầu mở quyền'}
            </button>
            <Link href={fallbackHref} className="qts-access-gate-secondary">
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
  const lightDismissProps = { closedby: 'any' } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      {...lightDismissProps}
      aria-labelledby={titleId}
      className="qts-myday-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
          onClose();
        }
      }}
    >
      <aside ref={sheetRef} className="qts-myday-sheet">
        <div className="qts-myday-grabber" aria-hidden="true" />
        <div className="qts-myday-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <Sun size={18} color="#d97706" aria-hidden="true" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div id={titleId} className="qts-myday-title">Hôm nay của tôi</div>
              <div className="qts-myday-sub">Xin chào, {userName}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng Hôm nay"
            className="qts-myday-close"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="qts-myday-body">
          <section>
            <div className="qts-myday-sec-head">
              <h3 className="qts-myday-sec-title">Công việc được giao ({tasks.length})</h3>
              <Link href="/tasks" onClick={onClose} className="qts-myday-sec-link">
                Xem tất cả →
              </Link>
            </div>
            {loadingTasks ? (
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                Đang tải công việc...
              </p>
            ) : tasks.length === 0 ? (
              <div className="qts-myday-empty">Bạn chưa có công việc tồn đọng nào hôm nay.</div>
            ) : (
              <div style={{ display: 'grid', gap: '8px' }}>
                {tasks.map((t) => (
                  <Link
                    key={t.id}
                    href={`/tasks?task=${t.id}`}
                    onClick={onClose}
                    className="qts-myday-item"
                  >
                    <div style={{ fontSize: '13.5px', fontWeight: 600 }}>{t.title}</div>
                    <div
                      style={{
                        marginTop: '4px',
                        fontSize: '12px',
                        color: 'var(--color-text-secondary)',
                        display: 'flex',
                        gap: '8px',
                      }}
                    >
                      {t.status ? <span>{t.status}</span> : null}
                      {t.dueDate ? <span>· Hạn: {formatShortDate(t.dueDate)}</span> : null}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="qts-myday-sec-head">
              <h3 className="qts-myday-sec-title">Thông báo chưa đọc ({unreadNotifs.length})</h3>
              <Link href="/notifications" onClick={onClose} className="qts-myday-sec-link">
                Trung tâm thông báo →
              </Link>
            </div>
            {unreadNotifs.length === 0 ? (
              <div className="qts-myday-empty">Không có thông báo mới chưa đọc.</div>
            ) : (
              <div style={{ display: 'grid', gap: '8px' }}>
                {unreadNotifs.map((n) => (
                  <div key={n.id} className="qts-myday-notif">
                    <Bell size={14} style={{ color: 'var(--color-accent)', marginTop: '2px', flexShrink: 0 }} aria-hidden="true" />
                    <span>
                      {String(n.payload?.title || n.payload?.message || n.payload?.body || n.payload?.text || 'Thông báo hệ thống')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="qts-myday-sso-box">
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '10px' }}>
              Cổng SSO &amp; Bảo mật tài khoản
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
                  className="qts-myday-action qts-myday-action--accent"
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <RefreshCw size={14} aria-hidden="true" />
                    {syncingPerms ? 'Đang đồng bộ quyền...' : 'Làm mới quyền từ SSO ngay'}
                  </span>
                </button>
              ) : null}
              <a
                href={SSO_PORTAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="qts-myday-action"
              >
                <span>Chuyển ứng dụng trên SSO Hub</span>
                <ExternalLink size={14} style={{ color: 'var(--color-text-secondary)', flexShrink: 0 }} aria-hidden="true" />
              </a>
              <a
                href={`${SSO_PORTAL_URL}/#/workspace`}
                target="_blank"
                rel="noopener noreferrer"
                className="qts-myday-action"
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <KeyRound size={14} style={{ color: 'var(--color-accent)', flexShrink: 0 }} aria-hidden="true" />
                  Cài đặt Passkey / MFA &amp; Phiên đăng nhập
                </span>
                <ExternalLink size={14} style={{ color: 'var(--color-text-secondary)', flexShrink: 0 }} aria-hidden="true" />
              </a>
            </div>
          </section>
        </div>
      </aside>
    </dialog>
  );
}

export function MobileBottomNav({
  pathname,
  role,
  allowedModuleIds,
  taskCount,
  unreadCount,
  myDayOpen,
  navOpen,
  onOpenMyDay,
  onOpenMenu,
}: {
  pathname: string;
  role?: string;
  allowedModuleIds?: readonly string[];
  taskCount?: number | null;
  unreadCount: number;
  myDayOpen: boolean;
  navOpen: boolean;
  onOpenMyDay: () => void;
  onOpenMenu: () => void;
}) {
  const canHrm = canAccessModule('qhrm', role, allowedModuleIds);
  const canSocial = canAccessModule('qsocial', role, allowedModuleIds);
  const canCrm = canAccessModule('qcrm', role, allowedModuleIds);

  const slot3 = canHrm
    ? { href: '/org', label: 'Nhân sự', matchPrefix: '/org', icon: Users }
    : { href: '/projects', label: 'Dự án', matchPrefix: '/projects', icon: FolderKanban };

  const slot4 = canSocial
    ? { href: '/social', label: 'Bảng tin', matchPrefix: '/social', icon: Newspaper }
    : canCrm
      ? { href: '/crm', label: 'Khách hàng', matchPrefix: '/crm', icon: Briefcase }
      : { href: '/calendar', label: 'Lịch', matchPrefix: '/calendar', icon: CalendarDays };

  const Slot3Icon = slot3.icon;
  const Slot4Icon = slot4.icon;

  const isTasksActive = !myDayOpen && !navOpen && (pathname === '/' || pathname.startsWith('/tasks'));
  const isSlot3Active = !myDayOpen && !navOpen && pathname.startsWith(slot3.matchPrefix);
  const isSlot4Active = !myDayOpen && !navOpen && pathname.startsWith(slot4.matchPrefix);

  return (
    <nav aria-label="Điều hướng nhanh di động" className="qts-mobile-tabbar qts-glass-chrome" data-testid="qsystem-mobile-tabbar">
      <Link
        href="/tasks"
        className="qts-mobile-tab"
        aria-current={isTasksActive ? 'page' : undefined}
      >
        {isTasksActive ? <span className="qts-mobile-tab-active-dot" aria-hidden="true" /> : null}
        <span className="qts-mobile-tab-pill">
          <SquareCheck size={20} strokeWidth={1.75} aria-hidden="true" />
          {taskCount && taskCount > 0 ? (
            <span className="qts-mobile-tab-badge" aria-label={`${taskCount} công việc`}>
              {taskCount > 99 ? '99+' : taskCount}
            </span>
          ) : null}
        </span>
        <span className="qts-mobile-tab-label">Công việc</span>
      </Link>

      <button
        type="button"
        className="qts-mobile-tab"
        data-active={myDayOpen ? 'true' : undefined}
        aria-expanded={myDayOpen}
        onClick={onOpenMyDay}
      >
        {myDayOpen ? <span className="qts-mobile-tab-active-dot" aria-hidden="true" /> : null}
        <span className="qts-mobile-tab-pill">
          <Sun size={20} strokeWidth={1.75} aria-hidden="true" />
          {unreadCount > 0 ? (
            <span className="qts-mobile-tab-badge" aria-label={`${unreadCount} thông báo mới`}>
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          ) : null}
        </span>
        <span className="qts-mobile-tab-label">Hôm nay</span>
      </button>

      <Link
        href={slot3.href}
        className="qts-mobile-tab"
        aria-current={isSlot3Active ? 'page' : undefined}
      >
        {isSlot3Active ? <span className="qts-mobile-tab-active-dot" aria-hidden="true" /> : null}
        <span className="qts-mobile-tab-pill">
          <Slot3Icon size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="qts-mobile-tab-label">{slot3.label}</span>
      </Link>

      <Link
        href={slot4.href}
        className="qts-mobile-tab"
        aria-current={isSlot4Active ? 'page' : undefined}
      >
        {isSlot4Active ? <span className="qts-mobile-tab-active-dot" aria-hidden="true" /> : null}
        <span className="qts-mobile-tab-pill">
          <Slot4Icon size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="qts-mobile-tab-label">{slot4.label}</span>
      </Link>

      <button
        type="button"
        className="qts-mobile-tab"
        data-active={navOpen ? 'true' : undefined}
        aria-expanded={navOpen}
        aria-label="Mở menu điều hướng"
        onClick={onOpenMenu}
      >
        {navOpen ? <span className="qts-mobile-tab-active-dot" aria-hidden="true" /> : null}
        <span className="qts-mobile-tab-pill">
          <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="qts-mobile-tab-label">Menu</span>
      </button>
    </nav>
  );
}
