'use client';

import * as React from 'react';
import { Building2, Users } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { borderVars, colorVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui';
import {
  getHrmOrgChart,
  type HrmOrgChartDepartment,
  type HrmOrgChartNode,
} from '../../lib/adapters/hrm.adapter';
import { formatRole } from '../../lib/adapters/notifications.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

const orgChartStyles = stylex.create({
  section: {
    display: 'grid',
    gap: spacingVars['--spacing-4'],
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
    gap: spacingVars['--spacing-3'],
  },
  memberBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-2'],
    width: '100%',
    padding: `${spacingVars['--spacing-1-5']} ${spacingVars['--spacing-2']}`,
    borderRadius: radiusVars['--radius-element'],
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border'],
    backgroundColor: {
      default: 'transparent',
      ':hover': colorVars['--color-background-muted'],
    },
    color: colorVars['--color-text-primary'],
    textAlign: 'left',
    cursor: 'pointer',
  },
  memberLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: spacingVars['--spacing-2'],
    minWidth: 0,
  },
  memberMeta: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
  },
});

export interface HrmOrgChartProps {
  onSelectUser: (userId: string) => void;
}

export function HrmOrgChart({ onSelectUser }: HrmOrgChartProps) {
  const [departments, setDepartments] = React.useState<HrmOrgChartDepartment[]>([]);
  const [unassigned, setUnassigned] = React.useState<HrmOrgChartNode[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const loadChart = React.useCallback(() => {
    setLoading(true);
    setLoadError(null);
    void getHrmOrgChart()
      .then((res) => {
        setDepartments(res.departments);
        setUnassigned(res.unassigned);
      })
      .catch((err: unknown) => {
        setLoadError(
          humanizeApiError(
            err instanceof ApiError ? err.code : undefined,
            err instanceof ApiError ? err.status : undefined,
          ),
        );
      })
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    loadChart();
  }, [loadChart]);

  if (loading) {
    return <LoadingSkeleton rows={4} label="Đang tải sơ đồ tổ chức" />;
  }

  if (loadError) {
    return (
      <ErrorState
        title="Không tải được sơ đồ tổ chức"
        description={loadError}
        onRetry={loadChart}
      />
    );
  }

  if (departments.length === 0 && unassigned.length === 0) {
    return <EmptyState title="Chưa có dữ liệu sơ đồ tổ chức" />;
  }

  return (
    <section aria-label="Sơ đồ tổ chức công ty" {...stylex.props(orgChartStyles.section)}>
      <div {...stylex.props(orgChartStyles.grid)}>
        {departments.map((dept) => (
          <Card key={dept.id} padding={4}>
            <VStack gap={3}>
              <HStack align="center" justify="between" gap={2}>
                <HStack align="center" gap={2}>
                  <Building2 size={16} aria-hidden="true" />
                  <Heading level={3}>{dept.name}</Heading>
                </HStack>
                <Badge variant="neutral" label={`${dept.members.length} nhân sự`} />
              </HStack>

              {dept.managerName ? (
                <Text as="p" size="sm" color="secondary">
                  Trưởng phòng: {dept.managerName}
                </Text>
              ) : null}

              <VStack gap={1.5}>
                {dept.members.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => onSelectUser(member.id)}
                    {...stylex.props(orgChartStyles.memberBtn)}
                  >
                    <div {...stylex.props(orgChartStyles.memberLeft)}>
                      <Avatar name={member.name} src={member.avatarUrl ?? undefined} size="sm" tooltip={false} />
                      <div {...stylex.props(orgChartStyles.memberMeta)}>
                        <Text as="span" size="sm" weight="medium" color="primary">
                          {member.name}
                        </Text>
                        <Text as="span" size="sm" color="secondary">
                          {member.jobTitle || formatRole(member.role)}
                        </Text>
                      </div>
                    </div>
                  </button>
                ))}
              </VStack>
            </VStack>
          </Card>
        ))}

        {unassigned.length > 0 ? (
          <Card padding={4}>
            <VStack gap={3}>
              <HStack align="center" gap={2}>
                <Users size={16} aria-hidden="true" />
                <Heading level={3}>Ban điều hành / Chưa phân phòng ban</Heading>
              </HStack>
              <VStack gap={1.5}>
                {unassigned.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => onSelectUser(member.id)}
                    {...stylex.props(orgChartStyles.memberBtn)}
                  >
                    <div {...stylex.props(orgChartStyles.memberLeft)}>
                      <Avatar name={member.name} src={member.avatarUrl ?? undefined} size="sm" tooltip={false} />
                      <div {...stylex.props(orgChartStyles.memberMeta)}>
                        <Text as="span" size="sm" weight="medium" color="primary">
                          {member.name}
                        </Text>
                        <Text as="span" size="sm" color="secondary">
                          {member.jobTitle || formatRole(member.role)}
                        </Text>
                      </div>
                    </div>
                  </button>
                ))}
              </VStack>
            </VStack>
          </Card>
        ) : null}
      </div>
    </section>
  );
}
