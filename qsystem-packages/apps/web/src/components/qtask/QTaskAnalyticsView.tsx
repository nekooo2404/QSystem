'use client';

import * as React from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { apiFetch } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader } from '../ui';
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

function getStatusDotVariant(label: string) {
  switch (label) {
    case 'Hoàn thành':
      return 'success' as const;
    case 'Chờ duyệt':
      return 'warning' as const;
    case 'Quá hạn':
      return 'error' as const;
    case 'Đang làm':
      return 'accent' as const;
    default:
      return 'neutral' as const;
  }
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

  if (loading) {
    return (
      <section aria-label="Phân tích hiệu suất QTask" {...stylex.props(qtaskStyles.page)}>
        <LoadingSkeleton rows={6} label="Đang tải dữ liệu phân tích hiệu suất" />
      </section>
    );
  }

  const monthly = data?.monthly ?? [];
  const maxValue = Math.max(1, ...monthly.map((item) => item.tasks));
  const statusEntries = data
    ? Object.entries(data.byStatus).filter(([, count]) => count > 0)
    : [];
  const workload = data?.workload ?? [];
  const trendUp = data ? data.completedThisMonth >= data.completedLastMonth : true;
  const doneDelta = data ? data.completedThisMonth - data.completedLastMonth : 0;

  if (loadError && !data) {
    return (
      <section aria-label="Phân tích hiệu suất QTask" {...stylex.props(qtaskStyles.page)}>
        <PageHeader
          title="Phân tích hiệu suất"
          subtitle="Đo lường tiến độ, hiệu suất và tải công việc của QTask."
        />
        <ErrorState
          title="Không tải được số liệu phân tích"
          description={`${loadError} Không thể tải số liệu phân tích lúc này.`}
          onRetry={() => {
            setLoading(true);
            setReloadTick((tick) => tick + 1);
          }}
        />
      </section>
    );
  }

  return (
    <section aria-label="Phân tích hiệu suất QTask" {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title="Phân tích hiệu suất"
        subtitle="Đo lường tiến độ, hiệu suất và tải công việc của QTask."
      />

      <KpiGrid
        ariaLabel="Chỉ số phân tích hiệu suất"
        items={[
          {
            id: 'completed-month',
            label: 'Công việc hoàn thành',
            value: data?.completedThisMonth ?? 0,
            delta: `${doneDelta >= 0 ? '+' : ''}${doneDelta} so với tháng trước`,
            tone: trendUp ? 'success' : 'warning',
          },
          {
            id: 'total-tasks',
            label: 'Tổng công việc',
            value: data?.total ?? 0,
            note: `${data?.completionRate ?? 0}% hoàn thành`,
            tone: 'info',
          },
          {
            id: 'active-members',
            label: 'Thành viên có việc',
            value: workload.length,
            note: 'Đang mở đầu việc',
          },
          {
            id: 'overdue',
            label: 'Quá hạn',
            value: data?.overdue ?? 0,
            note: data && data.overdue > 0 ? 'Cần theo dõi' : 'Đúng tiến độ',
            tone: data && data.overdue > 0 ? 'error' : 'success',
          },
        ]}
      />

      <div {...stylex.props(qtaskStyles.analyticsGrid)}>
        <Card padding={5} xstyle={qtaskStyles.sectionCard}>
          <VStack gap={4}>
            <VStack gap={0.5}>
              <Heading level={2}>Hoàn thành theo tháng</Heading>
              <Text type="supporting" color="secondary">
                Số công việc hoàn thành theo từng tháng
              </Text>
            </VStack>

            {monthly.length > 0 ? (
              <VStack gap={3}>
                {monthly.map((item) => (
                  <ProgressBar
                    key={item.month}
                    label={item.month}
                    value={item.tasks}
                    max={maxValue}
                    hasValueLabel
                    formatValueLabel={(val) => `${val} công việc`}
                    variant="accent"
                  />
                ))}
              </VStack>
            ) : (
              <EmptyState title="Chưa có dữ liệu hoàn thành theo tháng" />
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

            {statusEntries.length > 0 ? (
              <VStack gap={2}>
                {statusEntries.map(([label, count]) => (
                  <div key={label} {...stylex.props(qtaskStyles.distributionRow)}>
                    <HStack gap={2} vAlign="center">
                      <StatusDot variant={getStatusDotVariant(label)} label={label} aria-hidden="true" />
                      <Text size="sm" weight="medium">
                        {label}
                      </Text>
                    </HStack>
                    <Text size="sm" weight="semibold" hasTabularNumbers>
                      {count}
                    </Text>
                  </div>
                ))}
              </VStack>
            ) : (
              <EmptyState title="Chưa có đầu việc nào" />
            )}
          </VStack>
        </Card>
      </div>

      {workload.length > 0 ? (
        <Card padding={5} xstyle={qtaskStyles.sectionCard}>
          <VStack gap={3}>
            <VStack gap={0.5}>
              <Heading level={2}>Tải công việc theo thành viên</Heading>
              <Text type="supporting" color="secondary">
                Số đầu việc đang mở trên tổng công việc được phân công
              </Text>
            </VStack>
            <ul {...stylex.props(qtaskStyles.plainList)}>
              {workload.map((member) => (
                <li key={member.name} {...stylex.props(qtaskStyles.loadRow)}>
                  <Avatar name={member.name} size="sm" tooltip={false} />
                  <Text size="sm" weight="medium" xstyle={qtaskStyles.flexGrowMinZero}>
                    {member.name}
                  </Text>
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {`${member.active} đang mở / ${member.total} tổng`}
                  </Text>
                </li>
              ))}
            </ul>
          </VStack>
        </Card>
      ) : null}
    </section>
  );
}
