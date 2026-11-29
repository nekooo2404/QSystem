'use client';

import * as React from 'react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as stylex from '@stylexjs/stylex';
import { Plus } from 'lucide-react';
import {
  computeTaskOverdue,
  createTask,
  listTaskSubtasks,
} from '../../lib/adapters/tasks.adapter';
import { ApiError } from '../../lib/api/client';
import { formatDdMmYyyy } from '../../lib/date';
import { humanizeApiError } from '../../lib/errors/humanize';
import { toast } from '../ui';
import type { AssigneeOption } from './qtask.constants';
import {
  canUseDevPersistence,
  parseCalendarDateDdMmYyyy,
  type TaskViewItem,
} from './qtask.storage';
import { qtaskStyles } from './qtask.styles';

const FALLBACK_PEOPLE: AssigneeOption[] = [
  { id: 'la', name: 'Lan Anh' },
  { id: 'mk', name: 'Minh Khôi' },
  { id: 'da', name: 'Đức Anh' },
  { id: 'hm', name: 'Hà My' },
];

function getSubtaskStatusBadgeVariant(label: string): BadgeVariant {
  switch (label) {
    case 'Đang làm':
    case 'Đang thực hiện':
      return 'info';
    case 'Chờ duyệt':
      return 'warning';
    case 'Hoàn thành':
      return 'success';
    case 'Cần làm':
    default:
      return 'neutral';
  }
}

export interface TaskSubtasksSectionProps {
  task: TaskViewItem;
  allTasks?: TaskViewItem[];
  people?: AssigneeOption[];
  disabled?: boolean;
  onSubtaskCreated?: (subtask: TaskViewItem) => void;
  onSelectTask?: (taskId: string) => void;
}

export function TaskSubtasksSection({
  task,
  allTasks,
  people,
  disabled = false,
  onSubtaskCreated,
  onSelectTask,
}: TaskSubtasksSectionProps): React.JSX.Element {
  const sampleMode = Boolean(task.isSample || task.id.startsWith('sample-'));

  const effectivePeople = React.useMemo(() => {
    const base =
      people && people.length > 0 ? people : canUseDevPersistence() ? FALLBACK_PEOPLE : [];
    if (task.assigneeId && !base.some((person) => person.id === task.assigneeId)) {
      return [{ id: task.assigneeId, name: task.assigneeName }, ...base];
    }
    return base;
  }, [people, task.assigneeId, task.assigneeName]);

  const [fetchedSubtasks, setFetchedSubtasks] = React.useState<TaskViewItem[]>([]);
  const [localCreated, setLocalCreated] = React.useState<TaskViewItem[]>([]);
  const [addingOpen, setAddingOpen] = React.useState(false);
  const [title, setTitle] = React.useState('');
  const [assigneeId, setAssigneeId] = React.useState(
    () => task.assigneeId ?? effectivePeople[0]?.id ?? '',
  );
  const [dueDate, setDueDate] = React.useState(() => formatDdMmYyyy(task.dueDate));
  const [errors, setErrors] = React.useState<{ title?: string; assignee?: string; due?: string }>(
    {},
  );
  const [saving, setSaving] = React.useState(false);

  const titleRef = React.useRef<HTMLInputElement>(null);
  const assigneeRef = React.useRef<HTMLButtonElement>(null);
  const dueRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setAddingOpen(false);
    setTitle('');
    setAssigneeId(task.assigneeId ?? effectivePeople[0]?.id ?? '');
    setDueDate(formatDdMmYyyy(task.dueDate));
    setErrors({});
    setSaving(false);
    setLocalCreated([]);

    if (sampleMode) {
      setFetchedSubtasks([]);
      return;
    }

    let active = true;
    void listTaskSubtasks(task.id)
      .then((rows) => {
        if (!active) return;
        setFetchedSubtasks(
          rows.map((row) => ({
            ...row,
            displayStatus: row.status,
            project: row.project ?? task.project,
            departmentName: task.departmentName,
          })),
        );
      })
      .catch(() => {
        if (!active) return;
        setFetchedSubtasks([]);
      });

    return () => {
      active = false;
    };
  }, [task.id, sampleMode]);

  React.useEffect(() => {
    if (!assigneeId && effectivePeople.length > 0) {
      setAssigneeId(task.assigneeId ?? effectivePeople[0]!.id);
    }
  }, [assigneeId, effectivePeople, task.assigneeId]);

  const mergedSubtasks = React.useMemo(() => {
    const byId = new Map<string, TaskViewItem>();
    for (const sub of fetchedSubtasks) {
      byId.set(sub.id, sub);
    }
    for (const sub of localCreated) {
      byId.set(sub.id, { ...byId.get(sub.id), ...sub });
    }
    for (const candidate of allTasks ?? []) {
      if (candidate.parentTaskId === task.id) {
        byId.set(candidate.id, { ...byId.get(candidate.id), ...candidate });
      }
    }
    return Array.from(byId.values());
  }, [fetchedSubtasks, localCreated, allTasks, task.id]);

  const doneSubtasks = mergedSubtasks.filter((sub) => sub.status === 'Hoàn thành').length;

  function toggleForm() {
    setAddingOpen((prev) => {
      const next = !prev;
      if (next) {
        setTitle('');
        setAssigneeId(task.assigneeId ?? effectivePeople[0]?.id ?? '');
        setDueDate(formatDdMmYyyy(task.dueDate));
        setErrors({});
      }
      return next;
    });
  }

  async function handleCreateSubtask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || saving) return;

    const trimmed = title.trim();
    const nextErrors: { title?: string; assignee?: string; due?: string } = {};
    if (!trimmed) {
      nextErrors.title = 'Vui lòng nhập tên công việc con.';
    }
    if (!assigneeId && !task.assigneeName) {
      nextErrors.assignee = 'Vui lòng chọn người phụ trách.';
    }
    const iso = parseCalendarDateDdMmYyyy(dueDate);
    if (!iso) {
      nextErrors.due = 'Ngày hạn chót không hợp lệ.';
    }

    setErrors(nextErrors);
    if (!iso || Object.keys(nextErrors).length > 0) {
      if (nextErrors.title) {
        titleRef.current?.focus();
      } else if (nextErrors.assignee) {
        assigneeRef.current?.focus();
      } else {
        dueRef.current?.focus();
      }
      return;
    }

    const selectedPerson = effectivePeople.find((option) => option.id === assigneeId);
    const resolvedAssigneeName = selectedPerson?.name ?? task.assigneeName;

    if (sampleMode) {
      const subCode = `CV-${1030 + Math.floor(Math.random() * 69)}`;
      const localSubtask: TaskViewItem = {
        id: `sample-sub-${Date.now()}`,
        code: subCode,
        title: trimmed,
        assigneeId: assigneeId || undefined,
        assigneeName: resolvedAssigneeName,
        dueDate: iso,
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
      setLocalCreated((prev) => [...prev, localSubtask]);
      onSubtaskCreated?.(localSubtask);
      setAddingOpen(false);
      toast.success(`Đã tạo việc con ${subCode}`);
      return;
    }

    setSaving(true);
    try {
      const created = await createTask({
        title: trimmed,
        assigneeId: assigneeId || undefined,
        assigneeName: resolvedAssigneeName,
        dueDate: iso,
        departmentId: task.departmentId,
        project: task.project,
        workPackageId: task.workPackageId,
        priority: task.priority ?? 'Trung bình',
        status: 'Cần làm',
        parentTaskId: task.id,
      });
      const viewSubtask: TaskViewItem = {
        ...created,
        project: created.project ?? task.project,
        departmentName: task.departmentName,
        displayStatus: created.status,
        parentTaskId: created.parentTaskId ?? task.id,
        updatedLabel: 'Vừa tạo',
      };
      setLocalCreated((prev) => [...prev, viewSubtask]);
      onSubtaskCreated?.(viewSubtask);
      setAddingOpen(false);
      toast.success(`Đã tạo việc con ${created.code}`);
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không thể tạo công việc con. Vui lòng thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Công việc con" {...stylex.props(qtaskStyles.drawerSection)}>
      <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
        <HStack gap={2} vAlign="center">
          <Heading level={3}>Công việc con</Heading>
          <Badge variant="neutral" label={`${doneSubtasks}/${mergedSubtasks.length}`} />
        </HStack>
        <Button
          variant="secondary"
          size="sm"
          label={addingOpen ? 'Đóng' : 'Thêm việc con'}
          icon={<Plus size={14} strokeWidth={1.5} aria-hidden="true" />}
          isDisabled={disabled}
          onClick={toggleForm}
        />
      </HStack>

      {addingOpen ? (
        <form
          aria-label="Tạo công việc con"
          noValidate
          onSubmit={(event) => void handleCreateSubtask(event)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              (event.nativeEvent.isComposing ||
                event.keyCode === 229 ||
                event.nativeEvent.keyCode === 229)
            ) {
              event.preventDefault();
            }
          }}
          {...stylex.props(qtaskStyles.subtaskForm)}
        >
          <TextInput
            ref={titleRef}
            label="Tên việc con"
            isRequired
            size="sm"
            width="100%"
            value={title}
            placeholder="Nhập tên công việc con"
            onChange={(val) => {
              setTitle(val);
              if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }));
            }}
            status={errors.title ? { type: 'error', message: errors.title } : undefined}
          />

          <Selector
            ref={assigneeRef}
            label="Người phụ trách"
            size="sm"
            width="100%"
            value={assigneeId || undefined}
            onChange={(val) => {
              setAssigneeId(val);
              if (errors.assignee) setErrors((prev) => ({ ...prev, assignee: undefined }));
            }}
            options={effectivePeople.map((person) => ({
              value: person.id,
              label: person.name,
            }))}
            placeholder="Chọn người phụ trách"
            status={errors.assignee ? { type: 'error', message: errors.assignee } : undefined}
          />

          <TextInput
            ref={dueRef}
            label="Ngày đến hạn"
            size="sm"
            width="100%"
            placeholder="dd/mm/yyyy"
            value={dueDate}
            onChange={(val) => {
              setDueDate(val);
              if (errors.due) setErrors((prev) => ({ ...prev, due: undefined }));
            }}
            status={errors.due ? { type: 'error', message: errors.due } : undefined}
          />

          <div {...stylex.props(qtaskStyles.subtaskFormActions)}>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              label="Tạo việc con"
              isLoading={saving}
              isDisabled={disabled || saving}
            />
          </div>
        </form>
      ) : null}

      {mergedSubtasks.length === 0 ? (
        <Text type="supporting" color="secondary">
          Chưa có công việc con nào
        </Text>
      ) : (
        <ul role="list" {...stylex.props(qtaskStyles.subtaskList)}>
          {mergedSubtasks.map((sub) => {
            const subOverdue = computeTaskOverdue(sub.dueDate, sub.status, sub.isOverdue);
            return (
              <li key={sub.id} {...stylex.props(qtaskStyles.subtaskRow)}>
                <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                  <HStack gap={1.5} vAlign="center" xstyle={qtaskStyles.flexGrowMinZero}>
                    <Text type="code" size="sm" color="secondary" hasTabularNumbers>
                      {sub.code}
                    </Text>
                    <button
                      type="button"
                      {...stylex.props(qtaskStyles.tableTitleBtn)}
                      onClick={() => onSelectTask?.(sub.id)}
                    >
                      {sub.title}
                    </button>
                  </HStack>
                  <HStack gap={1} vAlign="center" wrap="wrap">
                    <Badge
                      variant={getSubtaskStatusBadgeVariant(sub.status)}
                      label={sub.status}
                    />
                    {subOverdue ? <Badge variant="error" label="Quá hạn" /> : null}
                  </HStack>
                </HStack>

                <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                  <Text type="supporting" color="secondary">
                    {sub.assigneeName}
                  </Text>
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {formatDdMmYyyy(sub.dueDate)}
                  </Text>
                </HStack>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
