'use client';

import * as React from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Text } from '@astryxdesign/core/Text';
import * as stylex from '@stylexjs/stylex';
import {
  ArrowRightLeft,
  CheckSquare,
  Eye,
  GitBranch,
  GripVertical,
  Repeat,
  Trash2,
} from 'lucide-react';
import {
  computeTaskOverdue,
  formatRecurrenceLabel,
  getTagBadgeVariant,
  TASK_STATUSES,
  type TaskStatus,
} from '../../lib/adapters/tasks.adapter';
import { qtaskStyles } from './qtask.styles';
import {
  formatDueDate,
  getPriorityBadgeVariant,
  type TaskViewItem,
} from './TaskDetailContent';

export interface QTaskKanbanBoardProps {
  tasks: TaskViewItem[];
  selectedId: string | null;
  pendingIds: ReadonlySet<string>;
  onSelectTask: (task: TaskViewItem) => void;
  onMoveTask: (task: TaskViewItem, nextStatus: TaskStatus) => void | Promise<void>;
  resolveDepartmentName?: (departmentId?: string, fallback?: string) => string;
  onDeleteTask?: (task: TaskViewItem) => void;
}

interface ActivePointerDrag {
  taskId: string;
  taskCode: string;
  pointerId: number;
  startX: number;
  startY: number;
  sourceStatus: TaskStatus;
  overStatus: TaskStatus;
}

interface PendingDragCoords {
  dx: number;
  dy: number;
  clientX: number;
  clientY: number;
}

export function QTaskKanbanBoard({
  tasks,
  selectedId,
  pendingIds,
  onSelectTask,
  onMoveTask,
  resolveDepartmentName,
  onDeleteTask,
}: QTaskKanbanBoardProps): React.JSX.Element {
  const [activeDrag, setActiveDrag] = React.useState<ActivePointerDrag | null>(null);
  const activeDragRef = React.useRef<ActivePointerDrag | null>(null);
  const dragCoordsRef = React.useRef<PendingDragCoords | null>(null);
  const dragRafRef = React.useRef<number | null>(null);

  const [grabbedTaskId, setGrabbedTaskId] = React.useState<string | null>(null);
  const [kbTargetIndex, setKbTargetIndex] = React.useState<number>(0);
  const isMovingFocusRef = React.useRef(false);

  const [announcement, setAnnouncement] = React.useState('');
  const announceTimerRef = React.useRef<number | null>(null);

  const prefersReducedMotionRef = React.useRef(false);

  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const handleRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());
  const cardRefs = React.useRef<Map<string, HTMLDivElement>>(new Map());

  const tasksRef = React.useRef(tasks);
  tasksRef.current = tasks;
  const pendingIdsRef = React.useRef(pendingIds);
  pendingIdsRef.current = pendingIds;
  const onMoveTaskRef = React.useRef(onMoveTask);
  onMoveTaskRef.current = onMoveTask;

  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReducedMotionRef.current = mql.matches;
    const onChange = (event: MediaQueryListEvent) => {
      prefersReducedMotionRef.current = event.matches;
    };
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);

  React.useEffect(() => {
    return () => {
      if (announceTimerRef.current !== null) {
        window.clearTimeout(announceTimerRef.current);
      }
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      const prevDrag = activeDragRef.current;
      if (prevDrag) {
        const cardEl = cardRefs.current.get(prevDrag.taskId);
        if (cardEl) cardEl.style.transform = '';
      }
      delete document.documentElement.dataset.kanbanDragging;
    };
  }, []);

  const announce = React.useCallback((message: string) => {
    if (announceTimerRef.current !== null) {
      window.clearTimeout(announceTimerRef.current);
    }
    setAnnouncement('');
    announceTimerRef.current = window.setTimeout(() => {
      setAnnouncement(message);
      announceTimerRef.current = null;
    }, 60);
  }, []);

  const cleanupPointerDrag = React.useCallback(() => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    const prevDrag = activeDragRef.current;
    if (prevDrag) {
      const cardEl = cardRefs.current.get(prevDrag.taskId);
      if (cardEl) cardEl.style.transform = '';
    }
    dragCoordsRef.current = null;
    activeDragRef.current = null;
    setActiveDrag(null);
    delete document.documentElement.dataset.kanbanDragging;
  }, []);

  const isPointerDragging = activeDrag !== null;

  React.useEffect(() => {
    if (!isPointerDragging) return;

    const resolveHoveredColumn = (clientX: number, clientY: number, fallback: TaskStatus): TaskStatus => {
      const hitCol = document
        .elementFromPoint?.(clientX, clientY)
        ?.closest?.('[data-kanban-column]')
        ?.getAttribute('data-kanban-column');
      return hitCol && TASK_STATUSES.includes(hitCol as TaskStatus)
        ? (hitCol as TaskStatus)
        : fallback;
    };

    const flushDragFrame = () => {
      dragRafRef.current = null;
      const cur = activeDragRef.current;
      const coords = dragCoordsRef.current;
      if (!cur || !coords) return;

      // Batch DOM reads first to avoid layout thrashing
      const scroller = scrollerRef.current;
      let scrollDelta = 0;
      if (scroller && scroller.scrollWidth > scroller.clientWidth && scroller.clientWidth > 0) {
        const rect = scroller.getBoundingClientRect();
        const edgeZone = Math.min(80, rect.width / 3);
        if (coords.clientX < rect.left + edgeZone) {
          scrollDelta = -14;
        } else if (coords.clientX > rect.right - edgeZone) {
          scrollDelta = 14;
        }
      }

      // Batch DOM writes second (GPU-composited transform + optional edge scroll)
      if (!prefersReducedMotionRef.current) {
        const cardEl = cardRefs.current.get(cur.taskId);
        if (cardEl) {
          cardEl.style.transform = `translate3d(${coords.dx}px, ${coords.dy}px, 0)`;
        }
      }
      if (scroller && scrollDelta !== 0) {
        scroller.scrollLeft += scrollDelta;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const cur = activeDragRef.current;
      const pid = typeof e.pointerId === 'number' ? e.pointerId : 0;
      if (!cur || pid !== cur.pointerId) return;

      dragCoordsRef.current = {
        dx: e.clientX - cur.startX,
        dy: e.clientY - cur.startY,
        clientX: e.clientX,
        clientY: e.clientY,
      };

      if (dragRafRef.current === null) {
        dragRafRef.current = requestAnimationFrame(flushDragFrame);
      }

      const overStatus = resolveHoveredColumn(e.clientX, e.clientY, cur.overStatus);
      if (overStatus !== cur.overStatus) {
        const updated: ActivePointerDrag = { ...cur, overStatus };
        activeDragRef.current = updated;
        setActiveDrag(updated);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const cur = activeDragRef.current;
      const pid = typeof e.pointerId === 'number' ? e.pointerId : 0;
      if (!cur || pid !== cur.pointerId) return;
      const finalStatus = resolveHoveredColumn(e.clientX, e.clientY, cur.overStatus);
      cleanupPointerDrag();
      if (finalStatus && finalStatus !== cur.sourceStatus) {
        const movedTask = tasksRef.current.find((t) => t.id === cur.taskId);
        if (movedTask && !pendingIdsRef.current.has(movedTask.id)) {
          void onMoveTaskRef.current(movedTask, finalStatus);
          announce(`Đã chuyển ${movedTask.code} sang ${finalStatus}`);
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      const cur = activeDragRef.current;
      const pid = typeof e.pointerId === 'number' ? e.pointerId : 0;
      if (!cur || pid !== cur.pointerId) return;
      cleanupPointerDrag();
      announce(`Đã hủy di chuyển ${cur.taskCode}`);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const cur = activeDragRef.current;
      if (!cur) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cleanupPointerDrag();
        announce(`Đã hủy di chuyển ${cur.taskCode}`);
      }
    };

    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerCancel);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isPointerDragging, cleanupPointerDrag, announce]);

  const grouped = React.useMemo(() => {
    const map = new Map<TaskStatus, TaskViewItem[]>();
    for (const status of TASK_STATUSES) {
      map.set(status, []);
    }
    for (const task of tasks) {
      const col = TASK_STATUSES.includes(task.status) ? task.status : 'Đang làm';
      map.get(col)!.push(task);
    }
    return map;
  }, [tasks]);

  const grabbedTask = React.useMemo(
    () => (grabbedTaskId ? tasks.find((t) => t.id === grabbedTaskId) ?? null : null),
    [grabbedTaskId, tasks],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>, task: TaskViewItem) => {
    if (event.button !== 0 || pendingIds.has(task.id)) return;
    event.stopPropagation();
    if (grabbedTaskId !== null) {
      setGrabbedTaskId(null);
    }
    const pid = typeof event.pointerId === 'number' ? event.pointerId : 0;
    const nextDrag: ActivePointerDrag = {
      taskId: task.id,
      taskCode: task.code,
      pointerId: pid,
      startX: event.clientX,
      startY: event.clientY,
      sourceStatus: task.status,
      overStatus: task.status,
    };
    activeDragRef.current = nextDrag;
    setActiveDrag(nextDrag);
    try {
      event.currentTarget.setPointerCapture?.(pid);
    } catch {
      // Synthetic PointerEvents in test environments may lack active hardware pointer state.
    }
    document.documentElement.dataset.kanbanDragging = 'true';
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, task: TaskViewItem) => {
    if (activeDragRef.current || pendingIds.has(task.id)) return;

    if (grabbedTaskId !== task.id) {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        const startIdx = Math.max(0, TASK_STATUSES.indexOf(task.status));
        setGrabbedTaskId(task.id);
        setKbTargetIndex(startIdx);
        announce(
          `Đã chọn ${task.code} tại cột ${task.status}. Dùng phím mũi tên trái phải để chọn cột đích, Space để thả, Escape để hủy.`,
        );
      }
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      const nextIdx = Math.max(0, kbTargetIndex - 1);
      setKbTargetIndex(nextIdx);
      announce(`Cột đích: ${TASK_STATUSES[nextIdx]}`);
      return;
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      const nextIdx = Math.min(TASK_STATUSES.length - 1, kbTargetIndex + 1);
      setKbTargetIndex(nextIdx);
      announce(`Cột đích: ${TASK_STATUSES[nextIdx]}`);
      return;
    }

    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const targetStatus = TASK_STATUSES[kbTargetIndex] ?? task.status;
      isMovingFocusRef.current = true;
      setGrabbedTaskId(null);
      if (targetStatus !== task.status) {
        void onMoveTask(task, targetStatus);
        requestAnimationFrame(() => {
          const cardEl = cardRefs.current.get(task.id);
          cardEl?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          const handleEl = handleRefs.current.get(task.id);
          handleEl?.focus({ preventScroll: true });
          isMovingFocusRef.current = false;
        });
        announce(`Đã chuyển ${task.code} sang ${targetStatus}`);
      } else {
        isMovingFocusRef.current = false;
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setGrabbedTaskId(null);
      announce(`Đã hủy di chuyển ${task.code}`);
    }
  };

  function buildCardMenuItems(task: TaskViewItem): DropdownMenuOption[] {
    const isPending = pendingIds.has(task.id);
    const moveOptions: DropdownMenuOption[] = TASK_STATUSES.filter(
      (st) => st !== task.status,
    ).map((st) => ({
      id: `move-${st}`,
      label: `Chuyển sang ${st}`,
      icon: <ArrowRightLeft size={15} strokeWidth={1.5} aria-hidden="true" />,
      isDisabled: isPending,
      onClick: () => {
        if (!pendingIdsRef.current.has(task.id)) {
          void onMoveTask(task, st);
        }
      },
    }));

    const items: DropdownMenuOption[] = [
      {
        id: 'view',
        label: 'Xem chi tiết',
        icon: <Eye size={15} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => onSelectTask(task),
      },
      ...moveOptions,
    ];

    if (onDeleteTask) {
      items.push(
        { type: 'divider' },
        {
          id: 'delete',
          label: 'Xóa',
          variant: 'destructive',
          icon: <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />,
          onClick: () => onDeleteTask(task),
        },
      );
    }

    return items;
  }

  return (
    <div {...stylex.props(qtaskStyles.kanbanWrap)}>
      <div role="status" aria-live="polite" aria-atomic="true" {...stylex.props(qtaskStyles.srOnly)}>
        {announcement}
      </div>

      <div ref={scrollerRef} {...stylex.props(qtaskStyles.kanbanScroller)}>
        {TASK_STATUSES.map((status) => {
          const colTasks = grouped.get(status) ?? [];
          const isPointerDropActive =
            activeDrag !== null &&
            activeDrag.overStatus === status &&
            activeDrag.overStatus !== activeDrag.sourceStatus;
          const isKeyboardDropActive =
            grabbedTask !== null &&
            TASK_STATUSES[kbTargetIndex] === status &&
            status !== grabbedTask.status;
          const isDropActive = isPointerDropActive || isKeyboardDropActive;

          return (
            <section
              key={status}
              aria-label={`Cột ${status}`}
              data-kanban-column={status}
              data-drop-active={isDropActive ? 'true' : undefined}
              {...stylex.props(
                qtaskStyles.kanbanColumn,
                !activeDrag && qtaskStyles.kanbanColumnContained,
                isDropActive && qtaskStyles.kanbanColumnDropActive,
              )}
            >
              <div {...stylex.props(qtaskStyles.kanbanColumnHeader)}>
                <span {...stylex.props(qtaskStyles.kanbanColumnTitleGroup)}>
                  <span
                    aria-hidden="true"
                    {...stylex.props(
                      qtaskStyles.kanbanStatusDot,
                      status === 'Đang làm' && qtaskStyles.kanbanStatusDotDoing,
                      status === 'Chờ duyệt' && qtaskStyles.kanbanStatusDotReview,
                      status === 'Hoàn thành' && qtaskStyles.kanbanStatusDotDone,
                    )}
                  />
                  <Heading level={3}>{status}</Heading>
                </span>
                <Badge variant="neutral" label={String(colTasks.length)} />
              </div>

              <div {...stylex.props(qtaskStyles.kanbanColumnBody)}>
                {colTasks.length === 0 ? (
                  <div {...stylex.props(qtaskStyles.kanbanEmptySlot)}>
                    <Text type="supporting" color="secondary">
                      Chưa có công việc
                    </Text>
                  </div>
                ) : (
                  colTasks.map((task) => {
                    const isSelected = selectedId === task.id;
                    const isPending = pendingIds.has(task.id);
                    const isPointerLifted = activeDrag?.taskId === task.id;
                    const isGrabbed = grabbedTaskId === task.id;
                    const taskOverdue = computeTaskOverdue(
                      task.dueDate,
                      task.status,
                      task.isOverdue,
                    );
                    const checklistTotal = task.checklistTotal ?? 0;
                    const checklistDone = task.checklistDone ?? 0;
                    const subtaskCount = task.subtaskCount ?? 0;
                    const subtaskDoneCount = task.subtaskDoneCount ?? 0;
                    const blockedByCount = task.blockedByCount ?? 0;
                    const taskTags = task.tags ?? [];
                    const recurrenceLabel = formatRecurrenceLabel(task.recurrenceRule);
                    const hasMetaRow =
                      checklistTotal > 0 ||
                      subtaskCount > 0 ||
                      Boolean(task.parentTaskId) ||
                      blockedByCount > 0 ||
                      taskTags.length > 0 ||
                      Boolean(recurrenceLabel);
                    const projectOrDept =
                      task.project ??
                      (resolveDepartmentName
                        ? resolveDepartmentName(task.departmentId, task.departmentName)
                        : (task.departmentName ?? 'QSystem'));

                    return (
                      <Card
                        key={task.id}
                        ref={(el) => {
                          if (el) cardRefs.current.set(task.id, el);
                          else cardRefs.current.delete(task.id);
                        }}
                        padding={3}
                        xstyle={[
                          qtaskStyles.kanbanCard,
                          isSelected && qtaskStyles.taskCardSelected,
                          isPointerLifted && qtaskStyles.kanbanCardLifted,
                          isGrabbed && qtaskStyles.kanbanCardGrabbed,
                          isPending && qtaskStyles.kanbanCardPending,
                        ]}
                        onClick={() => onSelectTask(task)}
                      >
                        <div {...stylex.props(qtaskStyles.taskCardBody)}>
                          <HStack gap={1.5} hAlign="between" vAlign="center">
                            <HStack gap={1.5} vAlign="center">
                              <button
                                ref={(el) => {
                                  if (el) handleRefs.current.set(task.id, el);
                                  else handleRefs.current.delete(task.id);
                                }}
                                type="button"
                                aria-label={`Di chuyển ${task.code} ${task.title}`}
                                aria-pressed={isGrabbed}
                                aria-disabled={isPending || undefined}
                                {...stylex.props(
                                  qtaskStyles.kanbanDragHandle,
                                  (isGrabbed || isPointerLifted) &&
                                    qtaskStyles.kanbanDragHandleGrabbed,
                                  isPending && qtaskStyles.kanbanDragHandleDisabled,
                                )}
                                onClick={(event) => event.stopPropagation()}
                                onPointerDown={(event) => handlePointerDown(event, task)}
                                onKeyDown={(event) => handleKeyDown(event, task)}
                                onBlur={() => {
                                  if (grabbedTaskId === task.id && !isMovingFocusRef.current) {
                                    setGrabbedTaskId(null);
                                    announce(`Đã hủy di chuyển ${task.code}`);
                                  }
                                }}
                              >
                                <GripVertical size={15} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                              <Text type="code" size="sm" color="secondary" hasTabularNumbers>
                                {task.code}
                              </Text>
                            </HStack>

                            <HStack gap={1} vAlign="center">
                              {taskOverdue ? <Badge variant="error" label="Quá hạn" /> : null}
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
                                  items={buildCardMenuItems(task)}
                                />
                              </div>
                            </HStack>
                          </HStack>

                          {isGrabbed ? (
                            <span aria-hidden="true" {...stylex.props(qtaskStyles.kanbanKeyHint)}>
                              ←/→ đổi cột · Space thả · Esc hủy
                            </span>
                          ) : null}

                          <Heading level={4}>
                            <button
                              type="button"
                              {...stylex.props(qtaskStyles.tableTitleBtn)}
                              aria-current={isSelected ? 'true' : undefined}
                              onClick={(event) => {
                                event.stopPropagation();
                                onSelectTask(task);
                              }}
                            >
                              {task.title}
                            </button>
                          </Heading>

                          <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                            <Text type="supporting" color="secondary">
                              {projectOrDept}
                            </Text>
                            <Badge
                              variant={getPriorityBadgeVariant(task.priority)}
                              label={task.priority ?? 'Ưu tiên cao'}
                            />
                          </HStack>

                          {hasMetaRow ? (
                            <div {...stylex.props(qtaskStyles.metaChipsRow)}>
                              {blockedByCount > 0 ? (
                                <Badge variant="warning" label={`Bị chặn (${blockedByCount})`} />
                              ) : null}
                              {checklistTotal > 0 ? (
                                <span {...stylex.props(qtaskStyles.metaChip)}>
                                  <CheckSquare size={12} strokeWidth={1.5} aria-hidden="true" />
                                  <span>{`${checklistDone}/${checklistTotal} mục`}</span>
                                </span>
                              ) : null}
                              {subtaskCount > 0 ? (
                                <span {...stylex.props(qtaskStyles.metaChip)}>
                                  <GitBranch size={12} strokeWidth={1.5} aria-hidden="true" />
                                  <span>{`${subtaskDoneCount}/${subtaskCount} việc con`}</span>
                                </span>
                              ) : task.parentTaskId ? (
                                <Badge variant="neutral" label="Việc con" />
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
                            <HStack gap={1.5} vAlign="center">
                              <Avatar name={task.assigneeName} size="sm" tooltip={false} />
                              <Text size="sm">{task.assigneeName}</Text>
                            </HStack>
                            <Text
                              type="supporting"
                              color={taskOverdue ? undefined : 'secondary'}
                              hasTabularNumbers
                              xstyle={taskOverdue ? qtaskStyles.dueDateOverdue : undefined}
                            >
                              {formatDueDate(task.dueDate)}
                            </Text>
                          </HStack>
                        </div>
                      </Card>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
