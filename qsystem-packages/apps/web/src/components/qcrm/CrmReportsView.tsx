'use client';

import * as React from 'react';
import { Award, Banknote, BarChart3, Download, MessageSquare, Target, TrendingUp } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector, type SelectorProps } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { EmptyState, KpiGrid, PageHeader, toast } from '../ui';
import {
  formatCrmDate,
  formatViCount,
  formatVnd,
  formatVndCompact,
  getReportPeriodRange,
  isIsoWithinRange,
  isOpportunityInPeriod,
  OPEN_OPPORTUNITY_STAGES,
  OPPORTUNITY_STAGES,
  ownerInitialsOf,
  REPORT_PERIOD_OPTIONS,
  sanitizeCsvCell,
  toneForOwner,
  type ContactRow,
  type CustomerRow,
  type OpportunityRow,
  type OpportunityStage,
  type ReportPeriod,
} from './crm.storage';
import { qcrmStyles } from './qcrm.styles';

type SelectorOptionItem = SelectorProps['options'][number];

const PERIOD_SELECT_OPTIONS: SelectorOptionItem[] = REPORT_PERIOD_OPTIONS.map((opt) => ({
  value: opt.value,
  label: opt.label,
}));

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

export interface CrmReportsViewProps {
  customers: CustomerRow[];
  opportunities: OpportunityRow[];
  contacts: ContactRow[];
  ownerNames: readonly string[];
}

export function CrmReportsView({
  customers,
  opportunities,
  contacts,
  ownerNames,
}: CrmReportsViewProps) {
  const [period, setPeriod] = React.useState<ReportPeriod>('this-month');
  const [ownerFilter, setOwnerFilter] = React.useState<string>('all');

  const ownerFilterOptions = React.useMemo<SelectorOptionItem[]>(() => {
    const names = new Set<string>(ownerNames);
    for (const o of opportunities) names.add(o.ownerName);
    for (const c of contacts) names.add(c.ownerName);
    return [
      { value: 'all', label: 'Tất cả phụ trách' },
      ...Array.from(names).map((name) => ({ value: name, label: name })),
    ];
  }, [ownerNames, opportunities, contacts]);

  const periodRange = React.useMemo(() => getReportPeriodRange(period), [period]);

  const scopedOpportunities = React.useMemo(
    () =>
      opportunities.filter((opp) => {
        if (ownerFilter !== 'all' && opp.ownerName !== ownerFilter) return false;
        return isOpportunityInPeriod(opp, periodRange);
      }),
    [opportunities, ownerFilter, periodRange],
  );

  const scopedContacts = React.useMemo(
    () =>
      contacts.filter((ct) => (ownerFilter === 'all' ? true : ct.ownerName === ownerFilter)),
    [contacts, ownerFilter],
  );

  const openOpps = scopedOpportunities.filter((o) => OPEN_OPPORTUNITY_STAGES.has(o.stage));
  const wonOpps = scopedOpportunities.filter((o) => o.stage === 'Chốt thành công');
  const lostOpps = scopedOpportunities.filter((o) => o.stage === 'Thất bại');

  const openPipelineVnd = openOpps.reduce((sum, o) => sum + o.amountVnd, 0);
  const wonRevenueVnd = wonOpps.reduce((sum, o) => sum + o.amountVnd, 0);
  const lostValueVnd = lostOpps.reduce((sum, o) => sum + o.amountVnd, 0);
  const closedCount = wonOpps.length + lostOpps.length;
  const winRatePct = closedCount > 0 ? Math.round((wonOpps.length / closedCount) * 100) : 0;
  const totalScopedAmountVnd = scopedOpportunities.reduce((sum, o) => sum + o.amountVnd, 0);
  const avgDealValueVnd =
    scopedOpportunities.length > 0
      ? Math.round(totalScopedAmountVnd / scopedOpportunities.length)
      : 0;
  const safeTotalVnd = Math.max(1, totalScopedAmountVnd);
  const openSharePct =
    totalScopedAmountVnd > 0 ? Math.round((openPipelineVnd / safeTotalVnd) * 100) : 0;
  const wonSharePct =
    totalScopedAmountVnd > 0 ? Math.round((wonRevenueVnd / safeTotalVnd) * 100) : 0;
  const lostSharePct =
    totalScopedAmountVnd > 0 ? Math.max(0, 100 - openSharePct - wonSharePct) : 0;

  const interactionCount = React.useMemo(() => {
    let count = 0;
    for (const ct of scopedContacts) {
      const matchedEntries = ct.interactions.filter((item) =>
        isIsoWithinRange(item.dateIso, periodRange),
      );
      if (matchedEntries.length > 0) {
        count += matchedEntries.length;
      } else if (isIsoWithinRange(ct.lastInteractionIso, periodRange)) {
        count += 1;
      }
    }
    return count;
  }, [scopedContacts, periodRange]);

  const stageBreakdown = React.useMemo(() => {
    const totalValue = Math.max(1, totalScopedAmountVnd);
    const totalCount = Math.max(1, scopedOpportunities.length);
    return OPPORTUNITY_STAGES.map((stage) => {
      const rows = scopedOpportunities.filter((o) => o.stage === stage);
      const valueVnd = rows.reduce((sum, o) => sum + o.amountVnd, 0);
      const sharePct =
        scopedOpportunities.length === 0
          ? 0
          : totalScopedAmountVnd > 0
            ? Math.round((valueVnd / totalValue) * 100)
            : Math.round((rows.length / totalCount) * 100);
      return {
        stage,
        count: rows.length,
        valueVnd,
        sharePct,
      };
    });
  }, [scopedOpportunities, totalScopedAmountVnd]);

  const ownerPerformance = React.useMemo(() => {
    const allOwners = new Set<string>(ownerFilter === 'all' ? ownerNames : [ownerFilter]);
    if (ownerFilter === 'all') {
      for (const opp of scopedOpportunities) allOwners.add(opp.ownerName);
      for (const ct of scopedContacts) allOwners.add(ct.ownerName);
    }

    return Array.from(allOwners)
      .map((name) => {
        const ownerOpps = scopedOpportunities.filter((o) => o.ownerName === name);
        const ownerOpen = ownerOpps.filter((o) => OPEN_OPPORTUNITY_STAGES.has(o.stage));
        const ownerWon = ownerOpps.filter((o) => o.stage === 'Chốt thành công');
        const ownerLost = ownerOpps.filter((o) => o.stage === 'Thất bại');
        const ownerClosed = ownerWon.length + ownerLost.length;
        const ownerWinRate =
          ownerClosed > 0 ? Math.round((ownerWon.length / ownerClosed) * 100) : 0;
        const ownerPipelineVnd = ownerOpen.reduce((sum, o) => sum + o.amountVnd, 0);
        const ownerWonVnd = ownerWon.reduce((sum, o) => sum + o.amountVnd, 0);

        let ownerInteractions = 0;
        for (const ct of scopedContacts) {
          if (ct.ownerName !== name) continue;
          const entries = ct.interactions.filter((entry) =>
            isIsoWithinRange(entry.dateIso, periodRange),
          );
          if (entries.length > 0) ownerInteractions += entries.length;
          else if (isIsoWithinRange(ct.lastInteractionIso, periodRange)) ownerInteractions += 1;
        }

        const customerCount = customers.filter((c) => c.ownerName === name).length;

        return {
          name,
          initials: ownerInitialsOf(name),
          tone: toneForOwner(name),
          customerCount,
          openCount: ownerOpen.length,
          wonCount: ownerWon.length,
          wonVnd: ownerWonVnd,
          pipelineVnd: ownerPipelineVnd,
          winRatePct: ownerWinRate,
          interactions: ownerInteractions,
        };
      })
      .sort(
        (a, b) =>
          b.wonVnd - a.wonVnd || b.pipelineVnd - a.pipelineVnd || b.interactions - a.interactions,
      );
  }, [ownerFilter, ownerNames, scopedOpportunities, scopedContacts, periodRange, customers]);

  function handleExportCsv() {
    const lines: string[] = [];
    lines.push(
      [
        'Báo cáo hiệu suất QCRM',
        periodRange.label,
        `${formatCrmDate(periodRange.startIso)} - ${formatCrmDate(periodRange.endIso)}`,
        ownerFilter === 'all' ? 'Tất cả phụ trách' : ownerFilter,
      ]
        .map(sanitizeCsvCell)
        .join(','),
    );
    lines.push('');
    lines.push(['Chỉ số tổng hợp', 'Giá trị'].map(sanitizeCsvCell).join(','));
    lines.push(['Giá trị pipeline đang mở', formatVnd(openPipelineVnd)].map(sanitizeCsvCell).join(','));
    lines.push(['Doanh thu đã chốt thành công', formatVnd(wonRevenueVnd)].map(sanitizeCsvCell).join(','));
    lines.push(['Tỷ lệ thắng cơ hội (%)', `${winRatePct}%`].map(sanitizeCsvCell).join(','));
    lines.push(['Giá trị trung bình mỗi cơ hội', formatVnd(avgDealValueVnd)].map(sanitizeCsvCell).join(','));
    lines.push(['Số lượt tương tác đầu mối', formatViCount(interactionCount)].map(sanitizeCsvCell).join(','));
    lines.push('');
    lines.push(
      ['Giai đoạn bán hàng', 'Số cơ hội', 'Tổng giá trị (VNĐ)', 'Tỷ trọng (%)']
        .map(sanitizeCsvCell)
        .join(','),
    );
    for (const row of stageBreakdown) {
      lines.push(
        [row.stage, row.count, formatVnd(row.valueVnd), `${row.sharePct}%`]
          .map(sanitizeCsvCell)
          .join(','),
      );
    }
    lines.push('');
    lines.push(
      [
        'Nhân viên phụ trách',
        'Cơ hội đang mở',
        'Đã chốt thành công',
        'Doanh thu chốt (VNĐ)',
        'Pipeline đang mở (VNĐ)',
        'Tỷ lệ thắng (%)',
        'Tương tác đầu mối',
      ]
        .map(sanitizeCsvCell)
        .join(','),
    );
    for (const row of ownerPerformance) {
      lines.push(
        [
          row.name,
          row.openCount,
          row.wonCount,
          formatVnd(row.wonVnd),
          formatVnd(row.pipelineVnd),
          `${row.winRatePct}%`,
          row.interactions,
        ]
          .map(sanitizeCsvCell)
          .join(','),
      );
    }

    const csvContent = `\uFEFF${lines.join('\r\n')}`;
    if (typeof window !== 'undefined' && typeof Blob !== 'undefined') {
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '';
      if (url) {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `bao-cao-qcrm-${period}.csv`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
      }
    }
    toast.success(`Đã xuất báo cáo CSV (${periodRange.label})`);
  }

  return (
    <section aria-label="Báo cáo" {...stylex.props(qcrmStyles.page)}>
      <PageHeader
        title="Báo cáo kinh doanh"
        subtitle={
          <>
            Tổng hợp giá trị pipeline, doanh thu chốt, tỷ lệ thắng và tương tác đầu mối theo{' '}
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {`${periodRange.label} (${formatCrmDate(periodRange.startIso)} – ${formatCrmDate(periodRange.endIso)})`}
            </Text>
          </>
        }
        actions={
          <>
            <div {...stylex.props(qcrmStyles.reportFilterItem)}>
              <Selector
                id="report-period"
                label="Kỳ lọc"
                isLabelHidden
                size="sm"
                width="100%"
                value={period}
                onChange={(val) => {
                  if (val) setPeriod(val as ReportPeriod);
                }}
                options={PERIOD_SELECT_OPTIONS}
              />
            </div>
            <div {...stylex.props(qcrmStyles.reportFilterItem)}>
              <Selector
                id="report-owner"
                label="Nhân viên phụ trách"
                isLabelHidden
                size="sm"
                width="100%"
                value={ownerFilter}
                onChange={(val) => {
                  if (val) setOwnerFilter(val);
                }}
                options={ownerFilterOptions}
              />
            </div>
            <Button
              variant="primary"
              label="Xuất báo cáo CSV"
              icon={<Download size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={handleExportCsv}
            />
          </>
        }
      />

      <KpiGrid
        ariaLabel="Chỉ số báo cáo theo kỳ"
        columns={{ minWidth: 210, max: 4 }}
        items={[
          {
            id: 'report-open-pipeline',
            label: 'Giá trị pipeline đang mở',
            value: formatVndCompact(openPipelineVnd),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`${formatViCount(openOpps.length)} cơ hội đang mở · ${formatVnd(openPipelineVnd)}`}
              </Text>
            ),
            tone: 'info',
            icon: <Banknote size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'report-won-revenue',
            label: 'Doanh thu đã chốt thành công',
            value: formatVndCompact(wonRevenueVnd),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`${formatViCount(wonOpps.length)} cơ hội chốt · ${formatVnd(wonRevenueVnd)}`}
              </Text>
            ),
            tone: 'success',
            icon: <TrendingUp size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'report-win-rate',
            label: 'Tỷ lệ thắng cơ hội',
            value: `${winRatePct}%`,
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`${formatViCount(wonOpps.length)} thắng / ${formatViCount(closedCount)} đã đóng`}
              </Text>
            ),
            icon: <Award size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'report-avg-deal',
            label: 'Giá trị trung bình mỗi cơ hội',
            value: formatVndCompact(avgDealValueVnd),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Trên ${formatViCount(scopedOpportunities.length)} cơ hội trong kỳ`}
              </Text>
            ),
            icon: <Target size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
        ]}
      />

      <Card padding={0} xstyle={qcrmStyles.sectionCard}>
        <div {...stylex.props(qcrmStyles.cardHeadBar)}>
          <div>
            <Heading level={2}>Hiệu suất theo giai đoạn bán hàng</Heading>
            <Text as="p" type="supporting" color="secondary" xstyle={qcrmStyles.cardSub}>
              {`Phân bổ số cơ hội, tổng giá trị dự kiến và tỷ trọng trong ${periodRange.label.toLowerCase()}`}
            </Text>
          </div>
        </div>

        <div {...stylex.props(qcrmStyles.reportMomentPad)}>
          <VStack gap={3}>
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
            <div {...stylex.props(qcrmStyles.reportLegendRow)}>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="accent" label="Pipeline mở" />
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {`Pipeline mở: ${formatVndCompact(openPipelineVnd)} (${openSharePct}%)`}
                </Text>
              </HStack>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="success" label="Đã chốt thắng" />
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {`Đã chốt thắng: ${formatVndCompact(wonRevenueVnd)} (${wonSharePct}%)`}
                </Text>
              </HStack>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="error" label="Thất bại" />
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {`Thất bại: ${formatVndCompact(lostValueVnd)} (${lostSharePct}%)`}
                </Text>
              </HStack>
            </div>
          </VStack>
        </div>

        <div tabIndex={0} {...stylex.props(qcrmStyles.tableScroll)}>
          <Table density="balanced" dividers="rows" aria-label="Hiệu suất theo giai đoạn bán hàng">
            <TableHeader>
              <TableRow isHeaderRow>
                <TableHeaderCell>Giai đoạn</TableHeaderCell>
                <TableHeaderCell>Số cơ hội</TableHeaderCell>
                <TableHeaderCell>Tổng giá trị</TableHeaderCell>
                <TableHeaderCell>Tỷ trọng</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stageBreakdown.map((item) => (
                <TableRow key={item.stage}>
                  <TableCell>
                    <Badge
                      variant={OPPORTUNITY_STAGE_BADGE_VARIANT[item.stage]}
                      label={item.stage}
                    />
                  </TableCell>
                  <TableCell>
                    <Text size="sm" hasTabularNumbers>
                      {formatViCount(item.count)}
                    </Text>
                  </TableCell>
                  <TableCell>
                    <Text size="sm" weight="semibold" hasTabularNumbers>
                      {formatVnd(item.valueVnd)}
                    </Text>
                  </TableCell>
                  <TableCell>
                    <div {...stylex.props(qcrmStyles.shareCell)}>
                      <div {...stylex.props(qcrmStyles.shareBarWrap)}>
                        <ProgressBar
                          label={`Tỷ trọng ${item.stage}`}
                          isLabelHidden
                          value={item.sharePct}
                          max={100}
                          variant={OPPORTUNITY_STAGE_PROGRESS_VARIANT[item.stage]}
                        />
                      </div>
                      <Text
                        type="supporting"
                        weight="semibold"
                        hasTabularNumbers
                        xstyle={qcrmStyles.sharePct}
                      >
                        {`${item.sharePct}%`}
                      </Text>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      <Card padding={0} xstyle={qcrmStyles.sectionCard}>
        <div {...stylex.props(qcrmStyles.cardHeadBar)}>
          <div>
            <Heading level={2}>Hiệu suất theo nhân viên phụ trách</Heading>
            <Text as="p" type="supporting" color="secondary" xstyle={qcrmStyles.cardSub}>
              Đối chiếu kết quả chốt doanh thu, pipeline mở và tần suất chăm sóc đầu mối
            </Text>
          </div>
          <div {...stylex.props(qcrmStyles.reportSummaryBadgeRow)}>
            <MessageSquare size={15} strokeWidth={1.75} aria-hidden="true" />
            <Text type="supporting" color="secondary">
              Lượt tương tác đầu mối:
            </Text>
            <Text size="sm" weight="semibold" hasTabularNumbers>
              {formatViCount(interactionCount)}
            </Text>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {`(${formatViCount(scopedContacts.length)} đầu mối)`}
            </Text>
          </div>
        </div>

        {ownerPerformance.length === 0 ? (
          <div {...stylex.props(qcrmStyles.emptyPad)}>
            <EmptyState
              inline
              icon={<BarChart3 size={20} strokeWidth={1.6} aria-hidden="true" />}
              title="Chưa có dữ liệu hiệu suất trong kỳ lọc đã chọn"
              description="Thử mở rộng kỳ lọc hoặc chọn tất cả nhân viên phụ trách để đối chiếu hiệu suất."
            />
          </div>
        ) : (
          <div tabIndex={0} {...stylex.props(qcrmStyles.tableScroll)}>
            <Table
              density="balanced"
              dividers="rows"
              aria-label="Hiệu suất theo nhân viên phụ trách"
            >
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell>Nhân viên phụ trách</TableHeaderCell>
                  <TableHeaderCell>Cơ hội mở</TableHeaderCell>
                  <TableHeaderCell>Đã chốt</TableHeaderCell>
                  <TableHeaderCell>Doanh thu chốt</TableHeaderCell>
                  <TableHeaderCell>Pipeline mở</TableHeaderCell>
                  <TableHeaderCell>Tỷ lệ thắng</TableHeaderCell>
                  <TableHeaderCell>Tương tác</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ownerPerformance.map((row) => (
                  <TableRow key={row.name}>
                    <TableCell>
                      <HStack gap={2} vAlign="center">
                        <Avatar name={row.name} size="sm" tooltip={false} />
                        <Text size="sm" weight="semibold">
                          {row.name}
                        </Text>
                      </HStack>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" hasTabularNumbers>
                        {formatViCount(row.openCount)}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" hasTabularNumbers>
                        {formatViCount(row.wonCount)}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" weight="semibold" hasTabularNumbers>
                        {formatVnd(row.wonVnd)}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" hasTabularNumbers>
                        {formatVnd(row.pipelineVnd)}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" hasTabularNumbers>
                        {`${row.winRatePct}%`}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" hasTabularNumbers>
                        {formatViCount(row.interactions)}
                      </Text>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </section>
  );
}
