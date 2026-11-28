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
  Search,
  Settings,
  SquareCheck,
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
  DropdownMenuDivider,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@astryxdesign/core/DropdownMenu';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Kbd } from '@astryxdesign/core/Kbd';
import { LinkProvider } from '@astryxdesign/core/Link';
import { MobileNavToggle } from '@astryxdesign/core/MobileNav';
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
import { apiFetch, clearApiCache, setAccessToken } from '../../lib/api/client';
import { useSession } from '../../lib/auth/session-context';
import { shellStyles } from './shell.styles';

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** `pathname` or `pathname?muc` key that marks this entry as current. */
  match?: string;
  count?: number;
}

interface ModuleDef {
  id: string;
  name: string;
  home: string;
  navLabel: string;
  nav: NavItem[];
}

interface BusinessModuleDef extends ModuleDef {
  id: ModuleId;
}

interface WorkspaceProfile {
  id: string;
  name: string;
  plan: string;
}

const WORKSPACES: WorkspaceProfile[] = [
  { id: 'qts', name: 'QTS Workspace', plan: 'Gói doanh nghiệp' },
];

const MODULE_NAV_BY_ID: Record<ModuleId, { navLabel: string; nav: NavItem[] }> = {
  qtask: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/?muc=tong-quan', icon: Home, match: '/?tong-quan' },
      { label: 'Tất cả công việc', href: '/', icon: SquareCheck, match: '/' },
      { label: 'Công việc của tôi', href: '/tasks', icon: Check, match: '/tasks' },
      { label: 'Lịch biểu', href: '/calendar', icon: CalendarDays, match: '/calendar' },
      { label: 'Phân tích', href: '/analytics', icon: BarChart3, match: '/analytics' },
      { label: 'Dự án', href: '/projects', icon: Folder, match: '/projects' },
    ],
  },
  qhrm: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/org?muc=tong-quan', icon: Home, match: '/org?tong-quan' },
      { label: 'Danh bạ nhân sự', href: '/org', icon: UserRound, match: '/org' },
      { label: 'Phòng ban', href: '/org?muc=phong-ban', icon: Building2, match: '/org?phong-ban' },
      { label: 'Chấm công', href: '/org?muc=cham-cong', icon: Clock, match: '/org?cham-cong' },
      { label: 'Nghỉ phép', href: '/org?muc=nghi-phep', icon: CalendarCheck, match: '/org?nghi-phep' },
      { label: 'Bảng lương', href: '/org?muc=bang-luong', icon: Banknote, match: '/org?bang-luong' },
      { label: 'Tuyển dụng', href: '/org?muc=tuyen-dung', icon: Briefcase, match: '/org?tuyen-dung' },
      { label: 'Hiệu suất & Đào tạo', href: '/org?muc=hieu-suat', icon: Award, match: '/org?hieu-suat' },
      { label: 'Báo cáo HRM', href: '/org?muc=bao-cao', icon: BarChart3, match: '/org?bao-cao' },
    ],
  },
  qcrm: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Tổng quan', href: '/crm?muc=tong-quan', icon: Home, match: '/crm?tong-quan' },
      { label: 'Khách hàng', href: '/crm', icon: Building2, match: '/crm' },
      { label: 'Cơ hội bán hàng', href: '/crm?muc=co-hoi', icon: Target, match: '/crm?co-hoi' },
      { label: 'Liên hệ', href: '/crm?muc=lien-he', icon: Phone, match: '/crm?lien-he' },
      { label: 'Báo cáo', href: '/crm?muc=bao-cao', icon: LineChart, match: '/crm?bao-cao' },
    ],
  },
  qsocial: {
    navLabel: 'Điều hướng',
    nav: [
      { label: 'Bảng tin', href: '/social', icon: Newspaper, match: '/social' },
      { label: 'Thông báo chung', href: '/social?muc=thong-bao', icon: Megaphone, match: '/social?thong-bao' },
      { label: 'Nhóm & chủ đề', href: '/social?muc=nhom', icon: Hash, match: '/social?nhom' },
      { label: 'Sự kiện', href: '/social?muc=su-kien', icon: CalendarDays, match: '/social?su-kien' },
      { label: 'Đã lưu', href: '/social?muc=da-luu', icon: Bookmark, match: '/social?da-luu' },
    ],
  },
};

const MODULES: BusinessModuleDef[] = APP_MODULES.map((entry) => ({
  id: entry.id,
  name: entry.name,
  home: entry.home,
  ...MODULE_NAV_BY_ID[entry.id],
}));

const SYSTEM_NAV: ModuleDef = {
  id: 'system',
  name: 'QSystem',
  home: '/files',
  navLabel: 'Điều hướng',
  nav: [
    { label: 'Tài liệu', href: '/files', icon: FileText, match: '/files' },
    { label: 'Thông báo', href: '/notifications', icon: Bell, match: '/notifications' },
  ],
};

const ACCOUNT_NAV: ModuleDef = {
  id: 'account',
  name: 'Tài khoản',
  home: '/account',
  navLabel: 'Điều hướng',
  nav: [
    { label: 'Thông tin cá nhân', href: '/account', icon: User, match: '/account' },
  ],
};

const SETTING_NAV: ModuleDef = {
  id: 'setting',
  name: 'Cài đặt',
  home: '/setting',
  navLabel: 'Điều hướng',
  nav: [
    { label: 'Giao diện hiển thị', href: '/setting', icon: Palette, match: '/setting' },
    { label: 'Bảo mật & đăng nhập', href: '/setting?muc=bao-mat', icon: KeyRound, match: '/setting?bao-mat' },
    { label: 'Thông báo', href: '/setting?muc=thong-bao', icon: Bell, match: '/setting?thong-bao' },
  ],
};

const SHORTCUTS: NavItem[] = [
  { label: 'Tìm kiếm', href: '#search', icon: Search },
  { label: 'Tài liệu', href: '/files', icon: FileText, match: '/files' },
  { label: 'Thông báo', href: '/notifications', icon: Bell, match: '/notifications' },
];

const PAGE_TITLES: Record<string, [string, string]> = {
  '/files': ['QSystem', 'Tài liệu'],
  '/notifications': ['QSystem', 'Thông báo'],
  '/account': ['QSystem', 'Thông tin cá nhân'],
};

function normalizePathname(pathname: string): string {
  if (!pathname) return '/';
  if (pathname !== '/' && pathname.endsWith('/')) return pathname.slice(0, -1);
  return pathname;
}

function matchesRoute(pathname: string, base: string): boolean {
  if (base === '/') return pathname === '/';
  return pathname === base || pathname.startsWith(`${base}/`);
}

function activeModule(pathname: string): BusinessModuleDef | null {
  const clean = normalizePathname(pathname);
  if (
    matchesRoute(clean, '/') ||
    matchesRoute(clean, '/tasks') ||
    matchesRoute(clean, '/calendar') ||
    matchesRoute(clean, '/analytics') ||
    matchesRoute(clean, '/projects')
  ) {
    return MODULES[0];
  }
  return MODULES.find((entry) => entry.id !== 'qtask' && matchesRoute(clean, entry.home)) ?? null;
}

function resolvePageTitle(pathname: string): [string, string] | undefined {
  for (const [route, title] of Object.entries(PAGE_TITLES)) {
    if (matchesRoute(pathname, route)) return title;
  }
  return undefined;
}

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

export function AppWorkspaceShell({ children, me: propMe, allowedModuleIds }: AppWorkspaceShellProps) {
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
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Redirect cleanly to login even if API is offline in preview.
    } finally {
      setAccessToken(null);
      clearApiCache();
      if (typeof window !== 'undefined') {
        try {
          for (const key of Object.keys(window.localStorage)) {
            if (key.startsWith('qsystem:')) {
              window.localStorage.removeItem(key);
            }
          }
        } catch {
          // Ignore storage errors in restricted contexts.
        }
      }
      if (typeof document !== 'undefined') {
        const secureFlag =
          typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
        for (const cookiePath of ['/', '/api/auth', '/auth']) {
          document.cookie = `refresh_token=; path=${cookiePath}; max-age=0; SameSite=Lax${secureFlag}`;
        }
        document.cookie = `qsystem_logged_out=1; path=/; max-age=86400; SameSite=Lax${secureFlag}`;
      }
      window.location.assign('/login');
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
      <span {...stylex.props(shellStyles.mobileBrandName)}>QSystem</span>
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
      <DropdownMenuDivider />
      <DropdownMenuItem
        label="Tìm nhanh (Ctrl K)"
        icon={<Search size={16} strokeWidth={1.5} aria-hidden="true" />}
        onClick={() => {
          setNavOpen(false);
          setPaletteOpen(true);
        }}
      />
      <DropdownMenuItem
        label="Cài đặt không gian"
        href="/setting"
        icon={<Settings size={16} strokeWidth={1.5} aria-hidden="true" />}
        onClick={() => setNavOpen(false)}
      />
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
            <span {...stylex.props(shellStyles.searchTriggerLabel)}>Tìm trong QSystem</span>
          </Button>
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
                label="Đăng xuất"
                variant="destructive"
                icon={<LogOut size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={handleLogout}
              />
            </DropdownMenuGroup>
          </DropdownMenu>
          <MobileNavToggle xstyle={shellStyles.coarseTouchTarget} />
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
            {children}
          </div>
        </AppShell>

        <GlobalCommandHost
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          role={me?.role}
          allowedModuleIds={allowedModuleIds}
        />
      </MessengerProvider>
    </LinkProvider>
  );
}
