'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Briefcase,
  ChevronDown,
  GitBranch,
  HardDrive,
  LayoutGrid,
  MessageSquare,
  Package,
  Pin,
  Search,
  SquareCheck,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as stylex from '@stylexjs/stylex';
import type { Role } from '@qsystem/contracts';
import { shellStyles } from './shell.styles';

export type ModuleId =
  | 'qtask'
  | 'qhrm'
  | 'qcrm'
  | 'qsocial'
  | 'qflow'
  | 'qsupply'
  | 'qasset'
  | 'qfinance';

export interface LauncherModule {
  id: ModuleId;
  name: string;
  home: string;
  description: string;
  keywords: string;
  subLabels: readonly string[];
  icon: LucideIcon;
}

export const LAUNCHER_FAVORITES_KEY = 'qsystem:launcher:favorites:v1';

export const APP_MODULES: readonly LauncherModule[] = [
  {
    id: 'qtask',
    name: 'QTask',
    home: '/?muc=tong-quan',
    description: 'Công việc, tiến độ & dự án',
    keywords: 'công việc giao việc dự án nhiệm vụ task project tiến độ quá hạn',
    subLabels: ['Tổng quan', 'Tất cả công việc', 'Công việc của tôi', 'Dự án'],
    icon: SquareCheck,
  },
  {
    id: 'qhrm',
    name: 'QHRM',
    home: '/org?muc=tong-quan',
    description: 'Nhân sự, phòng ban & chấm công',
    keywords: 'nhân sự phòng ban chấm công nghỉ phép nhân viên tuyển dụng danh bạ org hr',
    subLabels: ['Tổng quan', 'Danh bạ nhân sự', 'Phòng ban', 'Chấm công', 'Nghỉ phép'],
    icon: Users,
  },
  {
    id: 'qcrm',
    name: 'QCRM',
    home: '/crm?muc=tong-quan',
    description: 'Khách hàng, bán hàng & marketing',
    keywords: 'khách hàng cơ hội bán hàng báo giá đơn hàng hóa đơn marketing chiến dịch liên hệ doanh thu crm sales',
    subLabels: ['Tổng quan', 'Khách hàng', 'Cơ hội bán hàng', 'Bán hàng & Hóa đơn', 'Marketing'],
    icon: Briefcase,
  },
  {
    id: 'qsocial',
    name: 'QSocial',
    home: '/social',
    description: 'Bảng tin & truyền thông nội bộ',
    keywords: 'bảng tin thông báo chung nhóm chủ đề đã lưu giao tiếp nội bộ social',
    subLabels: ['Bảng tin', 'Thông báo chung', 'Nhóm & chủ đề', 'Đã lưu'],
    icon: MessageSquare,
  },
  {
    id: 'qflow',
    name: 'QFlow',
    home: '/flow?muc=tong-quan',
    description: 'Quy trình duyệt & cổng đơn từ',
    keywords: 'quy trình đơn từ phê duyệt đề xuất thanh toán tạm ứng công tác ủy quyền workflow flow',
    subLabels: ['Tổng quan', 'Đơn của tôi', 'Chờ tôi duyệt', 'Ủy quyền duyệt', 'Cấu hình quy trình'],
    icon: GitBranch,
  },
  {
    id: 'qsupply',
    name: 'QSupply',
    home: '/supply?muc=tong-quan',
    description: 'Hàng hóa tồn kho & mua hàng',
    keywords: 'kho tồn kho xuất nhập tồn sku hàng hóa nhà cung cấp mua hàng po supply inventory',
    subLabels: ['Tổng quan', 'Hàng hóa & Tồn kho', 'Xuất – Nhập – Tồn', 'Nhà cung cấp', 'Mua hàng (PO)'],
    icon: Package,
  },
  {
    id: 'qasset',
    name: 'QAsset',
    home: '/assets?muc=tong-quan',
    description: 'Quản lý tài sản & khấu hao',
    keywords: 'tài sản thiết bị cấp phát thu hồi bảo trì khấu hao đường thẳng asset',
    subLabels: ['Tổng quan', 'Danh sách tài sản', 'Khấu hao đường thẳng', 'Đề xuất từ QFlow'],
    icon: HardDrive,
  },
  {
    id: 'qfinance',
    name: 'QFinance',
    home: '/finance?muc=tong-quan',
    description: 'Sổ quỹ tiền mặt, ngân hàng & thu chi',
    keywords: 'sổ quỹ tiền mặt ngân hàng phiếu thu phiếu chi dòng tiền kế toán finance cashbook',
    subLabels: ['Phiếu Thu / Chi', 'Sổ quỹ & Tài khoản', 'Liên thông chứng từ'],
    icon: Wallet,
  },
];

const ALL_MODULE_IDS: readonly ModuleId[] = APP_MODULES.map((entry) => entry.id);

const BASE_EMPLOYEE_MODULES: readonly ModuleId[] = ['qtask', 'qhrm', 'qsocial', 'qflow', 'qasset'];

const ROLE_MODULE_ALLOWLIST: Record<Role, readonly ModuleId[]> = {
  DIRECTOR: ALL_MODULE_IDS,
  MANAGER: ALL_MODULE_IDS,
  EMPLOYEE: BASE_EMPLOYEE_MODULES,
  HR: BASE_EMPLOYEE_MODULES,
  ACCOUNTANT: [...BASE_EMPLOYEE_MODULES, 'qcrm', 'qsupply', 'qfinance'],
  WAREHOUSE: [...BASE_EMPLOYEE_MODULES, 'qsupply'],
  BUYER: [...BASE_EMPLOYEE_MODULES, 'qsupply'],
  ASSET_MANAGER: BASE_EMPLOYEE_MODULES,
  MARKETER: [...BASE_EMPLOYEE_MODULES, 'qcrm'],
};

/** Folds Vietnamese diacritics and case for forgiving search matching. */
export function foldVietnamese(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Returns whether a user role (or explicit allowlist) may access the module. */
export function canAccessModule(
  moduleId: string,
  role?: Role | string,
  allowedModuleIds?: readonly string[],
): boolean {
  if (allowedModuleIds) {
    return allowedModuleIds.includes(moduleId);
  }
  if (!role) {
    // Standalone shell harness omits `me` (defaults to Quản trị viên).
    return true;
  }
  const allowed = ROLE_MODULE_ALLOWLIST[role as Role];
  return allowed ? allowed.includes(moduleId as ModuleId) : false;
}

function readPinnedIds(): ModuleId[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LAUNCHER_FAVORITES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = new Set<ModuleId>(ALL_MODULE_IDS);
    const seen = new Set<ModuleId>();
    const result: ModuleId[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && valid.has(item as ModuleId) && !seen.has(item as ModuleId)) {
        seen.add(item as ModuleId);
        result.push(item as ModuleId);
      }
    }
    return result;
  } catch {
    return [];
  }
}

function writePinnedIds(ids: readonly ModuleId[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAUNCHER_FAVORITES_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function matchesModuleQuery(mod: LauncherModule, query: string): boolean {
  const rawNeedle = query.trim().toLowerCase();
  if (!rawNeedle) return true;
  const hay = `${mod.name} ${mod.description} ${mod.keywords} ${mod.subLabels.join(' ')}`;
  if (hay.toLowerCase().includes(rawNeedle)) return true;
  const foldedHay = foldVietnamese(hay);
  const foldedNeedle = foldVietnamese(rawNeedle);
  if (foldedHay.includes(foldedNeedle)) return true;
  const tokens = foldedNeedle.split(/\s+/).filter(Boolean);
  return tokens.length > 1 && tokens.every((token) => foldedHay.includes(token));
}

function findMatchedSubLabel(mod: LauncherModule, query: string): string | undefined {
  const needle = foldVietnamese(query.trim());
  if (!needle) return undefined;
  return mod.subLabels.find((label) => {
    const foldedLabel = foldVietnamese(label);
    return foldedLabel.includes(needle) && !foldVietnamese(mod.description).includes(foldedLabel);
  });
}

export interface AppLauncherProps {
  activeModuleId: ModuleId | null;
  activeModuleName: string | null;
  /** Optional custom icon when active context is not a core business module (e.g. Cài đặt, Tài khoản). */
  activeIcon?: React.ReactNode;
  /** Sidebar full-width switcher (Sapphire Enterprise default) or compact topbar trigger. */
  variant?: 'sidebar' | 'topbar';
  role?: Role | string;
  allowedModuleIds?: readonly string[];
  onNavigate?: (module: LauncherModule) => void;
}

export function AppLauncher({
  activeModuleId,
  activeModuleName,
  activeIcon,
  variant = 'sidebar',
  role,
  allowedModuleIds,
  onNavigate,
}: AppLauncherProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [pinnedIds, setPinnedIds] = React.useState<ModuleId[]>(() => readPinnedIds());

  const pinnedHeadingId = React.useId();
  const allHeadingId = React.useId();
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  const closeLauncher = React.useCallback(() => {
    setOpen(false);
    setQuery('');
    requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);

  const handleOpenChange = React.useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery('');
    }
  }, []);

  React.useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    setPinnedIds(readPinnedIds());
    searchInputRef.current?.focus();
  }, [open]);

  // Supplement native `popover="auto"` light dismiss for non-popover environments (such as jsdom)
  // while leaving nested modal `<dialog>` overlays (such as Ctrl+K CommandPalette) untouched.
  React.useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      if (target instanceof Element && target.closest('dialog')) {
        return;
      }
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [open]);

  const togglePin = React.useCallback((id: ModuleId) => {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      writePinnedIds(next);
      return next;
    });
  }, []);

  const permittedModules = React.useMemo(
    () => APP_MODULES.filter((mod) => canAccessModule(mod.id, role, allowedModuleIds)),
    [role, allowedModuleIds],
  );

  const matchingModules = React.useMemo(
    () => permittedModules.filter((mod) => matchesModuleQuery(mod, query)),
    [permittedModules, query],
  );

  const pinnedSet = React.useMemo(() => new Set<ModuleId>(pinnedIds), [pinnedIds]);
  const pinnedModules = React.useMemo(
    () => matchingModules.filter((mod) => pinnedSet.has(mod.id)),
    [matchingModules, pinnedSet],
  );
  const unpinnedModules = React.useMemo(
    () => matchingModules.filter((mod) => !pinnedSet.has(mod.id)),
    [matchingModules, pinnedSet],
  );

  const renderModuleCard = (mod: LauncherModule) => {
    const Icon = mod.icon;
    const isActive = mod.id === activeModuleId;
    const isPinned = pinnedSet.has(mod.id);
    const matchedSub = findMatchedSubLabel(mod, query);

    return (
      <div
        key={mod.id}
        data-module={mod.id}
        data-active={isActive ? 'true' : undefined}
        {...stylex.props(shellStyles.launcherItem, isActive && shellStyles.launcherItemActive)}
      >
        <Link
          href={mod.home}
          prefetch={true}
          aria-current={isActive ? 'page' : undefined}
          {...stylex.props(shellStyles.launcherItemLink)}
          onClick={() => {
            setOpen(false);
            setQuery('');
            onNavigate?.(mod);
          }}
        >
          <span
            aria-hidden="true"
            {...stylex.props(shellStyles.launcherTile, isActive && shellStyles.launcherTileActive)}
          >
            <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span {...stylex.props(shellStyles.launcherItemMeta)}>
            <span {...stylex.props(shellStyles.launcherItemTop)}>
              <span {...stylex.props(shellStyles.launcherItemName)}>{mod.name}</span>
              {isActive ? <Badge variant="info" label="Đang mở" /> : null}
            </span>
            <span {...stylex.props(shellStyles.launcherItemDesc)}>{mod.description}</span>
            {matchedSub ? (
              <span {...stylex.props(shellStyles.launcherItemMatch)}>Chức năng: {matchedSub}</span>
            ) : null}
          </span>
        </Link>
        <IconButton
          variant="ghost"
          size="sm"
          aria-pressed={isPinned}
          label={isPinned ? `Bỏ ghim ${mod.name}` : `Ghim ${mod.name}`}
          icon={<Pin size={16} strokeWidth={1.5} aria-hidden="true" />}
          xstyle={isPinned ? shellStyles.launcherPinActive : undefined}
          onClick={(event) => {
            event.stopPropagation();
            togglePin(mod.id);
          }}
        />
      </div>
    );
  };

  const popoverContent = open ? (
    <div ref={panelRef} {...stylex.props(shellStyles.launcherPanel)}>
      <div {...stylex.props(shellStyles.launcherHeader)}>
        <div {...stylex.props(shellStyles.launcherHeaderTop)}>
          <Text type="supporting" weight="semibold" color="secondary">
            Không gian làm việc
          </Text>
          <IconButton
            variant="ghost"
            size="sm"
            label="Đóng App Launcher"
            icon={<X size={16} strokeWidth={1.5} aria-hidden="true" />}
            onClick={closeLauncher}
          />
        </div>
        <form
          role="search"
          onSubmit={(event) => event.preventDefault()}
          {...stylex.props(shellStyles.searchForm)}
        >
          <TextInput
            ref={searchInputRef}
            type="search"
            label="Tìm ứng dụng hoặc chức năng"
            isLabelHidden
            hasSpellCheck={false}
            hasAutoCorrect={false}
            autoCapitalize="none"
            enterKeyHint="search"
            hasAutoFocus
            hasClear
            width="100%"
            startIcon={<Search size={16} strokeWidth={1.5} aria-hidden="true" />}
            placeholder="Tìm ứng dụng hoặc chức năng"
            value={query}
            onChange={(val) => setQuery(val)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.nativeEvent.isComposing &&
                event.nativeEvent.keyCode !== 229 &&
                query.trim() &&
                matchingModules.length > 0
              ) {
                event.preventDefault();
                bodyRef.current?.querySelector<HTMLAnchorElement>('a')?.click();
              }
            }}
          />
        </form>
      </div>

      <div ref={bodyRef} {...stylex.props(shellStyles.launcherBody)}>
        {matchingModules.length === 0 ? (
          <div
            role="status"
            aria-live="polite"
            aria-label="Kết quả tìm kiếm"
            {...stylex.props(shellStyles.launcherEmpty)}
          >
            <Search size={18} strokeWidth={1.5} aria-hidden="true" />
            <Text as="p" type="supporting" color="secondary" justify="center">
              Không tìm thấy ứng dụng phù hợp với “{query.trim()}”
            </Text>
          </div>
        ) : (
          <>
            {pinnedModules.length > 0 ? (
              <section aria-labelledby={pinnedHeadingId} {...stylex.props(shellStyles.launcherGroup)}>
                <p id={pinnedHeadingId} {...stylex.props(shellStyles.launcherGroupLabel)}>
                  Đã ghim
                </p>
                <div {...stylex.props(shellStyles.launcherList)}>
                  {pinnedModules.map(renderModuleCard)}
                </div>
              </section>
            ) : null}

            {unpinnedModules.length > 0 ? (
              <section aria-labelledby={allHeadingId} {...stylex.props(shellStyles.launcherGroup)}>
                <p id={allHeadingId} {...stylex.props(shellStyles.launcherGroupLabel)}>
                  Tất cả ứng dụng
                </p>
                <div {...stylex.props(shellStyles.launcherList)}>
                  {unpinnedModules.map(renderModuleCard)}
                </div>
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  ) : null;

  const activeModuleDef = APP_MODULES.find((mod) => mod.id === activeModuleId) ?? null;
  const ActiveModIcon = activeModuleDef?.icon ?? LayoutGrid;
  const isSidebarVariant = variant === 'sidebar';

  return (
    <div {...stylex.props(shellStyles.launcherWrap, isSidebarVariant && shellStyles.launcherWrapFull)}>
      <Popover
        isOpen={open}
        onOpenChange={handleOpenChange}
        label="App Launcher"
        role="dialog"
        placement="below"
        alignment="start"
        width={340}
        padding={0}
        hasAutoFocus
        hasCloseButton={false}
        content={popoverContent}
      >
        {(triggerProps) => (
          <button
            ref={(node) => {
              triggerRef.current = node;
              triggerProps.ref(node);
            }}
            type="button"
            data-module={activeModuleId ?? 'system'}
            aria-label="Mở App Launcher"
            aria-haspopup={triggerProps['aria-haspopup']}
            aria-expanded={triggerProps['aria-expanded']}
            aria-controls={triggerProps['aria-controls']}
            onClick={triggerProps.onClick}
            {...stylex.props(
              shellStyles.launcherTrigger,
              isSidebarVariant && shellStyles.launcherTriggerSidebar,
            )}
          >
            <span aria-hidden="true" {...stylex.props(shellStyles.launcherTriggerIcon)}>
              {activeIcon ?? <ActiveModIcon size={17} strokeWidth={1.6} aria-hidden="true" />}
            </span>
            <span {...stylex.props(shellStyles.launcherTriggerName)}>
              {activeModuleName ?? 'QSystem'}
            </span>
            {isSidebarVariant ? (
              <ChevronDown
                size={15}
                strokeWidth={1.6}
                aria-hidden="true"
                {...stylex.props(shellStyles.launcherChevron)}
              />
            ) : null}
          </button>
        )}
      </Popover>
    </div>
  );
}
