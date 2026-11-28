'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Popover } from '@astryxdesign/core/Popover';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  CornerDownRight,
  Download,
  Eye,
  Flag,
  GitBranch,
  LayoutGrid,
  List,
  ListFilter,
  ListTodo,
  Plus,
  Repeat,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  computeTaskOverdue,
  formatRecurrenceLabel,
  getTagBadgeVariant,
  listTags,
  listTasks,
  listTasksPage,
  listWorkPackages,
  TASK_FILTER_STATUSES,
  updateTaskStatus,
  type CompanyTag,
  type Task,
  type TaskStatus,
  type WorkPackageRow,
} from '../../lib/adapters/tasks.adapter';
import { apiFetch, ApiError } from '../../lib/api/client';
import { useSession } from '../../lib/auth/session-context';
import { humanizeApiError } from '../../lib/errors/humanize';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  KpiGrid,
  LoadingSkeleton,
  PageHeader,
  WorkspaceSkeleton,
  toast,
} from '../ui';
import { CreateTaskModal, type AssigneeOption } from './CreateTaskModal';
import { QTaskKanbanBoard } from './QTaskKanbanBoard';
import {
  applyStatusPatch,
  canUseDevPersistence,
  loadStoredTasks,
  sanitizeCsvCell,
  saveStoredTasks,
  type StoredTasksState,
} from './qtask.storage';

const MyTasksView = dynamic(
  () => import('./MyTasksView').then((mod) => mod.MyTasksView),
  { loading: () => <LoadingSkeleton rows={6} label="Đang tải công việc của tôi" /> },
);

const QTaskOverview = dynamic(
  () => import('./QTaskOverview').then((mod) => mod.QTaskOverview),
  { loading: () => <LoadingSkeleton rows={5} label="Đang tải tổng quan công việc" /> },
);

const TagManagementDialog = dynamic(
  () => import('./TagManagementDialog').then((mod) => mod.TagManagementDialog),
  { loading: () => null },
);
import { qtaskStyles } from './qtask.styles';
import {
  formatDueDate,
  getPriorityBadgeVariant,
  getSampleTasks,
  getStatusBadgeVariant,
  TaskDetailDrawer,
  type TaskStatsPatch,
  type TaskViewItem,
} from './TaskDetailContent';

const VIEWS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'mine', label: 'Của tôi' },
  { id: 'overdue', label: 'Quá hạn' },
  { id: 'done', label: 'Hoàn thành' },
] as const;

type ViewId = (typeof VIEWS)[number]['id'];

const FILTER_ALL = '__all__';

interface Department {
  id: string;
  name: string;
}

interface Filters {
  status?: string;
  project?: string;
  assigneeId?: string;
  tagId?: string;
  blocked?: boolean;
}

export interface QTaskWorkspaceProps {
  /** Set by `/tasks` so a deep link opens the "Công việc của tôi" view. */
  initialView?: ViewId;
}

const STATUS_FILTER_OPTIONS = [
  { value: FILTER_ALL, label: 'Tất cả' },
  ...TASK_FILTER_STATUSES.map((st) => ({ value: st, label: st })),
  { value: 'Ưu tiên', label: 'Ưu tiên' },
];

function isOverdue(task: TaskViewItem): boolean {
  return computeTaskOverdue(task.dueDate, task.status, task.isOverdue);
}

function mergeSampleTasks(stored: StoredTasksState): TaskViewItem[] {
  const deleted = new Set(stored.deletedAll);
  const base = getSampleTasks()
    .filter((t) => !deleted.has(t.id))
    .map((t) => stored.editedAll[t.id] ?? t);
  const baseIds = new Set(base.map((t) => t.id));
  const custom = stored.customAll.filter((t) => !deleted.has(t.id) && !baseIds.has(t.id));
  return [...custom, ...base];
}

function toViewTask(task: Task, deptMap: Map<string, string>): TaskViewItem {
  const deptName = task.departmentId ? deptMap.get(task.departmentId) : undefined;
  return {
    ...task,
    project: deptName ?? 'QSystem',
    displayStatus: task.status,
    departmentName: deptName ?? 'Toàn công ty',
  };
}

export function QTaskWorkspace({ initialView }: QTaskWorkspaceProps) {
  if (initialView === 'mine') {
    return <MyTasksView />;
  }
  return <AllTasksWorkspace initialView={initialView} />;
}

function AllTasksWorkspace({ initialView }: { initialView?: ViewId }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const paramView = searchParams.get('view');
  const view: ViewId = VIEWS.some((entry) => entry.id === paramView)
    ? (paramView as ViewId)
    : (initialView ?? 'all');

  const initialQuery = searchParams.get('q') ?? '';
  const initialPage = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const initialFilters: Filters = {
    status: searchParams.get('status') || undefined,
    project: searchParams.get('project') || undefined,
    assigneeId: searchParams.get('assigneeId') || undefined,
    tagId: searchParams.get('tagId') || undefined,
    blocked: searchParams.get('blocked') === 'true' ? true : undefined,
  };

  const [tasks, setTasks] = React.useState<TaskViewItem[]>(() =>
    canUseDevPersistence() ? getSampleTasks() : [],
  );
  const [usingSample, setUsingSample] = React.useState(() => canUseDevPersistence());
  const [initialLoading, setInitialLoading] = React.useState(
    () => process.env.NODE_ENV !== 'test' && !canUseDevPersistence(),
  );
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [people, setPeople] = React.useState<AssigneeOption[]>([]);
  const [workPackages, setWorkPackages] = React.useState<WorkPackageRow[]>([]);
  const [tags, setTags] = React.useState<CompanyTag[]>([]);
  const [tagDialogOpen, setTagDialogOpen] = React.useState(false);
  const [softGuardPending, setSoftGuardPending] = React.useState<{
    task: TaskViewItem;
    nextStatus: TaskStatus;
  } | null>(null);
  const [filters, setFilters] = React.useState<Filters>(initialFilters);
  const [filterOpen, setFilterOpen] = React.useState(false);
  const [viewMode, setViewMode] = React.useState<'table' | 'cards' | 'kanban'>('table');
  const [editedSampleMap, setEditedSampleMap] = React.useState<Record<string, TaskViewItem>>({});
  const [deletedIds, setDeletedIds] = React.useState<Set<string>>(() => new Set());
  const [query, setQuery] = React.useState(initialQuery);
  const [page, setPage] = React.useState(initialPage);
  const [serverTotal, setServerTotal] = React.useState<number | null>(null);
  const [analyticsOverview, setAnalyticsOverview] = React.useState<{
    total: number;
    byStatus: Record<string, number>;
    completionRate: number;
    overdue: number;
  } | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const { me: sessionMe } = useSession();
  const [me, setMe] = React.useState<{
    id?: string;
    name?: string;
    role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE';
  }>(() => (sessionMe ? { id: sessionMe.id, name: sessionMe.name, role: sessionMe.role } : {}));
  const writes = React.useRef(new Set<string>());
  const [pendingIds, setPendingIds] = React.useState(new Set<string>());
  const mounted = React.useRef(true);
  const viewPanelId = React.useId();

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  React.useEffect(() => {
    if (searchParams.get('giao-viec') === '1') {
      setCreating(true);
    }
  }, [searchParams]);

  React.useEffect(() => {
    const onTaskCreated = (event: Event) => {
      const detail = (event as CustomEvent<TaskViewItem>).detail;
      if (!detail?.id) return;
      setTasks((current) => [detail, ...current.filter((entry) => entry.id !== detail.id)]);
      setPage(1);
    };
    window.addEventListener('qsystem:task-created', onTaskCreated);
    return () => window.removeEventListener('qsystem:task-created', onTaskCreated);
  }, []);

  const serverFetchPageSize =
    process.env.NODE_ENV === 'test' || canUseDevPersistence()
      ? 0
      : viewMode === 'kanban'
        ? 50
        : 20;
  const serverViewFilter: ViewId = serverFetchPageSize > 0 ? view : 'all';

  const refreshAnalyticsOverview = React.useCallback(() => {
    if (serverFetchPageSize <= 0) return;
    void apiFetch<{
      total: number;
      byStatus: Record<string, number>;
      completionRate: number;
      overdue: number;
    }>('/api/org/analytics/overview', { useCache: false })
      .then((overviewRes) => {
        if (mounted.current && overviewRes && typeof overviewRes.total === 'number') {
          setAnalyticsOverview(overviewRes);
        }
      })
      .catch(() => {
        /* keep current overview snapshot on transient failure */
      });
  }, [serverFetchPageSize]);

  React.useEffect(() => {
    let active = true;
    if (canUseDevPersistence()) {
      const stored = loadStoredTasks();
      setTasks(mergeSampleTasks(stored));
      setEditedSampleMap(stored.editedAll);
      setDeletedIds(new Set(stored.deletedAll));
    }

    const effectiveAssigneeId =
      filters.assigneeId ?? (serverViewFilter === 'mine' ? sessionMe?.id : undefined);
    const effectiveStatus =
      filters.status ?? (serverViewFilter === 'done' ? 'Hoàn thành' : undefined);

    const tasksPromise = (
      serverFetchPageSize === 0
        ? (filters.tagId || filters.blocked
            ? listTasks({ tagId: filters.tagId, blocked: filters.blocked })
            : listTasks()
          ).then((items) => ({ items, total: items.length, page: 1, pageSize: items.length }))
        : listTasksPage({
            page: serverFetchPageSize === 50 ? 1 : page,
            pageSize: serverFetchPageSize,
            q: query || undefined,
            status: effectiveStatus,
            overdue: serverViewFilter === 'overdue' ? true : undefined,
            assigneeId: effectiveAssigneeId,
            tagId: filters.tagId,
            blocked: filters.blocked,
          })
    )
      .then((result) => ({ ok: true as const, result }))
      .catch((err: unknown) => ({ ok: false as const, err }));

    const analyticsPromise =
      serverFetchPageSize > 0
        ? apiFetch<{
            total: number;
            byStatus: Record<string, number>;
            completionRate: number;
            overdue: number;
          }>('/api/org/analytics/overview', { useCache: false }).catch(() => null)
        : Promise.resolve(null);

    const mePromise = sessionMe
      ? Promise.resolve({ id: sessionMe.id, name: sessionMe.name, role: sessionMe.role })
      : apiFetch<{ id: string; name: string; role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE' }>('/api/me').catch(() => ({}));

    Promise.all([
      apiFetch<Department[]>('/api/org/departments').catch(() => []),
      apiFetch<AssigneeOption[]>('/api/org/users').catch(() => []),
      listWorkPackages().catch(() => [] as WorkPackageRow[]),
      listTags().catch(() => [] as CompanyTag[]),
      mePromise,
      tasksPromise,
      analyticsPromise,
    ]).then(([depts, users, packages, tagList, meRes, tasksResult, overviewRes]) => {
      if (!active) return;
      if (Array.isArray(depts)) setDepartments(depts);
      if (Array.isArray(users)) setPeople(users);
      if (Array.isArray(packages)) setWorkPackages(packages);
      if (Array.isArray(tagList)) setTags(tagList);
      if (meRes && typeof meRes === 'object') {
        setMe(meRes as { id?: string; name?: string; role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE' });
      }
      if (overviewRes && typeof overviewRes.total === 'number') {
        setAnalyticsOverview(overviewRes);
      }

      if (tasksResult.ok) {
        setInitialLoading(false);
        setLoadError(null);
        if (tasksResult.result.items.length > 0) {
          const deptMap = new Map((Array.isArray(depts) ? depts : []).map((d) => [d.id, d.name]));
          setTasks(tasksResult.result.items.map((row) => toViewTask(row, deptMap)));
          setServerTotal(tasksResult.result.total);
          setUsingSample(false);
        } else if (!canUseDevPersistence()) {
          setTasks([]);
          setServerTotal(tasksResult.result.total);
          setUsingSample(false);
        }
      } else if (!canUseDevPersistence()) {
        setInitialLoading(false);
        setLoadError(
          tasksResult.err instanceof ApiError
            ? humanizeApiError(tasksResult.err.code, tasksResult.err.status)
            : humanizeApiError(),
        );
        setTasks([]);
        setServerTotal(null);
        setUsingSample(false);
      }
    });
    return () => {
      active = false;
    };
  }, [
    reloadTick,
    page,
    serverViewFilter,
    query,
    filters.status,
    filters.assigneeId,
    filters.tagId,
    filters.blocked,
    sessionMe,
    serverFetchPageSize,
  ]);

  // Keep the task surface live without forcing a reload while the user is
  // actively editing a drawer or modal.
  React.useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible' && !creating && selectedId === null) {
        setReloadTick((tick) => tick + 1);
      }
    };
    const interval = window.setInterval(refreshIfVisible, 30_000);
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [creating, selectedId]);

  const departmentName = React.useCallback(
    (id?: string, fallback?: string) =>
      fallback ?? departments.find((entry) => entry.id === id)?.name ?? 'Nhân sự',
    [departments],
  );

  const visible = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tasks.filter((task) => {
      if (view === 'mine') {
        const matchesMe =
          (me.id && task.assigneeId === me.id) ||
          (me.name && task.assigneeName === me.name);
        if (!matchesMe) return false;
      }
      if (view === 'overdue' && !isOverdue(task)) return false;
      if (view === 'done' && task.status !== 'Hoàn thành') return false;
      if (filters.status === 'Quá hạn') {
        if (!isOverdue(task)) return false;
      } else if (
        filters.status &&
        (task.displayStatus ?? task.status) !== filters.status &&
        task.status !== filters.status
      ) {
        return false;
      }
      if (filters.project && (task.project ?? '') !== filters.project) return false;
      if (
        filters.assigneeId &&
        task.assigneeId !== filters.assigneeId &&
        task.assigneeName !== filters.assigneeId
      ) {
        return false;
      }
      if (filters.tagId && !(task.tags ?? []).some((tag) => tag.id === filters.tagId)) {
        return false;
      }
      if (filters.blocked && (task.blockedByCount ?? 0) <= 0) {
        return false;
      }
      if (needle) {
        const hay = `${task.code} ${task.title} ${task.project ?? ''} ${task.assigneeName}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [tasks, view, filters, query, me]);

  const pageSize = 20;
  const totalCount = serverTotal ?? visible.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged =
    serverTotal !== null ? visible : visible.slice((safePage - 1) * pageSize, safePage * pageSize);

  const selected =
    tasks.find((task) => task.id === selectedId) ??
    paged.find((task) => task.id === selectedId) ??
    (selectedId ? editedSampleMap[selectedId] : undefined) ??
    null;

  const syncUrl = React.useCallback(
    (next: { view?: ViewId; q?: string; filters?: Filters; page?: number }) => {
      const params = new URLSearchParams(searchParams.toString());
      const targetView = next.view ?? view;
      const targetQ = next.q ?? query;
      const targetFilters = next.filters ?? filters;
      const targetPage = next.page ?? page;

      if (targetView === 'all') params.delete('view');
      else params.set('view', targetView);

      if (targetQ.trim()) params.set('q', targetQ);
      else params.delete('q');

      if (targetFilters.status) params.set('status', targetFilters.status);
      else params.delete('status');

      if (targetFilters.project) params.set('project', targetFilters.project);
      else params.delete('project');

      if (targetFilters.assigneeId) params.set('assigneeId', targetFilters.assigneeId);
      else params.delete('assigneeId');

      if (targetFilters.tagId) params.set('tagId', targetFilters.tagId);
      else params.delete('tagId');

      if (targetFilters.blocked) params.set('blocked', 'true');
      else params.delete('blocked');

      if (targetPage > 1) params.set('page', String(targetPage));
      else params.delete('page');

      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [searchParams, view, query, filters, page, pathname, router],
  );

  function changeView(next: ViewId) {
    setPage(1);
    syncUrl({ view: next, page: 1 });
  }

  function closeModal(nextOpen: boolean) {
    setCreating(nextOpen);
    if (!nextOpen && searchParams.get('giao-viec') === '1') {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('giao-viec');
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  }

  function upsert(task: TaskViewItem) {
    if (task.id.startsWith('sample-page-')) {
      setEditedSampleMap((prev) => ({ ...prev, [task.id]: task }));
    } else {
      setTasks((current) => [task, ...current.filter((entry) => entry.id !== task.id)]);
    }
    if (canUseDevPersistence() && (usingSample || task.isSample)) {
      saveStoredTasks((prev) => {
        if (task.id.startsWith('sample-')) {
          return {
            ...prev,
            editedAll: { ...prev.editedAll, [task.id]: task },
          };
        }
        return {
          ...prev,
          customAll: [task, ...prev.customAll.filter((entry) => entry.id !== task.id)],
        };
      });
    }
  }

  function removeTask(task: TaskViewItem) {
    if (!canUseDevPersistence() && !task.isSample) {
      toast.error('Không thể xóa công việc trực tuyến lúc này.');
      return;
    }
    if (task.id.startsWith('sample-page-')) {
      setDeletedIds((prev) => new Set(prev).add(task.id));
    } else {
      setTasks((current) => current.filter((entry) => entry.id !== task.id));
      if (task.id.startsWith('sample-')) {
        setDeletedIds((prev) => new Set(prev).add(task.id));
      }
    }
    if (canUseDevPersistence()) {
      saveStoredTasks((prev) => ({
        ...prev,
        customAll: prev.customAll.filter((entry) => entry.id !== task.id),
        deletedAll:
          task.id.startsWith('sample-') && !prev.deletedAll.includes(task.id)
            ? [...prev.deletedAll, task.id]
            : prev.deletedAll,
      }));
    }
    if (selectedId === task.id) setSelectedId(null);
    toast.success(`Đã xóa công việc ${task.code}`);
  }

  function cyclePriority(task: TaskViewItem) {
    const order: ('Ưu tiên cao' | 'Trung bình' | 'Thấp')[] = ['Ưu tiên cao', 'Trung bình', 'Thấp'];
    const curIdx = order.indexOf(task.priority ?? 'Ưu tiên cao');
    const nextPriority = order[(curIdx + 1) % order.length];
    upsert({ ...task, priority: nextPriority });
    toast.success(`Đã chuyển mức ưu tiên ${task.code} sang ${nextPriority}`);
  }

  function applyTaskStatsPatch(targetId: string, patch: TaskStatsPatch) {
    setTasks((current) =>
      current.map((entry) => (entry.id === targetId ? { ...entry, ...patch } : entry)),
    );
    if (targetId.startsWith('sample-page-')) {
      setEditedSampleMap((prev) =>
        prev[targetId] ? { ...prev, [targetId]: { ...prev[targetId]!, ...patch } } : prev,
      );
    }
    if (canUseDevPersistence() && (usingSample || targetId.startsWith('sample-'))) {
      const targetTask = tasks.find((entry) => entry.id === targetId);
      if (targetTask) {
        const updatedTask = { ...targetTask, ...patch };
        saveStoredTasks((prev) => {
          if (targetId.startsWith('sample-')) {
            return {
              ...prev,
              editedAll: { ...prev.editedAll, [targetId]: updatedTask },
            };
          }
          return {
            ...prev,
            customAll: prev.customAll.map((entry) =>
              entry.id === targetId ? updatedTask : entry,
            ),
          };
        });
      }
    }
  }

  function handleSubtaskCreated(sub: TaskViewItem) {
    setTasks((current) => {
      const alreadyExists = current.some((entry) => entry.id === sub.id);
      const withSub = [sub, ...current.filter((entry) => entry.id !== sub.id)];
      if (!sub.parentTaskId) return withSub;
      return withSub.map((entry) => {
        if (entry.id !== sub.parentTaskId) return entry;
        const directChildrenCount = withSub.filter((t) => t.parentTaskId === entry.id).length;
        const nextSubtaskCount = alreadyExists
          ? Math.max(entry.subtaskCount ?? 0, directChildrenCount)
          : Math.max((entry.subtaskCount ?? 0) + 1, directChildrenCount);
        const nextSubtaskDoneCount = alreadyExists
          ? (entry.subtaskDoneCount ?? 0)
          : (entry.subtaskDoneCount ?? 0) + (sub.status === 'Hoàn thành' ? 1 : 0);
        return {
          ...entry,
          subtaskCount: nextSubtaskCount,
          subtaskDoneCount: nextSubtaskDoneCount,
        };
      });
    });
    if (canUseDevPersistence() && (usingSample || sub.isSample)) {
      saveStoredTasks((prev) => ({
        ...prev,
        customAll: [sub, ...prev.customAll.filter((entry) => entry.id !== sub.id)],
      }));
    }
  }

  function syncParentSubtaskDoneDelta(parentTaskId: string | null | undefined, prevStatus: TaskStatus, nextStatus: TaskStatus) {
    if (!parentTaskId || prevStatus === nextStatus) return;
    const wasDone = prevStatus === 'Hoàn thành';
    const isNowDone = nextStatus === 'Hoàn thành';
    if (wasDone === isNowDone) return;
    const delta = isNowDone ? 1 : -1;
    setTasks((current) =>
      current.map((entry) =>
        entry.id === parentTaskId
          ? {
              ...entry,
              subtaskDoneCount: Math.max(0, (entry.subtaskDoneCount ?? 0) + delta),
            }
          : entry,
      ),
    );
  }

  async function changeStatus(task: TaskViewItem, status: TaskStatus, bypassSoftGuard = false) {
    if (writes.current.has(task.id) || task.status === status) return;
    if (
      !bypassSoftGuard &&
      (status === 'Chờ duyệt' || status === 'Hoàn thành') &&
      (task.blockedByCount ?? 0) > 0
    ) {
      setSoftGuardPending({ task, nextStatus: status });
      return;
    }

    if (task.isSample) {
      upsert(applyStatusPatch(task, status, true));
      syncParentSubtaskDoneDelta(task.parentTaskId, task.status, status);
      toast.success(
        status === 'Hoàn thành'
          ? `Đã hoàn thành việc ${task.code}`
          : `Đã chuyển việc ${task.code} sang ${status}`,
      );
      return;
    }

    writes.current.add(task.id);
    setPendingIds(new Set(writes.current));
    try {
      const updated =
        task.version === undefined
          ? await updateTaskStatus(task.id, status)
          : await updateTaskStatus(task.id, status, task.version);
      if (!mounted.current) return;
      upsert({ ...task, ...updated, displayStatus: updated.status });
      syncParentSubtaskDoneDelta(task.parentTaskId, task.status, updated.status);
      refreshAnalyticsOverview();
      window.dispatchEvent(new CustomEvent('qsystem:task-created'));
      toast.success(
        status === 'Hoàn thành'
          ? `Đã hoàn thành việc ${task.code}`
          : `Đã chuyển việc ${task.code} sang ${status}`,
      );
    } catch {
      if (!mounted.current) return;
      if (process.env.NODE_ENV === 'test' || !canUseDevPersistence()) {
        toast.error(`Chưa cập nhật được công việc ${task.code}. Vui lòng thử lại.`);
        return;
      }
      upsert(applyStatusPatch(task, status, true));
      syncParentSubtaskDoneDelta(task.parentTaskId, task.status, status);
      toast.success(
        status === 'Hoàn thành'
          ? `Đã hoàn thành việc ${task.code}`
          : `Đã chuyển việc ${task.code} sang ${status}`,
      );
    } finally {
      writes.current.delete(task.id);
      if (mounted.current) setPendingIds(new Set(writes.current));
    }
  }

  function exportReport() {
    const exportList = visible;
    const rows = [
      ['Mã', 'Công việc', 'Dự án', 'Người phụ trách', 'Thời hạn', 'Trạng thái'],
      ...exportList.map((t) => [
        t.code,
        t.title,
        t.project ?? departmentName(t.departmentId, t.departmentName),
        t.assigneeName,
        formatDueDate(t.dueDate),
        t.displayStatus ?? t.status,
      ]),
    ];
    const csv = rows.map((r) => r.map((cell) => sanitizeCsvCell(cell)).join(',')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qtask-bao-cao-cong-viec.csv';
    link.click();
    URL.revokeObjectURL(url);
    toast.success('Đã xuất báo cáo công việc');
  }

  function buildRowMenuItems(task: TaskViewItem): DropdownMenuOption[] {
    return [
      {
        id: 'view',
        label: 'Xem chi tiết',
        icon: <Eye size={15} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => setSelectedId(task.id),
      },
      {
        id: 'toggle-done',
        label: task.status === 'Hoàn thành' ? 'Mở lại việc' : 'Hoàn thành',
        icon: <Check size={15} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => {
          void changeStatus(task, task.status === 'Hoàn thành' ? 'Đang làm' : 'Hoàn thành');
        },
      },
      {
        id: 'priority',
        label: 'Chuyển ưu tiên',
        icon: <Flag size={15} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => cyclePriority(task),
      },
      { type: 'divider' },
      {
        id: 'delete',
        label: 'Xóa',
        variant: 'destructive',
        icon: <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => removeTask(task),
      },
    ];
  }

  const customAddedCount = tasks.filter((t) => !t.id.startsWith('sample-')).length;
  const deletedSampleCount = deletedIds.size;
  const useLiveAnalytics = !usingSample && analyticsOverview !== null;
  const statTotal = usingSample
    ? Math.max(0, 156 + customAddedCount - deletedSampleCount)
    : analyticsOverview !== null
      ? analyticsOverview.total
      : (serverTotal ?? tasks.length);
  let deltaInProgress = 0;
  let deltaDone = 0;
  let deltaOverdue = 0;
  if (usingSample) {
    const sampleTasks = getSampleTasks();
    const baseById = new Map(sampleTasks.map((t) => [t.id, t]));
    for (const orig of sampleTasks) {
      const cur = tasks.find((t) => t.id === orig.id);
      const wasDone = orig.status === 'Hoàn thành';
      const wasActive = orig.status === 'Đang làm' || orig.status === 'Chờ duyệt';
      const wasOver = isOverdue(orig);
      if (!cur) {
        if (wasDone) deltaDone -= 1;
        if (wasActive) deltaInProgress -= 1;
        if (wasOver) deltaOverdue -= 1;
        continue;
      }
      const isDone = cur.status === 'Hoàn thành';
      const isActive = cur.status === 'Đang làm' || cur.status === 'Chờ duyệt';
      const isOver = isOverdue(cur);
      if (isDone !== wasDone) deltaDone += isDone ? 1 : -1;
      if (isActive !== wasActive) deltaInProgress += isActive ? 1 : -1;
      if (isOver !== wasOver) deltaOverdue += isOver ? 1 : -1;
    }
    for (const item of tasks) {
      if (baseById.has(item.id)) continue;
      if (item.status === 'Hoàn thành') deltaDone += 1;
      else if (item.status === 'Đang làm' || item.status === 'Chờ duyệt') deltaInProgress += 1;
      if (isOverdue(item)) deltaOverdue += 1;
    }
  }
  const statInProgress = usingSample
    ? Math.max(0, 42 + deltaInProgress)
    : useLiveAnalytics
      ? (analyticsOverview.byStatus['Đang làm'] ?? 0) + (analyticsOverview.byStatus['Chờ duyệt'] ?? 0)
      : tasks.filter((t) => t.status === 'Đang làm' || t.status === 'Chờ duyệt').length;
  const statDone = usingSample
    ? Math.max(0, 108 + deltaDone)
    : useLiveAnalytics
      ? (analyticsOverview.byStatus['Hoàn thành'] ?? 0)
      : tasks.filter((t) => t.status === 'Hoàn thành').length;
  const overdueNum = usingSample
    ? Math.max(0, 6 + deltaOverdue)
    : useLiveAnalytics
      ? analyticsOverview.overdue
      : tasks.filter((t) => isOverdue(t)).length;
  const statOverdue = String(overdueNum);
  const completionPct = useLiveAnalytics
    ? analyticsOverview.completionRate
    : statTotal > 0
      ? Math.round((statDone / statTotal) * 100)
      : 0;

  const projectSelectOptions = [
    { value: FILTER_ALL, label: 'Tất cả' },
    ...Array.from(new Set(tasks.map((t) => t.project).filter(Boolean) as string[])).map((proj) => ({
      value: proj,
      label: proj,
    })),
  ];
  const assigneeSelectOptions = [
    { value: FILTER_ALL, label: 'Tất cả' },
    ...(people.length > 0
      ? people.map((p) => ({ value: p.id, label: p.name }))
      : Array.from(new Set(tasks.map((t) => t.assigneeName))).map((name) => ({
          value: name,
          label: name,
        }))),
  ];
  const tagSelectOptions = [
    { value: FILTER_ALL, label: 'Tất cả nhãn' },
    ...tags.map((tag) => ({ value: tag.id, label: tag.name })),
  ];
  const blockedSelectOptions = [
    { value: FILTER_ALL, label: 'Tất cả' },
    { value: 'blocked', label: 'Đang bị chặn' },
  ];
  const effectiveRole = sessionMe?.role ?? me.role;
  const canManageTags = effectiveRole === 'DIRECTOR' || effectiveRole === 'MANAGER';
  const canAssignTasks = effectiveRole === 'DIRECTOR' || effectiveRole === 'MANAGER';

  const softGuardDialog = (
    <ConfirmDialog
      open={softGuardPending !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setSoftGuardPending(null);
      }}
      title="Công việc đang bị chặn bởi đầu việc tiên quyết"
      description={
        softGuardPending
          ? `Công việc ${softGuardPending.task.code} vẫn còn ${softGuardPending.task.blockedByCount ?? 0} đầu việc tiên quyết chưa hoàn thành. Bạn có chắc muốn chuyển sang "${softGuardPending.nextStatus}" không?`
          : ''
      }
      confirmLabel={
        softGuardPending ? `Vẫn chuyển sang ${softGuardPending.nextStatus}` : 'Tiếp tục'
      }
      cancelLabel="Hủy"
      destructive={false}
      onConfirm={() => {
        const pending = softGuardPending;
        setSoftGuardPending(null);
        if (pending) {
          void changeStatus(pending.task, pending.nextStatus, true);
        }
      }}
    />
  );

  const isOverview = searchParams?.get('muc') === 'tong-quan';

  if (isOverview) {
    return (
      <>
        <div {...stylex.props(qtaskStyles.splitBody)}>
          <div {...stylex.props(qtaskStyles.splitMain)}>
            <QTaskOverview
              tasks={tasks}
              statTotal={statTotal}
              statInProgress={statInProgress}
              statDone={statDone}
              statOverdue={statOverdue}
              completionPct={completionPct}
              onCreateTask={canAssignTasks ? () => setCreating(true) : undefined}
              onSelectTask={(task) => setSelectedId(task.id)}
              isOverdue={isOverdue}
              role={effectiveRole}
              departmentName={sessionMe?.departmentName}
            />
          </div>

          <TaskDetailDrawer
            task={selected}
            departmentName={selected ? departmentName(selected.departmentId, selected.departmentName) : 'Nhân sự'}
            pending={selected ? pendingIds.has(selected.id) : false}
            onClose={() => setSelectedId(null)}
            onStatusChange={(status) => {
              if (selected) void changeStatus(selected, status);
            }}
            onComplete={() => {
              if (selected) void changeStatus(selected, 'Hoàn thành');
            }}
            currentUserName={me.name ?? sessionMe?.name ?? 'Thành viên'}
            allTasks={tasks}
            people={people}
            tags={tags}
            onSelectTask={(id) => setSelectedId(id)}
            onTaskUpdated={(patch, taskId) => {
              const targetId = taskId ?? selected?.id;
              if (targetId) applyTaskStatsPatch(targetId, patch);
            }}
            onSubtaskCreated={handleSubtaskCreated}
          />
        </div>

        {canAssignTasks ? (
          <CreateTaskModal
            open={creating}
            onOpenChange={closeModal}
            people={people}
            tags={tags}
            currentUser={{ id: sessionMe?.id ?? me.id, role: effectiveRole }}
            onCreated={(task) => {
              upsert(task);
              setServerTotal((prev) => (prev !== null ? prev + 1 : prev));
              refreshAnalyticsOverview();
              window.dispatchEvent(new CustomEvent('qsystem:task-created'));
              toast.success(`Đã giao việc ${task.code} cho ${task.assigneeName}`);
            }}
          />
        ) : null}
        {softGuardDialog}
      </>
    );
  }

  const isOverdueView = view === 'overdue';
  const pageTitle = isOverdueView ? 'Công việc quá hạn' : 'Tất cả công việc';
  const pageSubtitle = isOverdueView
    ? 'Theo dõi các công việc đã vượt thời hạn hoàn thành.'
    : 'Quản lý công việc của các nhóm trong cùng một workspace.';

  if (initialLoading) {
    return (
      <section aria-label={pageTitle} {...stylex.props(qtaskStyles.page)}>
        <PageHeader title={pageTitle} subtitle={pageSubtitle} />
        <WorkspaceSkeleton
          kpiCount={4}
          tableTitle="Danh sách công việc"
          tableColumns={['Mã', 'Công việc', 'Dự án', 'Phụ trách', 'Thời hạn', 'Trạng thái']}
          rows={5}
          label="Đang tải danh sách công việc"
        />
      </section>
    );
  }

  const filterPopoverContent = (
    <div role="region" aria-label="Bộ lọc bảng công việc" {...stylex.props(qtaskStyles.filterPanel)}>
      <Selector
        label="Trạng thái"
        size="sm"
        width="100%"
        value={filters.status ?? FILTER_ALL}
        options={STATUS_FILTER_OPTIONS}
        onChange={(value) => {
          const nextFilters = { ...filters, status: value === FILTER_ALL ? undefined : value };
          setPage(1);
          setFilters(nextFilters);
          syncUrl({ filters: nextFilters, page: 1 });
        }}
      />

      <Selector
        label="Dự án"
        size="sm"
        width="100%"
        value={filters.project ?? FILTER_ALL}
        options={projectSelectOptions}
        onChange={(value) => {
          const nextFilters = { ...filters, project: value === FILTER_ALL ? undefined : value };
          setPage(1);
          setFilters(nextFilters);
          syncUrl({ filters: nextFilters, page: 1 });
        }}
      />

      <Selector
        label="Người phụ trách"
        size="sm"
        width="100%"
        value={filters.assigneeId ?? FILTER_ALL}
        options={assigneeSelectOptions}
        onChange={(value) => {
          const nextFilters = { ...filters, assigneeId: value === FILTER_ALL ? undefined : value };
          setPage(1);
          setFilters(nextFilters);
          syncUrl({ filters: nextFilters, page: 1 });
        }}
      />

      <Selector
        label="Nhãn phân loại"
        size="sm"
        width="100%"
        value={filters.tagId ?? FILTER_ALL}
        options={tagSelectOptions}
        onChange={(value) => {
          const nextFilters = { ...filters, tagId: value === FILTER_ALL ? undefined : value };
          setPage(1);
          setFilters(nextFilters);
          syncUrl({ filters: nextFilters, page: 1 });
        }}
      />

      <Selector
        label="Trạng thái chặn"
        size="sm"
        width="100%"
        value={filters.blocked ? 'blocked' : FILTER_ALL}
        options={blockedSelectOptions}
        onChange={(value) => {
          const nextFilters = { ...filters, blocked: value === 'blocked' ? true : undefined };
          setPage(1);
          setFilters(nextFilters);
          syncUrl({ filters: nextFilters, page: 1 });
        }}
      />

      <div {...stylex.props(qtaskStyles.filterActions)}>
        <Button
          variant="ghost"
          size="sm"
          label="Đặt lại"
          onClick={() => {
            setFilters({});
            setPage(1);
            syncUrl({ filters: {}, page: 1 });
            setFilterOpen(false);
          }}
        />
        <Button variant="secondary" size="sm" label="Áp dụng" onClick={() => setFilterOpen(false)} />
      </div>
    </div>
  );

  return (
    <section aria-label={pageTitle} {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title={pageTitle}
        subtitle={pageSubtitle}
        badge={usingSample ? { label: 'Dữ liệu mẫu', variant: 'warning' } : undefined}
        actions={
          <>
            {isOverdueView ? (
              <Button
                variant="secondary"
                label="Tất cả công việc"
                icon={<ListTodo size={16} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => changeView('all')}
              />
            ) : (
              <Button
                variant="secondary"
                label="Xuất báo cáo"
                icon={<Download size={16} strokeWidth={1.6} aria-hidden="true" />}
                onClick={exportReport}
              />
            )}
            {canAssignTasks ? (
              <Button
                variant="primary"
                label="Giao việc"
                icon={<Plus size={16} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => {
                  setFilterOpen(false);
                  setCreating(true);
                }}
              />
            ) : null}
          </>
        }
      />

      <KpiGrid
        ariaLabel="Chỉ số công việc"
        items={[
          {
            id: 'total',
            label: 'Tổng công việc',
            value: statTotal,
            note: 'Toàn bộ công việc',
            icon: <ListTodo size={16} strokeWidth={1.6} />,
            tone: 'accent',
          },
          {
            id: 'in-progress',
            label: 'Đang thực hiện',
            value: statInProgress,
            note:
              statInProgress === 0
                ? 'Chưa có việc đang xử lý'
                : `Chiếm ${statTotal > 0 ? Math.round((statInProgress / statTotal) * 100) : 0}% tổng số`,
            icon: <Clock size={16} strokeWidth={1.6} />,
            tone: 'info',
          },
          {
            id: 'done',
            label: 'Hoàn thành',
            value: statDone,
            note: `Tỷ lệ hoàn thành ${completionPct}%`,
            icon: <CheckSquare size={16} strokeWidth={1.6} />,
            tone: 'success',
          },
          {
            id: 'overdue',
            label: 'Quá hạn',
            value: statOverdue,
            note: overdueNum > 0 ? 'Cần ưu tiên xử lý' : 'Không có việc quá hạn',
            icon: <AlertTriangle size={16} strokeWidth={1.6} />,
            tone: overdueNum > 0 ? 'error' : 'neutral',
          },
        ]}
      />

      {loadError ? (
        <ErrorState
          title="Không tải được công việc"
          description={loadError}
          onRetry={() => setReloadTick((tick) => tick + 1)}
        />
      ) : null}

      <div {...stylex.props(qtaskStyles.splitBody)}>
        <div {...stylex.props(qtaskStyles.splitMain)}>
          <Card padding={0} xstyle={qtaskStyles.sectionCard}>
            <div {...stylex.props(qtaskStyles.cardHeadBar)}>
              <HStack gap={2} vAlign="center">
                <Heading level={2}>Công việc</Heading>
                <Badge variant="neutral" label={`${totalCount} mục`} />
              </HStack>

              <HStack gap={2} vAlign="center" wrap="wrap">
                <SegmentedControl
                  value={viewMode}
                  onChange={(next) => setViewMode(next as 'table' | 'cards' | 'kanban')}
                  label="Chế độ hiển thị"
                  size="sm"
                >
                  <SegmentedControlItem
                    value="table"
                    label="Bảng"
                    icon={<List size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                  <SegmentedControlItem
                    value="cards"
                    label="Thẻ"
                    icon={<LayoutGrid size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                  <SegmentedControlItem
                    value="kanban"
                    label="Kanban"
                    icon={<Columns3 size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                </SegmentedControl>

                {canManageTags ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Quản lý nhãn"
                    icon={<Tag size={15} strokeWidth={1.5} aria-hidden="true" />}
                    onClick={() => {
                      setFilterOpen(false);
                      setTagDialogOpen(true);
                    }}
                  />
                ) : null}

                <Popover
                  isOpen={filterOpen}
                  onOpenChange={setFilterOpen}
                  label="Bộ lọc bảng công việc"
                  placement="below"
                  alignment="end"
                  width={280}
                  hasLightDismiss={false}
                  content={filterOpen ? filterPopoverContent : null}
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Lọc"
                    icon={<ListFilter size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                </Popover>
              </HStack>
            </div>

            <div {...stylex.props(qtaskStyles.cardToolbar)}>
              <div {...stylex.props(qtaskStyles.tabStripWrap)}>
                <TabList
                  value={view}
                  onChange={(nextView) => changeView(nextView as ViewId)}
                  size="sm"
                  role="tablist"
                  aria-label="Phạm vi công việc"
                >
                  {VIEWS.map((tabItem) => (
                    <Tab
                      key={tabItem.id}
                      value={tabItem.id}
                      label={tabItem.label}
                      panelId={viewPanelId}
                    />
                  ))}
                </TabList>
              </div>

              <div {...stylex.props(qtaskStyles.toolbarSearch)}>
                <TextInput
                  type="search"
                  label="Tìm theo tên hoặc mã công việc"
                  isLabelHidden
                  placeholder="Tìm theo tên hoặc mã công việc"
                  startIcon={<Search size={15} strokeWidth={1.5} aria-hidden="true" />}
                  hasClear
                  size="sm"
                  width="100%"
                  value={query}
                  onChange={(nextQuery) => {
                    setPage(1);
                    setQuery(nextQuery);
                    syncUrl({ q: nextQuery, page: 1 });
                  }}
                />
              </div>
            </div>

            <div id={viewPanelId} role="tabpanel">
            {viewMode === 'kanban' ? (
              <QTaskKanbanBoard
                tasks={visible}
                selectedId={selected?.id ?? null}
                pendingIds={pendingIds}
                onSelectTask={(t) => setSelectedId(t.id)}
                onMoveTask={changeStatus}
                resolveDepartmentName={departmentName}
                onDeleteTask={removeTask}
              />
            ) : viewMode === 'table' ? (
              paged.length === 0 ? (
                <div {...stylex.props(qtaskStyles.emptyPad)}>
                  <EmptyState
                    inline
                    icon={<CheckSquare size={20} strokeWidth={1.6} aria-hidden="true" />}
                    title={
                      isOverdueView
                        ? 'Không có công việc quá hạn'
                        : 'Không có công việc nào khớp với lựa chọn hiện tại'
                    }
                    description={
                      isOverdueView
                        ? 'Bạn không có công việc trễ hạn theo bộ lọc hiện tại.'
                        : 'Thử thay đổi bộ lọc, phạm vi hoặc từ khóa tìm kiếm.'
                    }
                    action={
                      isOverdueView ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          label="Xem tất cả công việc"
                          icon={<ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={() => changeView('all')}
                        />
                      ) : undefined
                    }
                  />
                </div>
              ) : (
                <div {...stylex.props(qtaskStyles.tableScroll)}>
                  <Table density="balanced" dividers="rows" hasHover>
                    <TableHeader>
                      <TableRow isHeaderRow>
                        <TableHeaderCell>Mã</TableHeaderCell>
                        <TableHeaderCell>Công việc</TableHeaderCell>
                        <TableHeaderCell>Dự án</TableHeaderCell>
                        <TableHeaderCell>Gói thầu</TableHeaderCell>
                        <TableHeaderCell>Người phụ trách</TableHeaderCell>
                        <TableHeaderCell>Thời hạn</TableHeaderCell>
                        <TableHeaderCell>Trạng thái</TableHeaderCell>
                        <TableHeaderCell aria-label="Thao tác" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paged.map((task) => {
                        const badgeLabel = task.displayStatus ?? task.status;
                        const taskOverdue = isOverdue(task);
                        const checklistTotal = task.checklistTotal ?? 0;
                        const subtaskCount = task.subtaskCount ?? 0;
                        const blockedByCount = task.blockedByCount ?? 0;
                        const taskTags = task.tags ?? [];
                        const recurrenceLabel = task.recurrenceRule
                          ? formatRecurrenceLabel(task.recurrenceRule)
                          : null;
                        const parentTask = task.parentTaskId
                          ? (tasks.find((entry) => entry.id === task.parentTaskId) ?? null)
                          : null;
                        const workPackage =
                          workPackages.find((row) => row.id === task.workPackageId) ?? null;
                        const isSelected = selected?.id === task.id;
                        return (
                          <TableRow
                            key={task.id}
                            xstyle={
                              isSelected
                                ? [qtaskStyles.clickableTableRow, qtaskStyles.selectedTableRow]
                                : [qtaskStyles.clickableTableRow]
                            }
                            data-selected={isSelected ? 'true' : undefined}
                            onClick={() => setSelectedId(task.id)}
                          >
                            <TableCell>
                              <Text type="code" size="sm" color="secondary" hasTabularNumbers>
                                {task.code}
                              </Text>
                            </TableCell>
                            <TableCell xstyle={qtaskStyles.tableTitleCell}>
                              <div {...stylex.props(qtaskStyles.tableTitleRow)}>
                                {task.parentTaskId ? (
                                  <span
                                    {...stylex.props(qtaskStyles.subtaskHierarchyPrefix)}
                                    data-subtask-indicator="true"
                                  >
                                    <CornerDownRight size={13} strokeWidth={1.5} aria-hidden="true" />
                                    <span>{parentTask ? `Việc con · ${parentTask.code}` : 'Việc con'}</span>
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  {...stylex.props(qtaskStyles.tableTitleBtn)}
                                  aria-current={isSelected ? 'true' : undefined}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setSelectedId(task.id);
                                  }}
                                >
                                  {task.title}
                                </button>
                              </div>
                              {checklistTotal > 0 ||
                              subtaskCount > 0 ||
                              recurrenceLabel !== null ||
                              taskTags.length > 0 ? (
                                <div {...stylex.props(qtaskStyles.metaChipsRow)}>
                                  {checklistTotal > 0 ? (
                                    <span {...stylex.props(qtaskStyles.metaChip)}>
                                      <CheckSquare size={12} strokeWidth={1.5} aria-hidden="true" />
                                      <span>{`${task.checklistDone ?? 0}/${checklistTotal}`}</span>
                                    </span>
                                  ) : null}
                                  {subtaskCount > 0 ? (
                                    <span {...stylex.props(qtaskStyles.metaChip)}>
                                      <GitBranch size={12} strokeWidth={1.5} aria-hidden="true" />
                                      <span>{`${task.subtaskDoneCount ?? 0}/${subtaskCount} việc con`}</span>
                                    </span>
                                  ) : null}
                                  {recurrenceLabel ? (
                                    <span {...stylex.props(qtaskStyles.metaChip)}>
                                      <Repeat size={12} strokeWidth={1.5} aria-hidden="true" />
                                      <span>{recurrenceLabel}</span>
                                    </span>
                                  ) : null}
                                  {taskTags.slice(0, 2).map((tag) => (
                                    <Badge
                                      key={tag.id}
                                      variant={getTagBadgeVariant(tag.color)}
                                      label={tag.name}
                                    />
                                  ))}
                                  {taskTags.length > 2 ? (
                                    <Badge variant="neutral" label={`+${taskTags.length - 2}`} />
                                  ) : null}
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <Text size="sm">
                                {task.project ?? departmentName(task.departmentId, task.departmentName)}
                              </Text>
                            </TableCell>
                            <TableCell>
                              {workPackage ? (
                                <span title={workPackage.project?.name ?? ''}>
                                  <Text size="sm">{workPackage.name}</Text>
                                </span>
                              ) : (
                                <Text size="sm" color="secondary">
                                  —
                                </Text>
                              )}
                            </TableCell>
                            <TableCell>
                              <HStack gap={2} vAlign="center">
                                <Avatar name={task.assigneeName} size="sm" tooltip={false} />
                                <Text size="sm">{task.assigneeName}</Text>
                              </HStack>
                            </TableCell>
                            <TableCell>
                              <Text size="sm" hasTabularNumbers>
                                {formatDueDate(task.dueDate)}
                              </Text>
                            </TableCell>
                            <TableCell>
                              <HStack gap={1.5} vAlign="center" wrap="wrap">
                                <Badge variant={getStatusBadgeVariant(badgeLabel)} label={badgeLabel} />
                                {taskOverdue && badgeLabel !== 'Quá hạn' ? (
                                  <Badge variant="error" label="Quá hạn" />
                                ) : null}
                                {blockedByCount > 0 ? (
                                  <Badge variant="warning" label={`Bị chặn (${blockedByCount})`} />
                                ) : null}
                              </HStack>
                            </TableCell>
                            <TableCell>
                              <div
                                {...stylex.props(qtaskStyles.interactiveSlot)}
                                onClick={(event) => event.stopPropagation()}
                              >
                                <MoreMenu
                                  label={`Thao tác ${task.title}`}
                                  size="sm"
                                  variant="ghost"
                                  placement="below"
                                  alignment="end"
                                  items={buildRowMenuItems(task)}
                                />
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )
            ) : paged.length === 0 ? (
              <div {...stylex.props(qtaskStyles.emptyPad)}>
                <EmptyState
                  title="Không có công việc nào khớp với lựa chọn hiện tại"
                  description="Thử thay đổi bộ lọc, phạm vi hoặc từ khóa tìm kiếm."
                />
              </div>
            ) : (
              <div {...stylex.props(qtaskStyles.cardsGrid)}>
                {paged.map((task, index) => {
                  const badgeLabel = task.displayStatus ?? task.status;
                  const taskOverdue = isOverdue(task);
                  const checklistTotal = task.checklistTotal ?? 0;
                  const subtaskCount = task.subtaskCount ?? 0;
                  const blockedByCount = task.blockedByCount ?? 0;
                  const taskTags = task.tags ?? [];
                  const recurrenceLabel = task.recurrenceRule
                    ? formatRecurrenceLabel(task.recurrenceRule)
                    : null;
                  const isSelected = selected?.id === task.id;
                  return (
                    <Card
                      key={task.id}
                      padding={4}
                      xstyle={[
                        qtaskStyles.taskCard,
                        isSelected && qtaskStyles.taskCardSelected,
                        index >= 4 && qtaskStyles.taskCardDeferred,
                      ]}
                      onClick={() => setSelectedId(task.id)}
                    >
                      <div {...stylex.props(qtaskStyles.taskCardBody)}>
                        <HStack gap={2} hAlign="between" vAlign="center">
                          <Text type="code" size="sm" color="secondary" hasTabularNumbers>
                            {task.code}
                          </Text>
                          <HStack gap={1.5} vAlign="center" wrap="wrap">
                            <Badge variant={getStatusBadgeVariant(badgeLabel)} label={badgeLabel} />
                            {taskOverdue && badgeLabel !== 'Quá hạn' ? (
                              <Badge variant="error" label="Quá hạn" />
                            ) : null}
                            {blockedByCount > 0 ? (
                              <Badge variant="warning" label={`Bị chặn (${blockedByCount})`} />
                            ) : null}
                            <div
                              {...stylex.props(qtaskStyles.interactiveSlot)}
                              onClick={(event) => event.stopPropagation()}
                            >
                              <MoreMenu
                                label={`Thao tác ${task.title}`}
                                size="sm"
                                variant="ghost"
                                placement="below"
                                alignment="end"
                                items={buildRowMenuItems(task)}
                              />
                            </div>
                          </HStack>
                        </HStack>

                        <Heading level={3}>
                          <button
                            type="button"
                            {...stylex.props(qtaskStyles.tableTitleBtn)}
                            aria-current={isSelected ? 'true' : undefined}
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedId(task.id);
                            }}
                          >
                            {task.title}
                          </button>
                        </Heading>

                        <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                          <Text type="supporting" color="secondary">
                            {task.project ?? departmentName(task.departmentId, task.departmentName)}
                          </Text>
                          <Badge
                            variant={getPriorityBadgeVariant(task.priority)}
                            label={task.priority ?? 'Ưu tiên cao'}
                          />
                        </HStack>

                        {checklistTotal > 0 ||
                        subtaskCount > 0 ||
                        recurrenceLabel !== null ||
                        taskTags.length > 0 ? (
                          <div {...stylex.props(qtaskStyles.metaChipsRow)}>
                            {checklistTotal > 0 ? (
                              <span {...stylex.props(qtaskStyles.metaChip)}>
                                <CheckSquare size={12} strokeWidth={1.5} aria-hidden="true" />
                                <span>{`${task.checklistDone ?? 0}/${checklistTotal}`}</span>
                              </span>
                            ) : null}
                            {subtaskCount > 0 ? (
                              <span {...stylex.props(qtaskStyles.metaChip)}>
                                <GitBranch size={12} strokeWidth={1.5} aria-hidden="true" />
                                <span>{`${task.subtaskDoneCount ?? 0}/${subtaskCount} việc con`}</span>
                              </span>
                            ) : null}
                            {recurrenceLabel ? (
                              <span {...stylex.props(qtaskStyles.metaChip)}>
                                <Repeat size={12} strokeWidth={1.5} aria-hidden="true" />
                                <span>{recurrenceLabel}</span>
                              </span>
                            ) : null}
                            {taskTags.slice(0, 2).map((tag) => (
                              <Badge
                                key={tag.id}
                                variant={getTagBadgeVariant(tag.color)}
                                label={tag.name}
                              />
                            ))}
                            {taskTags.length > 2 ? (
                              <Badge variant="neutral" label={`+${taskTags.length - 2}`} />
                            ) : null}
                          </div>
                        ) : null}

                        <HStack
                          gap={2}
                          hAlign="between"
                          vAlign="center"
                          xstyle={qtaskStyles.taskCardFoot}
                        >
                          <HStack gap={2} vAlign="center">
                            <Avatar name={task.assigneeName} size="sm" tooltip={false} />
                            <Text size="sm">{task.assigneeName}</Text>
                          </HStack>
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {formatDueDate(task.dueDate)}
                          </Text>
                        </HStack>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
            </div>

            <div {...stylex.props(qtaskStyles.cardFootBar)}>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {viewMode === 'kanban'
                  ? `Hiển thị ${visible.length} trên ${totalCount} công việc`
                  : `Hiển thị ${paged.length} trên ${totalCount} công việc`}
              </Text>
              {viewMode !== 'kanban' ? (
                <HStack gap={2} vAlign="center">
                  {safePage > 1 ? (
                    <IconButton
                      variant="secondary"
                      size="sm"
                      label="Trang trước"
                      icon={<ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />}
                      onClick={() => {
                        const prevPage = Math.max(1, safePage - 1);
                        setPage(prevPage);
                        syncUrl({ page: prevPage });
                      }}
                    />
                  ) : null}
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {`Trang ${safePage} / ${totalPages}`}
                  </Text>
                  <IconButton
                    variant="secondary"
                    size="sm"
                    label="Trang sau"
                    icon={<ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />}
                    isDisabled={safePage >= totalPages}
                    onClick={() => {
                      const nextPage = Math.min(totalPages, safePage + 1);
                      setPage(nextPage);
                      syncUrl({ page: nextPage });
                    }}
                  />
                </HStack>
              ) : null}
            </div>
          </Card>
        </div>

        <TaskDetailDrawer
          task={selected}
          departmentName={selected ? departmentName(selected.departmentId, selected.departmentName) : 'Nhân sự'}
          pending={selected ? pendingIds.has(selected.id) : false}
          onClose={() => setSelectedId(null)}
          onStatusChange={(status) => {
            if (selected) void changeStatus(selected, status);
          }}
          onComplete={() => {
            if (selected) void changeStatus(selected, 'Hoàn thành');
          }}
          currentUserName={me.name ?? sessionMe?.name ?? 'Thành viên'}
          allTasks={tasks}
          people={people}
          tags={tags}
          onSelectTask={(id) => setSelectedId(id)}
          onTaskUpdated={(patch, taskId) => {
            const targetId = taskId ?? selected?.id;
            if (targetId) applyTaskStatsPatch(targetId, patch);
          }}
          onSubtaskCreated={handleSubtaskCreated}
        />
      </div>

      {canAssignTasks ? (
        <CreateTaskModal
          open={creating}
          onOpenChange={closeModal}
          people={people}
          tags={tags}
          currentUser={{ id: sessionMe?.id ?? me.id, role: effectiveRole }}
          onCreated={(task) => {
            upsert(task);
            setServerTotal((prev) => (prev !== null ? prev + 1 : prev));
            refreshAnalyticsOverview();
            window.dispatchEvent(new CustomEvent('qsystem:task-created'));
            toast.success(`Đã giao việc ${task.code} cho ${task.assigneeName}`);
          }}
        />
      ) : null}

      {canManageTags ? (
        <TagManagementDialog
          open={tagDialogOpen}
          onOpenChange={setTagDialogOpen}
          tags={tags}
          onTagsChanged={setTags}
        />
      ) : null}

      {softGuardDialog}
    </section>
  );
}
