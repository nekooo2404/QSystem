'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  listTags,
  listTasks,
  listTasksPage,
  listWorkPackages,
  updateTaskStatus,
  type CompanyTag,
  type TaskStatus,
  type WorkPackageRow,
} from '../../../lib/adapters/tasks.adapter';
import { apiFetch, ApiError } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import { humanizeApiError } from '../../../lib/errors/humanize';
import { toast } from '../../../components/ui';
import type { AssigneeOption } from '../../../components/qtask/CreateTaskModal';
import {
  applyStatusPatch,
  canUseDevPersistence,
  loadStoredTasks,
  sanitizeCsvCell,
  saveStoredTasks,
} from '../../../components/qtask/qtask.storage';
import {
  formatDueDate,
  getSampleTasks,
  type TaskStatsPatch,
  type TaskViewItem,
} from '../../../components/qtask/TaskDetailContent';
import {
  FILTER_ALL,
  isOverdue,
  mergeSampleTasks,
  toViewTask,
  VIEWS,
  type Department,
  type TaskWorkspaceFilters,
  type ViewId,
} from '../types/task-workspace.types';

export function useTaskWorkspace(initialView?: ViewId) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const paramView = searchParams.get('view');
  const view: ViewId = VIEWS.some((entry) => entry.id === paramView)
    ? (paramView as ViewId)
    : (initialView ?? 'all');

  const initialQuery = searchParams.get('q') ?? '';
  const initialPage = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const initialFilters: TaskWorkspaceFilters = {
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
  const [filters, setFilters] = React.useState<TaskWorkspaceFilters>(initialFilters);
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
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [savedFilters, setSavedFilters] = React.useState<Array<{
    name: string;
    query: string;
    filters: TaskWorkspaceFilters;
    view: ViewId;
  }>>([]);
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
    try {
      const raw = window.localStorage.getItem('qsystem:task:saved-filters');
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) setSavedFilters(parsed as typeof savedFilters);
    } catch {
      // A malformed preference must never block the workspace.
    }
  }, []);

  React.useEffect(() => {
    setSelectedIds((current) => {
      const visibleIds = new Set(tasks.map((task) => task.id));
      const next = new Set(Array.from(current).filter((id) => visibleIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [tasks]);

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
    (id?: string | null, fallback?: string) =>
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
    (next: { view?: ViewId; q?: string; filters?: TaskWorkspaceFilters; page?: number }) => {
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

  const changeView = React.useCallback(
    (next: ViewId) => {
      setPage(1);
      syncUrl({ view: next, page: 1 });
    },
    [syncUrl],
  );

  const closeModal = React.useCallback(
    (nextOpen: boolean) => {
      setCreating(nextOpen);
      if (!nextOpen && searchParams.get('giao-viec') === '1') {
        const params = new URLSearchParams(searchParams.toString());
        params.delete('giao-viec');
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      }
    },
    [pathname, router, searchParams],
  );

  const upsert = React.useCallback(
    (task: TaskViewItem) => {
      if (task.id.startsWith('sample-page-')) {
        setEditedSampleMap((prev) => ({ ...prev, [task.id]: task }));
      } else {
        setTasks((current) => [task, ...current.filter((entry) => entry.id !== task.id)]);
      }
      if (canUseDevPersistence() && (usingSample || task.isSample)) {
        saveStoredTasks((prev) => {
          if (task.id.startsWith('sample-')) {
            return { ...prev, editedAll: { ...prev.editedAll, [task.id]: task } };
          }
          return {
            ...prev,
            customAll: [task, ...prev.customAll.filter((entry) => entry.id !== task.id)],
          };
        });
      }
    },
    [usingSample],
  );

  const removeTask = React.useCallback(
    (task: TaskViewItem) => {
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
    },
    [selectedId],
  );

  const cyclePriority = React.useCallback(
    (task: TaskViewItem) => {
      const order: ('Ưu tiên cao' | 'Trung bình' | 'Thấp')[] = ['Ưu tiên cao', 'Trung bình', 'Thấp'];
      const curIdx = order.indexOf(task.priority ?? 'Ưu tiên cao');
      const nextPriority = order[(curIdx + 1) % order.length];
      upsert({ ...task, priority: nextPriority });
      toast.success(`Đã chuyển mức ưu tiên ${task.code} sang ${nextPriority}`);
    },
    [upsert],
  );

  const applyTaskStatsPatch = React.useCallback(
    (targetId: string, patch: TaskStatsPatch) => {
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
              return { ...prev, editedAll: { ...prev.editedAll, [targetId]: updatedTask } };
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
    },
    [tasks, usingSample],
  );

  const handleSubtaskCreated = React.useCallback(
    (sub: TaskViewItem) => {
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
    },
    [usingSample],
  );

  const syncParentSubtaskDoneDelta = React.useCallback(
    (parentTaskId: string | null | undefined, prevStatus: TaskStatus, nextStatus: TaskStatus) => {
      if (!parentTaskId || prevStatus === nextStatus) return;
      const wasDone = prevStatus === 'Hoàn thành';
      const isNowDone = nextStatus === 'Hoàn thành';
      if (wasDone === isNowDone) return;
      const delta = isNowDone ? 1 : -1;
      setTasks((current) =>
        current.map((entry) =>
          entry.id === parentTaskId
            ? { ...entry, subtaskDoneCount: Math.max(0, (entry.subtaskDoneCount ?? 0) + delta) }
            : entry,
        ),
      );
    },
    [],
  );

  const changeStatus = React.useCallback(
    async (task: TaskViewItem, status: TaskStatus, bypassSoftGuard = false) => {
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
    },
    [refreshAnalyticsOverview, syncParentSubtaskDoneDelta, upsert],
  );

  const toggleTaskSelection = React.useCallback((taskId: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }, []);

  const toggleAllVisible = React.useCallback((taskIds: string[]) => {
    setSelectedIds((current) => {
      const allSelected = taskIds.length > 0 && taskIds.every((id) => current.has(id));
      const next = new Set(current);
      if (allSelected) taskIds.forEach((id) => next.delete(id));
      else taskIds.forEach((id) => next.add(id));
      return next;
    });
  }, []);

  const clearSelection = React.useCallback(() => setSelectedIds(new Set()), []);

  const bulkChangeStatus = React.useCallback(
    async (status: TaskStatus) => {
      const selected = tasks.filter((task) => selectedIds.has(task.id));
      for (const task of selected) await changeStatus(task, status);
      clearSelection();
    },
    [changeStatus, clearSelection, selectedIds, tasks],
  );

  const bulkDelete = React.useCallback(() => {
    tasks.filter((task) => selectedIds.has(task.id)).forEach(removeTask);
    clearSelection();
  }, [clearSelection, removeTask, selectedIds, tasks]);

  const persistSavedFilters = React.useCallback((next: typeof savedFilters) => {
    setSavedFilters(next);
    try {
      window.localStorage.setItem('qsystem:task:saved-filters', JSON.stringify(next));
    } catch {
      // Preferences are best-effort only.
    }
  }, []);

  const saveCurrentFilter = React.useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      persistSavedFilters([
        ...savedFilters.filter((entry) => entry.name !== trimmed),
        { name: trimmed, query, filters, view },
      ]);
    },
    [filters, persistSavedFilters, query, savedFilters, view],
  );

  const applySavedFilter = React.useCallback(
    (entry: (typeof savedFilters)[number]) => {
      setQuery(entry.query);
      setFilters(entry.filters);
      setPage(1);
      syncUrl({ view: entry.view, q: entry.query, filters: entry.filters, page: 1 });
    },
    [syncUrl],
  );

  const removeSavedFilter = React.useCallback(
    (name: string) => persistSavedFilters(savedFilters.filter((entry) => entry.name !== name)),
    [persistSavedFilters, savedFilters],
  );

  const exportReport = React.useCallback(() => {
    const rows = [
      ['Mã', 'Công việc', 'Dự án', 'Người phụ trách', 'Thời hạn', 'Trạng thái'],
      ...visible.map((t) => [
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
  }, [departmentName, visible]);

  // Derived KPI statistics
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
  const isOverview = searchParams?.get('muc') === 'tong-quan';

  return {
    view,
    isOverview,
    tasks,
    visible,
    paged,
    usingSample,
    initialLoading,
    loadError,
    people,
    workPackages,
    tags,
    setTags,
    tagDialogOpen,
    setTagDialogOpen,
    softGuardPending,
    setSoftGuardPending,
    filters,
    setFilters,
    filterOpen,
    setFilterOpen,
    viewMode,
    setViewMode,
    query,
    setQuery,
    page,
    setPage,
    totalCount,
    totalPages,
    safePage,
    setServerTotal,
    selected,
    selectedId,
    setSelectedId,
    selectedIds,
    toggleTaskSelection,
    toggleAllVisible,
    clearSelection,
    bulkChangeStatus,
    bulkDelete,
    savedFilters,
    saveCurrentFilter,
    applySavedFilter,
    removeSavedFilter,
    creating,
    setCreating,
    me,
    sessionMe,
    pendingIds,
    viewPanelId,
    effectiveRole,
    canManageTags,
    canAssignTasks,
    statTotal,
    statInProgress,
    statDone,
    statOverdue,
    completionPct,
    projectSelectOptions,
    assigneeSelectOptions,
    tagSelectOptions,
    blockedSelectOptions,
    departmentName,
    syncUrl,
    changeView,
    closeModal,
    upsert,
    removeTask,
    cyclePriority,
    applyTaskStatsPatch,
    handleSubtaskCreated,
    changeStatus,
    exportReport,
    refreshAnalyticsOverview,
    retryLoad: () => setReloadTick((tick) => tick + 1),
  };
}
