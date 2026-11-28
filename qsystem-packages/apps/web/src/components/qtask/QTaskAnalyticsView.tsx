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
import { EmptyState, ErrorState, KpiGrid, PageHeader, WorkspaceSkeleton } from '../ui';
import { qtaskStyles } from './qtask.styles';

interface AnalyticsOverview {
  total: number;
  byStatus: Record<string, number>;
  completionRate: number;
  completedThisMonth: number;
  completedLastMonth: number;
  overdue: number;
  monthly: { month: string; tasks: number }[];
  workload: { name: string; active: number; total: number }[];
}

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
  const inProgressCount =
    (data?.byStatus?.['Đang làm'] ?? 0) + (data?.byStatus?.['Chờ duyệt'] ?? 0);
  const todoCount = Math.max(0, totalTasks - inProgressCount - doneCount);

  const hasVerifiedDelta =
    Boolean(data) && (data!.completedThisMonth > 0 || data!.completedLastMonth > 0);
  const doneDelta = data ? data.completedThisMonth - data.completedLastMonth : 0;
  const trendUp = doneDelta >= 0;

  const statusBreakdown = [
    { label: 'Cần làm', count: todoCount, variant: 'accent' as const },
    { label: 'Đang thực hiện', count: inProgressCount, variant: 'warning' as const },
    { label: 'Hoàn thành', count: doneCount, variant: 'success' as const },
  ];

  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const doneRatio = totalTasks > 0 ? Math.min(1, totalTasks > 0 ? 1 : 0) : 0;

  return (
    <section aria-label="Phân tích hiệu suất QTask" {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title="Phân tích hiệu suất"
        subtitle="Tổng hợp tiến độ và phân bổ công việc trong QTask."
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
                label: 'Công việc hoàn thành',
                value: data?.completedThisMonth ?? 0,
                delta: hasVerifiedDelta
                  ? `${doneDelta >= 0 ? '+' : ''}${doneDelta} vs tháng trước`
                  : undefined,
                note: `${data?.completionRate ?? 0}% tổng công việc`,
                icon: <CheckSquare size={16} strokeWidth={1.6} />,
                tone: hasVerifiedDelta ? (trendUp ? 'success' : 'warning') : 'success',
              },
              {
                id: 'total-tasks',
                label: 'Tổng công việc',
                value: totalTasks,
                note: 'Công việc đang theo dõi',
                icon: <ListTodo size={16} strokeWidth={1.6} />,
                tone: 'accent',
              },
              {
                id: 'active-members',
                label: 'Thành viên có việc',
                value: workload.length,
                note: 'Có công việc được giao',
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
                    Dữ liệu hoàn thành xác thực trong 6 tháng gần nhất
                  </Text>
                </VStack>

                {monthly.length > 0 ? (
                  <VStack gap={3}>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(${monthly.length}, minmax(0, 1fr))`,
                        alignItems: 'end',
                        gap: 12,
                        height: 168,
                        paddingTop: 12,
                        borderBottom: '1px solid var(--color-border)',
                      }}
                    >
                      {monthly.map((item) => {
                        const heightPct =
                          item.tasks > 0 ? Math.max(12, Math.round((item.tasks / maxValue) * 100)) : 3;
                        return (
                          <div
                            key={item.month}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'flex-end',
                              height: '100%',
                              gap: 8,
                            }}
                          >
                            {item.tasks > 0 ? (
                              <Text type="supporting" color="secondary" hasTabularNumbers>
                                {item.tasks}
                              </Text>
                            ) : null}
                            <div
                              style={{
                                width: '100%',
                                maxWidth: 36,
                                height: `${heightPct}%`,
                                minHeight: 4,
                                borderRadius: '4px 4px 0 0',
                                background:
                                  item.tasks > 0 ? 'var(--color-accent)' : 'var(--color-border-emphasized)',
                              }}
                              title={`${item.month}: ${item.tasks} công việc`}
                            />
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {item.month}
                            </Text>
                          </div>
                        );
                      })}
                    </div>
                    {totalCompletedInPeriod === 0 ? (
                      <Text type="supporting" color="secondary">
                        Không có công việc hoàn thành trong kỳ.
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
                    Tình trạng các đầu việc hiện có
                  </Text>
                </VStack>

                {totalTasks > 0 ? (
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
                        <circle
                          cx="60"
                          cy="60"
                          r={radius}
                          fill="none"
                          stroke="var(--color-accent)"
                          strokeWidth="12"
                          strokeLinecap="round"
                          strokeDasharray={`${doneRatio * circumference} ${circumference}`}
                        />
                      </svg>
                      <div className="sapphire-donut-center">
                        <Text as="span" type="large" weight="bold" hasTabularNumbers>
                          {totalTasks}
                        </Text>
                        <Text as="span" type="supporting" color="secondary">
                          Công việc
                        </Text>
                      </div>
                    </div>

                    <div className="sapphire-donut-legend">
                      {statusBreakdown.map((item) => (
                        <VStack key={item.label} gap={1.5}>
                          <HStack gap={2} hAlign="between" vAlign="center">
                            <Text size="sm" color="secondary">
                              {item.label}
                            </Text>
                            <Text size="sm" weight="semibold" hasTabularNumbers>
                              {item.count}
                            </Text>
                          </HStack>
                          <ProgressBar
                            label={`${item.label}: ${item.count}`}
                            isLabelHidden
                            value={Math.round((item.count / Math.max(1, totalTasks)) * 100)}
                            max={100}
                            variant={item.variant}
                          />
                        </VStack>
                      ))}
                    </div>
                  </div>
                ) : (
                  <EmptyState inline title="Chưa có đầu việc nào" />
                )}
              </VStack>
            </Card>
          </div>

          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={3}>
              <Heading level={2}>Tải công việc theo thành viên</Heading>
              {workload.length > 0 ? (
                <VStack gap={3}>
                  {workload.map((member) => (
                    <VStack key={member.name} gap={1.5}>
                      <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                        <HStack gap={2} vAlign="center">
                          <Avatar name={member.name} size="sm" tooltip={false} />
                          <VStack gap={0.5}>
                            <Text size="sm" weight="semibold">
                              {member.name}
                            </Text>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {`${member.total} công việc được phân công`}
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
                  ))}
                </VStack>
              ) : (
                <EmptyState inline title="Chưa có phân công nhân sự" />
              )}
            </VStack>
          </Card>
        </>
      )}
    </section>
  );
}
