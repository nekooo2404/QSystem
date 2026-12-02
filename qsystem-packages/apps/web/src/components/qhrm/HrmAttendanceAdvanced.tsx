'use client';

import * as React from 'react';
import { Check, Clock, Download, Plus, Trash2, X } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector, type SelectorProps } from '@astryxdesign/core/Selector';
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
import type { HrmOvertimeDayType, MeResponse } from '@qsystem/contracts';
import { EmptyState, KpiGrid, LoadingSkeleton, toast } from '../ui';
import { qhrmStyles } from './qhrm.styles';

const OT_DAY_TYPE_OPTIONS: SelectorProps['options'] = [
  { value: 'WEEKDAY', label: 'Ngày thường (150%)' },
  { value: 'WEEKEND', label: 'Ngày nghỉ tuần (200%)' },
  { value: 'HOLIDAY', label: 'Ngày lễ, Tết (300%)' },
];
import {
  createHrmOvertime,
  createHrmShift,
  deleteHrmShift,
  getHrmMonthlyTimesheet,
  HRM_OT_DAY_LABELS,
  HRM_REQUEST_STATUS_LABELS,
  listHrmOvertime,
  listHrmShifts,
  reviewHrmOvertime,
  type HrmMonthlyTimesheetRow,
  type HrmOvertimeItem,
  type HrmWorkShiftItem,
} from '../../lib/adapters/hrm.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function defaultMonthYm(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function defaultTodayYmd(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Monthly Timesheet panel following modern-web-guidance: responsive-table. */
export function HrmMonthlyTimesheetPanel() {
  const [month, setMonth] = React.useState(defaultMonthYm);
  const [standardWorkDays, setStandardWorkDays] = React.useState(22);
  const [rows, setRows] = React.useState<HrmMonthlyTimesheetRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const captionId = React.useId();

  const loadTimesheet = React.useCallback((ym: string) => {
    setLoading(true);
    void getHrmMonthlyTimesheet(ym)
      .then((res) => {
        setStandardWorkDays(res.standardWorkDays);
        setRows(res.rows);
      })
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    loadTimesheet(month);
  }, [month, loadTimesheet]);

  const totalPresent = rows.reduce((s, r) => s + r.presentDays, 0);
  const totalLate = rows.reduce((s, r) => s + r.lateCount, 0);
  const totalOt = Number(rows.reduce((s, r) => s + r.approvedOtHours, 0).toFixed(1));
  const totalOtWeighted = Number(rows.reduce((s, r) => s + r.otWeightedHours, 0).toFixed(1));

  function handleExportCsv() {
    const headers = [
      'Nhân sự',
      'Phòng ban',
      'Ca làm',
      'Ngày công',
      'Đi muộn (lần/phút)',
      'Về sớm (lần/phút)',
      'Giờ làm',
      'Giờ OT thực tế',
      'Giờ OT quy đổi',
      'Nghỉ phép',
    ];
    const lines = [
      headers.join(','),
      ...rows.map((r) =>
        [
          `"${r.name.replace(/"/g, '""')}"`,
          `"${(r.departmentName ?? '').replace(/"/g, '""')}"`,
          `"${r.shiftName.replace(/"/g, '""')}"`,
          `${r.presentDays}/${r.standardWorkDays}`,
          `${r.lateCount} (${r.totalLateMinutes}p)`,
          `${r.earlyLeaveCount} (${r.totalEarlyLeaveMinutes}p)`,
          r.totalWorkedHours,
          r.approvedOtHours,
          r.otWeightedHours,
          r.leaveDays,
        ].join(','),
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bang-cong-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div {...stylex.props(qhrmStyles.stackLg)}>
      <Card padding={4}>
        <div {...stylex.props(qhrmStyles.rowBetweenWrap)}>
          <VStack gap={0.5}>
            <Heading level={2}>Bảng công tháng {month}</Heading>
            <Text as="p" size="sm" color="secondary">
              Công chuẩn tháng: {standardWorkDays} ngày · OT quy đổi theo hệ số Điều 98 Bộ luật Lao động VN (150% / 200% / 300%).
            </Text>
          </VStack>
          <HStack align="center" gap={2} wrap="wrap">
            <label {...stylex.props(qhrmStyles.inlineTitleRow)}>
              <Text as="span" size="sm" weight="medium">
                Tháng
              </Text>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="qhrm-field-control"
              />
            </label>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              label="Xuất bảng công CSV"
              icon={<Download size={14} aria-hidden="true" />}
              onClick={handleExportCsv}
            />
          </HStack>
        </div>
      </Card>

      <KpiGrid
        ariaLabel="Tổng hợp bảng công tháng"
        items={[
          { id: 'ts-staff', label: 'Nhân sự theo dõi', value: rows.length, note: `Tháng ${month}` },
          { id: 'ts-days', label: 'Tổng ngày công', value: totalPresent, note: `Chuẩn ${standardWorkDays} ngày/người` },
          { id: 'ts-late', label: 'Lượt đi muộn', value: totalLate, note: 'Tính sau phút ân hạn' },
          { id: 'ts-ot', label: 'Giờ OT đã duyệt', value: `${totalOt}h`, note: `Quy đổi: ${totalOtWeighted}h` },
        ]}
      />

      <Card padding={0}>
        {loading ? (
          <div {...stylex.props(qhrmStyles.paddedBox)}>
            <LoadingSkeleton rows={4} label="Đang tổng hợp bảng công tháng" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState inline title="Chưa có dữ liệu bảng công cho tháng này" />
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label={`Bảng công tổng hợp tháng ${month}`}
            {...stylex.props(qhrmStyles.tableScroll)}
          >
            <Table density="balanced" dividers="rows" aria-label={`Bảng công tổng hợp tháng ${month}`}>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell>Nhân sự</TableHeaderCell>
                  <TableHeaderCell>Phòng ban</TableHeaderCell>
                  <TableHeaderCell>Ca làm việc</TableHeaderCell>
                  <TableHeaderCell>Ngày công</TableHeaderCell>
                  <TableHeaderCell>Đi muộn</TableHeaderCell>
                  <TableHeaderCell>Về sớm</TableHeaderCell>
                  <TableHeaderCell>Giờ làm</TableHeaderCell>
                  <TableHeaderCell>Tăng ca (OT)</TableHeaderCell>
                  <TableHeaderCell>Nghỉ phép</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.userId}>
                    <TableCell>
                      <VStack gap={0.5}>
                        <Text size="sm" weight="medium">{r.name}</Text>
                        {r.employeeCode ? (
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {r.employeeCode}
                          </Text>
                        ) : null}
                      </VStack>
                    </TableCell>
                    <TableCell><Text size="sm">{r.departmentName ?? '—'}</Text></TableCell>
                    <TableCell><Text size="sm">{r.shiftName}</Text></TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>{r.presentDays}/{r.standardWorkDays}</Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>
                        {r.lateCount > 0 ? `${r.lateCount} lần (${r.totalLateMinutes}p)` : '0'}
                      </Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>
                        {r.earlyLeaveCount > 0
                          ? `${r.earlyLeaveCount} lần (${r.totalEarlyLeaveMinutes}p)`
                          : '0'}
                      </Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>{r.totalWorkedHours}h</Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>
                        {r.approvedOtHours > 0
                          ? `${r.approvedOtHours}h (quy đổi ${r.otWeightedHours}h)`
                          : '0h'}
                      </Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>{r.leaveDays} ngày</Text>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Work Shifts & Overtime Requests (VN Labor Law Art. 98) management panel. */
export function HrmShiftsAndOvertimePanel({ me }: { me: MeResponse }) {
  const canManage = me.role === 'DIRECTOR' || me.role === 'MANAGER';
  const [shifts, setShifts] = React.useState<HrmWorkShiftItem[]>([]);
  const [otList, setOtList] = React.useState<HrmOvertimeItem[]>([]);
  const [loading, setLoading] = React.useState(true);

  // Create Shift form
  const [shiftName, setShiftName] = React.useState('');
  const [shiftStart, setShiftStart] = React.useState('08:00');
  const [shiftEnd, setShiftEnd] = React.useState('17:00');
  const [graceLate, setGraceLate] = React.useState('10');

  // Create OT form
  const [otDate, setOtDate] = React.useState(defaultTodayYmd);
  const [otStart, setOtStart] = React.useState('18:00');
  const [otEnd, setOtEnd] = React.useState('20:00');
  const [otDayType, setOtDayType] = React.useState<HrmOvertimeDayType>('WEEKDAY');
  const [otReason, setOtReason] = React.useState('');

  const loadAll = React.useCallback(() => {
    setLoading(true);
    void Promise.all([listHrmShifts(), listHrmOvertime()])
      .then(([s, o]) => {
        setShifts(s);
        setOtList(o);
      })
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleAddShift(event: React.FormEvent) {
    event.preventDefault();
    if (!shiftName.trim()) return;
    try {
      const created = await createHrmShift({
        name: shiftName.trim(),
        startTime: shiftStart,
        endTime: shiftEnd,
        graceLateMinutes: Number(graceLate) || 10,
      });
      setShifts((cur) => [...cur, created]);
      setShiftName('');
      toast.success('Đã tạo ca làm việc mới');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleSubmitOt(event: React.FormEvent) {
    event.preventDefault();
    if (!otReason.trim()) return;
    try {
      const created = await createHrmOvertime({
        date: otDate,
        startTime: otStart,
        endTime: otEnd,
        dayType: otDayType,
        reason: otReason.trim(),
      });
      setOtList((cur) => [created, ...cur]);
      setOtReason('');
      toast.success('Đã gửi yêu cầu tăng ca (OT)');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleReviewOt(id: string, action: 'APPROVE' | 'REJECT') {
    try {
      const updated = await reviewHrmOvertime(id, action);
      setOtList((cur) => cur.map((x) => (x.id === id ? updated : x)));
      toast.success(action === 'APPROVE' ? 'Đã duyệt yêu cầu OT' : 'Đã từ chối yêu cầu OT');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  if (loading) {
    return <LoadingSkeleton rows={4} label="Đang tải ca làm việc và đơn OT" />;
  }

  return (
    <div {...stylex.props(qhrmStyles.stackLg)}>
      <Card padding={4}>
        <VStack gap={3}>
          <Heading level={2}>Ca làm việc áp dụng</Heading>
          <div {...stylex.props(qhrmStyles.responsiveCardGrid)}>
            {shifts.map((s) => (
              <div key={s.id} {...stylex.props(qhrmStyles.subBoxMuted)}>
                <div {...stylex.props(qhrmStyles.rowBetweenStartWrap)}>
                  <VStack gap={0.5}>
                    <div {...stylex.props(qhrmStyles.inlineTitleRow)}>
                      <Clock size={14} aria-hidden="true" />
                      <Text as="span" size="sm" weight="semibold">
                        {s.name}
                      </Text>
                    </div>
                    <Text as="p" size="sm" color="secondary" hasTabularNumbers>
                      {s.startTime} – {s.endTime} · Nghỉ giữa ca {s.breakMinutes}p · Ân hạn muộn {s.graceLateMinutes}p
                    </Text>
                  </VStack>
                  {s.isDefault ? (
                    <Badge variant="info" label="Mặc định" />
                  ) : canManage ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      label="Xóa"
                      icon={<Trash2 size={13} aria-hidden="true" />}
                      onClick={() => {
                        void deleteHrmShift(s.id)
                          .then(() => {
                            setShifts((cur) => cur.filter((x) => x.id !== s.id));
                            toast.success('Đã xóa ca làm việc');
                          })
                          .catch((err) => toast.error(errMsg(err)));
                      }}
                    />
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          {canManage ? (
            <form onSubmit={handleAddShift} {...stylex.props(qhrmStyles.responsiveFormGrid)}>
              <TextInput
                type="text"
                size="sm"
                label="Tên ca mới"
                placeholder="Ca sáng linh hoạt"
                value={shiftName}
                onChange={setShiftName}
              />
              <TextInput
                type="text"
                size="sm"
                label="Giờ vào (HH:MM)"
                value={shiftStart}
                onChange={setShiftStart}
              />
              <TextInput
                type="text"
                size="sm"
                label="Giờ ra (HH:MM)"
                value={shiftEnd}
                onChange={setShiftEnd}
              />
              <TextInput
                type="text"
                size="sm"
                label="Ân hạn muộn (phút)"
                value={graceLate}
                onChange={setGraceLate}
              />
              <Button type="submit" variant="primary" size="sm" label="Thêm ca" icon={<Plus size={14} aria-hidden="true" />} />
            </form>
          ) : null}
        </VStack>
      </Card>

      <Card padding={4}>
        <VStack gap={3}>
          <VStack gap={0.5}>
            <Heading level={2}>Đăng ký & Duyệt làm thêm giờ (OT)</Heading>
            <Text as="p" size="sm" color="secondary">
              Hệ số tính lương làm thêm giờ theo Điều 98 Bộ luật Lao động Việt Nam: Ngày thường 150%, Ngày nghỉ hằng tuần 200%, Ngày lễ/Tết 300%.
            </Text>
          </VStack>

          <form onSubmit={handleSubmitOt} {...stylex.props(qhrmStyles.responsiveFormGrid)}>
            <TextInput type="text" size="sm" label="Ngày OT (YYYY-MM-DD)" value={otDate} onChange={setOtDate} />
            <TextInput type="text" size="sm" label="Từ giờ (HH:MM)" value={otStart} onChange={setOtStart} />
            <TextInput type="text" size="sm" label="Đến giờ (HH:MM)" value={otEnd} onChange={setOtEnd} />
            <Selector
              label="Loại ngày OT"
              size="sm"
              width="100%"
              value={otDayType}
              options={OT_DAY_TYPE_OPTIONS}
              onChange={(val) => setOtDayType(val as HrmOvertimeDayType)}
            />
            <TextInput
              type="text"
              size="sm"
              label="Lý do làm thêm giờ"
              placeholder="Triển khai phát hành / bàn giao khách hàng"
              value={otReason}
              onChange={setOtReason}
            />
            <Button type="submit" variant="primary" size="sm" label="Gửi đơn OT" icon={<Plus size={14} aria-hidden="true" />} />
          </form>

          {otList.length === 0 ? (
            <EmptyState inline title="Chưa có yêu cầu làm thêm giờ nào" />
          ) : (
            <VStack gap={2}>
              {otList.map((ot) => (
                <div key={ot.id} {...stylex.props(qhrmStyles.subBox)}>
                  <div {...stylex.props(qhrmStyles.rowBetweenWrap)}>
                    <VStack gap={0.5}>
                      <div {...stylex.props(qhrmStyles.rowWrapSm)}>
                        <Text as="span" size="sm" weight="semibold" hasTabularNumbers>
                          {ot.userName} · {ot.date} ({ot.startTime}–{ot.endTime}, {(ot.minutes / 60).toFixed(1)}h)
                        </Text>
                        <Badge variant="neutral" label={HRM_OT_DAY_LABELS[ot.dayType]} />
                        <Badge
                          variant={
                            ot.status === 'APPROVED'
                              ? 'success'
                              : ot.status === 'REJECTED'
                                ? 'error'
                                : 'warning'
                          }
                          label={HRM_REQUEST_STATUS_LABELS[ot.status]}
                        />
                      </div>
                      <Text as="p" size="sm" color="secondary">
                        Lý do: {ot.reason}
                      </Text>
                    </VStack>

                    {canManage && ot.status === 'PENDING' ? (
                      <HStack gap={1.5}>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          label="Duyệt"
                          icon={<Check size={13} aria-hidden="true" />}
                          onClick={() => void handleReviewOt(ot.id, 'APPROVE')}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          label="Từ chối"
                          icon={<X size={13} aria-hidden="true" />}
                          onClick={() => void handleReviewOt(ot.id, 'REJECT')}
                        />
                      </HStack>
                    ) : null}
                  </div>
                </div>
              ))}
            </VStack>
          )}
        </VStack>
      </Card>
    </div>
  );
}
