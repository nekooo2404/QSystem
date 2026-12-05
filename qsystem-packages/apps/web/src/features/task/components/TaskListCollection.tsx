'use client';

import * as React from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  type TableDensity,
} from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  ArrowRight,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  GitBranch,
  Repeat,
} from 'lucide-react';
import {
  formatRecurrenceLabel,
  getTagBadgeVariant,
  type TaskStatus,
  type WorkPackageRow,
} from '../../../lib/adapters/tasks.adapter';
import { EmptyState } from '../../../components/ui';
import { QTaskKanbanBoard } from '../../../components/qtask/QTaskKanbanBoard';
import { qtaskStyles } from '../../../components/qtask/qtask.styles';
import {
  formatDueDate,
  getPriorityBadgeVariant,
  getStatusBadgeVariant,
  type TaskViewItem,
} from '../../../components/qtask/TaskDetailContent';
import { isOverdue, type ViewId } from '../types/task-workspace.types';

export interface TaskListCollectionProps {
  viewPanelId: string;
  viewMode: 'table' | 'cards' | 'kanban';
  isOverdueView: boolean;
  tasks: TaskViewItem[];
  visible: TaskViewItem[];
  paged: TaskViewItem[];
  workPackages: WorkPackageRow[];
  selectedId: string | null;
  pendingIds: Set<string>;
  totalCount: number;
  safePage: number;
  totalPages: number;
  departmentName: (id?: string | null, fallback?: string) => string;
  buildRowMenuItems: (task: TaskViewItem) => DropdownMenuOption[];
  onSelectTask: (id: string) => void;
  onMoveTask: (task: TaskViewItem, status: TaskStatus) => Promise<void>;
  onDeleteTask: (task: TaskViewItem) => void;
  onChangeView: (view: ViewId) => void;
  onChangePage: (page: number) => void;
  selectedIds: ReadonlySet<string>;
  onToggleTaskSelection: (id: string) => void;
  onToggleAllVisible: (ids: string[]) => void;
  tableDensity?: TableDensity;
}

export function TaskListCollection({
  viewPanelId,
  viewMode,
  isOverdueView,
  tasks,
  visible,
  paged,
  workPackages,
  selectedId,
  pendingIds,
  totalCount,
  safePage,
  totalPages,
  departmentName,
  buildRowMenuItems,
  onSelectTask,
  onMoveTask,
  onDeleteTask,
  onChangeView,
  onChangePage,
  selectedIds,
  onToggleTaskSelection,
  onToggleAllVisible,
  tableDensity = 'balanced',
}: TaskListCollectionProps): React.JSX.Element {
  return (
    <>
      <div id={viewPanelId} role="tabpanel">
        {viewMode === 'kanban' ? (
          <QTaskKanbanBoard
            tasks={visible}
            selectedId={selectedId}
            pendingIds={pendingIds}
            onSelectTask={(t) => onSelectTask(t.id)}
            onMoveTask={onMoveTask}
            resolveDepartmentName={departmentName}
            onDeleteTask={onDeleteTask}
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
                      onClick={() => onChangeView('all')}
                    />
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div tabIndex={0} role="region" aria-label="Bảng danh sách công việc" {...stylex.props(qtaskStyles.tableScroll)}>
              <Table density={tableDensity} dividers="rows" hasHover>
                <TableHeader>
                  <TableRow isHeaderRow>
                    <TableHeaderCell aria-label="Chọn công việc">
                      <CheckboxInput
                        size="sm"
                        label="Chọn tất cả công việc trong trang"
                        isLabelHidden
                        value={paged.length > 0 && paged.every((task) => selectedIds.has(task.id))}
                        onChange={() => onToggleAllVisible(paged.map((task) => task.id))}
                      />
                    </TableHeaderCell>
                    <TableHeaderCell>Mã</TableHeaderCell>
                    <TableHeaderCell>Công việc</TableHeaderCell>
                    <TableHeaderCell>Dự án / Gói thầu</TableHeaderCell>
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
                    const isSelected = selectedId === task.id;
                    return (
                      <TableRow
                        key={task.id}
                        xstyle={
                          isSelected
                            ? [qtaskStyles.clickableTableRow, qtaskStyles.selectedTableRow]
                            : [qtaskStyles.clickableTableRow]
                        }
                        data-selected={isSelected ? 'true' : undefined}
                        onClick={() => onSelectTask(task.id)}
                      >
                        <TableCell>
                          <span onClick={(event) => event.stopPropagation()}>
                            <CheckboxInput
                              size="sm"
                              label={`Chọn ${task.title}`}
                              isLabelHidden
                              value={selectedIds.has(task.id)}
                              isDisabled={pendingIds.has(task.id)}
                              onChange={() => onToggleTaskSelection(task.id)}
                            />
                          </span>
                        </TableCell>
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
                                <span>
                                  {parentTask ? `Việc con · ${parentTask.code}` : 'Việc con'}
                                </span>
                              </span>
                            ) : null}
                            <button
                              type="button"
                              {...stylex.props(qtaskStyles.tableTitleBtn)}
                              aria-current={isSelected ? 'true' : undefined}
                              onClick={(event) => {
                                event.stopPropagation();
                                onSelectTask(task.id);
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
                          <VStack gap={0.5}>
                            <Text size="sm">
                              {task.project ??
                                workPackage?.project?.name ??
                                departmentName(task.departmentId, task.departmentName)}
                            </Text>
                            {workPackage ? (
                              <Text type="supporting" color="secondary">
                                {workPackage.name}
                              </Text>
                            ) : null}
                          </VStack>
                        </TableCell>
                        <TableCell>
                          <HStack gap={2} vAlign="center">
                            <Avatar name={task.assigneeName} size="sm" tooltip={false} />
                            <Text size="sm">{task.assigneeName}</Text>
                          </HStack>
                        </TableCell>
                        <TableCell>
                          <Text
                            size="sm"
                            color={taskOverdue ? undefined : 'secondary'}
                            hasTabularNumbers
                            xstyle={taskOverdue ? qtaskStyles.dueDateOverdue : undefined}
                          >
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
              const isSelected = selectedId === task.id;
              return (
                <Card
                  key={task.id}
                  padding={4}
                  xstyle={[
                    qtaskStyles.taskCard,
                    isSelected && qtaskStyles.taskCardSelected,
                    index >= 4 && qtaskStyles.taskCardDeferred,
                  ]}
                  onClick={() => onSelectTask(task.id)}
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
                          onSelectTask(task.id);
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
                onClick={() => onChangePage(Math.max(1, safePage - 1))}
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
              onClick={() => onChangePage(Math.min(totalPages, safePage + 1))}
            />
          </HStack>
        ) : null}
      </div>
    </>
  );
}
