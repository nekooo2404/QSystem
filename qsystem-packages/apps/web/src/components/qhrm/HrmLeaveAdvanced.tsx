'use client';

import * as React from 'react';
import { CalendarDays, Edit3, Plus, Save, Trash2, X } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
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
import type { MeResponse } from '@qsystem/contracts';
import { EmptyState, KpiGrid, LoadingSkeleton, toast } from '../ui';
import { qhrmStyles } from './qhrm.styles';
import {
  createHrmHoliday,
  deleteHrmHoliday,
  listHrmAnnualLeaveBalances,
  listHrmHolidays,
  updateHrmAnnualLeaveBalance,
  type HrmAnnualLeaveBalanceItem,
  type HrmHolidayItem,
} from '../../lib/adapters/hrm.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

/** Annual Leave Balance table per Vietnamese Labor Code 2019 (Art. 113-114). */
export function HrmAnnualLeaveBalancePanel({ me }: { me: MeResponse }) {
  const canManage = me.role === 'DIRECTOR' || me.role === 'MANAGER';
  const [year, setYear] = React.useState(() => new Date().getFullYear());
  const [items, setItems] = React.useState<HrmAnnualLeaveBalanceItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [carryDraft, setCarryDraft] = React.useState('0');
  const [adjustDraft, setAdjustDraft] = React.useState('0');
  const captionId = React.useId();

  const loadBalances = React.useCallback((y: number) => {
    setLoading(true);
    void listHrmAnnualLeaveBalances(y)
      .then((res) => setItems(res.items))
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    loadBalances(year);
  }, [year, loadBalances]);

  const myRow = items.find((i) => i.userId === me.id) ?? null;

  async function handleSaveAdjust(userId: string) {
    try {
      const updated = await updateHrmAnnualLeaveBalance(userId, {
        year,
        carryOverDays: Number(carryDraft) || 0,
        adjustedDays: Number(adjustDraft) || 0,
      });
      setItems((cur) => cur.map((x) => (x.userId === userId ? updated : x)));
      setEditingId(null);
      toast.success('Đã cập nhật số dư phép năm');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <Card padding={4}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <Heading level={2}>Số dư phép năm {year} (Luật Lao động Việt Nam)</Heading>
            <Text as="p" size="sm" color="secondary">
              Điều 113: 12 ngày phép năm cơ bản (tính theo tỷ lệ nếu vào làm trong năm) · Điều 114: cộng thêm 1 ngày cho mỗi 5 năm thâm niên.
            </Text>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Button variant="ghost" size="sm" label={`${year - 1}`} onClick={() => setYear((y) => y - 1)} />
            <Badge variant="info" label={`Năm ${year}`} />
            <Button variant="ghost" size="sm" label={`${year + 1}`} onClick={() => setYear((y) => y + 1)} />
          </div>
        </div>
      </Card>

      {myRow ? (
        <KpiGrid
          ariaLabel="Phép năm của bạn"
          items={[
            { id: 'lv-entitled', label: 'Tổng phép được hưởng', value: `${myRow.totalEntitledDays} ngày`, note: `Cơ bản ${myRow.baseDays} + Thâm niên ${myRow.seniorityDays}` },
            { id: 'lv-used', label: 'Đã sử dụng', value: `${myRow.usedDays} ngày`, note: `Năm ${year}` },
            { id: 'lv-pending', label: 'Đang chờ duyệt', value: `${myRow.pendingDays} ngày`, note: 'Đơn Phép năm' },
            { id: 'lv-remain', label: 'Số phép còn lại', value: `${myRow.remainingDays} ngày`, note: myRow.carryOverDays > 0 ? `Gồm ${myRow.carryOverDays} ngày tồn` : 'Khả dụng' },
          ]}
        />
      ) : null}

      <Card padding={0}>
        {loading ? (
          <div {...stylex.props(qhrmStyles.paddedBox)}>
            <LoadingSkeleton rows={4} label="Đang tính số dư phép năm" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState inline title="Chưa có dữ liệu phép năm" />
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label={`Bảng theo dõi số dư phép năm ${year}`}
            {...stylex.props(qhrmStyles.tableScroll)}
          >
            <Table density="balanced" dividers="rows" aria-label={`Bảng theo dõi số dư phép năm ${year}`}>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell>Nhân sự</TableHeaderCell>
                  <TableHeaderCell>Phòng ban</TableHeaderCell>
                  <TableHeaderCell>Thâm niên</TableHeaderCell>
                  <TableHeaderCell>Cơ bản</TableHeaderCell>
                  <TableHeaderCell>+Thâm niên</TableHeaderCell>
                  <TableHeaderCell>Phép tồn / ĐC</TableHeaderCell>
                  <TableHeaderCell>Tổng hưởng</TableHeaderCell>
                  <TableHeaderCell>Đã dùng</TableHeaderCell>
                  <TableHeaderCell>Còn lại</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.userId}>
                    <TableCell>
                      <VStack gap={1}>
                        <Text size="sm" weight="medium">{item.name}</Text>
                        {canManage ? (
                          editingId === item.userId ? (
                            <HStack gap={1} align="center" wrap="wrap">
                              <input
                                type="number"
                                step="0.5"
                                value={carryDraft}
                                onChange={(e) => setCarryDraft(e.target.value)}
                                aria-label="Phép tồn năm trước"
                                className="qhrm-field-control"
                                style={{ width: 68, minHeight: 30, padding: '2px 6px' }}
                              />
                              <input
                                type="number"
                                step="0.5"
                                value={adjustDraft}
                                onChange={(e) => setAdjustDraft(e.target.value)}
                                aria-label="Điều chỉnh phép"
                                className="qhrm-field-control"
                                style={{ width: 68, minHeight: 30, padding: '2px 6px' }}
                              />
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                label="Lưu"
                                icon={<Save size={12} aria-hidden="true" />}
                                onClick={() => void handleSaveAdjust(item.userId)}
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                label="Hủy"
                                icon={<X size={12} aria-hidden="true" />}
                                onClick={() => setEditingId(null)}
                              />
                            </HStack>
                          ) : (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              label="Điều chỉnh"
                              icon={<Edit3 size={12} aria-hidden="true" />}
                              onClick={() => {
                                setEditingId(item.userId);
                                setCarryDraft(String(item.carryOverDays));
                                setAdjustDraft(String(item.adjustedDays));
                              }}
                            />
                          )
                        ) : null}
                      </VStack>
                    </TableCell>
                    <TableCell><Text size="sm">{item.departmentName ?? '—'}</Text></TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>{item.yearsOfService} năm</Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>{item.baseDays}</Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>+{item.seniorityDays}</Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>
                        {item.carryOverDays} / {item.adjustedDays >= 0 ? `+${item.adjustedDays}` : item.adjustedDays}
                      </Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>{item.totalEntitledDays} ngày</Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Text size="sm" hasTabularNumbers>{item.usedDays} ngày</Text>
                    </TableCell>
                    <TableCell xstyle={qhrmStyles.nowrapCell}>
                      <Badge
                        variant={item.remainingDays > 3 ? 'success' : item.remainingDays > 0 ? 'warning' : 'error'}
                        label={`${item.remainingDays} ngày`}
                      />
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

/** Vietnam Statutory & Company Holiday Calendar (Art. 112 Vietnamese Labor Code). */
export function HrmHolidaysPanel({ me }: { me: MeResponse }) {
  const canManage = me.role === 'DIRECTOR' || me.role === 'MANAGER';
  const [year, setYear] = React.useState(() => new Date().getFullYear());
  const [holidays, setHolidays] = React.useState<HrmHolidayItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [date, setDate] = React.useState('');
  const [name, setName] = React.useState('');
  const [paidDays, setPaidDays] = React.useState('1');

  React.useEffect(() => {
    setLoading(true);
    void listHrmHolidays(year)
      .then((res) => setHolidays(res.items))
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setLoading(false));
  }, [year]);

  async function handleAddHoliday(event: React.FormEvent) {
    event.preventDefault();
    if (!date || !name.trim()) return;
    try {
      const created = await createHrmHoliday({
        date,
        name: name.trim(),
        paidDays: Number(paidDays) || 1,
        isStatutory: false,
      });
      setHolidays((cur) =>
        [...cur.filter((h) => h.id !== created.id), created].sort((a, b) =>
          a.date.localeCompare(b.date),
        ),
      );
      setDate('');
      setName('');
      setPaidDays('1');
      toast.success('Đã thêm ngày nghỉ lễ');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  return (
    <div {...stylex.props(qhrmStyles.stackLg)}>
      <Card padding={4}>
        <div {...stylex.props(qhrmStyles.rowBetweenWrap)}>
          <VStack gap={0.5}>
            <Heading level={2}>Lịch nghỉ lễ, Tết năm {year}</Heading>
            <Text as="p" size="sm" color="secondary">
              Áp dụng Điều 112 Bộ luật Lao động Việt Nam (nghỉ lễ hưởng nguyên lương & tính hệ số OT 300%).
            </Text>
          </VStack>
          <HStack align="center" gap={1.5}>
            <Button type="button" variant="ghost" size="sm" label={`${year - 1}`} onClick={() => setYear((y) => y - 1)} />
            <Badge variant="info" label={`Năm ${year}`} />
            <Button type="button" variant="ghost" size="sm" label={`${year + 1}`} onClick={() => setYear((y) => y + 1)} />
          </HStack>
        </div>

        {canManage ? (
          <form
            onSubmit={handleAddHoliday}
            {...stylex.props(qhrmStyles.responsiveFormGrid, qhrmStyles.sectionMarginTopMd)}
          >
            <TextInput
              type="text"
              size="sm"
              label="Ngày nghỉ (YYYY-MM-DD)"
              placeholder={`${year}-02-17`}
              value={date}
              onChange={setDate}
            />
            <TextInput
              type="text"
              size="sm"
              label="Tên kỳ nghỉ lễ"
              placeholder="Ví dụ: Nghỉ Tết Nguyên đán / Giỗ Tổ Hùng Vương"
              value={name}
              onChange={setName}
            />
            <TextInput
              type="text"
              size="sm"
              label="Số ngày nghỉ hưởng lương"
              value={paidDays}
              onChange={setPaidDays}
            />
            <Button type="submit" variant="primary" size="sm" label="Thêm ngày lễ" icon={<Plus size={14} aria-hidden="true" />} />
          </form>
        ) : null}
      </Card>

      {loading ? (
        <LoadingSkeleton rows={3} label="Đang tải lịch nghỉ lễ" />
      ) : holidays.length === 0 ? (
        <EmptyState title="Chưa có ngày nghỉ lễ nào cho năm này" />
      ) : (
        <VStack gap={2}>
          {holidays.map((h) => (
            <Card key={h.id} padding={3}>
              <div {...stylex.props(qhrmStyles.rowBetweenWrap)}>
                <HStack align="center" gap={3}>
                  <CalendarDays size={16} aria-hidden="true" />
                  <VStack gap={0.5}>
                    <HStack align="center" gap={2}>
                      <Text as="span" size="sm" weight="semibold">
                        {h.name}
                      </Text>
                      <Badge
                        variant={h.isStatutory ? 'info' : 'neutral'}
                        label={h.isStatutory ? 'Luật LĐ VN' : 'Lịch công ty'}
                      />
                    </HStack>
                    <Text as="p" size="sm" color="secondary" hasTabularNumbers>
                      Ngày {h.date} · {h.paidDays} ngày nghỉ hưởng nguyên lương
                    </Text>
                  </VStack>
                </HStack>

                {canManage ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    label="Xóa"
                    icon={<Trash2 size={14} aria-hidden="true" />}
                    onClick={() => {
                      void deleteHrmHoliday(h.id)
                        .then(() => {
                          setHolidays((cur) => cur.filter((x) => x.id !== h.id));
                          toast.success('Đã xóa ngày nghỉ lễ');
                        })
                        .catch((err) => toast.error(errMsg(err)));
                    }}
                  />
                ) : null}
              </div>
            </Card>
          ))}
        </VStack>
      )}
    </div>
  );
}
