'use client';

import * as React from 'react';
import Link from 'next/link';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Flag,
  GitBranch,
  ListTodo,
  Plus,
} from 'lucide-react';
import type { TaskOverviewAnalytics } from '../../features/task/types/task-workspace.types';
import { EmptyState, KpiGrid, PageHeader } from '../ui';
import {
  formatDueDate,
  getPriorityBadgeVariant,
  type TaskViewItem,
} from './TaskDetailContent';
import {
  OverviewMiniCalendar,
  OverviewPriorityDonut,
  OverviewSplineChart,
} from './QTaskOverviewWidgets';
import { qtaskStyles } from './qtask.styles';

export interface QTaskOverviewProps {
  tasks: TaskViewItem[];
  statTotal: number;
  statInProgress: number;
  statDone: number;
  statOverdue: string;
  completionPct: number;
  analyticsOverview?: TaskOverviewAnalytics | null;
  currentUserId?: string;
  currentUserName?: string;
  onCreateTask?: () => void;
  onSelectTask: (task: TaskViewItem) => void;
  onToggleComplete?: (task: TaskViewItem, completed: boolean) => void;
  pendingIds?: ReadonlySet<string>;
  isOverdue: (task: TaskViewItem) => boolean;
  role?: string;
  departmentName?: string | null;
  departmentType?: string | null;
  permissions?: readonly string[];
}

type StatusTab = 'all' | 'Cần làm' | 'Đang làm' | 'Chờ duyệt' | 'Hoàn thành';
type ScopeMode = 'mine' | 'all';
type PriorityFilter = 'all' | 'Ưu tiên cao' | 'Trung bình' | 'Thấp';
type SortMode = 'dueDate' | 'priority' | 'status';

const PROJECT_BADGE_TONES: ReadonlyArray<BadgeVariant> = [
  'blue',
  'green',
  'purple',
  'orange',
  'neutral',
];

function projectBadgeVariant(name: string): BadgeVariant {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return PROJECT_BADGE_TONES[hash % PROJECT_BADGE_TONES.length];
}

function shortPriorityLabel(priority?: TaskViewItem['priority']): string {
  if (priority === 'Ưu tiên cao') return 'Cao';
  if (priority === 'Thấp') return 'Thấp';
  return 'Trung bình';
}

function priorityRank(priority?: TaskViewItem['priority']): number {
  if (priority === 'Ưu tiên cao') return 0;
  if (priority === 'Thấp') return 2;
  return 1;
}

function statusRank(status: TaskViewItem['status']): number {
  if (status === 'Chờ duyệt') return 0;
  if (status === 'Đang làm') return 1;
  if (status === 'Cần làm') return 2;
  return 3;
}

export function QTaskOverview({
  tasks,
  statTotal,
  statInProgress,
  statDone,
  statOverdue,
  completionPct,
  analyticsOverview,
  currentUserId,
  currentUserName,
  onCreateTask,
  onSelectTask,
  onToggleComplete,
  pendingIds,
  isOverdue,
  role,
}: QTaskOverviewProps) {
  const isManagerial = role === 'DIRECTOR' || role === 'MANAGER';
  const matchesCurrentUser = React.useCallback(
    (task: TaskViewItem) => {
      if (currentUserId && task.assigneeId) return task.assigneeId === currentUserId;
      if (currentUserName && task.assigneeName) return task.assigneeName === currentUserName;
      return false;
    },
    [currentUserId, currentUserName],
  );

  const myTasksCount = React.useMemo(
    () => (currentUserId || currentUserName ? tasks.filter(matchesCurrentUser).length : 0),
    [tasks, currentUserId, currentUserName, matchesCurrentUser],
  );

  const [scopeMode, setScopeMode] = React.useState<ScopeMode>('all');
  const [statusTab, setStatusTab] = React.useState<StatusTab>('all');
  const [priorityFilter, setPriorityFilter] = React.useState<PriorityFilter>('all');
  const [sortMode, setSortMode] = React.useState<SortMode>('dueDate');
  const [selectedDate, setSelectedDate] = React.useState<string | null>(null);

  const overdueNum = Number(statOverdue) || 0;
  const pendingApproval =
    analyticsOverview?.byStatus['Chờ duyệt'] ??
    tasks.filter((t) => t.status === 'Chờ duyệt').length;
  const blockedCount =
    analyticsOverview?.blockedCount ??
    tasks.filter((t) => t.status !== 'Hoàn thành' && (t.blockedByCount ?? 0) > 0).length;

  const dueDateSet = React.useMemo(() => {
    const set = new Set<string>(analyticsOverview?.dueDates ?? []);
    for (const task of tasks) {
      if (task.dueDate) set.add(task.dueDate);
    }
    return set;
  }, [tasks, analyticsOverview?.dueDates]);

  const scopedTasks = React.useMemo(() => {
    if (scopeMode === 'mine' && (currentUserId || currentUserName)) {
      return tasks.filter(matchesCurrentUser);
    }
    return tasks;
  }, [tasks, scopeMode, currentUserId, currentUserName, matchesCurrentUser]);

  const filteredTasks = React.useMemo(() => {
    return scopedTasks
      .filter((task) => {
        if (statusTab !== 'all' && task.status !== statusTab) {
          return false;
        }
        if (priorityFilter !== 'all') {
          const normalized = task.priority ?? 'Trung bình';
          if (normalized !== priorityFilter) return false;
        }
        if (selectedDate && task.dueDate !== selectedDate) {
          return false;
        }
        return true;
      })
      .toSorted((a, b) => {
        if (sortMode === 'priority') {
          const diff = priorityRank(a.priority) - priorityRank(b.priority);
          if (diff !== 0) return diff;
          return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
        }
        if (sortMode === 'status') {
          const diff = statusRank(a.status) - statusRank(b.status);
          if (diff !== 0) return diff;
          return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
        }
        const aDone = a.status === 'Hoàn thành' ? 1 : 0;
        const bDone = b.status === 'Hoàn thành' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
      });
  }, [scopedTasks, statusTab, priorityFilter, sortMode, selectedDate]);

  const visibleTasks = filteredTasks.slice(0, 6);

  const upcomingTasks = React.useMemo(() => {
    return tasks
      .filter((t) => t.status !== 'Hoàn thành')
      .toSorted((a, b) => {
        const aOver = isOverdue(a) ? 0 : 1;
        const bOver = isOverdue(b) ? 0 : 1;
        if (aOver !== bOver) return aOver - bOver;
        const aPending = a.status === 'Chờ duyệt' ? 0 : 1;
        const bPending = b.status === 'Chờ duyệt' ? 0 : 1;
        if (aPending !== bPending) return aPending - bPending;
        const dateDiff = (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
        if (dateDiff !== 0) return dateDiff;
        return priorityRank(a.priority) - priorityRank(b.priority);
      })
      .slice(0, 4);
  }, [tasks, isOverdue]);

  function buildTaskMenu(task: TaskViewItem): DropdownMenuOption[] {
    const isDone = task.status === 'Hoàn thành';
    return [
      {
        id: 'open',
        label: 'Xem chi tiết',
        onClick: () => onSelectTask(task),
      },
      ...(onToggleComplete
        ? [
            {
              id: 'toggle',
              label: isDone ? 'Mở lại công việc' : 'Đánh dấu hoàn thành',
              onClick: () => onToggleComplete(task, !isDone),
            },
          ]
        : []),
    ];
  }

  const showBottleneckStrip = isManagerial && (pendingApproval > 0 || blockedCount > 0);
  const canSwitchScope = Boolean(currentUserId || currentUserName) && (isManagerial || myTasksCount > 0);

  return (
    <section aria-label="Tổng quan QTask" {...stylex.props(qtaskStyles.page)}>
      <div {...stylex.props(qtaskStyles.overviewShell)}>
        {/* ── Main Column (Left) ──────────────────────────────────────────── */}
        <div {...stylex.props(qtaskStyles.overviewMain)}>
          <PageHeader
            title="Tổng quan công việc"
            actions={
              onCreateTask ? (
                <Button
                  variant="primary"
                  label="Giao việc"
                  icon={<Plus size={16} strokeWidth={1.6} aria-hidden="true" />}
                  onClick={onCreateTask}
                />
              ) : undefined
            }
          />

          <KpiGrid
            ariaLabel="Chỉ số tổng quan công việc"
            items={[
              {
                id: 'total',
                label: 'Tổng công việc',
                value: statTotal,
                note: statTotal > 0 ? 'Toàn phạm vi hiện tại' : 'Chưa có công việc',
                icon: <ListTodo size={14} strokeWidth={1.7} />,
                tone: 'accent',
              },
              {
                id: 'done',
                label: 'Hoàn thành',
                value: statDone,
                note: `Tỷ lệ ${completionPct}%`,
                icon: <CheckCircle2 size={14} strokeWidth={1.7} />,
                tone: 'success',
              },
              {
                id: 'in-progress',
                label: 'Đang thực hiện',
                value: statInProgress,
                note:
                  pendingApproval > 0
                    ? `${pendingApproval} việc chờ duyệt`
                    : 'Đang triển khai',
                icon: <Clock size={14} strokeWidth={1.7} />,
                tone: 'warning',
              },
              {
                id: 'overdue',
                label: 'Quá hạn',
                value: overdueNum,
                note: overdueNum > 0 ? 'Cần ưu tiên' : 'Đúng tiến độ',
                icon: <AlertTriangle size={14} strokeWidth={1.7} />,
                tone: overdueNum > 0 ? 'error' : 'neutral',
              },
            ]}
          />

          {showBottleneckStrip ? (
            <div role="region" aria-label="Tín hiệu điều hành cần xử lý" {...stylex.props(qtaskStyles.bottleneckStrip)}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <AlertTriangle size={15} strokeWidth={1.8} aria-hidden="true" />
                <Text size="sm" weight="medium" hasTabularNumbers>
                  {[
                    pendingApproval > 0 ? `${pendingApproval} việc đang chờ phê duyệt` : null,
                    blockedCount > 0 ? `${blockedCount} việc đang bị chặn phụ thuộc` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </HStack>
              <HStack gap={2} vAlign="center" wrap="wrap">
                {pendingApproval > 0 ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    label="Xem việc chờ duyệt"
                    onClick={() => {
                      setScopeMode('all');
                      setStatusTab('Chờ duyệt');
                    }}
                  />
                ) : null}
                {blockedCount > 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    as={Link}
                    href="/workflow"
                    icon={<GitBranch size={14} strokeWidth={1.6} aria-hidden="true" />}
                    label="Mở luồng công việc"
                  />
                ) : null}
              </HStack>
            </div>
          ) : null}

          {/* ── Tasks Card ───────────────────────────────────────────────── */}
          <Card padding={0} xstyle={qtaskStyles.sectionCard}>
            <div {...stylex.props(qtaskStyles.overviewCardHeader)}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Heading level={2}>
                  {scopeMode === 'mine' ? 'Công việc của tôi' : 'Công việc của tôi'}
                </Heading>
                {canSwitchScope ? (
                  <SegmentedControl
                    label="Phạm vi công việc"
                    size="sm"
                    value={scopeMode}
                    onChange={(val) => setScopeMode(val as ScopeMode)}
                  >
                    <SegmentedControlItem value="all" label="Toàn phạm vi" />
                    <SegmentedControlItem value="mine" label={`Của tôi (${myTasksCount})`} />
                  </SegmentedControl>
                ) : null}
                {selectedDate ? (
                  <span {...stylex.props(qtaskStyles.dateFilterChip)}>
                    <span>{`Ngày ${formatDueDate(selectedDate)}`}</span>
                    <button
                      type="button"
                      aria-label="Xóa lọc ngày"
                      onClick={() => setSelectedDate(null)}
                      {...stylex.props(qtaskStyles.dateFilterClearBtn)}
                    >
                      ×
                    </button>
                  </span>
                ) : null}
              </HStack>

              <div {...stylex.props(qtaskStyles.overviewControlsRow)}>
                <div {...stylex.props(qtaskStyles.overviewSelectorCompact)}>
                  <Selector
                    id="overview-priority-filter"
                    label="Lọc mức ưu tiên"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    value={priorityFilter}
                    onChange={(val) => setPriorityFilter((val as PriorityFilter) || 'all')}
                    options={[
                      { value: 'all', label: 'Lọc: Tất cả mức' },
                      { value: 'Ưu tiên cao', label: 'Ưu tiên cao' },
                      { value: 'Trung bình', label: 'Trung bình' },
                      { value: 'Thấp', label: 'Thấp' },
                    ]}
                  />
                </div>
                <div {...stylex.props(qtaskStyles.overviewSelectorCompact)}>
                  <Selector
                    id="overview-sort-mode"
                    label="Sắp xếp công việc"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    value={sortMode}
                    onChange={(val) => setSortMode((val as SortMode) || 'dueDate')}
                    options={[
                      { value: 'dueDate', label: 'Sắp xếp: Hạn chót' },
                      { value: 'priority', label: 'Sắp xếp: Ưu tiên' },
                      { value: 'status', label: 'Sắp xếp: Trạng thái' },
                    ]}
                  />
                </div>
              </div>
            </div>

            <div {...stylex.props(qtaskStyles.overviewTabsBar)}>
              <TabList
                value={statusTab}
                onChange={(val) => setStatusTab(val as StatusTab)}
                size="sm"
                role="tablist"
                aria-label="Lọc nhanh trạng thái công việc"
              >
                <Tab value="all" label="Tất cả" />
                <Tab value="Cần làm" label="Cần làm" />
                <Tab value="Đang làm" label="Đang làm" />
                <Tab
                  value="Chờ duyệt"
                  label="Chờ duyệt"
                  endContent={
                    pendingApproval > 0 ? (
                      <Badge variant="warning" label={String(pendingApproval)} />
                    ) : undefined
                  }
                />
                <Tab value="Hoàn thành" label="Hoàn thành" />
              </TabList>
            </div>

            {visibleTasks.length === 0 ? (
              <div {...stylex.props(qtaskStyles.emptyPad)}>
                <EmptyState
                  inline
                  icon={<CheckCircle2 size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title="Không có công việc phù hợp"
                  description={
                    selectedDate
                      ? 'Không có đầu việc đến hạn vào ngày đã chọn.'
                      : 'Thử thay đổi bộ lọc hoặc phạm vi hiển thị.'
                  }
                />
              </div>
            ) : (
              <ul {...stylex.props(qtaskStyles.overviewTaskList)}>
                {visibleTasks.map((task, idx) => {
                  const isDone = task.status === 'Hoàn thành';
                  const overdue = !isDone && isOverdue(task);
                  const projectLabel = task.project || task.departmentName || 'QSystem';
                  const busy = pendingIds?.has(task.id) ?? false;

                  return (
                    <li
                      key={task.id}
                      {...stylex.props(
                        qtaskStyles.overviewTaskRow,
                        idx === visibleTasks.length - 1 && qtaskStyles.overviewTaskRowLast,
                      )}
                    >
                      <CheckboxInput
                        size="sm"
                        label={`Hoàn thành ${task.code}`}
                        isLabelHidden
                        value={isDone}
                        isDisabled={!onToggleComplete || busy}
                        onChange={(checked) => onToggleComplete?.(task, checked)}
                      />

                      <button
                        type="button"
                        onClick={() => onSelectTask(task)}
                        {...stylex.props(
                          qtaskStyles.overviewTaskTitleBtn,
                          isDone && qtaskStyles.overviewTaskTitleDone,
                        )}
                      >
                        {task.title}
                      </button>

                      <span {...stylex.props(qtaskStyles.overviewHideMobile)}>
                        <Badge
                          variant={projectBadgeVariant(projectLabel)}
                          label={projectLabel}
                        />
                      </span>

                      <span
                        {...stylex.props(
                          qtaskStyles.overviewDueMeta,
                          qtaskStyles.overviewHideMobile,
                          overdue && qtaskStyles.overviewDueMetaOverdue,
                        )}
                      >
                        <CalendarDays size={13} strokeWidth={1.6} aria-hidden="true" />
                        <span>{formatDueDate(task.dueDate)}</span>
                      </span>

                      <Badge
                        variant={
                          overdue
                            ? 'error'
                            : task.status === 'Chờ duyệt'
                              ? 'warning'
                              : getPriorityBadgeVariant(task.priority)
                        }
                        label={
                          overdue
                            ? 'Quá hạn'
                            : task.status === 'Chờ duyệt'
                              ? 'Chờ duyệt'
                              : shortPriorityLabel(task.priority)
                        }
                      />

                      <MoreMenu
                        label={`Thao tác ${task.code}`}
                        size="sm"
                        variant="ghost"
                        placement="below"
                        alignment="end"
                        items={buildTaskMenu(task)}
                      />
                    </li>
                  );
                })}
              </ul>
            )}

            {filteredTasks.length > visibleTasks.length ? (
              <div {...stylex.props(qtaskStyles.overviewCardFooter)}>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {`Hiển thị ${visibleTasks.length} / ${filteredTasks.length} công việc`}
                </Text>
                <Link href="/" {...stylex.props(qtaskStyles.inlineLink)}>
                  <span>Xem tất cả</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            ) : null}
          </Card>

          {/* ── Bottom Analytics Row (Dual-Series Spline + Server-Authoritative Priority Donut) ── */}
          <div {...stylex.props(qtaskStyles.overviewChartsGrid)}>
            <OverviewSplineChart
              tasks={tasks}
              serverDailySeries={analyticsOverview?.dailySeries}
            />
            <OverviewPriorityDonut
              tasks={tasks}
              serverByPriority={analyticsOverview?.byPriority}
              serverTotal={analyticsOverview?.total}
            />
          </div>
        </div>

        {/* ── Right Utility Rail (Calendar + Progress + Upcoming) ─────────── */}
        <aside aria-label="Tiện ích nhanh công việc" {...stylex.props(qtaskStyles.overviewRail)}>
          <OverviewMiniCalendar
            taskDueDates={dueDateSet}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
          />

          <Card padding={4} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={3}>
              <Heading level={2}>Tiến độ</Heading>
              <VStack gap={2}>
                <HStack gap={2} hAlign="between" vAlign="center">
                  <Text size="sm" color="secondary">
                    Tiến độ tổng thể
                  </Text>
                  <Text size="lg" weight="bold" hasTabularNumbers>
                    {`${completionPct}%`}
                  </Text>
                </HStack>
                <ProgressBar
                  label={`Tiến độ tổng thể ${completionPct}%`}
                  isLabelHidden
                  value={completionPct}
                  max={100}
                  variant={completionPct >= 60 ? 'success' : 'accent'}
                />
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {`${statDone} / ${statTotal} công việc đã hoàn thành`}
                </Text>
              </VStack>
            </VStack>
          </Card>

          <Card padding={4} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={3}>
              <Heading level={2}>Việc cần chú ý</Heading>

              {upcomingTasks.length === 0 ? (
                <EmptyState
                  inline
                  icon={<CheckCircle2 size={18} strokeWidth={1.6} aria-hidden="true" />}
                  title="Không có việc sắp tới hạn"
                  description="Tất cả công việc đều đã hoàn thành."
                />
              ) : (
                <ul {...stylex.props(qtaskStyles.upcomingList)}>
                  {upcomingTasks.map((task) => {
                    const overdue = isOverdue(task);
                    const iconTone =
                      overdue || task.priority === 'Ưu tiên cao'
                        ? qtaskStyles.upcomingIconHigh
                        : task.priority === 'Thấp'
                          ? qtaskStyles.upcomingIconLow
                          : qtaskStyles.upcomingIconMedium;

                    return (
                      <li key={task.id}>
                        <a
                          href={`/?task=${encodeURIComponent(task.id)}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onSelectTask(task);
                          }}
                          {...stylex.props(qtaskStyles.upcomingItemLink)}
                        >
                          <span
                            {...stylex.props(qtaskStyles.upcomingIconBox, iconTone)}
                            aria-hidden="true"
                          >
                            {overdue ? (
                              <AlertTriangle size={15} strokeWidth={1.7} />
                            ) : task.priority === 'Ưu tiên cao' ? (
                              <Flag size={15} strokeWidth={1.7} />
                            ) : (
                              <CalendarClock size={15} strokeWidth={1.7} />
                            )}
                          </span>

                          <div {...stylex.props(qtaskStyles.upcomingCopy)}>
                            <Text size="sm" weight="semibold" xstyle={qtaskStyles.upcomingTitle}>
                              {task.title}
                            </Text>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {formatDueDate(task.dueDate)}
                            </Text>
                          </div>

                          <Badge
                            variant={overdue ? 'error' : getPriorityBadgeVariant(task.priority)}
                            label={overdue ? 'Quá hạn' : shortPriorityLabel(task.priority)}
                          />
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}

              <Link href="/" {...stylex.props(qtaskStyles.railFooterLink)}>
                <span>Xem tất cả công việc</span>
                <ArrowRight size={14} strokeWidth={1.7} aria-hidden="true" />
              </Link>
            </VStack>
          </Card>
        </aside>
      </div>
    </section>
  );
}
