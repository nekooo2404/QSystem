'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Briefcase,
  ChevronRight,
  FileText,
  Folder,
  MessageSquare,
  Plus,
  SquareCheck,
  Users,
} from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import {
  CommandPalette,
  CommandPaletteInput,
} from '@astryxdesign/core/CommandPalette';
import { useHotkeys } from '@astryxdesign/core/hooks';
import { Kbd } from '@astryxdesign/core/Kbd';
import { VStack } from '@astryxdesign/core/VStack';
import type { SearchSource, SearchableItem } from '@astryxdesign/core/Typeahead';
import * as stylex from '@stylexjs/stylex';
import { SearchResultSchema, type Role } from '@qsystem/contracts';
import { apiFetch } from '../../lib/api/client';
import { canAccessModule, foldVietnamese } from '../shell/AppLauncher';
import { shellStyles } from '../shell/shell.styles';

const DEBOUNCE_MS = 250;

interface Hit {
  id: string;
  title: string;
}

interface PaletteAuxData {
  group: string;
  href: string;
  hint?: string;
  keywords?: string;
  icon: React.ReactNode;
  boldLabel?: boolean;
  hasChevron?: boolean;
}

type PaletteSearchItem = SearchableItem<PaletteAuxData>;

function toHits(hits: Array<Record<string, unknown>>): Hit[] {
  return hits.flatMap((hit) =>
    typeof hit.id === 'string' && typeof hit.title === 'string' ? [{ id: hit.id, title: hit.title }] : [],
  );
}

function matchesText(hay: string, query: string): boolean {
  const needle = query.trim();
  if (!needle) return true;
  return hay.toLowerCase().includes(needle.toLowerCase()) || foldVietnamese(hay).includes(foldVietnamese(needle));
}

function matchesItem(item: PaletteSearchItem, query: string): boolean {
  const aux = item.auxiliaryData;
  return matchesText(`${item.label} ${aux?.hint ?? ''} ${aux?.keywords ?? ''}`, query);
}

interface LocalStoreConfig {
  key: string;
  hint: string;
  href: (label: string) => string;
  kind: 'task' | 'folder' | 'user' | 'doc';
  moduleId?: string;
}

const LOCAL_STORE_CONFIGS: readonly LocalStoreConfig[] = [
  { key: 'qsystem:tasks:v1', hint: 'QTask', href: (q) => `/?q=${encodeURIComponent(q)}`, kind: 'task', moduleId: 'qtask' },
  { key: 'qsystem:projects:v1', hint: 'Dự án', href: (q) => `/projects?q=${encodeURIComponent(q)}`, kind: 'folder', moduleId: 'qtask' },
  { key: 'qsystem:org:users:v1', hint: 'Nhân sự', href: (q) => `/org?q=${encodeURIComponent(q)}`, kind: 'user', moduleId: 'qhrm' },
  { key: 'qsystem:org:depts:v1', hint: 'Phòng ban', href: (q) => `/org?q=${encodeURIComponent(q)}`, kind: 'folder', moduleId: 'qhrm' },
  { key: 'qsystem:crm:customers:v1', hint: 'QCRM', href: (q) => `/crm?q=${encodeURIComponent(q)}`, kind: 'user', moduleId: 'qcrm' },
  { key: 'qsystem:files:list:v1', hint: 'Tài liệu', href: (q) => `/files?q=${encodeURIComponent(q)}`, kind: 'doc' },
  { key: 'qsystem:files:folders:v1', hint: 'Thư mục', href: (q) => `/files?q=${encodeURIComponent(q)}`, kind: 'folder' },
  { key: 'qsystem:social:posts:v1', hint: 'QSocial', href: (q) => `/social?q=${encodeURIComponent(q)}`, kind: 'doc', moduleId: 'qsocial' },
];

function extractRecordItems(raw: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
  }
  if (raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)) {
    return ((raw as { items: unknown[] }).items).filter(
      (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
    );
  }
  return [];
}

function searchWorkspaceRecords(
  query: string,
  role?: Role,
  allowedModuleIds?: readonly string[],
): PaletteSearchItem[] {
  const needle = query.trim();
  const demoMode = process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
  if (!needle || typeof window === 'undefined' || process.env.NODE_ENV === 'test' || !demoMode) return [];
  const matchesList: PaletteSearchItem[] = [];
  const seen = new Set<string>();

  for (const cfg of LOCAL_STORE_CONFIGS) {
    if (cfg.moduleId && !canAccessModule(cfg.moduleId, role, allowedModuleIds)) continue;
    let parsed: unknown;
    try {
      const raw = window.localStorage.getItem(cfg.key);
      if (!raw) continue;
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }

    for (const rec of extractRecordItems(parsed)) {
      const titleRaw =
        rec.title ?? rec.name ?? rec.fullName ?? rec.companyName ?? rec.filename ?? rec.content ?? '';
      if (typeof titleRaw !== 'string' || !titleRaw.trim()) continue;
      const baseTitle = titleRaw.trim().slice(0, 72);
      const code = typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : '';
      const label = code ? `${code} · ${baseTitle}` : baseTitle;
      const extra = [rec.email, rec.assigneeName, rec.department, rec.description, rec.owner]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .join(' ');
      if (!matchesText(`${label} ${cfg.hint} ${extra}`, needle)) continue;

      const recId = typeof rec.id === 'string' ? rec.id : label;
      const itemId = `local-${cfg.key}-${recId}`;
      if (seen.has(itemId)) continue;
      seen.add(itemId);

      const iconNode =
        cfg.kind === 'task' ? (
          <SquareCheck size={16} strokeWidth={1.5} aria-hidden="true" />
        ) : cfg.kind === 'folder' ? (
          <Folder size={16} strokeWidth={1.5} aria-hidden="true" />
        ) : cfg.kind === 'user' ? (
          <Users size={16} strokeWidth={1.5} aria-hidden="true" />
        ) : (
          <FileText size={16} strokeWidth={1.5} aria-hidden="true" />
        );

      matchesList.push({
        id: itemId,
        label,
        auxiliaryData: {
          group: 'Dữ liệu workspace',
          hint: cfg.hint,
          href: cfg.href(baseTitle),
          icon: iconNode,
        },
      });

      if (matchesList.length >= 8) return matchesList;
    }
  }
  return matchesList;
}

function buildStaticItems(role?: Role, allowedModuleIds?: readonly string[]): PaletteSearchItem[] {
  const goItems: PaletteSearchItem[] = [
    {
      id: 'recent-org',
      label: 'Danh bạ nhân sự',
      auxiliaryData: {
        group: 'Đi tới',
        hint: 'QHRM',
        href: '/org',
        icon: <Users size={16} strokeWidth={1.5} aria-hidden="true" />,
      },
    },
    {
      id: 'recent-tasks',
      label: 'Tất cả công việc',
      auxiliaryData: {
        group: 'Đi tới',
        hint: 'QTask',
        href: '/',
        icon: <SquareCheck size={16} strokeWidth={1.5} aria-hidden="true" />,
      },
    },
    {
      id: 'recent-project',
      label: 'Dự án QSystem Core',
      auxiliaryData: {
        group: 'Đi tới',
        hint: 'Dự án',
        href: '/projects',
        icon: <Folder size={16} strokeWidth={1.5} aria-hidden="true" />,
      },
    },
  ];

  const appEntries: Array<{ moduleId: string; item: PaletteSearchItem }> = [
    {
      moduleId: 'qtask',
      item: {
        id: 'app-qtask',
        label: 'QTask',
        auxiliaryData: {
          group: 'Chuyển ứng dụng',
          hint: 'Công việc & dự án',
          href: '/',
          boldLabel: true,
          hasChevron: true,
          icon: <SquareCheck size={16} strokeWidth={1.5} aria-hidden="true" />,
        },
      },
    },
    {
      moduleId: 'qhrm',
      item: {
        id: 'app-qhrm',
        label: 'QHRM',
        auxiliaryData: {
          group: 'Chuyển ứng dụng',
          hint: 'Nhân sự & tổ chức',
          href: '/org',
          boldLabel: true,
          hasChevron: true,
          icon: <Users size={16} strokeWidth={1.5} aria-hidden="true" />,
        },
      },
    },
    {
      moduleId: 'qcrm',
      item: {
        id: 'app-qcrm',
        label: 'QCRM',
        auxiliaryData: {
          group: 'Chuyển ứng dụng',
          hint: 'Khách hàng & bán hàng',
          href: '/crm',
          boldLabel: true,
          hasChevron: true,
          icon: <Briefcase size={16} strokeWidth={1.5} aria-hidden="true" />,
        },
      },
    },
    {
      moduleId: 'qsocial',
      item: {
        id: 'app-qsocial',
        label: 'QSocial',
        auxiliaryData: {
          group: 'Chuyển ứng dụng',
          hint: 'Giao tiếp nội bộ',
          href: '/social',
          boldLabel: true,
          hasChevron: true,
          icon: <MessageSquare size={16} strokeWidth={1.5} aria-hidden="true" />,
        },
      },
    },
  ];

  const appItems = appEntries
    .filter((entry) => canAccessModule(entry.moduleId, role, allowedModuleIds))
    .map((entry) => entry.item);

  const actionItems: PaletteSearchItem[] = [
    {
      id: 'action-add-task',
      label: 'Tạo công việc mới',
      auxiliaryData: {
        group: 'Thao tác nhanh',
        href: '/?giao-viec=1',
        keywords: 'giao việc mới tạo công việc',
        icon: <Plus size={16} strokeWidth={1.5} aria-hidden="true" />,
      },
    },
    {
      id: 'action-add-person',
      label: 'Thêm nhân sự',
      auxiliaryData: {
        group: 'Thao tác nhanh',
        href: '/org?them-nhan-su=1',
        keywords: 'thêm nhân sự mới nhân viên',
        icon: <Users size={16} strokeWidth={1.5} aria-hidden="true" />,
      },
    },
  ];

  return [...goItems, ...appItems, ...actionItems];
}

export interface GlobalCommandHostProps {
  /** Palette visibility is shared with the shell's top bar search button. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role?: Role;
  allowedModuleIds?: readonly string[];
}

export function GlobalCommandHost({ open, onOpenChange, role, allowedModuleIds }: GlobalCommandHostProps) {
  const router = useRouter();
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const [attempt, setAttempt] = React.useState(0);

  const itemsHrefRef = React.useRef<Map<string, string>>(new Map());
  const pendingCancelRef = React.useRef<(() => void) | null>(null);
  const immediateRetryRef = React.useRef(false);
  const paletteInputRef = React.useRef<HTMLInputElement>(null);

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      if (!next) {
        pendingCancelRef.current?.();
        pendingCancelRef.current = null;
        setLoading(false);
        setError(undefined);
      }
      onOpenChange(next);
    },
    [onOpenChange],
  );

  const togglePalette = React.useCallback(() => {
    handleOpenChange(!open);
  }, [handleOpenChange, open]);

  useHotkeys([
    { keys: 'mod+k', onPress: togglePalette },
    { keys: 'ctrl+k', onPress: togglePalette },
  ]);

  const baseItems = React.useMemo(
    () => buildStaticItems(role, allowedModuleIds),
    [role, allowedModuleIds],
  );

  const registerHrefs = React.useCallback((items: readonly PaletteSearchItem[]) => {
    const nextMap = new Map<string, string>();
    for (const item of items) {
      if (item.auxiliaryData?.href) {
        nextMap.set(item.id, item.auxiliaryData.href);
      }
    }
    itemsHrefRef.current = nextMap;
  }, []);

  const searchSource = React.useMemo<SearchSource<PaletteSearchItem>>(() => {
    const retryRun = attempt;
    void retryRun;

    const cancel = () => {
      pendingCancelRef.current?.();
      pendingCancelRef.current = null;
    };

    const bootstrap = () => {
      setError(undefined);
      setLoading(false);
      registerHrefs(baseItems);
      return baseItems;
    };

    const search = (query: string) => {
      cancel();
      const needle = query.trim();
      if (!needle) {
        return bootstrap();
      }

      const localHits = searchWorkspaceRecords(needle, role, allowedModuleIds);
      const filteredBase = baseItems.filter((item) => matchesItem(item, needle));
      const immediate = immediateRetryRef.current;
      immediateRetryRef.current = false;

      setError(undefined);
      setLoading(true);

      return new Promise<PaletteSearchItem[]>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;

        const finish = (results: PaletteSearchItem[]) => {
          if (settled) return;
          settled = true;
          pendingCancelRef.current = null;
          resolve(results);
        };

        pendingCancelRef.current = () => {
          if (timer !== null) {
            clearTimeout(timer);
            timer = null;
          }
          finish([]);
        };

        const runFetch = () => {
          if (settled) return;
          apiFetch(`/api/search?q=${encodeURIComponent(needle)}`, { schema: SearchResultSchema }).then(
            (result) => {
              if (settled) return;
              const hitItems: PaletteSearchItem[] = toHits(result.hits).map((hit) => ({
                id: `hit-${hit.id}`,
                label: hit.title,
                auxiliaryData: {
                  group: 'Tài liệu',
                  hint: 'Tài liệu',
                  href: `/files?q=${encodeURIComponent(hit.title)}`,
                  icon: <FileText size={16} strokeWidth={1.5} aria-hidden="true" />,
                },
              }));
              const combined = [...localHits, ...hitItems, ...filteredBase];
              registerHrefs(combined);
              setError(undefined);
              setLoading(false);
              finish(combined);
            },
            () => {
              if (settled) return;
              const fallback = [...localHits, ...filteredBase];
              registerHrefs(fallback);
              setError('Chưa tìm được tài liệu từ máy chủ — vẫn hiển thị lối tắt nhanh.');
              setLoading(false);
              finish(fallback);
            },
          );
        };

        if (immediate) {
          runFetch();
        } else {
          timer = setTimeout(runFetch, DEBOUNCE_MS);
        }
      });
    };

    return { bootstrap, search, cancel };
  }, [allowedModuleIds, attempt, baseItems, registerHrefs, role]);

  const handleSelectValue = React.useCallback(
    (selectedId: string) => {
      const href = itemsHrefRef.current.get(selectedId);
      if (href) {
        router.push(href);
      }
    },
    [router],
  );

  const renderPaletteItem = React.useCallback(
    (item: PaletteSearchItem) => {
      const aux = item.auxiliaryData;
      return (
        <div {...stylex.props(shellStyles.paletteItemRow)}>
          {aux?.icon ? (
            <span aria-hidden="true" {...stylex.props(shellStyles.paletteItemIcon)}>
              {aux.icon}
            </span>
          ) : null}
          <span
            {...stylex.props(
              shellStyles.paletteItemLabel,
              aux?.boldLabel && shellStyles.paletteItemLabelBold,
            )}
          >
            {item.label}
          </span>
          {aux?.hint || aux?.hasChevron ? (
            <span {...stylex.props(shellStyles.paletteItemHint)}>
              {aux.hint}
              {aux.hasChevron ? <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" /> : null}
            </span>
          ) : null}
        </div>
      );
    },
    [],
  );

  return (
    <CommandPalette<PaletteSearchItem>
      isOpen={open}
      onOpenChange={handleOpenChange}
      searchSource={searchSource}
      label="Tìm nhanh"
      value=""
      onValueChange={handleSelectValue}
      emptySearchText="Không tìm thấy kết quả"
      renderItem={renderPaletteItem}
      input={
        <VStack gap={0} width="100%">
          <CommandPaletteInput
            ref={paletteInputRef}
            label="Tìm công việc, nhân sự, tài liệu"
            placeholder="Tìm công việc, nhân sự, tài liệu"
            endContent={<Kbd keys="esc" />}
          />
          {error ? (
            <div {...stylex.props(shellStyles.paletteErrorWrap)}>
              <Banner
                role="alert"
                status="error"
                container="section"
                title={error}
                endContent={
                  <Button
                    label="Thử lại"
                    variant="secondary"
                    size="sm"
                    isDisabled={loading}
                    onClick={() => {
                      if (loading) return;
                      immediateRetryRef.current = true;
                      paletteInputRef.current?.focus();
                      setError(undefined);
                      setAttempt((value) => value + 1);
                    }}
                  />
                }
              />
            </div>
          ) : null}
        </VStack>
      }
    />
  );
}
