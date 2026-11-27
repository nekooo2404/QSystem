'use client';

import * as React from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { Check, CornerUpLeft, FileText, Paperclip, Plus, Repeat, Send, Tag } from 'lucide-react';
import {
  computeTaskOverdue,
  formatRecurrenceLabel,
  getTagBadgeVariant,
  RECURRENCE_OPTIONS,
  setTaskTags,
  TASK_STATUSES,
  updateTask,
  type CompanyTag,
  type TaskDependencyRef,
  type TaskRecurrenceRule,
  type TaskStatus,
  type TaskTagRef,
} from '../../lib/adapters/tasks.adapter';
import { apiFetch, ApiError } from '../../lib/api/client';
import { addLocalDaysIso, formatDdMmYyyy, formatLocalTimeHm, parseCalendarDateDdMmYyyy } from '../../lib/date';
import { humanizeApiError } from '../../lib/errors/humanize';
import { DetailDrawer, toast } from '../ui';
import type { AssigneeOption } from './CreateTaskModal';
import {
  loadTaskExtras,
  saveTaskExtras,
  type TaskAttachment,
  type TaskComment,
  type TaskHistoryEntry,
  type TaskViewItem,
} from './qtask.storage';
import { qtaskStyles } from './qtask.styles';
import { TaskChecklistSection } from './TaskChecklistSection';
import { TaskDependenciesSection } from './TaskDependenciesSection';
import { TaskSubtasksSection } from './TaskSubtasksSection';

export type { TaskComment, TaskViewItem };

export interface TaskStatsPatch {
  checklistDone?: number;
  checklistTotal?: number;
  progress?: number;
  subtaskCount?: number;
  subtaskDoneCount?: number;
  blockedByCount?: number;
  dependencies?: TaskDependencyRef[];
  tags?: TaskTagRef[];
  recurrenceRule?: TaskRecurrenceRule | null;
  recurrenceEndDate?: string | null;
  version?: number;
}

export const TASK_STATUS_OPTIONS = TASK_STATUSES.map((status) => ({
  value: status,
  label: status,
}));

export const SAMPLE_PEOPLE = [
  { id: 'la', name: 'Lan Anh' },
  { id: 'mk', name: 'Minh Khôi' },
  { id: 'da', name: 'Đức Anh' },
  { id: 'hm', name: 'Hà My' },
];

export const SAMPLE_PROJECTS = ['QSystem Core', 'QHRM Upgrade', 'QCRM V2', 'QSocial Workspace'];

const DEFAULT_COMMENTS: TaskComment[] = [
  {
    id: 'c-1',
    author: 'Lan Anh',
    initials: 'LA',
    time: '14:30',
    text: 'Đã gửi tài liệu và cập nhật đề xuất. Nhờ anh kiểm tra trước khi duyệt nhé.',
  },
  {
    id: 'c-2',
    author: 'Minh Khôi',
    initials: 'MK',
    time: '15:12',
    text: 'Minh sẽ rà soát và phản hồi trong hôm nay.',
  },
];

export function getSampleTasks(): TaskViewItem[] {
  const historyDay = formatDdMmYyyy(addLocalDaysIso(-6));
  return [
    {
      id: 'sample-CV-1004',
      code: 'CV-1004',
      title: 'Duyệt yêu cầu nghỉ phép',
      project: 'QHRM',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: addLocalDaysIso(-5),
      status: 'Đang làm',
      displayStatus: 'Đang làm',
      priority: 'Ưu tiên cao',
      departmentName: 'Nhân sự',
      detailAssigneeName: 'Lan Anh',
      detailDueDate: addLocalDaysIso(3),
      detailProject: 'QHRM Upgrade',
      detailDepartment: 'Nhân sự',
      detailStatusLabel: 'Đang thực hiện',
      description: 'Kiểm tra hồ sơ xin nghỉ phép của nhân viên, đối chiếu chính sách và cập nhật kết quả phê duyệt.',
      updatedLabel: 'Cập nhật 2 giờ trước',
      comments: DEFAULT_COMMENTS,
      attachments: [{ id: 'a-1', name: 'Don-xin-nghi-phep-T11.pdf', size: '245 KB' }],
      history: [
        { id: 'h-1', text: 'Lan Anh đã tạo công việc', time: `${historyDay} · 09:15` },
        { id: 'h-2', text: 'Minh Khôi đã chuyển sang Đang thực hiện', time: `${historyDay} · 14:20` },
      ],
      isSample: true,
    },
    {
      id: 'sample-CV-1005',
      code: 'CV-1005',
      title: 'Thiết kế dashboard quản trị',
      project: 'QSystem',
      assigneeId: 'la',
      assigneeName: 'Lan Anh',
      dueDate: addLocalDaysIso(-1),
      status: 'Đang làm',
      displayStatus: 'Đang làm',
      priority: 'Ưu tiên cao',
      departmentName: 'Sản phẩm',
      description: 'Hoàn thiện bố cục các thẻ chỉ số và bảng điều hành tổng quan cho không gian làm việc QSystem.',
      updatedLabel: 'Cập nhật 3 giờ trước',
      isSample: true,
    },
    {
      id: 'sample-CV-1006',
      code: 'CV-1006',
      title: 'Chuẩn hóa quy trình onboarding',
      project: 'QHRM',
      assigneeId: 'da',
      assigneeName: 'Đức Anh',
      dueDate: addLocalDaysIso(0),
      status: 'Chờ duyệt',
      displayStatus: 'Chờ duyệt',
      priority: 'Trung bình',
      departmentName: 'Nhân sự',
      description: 'Tổng hợp tài liệu hướng dẫn nhân sự mới và biểu mẫu tiếp nhận công việc theo từng phòng ban.',
      updatedLabel: 'Cập nhật hôm qua',
      isSample: true,
    },
    {
      id: 'sample-CV-1007',
      code: 'CV-1007',
      title: 'Kiểm thử phân quyền nhân sự',
      project: 'QHRM',
      assigneeId: 'mk',
      assigneeName: 'Minh Khôi',
      dueDate: addLocalDaysIso(2),
      status: 'Đang làm',
      displayStatus: 'Ưu tiên',
      priority: 'Ưu tiên cao',
      departmentName: 'Kỹ thuật',
      description: 'Kiểm tra ma trận phân quyền giữa Giám đốc, Quản lý phòng ban và Nhân viên trên toàn bộ API.',
      updatedLabel: 'Cập nhật 1 giờ trước',
      isSample: true,
    },
    {
      id: 'sample-CV-1008',
      code: 'CV-1008',
      title: 'Đồng bộ dữ liệu khách hàng',
      project: 'QCRM',
      assigneeId: 'hm',
      assigneeName: 'Hà My',
      dueDate: addLocalDaysIso(3),
      status: 'Cần làm',
      displayStatus: 'Cần làm',
      priority: 'Trung bình',
      departmentName: 'Kinh doanh',
      description: 'Đối chiếu danh sách khách hàng doanh nghiệp và cập nhật đầu mối liên hệ trong QCRM.',
      updatedLabel: 'Cập nhật 4 giờ trước',
      isSample: true,
    },
    {
      id: 'sample-CV-1009',
      code: 'CV-1009',
      title: 'Cập nhật nội dung bảng tin',
      project: 'QSocial',
      assigneeId: 'la',
      assigneeName: 'Lan Anh',
      dueDate: addLocalDaysIso(4),
      status: 'Hoàn thành',
      displayStatus: 'Hoàn thành',
      priority: 'Thấp',
      departmentName: 'Truyền thông',
      description: 'Đăng tải bản tin nội bộ tuần này và ghim thông báo lịch đánh giá sprint.',
      updatedLabel: 'Hoàn thành hôm qua',
      isSample: true,
    },
  ];
}

export const SAMPLE_TASKS: TaskViewItem[] = getSampleTasks();

export function initials(name?: string): string {
  if (!name) return 'MK';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[parts.length - 2][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatDueDate(due: string): string {
  return formatDdMmYyyy(due);
}

export function getStatusBadgeVariant(label: string): BadgeVariant {
  switch (label) {
    case 'Đang làm':
    case 'Đang thực hiện':
      return 'info';
    case 'Chờ duyệt':
    case 'Ưu tiên':
    case 'Ưu tiên cao':
      return 'warning';
    case 'Hoàn thành':
    case 'Đã xong':
      return 'success';
    case 'Quá hạn':
    case 'Cần xử lý':
      return 'error';
    case 'Cần làm':
    default:
      return 'neutral';
  }
}

export function getPriorityBadgeVariant(priority?: string): BadgeVariant {
  if (priority === 'Trung bình') return 'info';
  if (priority === 'Thấp') return 'neutral';
  return 'warning';
}

const PANEL_TABS = ['trao-doi', 'tep-dinh-kem', 'lich-su'] as const;

interface TaskDetailContentProps {
  task: TaskViewItem;
  departmentName: string;
  pending: boolean;
  onStatusChange: (status: TaskStatus) => void;
  currentUserName?: string;
  allTasks?: TaskViewItem[];
  people?: AssigneeOption[];
  tags?: CompanyTag[];
  onSelectTask?: (taskId: string) => void;
  onTaskUpdated?: (patch: TaskStatsPatch, taskId?: string) => void;
  onSubtaskCreated?: (subtask: TaskViewItem) => void;
}

export function TaskDetailContent({
  task,
  departmentName,
  pending,
  currentUserName = 'Minh Khôi',
  allTasks,
  people,
  tags = [],
  onSelectTask,
  onTaskUpdated,
  onSubtaskCreated,
}: TaskDetailContentProps) {
  const [tab, setTab] = React.useState<(typeof PANEL_TABS)[number]>('trao-doi');
  const [savingTags, setSavingTags] = React.useState(false);
  const [recRule, setRecRule] = React.useState<string>(() => task.recurrenceRule ?? '');
  const [recEndDate, setRecEndDate] = React.useState<string>(() =>
    task.recurrenceEndDate ? formatDdMmYyyy(task.recurrenceEndDate) : '',
  );
  const [recEndError, setRecEndError] = React.useState<string | undefined>(undefined);
  const [savingRec, setSavingRec] = React.useState(false);
  const recEndInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setRecRule(task.recurrenceRule ?? '');
    setRecEndDate(task.recurrenceEndDate ? formatDdMmYyyy(task.recurrenceEndDate) : '');
    setRecEndError(undefined);
  }, [task.id, task.recurrenceRule, task.recurrenceEndDate]);

  const attachedTagIds = React.useMemo(
    () => new Set((task.tags ?? []).map((t) => t.id)),
    [task.tags],
  );

  async function handleToggleTag(tag: CompanyTag) {
    if (pending || savingTags) return;
    const nextIds = attachedTagIds.has(tag.id)
      ? Array.from(attachedTagIds).filter((id) => id !== tag.id)
      : [...Array.from(attachedTagIds), tag.id];

    if (task.isSample || task.id.startsWith('sample-')) {
      const nextTags = tags
        .filter((t) => nextIds.includes(t.id))
        .map(({ id, name, color }) => ({ id, name, color }));
      onTaskUpdated?.({ tags: nextTags }, task.id);
      return;
    }

    setSavingTags(true);
    try {
      const res = await setTaskTags(task.id, nextIds);
      onTaskUpdated?.({ tags: res.task.tags ?? [], version: res.task.version }, task.id);
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không thể cập nhật nhãn công việc.',
      );
    } finally {
      setSavingTags(false);
    }
  }

  async function handleSaveRecurrence(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || savingRec) return;
    const nextRule = (recRule || null) as TaskRecurrenceRule | null;
    let isoEnd: string | null = null;
    if (nextRule && recEndDate.trim()) {
      const parsed = parseCalendarDateDdMmYyyy(recEndDate);
      if (!parsed) {
        setRecEndError('Ngày kết thúc lặp không hợp lệ.');
        recEndInputRef.current?.focus();
        return;
      }
      isoEnd = parsed;
    }
    setRecEndError(undefined);

    if (task.isSample || task.id.startsWith('sample-')) {
      onTaskUpdated?.({ recurrenceRule: nextRule, recurrenceEndDate: isoEnd }, task.id);
      toast.success(
        nextRule ? `Đã cập nhật lịch ${formatRecurrenceLabel(nextRule)?.toLowerCase()}` : 'Đã tắt lặp lại định kỳ',
      );
      return;
    }

    setSavingRec(true);
    try {
      const updated = await updateTask(task.id, {
        recurrenceRule: nextRule,
        recurrenceEndDate: isoEnd,
        ...(task.version !== undefined ? { version: task.version } : {}),
      });
      onTaskUpdated?.(
        {
          recurrenceRule: updated.recurrenceRule ?? null,
          recurrenceEndDate: updated.recurrenceEndDate ?? null,
          version: updated.version,
        },
        task.id,
      );
      toast.success(
        nextRule ? `Đã cập nhật lịch ${formatRecurrenceLabel(nextRule)?.toLowerCase()}` : 'Đã tắt lặp lại định kỳ',
      );
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không thể cập nhật cấu hình lặp lại.',
      );
    } finally {
      setSavingRec(false);
    }
  }
  const [commentsByTask, setCommentsByTask] = React.useState<Record<string, TaskComment[]>>(
    () => loadTaskExtras().comments,
  );
  const [attachmentsByTask, setAttachmentsByTask] = React.useState<Record<string, TaskAttachment[]>>(
    () => loadTaskExtras().attachments,
  );
  const [historyByTask, setHistoryByTask] = React.useState<Record<string, TaskHistoryEntry[]>>(
    () => loadTaskExtras().history,
  );
  const [draft, setDraft] = React.useState('');
  const commentInputRef = React.useRef<HTMLInputElement>(null);
  const attachInputRef = React.useRef<HTMLInputElement>(null);
  const detailPanelId = React.useId();
  const prevStatusRef = React.useRef<{ id: string; status: TaskStatus }>({
    id: task.id,
    status: task.status,
  });

  React.useEffect(() => {
    const stored = loadTaskExtras();
    setCommentsByTask(stored.comments);
    setAttachmentsByTask(stored.attachments);
    setHistoryByTask(stored.history);
    setTab('trao-doi');
    setDraft('');
  }, [task.id]);

  React.useEffect(() => {
    if (process.env.NODE_ENV === 'test' || task.isSample || task.id.startsWith('sample-')) return;
    let active = true;
    Promise.all([
      apiFetch<Array<{ id: string; text: string; createdAt: string; author?: { name?: string } }>>(
        `/api/org/tasks/${task.id}/comments`,
      ),
      apiFetch<Array<{ id: string; text: string; createdAt: string; actor?: { name?: string } }>>(
        `/api/org/tasks/${task.id}/history`,
      ),
      apiFetch<Array<{ id: string; name: string; size: number | null; createdAt: string }>>(
        `/api/org/tasks/${task.id}/attachments`,
      ),
    ])
      .then(([commentsRows, historyRows, attachmentRows]) => {
        if (!active) return;
        const safeComments = Array.isArray(commentsRows) ? commentsRows : [];
        const safeHistory = Array.isArray(historyRows) ? historyRows : [];
        const safeAttachments = Array.isArray(attachmentRows) ? attachmentRows : [];
        setCommentsByTask((current) => ({
          ...current,
          [task.id]: safeComments.map((item) => ({
            id: item.id,
            author: item.author?.name ?? 'Người dùng',
            initials: initials(item.author?.name),
            time: formatLocalTimeHm(new Date(item.createdAt)),
            text: item.text,
          })),
        }));
        setHistoryByTask((current) => ({
          ...current,
          [task.id]: safeHistory.map((item) => ({
            id: item.id,
            text: item.text,
            time: formatLocalTimeHm(new Date(item.createdAt)),
          })),
        }));
        setAttachmentsByTask((current) => ({
          ...current,
          [task.id]: safeAttachments.map((item) => ({
            id: item.id,
            name: item.name,
            size: item.size ? `${Math.max(1, Math.round(item.size / 1024))} KB` : 'Tệp đính kèm',
          })),
        }));
      })
      .catch(() => {
        // Keep the existing task snapshot visible; mutation errors are surfaced on write.
      });
    return () => {
      active = false;
    };
  }, [task.id, task.isSample]);

  const assignee = task.detailAssigneeName ?? task.assigneeName;
  const due = formatDueDate(task.detailDueDate ?? task.dueDate);
  const baseAttachments = React.useMemo(() => task.attachments ?? [], [task.attachments]);
  const baseHistory = React.useMemo(
    () =>
      task.history ?? [
        { id: 'h-def-1', text: `${assignee} được phân công phụ trách`, time: due },
        { id: 'h-def-2', text: `Trạng thái hiện tại: ${task.status}`, time: task.updatedLabel ?? 'Hôm nay' },
      ],
    [task.history, task.status, task.updatedLabel, assignee, due],
  );

  React.useEffect(() => {
    const prev = prevStatusRef.current;
    if (prev.id === task.id && prev.status !== task.status) {
      const stamp = formatLocalTimeHm();
      const nextItem: TaskHistoryEntry = {
        id: `h-${Date.now()}`,
        text: `${currentUserName} đã chuyển trạng thái sang ${task.status}`,
        time: `Hôm nay · ${stamp}`,
      };
      setHistoryByTask((map) => {
        const current = map[task.id] ?? baseHistory;
        const nextList = [...current, nextItem];
        saveTaskExtras((stored) => ({
          ...stored,
          history: { ...stored.history, [task.id]: nextList },
        }));
        return { ...map, [task.id]: nextList };
      });
      if (process.env.NODE_ENV !== 'test' && !task.isSample && !task.id.startsWith('sample-')) {
        void apiFetch(`/api/org/tasks/${task.id}/history`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: nextItem.text }),
        }).catch(() => {});
      }
    }
    prevStatusRef.current = { id: task.id, status: task.status };
  }, [task.id, task.status, currentUserName, baseHistory, task.isSample]);

  const comments = commentsByTask[task.id] ?? task.comments ?? DEFAULT_COMMENTS;
  const project = task.detailProject ?? task.project ?? 'Chưa gắn dự án';
  const dept = task.detailDepartment ?? task.departmentName ?? departmentName;
  const description =
    task.description ??
    'Kiểm tra hồ sơ xin nghỉ phép của nhân viên, đối chiếu chính sách và cập nhật kết quả phê duyệt.';
  const attachments = attachmentsByTask[task.id] ?? baseAttachments;
  const history = historyByTask[task.id] ?? baseHistory;

  function appendHistory(text: string) {
    const stamp = formatLocalTimeHm();
    const nextItem: TaskHistoryEntry = {
      id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      time: `Hôm nay · ${stamp}`,
    };
    setHistoryByTask((map) => {
      const nextList = [...(map[task.id] ?? baseHistory), nextItem];
      saveTaskExtras((stored) => ({
        ...stored,
        history: { ...stored.history, [task.id]: nextList },
      }));
      return { ...map, [task.id]: nextList };
    });
  }

  async function submitComment(event: React.FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) {
      commentInputRef.current?.focus();
      return;
    }
    if (process.env.NODE_ENV !== 'test' && !task.isSample && !task.id.startsWith('sample-')) {
      try {
        await apiFetch(`/api/org/tasks/${task.id}/comments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        });
      } catch {
        return;
      }
    }
    const time = formatLocalTimeHm();
    const next: TaskComment = {
      id: `c-${Date.now()}`,
      author: currentUserName,
      initials: initials(currentUserName),
      time,
      text,
    };
    const nextComments = [...comments, next];
    setCommentsByTask((prev) => ({
      ...prev,
      [task.id]: nextComments,
    }));
    saveTaskExtras((stored) => ({
      ...stored,
      comments: { ...stored.comments, [task.id]: nextComments },
    }));
    appendHistory(`${currentUserName} đã thêm bình luận mới`);
    setDraft('');
  }

  async function handleAttachFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!task.isSample && !task.id.startsWith('sample-')) {
      try {
        const key = `tasks/${task.id}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const presigned = await apiFetch<{ uploadUrl: string }>('/api/files/presign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bucket: 'qsystem-docs', key, size: file.size, mimeType: file.type || undefined }),
        });
        const uploaded = await fetch(presigned.uploadUrl, {
          method: 'PUT',
          headers: file.type ? { 'Content-Type': file.type } : undefined,
          body: file,
        });
        if (!uploaded.ok) throw new Error('FILE_UPLOAD_FAILED');
        await apiFetch(`/api/org/tasks/${task.id}/attachments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: file.name,
            storageKey: key,
            size: file.size,
            mimeType: file.type || undefined,
          }),
        });
      } catch {
        return;
      }
    }
    const sizeLabel =
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(file.size / 1024))} KB`;
    const nextAttachments = [...attachments, { id: `att-${Date.now()}`, name: file.name, size: sizeLabel }];
    setAttachmentsByTask((prev) => ({
      ...prev,
      [task.id]: nextAttachments,
    }));
    saveTaskExtras((stored) => ({
      ...stored,
      attachments: { ...stored.attachments, [task.id]: nextAttachments },
    }));
    appendHistory(`${currentUserName} đã đính kèm ${file.name}`);
    event.target.value = '';
  }

  return (
    <VStack gap={4}>
      <section aria-label="Thông tin công việc" {...stylex.props(qtaskStyles.drawerSection)}>
        <Heading level={3}>Thông tin công việc</Heading>
        <MetadataList>
          <MetadataListItem label="Người phụ trách">{assignee}</MetadataListItem>
          <MetadataListItem label="Thời hạn">
            <Text hasTabularNumbers>{due}</Text>
          </MetadataListItem>
          <MetadataListItem label="Dự án">{project}</MetadataListItem>
          <MetadataListItem label="Phòng ban">{dept}</MetadataListItem>
        </MetadataList>
      </section>

      <Divider />

      <section aria-label="Mô tả" {...stylex.props(qtaskStyles.drawerSection)}>
        <Heading level={3}>Mô tả</Heading>
        <Text as="p" size="sm" color="secondary">
          {description}
        </Text>
      </section>

      <Divider />

      <TaskChecklistSection
        task={task}
        disabled={pending}
        onTaskStatsChange={(patch) => onTaskUpdated?.(patch, task.id)}
        onSubtaskConverted={onSubtaskCreated}
        onSelectTask={onSelectTask}
      />

      <Divider />

      <TaskSubtasksSection
        task={task}
        allTasks={allTasks}
        people={people}
        disabled={pending}
        onSubtaskCreated={onSubtaskCreated}
        onSelectTask={onSelectTask}
      />

      <Divider />

      <TaskDependenciesSection
        task={task}
        allTasks={allTasks}
        disabled={pending}
        onSelectTask={onSelectTask}
        onDependenciesChange={(patch) => onTaskUpdated?.(patch, task.id)}
        getStatusBadgeVariant={(label) =>
          getStatusBadgeVariant(label) as 'neutral' | 'info' | 'success' | 'warning' | 'error'
        }
      />

      {tags.length > 0 || (task.tags && task.tags.length > 0) ? (
        <>
          <Divider />
          <section aria-label="Nhãn phân loại" {...stylex.props(qtaskStyles.drawerSection)}>
            <HStack gap={1.5} vAlign="center">
              <Tag size={15} strokeWidth={1.5} aria-hidden="true" />
              <Heading level={3}>Nhãn phân loại</Heading>
            </HStack>
            <div {...stylex.props(qtaskStyles.tagChipRow)} role="group" aria-label="Chọn nhãn cho công việc">
              {tags.length > 0
                ? tags.map((tag) => {
                    const active = attachedTagIds.has(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        aria-pressed={active}
                        disabled={pending || savingTags}
                        {...stylex.props(
                          qtaskStyles.tagToggleBtn,
                          active && qtaskStyles.tagToggleBtnActive,
                        )}
                        onClick={() => void handleToggleTag(tag)}
                      >
                        <Badge variant={getTagBadgeVariant(tag.color)} label={tag.name} />
                      </button>
                    );
                  })
                : (task.tags ?? []).map((tag) => (
                    <Badge key={tag.id} variant={getTagBadgeVariant(tag.color)} label={tag.name} />
                  ))}
            </div>
          </section>
        </>
      ) : null}

      <Divider />

      <section aria-label="Lặp lại định kỳ" {...stylex.props(qtaskStyles.drawerSection)}>
        <HStack gap={1.5} hAlign="between" vAlign="center" wrap="wrap">
          <HStack gap={1.5} vAlign="center">
            <Repeat size={15} strokeWidth={1.5} aria-hidden="true" />
            <Heading level={3}>Lặp lại định kỳ</Heading>
          </HStack>
          {task.recurrenceRule ? (
            <Badge variant="info" label={formatRecurrenceLabel(task.recurrenceRule) ?? ''} />
          ) : null}
        </HStack>
        <form
          aria-label="Cấu hình lặp lại công việc"
          noValidate
          onSubmit={(event) => void handleSaveRecurrence(event)}
          {...stylex.props(qtaskStyles.recurrenceRow)}
        >
          <div {...stylex.props(qtaskStyles.flexGrowMinZero)}>
            <Selector
              label="Chu kỳ lặp lại"
              size="sm"
              width="100%"
              value={recRule}
              isDisabled={pending || savingRec}
              options={RECURRENCE_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
              onChange={(val) => {
                setRecRule(val);
                if (!val) {
                  setRecEndDate('');
                  setRecEndError(undefined);
                }
              }}
            />
          </div>
          {recRule ? (
            <div {...stylex.props(qtaskStyles.flexGrowMinZero)}>
              <TextInput
                ref={recEndInputRef}
                label="Ngày kết thúc lặp"
                size="sm"
                width="100%"
                placeholder="dd/mm/yyyy"
                value={recEndDate}
                isDisabled={pending || savingRec}
                onChange={(val) => {
                  setRecEndDate(val);
                  if (recEndError) setRecEndError(undefined);
                }}
                status={recEndError ? { type: 'error', message: recEndError } : undefined}
              />
            </div>
          ) : null}
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            label="Lưu lặp lại"
            isDisabled={pending || savingRec}
            isLoading={savingRec}
          />
        </form>
      </section>

      <Divider />

      <TabList
        value={tab}
        onChange={(nextTab) => setTab(nextTab as (typeof PANEL_TABS)[number])}
        size="sm"
        hasDivider
        role="tablist"
        aria-label="Nội dung chi tiết"
      >
        <Tab value="trao-doi" label={`Trao đổi (${comments.length})`} panelId={detailPanelId} />
        <Tab value="tep-dinh-kem" label="Tệp đính kèm" panelId={detailPanelId} />
        <Tab value="lich-su" label="Lịch sử" panelId={detailPanelId} />
      </TabList>

      <div id={detailPanelId} role="tabpanel">
      {tab === 'trao-doi' ? (
        <div>
          <ul {...stylex.props(qtaskStyles.plainList)}>
            {comments.map((comment) => (
              <li key={comment.id} {...stylex.props(qtaskStyles.commentRow)}>
                <Avatar name={comment.author} size="sm" tooltip={false} />
                <div {...stylex.props(qtaskStyles.commentBody)}>
                  <HStack gap={1.5} vAlign="center" wrap="wrap">
                    <Text size="sm" weight="semibold">
                      {comment.author}
                    </Text>
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {`· ${comment.time}`}
                    </Text>
                  </HStack>
                  <Text as="p" size="sm" color="secondary">
                    {comment.text}
                  </Text>
                </div>
              </li>
            ))}
          </ul>

          <form {...stylex.props(qtaskStyles.commentForm)} onSubmit={submitComment}>
            <div {...stylex.props(qtaskStyles.commentInputWrap)}>
              <TextInput
                ref={commentInputRef}
                label="Viết bình luận"
                isLabelHidden
                placeholder="Nhập nội dung bình luận"
                size="sm"
                width="100%"
                value={draft}
                onChange={setDraft}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
                    event.preventDefault();
                  }
                }}
              />
            </div>
            <IconButton
              type="submit"
              variant="primary"
              size="sm"
              label="Gửi bình luận"
              icon={<Send size={15} strokeWidth={1.5} aria-hidden="true" />}
            />
          </form>
        </div>
      ) : tab === 'tep-dinh-kem' ? (
        <VStack gap={3}>
          <HStack gap={2} hAlign="between" vAlign="center">
            <Text type="supporting" color="secondary">
              {attachments.length > 0 ? `${attachments.length} tệp đính kèm` : 'Chưa có tệp nào đính kèm'}
            </Text>
            <input
              ref={attachInputRef}
              type="file"
              aria-label="Tải tệp đính kèm lên"
              hidden
              onChange={handleAttachFile}
            />
            <Button
              variant="secondary"
              size="sm"
              label="Đính kèm tệp"
              icon={<Plus size={15} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => attachInputRef.current?.click()}
            />
          </HStack>
          {attachments.length > 0 ? (
            <ul {...stylex.props(qtaskStyles.plainList)}>
              {attachments.map((file) => (
                <li key={file.id} {...stylex.props(qtaskStyles.detailListRow)}>
                  <HStack gap={2} vAlign="center" xstyle={qtaskStyles.flexGrowMinZero}>
                    <Paperclip size={15} strokeWidth={1.5} aria-hidden="true" />
                    <Text size="sm" maxLines={1}>
                      {file.name}
                    </Text>
                  </HStack>
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {file.size}
                  </Text>
                </li>
              ))}
            </ul>
          ) : null}
        </VStack>
      ) : (
        <ul {...stylex.props(qtaskStyles.plainList)}>
          {history.map((item) => (
            <li key={item.id} {...stylex.props(qtaskStyles.detailListRow)}>
              <HStack gap={2} vAlign="center" xstyle={qtaskStyles.flexGrowMinZero}>
                <FileText size={15} strokeWidth={1.5} aria-hidden="true" />
                <Text size="sm">{item.text}</Text>
              </HStack>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {item.time}
              </Text>
            </li>
          ))}
        </ul>
      )}
      </div>
    </VStack>
  );
}

export function TaskDetailFooter({
  task,
  onComplete,
  pending = false,
}: {
  task: TaskViewItem;
  onComplete: () => void;
  pending?: boolean;
}) {
  const done = task.status === 'Hoàn thành';
  return (
    <div {...stylex.props(qtaskStyles.drawerFooterBar)}>
      <Text type="supporting" color="secondary">
        {task.updatedLabel ?? 'Cập nhật 2 giờ trước'}
      </Text>
      <Button
        variant="secondary"
        size="sm"
        label={done ? 'Đã hoàn thành' : pending ? 'Đang lưu…' : 'Hoàn thành công việc'}
        icon={<Check size={15} strokeWidth={1.5} aria-hidden="true" />}
        isDisabled={done || pending}
        isLoading={pending}
        onClick={onComplete}
      />
    </div>
  );
}

export interface TaskDetailDrawerProps {
  task: TaskViewItem | null;
  departmentName: string;
  pending: boolean;
  onClose: () => void;
  onStatusChange: (status: TaskStatus) => void;
  onComplete: () => void;
  currentUserName?: string;
  allTasks?: TaskViewItem[];
  people?: AssigneeOption[];
  tags?: CompanyTag[];
  onSelectTask?: (taskId: string) => void;
  onTaskUpdated?: (patch: TaskStatsPatch, taskId?: string) => void;
  onSubtaskCreated?: (subtask: TaskViewItem) => void;
}

export function TaskDetailDrawer({
  task,
  departmentName,
  pending,
  onClose,
  onStatusChange,
  onComplete,
  currentUserName,
  allTasks,
  people,
  tags,
  onSelectTask,
  onTaskUpdated,
  onSubtaskCreated,
}: TaskDetailDrawerProps) {
  const taskOverdue = task ? computeTaskOverdue(task.dueDate, task.status, task.isOverdue) : false;
  const blockedCount = task?.blockedByCount ?? 0;
  const parentTask =
    task?.parentTaskId && allTasks
      ? (allTasks.find((candidate) => candidate.id === task.parentTaskId) ?? null)
      : null;

  return (
    <DetailDrawer
      open={task !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={task?.title ?? 'Chi tiết công việc'}
      subtitle={task ? `QTask / ${task.code}` : undefined}
      footer={task ? <TaskDetailFooter task={task} pending={pending} onComplete={onComplete} /> : undefined}
    >
      {task ? (
        <VStack gap={4}>
          {task.parentTaskId ? (
            <div>
              <button
                type="button"
                {...stylex.props(qtaskStyles.parentNavBtn)}
                onClick={() => onSelectTask?.(task.parentTaskId!)}
              >
                <CornerUpLeft size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>
                  {`Công việc cha: ${parentTask ? `${parentTask.code} · ${parentTask.title}` : task.parentTaskId}`}
                </span>
              </button>
            </div>
          ) : null}

          <div {...stylex.props(qtaskStyles.drawerStatusRow)}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Selector
                label="Trạng thái"
                isLabelHidden
                size="sm"
                value={task.status}
                isDisabled={pending}
                options={TASK_STATUS_OPTIONS}
                onChange={(nextStatus) => onStatusChange(nextStatus as TaskStatus)}
              />
              {taskOverdue ? <Badge variant="error" label="Quá hạn" /> : null}
              {blockedCount > 0 ? <Badge variant="warning" label={`Bị chặn (${blockedCount})`} /> : null}
            </HStack>
            <Badge
              variant={getPriorityBadgeVariant(task.priority)}
              label={task.priority ?? 'Ưu tiên cao'}
            />
          </div>

          <Divider />

          <TaskDetailContent
            task={task}
            departmentName={departmentName}
            pending={pending}
            onStatusChange={onStatusChange}
            currentUserName={currentUserName}
            allTasks={allTasks}
            people={people}
            tags={tags}
            onSelectTask={onSelectTask}
            onTaskUpdated={onTaskUpdated}
            onSubtaskCreated={onSubtaskCreated}
          />
        </VStack>
      ) : null}
    </DetailDrawer>
  );
}
