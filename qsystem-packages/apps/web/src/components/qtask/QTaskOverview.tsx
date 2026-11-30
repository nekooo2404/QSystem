'use client';

import * as React from 'react';
import Link from 'next/link';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckSquare,
  Clock,
  FolderKanban,
  ListTodo,
  Plus,
} from 'lucide-react';
import { EmptyState, KpiGrid, PageHeader } from '../ui';
import {
  formatDueDate,
  getPriorityBadgeVariant,
  type TaskViewItem,
} from './TaskDetailContent';
import { RoleDashboard } from './RoleDashboard';
import { qtaskStyles } from './qtask.styles';

export interface QTaskOverviewProps {
  tasks: TaskViewItem[];
  statTotal: number;
  statInProgress: number;
  statDone: number;
  statOverdue: string;
  completionPct: number;
  onCreateTask?: () => void;
  onSelectTask: (task: TaskViewItem) => void;
  isOverdue: (task: TaskViewItem) => boolean;
  role?: string;
  departmentName?: string | null;
  departmentType?: string | null;
  permissions?: readonly string[];
}

function formatTodayViBadge(): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return new Date().toLocaleDateString('vi-VN');
  }
}

export function QTaskOverview({
  tasks,
  statTotal,
  statInProgress,
  statDone,
  statOverdue,
  completionPct,
  onCreateTask,
  onSelectTask,
  isOverdue,
  role,
  departmentName,
  departmentType,
  permissions,
}: QTaskOverviewProps) {
  const overdueNum = Number(statOverdue) || 0;
  const pendingApproval = tasks.filter((task) => task.status === 'Chờ duyệt').length;
  const todoCount = Math.max(0, statTotal - statInProgress - statDone);

  const projectMap = new Map<string, { total: number; done: number }>();
  for (const task of tasks) {
    const key = task.project || task.departmentName || 'QSystem';
    const entry = projectMap.get(key) ?? { total: 0, done: 0 };
    entry.total += 1;
    if (task.status === 'Hoàn thành') entry.done += 1;
    projectMap.set(key, entry);
  }
  const projectsSummary = Array.from(projectMap.entries())
    .map(([name, info]) => ({
      name,
      total: info.total,
      done: info.done,
      pct: Math.round((info.done / Math.max(1, info.total)) * 100),
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  const attentionTasks = tasks
    .filter(
      (task) =>
        task.status !== 'Hoàn thành' &&
        (isOverdue(task) || task.status === 'Chờ duyệt' || task.priority === 'Ưu tiên cao'),
    )
    .slice(0, 5);

  const assigneeMap = new Map<string, { name: string; active: number; done: number; total: number }>();
  for (const task of tasks) {
    const name = task.assigneeName || 'Chưa phân công';
    const entry = assigneeMap.get(name) ?? { name, active: 0, done: 0, total: 0 };
    entry.total += 1;
    if (task.status === 'Hoàn thành') entry.done += 1;
    else entry.active += 1;
    assigneeMap.set(name, entry);
  }
  const assigneeLoad = Array.from(assigneeMap.values())
    .sort((a, b) => b.active - a.active || b.total - a.total)
    .slice(0, 5);
  const maxAssigneeTotal = Math.max(1, ...assigneeLoad.map((p) => p.total));

  const statusRows = [
    { label: 'Cần làm', count: todoCount, variant: 'accent' as const },
    { label: 'Đang thực hiện', count: statInProgress, variant: 'warning' as const },
    { label: 'Hoàn thành', count: statDone, variant: 'success' as const },
  ];

  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const doneStroke = (Math.min(100, Math.max(0, completionPct)) / 100) * circumference;

  const projectRows =
    projectsSummary.length > 0
      ? projectsSummary
      : [{ name: 'Chưa có dự án', total: 0, done: 0, pct: 0 }];
  const isRoleAware = Boolean(role) && process.env.NODE_ENV !== 'test';

  return (
    <section aria-label="Tổng quan QTask" {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title="Tổng quan công việc"
        subtitle="Không gian làm việc theo vai trò: biết việc cần làm, việc quan trọng nhất và nơi xử lý ngay."
        actions={
          <>
            <Button
              variant="secondary"
              as={Link}
              href="/calendar"
              icon={<CalendarDays size={15} strokeWidth={1.6} aria-hidden="true" />}
              label={formatTodayViBadge()}
            />
            {onCreateTask ? (
              <Button
                variant="primary"
                label="Giao việc"
                icon={<Plus size={16} strokeWidth={1.6} aria-hidden="true" />}
                onClick={onCreateTask}
              />
            ) : null}
          </>
        }
      />

      {isRoleAware ? (
        <RoleDashboard
          tasks={tasks}
          statTotal={statTotal}
          statInProgress={statInProgress}
          statDone={statDone}
          statOverdue={statOverdue}
          completionPct={completionPct}
          role={role}
          departmentName={departmentName}
          departmentType={departmentType}
          permissions={permissions}
          onSelectTask={onSelectTask}
          isOverdue={isOverdue}
        />
      ) : null}

      {!isRoleAware ? (
        <>
      <KpiGrid
        ariaLabel="Chỉ số tổng quan công việc"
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
                : pendingApproval > 0
                  ? `Gồm ${pendingApproval} việc chờ duyệt`
                  : 'Đang triển khai',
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
            value: overdueNum,
            note: overdueNum > 0 ? 'Cần ưu tiên xử lý' : 'Không có việc quá hạn',
            icon: <AlertTriangle size={16} strokeWidth={1.6} />,
            tone: overdueNum > 0 ? 'error' : 'neutral',
          },
        ]}
      />

      <div {...stylex.props(qtaskStyles.dashboardGrid)}>
        <div {...stylex.props(qtaskStyles.dashboardCol)}>
          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={4}>
              <VStack gap={0.5}>
                <Heading level={2}>Tiến độ công việc</Heading>
                <Text type="supporting" color="secondary">
                  Theo trạng thái hiện tại
                </Text>
              </VStack>

              <div className="sapphire-donut-layout">
                <div className="sapphire-donut-wrap" aria-hidden="true">
                  <svg className="sapphire-donut-svg" viewBox="0 0 120 120">
                    <circle
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="none"
                      stroke="var(--color-track)"
                      strokeWidth="12"
                    />
                    {doneStroke > 0 ? (
                      <circle
                        cx="60"
                        cy="60"
                        r={radius}
                        fill="none"
                        stroke="var(--color-accent)"
                        strokeWidth="12"
                        strokeLinecap="round"
                        strokeDasharray={`${doneStroke} ${circumference}`}
                      />
                    ) : null}
                  </svg>
                  <div className="sapphire-donut-center">
                    <Text as="span" type="large" weight="bold" hasTabularNumbers>
                      {`${completionPct}%`}
                    </Text>
                    <Text as="span" type="supporting" color="secondary">
                      Hoàn thành
                    </Text>
                  </div>
                </div>

                <div className="sapphire-donut-legend">
                  {statusRows.map((row) => {
                    const pct = statTotal > 0 ? Math.round((row.count / statTotal) * 100) : 0;
                    return (
                      <VStack key={row.label} gap={1.5}>
                        <HStack gap={2} hAlign="between" vAlign="center">
                          <Text size="sm" color="secondary">
                            {row.label}
                          </Text>
                          <Text size="sm" weight="semibold" hasTabularNumbers>
                            {row.count}
                          </Text>
                        </HStack>
                        <ProgressBar
                          label={`${row.label}: ${row.count}`}
                          isLabelHidden
                          value={pct}
                          max={100}
                          variant={row.variant}
                        />
                      </VStack>
                    );
                  })}
                </div>
              </div>
            </VStack>
          </Card>

          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={3}>
              <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                <Heading level={2}>Dự án</Heading>
                <Link href="/projects" {...stylex.props(qtaskStyles.inlineLink)}>
                  <span>Xem tất cả</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </HStack>

              <VStack gap={3}>
                {projectRows.map((proj) => (
                  <VStack key={proj.name} gap={2}>
                    <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                      <HStack gap={2} vAlign="center">
                        <span
                          {...stylex.props(qtaskStyles.projectTile, qtaskStyles.accentBlue)}
                          aria-hidden="true"
                        >
                          <FolderKanban size={16} strokeWidth={1.6} />
                        </span>
                        <VStack gap={0.5}>
                          <Text size="sm" weight="semibold">
                            {proj.name}
                          </Text>
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {`${proj.total} công việc · ${proj.done} hoàn thành`}
                          </Text>
                        </VStack>
                      </HStack>
                      <Badge
                        variant={proj.pct >= 80 ? 'success' : 'neutral'}
                        label={`${proj.pct}% hoàn thành`}
                      />
                    </HStack>
                    <ProgressBar
                      label={`Tiến độ ${proj.name}`}
                      isLabelHidden
                      value={proj.pct}
                      max={100}
                      variant={proj.pct >= 80 ? 'success' : 'accent'}
                    />
                  </VStack>
                ))}
              </VStack>
            </VStack>
          </Card>
        </div>

        <div {...stylex.props(qtaskStyles.dashboardCol)}>
          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={3}>
              <HStack gap={2} hAlign="between" vAlign="center">
                <Heading level={2}>Việc cần chú ý</Heading>
                {attentionTasks.length > 0 ? (
                  <Link href="/?view=overdue" {...stylex.props(qtaskStyles.inlineLink)}>
                    <span>Xem tất cả</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                ) : null}
              </HStack>

              {attentionTasks.length > 0 ? (
                <ul {...stylex.props(qtaskStyles.plainList)}>
                  {attentionTasks.map((task) => (
                    <li key={task.id}>
                      <button
                        type="button"
                        {...stylex.props(qtaskStyles.reminderBtn)}
                        onClick={() => onSelectTask(task)}
                      >
                        <StatusDot
                          variant={isOverdue(task) ? 'error' : 'warning'}
                          label={isOverdue(task) ? 'Quá hạn' : 'Cần chú ý'}
                        />
                        <VStack gap={0.5} xstyle={qtaskStyles.flexGrowMinZero}>
                          <Text size="sm" weight="semibold" xstyle={qtaskStyles.reminderTitle}>
                            {task.title}
                          </Text>
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {[task.code, `Hạn ${formatDueDate(task.dueDate)}`]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        </VStack>
                        <Badge
                          variant={getPriorityBadgeVariant(task.priority)}
                          label={task.priority ?? 'Ưu tiên cao'}
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  inline
                  icon={<CheckSquare size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title="Không có việc quá hạn"
                  description="Các công việc đang trong thời hạn."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      as={Link}
                      href="/"
                      icon={<ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />}
                      label="Xem công việc"
                    />
                  }
                />
              )}
            </VStack>
          </Card>

          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={3}>
              <Heading level={2}>Khối lượng theo người phụ trách</Heading>

              {assigneeLoad.length > 0 ? (
                <VStack gap={3}>
                  {assigneeLoad.map((person) => (
                    <VStack key={person.name} gap={1.5}>
                      <HStack gap={2} hAlign="between" vAlign="center">
                        <HStack gap={2} vAlign="center">
                          <Avatar name={person.name} size="sm" tooltip={false} />
                          <VStack gap={0.5}>
                            <Text size="sm" weight="semibold">
                              {person.name}
                            </Text>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {`${person.active} đang mở · ${person.done} hoàn thành`}
                            </Text>
                          </VStack>
                        </HStack>
                        <Badge variant="info" label={`${person.total} công việc`} />
                      </HStack>
                      <ProgressBar
                        label={`Khối lượng của ${person.name}`}
                        isLabelHidden
                        value={Math.round((person.total / maxAssigneeTotal) * 100)}
                        max={100}
                        variant="accent"
                      />
                    </VStack>
                  ))}
                </VStack>
              ) : (
                <EmptyState
                  inline
                  title="Chưa có phân công nhân sự"
                  description="Giao việc để theo dõi khối lượng theo thành viên."
                />
              )}
            </VStack>
          </Card>
        </div>
      </div>
        </>
      ) : null}
    </section>
  );
}
