'use client';

import * as React from 'react';
import NextLink from 'next/link';
import { ArrowRight, Clock, Plus } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { formatDdMmYyyy, getLocalDateIso } from '../../lib/date';
import { KpiGrid, PageHeader } from '../ui';
import { formatLeaveDateRange, formatWorkedHoursSum } from './qhrm.storage';
import { qhrmStyles } from './qhrm.styles';
import type { AttendanceRecord, Department, LeaveRequest, OrgUser } from './qhrm.types';

export interface QhrmOverviewProps {
  totalStaffStat: number;
  departments: Department[];
  users: OrgUser[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  canManage: boolean;
  isSampleMode: boolean;
  extraDeptCounts: Record<string, number>;
  onCreateUser: () => void;
}

export function QhrmOverview({
  totalStaffStat,
  departments,
  users,
  attendance,
  leaves,
  canManage,
  isSampleMode,
  extraDeptCounts,
  onCreateUser,
}: QhrmOverviewProps) {
  const todayIso = getLocalDateIso();
  const todayRecords = attendance.filter((r) => r.dateIso === todayIso);

  const onTimeToday = todayRecords.filter((r) => r.status === 'Đúng giờ').length;
  const lateToday = todayRecords.filter((r) => r.status === 'Đi muộn').length;
  const earlyToday = todayRecords.filter((r) => r.status === 'Về sớm').length;
  const leaveToday = todayRecords.filter((r) => r.status === 'Nghỉ phép').length;
  const unrecordedToday = todayRecords.filter((r) => r.status === 'Chưa chấm công').length;
  const presentToday = onTimeToday + lateToday + earlyToday;
  const totalHoursToday = todayRecords.reduce((sum, r) => sum + (r.workedHours || 0), 0);

  const pendingLeaves = leaves.filter((l) => l.status === 'Chờ duyệt');
  const approvedLeaves = leaves.filter((l) => l.status === 'Đã duyệt');

  const totalAttBase = Math.max(1, todayRecords.length);
  const attBreakdown = [
    { label: 'Đúng giờ', count: onTimeToday, variant: 'accent' as const },
    { label: 'Đi muộn', count: lateToday, variant: 'warning' as const },
    { label: 'Về sớm', count: earlyToday, variant: 'warning' as const },
    { label: 'Nghỉ phép', count: leaveToday, variant: 'neutral' as const },
    { label: 'Chưa chấm công', count: unrecordedToday, variant: 'neutral' as const },
  ];

  const deptBreakdown = departments.map((dept) => {
    const count =
      isSampleMode && typeof dept.sampleCount === 'number'
        ? Math.max(0, dept.sampleCount + (extraDeptCounts[dept.id] ?? 0))
        : users.filter((u) => u.departmentId === dept.id).length;
    return { id: dept.id, name: dept.name, count };
  });
  const maxDeptCount = Math.max(1, ...deptBreakdown.map((d) => d.count));

  return (
    <section aria-label="Tổng quan nhân sự" {...stylex.props(qhrmStyles.page)}>
      <PageHeader
        title="Tổng quan nhân sự"
        subtitle={
          <>
            Chỉ số nhân sự, chấm công hôm nay (
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {formatDdMmYyyy(todayIso)}
            </Text>
            ) và đơn nghỉ phép chờ xử lý
          </>
        }
        actions={
          <>
            <Button
              as={NextLink}
              href="/org"
              variant="secondary"
              label="Danh bạ nhân sự"
              endContent={<ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />}
            />
            {canManage ? (
              <Button
                variant="primary"
                label="Thêm nhân sự"
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={onCreateUser}
              />
            ) : (
              <Button
                as={NextLink}
                href="/org?muc=cham-cong"
                variant="primary"
                label="Chấm công hôm nay"
                icon={<Clock size={16} strokeWidth={1.5} aria-hidden="true" />}
              />
            )}
          </>
        }
      />

      <KpiGrid
        ariaLabel="Chỉ số tổng quan nhân sự"
        items={[
          {
            id: 'total-staff',
            label: 'Tổng nhân sự',
            value: totalStaffStat,
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Trên ${departments.length} phòng ban đang hoạt động`}
              </Text>
            ),
          },
          {
            id: 'present-today',
            label: 'Hiện diện hôm nay',
            value: presentToday,
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Tổng ${formatWorkedHoursSum(totalHoursToday)} đã ghi nhận`}
              </Text>
            ),
            tone: 'info',
          },
          {
            id: 'on-leave',
            label: 'Đang nghỉ phép',
            value: leaveToday,
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`${approvedLeaves.length} đơn phép đã duyệt trong kỳ`}
              </Text>
            ),
          },
          {
            id: 'pending-leaves',
            label: 'Đơn phép chờ duyệt',
            value: pendingLeaves.length,
            note: 'Cần quản lý xem xét phê duyệt',
            tone: pendingLeaves.length > 0 ? 'warning' : 'neutral',
          },
        ]}
      />

      <div {...stylex.props(qhrmStyles.overviewGrid)}>
        <Card padding={5}>
          <VStack gap={4}>
            <div {...stylex.props(qhrmStyles.overviewCardHead)}>
              <VStack gap={1}>
                <Heading level={2}>Chấm công hôm nay</Heading>
                <Text as="p" type="supporting" color="secondary" hasTabularNumbers>
                  {`Phân bổ trên ${todayRecords.length} nhân sự theo giờ địa phương (${formatDdMmYyyy(todayIso)})`}
                </Text>
              </VStack>
              <Link as={NextLink} href="/org?muc=cham-cong" size="sm" weight="medium">
                <HStack gap={1} vAlign="center">
                  <span>Mở chấm công</span>
                  <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                </HStack>
              </Link>
            </div>

            <VStack gap={3}>
              {attBreakdown.map((item) => {
                const pct = Math.round((item.count / totalAttBase) * 100);
                return (
                  <VStack key={item.label} gap={1.5}>
                    <HStack gap={2} hAlign="between" vAlign="center">
                      <Text size="sm" color="secondary">
                        {item.label}
                      </Text>
                      <Text size="sm" color="secondary" hasTabularNumbers>
                        {`${item.count} (${pct}%)`}
                      </Text>
                    </HStack>
                    <ProgressBar
                      label={item.label}
                      isLabelHidden
                      value={pct}
                      max={100}
                      variant={item.variant}
                    />
                  </VStack>
                );
              })}
            </VStack>
          </VStack>
        </Card>

        <Card padding={5}>
          <VStack gap={4}>
            <div {...stylex.props(qhrmStyles.overviewCardHead)}>
              <VStack gap={1}>
                <Heading level={2}>Đơn nghỉ phép chờ duyệt</Heading>
                <Text as="p" type="supporting" color="secondary">
                  Các đơn mới gửi đang chờ phản hồi phê duyệt
                </Text>
              </VStack>
              <Link as={NextLink} href="/org?muc=nghi-phep" size="sm" weight="medium">
                <HStack gap={1} vAlign="center">
                  <span>Xử lý đơn phép</span>
                  <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                </HStack>
              </Link>
            </div>

            {pendingLeaves.length === 0 ? (
              <Text as="p" type="supporting" color="secondary">
                Không có đơn nghỉ phép nào đang chờ duyệt
              </Text>
            ) : (
              <ul {...stylex.props(qhrmStyles.overviewList)}>
                {pendingLeaves.slice(0, 5).map((item) => (
                  <li key={item.id} {...stylex.props(qhrmStyles.overviewListItem)}>
                    <VStack gap={1}>
                      <Text size="sm" weight="medium" hasTabularNumbers>
                        {`${item.code} · ${item.employeeName}`}
                      </Text>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {`${item.type} · ${formatLeaveDateRange(item.fromDate, item.toDate)} (${item.days} ngày)`}
                      </Text>
                    </VStack>
                    <Badge variant="warning" label={item.status} />
                  </li>
                ))}
              </ul>
            )}
          </VStack>
        </Card>

        <div {...stylex.props(qhrmStyles.overviewCardWide)}>
          <Card padding={5}>
            <VStack gap={4}>
              <div {...stylex.props(qhrmStyles.overviewCardHead)}>
                <VStack gap={1}>
                  <Heading level={2}>Cơ cấu nhân sự theo phòng ban</Heading>
                  <Text as="p" type="supporting" color="secondary">
                    Phân bổ nhân sự hiện tại trên toàn công ty
                  </Text>
                </VStack>
                <Link as={NextLink} href="/org?muc=phong-ban" size="sm" weight="medium">
                  <HStack gap={1} vAlign="center">
                    <span>Xem phòng ban</span>
                    <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                  </HStack>
                </Link>
              </div>

              <div {...stylex.props(qhrmStyles.overviewBarsGrid)}>
                {deptBreakdown.map((dept) => {
                  const pct = Math.round((dept.count / maxDeptCount) * 100);
                  return (
                    <VStack key={dept.id} gap={1.5}>
                      <HStack gap={2} hAlign="between" vAlign="center">
                        <Text size="sm" color="secondary">
                          {dept.name}
                        </Text>
                        <Text size="sm" color="secondary" hasTabularNumbers>
                          {`${dept.count} nhân sự`}
                        </Text>
                      </HStack>
                      <ProgressBar
                        label={dept.name}
                        isLabelHidden
                        value={pct}
                        max={100}
                        variant="accent"
                      />
                    </VStack>
                  );
                })}
              </div>
            </VStack>
          </Card>
        </div>
      </div>
    </section>
  );
}
