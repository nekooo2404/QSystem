'use client';

import * as React from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  AlertTriangle,
  CalendarDays,
  CheckSquare,
  ListTodo,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import {
  AccurateDonutChart,
  EmptyState,
  ErrorState,
  KpiGrid,
  PageHeader,
  WorkspaceSkeleton,
} from '../ui';
import { qtaskStyles } from './qtask.styles';

interface AnalyticsOverview {
  total: number;
  byStatus: Record<string, number>;
  byPriority?: Record<string, number>;
  completionRate: number;
  completedThisMonth: number;
  completedLastMonth: number;
  overdue: number;
  monthly: { month: string; tasks: number }[];
  workload: { name: string; active: number; total: number }[];
}

const PRIORITY_ROWS = [
  { key: 'URGENT', label: 'Khẩn cấp', variant: 'error' as const },
  { key: 'HIGH', label: 'Ưu tiên cao', variant: 'warning' as const },
  { key: 'NORMAL', label: 'Trung bình', variant: 'accent' as const },
  { key: 'LOW', label: 'Thấp', variant: 'neutral' as const },
] as const;

export function QTaskAnalyticsView() {
  const [loading, setLoading] = React.useState(process.env.NODE_ENV !== 'test');
  const [data, setData] = React.useState<AnalyticsOverview | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    const skeletonTimer = window.setTimeout(() => setLoading(false), 240);
    apiFetch<AnalyticsOverview>('/api/org/analytics/overview', { useCache: reloadTick === 0 })
      .then((rows) => {
        if (!active) return;
        setData(rows);
        setLoadError(null);
      })
      .catch(() => {
        if (!active) return;
        setLoadError(humanizeApiError());
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      window.clearTimeout(skeletonTimer);
    };
  }, [reloadTick]);

  const monthly = data?.monthly ?? [];
  const maxValue = Math.max(1, ...monthly.map((item) => item.tasks));
  const totalCompletedInPeriod = monthly.reduce((acc, item) => acc + item.tasks, 0);
  const workload = data?.workload ?? [];
  const maxWorkload = Math.max(1, ...workload.map((w) => w.total));

  const totalTasks = data?.total ?? 0;
  const doneCount = data?.byStatus?.['Hoàn thành'] ?? 0;
  const inProgressCount = data?.byStatus?.['Đang làm'] ?? 0;
  const pendingApprovalCount = data?.byStatus?.['Chờ duyệt'] ?? 0;
  const todoCount = Math.max(
    0,
    data?.byStatus?.['Cần làm'] ?? totalTasks - inProgressCount - pendingApprovalCount - doneCount,
  );

  const hasVerifiedDelta =
    Boolean(data) && (data!.completedThisMonth > 0 || data!.completedLastMonth > 0);
  const doneDelta = data ? data.completedThisMonth - data.completedLastMonth : 0;
  const trendUp = doneDelta >= 0;

  const statusSegments = [
    {
      id: 'done',
      label: 'Hoàn thành',
      count: doneCount,
      color: 'var(--color-icon-green)',
      barVariant: 'success' as const,
    },
    {
      id: 'in-progress',
      label: 'Đang làm',
      count: inProgressCount,
      color: 'var(--color-accent)',
      barVariant: 'accent' as const,
    },
    {
      id: 'pending-approval',
      label: 'Chờ duyệt',
      count: pendingApprovalCount,
      color: 'var(--color-icon-yellow)',
      barVariant: 'warning' as const,
    },
    {
      id: 'todo',
      label: 'Cần làm',
      count: todoCount,
      color: 'var(--color-border-emphasized)',
      barVariant: 'neutral' as const,
    },
  ];

  const priorityTotal = data?.byPriority
    ? PRIORITY_ROWS.reduce((sum, row) => sum + (data.byPriority?.[row.key] ?? 0), 0)
    : 0;

  return (
    <section aria-label="Phân tích hiệu suất QTask" {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title="Phân tích hiệu suất"
        subtitle="Tổng hợp tiến độ và phân bổ công việc trong QTask theo số liệu thực tế."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<CalendarDays size={15} strokeWidth={1.6} aria-hidden="true" />}
            label="6 tháng gần nhất"
            onClick={() => setReloadTick((tick) => tick + 1)}
          />
        }
      />

      {loading ? (
        <WorkspaceSkeleton
          kpiCount={4}
          tableTitle="Phân tích công việc"
          tableColumns={['Chỉ số', 'Tháng', 'Trạng thái', 'Tải công việc']}
          rows={4}
          label="Đang tải dữ liệu phân tích hiệu suất"
        />
      ) : loadError && !data ? (
        <ErrorState
          title="Không tải được số liệu phân tích"
          description={`${loadError} Không thể tải số liệu phân tích lúc này.`}
          onRetry={() => {
            setLoading(true);
            setReloadTick((tick) => tick + 1);
          }}
        />
      ) : (
        <>
          <KpiGrid
            ariaLabel="Chỉ số phân tích hiệu suất"
            items={[
              {
                id: 'completed-month',
                label: 'Hoàn thành tháng này',
                value: data?.completedThisMonth ?? 0,
                delta: hasVerifiedDelta
                  ? `${doneDelta >= 0 ? '+' : ''}${doneDelta} so với tháng trước`
                  : undefined,
                note: `Tổng đã xong: ${doneCount}/${totalTasks} việc (${data?.completionRate ?? 0}%)`,
                icon: <CheckSquare size={16} strokeWidth={1.6} />,
                tone: hasVerifiedDelta ? (trendUp ? 'success' : 'warning') : 'success',
              },
              {
                id: 'total-tasks',
                label: 'Tổng công việc',
                value: totalTasks,
                note: `${pendingApprovalCount} việc đang chờ duyệt`,
                icon: <ListTodo size={16} strokeWidth={1.6} />,
                tone: 'accent',
              },
              {
                id: 'active-members',
                label: 'Thành viên có việc',
                value: workload.length,
                note: 'Có công việc được phân công',
                icon: <Users size={16} strokeWidth={1.6} />,
                tone: 'info',
              },
              {
                id: 'overdue',
                label: 'Quá hạn',
                value: data?.overdue ?? 0,
                note: data && data.overdue > 0 ? 'Cần ưu tiên xử lý' : 'Không có việc quá hạn',
                icon: <AlertTriangle size={16} strokeWidth={1.6} />,
                tone: data && data.overdue > 0 ? 'error' : 'neutral',
              },
            ]}
          />

          <div {...stylex.props(qtaskStyles.analyticsGrid)}>
            <Card padding={5} xstyle={qtaskStyles.sectionCard}>
              <VStack gap={4}>
                <VStack gap={0.5}>
                  <Heading level={2}>Hoàn thành theo tháng</Heading>
                  <Text type="supporting" color="secondary">
                    Số việc hoàn thành thực tế trong 6 tháng gần nhất
                  </Text>
                </VStack>

                {monthly.length > 0 ? (
                  <VStack gap={3}>
                    <div
                      {...stylex.props(qtaskStyles.barChartGrid)}
                      style={{
                        gridTemplateColumns: `repeat(${monthly.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {monthly.map((item) => {
                        const heightPct =
                          item.tasks > 0 ? Math.max(4, Math.round((item.tasks / maxValue) * 100)) : 0;
                        return (
                          <div key={item.month} {...stylex.props(qtaskStyles.barChartCol)}>
                            <div {...stylex.props(qtaskStyles.barChartValue)}>
                              <Text type="supporting" color="secondary" hasTabularNumbers>
                                {item.tasks}
                              </Text>
                            </div>
                            <div {...stylex.props(qtaskStyles.barChartTrack)}>
                              {item.tasks > 0 ? (
                                <div
                                  {...stylex.props(qtaskStyles.barChartFill)}
                                  style={{ height: `${heightPct}%` }}
                                  title={`${item.month}: ${item.tasks} công việc`}
                                />
                              ) : (
                                <div
                                  {...stylex.props(qtaskStyles.barChartFillZero)}
                                  title={`${item.month}: 0 công việc`}
                                />
                              )}
                            </div>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {item.month}
                            </Text>
                          </div>
                        );
                      })}
                    </div>
                    {totalCompletedInPeriod === 0 ? (
                      <Text type="supporting" color="secondary">
                        Chưa có công việc hoàn thành trong 6 tháng gần nhất.
                      </Text>
                    ) : null}
                  </VStack>
                ) : (
                  <EmptyState
                    inline
                    title="Chưa có dữ liệu hoàn thành theo tháng"
                    description="Số liệu sẽ hiển thị khi có công việc hoàn thành."
                  />
                )}
              </VStack>
            </Card>

            <Card padding={5} xstyle={qtaskStyles.sectionCard}>
              <VStack gap={4}>
                <VStack gap={0.5}>
                  <Heading level={2}>Phân bổ trạng thái</Heading>
                  <Text type="supporting" color="secondary">
                    Tỷ lệ chính xác theo 4 trạng thái công việc
                  </Text>
                </VStack>

                <AccurateDonutChart
                  segments={statusSegments}
                  centerValue={`${data?.completionRate ?? 0}%`}
                  centerLabel="Hoàn thành"
                  emptyTitle="Chưa có đầu việc nào"
                />
              </VStack>
            </Card>
          </div>

          <div {...stylex.props(qtaskStyles.analyticsGrid)}>
            <Card padding={5} xstyle={qtaskStyles.sectionCard}>
              <VStack gap={3}>
                <Heading level={2}>Tải công việc theo thành viên</Heading>
                {workload.length > 0 ? (
                  <VStack gap={3}>
                    {workload.map((member) => {
                      const doneMember = Math.max(0, member.total - member.active);
                      return (
                        <VStack key={member.name} gap={1.5}>
                          <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                            <HStack gap={2} vAlign="center">
                              <Avatar name={member.name} size="sm" tooltip={false} />
                              <VStack gap={0.5}>
                                <Text size="sm" weight="semibold">
                                  {member.name}
                                </Text>
                                <Text type="supporting" color="secondary" hasTabularNumbers>
                                  {`${member.total} việc (${doneMember} đã xong)`}
                                </Text>
                              </VStack>
                            </HStack>
                            <Badge variant="info" label={`${member.active} đang mở`} />
                          </HStack>
                          <ProgressBar
                            label={`Tải công việc ${member.name}`}
                            isLabelHidden
                            value={Math.round((member.total / maxWorkload) * 100)}
                            max={100}
                            variant="accent"
                          />
                        </VStack>
                      );
                    })}
                  </VStack>
                ) : (
                  <EmptyState inline title="Chưa có phân công nhân sự" />
                )}
              </VStack>
            </Card>

            <Card padding={5} xstyle={qtaskStyles.sectionCard}>
              <VStack gap={3}>
                <VStack gap={0.5}>
                  <Heading level={2}>Phân bổ mức độ ưu tiên</Heading>
                  <Text type="supporting" color="secondary">
                    Thống kê mức độ ưu tiên của toàn bộ công việc
                  </Text>
                </VStack>

                {priorityTotal > 0 ? (
                  <VStack gap={3}>
                    {PRIORITY_ROWS.map((row) => {
                      const count = data?.byPriority?.[row.key] ?? 0;
                      const pct = Math.round((count / priorityTotal) * 100);
                      return (
                        <VStack key={row.key} gap={1.5}>
                          <HStack gap={2} hAlign="between" vAlign="center">
                            <Text size="sm" color="secondary">
                              {row.label}
                            </Text>
                            <Text size="sm" weight="semibold" hasTabularNumbers>
                              {`${count} (${pct}%)`}
                            </Text>
                          </HStack>
                          <ProgressBar
                            label={`${row.label}: ${count} (${pct}%)`}
                            isLabelHidden
                            value={pct}
                            max={100}
                            variant={row.variant}
                          />
                        </VStack>
                      );
                    })}
                  </VStack>
                ) : (
                  <EmptyState inline title="Chưa có dữ liệu mức độ ưu tiên" />
                )}
              </VStack>
            </Card>
          </div>
        </>
      )}
    </section>
  );
}
