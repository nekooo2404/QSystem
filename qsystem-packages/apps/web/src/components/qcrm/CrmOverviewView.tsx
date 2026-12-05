'use client';

import * as React from 'react';
import NextLink from 'next/link';
import { ArrowRight, BarChart3, Building2, CheckSquare, Phone, Target } from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { EmptyState, KpiGrid, PageHeader } from '../ui';
import {
  formatCrmDate,
  formatCrmRelativeDate,
  formatViCount,
  formatVnd,
  formatVndCompact,
  OPEN_OPPORTUNITY_STAGES,
  OPPORTUNITY_STAGES,
  type ContactRoleType,
  type ContactRow,
  type CustomerRow,
  type OpportunityRow,
  type OpportunityStage,
} from './crm.storage';
import { qcrmStyles } from './qcrm.styles';

const OPPORTUNITY_STAGE_BADGE_VARIANT: Record<OpportunityStage, BadgeVariant> = {
  'Tiếp cận': 'neutral',
  'Khảo sát': 'info',
  'Báo giá': 'warning',
  'Đàm phán': 'info',
  'Chốt thành công': 'success',
  'Thất bại': 'error',
};

const OPPORTUNITY_STAGE_PROGRESS_VARIANT: Record<
  OpportunityStage,
  'accent' | 'success' | 'warning' | 'error' | 'neutral'
> = {
  'Tiếp cận': 'accent',
  'Khảo sát': 'accent',
  'Báo giá': 'warning',
  'Đàm phán': 'accent',
  'Chốt thành công': 'success',
  'Thất bại': 'error',
};

const CONTACT_ROLE_BADGE_VARIANT: Record<ContactRoleType, BadgeVariant> = {
  'Đầu mối chính': 'success',
  'Đầu mối kỹ thuật': 'info',
  'Đầu mối thanh toán': 'warning',
  'Liên hệ phụ': 'neutral',
};

export interface CrmOverviewViewProps {
  customers: CustomerRow[];
  opportunities: OpportunityRow[];
  contacts: ContactRow[];
}

export function CrmOverviewView({
  customers,
  opportunities,
  contacts,
}: CrmOverviewViewProps) {
  const openDeals = opportunities.filter((o) => OPEN_OPPORTUNITY_STAGES.has(o.stage));
  const wonDeals = opportunities.filter((o) => o.stage === 'Chốt thành công');
  const lostDeals = opportunities.filter((o) => o.stage === 'Thất bại');
  const openPipelineVnd = openDeals.reduce((sum, o) => sum + o.amountVnd, 0);
  const wonRevenueVnd = wonDeals.reduce((sum, o) => sum + o.amountVnd, 0);
  const lostValueVnd = lostDeals.reduce((sum, o) => sum + o.amountVnd, 0);
  const rawTotalValueVnd = openPipelineVnd + wonRevenueVnd + lostValueVnd;
  const openSharePct =
    rawTotalValueVnd > 0 ? Math.round((openPipelineVnd / rawTotalValueVnd) * 100) : 0;
  const wonSharePct =
    rawTotalValueVnd > 0 ? Math.round((wonRevenueVnd / rawTotalValueVnd) * 100) : 0;
  const lostSharePct =
    rawTotalValueVnd > 0 ? Math.max(0, 100 - openSharePct - wonSharePct) : 0;

  const enterpriseCount = customers.filter((c) => c.segment === 'enterprise').length;
  const primaryContactCount = contacts.filter((c) => c.contactRole === 'Đầu mối chính').length;

  const upcomingOpportunities = React.useMemo(
    () =>
      openDeals
        .toSorted((a, b) => a.expectedCloseIso.localeCompare(b.expectedCloseIso))
        .slice(0, 5),
    [openDeals],
  );

  const recentContacts = React.useMemo(
    () =>
      contacts
        .toSorted((a, b) => b.lastInteractionIso.localeCompare(a.lastInteractionIso))
        .slice(0, 5),
    [contacts],
  );

  return (
    <section aria-label="Tổng quan QCRM" {...stylex.props(qcrmStyles.page)}>
      <PageHeader
        title="Tổng quan QCRM"
        subtitle="Theo dõi cơ hội, doanh thu và tương tác khách hàng."
        actions={
          <>
            <Button
              as={NextLink}
              href="/crm?muc=bao-cao"
              variant="secondary"
              icon={<BarChart3 size={15} strokeWidth={1.6} aria-hidden="true" />}
              label="Báo cáo"
            />
            <Button
              as={NextLink}
              href="/crm?muc=co-hoi"
              variant="primary"
              icon={<ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />}
              label="Cơ hội bán hàng"
            />
          </>
        }
      />

      <KpiGrid
        ariaLabel="Chỉ số tổng quan QCRM"
        items={[
          {
            id: 'total-customers',
            label: 'Tổng khách hàng',
            value: formatViCount(customers.length),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`${formatViCount(enterpriseCount)} doanh nghiệp · ${formatViCount(customers.length - enterpriseCount)} cá nhân`}
              </Text>
            ),
            icon: <Building2 size={16} strokeWidth={1.6} />,
            tone: 'accent',
          },
          {
            id: 'open-pipeline',
            label: 'Giá trị pipeline đang mở',
            value: formatVndCompact(openPipelineVnd),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`${formatViCount(openDeals.length)} cơ hội · ${formatVnd(openPipelineVnd)}`}
              </Text>
            ),
            icon: <Target size={16} strokeWidth={1.6} />,
            tone: 'info',
          },
          {
            id: 'won-deals',
            label: 'Cơ hội chốt thành công',
            value: formatViCount(wonDeals.length),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Doanh thu ${formatVndCompact(wonRevenueVnd)}`}
              </Text>
            ),
            icon: <CheckSquare size={16} strokeWidth={1.6} />,
            tone: 'success',
          },
          {
            id: 'active-contacts',
            label: 'Đầu mối liên hệ hoạt động',
            value: formatViCount(contacts.length),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Gồm ${formatViCount(primaryContactCount)} đầu mối chính`}
              </Text>
            ),
            icon: <Phone size={16} strokeWidth={1.6} />,
            tone: 'info',
          },
        ]}
      />

      <div {...stylex.props(qcrmStyles.overviewHeroGrid)}>
        <Card padding={5} xstyle={qcrmStyles.sectionCard}>
          <VStack gap={4}>
            <div {...stylex.props(qcrmStyles.overviewCardHead)}>
              <VStack gap={1}>
                <Heading level={2}>Giá trị cơ hội theo giai đoạn</Heading>
                <Text as="p" type="supporting" color="secondary" hasTabularNumbers>
                  {`Tổng giá trị ${formatVndCompact(openPipelineVnd + wonRevenueVnd + lostValueVnd)} · ${formatViCount(opportunities.length)} cơ hội`}
                </Text>
              </VStack>
              <Link as={NextLink} href="/crm?muc=bao-cao" size="sm" weight="medium">
                <HStack gap={1} vAlign="center">
                  <span>Xem báo cáo chi tiết</span>
                  <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                </HStack>
              </Link>
            </div>

            <div {...stylex.props(qcrmStyles.stackedBar)} aria-hidden="true">
              <div
                {...stylex.props(qcrmStyles.stackedSeg, qcrmStyles.stackedSegBrand)}
                style={{ transform: `translateX(0%) scaleX(${openSharePct / 100})` }}
              />
              <div
                {...stylex.props(qcrmStyles.stackedSeg, qcrmStyles.stackedSegWon)}
                style={{ transform: `translateX(${openSharePct}%) scaleX(${wonSharePct / 100})` }}
              />
              <div
                {...stylex.props(qcrmStyles.stackedSeg, qcrmStyles.stackedSegLost)}
                style={{
                  transform: `translateX(${openSharePct + wonSharePct}%) scaleX(${lostSharePct / 100})`,
                }}
              />
            </div>

            <div {...stylex.props(qcrmStyles.pipelineLegendGrid)}>
              <div {...stylex.props(qcrmStyles.pipelineLegendItem)}>
                <StatusDot variant="accent" label="Đang mở" />
                <VStack gap={0.5}>
                  <Text type="supporting" color="secondary">
                    Đang mở
                  </Text>
                  <Text size="base" weight="semibold" hasTabularNumbers>
                    {formatVndCompact(openPipelineVnd)}
                  </Text>
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {`${openSharePct}% giá trị pipeline`}
                  </Text>
                </VStack>
              </div>
              <div {...stylex.props(qcrmStyles.pipelineLegendItem)}>
                <StatusDot variant="success" label="Chốt thành công" />
                <VStack gap={0.5}>
                  <Text type="supporting" color="secondary">
                    Chốt thành công
                  </Text>
                  <Text size="base" weight="semibold" hasTabularNumbers>
                    {formatVndCompact(wonRevenueVnd)}
                  </Text>
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {`${wonSharePct}% giá trị pipeline`}
                  </Text>
                </VStack>
              </div>
              <div {...stylex.props(qcrmStyles.pipelineLegendItem)}>
                <StatusDot variant="error" label="Thất bại" />
                <VStack gap={0.5}>
                  <Text type="supporting" color="secondary">
                    Thất bại
                  </Text>
                  <Text size="base" weight="semibold" hasTabularNumbers>
                    {formatVndCompact(lostValueVnd)}
                  </Text>
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {`${lostSharePct}% giá trị pipeline`}
                  </Text>
                </VStack>
              </div>
            </div>

            <ul {...stylex.props(qcrmStyles.stageBarsGrid)}>
              {OPPORTUNITY_STAGES.map((stage) => {
                const matched = opportunities.filter((o) => o.stage === stage);
                const sumVnd = matched.reduce((acc, o) => acc + o.amountVnd, 0);
                const pct =
                  rawTotalValueVnd > 0
                    ? Math.round((sumVnd / rawTotalValueVnd) * 100)
                    : opportunities.length > 0
                      ? Math.round((matched.length / opportunities.length) * 100)
                      : 0;
                return (
                  <li key={stage}>
                    <VStack gap={1.5}>
                      <HStack gap={2} hAlign="between" vAlign="center">
                        <Text size="sm" color="secondary">
                          {stage}
                        </Text>
                        <Text size="sm" weight="semibold" hasTabularNumbers>
                          {`${formatViCount(matched.length)} cơ hội · ${formatVndCompact(sumVnd)} (${pct}%)`}
                        </Text>
                      </HStack>
                      <ProgressBar
                        label={stage}
                        isLabelHidden
                        value={pct}
                        max={100}
                        variant={OPPORTUNITY_STAGE_PROGRESS_VARIANT[stage]}
                      />
                    </VStack>
                  </li>
                );
              })}
            </ul>
          </VStack>
        </Card>

        <nav aria-label="Truy cập nhanh phân hệ QCRM">
          <Card padding={5} xstyle={qcrmStyles.sectionCard}>
            <VStack gap={4}>
              <VStack gap={1}>
                <Heading level={2}>Phân mục nghiệp vụ</Heading>
                <Text as="p" type="supporting" color="secondary">
                  Đi tới danh sách chi tiết từng mảng
                </Text>
              </VStack>

              <div {...stylex.props(qcrmStyles.quickNavGrid)}>
                <NextLink href="/crm" {...stylex.props(qcrmStyles.quickNavCard)}>
                  <VStack gap={0.5}>
                    <Text size="sm" weight="semibold">
                      Khách hàng
                    </Text>
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {`${formatViCount(customers.length)} hồ sơ`}
                    </Text>
                  </VStack>
                  <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                </NextLink>

                <NextLink href="/crm?muc=co-hoi" {...stylex.props(qcrmStyles.quickNavCard)}>
                  <VStack gap={0.5}>
                    <Text size="sm" weight="semibold">
                      Cơ hội bán hàng
                    </Text>
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {`${formatViCount(openDeals.length)} cơ hội đang mở`}
                    </Text>
                  </VStack>
                  <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                </NextLink>

                <NextLink href="/crm?muc=lien-he" {...stylex.props(qcrmStyles.quickNavCard)}>
                  <VStack gap={0.5}>
                    <Text size="sm" weight="semibold">
                      Liên hệ
                    </Text>
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {`${formatViCount(contacts.length)} đầu mối`}
                    </Text>
                  </VStack>
                  <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                </NextLink>

                <NextLink href="/crm?muc=bao-cao" {...stylex.props(qcrmStyles.quickNavCard)}>
                  <VStack gap={0.5}>
                    <Text size="sm" weight="semibold">
                      Báo cáo
                    </Text>
                    <Text type="supporting" color="secondary">
                      Hiệu suất & xuất CSV
                    </Text>
                  </VStack>
                  <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                </NextLink>
              </div>
            </VStack>
          </Card>
        </nav>
      </div>

      <div {...stylex.props(qcrmStyles.overviewTwoCol)}>
        <Card padding={5} xstyle={qcrmStyles.sectionCard}>
          <VStack gap={4}>
            <div {...stylex.props(qcrmStyles.overviewCardHead)}>
              <VStack gap={1}>
                <Heading level={2}>Cơ hội sắp đến hạn chốt</Heading>
                <Text as="p" type="supporting" color="secondary">
                  Các cơ hội đang mở có ngày dự kiến chốt gần nhất
                </Text>
              </VStack>
              <Link as={NextLink} href="/crm?muc=co-hoi" size="sm" weight="medium">
                <HStack gap={1} vAlign="center">
                  <span>Xem tất cả</span>
                  <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                </HStack>
              </Link>
            </div>

            {upcomingOpportunities.length === 0 ? (
              <EmptyState inline icon={<Target size={20} strokeWidth={1.6} />} title="Chưa có cơ hội đang mở sắp đến hạn chốt" />
            ) : (
              <ul {...stylex.props(qcrmStyles.overviewList)}>
                {upcomingOpportunities.map((opp, index) => (
                  <li
                    key={opp.id}
                    {...stylex.props(
                      qcrmStyles.overviewListItem,
                      index >= 3 && qcrmStyles.overviewListItemDeferred,
                    )}
                  >
                    <VStack gap={0.5} xstyle={qcrmStyles.overviewListMain}>
                      <Text size="sm" weight="semibold" maxLines={1} hasTabularNumbers>
                        {`${opp.code} · ${opp.name}`}
                      </Text>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {`${opp.customerName} · Chốt dự kiến: ${formatCrmRelativeDate(opp.expectedCloseIso)} (${formatCrmDate(opp.expectedCloseIso)})`}
                      </Text>
                    </VStack>
                    <div {...stylex.props(qcrmStyles.overviewListRight)}>
                      <Text size="sm" weight="semibold" hasTabularNumbers>
                        {formatVndCompact(opp.amountVnd)}
                      </Text>
                      <Badge
                        variant={OPPORTUNITY_STAGE_BADGE_VARIANT[opp.stage]}
                        label={opp.stage}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </VStack>
        </Card>

        <Card padding={5} xstyle={qcrmStyles.sectionCard}>
          <VStack gap={4}>
            <div {...stylex.props(qcrmStyles.overviewCardHead)}>
              <VStack gap={1}>
                <Heading level={2}>Tương tác đầu mối gần đây</Heading>
                <Text as="p" type="supporting" color="secondary">
                  Hoạt động trao đổi mới nhất theo đầu mối khách hàng
                </Text>
              </VStack>
              <Link as={NextLink} href="/crm?muc=lien-he" size="sm" weight="medium">
                <HStack gap={1} vAlign="center">
                  <span>Xem liên hệ</span>
                  <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                </HStack>
              </Link>
            </div>

            {recentContacts.length === 0 ? (
              <EmptyState inline icon={<Phone size={20} strokeWidth={1.6} />} title="Chưa có tương tác đầu mối nào được ghi nhận" />
            ) : (
              <ul {...stylex.props(qcrmStyles.overviewList)}>
                {recentContacts.map((ct, index) => (
                  <li
                    key={ct.id}
                    {...stylex.props(
                      qcrmStyles.overviewListItem,
                      index >= 3 && qcrmStyles.overviewListItemDeferred,
                    )}
                  >
                    <VStack gap={0.5} xstyle={qcrmStyles.overviewListMain}>
                      <Text size="sm" weight="semibold" maxLines={1}>
                        {`${ct.fullName} · ${ct.jobTitle}`}
                      </Text>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {`${ct.customerName} · ${ct.channel} · ${formatCrmRelativeDate(ct.lastInteractionIso)}`}
                      </Text>
                    </VStack>
                    <div {...stylex.props(qcrmStyles.overviewListRight)}>
                      <Badge
                        variant={CONTACT_ROLE_BADGE_VARIANT[ct.contactRole]}
                        label={ct.contactRole}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </VStack>
        </Card>
      </div>
    </section>
  );
}
