'use client';

import * as React from 'react';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as stylex from '@stylexjs/stylex';
import { GitBranch, Trash2 } from 'lucide-react';
import {
  addTaskChecklistItem,
  convertChecklistItemToSubtask,
  deleteTaskChecklistItem,
  listTaskChecklist,
  updateTaskChecklistItem,
  type TaskChecklistItem,
} from '../../lib/adapters/tasks.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { toast } from '../ui';
import { loadTaskExtras, saveTaskExtras, type TaskViewItem } from './qtask.storage';
import { qtaskStyles } from './qtask.styles';

export interface TaskChecklistSectionProps {
  task: TaskViewItem;
  disabled?: boolean;
  onTaskStatsChange?: (patch: {
    checklistDone: number;
    checklistTotal: number;
    progress: number;
  }) => void;
  onSubtaskConverted?: (subtask: TaskViewItem) => void;
  onSelectTask?: (taskId: string) => void;
}

function isSampleTask(task: TaskViewItem): boolean {
  return Boolean(task.isSample || task.id.startsWith('sample-'));
}

function computeChecklistStats(
  list: TaskChecklistItem[],
  fallbackProgress = 0,
): { checklistDone: number; checklistTotal: number; progress: number } {
  const checklistTotal = list.length;
  const checklistDone = list.filter((entry) => entry.isDone).length;
  const progress =
    checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : fallbackProgress;
  return { checklistDone, checklistTotal, progress };
}

export function TaskChecklistSection({
  task,
  disabled = false,
  onTaskStatsChange,
  onSubtaskConverted,
  onSelectTask,
}: TaskChecklistSectionProps): React.JSX.Element {
  const sampleMode = isSampleTask(task);
  const [items, setItems] = React.useState<TaskChecklistItem[]>(() =>
    sampleMode ? (loadTaskExtras().checklists[task.id] ?? []) : [],
  );
  const [loaded, setLoaded] = React.useState<boolean>(sampleMode);
  const [newTitle, setNewTitle] = React.useState('');
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [adding, setAdding] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setNewTitle('');
    setError(undefined);
    setAdding(false);
    setBusyId(null);

    if (sampleMode) {
      setItems(loadTaskExtras().checklists[task.id] ?? []);
      setLoaded(true);
      return;
    }

    let active = true;
    setLoaded(false);
    void listTaskChecklist(task.id)
      .then((rows) => {
        if (!active) return;
        setItems(rows);
        setLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setItems([]);
        setLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [task.id, sampleMode]);

  const doneCount = loaded
    ? items.filter((entry) => entry.isDone).length
    : (task.checklistDone ?? 0);
  const totalCount = loaded ? items.length : (task.checklistTotal ?? 0);
  const progress =
    totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : (task.progress ?? 0);

  function persistSampleItems(nextItems: TaskChecklistItem[]) {
    saveTaskExtras((stored) => ({
      ...stored,
      checklists: {
        ...stored.checklists,
        [task.id]: nextItems,
      },
    }));
  }

  async function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || adding) return;

    const trimmed = newTitle.trim();
    if (!trimmed) {
      setError('Vui lòng nhập nội dung mục kiểm tra.');
      inputRef.current?.focus();
      return;
    }

    setError(undefined);

    if (sampleMode) {
      const createdItem: TaskChecklistItem = {
        id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        taskId: task.id,
        title: trimmed,
        isDone: false,
        position: items.length,
        convertedTaskId: null,
      };
      const nextItems = [...items, createdItem];
      setItems(nextItems);
      persistSampleItems(nextItems);
      setNewTitle('');
      onTaskStatsChange?.(computeChecklistStats(nextItems, task.progress ?? 0));
      return;
    }

    setAdding(true);
    try {
      const res = await addTaskChecklistItem(task.id, trimmed);
      setItems((prev) => [...prev, res.item]);
      setNewTitle('');
      onTaskStatsChange?.({
        checklistDone: res.checklistDone,
        checklistTotal: res.checklistTotal,
        progress: res.progress,
      });
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không thể thêm mục kiểm tra. Vui lòng thử lại.',
      );
    } finally {
      setAdding(false);
    }
  }

  async function handleToggle(item: TaskChecklistItem, checked: boolean) {
    if (disabled || busyId === item.id) return;

    if (sampleMode) {
      const nextItems = items.map((entry) =>
        entry.id === item.id ? { ...entry, isDone: checked } : entry,
      );
      setItems(nextItems);
      persistSampleItems(nextItems);
      onTaskStatsChange?.(computeChecklistStats(nextItems, task.progress ?? 0));
      return;
    }

    setBusyId(item.id);
    try {
      const res = await updateTaskChecklistItem(task.id, item.id, { isDone: checked });
      setItems((prev) => prev.map((entry) => (entry.id === item.id ? res.item : entry)));
      onTaskStatsChange?.({
        checklistDone: res.checklistDone,
        checklistTotal: res.checklistTotal,
        progress: res.progress,
      });
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không thể cập nhật mục kiểm tra. Vui lòng thử lại.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: TaskChecklistItem) {
    if (disabled || busyId === item.id) return;

    if (sampleMode) {
      const nextItems = items.filter((entry) => entry.id !== item.id);
      setItems(nextItems);
      persistSampleItems(nextItems);
      onTaskStatsChange?.(computeChecklistStats(nextItems, task.progress ?? 0));
      return;
    }

    setBusyId(item.id);
    try {
      const res = await deleteTaskChecklistItem(task.id, item.id);
      setItems((prev) => prev.filter((entry) => entry.id !== item.id));
      onTaskStatsChange?.({
        checklistDone: res.checklistDone,
        checklistTotal: res.checklistTotal,
        progress: res.progress,
      });
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không thể xóa mục kiểm tra. Vui lòng thử lại.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleConvert(item: TaskChecklistItem) {
    if (disabled || busyId === item.id || item.convertedTaskId) return;

    if (sampleMode) {
      const subId = `sample-sub-${Date.now()}`;
      const subCode = `CV-${1020 + Math.floor(Math.random() * 80)}`;
      const localSubtask: TaskViewItem = {
        id: subId,
        code: subCode,
        title: item.title,
        assigneeId: task.assigneeId,
        assigneeName: task.assigneeName,
        dueDate: task.dueDate,
        departmentId: task.departmentId,
        departmentName: task.departmentName,
        project: task.project,
        workPackageId: task.workPackageId,
        priority: task.priority ?? 'Trung bình',
        status: 'Cần làm',
        displayStatus: 'Cần làm',
        parentTaskId: task.id,
        updatedLabel: 'Vừa tạo',
        isSample: true,
      };
      const nextItems = items.map((entry) =>
        entry.id === item.id ? { ...entry, isDone: true, convertedTaskId: subId } : entry,
      );
      setItems(nextItems);
      persistSampleItems(nextItems);
      onTaskStatsChange?.(computeChecklistStats(nextItems, task.progress ?? 0));
      onSubtaskConverted?.(localSubtask);
      toast.success(`Đã tách mục thành việc con ${subCode}`);
      return;
    }

    setBusyId(item.id);
    try {
      const res = await convertChecklistItemToSubtask(task.id, item.id);
      setItems((prev) =>
        prev.map((entry) =>
          entry.id === item.id
            ? {
                ...entry,
                ...(res.item ?? {}),
                isDone: true,
                convertedTaskId: res.subtask.id,
              }
            : entry,
        ),
      );
      onTaskStatsChange?.({
        checklistDone: res.checklistDone,
        checklistTotal: res.checklistTotal,
        progress: res.progress,
      });
      onSubtaskConverted?.({
        ...res.subtask,
        displayStatus: res.subtask.status,
        project: res.subtask.project ?? task.project,
        departmentName: task.departmentName,
      });
      toast.success(`Đã tách mục thành việc con ${res.subtask.code}`);
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không thể tách mục thành việc con. Vui lòng thử lại.',
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-label="Bảng kiểm" {...stylex.props(qtaskStyles.drawerSection)}>
      <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
        <Heading level={3}>Bảng kiểm</Heading>
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {`${doneCount}/${totalCount} · ${progress}%`}
        </Text>
      </HStack>

      {totalCount > 0 ? (
        <ProgressBar
          label={`Tiến độ bảng kiểm ${progress}%`}
          isLabelHidden
          value={progress}
          max={100}
          variant={progress === 100 ? 'success' : 'accent'}
        />
      ) : null}

      <div
        role="group"
        aria-label="Danh sách mục kiểm tra"
        {...stylex.props(qtaskStyles.checklistGroup)}
      >
        {items.map((item) => {
          const itemBusy = disabled || busyId === item.id;
          return (
            <div key={item.id} {...stylex.props(qtaskStyles.checklistRow)}>
              <div {...stylex.props(qtaskStyles.checklistCheckboxWrap)}>
                <CheckboxInput
                  size="sm"
                  label={item.title}
                  value={item.isDone}
                  isDisabled={itemBusy}
                  onChange={(checked) => void handleToggle(item, checked)}
                />
              </div>

              <div {...stylex.props(qtaskStyles.checklistActions)}>
                {item.convertedTaskId ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    label="Mở việc con"
                    aria-label={`Mở việc con: ${item.title}`}
                    onClick={() => onSelectTask?.(item.convertedTaskId!)}
                  />
                ) : (
                  <IconButton
                    variant="ghost"
                    size="sm"
                    label={`Tách thành việc con: ${item.title}`}
                    icon={<GitBranch size={14} strokeWidth={1.5} aria-hidden="true" />}
                    isDisabled={itemBusy}
                    onClick={() => void handleConvert(item)}
                  />
                )}
                <IconButton
                  variant="ghost"
                  size="sm"
                  label={`Xóa mục kiểm tra: ${item.title}`}
                  icon={<Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />}
                  isDisabled={itemBusy}
                  onClick={() => void handleDelete(item)}
                />
              </div>
            </div>
          );
        })}
      </div>

      <form
        aria-label="Thêm mục bảng kiểm"
        noValidate
        onSubmit={(event) => void handleAdd(event)}
        {...stylex.props(qtaskStyles.checklistAddForm)}
      >
        <div {...stylex.props(qtaskStyles.commentInputWrap)}>
          <TextInput
            ref={inputRef}
            label="Thêm mục bảng kiểm"
            isLabelHidden
            placeholder="Thêm mục cần kiểm tra"
            size="sm"
            width="100%"
            value={newTitle}
            onChange={(val) => {
              setNewTitle(val);
              if (error) setError(undefined);
            }}
            status={error ? { type: 'error', message: error } : undefined}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                (event.nativeEvent.isComposing ||
                  event.keyCode === 229 ||
                  event.nativeEvent.keyCode === 229)
              ) {
                event.preventDefault();
                return;
              }
            }}
          />
        </div>
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          label="Thêm mục"
          isDisabled={disabled || adding}
          isLoading={adding}
        />
      </form>
    </section>
  );
}
