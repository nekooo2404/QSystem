'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import type { ISODateString } from '@astryxdesign/core/Calendar';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector, type SelectorProps } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { formatDdMmYyyy, getLocalDateIso } from '../../lib/date';
import { formatRole } from '../../lib/adapters/notifications.adapter';
import { countInclusiveDays } from './qhrm.storage';
import { qhrmStyles } from './qhrm.styles';
import type { LeaveType, OrgUser } from './qhrm.types';

const DEFAULT_APPROVER_SENTINEL = '__direct_manager__';

type SelectorOptionItem = SelectorProps['options'][number];

const LEAVE_TYPE_OPTIONS: SelectorOptionItem[] = [
  { value: 'Phép năm', label: 'Phép năm', description: 'Trừ vào quỹ ngày phép năm' },
  { value: 'Nghỉ ốm', label: 'Nghỉ ốm', description: 'Nghỉ hưởng chế độ hoặc ốm đau' },
  { value: 'Việc riêng', label: 'Việc riêng', description: 'Giải quyết công việc cá nhân' },
  { value: 'Nghỉ bù', label: 'Nghỉ bù', description: 'Bù giờ làm thêm / trực ca' },
];

export interface CreateLeaveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  me: MeResponse;
  users: OrgUser[];
  remainingAnnualDays: number;
  onSubmit: (payload: {
    type: LeaveType;
    fromDate: string;
    toDate: string;
    days: number;
    reason: string;
    approverId: string | null;
    approverName: string;
  }) => void;
}

function CreateLeaveDialogBody({
  onOpenChange,
  me,
  users,
  remainingAnnualDays,
  onSubmit,
}: Omit<CreateLeaveModalProps, 'open'>) {
  const todayIso = getLocalDateIso();

  const approverChoices = React.useMemo(() => {
    const candidates = users.filter(
      (u) => (u.role === 'DIRECTOR' || u.role === 'MANAGER') && u.id !== me.id,
    );
    if (candidates.length > 0) return candidates;
    return users.filter((u) => u.role === 'DIRECTOR' || u.role === 'MANAGER');
  }, [users, me.id]);

  const currentOrgUser = users.find((u) => u.id === me.id);
  const defaultApproverId = React.useMemo(() => {
    if (
      currentOrgUser?.reportsToId &&
      approverChoices.some((c) => c.id === currentOrgUser.reportsToId)
    ) {
      return currentOrgUser.reportsToId;
    }
    return approverChoices[0]?.id ?? '';
  }, [approverChoices, currentOrgUser?.reportsToId]);

  const approverOptions = React.useMemo<SelectorOptionItem[]>(() => {
    if (approverChoices.length === 0) {
      return [{ value: DEFAULT_APPROVER_SENTINEL, label: 'Quản lý trực tiếp' }];
    }
    return approverChoices.map((person) => ({
      value: person.id,
      label: person.name,
      description: formatRole(person.role),
    }));
  }, [approverChoices]);

  const [type, setType] = React.useState<LeaveType>('Phép năm');
  const [approverId, setApproverId] = React.useState<string>(defaultApproverId);
  const [fromDate, setFromDate] = React.useState<string>(todayIso);
  const [toDate, setToDate] = React.useState<string>(todayIso);
  const [reason, setReason] = React.useState('');
  const [errors, setErrors] = React.useState<{
    dates?: string;
    reason?: string;
    balance?: string;
  }>({});

  const fromDateInputRef = React.useRef<HTMLInputElement>(null);
  const toDateInputRef = React.useRef<HTMLInputElement>(null);
  const reasonRef = React.useRef<HTMLTextAreaElement>(null);

  const computedDays = countInclusiveDays(fromDate, toDate);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!fromDate || !toDate || computedDays <= 0) {
      nextErrors.dates = 'Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.';
    }
    if (!reason.trim()) {
      nextErrors.reason = 'Vui lòng nhập lý do xin nghỉ phép.';
    }
    if (type === 'Phép năm' && computedDays > remainingAnnualDays) {
      nextErrors.balance = `Số ngày phép năm (${computedDays} ngày) vượt quá số ngày phép còn lại (${remainingAnnualDays} ngày).`;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.dates) {
        fromDateInputRef.current?.focus();
      } else if (nextErrors.balance) {
        toDateInputRef.current?.focus();
      } else if (nextErrors.reason) {
        reasonRef.current?.focus();
      }
      return;
    }

    const chosen = approverChoices.find((c) => c.id === approverId);
    onSubmit({
      type,
      fromDate,
      toDate,
      days: computedDays,
      reason: reason.trim(),
      approverId: chosen?.id ?? null,
      approverName: chosen?.name ?? 'Quản lý trực tiếp',
    });
    onOpenChange(false);
  }

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
          event.preventDefault();
        }
      }}
      noValidate
      {...stylex.props(qhrmStyles.formColumn)}
    >
      <Layout
        height="auto"
        header={
          <DialogHeader
            title="Gửi đơn nghỉ phép"
            subtitle="Đơn sẽ được gửi tới người duyệt và cập nhật ngay vào quỹ phép chờ duyệt"
            onOpenChange={onOpenChange}
            hasDivider
          />
        }
        content={
          <LayoutContent padding={5}>
            <div {...stylex.props(qhrmStyles.modalGrid)}>
              <div {...stylex.props(qhrmStyles.modalField)}>
                <Selector
                  id="leave-type"
                  label="Loại phép"
                  isRequired
                  width="100%"
                  value={type}
                  onChange={(value) => {
                    if (!value) return;
                    setType(value as LeaveType);
                    setErrors((prev) => ({ ...prev, balance: undefined }));
                  }}
                  options={LEAVE_TYPE_OPTIONS}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalField)}>
                <Selector
                  id="leave-approver"
                  label="Người duyệt"
                  isRequired
                  width="100%"
                  value={approverId || DEFAULT_APPROVER_SENTINEL}
                  onChange={(value) => {
                    setApproverId(!value || value === DEFAULT_APPROVER_SENTINEL ? '' : value);
                  }}
                  options={approverOptions}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalField)}>
                <DateInput
                  ref={fromDateInputRef}
                  id="leave-from-date"
                  label="Từ ngày"
                  isRequired
                  width="100%"
                  format="system_date"
                  value={(fromDate || undefined) as ISODateString | undefined}
                  onChange={(nextFrom) => {
                    const resolved = nextFrom ?? '';
                    setFromDate(resolved);
                    if (resolved && (!toDate || toDate < resolved)) setToDate(resolved);
                    setErrors((prev) => ({ ...prev, dates: undefined, balance: undefined }));
                  }}
                  status={errors.dates ? { type: 'error', message: errors.dates } : undefined}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalField)}>
                <DateInput
                  ref={toDateInputRef}
                  id="leave-to-date"
                  label="Đến ngày"
                  isRequired
                  width="100%"
                  format="system_date"
                  min={(fromDate || undefined) as ISODateString | undefined}
                  value={(toDate || undefined) as ISODateString | undefined}
                  onChange={(nextTo) => {
                    setToDate(nextTo ?? '');
                    setErrors((prev) => ({ ...prev, dates: undefined, balance: undefined }));
                  }}
                  status={errors.dates ? { type: 'error' } : undefined}
                />
              </div>

              <div {...stylex.props(qhrmStyles.modalFullSpan, qhrmStyles.leaveSummaryBox)}>
                <div>
                  <Text size="sm" color="secondary">
                    {'Số ngày nghỉ dự kiến: '}
                  </Text>
                  <Text size="sm" weight="semibold" hasTabularNumbers>
                    {`${computedDays} ngày`}
                  </Text>
                  {computedDays > 0 ? (
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {` (${formatDdMmYyyy(fromDate)}${fromDate !== toDate ? ` – ${formatDdMmYyyy(toDate)}` : ''})`}
                    </Text>
                  ) : null}
                </div>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {type === 'Phép năm'
                    ? `Phép năm còn lại: ${remainingAnnualDays} ngày`
                    : 'Loại phép này không trừ vào quỹ phép năm'}
                </Text>
              </div>

              {errors.balance ? (
                <div role="alert" {...stylex.props(qhrmStyles.modalFullSpan)}>
                  <Banner status="error" title="Vượt quá số ngày phép" description={errors.balance} />
                </div>
              ) : null}

              <div {...stylex.props(qhrmStyles.modalFullSpan)}>
                <TextArea
                  ref={reasonRef}
                  id="leave-reason"
                  label="Lý do nghỉ phép"
                  isRequired
                  width="100%"
                  rows={3}
                  value={reason}
                  onChange={(val) => {
                    setReason(val);
                    if (errors.reason) setErrors((prev) => ({ ...prev, reason: undefined }));
                  }}
                  placeholder="Ví dụ: Nghỉ phép năm giải quyết việc gia đình"
                  status={errors.reason ? { type: 'error', message: errors.reason } : undefined}
                />
              </div>
            </div>
          </LayoutContent>
        }
        footer={
          <LayoutFooter padding={4} hasDivider>
            <div {...stylex.props(qhrmStyles.modalFooterBar)}>
              <Button variant="secondary" label="Hủy" onClick={() => onOpenChange(false)} />
              <Button
                type="submit"
                variant="primary"
                label="Gửi đơn nghỉ phép"
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
              />
            </div>
          </LayoutFooter>
        }
      />
    </form>
  );
}

export function CreateLeaveModal({
  open,
  onOpenChange,
  me,
  users,
  remainingAnnualDays,
  onSubmit,
}: CreateLeaveModalProps) {
  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={560} padding={0} purpose="form">
      {open ? (
        <CreateLeaveDialogBody
          onOpenChange={onOpenChange}
          me={me}
          users={users}
          remainingAnnualDays={remainingAnnualDays}
          onSubmit={onSubmit}
        />
      ) : null}
    </Dialog>
  );
}
