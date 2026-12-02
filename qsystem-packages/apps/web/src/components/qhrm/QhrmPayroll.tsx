'use client';

import * as React from 'react';
import {
  Banknote,
  Calculator,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  FileSpreadsheet,
  Info,
  Lock,
  Plus,
  Save,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type { HrmPayrollStatus, MeResponse } from '@qsystem/contracts';
import {
  DetailDrawer,
  EmptyState,
  KpiGrid,
  PageHeader,
  WorkspaceSkeleton,
  toast,
} from '../ui';
import { qhrmStyles } from './qhrm.styles';
import {
  formatVnd,
  generateHrmPayroll,
  getHrmPayroll,
  HRM_PAYROLL_STATUS_LABELS,
  updateHrmPayrollStatus,
  updateHrmPayslip,
  type HrmPayrollPeriodItem,
  type HrmPayslipItem,
} from '../../lib/adapters/hrm.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function statusBadgeVariant(status: HrmPayrollStatus): BadgeVariant {
  if (status === 'PAID') return 'success';
  if (status === 'FINALIZED') return 'info';
  return 'warning';
}

function defaultMonthString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

const PAYROLL_POLICY_RULES: ReadonlyArray<{
  id: string;
  label: string;
  value: string;
  detail: string;
}> = [
  {
    id: 'emp-ins',
    label: 'BH người lao động',
    value: '10,5%',
    detail: 'BHXH 8% · BHYT 1,5% · BHTN 1%',
  },
  {
    id: 'er-ins',
    label: 'BH doanh nghiệp',
    value: '21,5%',
    detail: 'BHXH 17,5% · BHYT 3% · BHTN 1%',
  },
  {
    id: 'ot-rate',
    label: 'Hệ số tăng ca (OT)',
    value: '150% / 200% / 300%',
    detail: 'Ngày thường · Cuối tuần · Lễ, Tết',
  },
  {
    id: 'pit-tax',
    label: 'Thuế TNCN lũy tiến',
    value: '7 bậc (5%–35%)',
    detail: 'Giảm trừ 11 tr + 4,4 tr/NPT',
  },
];

const PAYROLL_PAGE_SIZE = 10;

export interface QhrmPayrollProps {
  me: MeResponse;
}

export function QhrmPayroll({ me }: QhrmPayrollProps) {
  const canManage = me.role === 'DIRECTOR' || me.role === 'MANAGER';
  const isDirector = me.role === 'DIRECTOR';

  const [month, setMonth] = React.useState(defaultMonthString);
  const [period, setPeriod] = React.useState<HrmPayrollPeriodItem | null>(null);
  const [payslips, setPayslips] = React.useState<HrmPayslipItem[]>([]);
  const [history, setHistory] = React.useState<NonNullable<Awaited<ReturnType<typeof getHrmPayroll>>['history']>>([]);
  const [loading, setLoading] = React.useState(true);
  const [generating, setGenerating] = React.useState(false);
  const [updatingStatus, setUpdatingStatus] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [page, setPage] = React.useState(1);

  const [selectedSlipId, setSelectedSlipId] = React.useState<string | null>(null);
  const [baseDraft, setBaseDraft] = React.useState('0');
  const [allowanceDraft, setAllowanceDraft] = React.useState('0');
  const [bonusDraft, setBonusDraft] = React.useState('0');
  const [deductionDraft, setDeductionDraft] = React.useState('0');
  const [notesDraft, setNotesDraft] = React.useState('');
  const [savingSlip, setSavingSlip] = React.useState(false);

  const tableCaptionId = React.useId();

  const loadPayroll = React.useCallback((targetMonth: string) => {
    setLoading(true);
    void getHrmPayroll(targetMonth)
      .then((res) => {
        setPeriod(res.period);
        setPayslips(res.payslips);
        setHistory(res.history ?? []);
      })
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    setPage(1);
    loadPayroll(month);
  }, [month, loadPayroll]);

  const filteredPayslips = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return payslips;
    return payslips.filter((slip) =>
      `${slip.employeeName} ${slip.employeeCode ?? ''} ${slip.departmentName ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [payslips, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredPayslips.length / PAYROLL_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visiblePayslips = React.useMemo(() => {
    const start = (safePage - 1) * PAYROLL_PAGE_SIZE;
    return filteredPayslips.slice(start, start + PAYROLL_PAGE_SIZE);
  }, [filteredPayslips, safePage]);

  const selectedSlip = React.useMemo(
    () => (selectedSlipId ? (payslips.find((s) => s.id === selectedSlipId) ?? null) : null),
    [selectedSlipId, payslips],
  );

  React.useEffect(() => {
    if (!selectedSlip) return;
    setBaseDraft(String(selectedSlip.baseSalaryVnd));
    setAllowanceDraft(String(selectedSlip.allowanceVnd));
    setBonusDraft(String(selectedSlip.bonusVnd));
    setDeductionDraft(String(selectedSlip.otherDeductionVnd));
    setNotesDraft(selectedSlip.notes ?? '');
  }, [selectedSlip]);

  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await generateHrmPayroll(month);
      setPeriod(res.period);
      setPayslips(res.payslips);
      setHistory(res.history ?? []);
      toast.success(`Đã tính bảng lương tháng ${month} (${res.payslips.length} phiếu lương)`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setGenerating(false);
    }
  }

  async function handleStatusChange(nextStatus: HrmPayrollStatus) {
    setUpdatingStatus(true);
    try {
      const res = await updateHrmPayrollStatus(month, nextStatus);
      setPeriod(res.period);
      setPayslips(res.payslips);
      setHistory(res.history ?? []);
      toast.success(
        nextStatus === 'FINALIZED'
          ? `Đã chốt bảng lương tháng ${month}`
          : `Đã đánh dấu chi trả bảng lương tháng ${month}`,
      );
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleSavePayslip(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedSlip) return;
    setSavingSlip(true);
    try {
      const updated = await updateHrmPayslip(selectedSlip.id, {
        baseSalaryVnd: Math.max(0, Math.round(Number(baseDraft) || 0)),
        allowanceVnd: Math.max(0, Math.round(Number(allowanceDraft) || 0)),
        bonusVnd: Math.max(0, Math.round(Number(bonusDraft) || 0)),
        otherDeductionVnd: Math.max(0, Math.round(Number(deductionDraft) || 0)),
        notes: notesDraft.trim() || null,
      });
      setPayslips((cur) => cur.map((s) => (s.id === updated.id ? updated : s)));
      // Reload period totals from server so KPI summary stays exact
      const refreshed = await getHrmPayroll(month);
      setPeriod(refreshed.period);
      setPayslips(refreshed.payslips);
      toast.success(`Đã cập nhật phiếu lương ${updated.employeeName}`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingSlip(false);
    }
  }

  function handleExportCsv() {
    if (payslips.length === 0) {
      toast.info('Chưa có phiếu lương để xuất');
      return;
    }
    const headers = [
      'Mã NV',
      'Họ tên',
      'Phòng ban',
      'Công chuẩn',
      'Ngày công',
      'Lương cơ bản',
      'Phụ cấp',
      'Giờ OT',
      'Lương OT',
      'Thưởng',
      'Tổng Gross',
      'BHXH NLĐ (8%)',
      'BHYT NLĐ (1.5%)',
      'BHTN NLĐ (1%)',
      'Tổng BH NLĐ (10.5%)',
      'Số NPT',
      'Thu nhập tính thuế',
      'Thuế TNCN',
      'Khấu trừ khác',
      'Thực lĩnh (Net)',
      'BH phần DN (21.5%)',
      'Ngân hàng',
      'Số tài khoản',
    ];
    const escapeCell = (v: string | number | null) => {
      const s = v === null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = payslips.map((s) =>
      [
        s.employeeCode ?? '',
        s.employeeName,
        s.departmentName ?? '',
        s.standardWorkDays,
        s.workedDays,
        s.baseSalaryVnd,
        s.allowanceVnd,
        s.otHours,
        s.overtimePayVnd,
        s.bonusVnd,
        s.grossSalaryVnd,
        s.empBhxhVnd,
        s.empBhytVnd,
        s.empBhtnVnd,
        s.empInsuranceTotalVnd,
        s.dependentsCount,
        s.taxableIncomeVnd,
        s.pitTaxVnd,
        s.otherDeductionVnd,
        s.netSalaryVnd,
        s.erInsuranceTotalVnd,
        s.bankName ?? '',
        s.bankAccount ?? '',
      ]
        .map(escapeCell)
        .join(','),
    );
    const csv = `\uFEFF${headers.map(escapeCell).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bang-luong-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Đã xuất bang-luong-${month}.csv`);
  }

  // Compute scoped totals from visible payslips (matches full period for Director, scoped team/self for Manager/Employee)
  const totals = React.useMemo(
    () =>
      payslips.reduce(
        (acc, s) => {
          acc.gross += Number(s.grossSalaryVnd);
          acc.net += Number(s.netSalaryVnd);
          acc.erIns += Number(s.erInsuranceTotalVnd);
          acc.pit += Number(s.pitTaxVnd);
          return acc;
        },
        { gross: 0, net: 0, erIns: 0, pit: 0 },
      ),
    [payslips],
  );

  const canEditDraft = canManage && period?.status === 'DRAFT';

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <PageHeader
        title="Bảng lương & Phiếu lương"
        subtitle="Tổng hợp kỳ lương, khấu trừ bảo hiểm và thuế TNCN theo quy định Luật Lao động Việt Nam."
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="month"
              aria-label="Chọn kỳ lương"
              value={month}
              onChange={(e) => {
                if (e.target.value) setMonth(e.target.value);
              }}
              className="qhrm-field-control"
              style={{ width: 'auto' }}
            />
            {period ? (
              <>
                <Badge
                  variant={statusBadgeVariant(period.status)}
                  label={HRM_PAYROLL_STATUS_LABELS[period.status]}
                />
                <Badge
                  variant="neutral"
                  label={
                    period.totalsScope === 'COMPANY'
                      ? 'Phạm vi: Toàn công ty'
                      : period.totalsScope === 'DEPARTMENT'
                        ? 'Phạm vi: Phòng ban'
                        : 'Phạm vi: Cá nhân'
                  }
                />
              </>
            ) : null}
            {canManage && (!period || period.status === 'DRAFT') ? (
              <Button
                variant="primary"
                size="sm"
                icon={<Calculator size={15} />}
                label={
                  generating
                    ? 'Đang tính lương...'
                    : period
                      ? 'Tính lại bảng lương'
                      : 'Tạo bảng lương'
                }
                isDisabled={generating}
                onClick={() => void handleGenerate()}
              />
            ) : null}
            {isDirector && period?.status === 'DRAFT' ? (
              <Button
                variant="secondary"
                size="sm"
                icon={<Lock size={15} />}
                label={updatingStatus ? 'Đang chốt...' : 'Chốt bảng lương'}
                isDisabled={updatingStatus}
                onClick={() => void handleStatusChange('FINALIZED')}
              />
            ) : null}
            {isDirector && period?.status === 'FINALIZED' ? (
              <Button
                variant="primary"
                size="sm"
                icon={<CheckCircle2 size={15} />}
                label={updatingStatus ? 'Đang cập nhật...' : 'Đánh dấu đã chi trả'}
                isDisabled={updatingStatus}
                onClick={() => void handleStatusChange('PAID')}
              />
            ) : null}
            {payslips.length > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                icon={<Download size={15} />}
                label="Xuất CSV"
                onClick={handleExportCsv}
              />
            ) : null}
          </div>
        }
      />

      <Card padding={4}>
        <div
          aria-label="Thông số tính lương theo Luật Việt Nam"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))',
            gap: 12,
          }}
        >
          {PAYROLL_POLICY_RULES.map((rule) => (
            <div
              key={rule.id}
              style={{
                display: 'grid',
                gap: 4,
                padding: '10px 12px',
                borderRadius: 'var(--radius-element, 8px)',
                border: '1px solid var(--color-border)',
                background: 'var(--color-background-muted)',
                minWidth: 0,
              }}
            >
              <Text type="supporting" color="secondary">
                {rule.label}
              </Text>
              <Text size="base" weight="semibold" hasTabularNumbers>
                {rule.value}
              </Text>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {rule.detail}
              </Text>
            </div>
          ))}
        </div>
      </Card>

      <Banner
        status="info"
        title={`Kỳ lương tháng ${month.split('-').reverse().join('/')}`}
        description="Kiểm tra dữ liệu chấm công, hợp đồng, phụ cấp và bảo hiểm trước khi lập bảng lương."
      />

      {period ? (
        <KpiGrid
          ariaLabel={`Tổng hợp kỳ lương tháng ${month}`}
          items={[
            {
              id: 'payroll-gross',
              label: 'Tổng quỹ lương (Gross)',
              value: formatVnd(totals.gross),
              note: `${payslips.length} nhân sự · ${period.standardWorkDays} ngày công chuẩn`,
              icon: <Banknote size={16} strokeWidth={1.6} />,
              tone: 'accent',
            },
            {
              id: 'payroll-net',
              label: 'Tổng thực lĩnh (Net)',
              value: formatVnd(totals.net),
              note: 'Sau BHXH/BHYT/BHTN & thuế TNCN',
              icon: <CheckSquare size={16} strokeWidth={1.6} />,
              tone: 'success',
            },
            {
              id: 'payroll-er-ins',
              label: 'BH phần doanh nghiệp (21.5%)',
              value: formatVnd(totals.erIns),
              note: 'BHXH 17.5% · BHYT 3% · BHTN 1%',
              icon: <ShieldCheck size={16} strokeWidth={1.6} />,
              tone: 'info',
            },
            {
              id: 'payroll-pit',
              label: 'Tổng thuế TNCN khấu trừ',
              value: formatVnd(totals.pit),
              note: 'Biểu thuế lũy tiến 7 bậc (5%–35%)',
              icon: <Calculator size={16} strokeWidth={1.6} />,
              tone: 'warning',
            },
          ]}
        />
      ) : null}

      <Card padding={0}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '14px 20px',
            borderBottom: '1px solid var(--color-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
            <Heading level={2}>{`Bảng lương tháng ${month.split('-').reverse().join('/')}`}</Heading>
            {period ? (
              <Badge
                variant={statusBadgeVariant(period.status)}
                label={HRM_PAYROLL_STATUS_LABELS[period.status]}
              />
            ) : null}
          </div>
          {payslips.length > 0 ? (
            <div style={{ flex: '0 1 240px', width: 'min(100%, 240px)', minWidth: 0 }}>
              <TextInput
                type="search"
                label="Tìm nhân sự trong bảng lương"
                isLabelHidden
                size="sm"
                width="100%"
                hasClear
                startIcon={<Search size={14} strokeWidth={1.6} aria-hidden="true" />}
                value={searchQuery}
                onChange={(val) => {
                  setSearchQuery(val);
                  setPage(1);
                }}
                placeholder="Tìm nhân sự, phòng ban"
              />
            </div>
          ) : null}
        </div>
        {loading ? (
          <div style={{ padding: 20 }}>
            <WorkspaceSkeleton
              kpiCount={0}
              tableColumns={['Nhân sự', 'Công & OT', 'Thu nhập (Gross)', 'Khấu trừ', 'Thực lĩnh (Net)', 'Thao tác']}
              rows={4}
              label="Đang tải bảng lương"
            />
          </div>
        ) : !period || payslips.length === 0 ? (
          <EmptyState
            inline
            icon={<Banknote size={20} strokeWidth={1.6} aria-hidden="true" />}
            title="Chưa có bảng lương tháng này"
            description={
              canManage
                ? 'Tạo kỳ lương mới để tổng hợp dữ liệu, rà soát và chốt bảng lương.'
                : 'Phòng nhân sự chưa khởi tạo kỳ lương cho tháng này.'
            }
            action={
              canManage ? (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus size={15} strokeWidth={1.6} aria-hidden="true" />}
                  label={generating ? 'Đang tính lương...' : 'Tạo bảng lương'}
                  isDisabled={generating}
                  onClick={() => void handleGenerate()}
                />
              ) : undefined
            }
          />
        ) : filteredPayslips.length === 0 ? (
          <EmptyState
            inline
            icon={<Search size={20} strokeWidth={1.6} aria-hidden="true" />}
            title="Không tìm thấy phiếu lương phù hợp"
            description="Thử từ khóa khác theo tên nhân sự, mã nhân viên hoặc phòng ban."
            action={
              <Button
                variant="secondary"
                size="sm"
                label="Xóa từ khóa"
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
              />
            }
          />
        ) : (
          <>
            <div
              tabIndex={0}
              role="region"
              aria-label={`Bảng lương tháng ${month}`}
              {...stylex.props(qhrmStyles.tableScroll)}
            >
              <Table density="balanced" dividers="rows" aria-label={`Bảng lương tháng ${month}`}>
                <TableHeader>
                  <TableRow isHeaderRow>
                    <TableHeaderCell>Nhân sự</TableHeaderCell>
                    <TableHeaderCell>Công &amp; OT</TableHeaderCell>
                    <TableHeaderCell>Thu nhập (Gross)</TableHeaderCell>
                    <TableHeaderCell>Khấu trừ</TableHeaderCell>
                    <TableHeaderCell>Thực lĩnh (Net)</TableHeaderCell>
                    <TableHeaderCell aria-label="Thao tác" xstyle={qhrmStyles.alignRightCell}>
                      Thao tác
                    </TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visiblePayslips.map((slip) => {
                    const totalDeductions =
                      Number(slip.empInsuranceTotalVnd ?? 0) +
                      Number(slip.pitTaxVnd ?? 0) +
                      Number(slip.otherDeductionVnd ?? 0);
                    const extras = [
                      Number(slip.allowanceVnd ?? 0) > 0 ? `PC ${formatVnd(slip.allowanceVnd)}` : null,
                      Number(slip.overtimePayVnd ?? 0) > 0 ? `OT ${formatVnd(slip.overtimePayVnd)}` : null,
                      Number(slip.bonusVnd ?? 0) > 0 ? `Thưởng ${formatVnd(slip.bonusVnd)}` : null,
                    ].filter(Boolean);
                    return (
                      <TableRow key={slip.id}>
                        <TableCell>
                          <VStack gap={0.5}>
                            <Text size="sm" weight="semibold">{slip.employeeName}</Text>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {[slip.employeeCode, slip.departmentName].filter(Boolean).join(' · ') ||
                                'Nhân sự'}
                            </Text>
                          </VStack>
                        </TableCell>
                        <TableCell>
                          <VStack gap={0.5}>
                            <Text size="sm" weight="medium" hasTabularNumbers>
                              {slip.workedDays}/{slip.standardWorkDays} ngày
                            </Text>
                            {slip.otHours > 0 ? (
                              <Text type="supporting" color="secondary" hasTabularNumbers>
                                {`+${slip.otHours}h OT (${slip.otWeightedHours}h quy đổi)`}
                              </Text>
                            ) : null}
                          </VStack>
                        </TableCell>
                        <TableCell>
                          <VStack gap={0.5}>
                            <Text size="sm" weight="semibold" hasTabularNumbers>
                              {formatVnd(slip.grossSalaryVnd)}
                            </Text>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {extras.length > 0
                                ? `CB ${formatVnd(slip.baseSalaryVnd)} · ${extras.join(' · ')}`
                                : `Lương CB ${formatVnd(slip.baseSalaryVnd)}`}
                            </Text>
                          </VStack>
                        </TableCell>
                        <TableCell>
                          <VStack gap={0.5}>
                            <Text size="sm" weight="medium" hasTabularNumbers>
                              {formatVnd(totalDeductions)}
                            </Text>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {`BH ${formatVnd(slip.empInsuranceTotalVnd)} · TNCN ${formatVnd(slip.pitTaxVnd)}`}
                            </Text>
                          </VStack>
                        </TableCell>
                        <TableCell xstyle={qhrmStyles.nowrapCell}>
                          <Text size="sm" weight="semibold" hasTabularNumbers>
                            {formatVnd(slip.netSalaryVnd)}
                          </Text>
                        </TableCell>
                        <TableCell xstyle={qhrmStyles.alignRightCell}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            icon={<FileSpreadsheet size={14} aria-hidden="true" />}
                            label="Phiếu lương"
                            onClick={() => setSelectedSlipId(slip.id)}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {filteredPayslips.length > PAYROLL_PAGE_SIZE ? (
              <div {...stylex.props(qhrmStyles.footerDividerRow)}>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {`Hiển thị ${(safePage - 1) * PAYROLL_PAGE_SIZE + 1}–${Math.min(
                    safePage * PAYROLL_PAGE_SIZE,
                    filteredPayslips.length,
                  )} trên ${filteredPayslips.length} phiếu lương`}
                </Text>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<ChevronLeft size={14} aria-hidden="true" />}
                    label="Trước"
                    isDisabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  />
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {`Trang ${safePage} / ${totalPages}`}
                  </Text>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<ChevronRight size={14} aria-hidden="true" />}
                    label="Sau"
                    isDisabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  />
                </div>
              </div>
            ) : null}
          </>
        )}
      </Card>

      {period && history.length > 0 ? (
        <Card padding={5}>
          <Heading level={2}>Lịch sử thay đổi kỳ lương</Heading>
          <Text type="supporting" color="secondary">
            Mọi lần tính, chỉnh sửa và chuyển trạng thái đều được ghi nhận cùng người thực hiện.
          </Text>
          <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
            {history.map((entry) => (
              <div key={entry.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <Text size="sm">
                  {entry.action === 'STATUS_CHANGE'
                    ? `Chuyển ${entry.fromStatus ? (HRM_PAYROLL_STATUS_LABELS[entry.fromStatus as keyof typeof HRM_PAYROLL_STATUS_LABELS] ?? entry.fromStatus) : '—'} → ${entry.toStatus ? (HRM_PAYROLL_STATUS_LABELS[entry.toStatus as keyof typeof HRM_PAYROLL_STATUS_LABELS] ?? entry.toStatus) : '—'}`
                    : entry.action === 'UPDATE_PAYSLIP'
                      ? 'Cập nhật phiếu lương'
                      : 'Tính lại bảng lương'}
                  {` · ${entry.actor}`}
                </Text>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {new Date(entry.createdAt).toLocaleString('vi-VN')}
                </Text>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card padding={5}>
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <Heading level={2}>Quy trình xử lý kỳ lương</Heading>
            <Text type="supporting" color="secondary">
              <Info size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 5 }} />
              Luồng chuẩn theo Luật Lao động & Thuế TNCN Việt Nam
            </Text>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))',
              gap: 16,
            }}
          >
            {[
              {
                step: '1. Tạo bảng lương',
                desc: 'Chọn kỳ và tổng hợp chấm công, hợp đồng, OT.',
                icon: <Calendar size={16} strokeWidth={1.6} aria-hidden="true" />,
                done: Boolean(period),
              },
              {
                step: '2. Kiểm tra',
                desc: 'Rà soát kết quả tính BHXH/BHYT/BHTN & thuế TNCN.',
                icon: <CheckSquare size={16} strokeWidth={1.6} aria-hidden="true" />,
                done: period?.status === 'FINALIZED' || period?.status === 'PAID',
              },
              {
                step: '3. Chốt & xuất',
                desc: 'Xác nhận chi trả và xuất phiếu lương CSV.',
                icon: <Download size={16} strokeWidth={1.6} aria-hidden="true" />,
                done: period?.status === 'PAID',
              },
            ].map((item) => (
              <div
                key={item.step}
                style={{
                  display: 'grid',
                  gap: 8,
                  padding: 14,
                  borderRadius: 10,
                  border: `1px solid ${item.done ? 'var(--color-border-emphasized)' : 'var(--color-border)'}`,
                  background: 'var(--color-background-muted)',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: 'var(--color-accent-muted)',
                    color: 'var(--color-icon-accent)',
                  }}
                >
                  {item.icon}
                </span>
                <Text size="sm" weight="semibold">
                  {item.step}
                </Text>
                <Text type="supporting" color="secondary">
                  {item.desc}
                </Text>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <DetailDrawer
        open={Boolean(selectedSlip)}
        onOpenChange={(open) => {
          if (!open) setSelectedSlipId(null);
        }}
        title={selectedSlip ? `Phiếu lương · ${selectedSlip.employeeName}` : 'Phiếu lương'}
        subtitle={
          selectedSlip
            ? `Kỳ lương ${month} · ${[selectedSlip.employeeCode, selectedSlip.departmentName].filter(Boolean).join(' · ') || 'QSystem HRM'}`
            : undefined
        }
      >
        {selectedSlip ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <section className="qhrm-drawer-section">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <Text as="p" size="sm" color="secondary">
                    Thực lĩnh chuyển khoản (Net)
                  </Text>
                  <Heading level={2}>{formatVnd(selectedSlip.netSalaryVnd)}</Heading>
                </div>
                {period ? (
                  <Badge
                    variant={statusBadgeVariant(period.status)}
                    label={HRM_PAYROLL_STATUS_LABELS[period.status]}
                  />
                ) : null}
              </div>
              {selectedSlip.bankName || selectedSlip.bankAccount ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 13,
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  <CreditCard size={14} aria-hidden="true" />
                  <span>
                    {[selectedSlip.bankName, selectedSlip.bankAccount].filter(Boolean).join(' · ')}
                  </span>
                </div>
              ) : null}
            </section>

            <section className="qhrm-drawer-section">
              <Heading level={3}>1. Thu nhập trước khấu trừ (Gross)</Heading>
              <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                <RowLine label="Lương cơ bản hợp đồng" value={formatVnd(selectedSlip.baseSalaryVnd)} />
                <RowLine label="Phụ cấp" value={formatVnd(selectedSlip.allowanceVnd)} />
                <RowLine
                  label={`Lương làm thêm giờ (${selectedSlip.otHours}h thực tế / ${selectedSlip.otWeightedHours}h quy đổi)`}
                  value={formatVnd(selectedSlip.overtimePayVnd)}
                />
                <RowLine label="Thưởng & khoản bổ sung" value={formatVnd(selectedSlip.bonusVnd)} />
                <RowLine
                  label="Tổng thu nhập Gross"
                  value={formatVnd(selectedSlip.grossSalaryVnd)}
                  bold
                />
              </div>
            </section>

            <section className="qhrm-drawer-section">
              <Heading level={3}>2. Bảo hiểm bắt buộc (Trần đóng: 46.800.000 đ)</Heading>
              <Text as="p" size="sm" color="secondary">
                Mức lương đóng BH: {formatVnd(selectedSlip.insuranceBaseVnd)}
              </Text>
              <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                <RowLine label="BHXH người lao động (8%)" value={`-${formatVnd(selectedSlip.empBhxhVnd)}`} />
                <RowLine label="BHYT người lao động (1.5%)" value={`-${formatVnd(selectedSlip.empBhytVnd)}`} />
                <RowLine label="BHTN người lao động (1%)" value={`-${formatVnd(selectedSlip.empBhtnVnd)}`} />
                <RowLine
                  label="Tổng bảo hiểm trừ vào lương (10.5%)"
                  value={`-${formatVnd(selectedSlip.empInsuranceTotalVnd)}`}
                  bold
                />
                <hr style={{ border: 0, borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />
                <RowLine
                  label="Phần doanh nghiệp đóng thêm (BHXH 17.5% · BHYT 3% · BHTN 1%)"
                  value={formatVnd(selectedSlip.erInsuranceTotalVnd)}
                />
              </div>
            </section>

            <section className="qhrm-drawer-section">
              <Heading level={3}>3. Thuế TNCN lũy tiến 7 bậc & Khấu trừ</Heading>
              <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                <RowLine
                  label="Giảm trừ gia cảnh bản thân"
                  value={formatVnd(selectedSlip.personalDeductionVnd)}
                />
                <RowLine
                  label={`Giảm trừ người phụ thuộc (${selectedSlip.dependentsCount} NPT × 4.400.000 đ)`}
                  value={formatVnd(selectedSlip.dependentDeductionVnd)}
                />
                <RowLine
                  label="Thu nhập tính thuế TNCN"
                  value={formatVnd(selectedSlip.taxableIncomeVnd)}
                />
                <RowLine
                  label="Thuế TNCN phải nộp"
                  value={`-${formatVnd(selectedSlip.pitTaxVnd)}`}
                  bold
                />
                <RowLine
                  label="Khấu trừ khác"
                  value={`-${formatVnd(selectedSlip.otherDeductionVnd)}`}
                />
                <RowLine
                  label="Thực lĩnh (Net)"
                  value={formatVnd(selectedSlip.netSalaryVnd)}
                  bold
                />
              </div>
            </section>

            {canEditDraft ? (
              <section className="qhrm-drawer-section">
                <Heading level={3}>Điều chỉnh phiếu lương (Bản nháp)</Heading>
                <Text as="p" size="sm" color="secondary">
                  Thay đổi sẽ tự động tính lại BHXH/BHYT/BHTN, thuế TNCN 7 bậc và tổng quỹ lương kỳ này.
                </Text>
                <form
                  onSubmit={(e) => void handleSavePayslip(e)}
                  style={{ display: 'grid', gap: 10 }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: 10 }}>
                    <TextInput
                      label="Lương cơ bản (VNĐ)"
                      value={baseDraft}
                      onChange={setBaseDraft}
                    />
                    <TextInput
                      label="Phụ cấp (VNĐ)"
                      value={allowanceDraft}
                      onChange={setAllowanceDraft}
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: 10 }}>
                    <TextInput
                      label="Thưởng (VNĐ)"
                      value={bonusDraft}
                      onChange={setBonusDraft}
                    />
                    <TextInput
                      label="Khấu trừ khác (VNĐ)"
                      value={deductionDraft}
                      onChange={setDeductionDraft}
                    />
                  </div>
                  <TextInput
                    label="Ghi chú phiếu lương"
                    value={notesDraft}
                    onChange={setNotesDraft}
                    placeholder="VD: Thưởng hoàn thành dự án Q4"
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      icon={<Save size={14} aria-hidden="true" />}
                      label={savingSlip ? 'Đang lưu...' : 'Lưu & tính lại'}
                      isDisabled={savingSlip}
                    />
                  </div>
                </form>
              </section>
            ) : selectedSlip.notes ? (
              <section className="qhrm-drawer-section">
                <Heading level={3}>Ghi chú</Heading>
                <Text as="p" size="sm" color="secondary">
                  {selectedSlip.notes}
                </Text>
              </section>
            ) : null}
          </div>
        ) : null}
      </DetailDrawer>
    </div>
  );
}

function RowLine({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
      <span style={{ color: bold ? 'inherit' : 'var(--color-text-secondary)', fontWeight: bold ? 600 : 400 }}>
        {label}
      </span>
      <span style={{ fontWeight: bold ? 700 : 500, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </span>
    </div>
  );
}
