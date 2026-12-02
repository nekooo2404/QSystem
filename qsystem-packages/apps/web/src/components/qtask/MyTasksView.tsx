'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Popover } from '@astryxdesign/core/Popover';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronUp,
  Columns3,
  GitBranch,
  LayoutGrid,
  List,
  ListFilter,
  ListTodo,
  Plus,
  Repeat,
} from 'lucide-react';
import {
  buildWeeklyAgendaEntries,
  CALENDAR_CHANGED_EVENT,
  listCalendarEvents,
  mapOrgEventToCalendarView,
  type CalendarEventView,
  type WeeklyAgendaEntry,
} from '../../lib/adapters/calendar.adapter';
import {
  computeTaskOverdue,
  formatRecurrenceLabel,
  getTagBadgeVariant,
  listTags,
  listTasks,
  updateTaskStatus,
  type CompanyTag,
  type Task,
  type TaskStatus,
} from '../../lib/adapters/tasks.adapter';
import { apiFetch, ApiError } from '../../lib/api/client';
import { useSession } from '../../lib/auth/session-context';
import {
  addLocalDaysIso,
  diffCalendarDays,
  formatRelativeViDate,
  getLocalDateIso,
  getLocalIsoWeekday,
} from '../../lib/date';
import { humanizeApiError } from '../../lib/errors/humanize';
import { ConfirmDialog, EmptyState, ErrorState, PageHeader, toast } from '../ui';
import { TaskSummaryStrip } from './TaskSummaryStrip';
import { CreateTaskModal, type AssigneeOption } from './CreateTaskModal';
import { QTaskKanbanBoard } from './QTaskKanbanBoard';
import {
  applyStatusPatch,
  canUseDevPersistence,
  loadStoredCalendarEvents,
  loadStoredTasks,
  recordCreatedTaskInStorage,
  saveStoredTasks,
  type StoredTasksState,
} from './qtask.storage';
import { qtaskStyles } from './qtask.styles';
import {
  formatDueDate,
  getPriorityBadgeVariant,
  getStatusBadgeVariant,
  TaskDetailDrawer,
  type TaskStatsPatch,
  type TaskViewItem,
} from './TaskDetailContent';

const FILTER_ALL = '__all__';

const MY_STATUS_FILTER_OPTIONS = [
  { value: FILTER_ALL, label: 'Tất cả trạng thái' },
  { value: 'Cần làm', label: 'Cần làm' },
  { value: 'Đang làm', label: 'Đang làm' },
  { value: 'Chờ duyệt', label: 'Chờ duyệt' },
  { value: 'Hoàn thành', label: 'Hoàn thành' },
  { value: 'Quá hạn', label: 'Quá hạn' },
  { value: 'Ưu tiên cao', label: 'Ưu tiên cao' },
  { value: 'Cần xử lý', label: 'Cần xử lý' },
];

function getSampleMyTasks(): TaskViewItem[] {
  const todayIso = addLocalDaysIso(0);
  const tomorrowIso = addLocalDaysIso(1);
  const yesterdayIso = addLocalDaysIso(-1);
  const plus2Iso = addLocalDaysIso(2);
  return [
    {
      id: 'my-1005',
      code: '#1005',
      title: 'Duyệt yêu cầu nghỉ phép tháng 11',
      project: 'QHRM',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: todayIso,
      dueLabel: formatRelativeViDate(todayIso),
      status: 'Đang làm',
      displayStatus: 'Ưu tiên cao',
      priority: 'Ưu tiên cao',
      bucket: 'today',
      departmentName: 'Nhân sự',
      description: 'Kiểm tra hồ sơ nghỉ phép tháng 11 và phê duyệt cho nhân sự phòng Kinh doanh.',
      updatedLabel: 'Cập nhật 1 giờ trước',
      isSample: true,
    },
    {
      id: 'my-1006',
      code: '#1006',
      title: 'Hoàn thiện giao diện báo cáo quý IV',
      project: 'QTask',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: todayIso,
      dueLabel: formatRelativeViDate(todayIso),
      status: 'Đang làm',
      displayStatus: 'Đang làm',
      priority: 'Trung bình',
      bucket: 'today',
      departmentName: 'Sản phẩm',
      description: 'Hoàn tất biểu đồ tổng hợp số liệu và kiểm tra hiển thị trên cả chế độ Sáng và Tối.',
      updatedLabel: 'Cập nhật 2 giờ trước',
      isSample: true,
    },
    {
      id: 'my-1007',
      code: '#1007',
      title: 'Kiểm tra phân quyền phòng ban',
      project: 'QSystem',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: tomorrowIso,
      dueLabel: formatRelativeViDate(tomorrowIso),
      status: 'Đang làm',
      displayStatus: 'Đang làm',
      priority: 'Trung bình',
      bucket: 'upcoming',
      departmentName: 'Kỹ thuật',
      description: 'Đối chiếu phân quyền truy cập tài liệu và công việc theo từng phòng ban.',
      updatedLabel: 'Cập nhật 3 giờ trước',
      isSample: true,
    },
    {
      id: 'my-1008',
      code: '#1008',
      title: 'Rà soát dữ liệu khách hàng',
      project: 'QCRM',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: yesterdayIso,
      dueLabel: formatRelativeViDate(yesterdayIso),
      status: 'Đang làm',
      isOverdue: true,
      displayStatus: 'Cần xử lý',
      priority: 'Ưu tiên cao',
      departmentName: 'Kinh doanh',
      description: 'Làm sạch dữ liệu khách hàng doanh nghiệp và cập nhật người phụ trách chăm sóc.',
      updatedLabel: 'Cập nhật hôm qua',
      isSample: true,
    },
    {
      id: 'my-1009',
      code: '#1009',
      title: 'Chuẩn bị tài liệu họp phòng',
      project: 'Nội bộ',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: plus2Iso,
      dueLabel: formatRelativeViDate(plus2Iso),
      status: 'Chờ duyệt',
      displayStatus: 'Chờ duyệt',
      priority: 'Thấp',
      bucket: 'upcoming',
      departmentName: 'Vận hành',
      description: 'Tổng hợp biên bản cuộc họp tuần trước và lịch trình công việc tuần tới.',
      updatedLabel: 'Cập nhật 5 giờ trước',
      isSample: true,
    },
  ];
}

function getExtraMyTasks(): TaskViewItem[] {
  const todayIso = addLocalDaysIso(0);
  const plus3Iso = addLocalDaysIso(3);
  const plus4Iso = addLocalDaysIso(4);
  const plus5Iso = addLocalDaysIso(5);
  const minus1Iso = addLocalDaysIso(-1);
  const minus2Iso = addLocalDaysIso(-2);
  return [
    {
      id: 'my-1010',
      code: '#1010',
      title: 'Cập nhật biểu mẫu đánh giá nhân sự Q4',
      project: 'QHRM',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: todayIso,
      dueLabel: formatRelativeViDate(todayIso),
      status: 'Đang làm',
      displayStatus: 'Đang làm',
      priority: 'Trung bình',
      bucket: 'today',
      departmentName: 'Nhân sự',
      description: 'Điều chỉnh tiêu chí đánh giá định kỳ theo khung năng lực mới.',
      updatedLabel: 'Cập nhật 6 giờ trước',
      isSample: true,
    },
    {
      id: 'my-1011',
      code: '#1011',
      title: 'Đối soát báo cáo chi phí vận hành',
      project: 'QSystem',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: plus3Iso,
      dueLabel: formatRelativeViDate(plus3Iso),
      status: 'Chờ duyệt',
      displayStatus: 'Chờ duyệt',
      priority: 'Trung bình',
      bucket: 'upcoming',
      departmentName: 'Tài chính',
      description: 'Kiểm tra bảng kê chi phí hạ tầng và phần mềm trong tháng.',
      updatedLabel: 'Cập nhật hôm qua',
      isSample: true,
    },
    {
      id: 'my-1012',
      code: '#1012',
      title: 'Tổng hợp phản hồi người dùng QSocial',
      project: 'QSocial',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: plus4Iso,
      dueLabel: formatRelativeViDate(plus4Iso),
      status: 'Đang làm',
      displayStatus: 'Đang làm',
      priority: 'Thấp',
      bucket: 'upcoming',
      departmentName: 'Sản phẩm',
      description: 'Phân loại góp ý từ nhóm vận hành và gắn nhãn ưu tiên xử lý.',
      updatedLabel: 'Cập nhật hôm qua',
      isSample: true,
    },
    {
      id: 'my-1013',
      code: '#1013',
      title: 'Kiểm tra tài liệu API tích hợp CRM',
      project: 'QCRM',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: plus4Iso,
      dueLabel: formatRelativeViDate(plus4Iso),
      status: 'Đang làm',
      displayStatus: 'Đang làm',
      priority: 'Trung bình',
      bucket: 'upcoming',
      departmentName: 'Kỹ thuật',
      description: 'Xác minh schema webhook đồng bộ khách hàng mới giữa QCRM và QTask.',
      updatedLabel: 'Cập nhật 2 ngày trước',
      isSample: true,
    },
    {
      id: 'my-1014',
      code: '#1014',
      title: 'Lên lịch đào tạo quy trình bảo mật',
      project: 'Nội bộ',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: plus5Iso,
      dueLabel: formatRelativeViDate(plus5Iso),
      status: 'Đang làm',
      displayStatus: 'Đang làm',
      priority: 'Thấp',
      bucket: 'upcoming',
      departmentName: 'Vận hành',
      description: 'Mời đại diện các phòng ban tham gia buổi hướng dẫn định kỳ.',
      updatedLabel: 'Cập nhật 2 ngày trước',
      isSample: true,
    },
    {
      id: 'my-1015',
      code: '#1015',
      title: 'Chốt danh sách thiết bị làm việc mới',
      project: 'Nội bộ',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: minus1Iso,
      dueLabel: formatRelativeViDate(minus1Iso),
      status: 'Hoàn thành',
      displayStatus: 'Hoàn thành',
      priority: 'Trung bình',
      bucket: 'done',
      departmentName: 'Hành chính',
      description: 'Hoàn tất duyệt đề xuất cấp phát màn hình cho nhân sự mới.',
      updatedLabel: 'Hoàn thành tuần này',
      isSample: true,
    },
    {
      id: 'my-1016',
      code: '#1016',
      title: 'Rà soát ghi chú phát hành phiên bản 2.4',
      project: 'QSystem',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: minus2Iso,
      dueLabel: formatRelativeViDate(minus2Iso),
      status: 'Hoàn thành',
      displayStatus: 'Hoàn thành',
      priority: 'Thấp',
      bucket: 'done',
      departmentName: 'Sản phẩm',
      description: 'Kiểm tra danh sách thay đổi và phát hành thông báo nội bộ.',
      updatedLabel: 'Hoàn thành tuần này',
      isSample: true,
    },
  ];
}

const EXTRA_MY_TASK_IDS = new Set([
  'my-1010',
  'my-1011',
  'my-1012',
  'my-1013',
  'my-1014',
  'my-1015',
  'my-1016',
]);

const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

interface WeekDayItem {
  iso: string;
  label: string;
  day: number;
}

function buildCurrentWeekSchedule(now = new Date()): { rangeLabel: string; days: WeekDayItem[] } {
  const isoWeekday = getLocalIsoWeekday(now);
  const mondayOffset = -(isoWeekday - 1);
  const days = WEEKDAY_LABELS.map((label, index) => {
    const iso = addLocalDaysIso(mondayOffset + index, now);
    const [, , dayStr] = iso.split('-');
    return {
      iso,
      label,
      day: Number(dayStr),
    };
  });
  const first = days[0]!;
  const last = days[days.length - 1]!;
  const [, firstMonth, firstDay] = first.iso.split('-');
  const [, lastMonth, lastDay] = last.iso.split('-');
  const rangeLabel =
    firstMonth === lastMonth
      ? `${firstDay} – ${lastDay}/${lastMonth}`
      : `${firstDay}/${firstMonth} – ${lastDay}/${lastMonth}`;
  return { rangeLabel, days };
}

type MineTabId = 'all' | 'today' | 'upcoming' | 'done';

function toViewTask(task: Task): TaskViewItem {
  return {
    ...task,
    project: task.departmentId ? 'QSystem' : 'QTask',
    displayStatus: task.status,
    dueLabel: formatRelativeViDate(task.dueDate),
  };
}

function getBaseMySample(): TaskViewItem[] {
  return [...getSampleMyTasks(), ...getExtraMyTasks()];
}

function mergeMineSampleTasks(stored: StoredTasksState): TaskViewItem[] {
  const deleted = new Set(stored.deletedMine);
  const base = getBaseMySample()
    .filter((t) => !deleted.has(t.id))
    .map((t) => stored.editedMine[t.id] ?? t);
  const baseIds = new Set(base.map((t) => t.id));
  const custom = stored.customMine.filter((t) => !deleted.has(t.id) && !baseIds.has(t.id));
  return [...custom, ...base];
}

export function MyTasksView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [tasks, setTasks] = React.useState<TaskViewItem[]>(() =>
    canUseDevPersistence() ? getBaseMySample() : [],
  );
  const [usingSample, setUsingSample] = React.useState(() => canUseDevPersistence());
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);
  const [expanded, setExpanded] = React.useState(false);
  const [tab, setTab] = React.useState<MineTabId>('all');
  const [selectedDayIso, setSelectedDayIso] = React.useState<string>(() => getLocalDateIso());
  const [calHighlight, setCalHighlight] = React.useState(false);
  const [filterOpen, setFilterOpen] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState('');
  const [viewMode, setViewMode] = React.useState<'table' | 'cards' | 'kanban'>('table');
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [people, setPeople] = React.useState<AssigneeOption[]>([]);
  const [departments, setDepartments] = React.useState<{ id: string; name: string }[]>([]);
  const [tags, setTags] = React.useState<CompanyTag[]>([]);
  const [calendarEvents, setCalendarEvents] = React.useState<CalendarEventView[]>([]);
  const [softGuardPending, setSoftGuardPending] = React.useState<{
    task: TaskViewItem;
    nextStatus: TaskStatus;
  } | null>(null);
  const { me: sessionMe } = useSession();
  const [me, setMe] = React.useState<{
    id?: string;
    name?: string;
    role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE';
  }>(() =>
    sessionMe ? { id: sessionMe.id, name: sessionMe.name, role: sessionMe.role } : {},
  );
  const canCreateOwnTask = (sessionMe?.role ?? me.role) === 'DIRECTOR';
  const [pendingIds, setPendingIds] = React.useState(new Set<string>());
  const calendarRef = React.useRef<HTMLDivElement>(null);
  const highlightTimerRef = React.useRef<number | null>(null);
  const minePanelId = React.useId();

  React.useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  React.useEffect(() => {
    if (searchParams.get('giao-viec') === '1' && canCreateOwnTask) {
      setCreating(true);
    } else if (!canCreateOwnTask) {
      setCreating(false);
    }
  }, [searchParams, canCreateOwnTask]);

  React.useEffect(() => {
    const onTaskCreated = (event: Event) => {
      const detail = (event as CustomEvent<TaskViewItem>).detail;
      if (!detail?.id) return;
      const diff = diffCalendarDays(detail.dueDate);
      const item: TaskViewItem = {
        ...detail,
        dueLabel: formatRelativeViDate(detail.dueDate),
        bucket: detail.status === 'Hoàn thành' ? 'done' : diff <= 0 ? 'today' : 'upcoming',
      };
      setTasks((prev) => [item, ...prev.filter((entry) => entry.id !== detail.id)]);
    };
    window.addEventListener('qsystem:task-created', onTaskCreated);
    return () => window.removeEventListener('qsystem:task-created', onTaskCreated);
  }, []);

  React.useEffect(() => {
    let active = true;
    if (canUseDevPersistence()) {
      setTasks(mergeMineSampleTasks(loadStoredTasks()));
    }
    if (sessionMe) {
      setMe({ id: sessionMe.id, name: sessionMe.name, role: sessionMe.role });
    } else {
      void apiFetch<{ id: string; name: string; role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE' }>('/api/me')
        .then((user) => {
          if (active) setMe(user);
        })
        .catch(() => {});
    }
    void apiFetch<{ id: string; name: string }[]>('/api/org/departments')
      .then((items) => {
        if (active && Array.isArray(items)) setDepartments(items);
      })
      .catch(() => {});
    void apiFetch<{ id: string; name: string }[]>('/api/org/users')
      .then((items) => {
        if (active && Array.isArray(items)) setPeople(items);
      })
      .catch(() => {});
    void listTags()
      .then((items) => {
        if (active && Array.isArray(items)) setTags(items);
      })
      .catch(() => {});
    const loadRealEvents = () => {
      const localStored = canUseDevPersistence()
        ? loadStoredCalendarEvents<
            Omit<CalendarEventView, 'iso'> & { iso?: string }
          >().map((ev) => ({
            ...ev,
            iso:
              ev.iso ??
              `${String(ev.year).padStart(4, '0')}-${String(ev.month).padStart(2, '0')}-${String(ev.day).padStart(2, '0')}`,
          }))
        : [];
      void listCalendarEvents()
        .then((rows) => {
          if (!active) return;
          const remote = rows
            .map((row) => mapOrgEventToCalendarView(row))
            .filter((item): item is CalendarEventView => item !== null);
          const merged = [
            ...localStored,
            ...remote.filter((r) => !localStored.some((l) => l.id === r.id)),
          ];
          setCalendarEvents(merged);
        })
        .catch(() => {
          if (active) setCalendarEvents(localStored);
        });
    };
    loadRealEvents();
    window.addEventListener(CALENDAR_CHANGED_EVENT, loadRealEvents);
    void listTasks()
      .then((rows) => {
        if (!active) return;
        setLoadError(null);
        if (rows.length > 0) {
          setTasks(rows.map(toViewTask));
          setUsingSample(false);
        } else if (!canUseDevPersistence()) {
          setTasks([]);
          setUsingSample(false);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (process.env.NODE_ENV === 'test' || !canUseDevPersistence()) {
          setLoadError(
            err instanceof ApiError ? humanizeApiError(err.code, err.status) : humanizeApiError(),
          );
          setTasks([]);
          setUsingSample(false);
        }
      });
    return () => {
      active = false;
      window.removeEventListener(CALENDAR_CHANGED_EVENT, loadRealEvents);
    };
  }, [reloadTick, sessionMe]);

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

  const myTasks = React.useMemo(() => {
    if (usingSample || !me.id) return tasks;
    const mine = tasks.filter((t) => !t.assigneeId || t.assigneeId === me.id);
    return mine.length > 0 ? mine : tasks;
  }, [tasks, usingSample, me.id]);

  const filteredTasks = React.useMemo(() => {
    return myTasks.filter((task) => {
      if (tab === 'all' && usingSample && !expanded && !statusFilter && EXTRA_MY_TASK_IDS.has(task.id)) {
        return false;
      }
      if (tab === 'today') {
        if (task.status === 'Hoàn thành') return false;
        if (diffCalendarDays(task.dueDate) !== 0) return false;
      } else if (tab === 'upcoming') {
        if (task.status === 'Hoàn thành') return false;
        if (diffCalendarDays(task.dueDate) <= 0) return false;
      } else if (tab === 'done') {
        if (task.status !== 'Hoàn thành') return false;
      }
      if (statusFilter === 'Quá hạn') {
        if (!computeTaskOverdue(task.dueDate, task.status, task.isOverdue)) return false;
      } else if (
        statusFilter &&
        (task.displayStatus ?? task.status) !== statusFilter &&
        task.status !== statusFilter
      ) {
        return false;
      }
      return true;
    });
  }, [myTasks, tab, statusFilter, usingSample, expanded]);

  const selectedTask =
    myTasks.find((t) => t.id === selectedId) ??
    tasks.find((t) => t.id === selectedId) ??
    null;

  const departmentName = React.useCallback(
    (id?: string, fallback?: string) =>
      fallback ?? departments.find((d) => d.id === id)?.name ?? 'Nhân sự',
    [departments],
  );

  function persistMinePatch(updated: TaskViewItem) {
    if (!canUseDevPersistence()) return;
    const baseSampleIds = new Set(getBaseMySample().map((item) => item.id));
    saveStoredTasks((prev) => {
      if (baseSampleIds.has(updated.id)) {
        return {
          ...prev,
          editedMine: { ...prev.editedMine, [updated.id]: updated },
        };
      }
      return {
        ...prev,
        customMine: [updated, ...prev.customMine.filter((entry) => entry.id !== updated.id)],
      };
    });
  }

  function applyMineTaskStatsPatch(targetId: string, patch: TaskStatsPatch) {
    setTasks((prev) =>
      prev.map((item) => {
        if (item.id !== targetId) return item;
        const updated = { ...item, ...patch };
        if (item.isSample) persistMinePatch(updated);
        return updated;
      }),
    );
  }

  function handleMineSubtaskCreated(sub: TaskViewItem) {
    const diff = diffCalendarDays(sub.dueDate);
    const enrichedSub: TaskViewItem = {
      ...sub,
      dueLabel: formatRelativeViDate(sub.dueDate),
      bucket: sub.status === 'Hoàn thành' ? 'done' : diff <= 0 ? 'today' : 'upcoming',
    };
    setTasks((prev) => {
      const alreadyExists = prev.some((entry) => entry.id === enrichedSub.id);
      const withSub = [enrichedSub, ...prev.filter((entry) => entry.id !== enrichedSub.id)];
      if (!enrichedSub.parentTaskId) return withSub;
      return withSub.map((entry) => {
        if (entry.id !== enrichedSub.parentTaskId) return entry;
        const directChildrenCount = withSub.filter((t) => t.parentTaskId === entry.id).length;
        const nextSubtaskCount = alreadyExists
          ? Math.max(entry.subtaskCount ?? 0, directChildrenCount)
          : Math.max((entry.subtaskCount ?? 0) + 1, directChildrenCount);
        const nextSubtaskDoneCount = alreadyExists
          ? (entry.subtaskDoneCount ?? 0)
          : (entry.subtaskDoneCount ?? 0) + (enrichedSub.status === 'Hoàn thành' ? 1 : 0);
        return {
          ...entry,
          subtaskCount: nextSubtaskCount,
          subtaskDoneCount: nextSubtaskDoneCount,
        };
      });
    });
    if (enrichedSub.isSample) {
      recordCreatedTaskInStorage(enrichedSub, 'mine');
    }
  }

  async function handleStatusChange(
    task: TaskViewItem,
    nextStatus: TaskStatus,
    bypassSoftGuard = false,
  ) {
    if (pendingIds.has(task.id) || task.status === nextStatus) return;
    if (
      !bypassSoftGuard &&
      (nextStatus === 'Chờ duyệt' || nextStatus === 'Hoàn thành') &&
      (task.blockedByCount ?? 0) > 0
    ) {
      setSoftGuardPending({ task, nextStatus });
      return;
    }
    if (task.isSample) {
      const updated = applyStatusPatch(task, nextStatus, true);
      setTasks((prev) => prev.map((item) => (item.id === task.id ? updated : item)));
      persistMinePatch(updated);
      toast.success(
        nextStatus === 'Hoàn thành'
          ? `Đã hoàn thành công việc ${task.code}`
          : `Đã chuyển ${task.code} sang ${nextStatus}`,
      );
      return;
    }

    setPendingIds((prev) => new Set(prev).add(task.id));
    try {
      const updated =
        task.version === undefined
          ? await updateTaskStatus(task.id, nextStatus)
          : await updateTaskStatus(task.id, nextStatus, task.version);
      setTasks((prev) =>
        prev.map((item) =>
          item.id === task.id ? { ...item, ...updated, displayStatus: updated.status } : item,
        ),
      );
      toast.success(
        nextStatus === 'Hoàn thành'
          ? `Đã hoàn thành việc ${task.code}`
          : `Đã chuyển việc ${task.code} sang ${nextStatus}`,
      );
    } catch {
      if (process.env.NODE_ENV === 'test' || !canUseDevPersistence()) {
        toast.error(`Chưa cập nhật được công việc ${task.code}. Vui lòng thử lại.`);
        return;
      }
      const updated = applyStatusPatch(task, nextStatus);
      setTasks((prev) => prev.map((item) => (item.id === task.id ? updated : item)));
      persistMinePatch(updated);
      toast.success(
        nextStatus === 'Hoàn thành'
          ? `Đã hoàn thành việc ${task.code}`
          : `Đã chuyển việc ${task.code} sang ${nextStatus}`,
      );
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(task.id);
        return next;
      });
    }
  }

  function closeModal(nextOpen: boolean) {
    setCreating(nextOpen);
    if (!nextOpen && searchParams.get('giao-viec') === '1') {
      router.replace(pathname, { scroll: false });
    }
  }

  const todayStr = getLocalDateIso();
  const weekSchedule = React.useMemo(() => buildCurrentWeekSchedule(), [todayStr]);
  const agendaByIso = React.useMemo(() => {
    const entries = buildWeeklyAgendaEntries(calendarEvents, myTasks);
    const map = new Map<string, WeeklyAgendaEntry[]>();
    for (const entry of entries) {
      const list = map.get(entry.iso) ?? [];
      list.push(entry);
      map.set(entry.iso, list);
    }
    return map;
  }, [calendarEvents, myTasks]);
  const selectedDayAgenda = agendaByIso.get(selectedDayIso) ?? [];

  const baseSample = React.useMemo(() => getBaseMySample(), [todayStr]);
  const baseSampleCount = baseSample.length;
  const baseTodayOpenCount = baseSample.filter(
    (t) => t.status !== 'Hoàn thành' && diffCalendarDays(t.dueDate) === 0,
  ).length;
  const baseUpcomingOpenCount = baseSample.filter(
    (t) => t.status !== 'Hoàn thành' && diffCalendarDays(t.dueDate) > 0,
  ).length;
  const baseDoneCount = baseSample.filter((t) => t.status === 'Hoàn thành').length;

  const currentTodayOpenCount = myTasks.filter(
    (t) =>
      t.status !== 'Hoàn thành' &&
      (usingSample ? diffCalendarDays(t.dueDate) === 0 : diffCalendarDays(t.dueDate) <= 0),
  ).length;
  const currentUpcomingOpenCount = myTasks.filter(
    (t) => t.status !== 'Hoàn thành' && diffCalendarDays(t.dueDate) > 0,
  ).length;
  const currentDoneCount = myTasks.filter((t) => t.status === 'Hoàn thành').length;

  const totalCount = usingSample ? 12 + Math.max(0, tasks.length - baseSampleCount) : myTasks.length;
  const todayCount = usingSample
    ? Math.max(0, 3 + (currentTodayOpenCount - baseTodayOpenCount))
    : currentTodayOpenCount;
  const upcomingCount = usingSample
    ? Math.max(0, 8 + (currentUpcomingOpenCount - baseUpcomingOpenCount))
    : currentUpcomingOpenCount;
  const overdueCount = myTasks.filter((t) => computeTaskOverdue(t.dueDate, t.status, t.isOverdue)).length;
  const doneDelta = currentDoneCount - baseDoneCount;
  const doneCount = usingSample ? Math.max(0, 8 + doneDelta) : currentDoneCount;
  const weeklyTarget = usingSample ? 11 : Math.max(0, myTasks.length);
  const weeklyDoneUnits = usingSample ? Math.min(11, Math.max(0, 8 + doneDelta)) : doneCount;
  const weeklyPct = usingSample
    ? doneDelta === 0
      ? 76
      : Math.round((weeklyDoneUnits / 11) * 100)
    : weeklyTarget === 0
      ? 0
      : Math.round((doneCount / weeklyTarget) * 100);

  const filterPopoverContent = (
    <div role="region" aria-label="Bộ lọc công việc" {...stylex.props(qtaskStyles.filterPanel)}>
      <Selector
        label="Trạng thái"
        size="sm"
        width="100%"
        value={statusFilter || FILTER_ALL}
        options={MY_STATUS_FILTER_OPTIONS}
        onChange={(value) => setStatusFilter(value === FILTER_ALL ? '' : value)}
      />
      <div {...stylex.props(qtaskStyles.filterActions)}>
        <Button
          variant="ghost"
          size="sm"
          label="Đặt lại"
          onClick={() => {
            setStatusFilter('');
            setFilterOpen(false);
          }}
        />
        <Button variant="secondary" size="sm" label="Đóng" onClick={() => setFilterOpen(false)} />
      </div>
    </div>
  );

  return (
    <section aria-label="Công việc của tôi" {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title="Công việc của tôi"
        subtitle="Theo dõi các việc cần ưu tiên và tiến độ của bạn trong tuần này"
        actions={
          <>
            <Button
              variant="secondary"
              label="Xem lịch"
              icon={<Calendar size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => {
                calendarRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
                setSelectedDayIso(getLocalDateIso());
                setCalHighlight(true);
                if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
                highlightTimerRef.current = window.setTimeout(() => setCalHighlight(false), 1800);
              }}
            />
            {canCreateOwnTask ? (
              <Button
                variant="primary"
                label="Tạo công việc"
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => {
                  setFilterOpen(false);
                  setCreating(true);
                }}
              />
            ) : null}
          </>
        }
      />

      <TaskSummaryStrip
        ariaLabel="Thống kê công việc của tôi"
        items={[
          {
            id: 'assigned',
            label: 'Được giao',
            value: totalCount,
            note: 'Tổng công việc',
            icon: <ListTodo size={16} strokeWidth={1.6} />,
            tone: 'accent',
          },
          {
            id: 'today',
            label: 'Cần làm hôm nay',
            value: todayCount,
            note: todayCount === 0 ? 'Không có hạn hôm nay' : `${todayCount} việc đến hạn hôm nay`,
            icon: <Calendar size={16} strokeWidth={1.6} />,
            tone: 'info',
          },
          {
            id: 'overdue',
            label: 'Quá hạn',
            value: overdueCount,
            note: overdueCount === 0 ? 'Không có công việc trễ' : 'Cần ưu tiên xử lý',
            icon: <AlertTriangle size={16} strokeWidth={1.6} />,
            tone: overdueCount > 0 ? 'error' : 'neutral',
          },
          {
            id: 'done-week',
            label: 'Hoàn thành tuần này',
            value: doneCount,
            note: 'Tiến độ tuần hiện tại',
            icon: <CheckSquare size={16} strokeWidth={1.6} />,
            tone: 'success',
          },
        ]}
      />

      {loadError ? (
        <ErrorState
          title="Không tải được công việc của tôi"
          description={loadError}
          onRetry={() => setReloadTick((n) => n + 1)}
        />
      ) : null}

      <div {...stylex.props(qtaskStyles.splitBody)}>
        <div {...stylex.props(qtaskStyles.splitMain)}>
          <div
            {...stylex.props(
              qtaskStyles.mineGrid,
              viewMode === 'kanban' && qtaskStyles.mineGridFull,
            )}
          >
            <Card padding={0} xstyle={qtaskStyles.sectionCard}>
              <div {...stylex.props(qtaskStyles.cardHeadBar)}>
                <Heading level={2}>Danh sách công việc</Heading>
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

                  <Popover
                    isOpen={filterOpen}
                    onOpenChange={setFilterOpen}
                    label="Bộ lọc công việc"
                    placement="below"
                    alignment="end"
                    width={260}
                    hasLightDismiss={false}
                    content={filterOpen ? filterPopoverContent : null}
                  >
                    <Button
                      variant="secondary"
                      size="sm"
                      label="Bộ lọc"
                      icon={<ListFilter size={15} strokeWidth={1.5} aria-hidden="true" />}
                    />
                  </Popover>
                </HStack>
              </div>

              <div {...stylex.props(qtaskStyles.mineTabsWrap)}>
                <TabList
                  value={tab}
                  onChange={(nextTab) => setTab(nextTab as MineTabId)}
                  size="sm"
                  role="tablist"
                  aria-label="Phạm vi công việc của tôi"
                >
                  <Tab value="all" label={`Tất cả (${totalCount})`} panelId={minePanelId} />
                  <Tab value="today" label={`Hôm nay (${todayCount})`} panelId={minePanelId} />
                  <Tab value="upcoming" label={`Sắp tới (${upcomingCount})`} panelId={minePanelId} />
                  <Tab value="done" label={`Đã xong (${doneCount})`} panelId={minePanelId} />
                </TabList>
              </div>

              {viewMode === 'kanban' ? (
                <div id={minePanelId} role="tabpanel">
                  <QTaskKanbanBoard
                    tasks={filteredTasks}
                    selectedId={selectedId}
                    pendingIds={pendingIds}
                    onSelectTask={(t) => setSelectedId(t.id)}
                    onMoveTask={handleStatusChange}
                    resolveDepartmentName={departmentName}
                  />
                </div>
              ) : filteredTasks.length === 0 ? (
                <div id={minePanelId} role="tabpanel" {...stylex.props(qtaskStyles.emptyPad)}>
                  <EmptyState
                    title="Không có công việc nào khớp bộ lọc hiện tại"
                    description="Chuyển sang thẻ khác hoặc đặt lại bộ lọc trạng thái."
                  />
                </div>
              ) : viewMode === 'cards' ? (
                <div id={minePanelId} role="tabpanel" {...stylex.props(qtaskStyles.cardsGrid)}>
                  {filteredTasks.map((task) => {
                    const badgeLabel = task.displayStatus ?? task.status;
                    const taskOverdue = computeTaskOverdue(
                      task.dueDate,
                      task.status,
                      task.isOverdue,
                    );
                    const checklistTotal = task.checklistTotal ?? 0;
                    const subtaskCount = task.subtaskCount ?? 0;
                    const blockedByCount = task.blockedByCount ?? 0;
                    const taskTags = task.tags ?? [];
                    const recurrenceLabel = task.recurrenceRule
                      ? formatRecurrenceLabel(task.recurrenceRule)
                      : null;
                    const isSelected = selectedId === task.id;
                    return (
                      <Card
                        key={task.id}
                        padding={4}
                        xstyle={[qtaskStyles.taskCard, isSelected && qtaskStyles.taskCardSelected]}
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
                              label={task.priority ?? 'Trung bình'}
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
              ) : (
                <ul id={minePanelId} role="tabpanel" {...stylex.props(qtaskStyles.mineList)}>
                  {filteredTasks.map((task) => {
                    const badgeText = task.displayStatus ?? task.status;
                    const isDone = task.status === 'Hoàn thành';
                    const isHigh = badgeText === 'Ưu tiên cao';
                    const isSelected = selectedId === task.id;
                    return (
                      <li
                        key={task.id}
                        {...stylex.props(
                          qtaskStyles.mineRow,
                          isSelected && qtaskStyles.mineRowSelected,
                        )}
                        onClick={() => setSelectedId(task.id)}
                      >
                        <button
                          type="button"
                          {...stylex.props(
                            qtaskStyles.mineCheckBtn,
                            isDone
                              ? qtaskStyles.mineCheckDone
                              : isHigh
                                ? qtaskStyles.mineCheckPriorityHigh
                                : undefined,
                          )}
                          aria-label={
                            isDone
                              ? `Đã hoàn thành ${task.title}`
                              : `Đánh dấu hoàn thành ${task.title}`
                          }
                          data-done={isDone ? 'true' : 'false'}
                          data-priority={!isDone && isHigh ? 'high' : 'normal'}
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleStatusChange(task, isDone ? 'Đang làm' : 'Hoàn thành');
                          }}
                        >
                          <CheckCircle2 size={18} strokeWidth={1.5} aria-hidden="true" />
                        </button>

                        <VStack gap={0.5} xstyle={qtaskStyles.flexGrowMinZero}>
                          <button
                            type="button"
                            {...stylex.props(
                              qtaskStyles.mineTitleBtn,
                              isDone && qtaskStyles.mineTitleDone,
                            )}
                            aria-current={isSelected ? 'true' : undefined}
                            data-done={isDone ? 'true' : 'false'}
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedId(task.id);
                            }}
                          >
                            {task.title}
                          </button>
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {`${task.project ?? 'QTask'} · ${task.code}`}
                          </Text>
                        </VStack>

                        <div {...stylex.props(qtaskStyles.mineRight)}>
                          {(task.blockedByCount ?? 0) > 0 ? (
                            <Badge
                              variant="warning"
                              label={`Bị chặn (${task.blockedByCount ?? 0})`}
                            />
                          ) : null}
                          <Badge variant={getStatusBadgeVariant(badgeText)} label={badgeText} />
                          <Text
                            type="supporting"
                            color="secondary"
                            hasTabularNumbers
                            xstyle={qtaskStyles.mineDue}
                          >
                            {task.dueLabel ?? formatRelativeViDate(task.dueDate)}
                          </Text>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div {...stylex.props(qtaskStyles.cardFootBar)}>
                <button
                  type="button"
                  {...stylex.props(qtaskStyles.mineMoreBtn)}
                  aria-expanded={expanded}
                  onClick={() => setExpanded((prev) => !prev)}
                >
                  <span>
                    {expanded
                      ? `Thu gọn danh sách (${filteredTasks.length} công việc)`
                      : `Đang hiển thị ${filteredTasks.length} trong ${totalCount} công việc`}
                  </span>
                  {expanded ? (
                    <ChevronUp size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>
              </div>
            </Card>

            <aside aria-label="Lịch và tiến độ" {...stylex.props(qtaskStyles.mineSide)}>
              <div ref={calendarRef} data-highlight={calHighlight ? 'true' : undefined}>
                <Card
                  padding={4}
                  xstyle={[qtaskStyles.sectionCard, calHighlight && qtaskStyles.sideCardHighlight]}
                >
                  <VStack gap={3}>
                    <HStack gap={2} hAlign="between" vAlign="center">
                      <VStack gap={0}>
                        <Heading level={2}>Lịch tuần này</Heading>
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {weekSchedule.rangeLabel}
                        </Text>
                      </VStack>
                      <Button as={Link} href="/calendar" variant="ghost" size="sm" label="Mở lịch" />
                    </HStack>

                    <div
                      {...stylex.props(qtaskStyles.weekStrip)}
                      role="group"
                      aria-label="Ngày trong tuần"
                    >
                      {weekSchedule.days.map((day) => {
                        const isSelectedDay = selectedDayIso === day.iso;
                        const hasEntries = (agendaByIso.get(day.iso)?.length ?? 0) > 0;
                        return (
                          <button
                            key={day.iso}
                            type="button"
                            {...stylex.props(qtaskStyles.weekDayBtn)}
                            aria-pressed={isSelectedDay}
                            aria-current={day.iso === todayStr ? 'date' : undefined}
                            data-today={day.iso === todayStr ? 'true' : undefined}
                            onClick={() => setSelectedDayIso(day.iso)}
                          >
                            <Text type="supporting" color="secondary">
                              {day.label}
                            </Text>
                            <span
                              {...stylex.props(
                                qtaskStyles.weekDayNum,
                                isSelectedDay && qtaskStyles.weekDayNumSelected,
                              )}
                            >
                              {day.day}
                            </span>
                            <span
                              aria-hidden="true"
                              {...stylex.props(
                                qtaskStyles.weekDayDot,
                                !hasEntries && qtaskStyles.weekDayDotHidden,
                              )}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <VStack gap={2} xstyle={qtaskStyles.dividerTopBlock}>
                      {selectedDayAgenda.length === 0 ? (
                        <Text type="supporting" color="secondary">
                          Không có sự kiện hoặc hạn công việc trong ngày này.
                        </Text>
                      ) : (
                        selectedDayAgenda.map((entry) =>
                          entry.kind === 'task' && entry.taskId ? (
                            <button
                              key={entry.id}
                              type="button"
                              {...stylex.props(qtaskStyles.agendaItemBtn)}
                              onClick={() => setSelectedId(entry.taskId!)}
                            >
                              <VStack gap={0.5}>
                                <Text size="sm" weight="semibold">
                                  {entry.title}
                                </Text>
                                <Text type="supporting" color="secondary">
                                  {entry.subtitle}
                                </Text>
                              </VStack>
                            </button>
                          ) : (
                            <VStack key={entry.id} gap={0.5}>
                              <Text size="sm" weight="semibold">
                                {entry.title}
                              </Text>
                              <Text type="supporting" color="secondary">
                                {entry.subtitle}
                              </Text>
                            </VStack>
                          ),
                        )
                      )}
                    </VStack>
                  </VStack>
                </Card>
              </div>

              <Card padding={4} xstyle={qtaskStyles.sectionCard}>
                <VStack gap={3}>
                  <HStack gap={2} hAlign="between" vAlign="center">
                    <Heading level={2}>Tiến độ tuần</Heading>
                    <Badge variant="success" label={`${weeklyPct}%`} />
                  </HStack>

                  <ProgressBar
                    label={`Tiến độ tuần ${weeklyPct}%`}
                    isLabelHidden
                    value={weeklyPct}
                    max={100}
                    variant="success"
                  />

                  <VStack gap={0.5}>
                    <Text size="sm" weight="medium" hasTabularNumbers>
                      {`${weeklyDoneUnits} / ${weeklyTarget} đầu việc đã hoàn thành`}
                    </Text>
                    <Text type="supporting" color="secondary">
                      Tiến độ xử lý đầu việc ổn định trong tuần này
                    </Text>
                  </VStack>
                </VStack>
              </Card>
            </aside>
          </div>
        </div>

        <TaskDetailDrawer
          task={selectedTask}
          departmentName={
            selectedTask ? departmentName(selectedTask.departmentId, selectedTask.departmentName) : 'Nhân sự'
          }
          pending={selectedTask ? pendingIds.has(selectedTask.id) : false}
          onClose={() => setSelectedId(null)}
          onStatusChange={(next) => {
            if (selectedTask) void handleStatusChange(selectedTask, next);
          }}
          onComplete={() => {
            if (selectedTask) void handleStatusChange(selectedTask, 'Hoàn thành');
          }}
          currentUserName={me.name ?? sessionMe?.name ?? 'Thành viên'}
          allTasks={tasks}
          people={people}
          tags={tags}
          onSelectTask={(id) => setSelectedId(id)}
          onTaskUpdated={(patch, taskId) => {
            const targetId = taskId ?? selectedTask?.id;
            if (targetId) applyMineTaskStatsPatch(targetId, patch);
          }}
          onSubtaskCreated={handleMineSubtaskCreated}
        />
      </div>

      {canCreateOwnTask ? (
        <CreateTaskModal
          open={creating}
          onOpenChange={closeModal}
          people={people}
          tags={tags}
          currentUser={{ id: sessionMe?.id ?? me.id, role: sessionMe?.role ?? me.role }}
          defaultAssigneeId={sessionMe?.id ?? me.id}
          onCreated={(created) => {
            const diff = diffCalendarDays(created.dueDate);
            const item: TaskViewItem = {
              ...created,
              dueLabel: formatRelativeViDate(created.dueDate),
              bucket: created.status === 'Hoàn thành' ? 'done' : diff <= 0 ? 'today' : 'upcoming',
            };
            setTasks((prev) => [item, ...prev.filter((entry) => entry.id !== item.id)]);
            recordCreatedTaskInStorage(item, 'mine');
            toast.success(`Đã giao việc ${created.code} cho ${created.assigneeName}`);
          }}
        />
      ) : null}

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
            void handleStatusChange(pending.task, pending.nextStatus, true);
          }
        }}
      />
    </section>
  );
}
