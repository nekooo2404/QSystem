'use client';

import * as React from 'react';
import {
  BarChart3,
  Calendar,
  CheckSquare,
  Clock,
  Download,
  LogIn,
  LogOut,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector, type SelectorProps } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TimeInput } from '@astryxdesign/core/TimeInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { addLocalDaysIso, formatDdMmYyyy, getLocalDateIso } from '../../lib/date';
import { DetailDrawer, EmptyState, KpiGrid, PageHeader, toast } from '../ui';
import {
  HrmMonthlyTimesheetPanel,
  HrmShiftsAndOvertimePanel,
} from './HrmAttendanceAdvanced';
import {
  SHIFT_END_HM,
  SHIFT_START_HM,
  computeWorkedHours,
  deriveAttendanceStatus,
  formatDateTimeLabel,
  formatWorkedHours,
  formatWorkedHoursSum,
} from './qhrm.storage';
import { qhrmStyles } from './qhrm.styles';
import type { AttendanceRecord, AttendanceStatus, Department, OrgUser } from './qhrm.types';

type SelectorOptionItem = SelectorProps['options'][number];
type TimeInputValue = React.ComponentProps<typeof TimeInput>['value'];

type PeriodFilter = 'today' | 'yesterday' | 'week' | 'all';

const STATUS_OPTIONS: SelectorOptionItem[] = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: 'Đúng giờ', label: 'Đúng giờ' },
  { value: 'Đi muộn', label: 'Đi muộn' },
  { value: 'Về sớm', label: 'Về sớm' },
  { value: 'Nghỉ phép', label: 'Nghỉ phép' },
  { value: 'Chưa chấm công', label: 'Chưa chấm công' },
];

const EDITABLE_STATUS_OPTIONS: SelectorOptionItem[] = [
  { value: 'Đúng giờ', label: 'Đúng giờ' },
  { value: 'Đi muộn', label: 'Đi muộn' },
  { value: 'Về sớm', label: 'Về sớm' },
  { value: 'Nghỉ phép', label: 'Nghỉ phép' },
  { value: 'Chưa chấm công', label: 'Chưa chấm công' },
];

function statusBadgeVariant(status: AttendanceStatus): BadgeVariant {
  switch (status) {
    case 'Đúng giờ':
      return 'success';
    case 'Đi muộn':
      return 'error';
    case 'Về sớm':
      return 'warning';
    case 'Nghỉ phép':
      return 'info';
    default:
      return 'neutral';
  }
}

function csvEscape(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export interface QhrmAttendanceProps {
  me: MeResponse;
  users: OrgUser[];
  departments: Department[];
  records: AttendanceRecord[];
  onCheckIn: () => void;
  onCheckOut: () => void;
  onUpdateRecord: (
    recordId: string,
    patch: {
      checkIn: string | null;
      checkOut: string | null;
      status: AttendanceStatus;
      note: string;
    },
  ) => void;
}

export function QhrmAttendance({
  me,
  users,
  departments,
  records,
  onCheckIn,
  onCheckOut,
  onUpdateRecord,
}: QhrmAttendanceProps) {
  const todayIso = getLocalDateIso();
  const yesterdayIso = addLocalDaysIso(-1);
  const weekStartIso = addLocalDaysIso(-6);

  const [period, setPeriod] = React.useState<PeriodFilter>('today');
  const [deptFilter, setDeptFilter] = React.useState<string>('all');
  const [statusFilter, setStatusFilter] = React.useState<string>('all');
  const [search, setSearch] = React.useState('');
  const [selectedRecordId, setSelectedRecordId] = React.useState<string | null>(null);
  const [attTab, setAttTab] = React.useState<'daily' | 'monthly' | 'shifts_ot'>('daily');

  const canManage = me.role === 'DIRECTOR' || me.role === 'MANAGER';
  const myTodayRecord = records.find((r) => r.employeeId === me.id && r.dateIso === todayIso) ?? null;

  const periodOptions = React.useMemo<SelectorOptionItem[]>(
    () => [
      { value: 'today', label: `Hôm nay (${formatDdMmYyyy(todayIso)})` },
      { value: 'yesterday', label: `Hôm qua (${formatDdMmYyyy(yesterdayIso)})` },
      { value: 'week', label: '7 ngày gần nhất' },
      { value: 'all', label: 'Tất cả ngày công' },
    ],
    [todayIso, yesterdayIso],
  );

  const deptOptions = React.useMemo<SelectorOptionItem[]>(
    () => [
      { value: 'all', label: 'Tất cả phòng ban' },
      ...departments.map((dept) => ({ value: dept.id, label: dept.name })),
    ],
    [departments],
  );

  const periodRecords = React.useMemo(() => {
    return records.filter((rec) => {
      if (period === 'today') return rec.dateIso === todayIso;
      if (period === 'yesterday') return rec.dateIso === yesterdayIso;
      if (period === 'week') return rec.dateIso >= weekStartIso && rec.dateIso <= todayIso;
      return true;
    });
  }, [records, period, todayIso, yesterdayIso, weekStartIso]);

  const filteredRecords = React.useMemo(() => {
    const needle = search.trim().toLowerCase();
    return periodRecords.filter((rec) => {
      if (deptFilter !== 'all' && rec.departmentId !== deptFilter) return false;
      if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
      if (!needle) return true;
      return (
        rec.employeeCode.toLowerCase().includes(needle) ||
        rec.employeeName.toLowerCase().includes(needle) ||
        rec.departmentName.toLowerCase().includes(needle) ||
        rec.note.toLowerCase().includes(needle)
      );
    });
  }, [periodRecords, deptFilter, statusFilter, search]);

  const kpiScopeRecords = React.useMemo(() => {
    if (deptFilter === 'all') return periodRecords;
    return periodRecords.filter((r) => r.departmentId === deptFilter);
  }, [periodRecords, deptFilter]);

  const onTimeCount = kpiScopeRecords.filter((r) => r.status === 'Đúng giờ').length;
  const lateCount = kpiScopeRecords.filter((r) => r.status === 'Đi muộn').length;
  const leaveCount = kpiScopeRecords.filter((r) => r.status === 'Nghỉ phép').length;
  const unrecordedCount = kpiScopeRecords.filter((r) => r.status === 'Chưa chấm công').length;
  const totalHours = kpiScopeRecords.reduce((sum, r) => sum + (r.workedHours || 0), 0);

  const selectedRecord = selectedRecordId
    ? (records.find((r) => r.id === selectedRecordId) ?? null)
    : null;

  const [draftCheckIn, setDraftCheckIn] = React.useState('');
  const [draftCheckOut, setDraftCheckOut] = React.useState('');
  const [draftStatus, setDraftStatus] = React.useState<AttendanceStatus>('Đúng giờ');
  const [draftNote, setDraftNote] = React.useState('');

  React.useEffect(() => {
    if (!selectedRecord) return;
    setDraftCheckIn(selectedRecord.checkIn ?? '');
    setDraftCheckOut(selectedRecord.checkOut ?? '');
    setDraftStatus(selectedRecord.status);
    setDraftNote(selectedRecord.note);
  }, [selectedRecord]);

  function handleSaveAdjustment(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedRecord) return;
    const normalizedIn = draftCheckIn.trim() ? draftCheckIn.trim() : null;
    const normalizedOut = draftCheckOut.trim() ? draftCheckOut.trim() : null;
    const nextStatus = canManage ? draftStatus : selectedRecord.status;
    onUpdateRecord(selectedRecord.id, {
      checkIn: canManage ? normalizedIn : selectedRecord.checkIn,
      checkOut: canManage ? normalizedOut : selectedRecord.checkOut,
      status: nextStatus,
      note: draftNote.trim(),
    });
    toast.success(`Đã cập nhật chấm công của ${selectedRecord.employeeName}`);
  }

  function handleExportCsv() {
    const headers = [
      'Mã NV',
      'Nhân sự',
      'Phòng ban',
      'Ngày',
      'Giờ vào',
      'Giờ ra',
      'Tổng giờ',
      'Trạng thái',
      'Ghi chú',
    ];
    const lines = [
      headers.map(csvEscape).join(','),
      ...filteredRecords.map((row) =>
        [
          row.employeeCode,
          row.employeeName,
          row.departmentName,
          formatDdMmYyyy(row.dateIso),
          row.checkIn ?? '—',
          row.checkOut ?? '—',
          formatWorkedHours(row.workedHours),
          row.status,
          row.note || '—',
        ]
          .map(csvEscape)
          .join(','),
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cham-cong-${todayIso}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success('Đã xuất bảng chấm công.');
  }

  const currentEmployeeObj = users.find((u) => u.id === me.id);
  const myDeptName =
    departments.find((d) => d.id === (currentEmployeeObj?.departmentId ?? me.departmentId))?.name ??
    'Toàn công ty';

  const hasCheckedIn = Boolean(myTodayRecord?.checkIn);
  const hasCheckedOut = Boolean(myTodayRecord?.checkOut);
  const isOnLeaveToday = myTodayRecord?.status === 'Nghỉ phép';
  const myTodayStatus = myTodayRecord?.status ?? 'Chưa chấm công';

  return (
    <section aria-label="Chấm công" {...stylex.props(qhrmStyles.page)}>
      <PageHeader
        title="Chấm công"
        subtitle={
          <>
            Theo dõi giờ vào/ra, tổng giờ công và trạng thái làm việc theo giờ địa phương (
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {formatDdMmYyyy(todayIso)}
            </Text>
            )
          </>
        }
        actions={
          <Button
            variant="secondary"
            label="Xuất bảng công"
            icon={<Download size={16} strokeWidth={1.5} aria-hidden="true" />}
            onClick={handleExportCsv}
          />
        }
      />

      <TabList
        value={attTab}
        onChange={(val) => setAttTab(val as 'daily' | 'monthly' | 'shifts_ot')}
        size="md"
        aria-label="Phân mục chấm công"
      >
        <Tab id="att-tab-daily" value="daily" label="Chấm công ngày" />
        <Tab id="att-tab-monthly" value="monthly" label="Bảng công tháng" />
        <Tab id="att-tab-shifts-ot" value="shifts_ot" label="Ca làm & Tăng ca (OT)" />
      </TabList>

      {attTab === 'monthly' ? (
        <HrmMonthlyTimesheetPanel />
      ) : attTab === 'shifts_ot' ? (
        <HrmShiftsAndOvertimePanel me={me} />
      ) : (
        <>
          <Card
            padding={5}
            xstyle={qhrmStyles.checkinCard}
            role="region"
            aria-label="Chấm công cá nhân hôm nay"
          >
        <div {...stylex.props(qhrmStyles.checkinGrid)}>
          <VStack gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading level={2}>Chấm công của bạn hôm nay</Heading>
              <Badge variant={statusBadgeVariant(myTodayStatus)} label={myTodayStatus} />
            </HStack>
            <Text as="p" type="supporting" color="secondary" hasTabularNumbers>
              {`${me.name} · ${myDeptName} · Ca hành chính (${SHIFT_START_HM} – ${SHIFT_END_HM}) · Ngày ${formatDdMmYyyy(todayIso)}`}
            </Text>
          </VStack>

          <div {...stylex.props(qhrmStyles.checkinMetrics)}>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                Giờ vào
              </Text>
              <Text type="large" weight="medium" hasTabularNumbers>
                {myTodayRecord?.checkIn ?? '—'}
              </Text>
            </VStack>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                Giờ ra
              </Text>
              <Text type="large" weight="medium" hasTabularNumbers>
                {myTodayRecord?.checkOut ?? '—'}
              </Text>
            </VStack>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                Tổng giờ
              </Text>
              <Text type="large" weight="medium" hasTabularNumbers>
                {myTodayRecord && myTodayRecord.workedHours > 0
                  ? formatWorkedHours(myTodayRecord.workedHours)
                  : '—'}
              </Text>
            </VStack>
          </div>

          <div {...stylex.props(qhrmStyles.checkinActionWrap)}>
            {isOnLeaveToday ? (
              <Text size="sm" color="accent" weight="medium">
                Đang nghỉ phép theo đơn đã duyệt
              </Text>
            ) : !hasCheckedIn ? (
              <Button
                variant="primary"
                label="Chấm công vào ca"
                icon={<LogIn size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={onCheckIn}
              />
            ) : !hasCheckedOut ? (
              <Button
                variant="primary"
                label="Chấm công ra ca"
                icon={<LogOut size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={onCheckOut}
              />
            ) : (
              <Button
                variant="secondary"
                label="Đã hoàn thành ca · Ghi chú"
                onClick={() => {
                  if (myTodayRecord) setSelectedRecordId(myTodayRecord.id);
                }}
              />
            )}
          </div>
        </div>
      </Card>

      <KpiGrid
        ariaLabel="Thống kê chấm công"
        columns={{ minWidth: 210, max: 4 }}
        items={[
          {
            id: 'on-time',
            label: 'Đúng giờ',
            value: onTimeCount,
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Vào ca trước ${SHIFT_START_HM}`}
              </Text>
            ),
            icon: <CheckSquare size={16} strokeWidth={1.6} />,
            tone: 'success',
          },
          {
            id: 'late',
            label: 'Đi muộn',
            value: lateCount,
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Giờ vào sau ${SHIFT_START_HM}`}
              </Text>
            ),
            icon: <Clock size={16} strokeWidth={1.6} />,
            tone: lateCount > 0 ? 'error' : 'neutral',
          },
          {
            id: 'leave',
            label: 'Đang nghỉ phép',
            value: leaveCount,
            note: 'Đơn nghỉ đã duyệt',
            icon: <Calendar size={16} strokeWidth={1.6} />,
            tone: 'info',
          },
          {
            id: 'total-hours',
            label: 'Tổng giờ công',
            value: formatWorkedHoursSum(totalHours),
            note: `Chưa chấm công: ${unrecordedCount}`,
            icon: <BarChart3 size={16} strokeWidth={1.6} />,
            tone: 'accent',
          },
        ]}
      />

      <div {...stylex.props(qhrmStyles.splitBody)}>
        <div {...stylex.props(qhrmStyles.splitMain)}>
          <Card padding={0} xstyle={qhrmStyles.sectionCard}>
            <div {...stylex.props(qhrmStyles.cardHeadBar)}>
              <Heading level={2}>Bảng chấm công</Heading>

              <div {...stylex.props(qhrmStyles.filtersRow)}>
                <div {...stylex.props(qhrmStyles.filterSelectItem)}>
                  <Selector
                    id="att-period-filter"
                    label="Chọn ngày hoặc kỳ chấm công"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    value={period}
                    onChange={(value) => {
                      if (value) setPeriod(value as PeriodFilter);
                    }}
                    options={periodOptions}
                  />
                </div>
                <div {...stylex.props(qhrmStyles.filterSelectItem)}>
                  <Selector
                    id="att-dept-filter"
                    label="Lọc theo phòng ban"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    value={deptFilter}
                    onChange={(value) => {
                      if (value) setDeptFilter(value);
                    }}
                    options={deptOptions}
                  />
                </div>
                <div {...stylex.props(qhrmStyles.filterSelectItem)}>
                  <Selector
                    id="att-status-filter"
                    label="Lọc theo trạng thái chấm công"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    value={statusFilter}
                    onChange={(value) => {
                      if (value) setStatusFilter(value);
                    }}
                    options={STATUS_OPTIONS}
                  />
                </div>
                <div {...stylex.props(qhrmStyles.searchWrap)}>
                  <TextInput
                    type="search"
                    label="Tìm nhân sự chấm công"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    hasClear
                    startIcon={<Search size={15} strokeWidth={1.5} aria-hidden="true" />}
                    value={search}
                    onChange={setSearch}
                    placeholder="Tìm mã NV, nhân sự"
                  />
                </div>
              </div>
            </div>

            {filteredRecords.length === 0 ? (
              <div {...stylex.props(qhrmStyles.emptyPad)}>
                <EmptyState
                  inline
                  icon={<Clock size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title="Không có dữ liệu chấm công"
                  description="Thử thay đổi ngày, phòng ban hoặc trạng thái để tìm bản ghi."
                  action={
                    period !== 'today' || deptFilter !== 'all' || statusFilter !== 'all' || search.trim() ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        label="Xóa bộ lọc"
                        icon={<RotateCcw size={14} strokeWidth={1.6} aria-hidden="true" />}
                        onClick={() => {
                          setPeriod('today');
                          setDeptFilter('all');
                          setStatusFilter('all');
                          setSearch('');
                        }}
                      />
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div {...stylex.props(qhrmStyles.tableScroll)}>
                <Table density="balanced" dividers="rows" hasHover aria-label="Bảng chấm công nhân sự">
                  <TableHeader>
                    <TableRow isHeaderRow>
                      <TableHeaderCell>Mã NV</TableHeaderCell>
                      <TableHeaderCell>Nhân sự</TableHeaderCell>
                      <TableHeaderCell>Phòng ban</TableHeaderCell>
                      <TableHeaderCell>Ngày</TableHeaderCell>
                      <TableHeaderCell>Giờ vào</TableHeaderCell>
                      <TableHeaderCell>Giờ ra</TableHeaderCell>
                      <TableHeaderCell>Tổng giờ</TableHeaderCell>
                      <TableHeaderCell>Trạng thái</TableHeaderCell>
                      <TableHeaderCell>Ghi chú</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRecords.map((row) => {
                      const selected = row.id === selectedRecordId;
                      return (
                        <TableRow
                          key={row.id}
                          data-selected={selected ? 'true' : undefined}
                          xstyle={
                            selected
                              ? [qhrmStyles.clickableRow, qhrmStyles.selectedRow]
                              : [qhrmStyles.clickableRow]
                          }
                          onClick={() => setSelectedRecordId(row.id)}
                        >
                          <TableCell>
                            <Text type="code" size="sm" weight="medium" hasTabularNumbers>
                              {row.employeeCode}
                            </Text>
                          </TableCell>
                          <TableCell>
                            <VStack gap={0.5}>
                              <button
                                type="button"
                                {...stylex.props(qhrmStyles.rowTriggerBtn)}
                                aria-current={selected ? 'true' : undefined}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setSelectedRecordId(row.id);
                                }}
                              >
                                {row.employeeName}
                              </button>
                              <Text type="supporting" color="secondary">
                                {row.employeeEmail}
                              </Text>
                            </VStack>
                          </TableCell>
                          <TableCell>
                            <Text size="sm">{row.departmentName}</Text>
                          </TableCell>
                          <TableCell>
                            <Text size="sm" hasTabularNumbers>
                              {formatDdMmYyyy(row.dateIso)}
                            </Text>
                          </TableCell>
                          <TableCell>
                            <Text size="sm" hasTabularNumbers>
                              {row.checkIn ?? '—'}
                            </Text>
                          </TableCell>
                          <TableCell>
                            <Text size="sm" hasTabularNumbers>
                              {row.checkOut ?? '—'}
                            </Text>
                          </TableCell>
                          <TableCell>
                            <Text size="sm" hasTabularNumbers>
                              {formatWorkedHours(row.workedHours)}
                            </Text>
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusBadgeVariant(row.status)} label={row.status} />
                          </TableCell>
                          <TableCell xstyle={qhrmStyles.truncateCell}>
                            <Text size="sm" color={row.note ? 'primary' : 'secondary'}>
                              {row.note || '—'}
                            </Text>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}

            <div {...stylex.props(qhrmStyles.cardFootBar)}>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Hiển thị ${filteredRecords.length} bản ghi chấm công`}
              </Text>
              <Text type="supporting" color="secondary">
                Chọn một dòng để xem nhật ký vào/ra và ghi chú
              </Text>
            </div>
          </Card>
        </div>

        <DetailDrawer
          open={Boolean(selectedRecord)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setSelectedRecordId(null);
          }}
          title={selectedRecord?.employeeName ?? ''}
          subtitle={
            selectedRecord
              ? `${selectedRecord.employeeCode} · ${selectedRecord.departmentName}`
              : undefined
          }
        >
          {selectedRecord ? (
            <VStack gap={4}>
              <MetadataList>
                <MetadataListItem label="Ngày làm việc">
                  <Text size="sm" hasTabularNumbers>
                    {formatDdMmYyyy(selectedRecord.dateIso)}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Lịch ca tiêu chuẩn">
                  <Text size="sm" hasTabularNumbers>
                    {`${SHIFT_START_HM} – ${SHIFT_END_HM}`}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Giờ vào">
                  <Text size="sm" hasTabularNumbers>
                    {selectedRecord.checkIn ?? 'Chưa ghi nhận'}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Giờ ra">
                  <Text size="sm" hasTabularNumbers>
                    {selectedRecord.checkOut ?? 'Chưa ghi nhận'}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Tổng giờ công">
                  <Text size="sm" hasTabularNumbers>
                    {formatWorkedHours(selectedRecord.workedHours)}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Trạng thái">
                  <Badge
                    variant={statusBadgeVariant(selectedRecord.status)}
                    label={selectedRecord.status}
                  />
                </MetadataListItem>
              </MetadataList>

              <form
                onSubmit={handleSaveAdjustment}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    (event.nativeEvent.isComposing || event.keyCode === 229)
                  ) {
                    event.preventDefault();
                  }
                }}
                {...stylex.props(qhrmStyles.drawerForm)}
              >
                <Heading level={3}>
                  {canManage ? 'Điều chỉnh & ghi chú chấm công' : 'Ghi chú chấm công'}
                </Heading>

                {canManage ? (
                  <>
                    <div {...stylex.props(qhrmStyles.drawerGrid2)}>
                      <TimeInput
                        id="att-edit-in"
                        label="Giờ vào"
                        hourFormat="24h"
                        width="100%"
                        value={(draftCheckIn || undefined) as TimeInputValue}
                        onChange={(next) => {
                          const nextIn = next ?? '';
                          setDraftCheckIn(nextIn);
                          setDraftStatus(
                            deriveAttendanceStatus(nextIn || null, draftCheckOut || null),
                          );
                        }}
                      />
                      <TimeInput
                        id="att-edit-out"
                        label="Giờ ra"
                        hourFormat="24h"
                        width="100%"
                        value={(draftCheckOut || undefined) as TimeInputValue}
                        onChange={(next) => {
                          const nextOut = next ?? '';
                          setDraftCheckOut(nextOut);
                          setDraftStatus(
                            deriveAttendanceStatus(draftCheckIn || null, nextOut || null),
                          );
                        }}
                      />
                    </div>

                    <Selector
                      id="att-edit-status"
                      label="Trạng thái chấm công"
                      width="100%"
                      value={draftStatus}
                      onChange={(value) => {
                        if (value) setDraftStatus(value as AttendanceStatus);
                      }}
                      options={EDITABLE_STATUS_OPTIONS}
                    />
                  </>
                ) : null}

                <TextArea
                  id="att-edit-note"
                  label="Ghi chú"
                  width="100%"
                  rows={3}
                  value={draftNote}
                  onChange={setDraftNote}
                  placeholder="Nhập lý do đi muộn, về sớm hoặc ghi chú công tác"
                />

                <div {...stylex.props(qhrmStyles.drawerActionsEnd)}>
                  <Button type="submit" variant="primary" size="sm" label="Lưu cập nhật" />
                </div>
              </form>

              <Divider />

              <VStack gap={2}>
                <Heading level={3}>Nhật ký vào / ra</Heading>
                {selectedRecord.logs.length === 0 ? (
                  <Text as="p" type="supporting" color="secondary" hasTabularNumbers>
                    {`Chưa có nhật ký chấm công nào cho ngày ${formatDdMmYyyy(selectedRecord.dateIso)}.`}
                  </Text>
                ) : (
                  <ul {...stylex.props(qhrmStyles.logList)}>
                    {selectedRecord.logs.map((entry) => (
                      <li key={entry.id} {...stylex.props(qhrmStyles.logItem)}>
                        <Text size="sm" weight="medium">
                          {entry.action}
                        </Text>
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {`${entry.time || formatDateTimeLabel()} · ${entry.actor}`}
                        </Text>
                      </li>
                    ))}
                  </ul>
                )}
              </VStack>

              {selectedRecord.checkIn && selectedRecord.checkOut ? (
                <Text as="p" type="supporting" color="secondary" hasTabularNumbers>
                  {`Thời gian làm việc tính toán: ${formatWorkedHours(computeWorkedHours(draftCheckIn || selectedRecord.checkIn, draftCheckOut || selectedRecord.checkOut))}`}
                </Text>
              ) : null}
            </VStack>
          ) : null}
        </DetailDrawer>
      </div>
        </>
      )}
    </section>
  );
}
