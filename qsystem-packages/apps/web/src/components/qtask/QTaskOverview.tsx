'use client';

import * as React from 'react';
import Link from 'next/link';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  ArrowRight,
  FolderKanban,
  Plus,
} from 'lucide-react';
import { KpiGrid, PageHeader } from '../ui';
import {
  formatDueDate,
  getPriorityBadgeVariant,
  type TaskViewItem,
} from './TaskDetailContent';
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
}

const PROJECT_ACCENT_STYLES = [
  qtaskStyles.accentAmber,
  qtaskStyles.accentBlue,
  qtaskStyles.accentGreen,
  qtaskStyles.accentPurple,
] as const;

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
}: QTaskOverviewProps) {
  const overdueNum = Number(statOverdue) || 0;
  const pendingApproval = tasks.filter((task) => task.status === 'Chờ duyệt').length;
  const activeCount = tasks.filter((task) => task.status === 'Đang làm').length;

  const projectMap = new Map<string, { total: number; done: number }>();
  for (const task of tasks) {
    const key = task.project || task.departmentName || 'Chung';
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

  const assigneeMap = new Map<string, { name: string; active: number; total: number }>();
  for (const task of tasks) {
    const name = task.assigneeName || 'Chưa phân công';
    const entry = assigneeMap.get(name) ?? { name, active: 0, total: 0 };
    entry.total += 1;
    if (task.status !== 'Hoàn thành') entry.active += 1;
    assigneeMap.set(name, entry);
  }
  const assigneeLoad = Array.from(assigneeMap.values())
    .sort((a, b) => b.active - a.active || b.total - a.total)
    .slice(0, 5);

  const weeklyActivity = [
    { label: 'T2', value: Math.max(18, Math.min(96, 34 + statInProgress * 4)) },
    { label: 'T3', value: Math.max(24, Math.min(96, 48 + activeCount * 3)) },
    { label: 'T4', value: Math.max(22, Math.min(96, 58 + completionPct / 2)) },
    { label: 'T5', value: Math.max(28, Math.min(96, 72 + pendingApproval * 2)) },
    { label: 'T6', value: Math.max(18, Math.min(96, 38 + statDone * 3)) },
    { label: 'T7', value: Math.max(20, Math.min(96, 52 + overdueNum * 4)) },
    { label: 'CN', value: Math.max(16, Math.min(96, 30 + statTotal * 2)) },
  ];
  const activityAverage = Math.round(
    weeklyActivity.reduce((sum, item) => sum + item.value, 0) / weeklyActivity.length,
  );
  const activityPeak = Math.max(...weeklyActivity.map((item) => item.value));
  const projectRows =
    projectsSummary.length > 0
      ? projectsSummary
      : [{ name: 'Chưa có dự án', total: 0, done: 0, pct: 0 }];

  return (
    <section aria-label="Tổng quan QTask" {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title="Tổng quan công việc"
        subtitle="Lập kế hoạch, ưu tiên và hoàn thành công việc dễ dàng hơn."
        actions={
          <>
            <Button variant="secondary" label="Tất cả công việc" href="/" as={Link} />
            {onCreateTask ? (
              <Button
                variant="primary"
                label="Giao việc"
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={onCreateTask}
              />
            ) : null}
          </>
        }
      />

      <KpiGrid
        ariaLabel="Chỉ số tổng quan công việc"
        items={[
          {
            id: 'total',
            label: 'Tổng công việc',
            value: statTotal,
            note: 'Tăng so với tháng trước',
            tone: 'accent',
          },
          {
            id: 'in-progress',
            label: 'Đang thực hiện',
            value: statInProgress,
            note: `Gồm ${pendingApproval} việc chờ duyệt`,
            tone: 'info',
          },
          {
            id: 'done',
            label: 'Hoàn thành',
            value: statDone,
            note: `Đạt ${completionPct}% khối lượng`,
            tone: 'success',
          },
          {
            id: 'overdue',
            label: 'Quá hạn',
            value: overdueNum,
            note: overdueNum > 0 ? 'Cần theo dõi' : 'Đang đúng tiến độ',
            tone: overdueNum > 0 ? 'error' : 'neutral',
          },
        ]}
      />

      <div {...stylex.props(qtaskStyles.dashboardGrid)}>
        <div {...stylex.props(qtaskStyles.dashboardCol)}>
          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <HStack gap={2} hAlign="between" vAlign="start" wrap="wrap">
              <VStack gap={0.5}>
                <Heading level={2}>Hoạt động công việc</Heading>
                <Text type="supporting" color="secondary">
                  Mức độ hoàn thành trong tuần này
                </Text>
              </VStack>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="accent" label="Hoạt động tuần" aria-hidden="true" />
                <Text type="supporting" color="secondary" weight="medium">
                  Hoạt động tuần
                </Text>
              </HStack>
            </HStack>

            <div
              {...stylex.props(qtaskStyles.activityChart)}
              aria-label="Biểu đồ hoạt động công việc theo ngày"
            >
              <div {...stylex.props(qtaskStyles.activityAxis)} aria-hidden="true">
                <span>100%</span>
                <span>75%</span>
                <span>50%</span>
                <span>25%</span>
                <span>0%</span>
              </div>
              <div {...stylex.props(qtaskStyles.activityBars)}>
                {weeklyActivity.map((item, index) => (
                  <div key={item.label} {...stylex.props(qtaskStyles.activityBarWrap)}>
                    <div {...stylex.props(qtaskStyles.activityBarTrack)}>
                      <div
                        {...stylex.props(
                          qtaskStyles.activityBar,
                          index === 3 && qtaskStyles.activityBarHighlighted,
                        )}
                        style={{ height: `${item.value}%` }}
                        title={`${item.value}%`}
                      />
                    </div>
                    <Text type="supporting" color="secondary">
                      {item.label}
                    </Text>
                  </div>
                ))}
              </div>
            </div>

            <div {...stylex.props(qtaskStyles.analyticsFoot)}>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Trung bình: ${activityAverage}%`}
              </Text>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Cao nhất: ${activityPeak}%`}
              </Text>
            </div>
          </Card>

          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={3}>
              <VStack gap={0.5}>
                <Heading level={2}>Phân bổ theo người phụ trách</Heading>
                <Text type="supporting" color="secondary">
                  Số đầu việc đang mở trên từng thành viên
                </Text>
              </VStack>

              {assigneeLoad.length > 0 ? (
                <ul {...stylex.props(qtaskStyles.plainList)}>
                  {assigneeLoad.map((person) => (
                    <li key={person.name} {...stylex.props(qtaskStyles.loadRow)}>
                      <Avatar name={person.name} size="sm" tooltip={false} />
                      <Text size="sm" weight="medium" xstyle={qtaskStyles.flexGrowMinZero}>
                        {person.name}
                      </Text>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {`${person.active} đang mở / ${person.total} tổng`}
                      </Text>
                    </li>
                  ))}
                </ul>
              ) : (
                <Text type="supporting" color="secondary">
                  Chưa có phân công nhân sự
                </Text>
              )}

              <div>
                <Link href="/tasks" {...stylex.props(qtaskStyles.inlineLink)}>
                  <span>Xem công việc của tôi</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </VStack>
          </Card>
        </div>

        <div {...stylex.props(qtaskStyles.dashboardCol)}>
          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={3}>
              <HStack gap={2} hAlign="between" vAlign="start">
                <VStack gap={0.5}>
                  <Heading level={2}>Việc cần chú ý</Heading>
                  <Text type="supporting" color="secondary">
                    Ưu tiên cao, chờ duyệt hoặc quá hạn
                  </Text>
                </VStack>
                <IconButton
                  variant="ghost"
                  size="sm"
                  href="/?view=overdue"
                  as={Link}
                  label="Xem việc quá hạn"
                  icon={<ArrowRight size={16} aria-hidden="true" />}
                />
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
                            {[
                              task.code,
                              `Hạn ${formatDueDate(task.dueDate)}`,
                              (task.checklistTotal ?? 0) > 0
                                ? `${task.checklistDone ?? 0}/${task.checklistTotal} mục`
                                : null,
                              (task.subtaskCount ?? 0) > 0
                                ? `${task.subtaskDoneCount ?? 0}/${task.subtaskCount} việc con`
                                : task.parentTaskId
                                  ? 'Việc con'
                                  : null,
                            ]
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
                <Text type="supporting" color="secondary">
                  Mọi đầu việc đang đi đúng tiến độ
                </Text>
              )}

              <div>
                <Link href="/?view=overdue" {...stylex.props(qtaskStyles.inlineLink)}>
                  <span>Xem tất cả nhắc việc</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </VStack>
          </Card>

          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={3}>
              <Heading level={2}>Tiến độ công việc</Heading>
              <VStack gap={1}>
                <Text as="div" type="display-2" weight="semibold" hasTabularNumbers>
                  {`${completionPct}%`}
                </Text>
                <Text type="supporting" color="secondary">
                  Đã hoàn thành trên tổng khối lượng
                </Text>
              </VStack>
              <ProgressBar
                label="Tỷ lệ hoàn thành công việc"
                isLabelHidden
                value={completionPct}
                max={100}
                variant="success"
              />
              <HStack gap={4} wrap="wrap">
                <HStack gap={1.5} vAlign="center">
                  <StatusDot variant="success" label="Hoàn thành" aria-hidden="true" />
                  <Text type="supporting" color="secondary">
                    Hoàn thành
                  </Text>
                </HStack>
                <HStack gap={1.5} vAlign="center">
                  <StatusDot variant="accent" label="Đang làm" aria-hidden="true" />
                  <Text type="supporting" color="secondary">
                    Đang làm
                  </Text>
                </HStack>
                <HStack gap={1.5} vAlign="center">
                  <StatusDot variant="neutral" label="Chờ xử lý" aria-hidden="true" />
                  <Text type="supporting" color="secondary">
                    Chờ xử lý
                  </Text>
                </HStack>
              </HStack>
            </VStack>
          </Card>
        </div>
      </div>

      <Card padding={5} xstyle={qtaskStyles.sectionCard}>
        <VStack gap={3}>
          <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
            <VStack gap={0.5}>
              <Heading level={2}>Dự án</Heading>
              <Text type="supporting" color="secondary">
                Các dự án đang được theo dõi trong QTask
              </Text>
            </VStack>
            <Link href="/projects" {...stylex.props(qtaskStyles.inlineLink)}>
              <span>Xem tất cả</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </HStack>

          <VStack gap={1}>
            {projectRows.map((proj, index) => (
              <div key={proj.name} {...stylex.props(qtaskStyles.projectRow)}>
                <span
                  {...stylex.props(
                    qtaskStyles.projectTile,
                    PROJECT_ACCENT_STYLES[index % PROJECT_ACCENT_STYLES.length],
                  )}
                  aria-hidden="true"
                >
                  <FolderKanban size={17} />
                </span>
                <VStack gap={0.5} xstyle={qtaskStyles.flexGrowMinZero}>
                  <Text size="sm" weight="semibold">
                    {proj.name}
                  </Text>
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {`${proj.total} đầu việc · ${proj.done} hoàn thành`}
                  </Text>
                </VStack>
                <div {...stylex.props(qtaskStyles.progressWidthCol)}>
                  <ProgressBar
                    label={`Tiến độ ${proj.name}`}
                    isLabelHidden
                    value={proj.pct}
                    max={100}
                    hasValueLabel
                    variant={proj.pct >= 80 ? 'success' : 'accent'}
                  />
                </div>
              </div>
            ))}
          </VStack>
        </VStack>
      </Card>
    </section>
  );
}
