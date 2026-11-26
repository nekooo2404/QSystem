'use client';

import * as React from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import * as stylex from '@stylexjs/stylex';
import { Link2, Plus, X } from 'lucide-react';
import {
  addTaskDependency,
  listTaskDependencies,
  removeTaskDependency,
  type TaskDependencyEdge,
  type TaskDependencyRef,
} from '../../lib/adapters/tasks.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { toast } from '../ui';
import type { TaskViewItem } from './qtask.storage';
import { qtaskStyles } from './qtask.styles';

export interface TaskDependenciesSectionProps {
  task: TaskViewItem;
  allTasks?: TaskViewItem[];
  disabled?: boolean;
  onSelectTask?: (taskId: string) => void;
  onDependenciesChange?: (patch: {
    blockedByCount: number;
    dependencies: TaskDependencyRef[];
  }) => void;
  getStatusBadgeVariant: (label: string) => 'neutral' | 'info' | 'success' | 'warning' | 'error';
}

function isSampleTask(task: TaskViewItem): boolean {
  return Boolean(task.isSample || task.id.startsWith('sample-'));
}

export function TaskDependenciesSection({
  task,
  allTasks = [],
  disabled = false,
  onSelectTask,
  onDependenciesChange,
  getStatusBadgeVariant,
}: TaskDependenciesSectionProps): React.JSX.Element {
  const sampleMode = isSampleTask(task);
  const [blockedBy, setBlockedBy] = React.useState<TaskDependencyEdge[]>(() =>
    (task.dependencies ?? []).map((dep) => ({
      id: `init-${dep.id}`,
      taskId: task.id,
      dependsOnTaskId: dep.id,
      dependsOnTask: dep,
    })),
  );
  const [selectedDepId, setSelectedDepId] = React.useState<string>('');
  const [saving, setSaving] = React.useState(false);
  const [removingId, setRemovingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setSelectedDepId('');
    setSaving(false);
    setRemovingId(null);

    if (sampleMode) {
      setBlockedBy(
        (task.dependencies ?? []).map((dep) => ({
          id: `sample-dep-${dep.id}`,
          taskId: task.id,
          dependsOnTaskId: dep.id,
          dependsOnTask: dep,
        })),
      );
      return;
    }

    let active = true;
    void listTaskDependencies(task.id)
      .then((res) => {
        if (!active) return;
        setBlockedBy(res.blockedBy);
      })
      .catch(() => {
        // Keep initial snapshot from task.dependencies if list fails.
      });
    return () => {
      active = false;
    };
  }, [task.id, sampleMode]);

  function emitPatch(nextEdges: TaskDependencyEdge[]) {
    const activeBlockers = nextEdges
      .map((edge) => edge.dependsOnTask)
      .filter((dep): dep is TaskDependencyRef => Boolean(dep && dep.status !== 'Hoàn thành'));
    onDependenciesChange?.({
      blockedByCount: activeBlockers.length,
      dependencies: activeBlockers,
    });
  }

  const linkedIds = React.useMemo(
    () => new Set(blockedBy.map((edge) => edge.dependsOnTaskId)),
    [blockedBy],
  );

  const candidateOptions = React.useMemo(
    () =>
      allTasks
        .filter((candidate) => candidate.id !== task.id && !linkedIds.has(candidate.id))
        .map((candidate) => ({
          value: candidate.id,
          label: `${candidate.code} · ${candidate.title}`,
        })),
    [allTasks, task.id, linkedIds],
  );

  const activeBlockerCount = blockedBy.filter(
    (edge) => edge.dependsOnTask && edge.dependsOnTask.status !== 'Hoàn thành',
  ).length;

  async function handleAdd() {
    if (disabled || saving || !selectedDepId) return;
    if (sampleMode) {
      const target = allTasks.find((t) => t.id === selectedDepId);
      if (!target) return;
      const nextEdge: TaskDependencyEdge = {
        id: `sample-dep-${Date.now()}`,
        taskId: task.id,
        dependsOnTaskId: target.id,
        dependsOnTask: {
          id: target.id,
          code: target.code,
          title: target.title,
          status: target.status,
        },
      };
      const nextEdges = [...blockedBy, nextEdge];
      setBlockedBy(nextEdges);
      setSelectedDepId('');
      emitPatch(nextEdges);
      toast.success(`Đã thêm phụ thuộc vào ${target.code}`);
      return;
    }

    setSaving(true);
    try {
      const res = await addTaskDependency(task.id, selectedDepId);
      const nextEdges = [...blockedBy, res.dependency];
      setBlockedBy(nextEdges);
      setSelectedDepId('');
      emitPatch(nextEdges);
      toast.success(
        `Đã thêm phụ thuộc vào ${res.dependency.dependsOnTask?.code ?? 'công việc đã chọn'}`,
      );
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không thể thêm phụ thuộc. Vui lòng thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(edge: TaskDependencyEdge) {
    if (disabled || removingId === edge.dependsOnTaskId) return;
    if (sampleMode) {
      const nextEdges = blockedBy.filter((item) => item.dependsOnTaskId !== edge.dependsOnTaskId);
      setBlockedBy(nextEdges);
      emitPatch(nextEdges);
      return;
    }

    setRemovingId(edge.dependsOnTaskId);
    try {
      await removeTaskDependency(task.id, edge.dependsOnTaskId);
      const nextEdges = blockedBy.filter((item) => item.dependsOnTaskId !== edge.dependsOnTaskId);
      setBlockedBy(nextEdges);
      emitPatch(nextEdges);
      toast.success(`Đã gỡ phụ thuộc ${edge.dependsOnTask?.code ?? ''}`.trim());
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? humanizeApiError(err.code, err.status)
          : 'Không thể gỡ phụ thuộc. Vui lòng thử lại.',
      );
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <section aria-label="Phụ thuộc công việc" {...stylex.props(qtaskStyles.drawerSection)}>
      <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
        <HStack gap={1.5} vAlign="center">
          <Link2 size={15} strokeWidth={1.5} aria-hidden="true" />
          <Heading level={3}>Phụ thuộc</Heading>
        </HStack>
        {activeBlockerCount > 0 ? (
          <Badge variant="warning" label={`Bị chặn (${activeBlockerCount})`} />
        ) : (
          <Text type="supporting" color="secondary">
            Không bị chặn
          </Text>
        )}
      </HStack>

      {blockedBy.length > 0 ? (
        <ul aria-label="Danh sách việc cần hoàn thành trước" {...stylex.props(qtaskStyles.plainList)}>
          {blockedBy.map((edge) => {
            const dep = edge.dependsOnTask;
            const labelCode = dep?.code ?? edge.dependsOnTaskId;
            return (
              <li key={edge.dependsOnTaskId} {...stylex.props(qtaskStyles.detailListRow)}>
                <HStack gap={2} vAlign="center" xstyle={qtaskStyles.flexGrowMinZero}>
                  <Text type="code" size="sm" color="secondary" hasTabularNumbers>
                    {labelCode}
                  </Text>
                  <button
                    type="button"
                    {...stylex.props(qtaskStyles.tableTitleBtn)}
                    onClick={() => onSelectTask?.(edge.dependsOnTaskId)}
                  >
                    {dep?.title ?? labelCode}
                  </button>
                </HStack>
                <HStack gap={1.5} vAlign="center">
                  {dep ? (
                    <Badge variant={getStatusBadgeVariant(dep.status)} label={dep.status} />
                  ) : null}
                  <IconButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    label={`Gỡ phụ thuộc ${labelCode}`}
                    icon={<X size={14} strokeWidth={1.5} aria-hidden="true" />}
                    isDisabled={disabled || removingId === edge.dependsOnTaskId}
                    onClick={() => void handleRemove(edge)}
                  />
                </HStack>
              </li>
            );
          })}
        </ul>
      ) : null}

      {candidateOptions.length > 0 ? (
        <div {...stylex.props(qtaskStyles.checklistAddForm)}>
          <div {...stylex.props(qtaskStyles.commentInputWrap)}>
            <Selector
              label="Thêm việc cần hoàn thành trước"
              isLabelHidden
              size="sm"
              width="100%"
              placeholder="Chọn việc cần hoàn thành trước…"
              value={selectedDepId || undefined}
              options={candidateOptions}
              isDisabled={disabled || saving}
              onChange={setSelectedDepId}
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            label="Thêm phụ thuộc"
            icon={<Plus size={14} strokeWidth={1.5} aria-hidden="true" />}
            isDisabled={disabled || saving || !selectedDepId}
            isLoading={saving}
            onClick={() => void handleAdd()}
          />
        </div>
      ) : null}
    </section>
  );
}
