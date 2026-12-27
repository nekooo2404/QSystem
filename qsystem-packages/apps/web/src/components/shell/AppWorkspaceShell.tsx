'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Award,
  Banknote,
  BarChart3,
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  FileText,
  Folder,
  Hash,
  Home,
  KeyRound,
  LineChart,
  LogOut,
  Megaphone,
  MoreHorizontal,
  Newspaper,
  Palette,
  Phone,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SquareCheck,
  Sun,
  Target,
  User,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { AppShell } from '@astryxdesign/core/AppShell';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { Button } from '@astryxdesign/core/Button';
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@astryxdesign/core/DropdownMenu';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Kbd } from '@astryxdesign/core/Kbd';
import { LinkProvider } from '@astryxdesign/core/Link';
import { SideNav, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { TopNav } from '@astryxdesign/core/TopNav';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { toast } from '../ui';
import { AppLauncher, APP_MODULES, canAccessModule, type ModuleId } from './AppLauncher';
import { GlobalCommandHost } from '../search/GlobalCommandHost';
import { MessengerHeaderPopover, MessengerProvider } from '../qsocial/MessengerDock';
import { NotificationPopover } from './NotificationPopover';
import { loadStoredWorkspaceId, saveStoredWorkspaceId } from '../qtask/qtask.storage';
import { listTasksPage } from '../../lib/adapters/tasks.adapter';
import {
  countUnread,
  formatRole,
  markAllRead,
  markRead,
  startPolling,
  type NotificationItem,
} from '../../lib/adapters/notifications.adapter';
import { apiFetch, clearApiCache } from '../../lib/api/client';
import { useSession } from '../../lib/auth/session-context';
import { shellStyles } from './shell.styles';
import {
  CommercialStatusBanner,
  GuidedAccessGate,
  isSafeLogoUrl,
  MobileBottomNav,
  MyDayDrawer,
  OwnerOnboardingChecklist,
  type MyEntitlementsResponse,
} from './WorkspaceEnhancements';
import { PwaSupport } from './PwaSupport';

import {
  ACCOUNT_NAV,
  activeModule,
  matchesRoute,
  MODULES,
  normalizePathname,
  resolvePageTitle,
  SETTING_NAV,
  SHORTCUTS,
  SYSTEM_NAV,
  WORKSPACES,
  type BusinessModuleDef,
  type ModuleDef,
  type NavItem,
  type WorkspaceProfile,
} from '../../shared/layout/navigation-config';

function AppLink({
  to: _to,
  prefetch = true,
  ...props
}: React.ComponentProps<typeof Link> & { to?: unknown }) {
  return <Link prefetch={prefetch} {...props} />;
}

export interface AppWorkspaceShellProps {
  children: React.ReactNode;
  /** Confirmed session from SessionGuard; the account menu shows its role. */
  me?: MeResponse;
  /** Optional explicit module allowlist overriding role defaults. */
  allowedModuleIds?: readonly string[];
}

export function AppWorkspaceShell({ children, me: propMe, allowedModuleIds: propAllowedModuleIds }: AppWorkspaceShellProps) {
  const { me: sessionMe } = useSession();
  const me = sessionMe ?? propMe;
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isBelowLg = useMediaQuery('(width < 1024px)', false);
  const isCompactTopBar = useMediaQuery('(width < 640px)', false);

  const [items, setItems] = React.useState<NotificationItem[]>([]);
  const [myTaskCount, setMyTaskCount] = React.useState<number | null>(null);
  const [workspace, setWorkspace] = React.useState<WorkspaceProfile>(WORKSPACES[0]);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [markingAllNotifs, setMarkingAllNotifs] = React.useState(false);
  const [navOpen, setNavOpen] = React.useState(false);
  const [logoError, setLogoError] = React.useState(false);
  const [entitlements, setEntitlements] = React.useState<MyEntitlementsResponse | null>(null);
  const [myDayOpen, setMyDayOpen] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    const loadEntitlements = async () => {
      try {
        const data = await apiFetch<MyEntitlementsResponse>('/api/registry/my-entitlements');
        if (active && data) setEntitlements(data);
      } catch {
        try {
          const pub = await apiFetch<MyEntitlementsResponse>('/api/registry/entitlements');
          if (active && pub) setEntitlements(pub);
        } catch {
          // Best-effort: preserve defaults if registry is temporarily unreachable
        }
      }
    };
    void loadEntitlements();
    const timer = window.setInterval(() => void loadEntitlements(), 120_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [me?.id]);

  const allowedModuleIds = React.useMemo<readonly string[] | undefined>(() => {
    if (propAllowedModuleIds) return propAllowedModuleIds;
    if (!entitlements || !entitlements.enforced) return undefined;
    const userMods = entitlements.viewer?.effectiveModules;
    if (Array.isArray(userMods)) return userMods;
    return entitlements.enabledModules;
  }, [propAllowedModuleIds, entitlements]);

  const isEntitlementAdmin = Boolean(
    entitlements?.viewer?.companyOwner || entitlements?.viewer?.appAdmin || me?.role === 'DIRECTOR',
  );
  // QTS-First Co-branding: QTS logo always stays anchored first; tenant logo appears beside it as a lockup
  const tenantLogoSrc = isSafeLogoUrl(entitlements?.commercial?.logoUrl)
    ? entitlements!.commercial!.logoUrl!
    : null;
  const [tenantLogoError, setTenantLogoError] = React.useState(false);
  React.useEffect(() => {
    setTenantLogoError(false);
  }, [tenantLogoSrc]);
  const ssoPortalBaseUrl = (
    process.env.NEXT_PUBLIC_SSO_PORTAL_URL || 'https://sso.qtsgroup.vn'
  ).replace(/\/+$/, '');

  const cleanPathname = normalizePathname(pathname);
  const module = activeModule(cleanPathname);
  const contextualNav =
    module ??
    (matchesRoute(cleanPathname, '/setting')
      ? SETTING_NAV
      : matchesRoute(cleanPathname, '/account')
        ? ACCOUNT_NAV
        : SYSTEM_NAV);
  const section = searchParams?.get('muc');
  const normalizedSection =
    (matchesRoute(cleanPathname, '/account') && section === 'ho-so') ||
    (matchesRoute(cleanPathname, '/setting') && section === 'giao-dien')
      ? null
      : section;
  const matchKey = normalizedSection ? `${cleanPathname}?${normalizedSection}` : cleanPathname;

  React.useEffect(() => startPolling(setItems), []);

  React.useEffect(() => {
    if (!me?.id) {
      setMyTaskCount(null);
      return;
    }
    let active = true;
    const loadMyTaskCount = () => {
      void listTasksPage({ assigneeId: me.id, page: 1, pageSize: 1 }).then(
        (result) => {
          if (active) setMyTaskCount(Math.max(0, result.total));
        },
        () => {
          if (active) setMyTaskCount(null);
        },
      );
    };
    loadMyTaskCount();
    const refresh = () => loadMyTaskCount();
    window.addEventListener('qsystem:task-created', refresh);
    return () => {
      active = false;
      window.removeEventListener('qsystem:task-created', refresh);
    };
  }, [me?.id]);

  React.useEffect(() => {
    setNavOpen(false);
    setNotifOpen(false);
  }, [pathname, section]);

  React.useEffect(() => {
    if (!isBelowLg) {
      setNavOpen(false);
    }
  }, [isBelowLg]);

  React.useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    const idlePrefetch = () => {
      const routes = ['/tasks', '/', '/projects'];
      if (canAccessModule('qhrm', me?.role, allowedModuleIds)) routes.push('/org');
      if (canAccessModule('qcrm', me?.role, allowedModuleIds)) routes.push('/crm');
      if (canAccessModule('qsocial', me?.role, allowedModuleIds)) routes.push('/social');
      routes.forEach((route) => {
        try {
          router.prefetch(route);
        } catch {
          // prefetch is best-effort
        }
      });
    };
    if (typeof window !== 'undefined') {
      const win = window as unknown as {
        requestIdleCallback?: (cb: () => void) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        const handle = win.requestIdleCallback(idlePrefetch);
        return () => {
          if (typeof win.cancelIdleCallback === 'function') {
            win.cancelIdleCallback(handle);
          }
        };
      } else {
        const timeout = setTimeout(idlePrefetch, 200);
        return () => clearTimeout(timeout);
      }
    }
  }, [router, me?.role, allowedModuleIds]);

  React.useEffect(() => {
    const savedId = loadStoredWorkspaceId();
    if (!savedId) return;
    const match = WORKSPACES.find((item) => item.id === savedId);
    if (match) setWorkspace(match);
  }, []);

  React.useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === 'string' && detail.trim()) {
        toast.info(detail);
      }
    };
    window.addEventListener('qsystem:toast', onToast);
    return () => window.removeEventListener('qsystem:toast', onToast);
  }, []);

  async function handleMarkNotificationRead(item: NotificationItem) {
    if (item.readAt) return;
    try {
      const updated = await markRead(item.id);
      setItems((prev) =>
        prev.map((entry) =>
          entry.id === item.id ? { ...entry, readAt: updated?.readAt ?? new Date().toISOString() } : entry,
        ),
      );
    } catch {
      toast.error('Không cập nhật được trạng thái thông báo.');
    }
  }

  async function handleMarkAllNotificationsRead() {
    if (markingAllNotifs) return;
    setMarkingAllNotifs(true);
    try {
      const result = await markAllRead();
      const readAt = result?.readAt ?? new Date().toISOString();
      setItems((prev) => prev.map((entry) => (entry.readAt ? entry : { ...entry, readAt })));
    } catch {
      toast.error('Không đánh dấu đã đọc được toàn bộ thông báo.');
    } finally {
      setMarkingAllNotifs(false);
    }
  }

  async function handleLogout() {
    let ssoLogoutUrl: string | undefined;
    try {
      const res = await apiFetch<{ ok?: boolean; ssoLogoutUrl?: string }>('/api/auth/logout', {
        method: 'POST',
      });
      if (typeof res?.ssoLogoutUrl === 'string' && res.ssoLogoutUrl.trim()) {
        ssoLogoutUrl = res.ssoLogoutUrl.trim();
      }
    } catch {
      // Redirect cleanly to login even if API is offline in preview.
    } finally {
      clearApiCache();
      if (typeof window !== 'undefined') {
        try {
          for (const key of Object.keys(window.localStorage)) {
            if (key.startsWith('qsystem:')) {
              window.localStorage.removeItem(key);
            }
          }
          window.sessionStorage.removeItem('qsystem_sso_auto_retry');
        } catch {
          // Ignore storage errors in restricted contexts.
        }
      }
      if (typeof document !== 'undefined') {
        const secureFlag =
          typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
        for (const cookiePath of ['/', '/api/auth', '/auth']) {
          document.cookie = `refresh_token=; path=${cookiePath}; max-age=0; SameSite=Lax${secureFlag}`;
          document.cookie = `qsystem_csrf=; path=${cookiePath}; max-age=0; SameSite=Lax${secureFlag}`;
        }
        document.cookie = `qsystem_logged_out=1; path=/; max-age=86400; SameSite=Lax${secureFlag}`;
      }
      window.location.assign(ssoLogoutUrl ?? '/login?logged_out=1');
    }
  }

  const unread = countUnread(items);
  const normalizedMatchKey = cleanPathname.startsWith('/social/groups/')
    ? '/social?nhom'
    : cleanPathname.startsWith('/social/profile/')
      ? '/social'
      : matchKey;
  const current = contextualNav.nav.find((item) => item.match === normalizedMatchKey);
  const crumb =
    resolvePageTitle(cleanPathname) ??
    [
      contextualNav.name,
      cleanPathname.startsWith('/social/profile/')
        ? 'Trang cá nhân'
        : (current?.label ?? contextualNav.nav[0].label),
    ];
  const contextualHrefs = new Set(contextualNav.nav.map((item) => item.href));
  const visibleShortcuts = SHORTCUTS.filter(
    (item) =>
      !contextualHrefs.has(item.href) &&
      !(matchesRoute(cleanPathname, '/account') && item.href === '/notifications'),
  );
  const userName = me?.name || 'Người dùng';
  const userRole = me ? formatRole(me.role) : 'Thành viên';

  const renderNavItem = (item: NavItem) => {
    const Icon = item.icon;
    const count = item.href === '/tasks' ? myTaskCount : item.count;
    if (item.href === '#search') {
      return (
        <SideNavItem
          key={item.label}
          label={item.label}
          icon={<Icon size={18} strokeWidth={1.5} aria-hidden="true" />}
          onClick={() => {
            setNavOpen(false);
            setPaletteOpen(true);
          }}
        />
      );
    }
    return (
      <SideNavItem
        key={item.label}
        label={item.label}
        href={item.href}
        icon={<Icon size={18} strokeWidth={1.5} aria-hidden="true" />}
        isSelected={item.match === normalizedMatchKey}
        endContent={count !== null && count !== undefined && count > 0 ? <Badge variant="info" label={count} /> : undefined}
        onClick={() => setNavOpen(false)}
      />
    );
  };

  const mobileTopHeading = (
    <div {...stylex.props(shellStyles.mobileBrandRow)}>
      <span aria-hidden="true" {...stylex.props(shellStyles.mobileBrandIcon)}>
        Q
      </span>
      <span {...stylex.props(shellStyles.mobileBrandName)}>{crumb[1] || 'QSystem'}</span>
    </div>
  );

  const sideNavHeader = (
    <div {...stylex.props(shellStyles.brandHeaderRow)}>
      <span
        role="img"
        aria-label="Logo QTS"
        data-fallback={logoError ? 'true' : undefined}
        {...stylex.props(shellStyles.brandMark, logoError && shellStyles.brandMarkFallback)}
      >
        {logoError ? (
          'Q'
        ) : (
          <img
            src="/qts-logo.png"
            alt=""
            width={32}
            height={32}
            decoding="async"
            {...stylex.props(shellStyles.brandImg)}
            onError={() => setLogoError(true)}
          />
        )}
      </span>
      {tenantLogoSrc && !tenantLogoError ? (
        <>
          <span aria-hidden="true" style={{ fontSize: 12, opacity: 0.5, fontWeight: 600 }}>
            ×
          </span>
          <img
            src={tenantLogoSrc}
            alt="Logo doanh nghiệp"
            width={26}
            height={26}
            decoding="async"
            style={{
              width: 26,
              height: 26,
              objectFit: 'contain',
              borderRadius: 6,
              backgroundColor: '#ffffff',
              padding: 2,
              flexShrink: 0,
            }}
            onError={() => setTenantLogoError(true)}
          />
        </>
      ) : null}
      <span {...stylex.props(shellStyles.brandName)}>QSystem</span>
    </div>
  );

  const workspaceMenu = (
    <DropdownMenu
      placement="below"
      alignment="start"
      aria-label="Không gian làm việc"
      renderTrigger={(triggerProps) => (
        <button
          {...triggerProps}
          type="button"
          aria-label={`Chọn không gian làm việc: ${workspace.name}`}
          {...stylex.props(shellStyles.workspaceTrigger)}
        >
          <span aria-hidden="true" {...stylex.props(shellStyles.workspaceIconBox)}>
            <Building2 size={18} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span {...stylex.props(shellStyles.workspaceText)}>
            <span {...stylex.props(shellStyles.workspaceName)}>{workspace.name}</span>
            <span {...stylex.props(shellStyles.workspacePlan)}>{workspace.plan}</span>
          </span>
          <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    >
      <DropdownMenuRadioGroup
        value={workspace.id}
        label="Không gian làm việc"
        onChange={(nextId) => {
          const selected = WORKSPACES.find((item) => item.id === nextId);
          if (!selected) return;
          setWorkspace(selected);
          saveStoredWorkspaceId(selected.id);
          toast.info(`Đã chuyển sang ${selected.name}`);
        }}
      >
        {WORKSPACES.map((item) => (
          <DropdownMenuRadioItem
            key={item.id}
            value={item.id}
            label={item.name}
            icon={<Building2 size={16} strokeWidth={1.5} aria-hidden="true" />}
          />
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  );

  const sideNavFooter = (
    <div {...stylex.props(shellStyles.sideFooterRow)}>
      <Avatar name={userName} src={me?.avatarUrl ?? undefined} size={32} tooltip={false} />
      <div {...stylex.props(shellStyles.sideFooterMeta)}>
        <span {...stylex.props(shellStyles.sideFooterName)}>{userName}</span>
        <span {...stylex.props(shellStyles.sideFooterRole)}>{userRole}</span>
      </div>
      <IconButton
        href="/account"
        variant="ghost"
        size="sm"
        label="Tài khoản của tôi"
        icon={<MoreHorizontal size={18} strokeWidth={1.5} aria-hidden="true" />}
        onClick={() => setNavOpen(false)}
      />
    </div>
  );

  const topNavNode = (
    <TopNav
      label="Điều hướng trên cùng"
      heading={isBelowLg ? mobileTopHeading : undefined}
      startContent={
        <div {...stylex.props(shellStyles.topStartCluster)}>
          <div {...stylex.props(shellStyles.breadcrumbWrap)}>
            <Breadcrumbs label="Breadcrumb">
              <BreadcrumbItem href="/?muc=tong-quan">
                <span aria-label="Trang chủ" {...stylex.props(shellStyles.breadcrumbHomeLink)}>
                  <Home size={15} strokeWidth={1.6} aria-hidden="true" />
                </span>
              </BreadcrumbItem>
              <BreadcrumbItem href={contextualNav.home}>{crumb[0]}</BreadcrumbItem>
              <BreadcrumbItem isCurrent>{crumb[1]}</BreadcrumbItem>
            </Breadcrumbs>
          </div>
        </div>
      }
      endContent={
        <div {...stylex.props(shellStyles.topEndCluster)}>
          <DropdownMenu
            placement="below"
            alignment="end"
            aria-label="Tạo nhanh"
            renderTrigger={(triggerProps) => (
              <Button
                {...triggerProps}
                variant="primary"
                size="sm"
                isIconOnly={isCompactTopBar}
                label="Tạo nhanh"
                icon={<Plus size={16} strokeWidth={1.8} aria-hidden="true" />}
                xstyle={shellStyles.coarseTouchTarget}
              >
                {isCompactTopBar ? null : 'Tạo nhanh'}
              </Button>
            )}
          >
            <DropdownMenuGroup title="Tạo nhanh">
              {me?.role === 'DIRECTOR' || me?.role === 'MANAGER' ? (
                <DropdownMenuItem
                  href="/?giao-viec=1"
                  label="Giao việc mới"
                  icon={<SquareCheck size={16} strokeWidth={1.5} aria-hidden="true" />}
                />
              ) : null}
              <DropdownMenuItem
                href="/org?muc=nghi-phep&tao-don=1"
                label="Gửi đơn nghỉ phép"
                icon={<CalendarCheck size={16} strokeWidth={1.5} aria-hidden="true" />}
              />
              <DropdownMenuItem
                href="/calendar?them-su-kien=1"
                label="Thêm sự kiện lịch"
                icon={<CalendarDays size={16} strokeWidth={1.5} aria-hidden="true" />}
              />
              {canAccessModule('qcrm', me?.role, allowedModuleIds) ? (
                <DropdownMenuItem
                  href="/crm?tao-khach-hang=1"
                  label="Thêm khách hàng"
                  icon={<Building2 size={16} strokeWidth={1.5} aria-hidden="true" />}
                />
              ) : null}
              {canAccessModule('qsocial', me?.role, allowedModuleIds) ? (
                <DropdownMenuItem
                  href="/social?dang-bai=1"
                  label="Đăng bài bảng tin"
                  icon={<Newspaper size={16} strokeWidth={1.5} aria-hidden="true" />}
                />
              ) : null}
            </DropdownMenuGroup>
          </DropdownMenu>
          <Button
            variant="secondary"
            size="sm"
            isIconOnly={isCompactTopBar}
            label="Tìm mọi thứ trong QSystem"
            icon={<Search size={16} strokeWidth={1.5} aria-hidden="true" />}
            xstyle={shellStyles.coarseTouchTarget}
            endContent={
              isCompactTopBar ? undefined : (
                <span {...stylex.props(shellStyles.searchTriggerKbd)}>
                  <Kbd keys="mod+k" />
                </span>
              )
            }
            onClick={() => setPaletteOpen(true)}
          >
            <span {...stylex.props(shellStyles.searchTriggerLabel)}>Tìm nhanh</span>
          </Button>
          {!isBelowLg ? (
            <Button
              variant="secondary"
              size="sm"
              isIconOnly={isCompactTopBar}
              label="Hôm nay của tôi"
              icon={<Sun size={16} strokeWidth={1.6} aria-hidden="true" />}
              xstyle={shellStyles.coarseTouchTarget}
              onClick={() => setMyDayOpen(true)}
            >
              {isCompactTopBar ? null : 'Hôm nay'}
            </Button>
          ) : null}
          <MessengerHeaderPopover />
          <NotificationPopover
            items={items}
            unread={unread}
            open={notifOpen}
            onOpenChange={setNotifOpen}
            markingAll={markingAllNotifs}
            onMarkRead={(item) => void handleMarkNotificationRead(item)}
            onMarkAllRead={() => void handleMarkAllNotificationsRead()}
          />
          <DropdownMenu
            placement="below"
            alignment="end"
            aria-label="Tài khoản"
            renderTrigger={(triggerProps) => (
              <button
                {...triggerProps}
                type="button"
                aria-label="Tài khoản"
                {...stylex.props(shellStyles.accountTrigger)}
              >
                <Avatar name={userName} src={me?.avatarUrl ?? undefined} size={32} tooltip={false} />
              </button>
            )}
          >
            <DropdownMenuGroup title={`${userName} · ${userRole}`}>
              <DropdownMenuItem
                href="/account"
                label="Trang tài khoản"
                icon={<User size={16} strokeWidth={1.5} aria-hidden="true" />}
              />
              <DropdownMenuItem
                href="/setting"
                label="Cài đặt"
                icon={<Settings size={16} strokeWidth={1.5} aria-hidden="true" />}
              />
              <DropdownMenuItem
                label="Trung tâm Bảo mật QTS"
                icon={<KeyRound size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => window.open(`${ssoPortalBaseUrl}/#/security`, '_blank', 'noopener,noreferrer')}
              />
              <DropdownMenuItem
                label="Trạng thái & Tin cậy QTS"
                icon={<ShieldCheck size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => window.open(`${ssoPortalBaseUrl}/trust`, '_blank', 'noopener,noreferrer')}
              />
              <DropdownMenuItem
                label="Đăng xuất"
                variant="destructive"
                icon={<LogOut size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={handleLogout}
              />
            </DropdownMenuGroup>
          </DropdownMenu>
        </div>
      }
    />
  );

  const sideModuleIcon =
    contextualNav.id === 'setting' ? (
      <Settings size={17} strokeWidth={1.6} aria-hidden="true" />
    ) : contextualNav.id === 'account' ? (
      <User size={17} strokeWidth={1.6} aria-hidden="true" />
    ) : undefined;

  const sideNavTopContent = (
    <div {...stylex.props(shellStyles.sideTopStack)}>
      {workspaceMenu}
      <div {...stylex.props(shellStyles.sideModuleBlock)}>
        <p {...stylex.props(shellStyles.sideEyebrow)}>Phân hệ</p>
        <AppLauncher
          variant="sidebar"
          activeModuleId={module?.id ?? null}
          activeModuleName={module?.name ?? contextualNav.name}
          activeIcon={sideModuleIcon}
          role={me?.role}
          allowedModuleIds={allowedModuleIds}
          onNavigate={() => setNavOpen(false)}
        />
      </div>
    </div>
  );

  const sideNavNode = (
    <SideNav
      aria-label="Điều hướng chính"
      header={sideNavHeader}
      topContent={sideNavTopContent}
      footer={sideNavFooter}
    >
      <SideNavSection title={contextualNav.navLabel}>
        {contextualNav.nav.map(renderNavItem)}
      </SideNavSection>
      <SideNavSection title="Lối tắt">
        {visibleShortcuts.map(renderNavItem)}
      </SideNavSection>
    </SideNav>
  );

  return (
    <LinkProvider component={AppLink}>
      <MessengerProvider me={me}>
        <AppShell
          variant="elevated"
          height="fill"
          contentPadding={0}
          mobileNav={{
            breakpoint: 'lg',
            isOpen: navOpen,
            onOpenChange: setNavOpen,
            hasToggle: false,
          }}
          topNav={topNavNode}
          sideNav={sideNavNode}
        >
          <div id="qs-main-content" tabIndex={-1} {...stylex.props(shellStyles.mainTarget)}>
            <CommercialStatusBanner commercial={entitlements?.commercial} isAdmin={isEntitlementAdmin} />
            {entitlements?.enforced &&
            module &&
            allowedModuleIds &&
            !allowedModuleIds.includes(module.id) ? (
              <GuidedAccessGate
                moduleId={module.id}
                entitlements={entitlements}
                fallbackHref={
                  APP_MODULES.find((m) => allowedModuleIds.includes(m.id))?.home ?? '/account'
                }
              />
            ) : (
              <>
                <OwnerOnboardingChecklist
                  entitlements={entitlements}
                  isAdmin={isEntitlementAdmin}
                  isHomeRoute={cleanPathname === '/' || cleanPathname === '/tasks'}
                />
                {children}
              </>
            )}
          </div>
        </AppShell>

        <GlobalCommandHost
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          role={me?.role}
          allowedModuleIds={allowedModuleIds}
        />

        <MyDayDrawer
          open={myDayOpen}
          onClose={() => setMyDayOpen(false)}
          userId={me?.id}
          userName={userName}
          notifications={items}
          onRefreshEntitlements={async () => {
            try {
              const data = await apiFetch<MyEntitlementsResponse>('/api/registry/my-entitlements');
              if (data) setEntitlements(data);
            } catch {
              // ignore
            }
          }}
        />

        <MobileBottomNav
          pathname={cleanPathname}
          role={me?.role}
          allowedModuleIds={allowedModuleIds}
          taskCount={myTaskCount}
          unreadCount={unread}
          myDayOpen={myDayOpen}
          navOpen={navOpen}
          onOpenMyDay={() => {
            setNavOpen(false);
            setMyDayOpen(true);
          }}
          onOpenMenu={() => {
            setMyDayOpen(false);
            setNavOpen((prev) => !prev);
          }}
        />
        <PwaSupport />
      </MessengerProvider>
    </LinkProvider>
  );
}

