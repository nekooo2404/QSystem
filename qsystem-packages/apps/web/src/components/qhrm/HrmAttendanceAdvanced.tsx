'use client';

import * as React from 'react';
import { Check, Clock, Download, Plus, Trash2, X } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { HrmOvertimeDayType, MeResponse } from '@qsystem/contracts';
import { EmptyState, KpiGrid, LoadingSkeleton, toast } from '../ui';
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
    <div style={{ display: 'grid', gap: 14 }}>
      <Card padding={4}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <Heading level={2}>Bảng công tháng {month}</Heading>
            <Text as="p" size="sm" color="secondary">
              Công chuẩn tháng: {standardWorkDays} ngày · OT quy đổi theo hệ số Điều 98 Bộ luật Lao động VN (150% / 200% / 300%).
            </Text>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Text as="span" size="sm" weight="medium">
                Tháng
              </Text>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="qhrm-field-control"
                style={{ width: 'auto' }}
              />
            </label>
            <Button
              variant="secondary"
              size="sm"
              label="Xuất bảng công CSV"
              icon={<Download size={14} />}
              onClick={handleExportCsv}
            />
          </div>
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
          <div style={{ padding: 16 }}>
            <LoadingSkeleton rows={4} label="Đang tổng hợp bảng công tháng" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState inline title="Chưa có dữ liệu bảng công cho tháng này" />
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={captionId}
            className="qhrm-responsive-table-wrap"
          >
            <table className="qhrm-timesheet-table">
              <caption id={captionId} className="qsocial-sr-only">
                Bảng công tổng hợp tháng {month}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Nhân sự</th>
                  <th scope="col">Phòng ban</th>
                  <th scope="col">Ca làm việc</th>
                  <th scope="col">Ngày công</th>
                  <th scope="col">Đi muộn</th>
                  <th scope="col">Về sớm</th>
                  <th scope="col">Giờ làm</th>
                  <th scope="col">Tăng ca (OT)</th>
                  <th scope="col">Nghỉ phép</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.userId} className="qs-deferred-row">
                    <th scope="row">
                      <div>{r.name}</div>
                      {r.employeeCode ? (
                        <Text as="span" size="sm" color="secondary">
                          {r.employeeCode}
                        </Text>
                      ) : null}
                    </th>
                    <td>{r.departmentName ?? '—'}</td>
                    <td>{r.shiftName}</td>
                    <td>
                      {r.presentDays}/{r.standardWorkDays}
                    </td>
                    <td>
                      {r.lateCount > 0 ? `${r.lateCount} lần (${r.totalLateMinutes}p)` : '0'}
                    </td>
                    <td>
                      {r.earlyLeaveCount > 0
                        ? `${r.earlyLeaveCount} lần (${r.totalEarlyLeaveMinutes}p)`
                        : '0'}
                    </td>
                    <td>{r.totalWorkedHours}h</td>
                    <td>
                      {r.approvedOtHours > 0
                        ? `${r.approvedOtHours}h (quy đổi ${r.otWeightedHours}h)`
                        : '0h'}
                    </td>
                    <td>{r.leaveDays} ngày</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
    <div style={{ display: 'grid', gap: 16 }}>
      <Card padding={4}>
        <div style={{ display: 'grid', gap: 12 }}>
          <Heading level={2}>Ca làm việc áp dụng</Heading>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 10 }}>
            {shifts.map((s) => (
              <div
                key={s.id}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid var(--color-border)',
                  background: 'var(--color-background-muted)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Clock size={14} aria-hidden="true" />
                      <Text as="span" size="sm" weight="semibold">
                        {s.name}
                      </Text>
                    </div>
                    <Text as="p" size="sm" color="secondary">
                      {s.startTime} – {s.endTime} · Nghỉ giữa ca {s.breakMinutes}p · Ân hạn muộn {s.graceLateMinutes}p
                    </Text>
                  </div>
                  {s.isDefault ? (
                    <Badge variant="info" label="Mặc định" />
                  ) : canManage ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      label="Xóa"
                      icon={<Trash2 size={13} aria-hidden="true" />}
                      onClick={() => {
                        void deleteHrmShift(s.id).then(() => {
                          setShifts((cur) => cur.filter((x) => x.id !== s.id));
                          toast.success('Đã xóa ca làm việc');
                        });
                      }}
                    />
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          {canManage ? (
            <form
              onSubmit={handleAddShift}
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: 8, alignItems: 'end' }}
            >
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
              <Button type="submit" variant="primary" size="sm" label="Thêm ca" icon={<Plus size={14} />} />
            </form>
          ) : null}
        </div>
      </Card>

      <Card padding={4}>
        <div style={{ display: 'grid', gap: 12 }}>
          <div>
            <Heading level={2}>Đăng ký & Duyệt làm thêm giờ (OT)</Heading>
            <Text as="p" size="sm" color="secondary">
              Hệ số tính lương làm thêm giờ theo Điều 98 Bộ luật Lao động Việt Nam: Ngày thường 150%, Ngày nghỉ hằng tuần 200%, Ngày lễ/Tết 300%.
            </Text>
          </div>

          <form
            onSubmit={handleSubmitOt}
            style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: 8, alignItems: 'end' }}
          >
            <TextInput type="text" size="sm" label="Ngày OT (YYYY-MM-DD)" value={otDate} onChange={setOtDate} />
            <TextInput type="text" size="sm" label="Từ giờ (HH:MM)" value={otStart} onChange={setOtStart} />
            <TextInput type="text" size="sm" label="Đến giờ (HH:MM)" value={otEnd} onChange={setOtEnd} />
            <label style={{ display: 'grid', gap: 4 }}>
              <Text as="span" size="sm" weight="medium">
                Loại ngày OT
              </Text>
              <select
                value={otDayType}
                onChange={(e) => setOtDayType(e.target.value as HrmOvertimeDayType)}
                className="qhrm-field-control"
              >
                <option value="WEEKDAY">Ngày thường (150%)</option>
                <option value="WEEKEND">Ngày nghỉ tuần (200%)</option>
                <option value="HOLIDAY">Ngày lễ, Tết (300%)</option>
              </select>
            </label>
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
            <div style={{ display: 'grid', gap: 8 }}>
              {otList.map((ot) => (
                <div
                  key={ot.id}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Text as="span" size="sm" weight="semibold">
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
                    </div>

                    {canManage && ot.status === 'PENDING' ? (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button
                          variant="primary"
                          size="sm"
                          label="Duyệt"
                          icon={<Check size={13} aria-hidden="true" />}
                          onClick={() => void handleReviewOt(ot.id, 'APPROVE')}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          label="Từ chối"
                          icon={<X size={13} aria-hidden="true" />}
                          onClick={() => void handleReviewOt(ot.id, 'REJECT')}
                        />
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
