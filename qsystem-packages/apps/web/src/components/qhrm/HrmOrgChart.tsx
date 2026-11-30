'use client';

import * as React from 'react';
import { Building2, Users } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { EmptyState, LoadingSkeleton } from '../ui';
import {
  getHrmOrgChart,
  type HrmOrgChartDepartment,
  type HrmOrgChartNode,
} from '../../lib/adapters/hrm.adapter';
import { formatRole } from '../../lib/adapters/notifications.adapter';

export interface HrmOrgChartProps {
  onSelectUser: (userId: string) => void;
}

export function HrmOrgChart({ onSelectUser }: HrmOrgChartProps) {
  const [departments, setDepartments] = React.useState<HrmOrgChartDepartment[]>([]);
  const [unassigned, setUnassigned] = React.useState<HrmOrgChartNode[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    setLoading(true);
    void getHrmOrgChart()
      .then((res) => {
        setDepartments(res.departments);
        setUnassigned(res.unassigned);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <LoadingSkeleton rows={4} label="Đang tải sơ đồ tổ chức" />;
  }

  if (departments.length === 0 && unassigned.length === 0) {
    return <EmptyState title="Chưa có dữ liệu sơ đồ tổ chức" />;
  }

  return (
    <section aria-label="Sơ đồ tổ chức công ty" style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 14 }}>
        {departments.map((dept) => (
          <Card key={dept.id} padding={4}>
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Building2 size={16} aria-hidden="true" />
                  <Heading level={3}>{dept.name}</Heading>
                </div>
                <Badge variant="neutral" label={`${dept.members.length} nhân sự`} />
              </div>

              {dept.managerName ? (
                <Text as="p" size="sm" color="secondary">
                  Trưởng phòng: {dept.managerName}
                </Text>
              ) : null}

              <div style={{ display: 'grid', gap: 6 }}>
                {dept.members.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => onSelectUser(member.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      width: '100%',
                      padding: '6px 8px',
                      borderRadius: 8,
                      border: '1px solid var(--color-border, #e4e4e7)',
                      background: 'transparent',
                      color: 'inherit',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <Avatar name={member.name} src={member.avatarUrl ?? undefined} size="sm" tooltip={false} />
                      <div style={{ minWidth: 0 }}>
                        <Text as="span" size="sm" weight="medium" style={{ display: 'block' }}>
                          {member.name}
                        </Text>
                        <Text as="span" size="sm" color="secondary">
                          {member.jobTitle || formatRole(member.role)}
                        </Text>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </Card>
        ))}

        {unassigned.length > 0 ? (
          <Card padding={4}>
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Users size={16} aria-hidden="true" />
                <Heading level={3}>Ban điều hành / Chưa phân phòng ban</Heading>
              </div>
              <div style={{ display: 'grid', gap: 6 }}>
                {unassigned.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => onSelectUser(member.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      width: '100%',
                      padding: '6px 8px',
                      borderRadius: 8,
                      border: '1px solid var(--color-border, #e4e4e7)',
                      background: 'transparent',
                      color: 'inherit',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <Avatar name={member.name} src={member.avatarUrl ?? undefined} size="sm" tooltip={false} />
                    <div>
                      <Text as="span" size="sm" weight="medium" style={{ display: 'block' }}>
                        {member.name}
                      </Text>
                      <Text as="span" size="sm" color="secondary">
                        {member.jobTitle || formatRole(member.role)}
                      </Text>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </Card>
        ) : null}
      </div>
    </section>
  );
}
