'use client';

import * as React from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Plus,
  Search,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector, type SelectorProps } from '@astryxdesign/core/Selector';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { formatRole } from '../../lib/adapters/notifications.adapter';
import { DetailDrawer, EmptyState, KpiGrid, PageHeader } from '../ui';
import { CreateLeaveModal } from './CreateLeaveModal';
import { HrmAnnualLeaveBalancePanel, HrmHolidaysPanel } from './HrmLeaveAdvanced';
import { formatLeaveDateRange } from './qhrm.storage';
import { qhrmStyles } from './qhrm.styles';
import type {
  LeaveBalanceSummary,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  OrgUser,
} from './qhrm.types';

type SelectorOptionItem = SelectorProps['options'][number];

type LeaveTabId = 'all' | 'pending' | 'approved' | 'rejected' | 'mine';

const LEAVE_TYPE_FILTER_OPTIONS: SelectorOptionItem[] = [
  { value: 'all', label: 'Tất cả loại phép' },
  { value: 'Phép năm', label: 'Phép năm' },
  { value: 'Nghỉ ốm', label: 'Nghỉ ốm' },
  { value: 'Việc riêng', label: 'Việc riêng' },
  { value: 'Nghỉ bù', label: 'Nghỉ bù' },
];

const DEMO_VIEW_OPTIONS: SelectorOptionItem[] = [
  { value: 'self', label: 'Góc nhìn: Nhân viên' },
  { value: 'approver', label: 'Góc nhìn: Quản lý duyệt đơn' },
];

function leaveStatusBadgeVariant(status: LeaveStatus): BadgeVariant {
  switch (status) {
    case 'Đã duyệt':
      return 'success';
    case 'Từ chối':
      return 'error';
    default:
      return 'warning';
  }
}

export interface QhrmLeaveProps {
  me: MeResponse;
  users: OrgUser[];
  leaves: LeaveRequest[];
  balances: LeaveBalanceSummary[];
  isSampleMode: boolean;
  onCreateLeave: (payload: {
    type: LeaveType;
    fromDate: string;
    toDate: string;
    days: number;
    reason: string;
    approverId: string | null;
    approverName: string;
  }) => void;
  onApproveLeave: (leaveId: string, reviewerName: string) => void;
  onRejectLeave: (leaveId: string, reviewerName: string, reason: string) => void;
}

export function QhrmLeave({
  me,
  users,
  leaves,
  balances,
  isSampleMode,
  onCreateLeave,
  onApproveLeave,
  onRejectLeave,
}: QhrmLeaveProps) {
  const [activeTab, setActiveTab] = React.useState<LeaveTabId>('all');
  const [leaveSection, setLeaveSection] = React.useState<'requests' | 'balances' | 'holidays'>('requests');
  const [typeFilter, setTypeFilter] = React.useState<string>('all');
  const [search, setSearch] = React.useState('');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [showTeamBalances, setShowTeamBalances] = React.useState(false);
  const [selectedLeaveId, setSelectedLeaveId] = React.useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = React.useState<LeaveRequest | null>(null);
  const [rejectionReason, setRejectionReason] = React.useState('');
  const [rejectionError, setRejectionError] = React.useState<string | null>(null);
  const [demoViewMode, setDemoViewMode] = React.useState<'self' | 'approver'>('self');

  const rejectReasonRef = React.useRef<HTMLTextAreaElement>(null);
  const leavePanelId = React.useId();

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tao-don') === '1') {
        setCreateOpen(true);
      }
    }
  }, []);

  const isNaturalApprover = me.role === 'DIRECTOR' || me.role === 'MANAGER';
  const canSwitchDemoView =
    !isNaturalApprover && isSampleMode && process.env.NODE_ENV !== 'test';
  const canApprove = isNaturalApprover || (canSwitchDemoView && demoViewMode === 'approver');
  const effectiveRoleLabel = isNaturalApprover
    ? formatRole(me.role)
    : canApprove
      ? 'Quản lý'
      : 'Nhân viên';

  const myBalance: LeaveBalanceSummary = React.useMemo(() => {
    return (
      balances.find((b) => b.employeeId === me.id) ?? {
        employeeId: me.id,
        employeeCode: 'NV-0001',
        employeeName: me.name,
        departmentId: me.departmentId,
        departmentName: 'Toàn công ty',
        entitledDays: 12,
        usedDays: 0,
        pendingDays: 0,
        remainingDays: 12,
      }
    );
  }, [balances, me.departmentId, me.id, me.name]);

  const counts = React.useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    let mine = 0;
    for (const item of leaves) {
      if (item.status === 'Chờ duyệt') pending += 1;
      else if (item.status === 'Đã duyệt') approved += 1;
      else if (item.status === 'Từ chối') rejected += 1;
      if (item.employeeId === me.id) mine += 1;
    }
    return {
      all: leaves.length,
      pending,
      approved,
      rejected,
      mine,
    };
  }, [leaves, me.id]);

  const tabs = React.useMemo(
    () => [
      { id: 'all' as const, label: 'Tất cả', count: counts.all },
      { id: 'pending' as const, label: 'Chờ duyệt', count: counts.pending },
      { id: 'approved' as const, label: 'Đã duyệt', count: counts.approved },
      { id: 'rejected' as const, label: 'Từ chối', count: counts.rejected },
      { id: 'mine' as const, label: 'Đơn của tôi', count: counts.mine },
    ],
    [counts],
  );

  const filteredLeaves = React.useMemo(() => {
    const needle = search.trim().toLowerCase();
    return leaves.filter((item) => {
      if (activeTab === 'pending' && item.status !== 'Chờ duyệt') return false;
      if (activeTab === 'approved' && item.status !== 'Đã duyệt') return false;
      if (activeTab === 'rejected' && item.status !== 'Từ chối') return false;
      if (activeTab === 'mine' && item.employeeId !== me.id) return false;
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (!needle) return true;
      return (
        item.code.toLowerCase().includes(needle) ||
        item.employeeName.toLowerCase().includes(needle) ||
        item.departmentName.toLowerCase().includes(needle) ||
        item.reason.toLowerCase().includes(needle)
      );
    });
  }, [leaves, activeTab, typeFilter, search, me.id]);

  const selectedLeave = selectedLeaveId
    ? (leaves.find((item) => item.id === selectedLeaveId) ?? null)
    : null;

  function openRejectModal(request: LeaveRequest) {
    setRejectTarget(request);
    setRejectionReason('');
    setRejectionError(null);
  }

  function handleConfirmReject(event: React.FormEvent) {
    event.preventDefault();
    if (!rejectTarget) return;
    if (!rejectionReason.trim()) {
      setRejectionError('Vui lòng nhập lý do từ chối đơn.');
      rejectReasonRef.current?.focus();
      return;
    }
    onRejectLeave(rejectTarget.id, me.name, rejectionReason.trim());
    setRejectTarget(null);
    setRejectionReason('');
    setRejectionError(null);
  }

  return (
    <section aria-label="Nghỉ phép" {...stylex.props(qhrmStyles.page)}>
      <PageHeader
        title="Nghỉ phép"
        subtitle={
          <>
            Quản lý quỹ ngày phép, gửi đơn xin nghỉ và theo dõi tiến trình phê duyệt · Vai trò:{' '}
            <Text size="sm" weight="semibold">
              {effectiveRoleLabel}
            </Text>
          </>
        }
        actions={
          <>
            {canSwitchDemoView ? (
              <div {...stylex.props(qhrmStyles.rolePreviewWrap)}>
                <Selector
                  id="leave-demo-role"
                  label="Chọn góc nhìn xử lý đơn"
                  isLabelHidden
                  size="sm"
                  width="100%"
                  value={demoViewMode}
                  onChange={(value) => {
                    if (value) setDemoViewMode(value as 'self' | 'approver');
                  }}
                  options={DEMO_VIEW_OPTIONS}
                />
              </div>
            ) : null}
            <Button
              variant="secondary"
              label="Quỹ phép nhân sự"
              aria-expanded={showTeamBalances}
              icon={<Users size={16} strokeWidth={1.5} aria-hidden="true" />}
              endContent={
                showTeamBalances ? (
                  <ChevronUp size={16} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
                )
              }
              onClick={() => setShowTeamBalances((prev) => !prev)}
            />
            <Button
              variant="primary"
              label="Gửi đơn nghỉ phép"
              icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => setCreateOpen(true)}
            />
          </>
        }
      />

      <TabList
        value={leaveSection}
        onChange={(val) => setLeaveSection(val as 'requests' | 'balances' | 'holidays')}
        size="md"
        aria-label="Phân mục nghỉ phép"
      >
        <Tab id="lv-sec-requests" value="requests" label="Đơn nghỉ phép" />
        <Tab id="lv-sec-balances" value="balances" label="Số dư phép năm (Luật LĐ VN)" />
        <Tab id="lv-sec-holidays" value="holidays" label="Lịch nghỉ lễ Việt Nam" />
      </TabList>

      {leaveSection === 'balances' ? (
        <HrmAnnualLeaveBalancePanel me={me} />
      ) : leaveSection === 'holidays' ? (
        <HrmHolidaysPanel me={me} />
      ) : (
        <>
          <KpiGrid
            ariaLabel="Quỹ ngày phép của bạn"
        items={[
          {
            id: 'entitled',
            label: 'Phép năm được cấp',
            value: `${myBalance.entitledDays} ngày`,
            note: 'Định mức hiện hành',
            icon: <Calendar size={16} strokeWidth={1.6} />,
            tone: 'accent',
          },
          {
            id: 'used',
            label: 'Đã sử dụng',
            value: `${myBalance.usedDays} ngày`,
            note: 'Đơn đã được duyệt',
            icon: <CheckSquare size={16} strokeWidth={1.6} />,
            tone: 'info',
          },
          {
            id: 'pending',
            label: 'Đang chờ duyệt',
            value: `${myBalance.pendingDays} ngày`,
            note: 'Đang xử lý',
            icon: <Clock size={16} strokeWidth={1.6} />,
            tone: myBalance.pendingDays > 0 ? 'warning' : 'neutral',
          },
          {
            id: 'remaining',
            label: 'Còn lại',
            value: `${myBalance.remainingDays} ngày`,
            note: 'Ngày phép có thể dùng',
            icon: <Wallet size={16} strokeWidth={1.6} />,
            tone: 'success',
          },
        ]}
      />

      {showTeamBalances ? (
        <Card
          padding={0}
          xstyle={qhrmStyles.sectionCard}
          role="region"
          aria-label="Quỹ phép theo nhân sự"
        >
          <div {...stylex.props(qhrmStyles.cardHeadBar)}>
            <Heading level={2}>Quỹ phép năm theo nhân sự</Heading>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {`${balances.length} nhân sự`}
            </Text>
          </div>
          <div {...stylex.props(qhrmStyles.tableScroll)}>
            <Table density="balanced" dividers="rows" aria-label="Bảng quỹ ngày phép nhân sự">
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell>Mã NV</TableHeaderCell>
                  <TableHeaderCell>Nhân sự</TableHeaderCell>
                  <TableHeaderCell>Phòng ban</TableHeaderCell>
                  <TableHeaderCell>Được cấp</TableHeaderCell>
                  <TableHeaderCell>Đã sử dụng</TableHeaderCell>
                  <TableHeaderCell>Đang chờ duyệt</TableHeaderCell>
                  <TableHeaderCell>Còn lại</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {balances.map((item) => (
                  <TableRow key={item.employeeId}>
                    <TableCell>
                      <Text type="code" size="sm" weight="medium" hasTabularNumbers>
                        {item.employeeCode}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" weight="semibold">
                        {item.employeeName}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm">{item.departmentName}</Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" hasTabularNumbers>
                        {`${item.entitledDays} ngày`}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" hasTabularNumbers>
                        {`${item.usedDays} ngày`}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" hasTabularNumbers>
                        {`${item.pendingDays} ngày`}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text size="sm" weight="semibold" hasTabularNumbers>
                        {`${item.remainingDays} ngày`}
                      </Text>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      ) : null}

      <div {...stylex.props(qhrmStyles.splitBody)}>
        <div {...stylex.props(qhrmStyles.splitMain)}>
          <Card padding={0} xstyle={qhrmStyles.sectionCard}>
            <div {...stylex.props(qhrmStyles.leaveToolbar)}>
              <div {...stylex.props(qhrmStyles.tabStripWrap)}>
                <TabList
                  value={activeTab}
                  onChange={(id) => setActiveTab(id as LeaveTabId)}
                  size="sm"
                  role="tablist"
                  aria-label="Lọc trạng thái đơn nghỉ phép"
                >
                  {tabs.map((tabItem) => (
                    <Tab
                      key={tabItem.id}
                      value={tabItem.id}
                      label={tabItem.label}
                      endContent={<Badge variant="neutral" label={tabItem.count} />}
                      panelId={leavePanelId}
                    />
                  ))}
                </TabList>
              </div>

              <div {...stylex.props(qhrmStyles.leaveToolbarFilters)}>
                <div {...stylex.props(qhrmStyles.filterSelectItem)}>
                  <Selector
                    id="leave-type-filter"
                    label="Lọc theo loại phép"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    value={typeFilter}
                    onChange={(val) => {
                      if (val) setTypeFilter(val);
                    }}
                    options={LEAVE_TYPE_FILTER_OPTIONS}
                  />
                </div>
                <div {...stylex.props(qhrmStyles.searchWrap)}>
                  <TextInput
                    type="search"
                    label="Tìm đơn nghỉ phép"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    hasClear
                    startIcon={<Search size={15} strokeWidth={1.5} aria-hidden="true" />}
                    value={search}
                    onChange={setSearch}
                    placeholder="Tìm mã đơn, nhân sự"
                  />
                </div>
              </div>
            </div>

            <div id={leavePanelId} role="tabpanel">
              {filteredLeaves.length === 0 ? (
                <div {...stylex.props(qhrmStyles.emptyPad)}>
                  <EmptyState
                    inline
                    icon={<Calendar size={20} strokeWidth={1.6} aria-hidden="true" />}
                    title="Chưa có đơn nghỉ phép"
                    description="Bạn có thể gửi đơn nghỉ phép mới hoặc kiểm tra lại bộ lọc."
                    action={
                      <Button
                        variant="primary"
                        size="sm"
                        label="Gửi đơn nghỉ phép"
                        icon={<Plus size={15} strokeWidth={1.6} aria-hidden="true" />}
                        onClick={() => setCreateOpen(true)}
                      />
                    }
                  />
                </div>
              ) : (
                <div {...stylex.props(qhrmStyles.tableScroll)}>
                  <Table
                    density="balanced"
                    dividers="rows"
                    hasHover
                    aria-label="Danh sách đơn xin nghỉ phép"
                  >
                    <TableHeader>
                      <TableRow isHeaderRow>
                        <TableHeaderCell>Mã đơn</TableHeaderCell>
                        <TableHeaderCell>Nhân sự</TableHeaderCell>
                        <TableHeaderCell>Phòng ban</TableHeaderCell>
                        <TableHeaderCell>Loại phép</TableHeaderCell>
                        <TableHeaderCell>Từ ngày – Đến ngày</TableHeaderCell>
                        <TableHeaderCell>Số ngày</TableHeaderCell>
                        <TableHeaderCell>Lý do</TableHeaderCell>
                        <TableHeaderCell>Trạng thái</TableHeaderCell>
                        <TableHeaderCell>Thao tác</TableHeaderCell>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredLeaves.map((row) => {
                        const selected = row.id === selectedLeaveId;
                        const showDecisionButtons = row.status === 'Chờ duyệt' && canApprove;
                        return (
                          <TableRow
                            key={row.id}
                            data-selected={selected ? 'true' : undefined}
                            xstyle={
                              selected
                                ? [qhrmStyles.clickableRow, qhrmStyles.selectedRow]
                                : [qhrmStyles.clickableRow]
                            }
                            onClick={() => setSelectedLeaveId(row.id)}
                          >
                            <TableCell>
                              <button
                                type="button"
                                {...stylex.props(qhrmStyles.rowTriggerBtn)}
                                aria-current={selected ? 'true' : undefined}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setSelectedLeaveId(row.id);
                                }}
                              >
                                <Text type="code" size="sm" weight="medium" hasTabularNumbers>
                                  {row.code}
                                </Text>
                              </button>
                            </TableCell>
                            <TableCell>
                              <VStack gap={0.5}>
                                <Text size="sm" weight="medium">
                                  {row.employeeName}
                                </Text>
                                <Text type="supporting" color="secondary" hasTabularNumbers>
                                  {row.employeeCode}
                                </Text>
                              </VStack>
                            </TableCell>
                            <TableCell>
                              <Text size="sm">{row.departmentName}</Text>
                            </TableCell>
                            <TableCell>
                              <Text size="sm">{row.type}</Text>
                            </TableCell>
                            <TableCell>
                              <Text size="sm" hasTabularNumbers>
                                {formatLeaveDateRange(row.fromDate, row.toDate)}
                              </Text>
                            </TableCell>
                            <TableCell>
                              <Text size="sm" hasTabularNumbers>
                                {`${row.days} ngày`}
                              </Text>
                            </TableCell>
                            <TableCell xstyle={qhrmStyles.truncateCell}>
                              <span title={row.reason}>
                                <Text size="sm">{row.reason}</Text>
                              </span>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={leaveStatusBadgeVariant(row.status)}
                                label={row.status}
                              />
                            </TableCell>
                            <TableCell xstyle={qhrmStyles.nowrapCell}>
                              <div
                                {...stylex.props(qhrmStyles.interactiveSlot)}
                                onClick={(event) => event.stopPropagation()}
                              >
                                {showDecisionButtons ? (
                                  <>
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      label={`Duyệt đơn ${row.code}`}
                                      icon={<Check size={15} strokeWidth={1.5} aria-hidden="true" />}
                                      onClick={() => onApproveLeave(row.id, me.name)}
                                    >
                                      Duyệt
                                    </Button>
                                    <Button
                                      variant="destructive"
                                      size="sm"
                                      label={`Từ chối đơn ${row.code}`}
                                      icon={<X size={15} strokeWidth={1.5} aria-hidden="true" />}
                                      onClick={() => openRejectModal(row)}
                                    >
                                      Từ chối
                                    </Button>
                                  </>
                                ) : (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    label="Chi tiết"
                                    onClick={() => setSelectedLeaveId(row.id)}
                                  />
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>

            <div {...stylex.props(qhrmStyles.cardFootBar)}>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Hiển thị ${filteredLeaves.length} đơn nghỉ phép`}
              </Text>
              <Text type="supporting" color="secondary">
                {!canApprove
                  ? 'Quyền duyệt đơn chỉ áp dụng cho vai trò Quản lý hoặc Giám đốc'
                  : 'Đơn được duyệt sẽ tự động cập nhật quỹ phép và bảng chấm công'}
              </Text>
            </div>
          </Card>
        </div>

        <DetailDrawer
          open={Boolean(selectedLeave)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setSelectedLeaveId(null);
          }}
          title={selectedLeave ? `Đơn nghỉ phép ${selectedLeave.code}` : ''}
          subtitle={
            selectedLeave
              ? `${selectedLeave.employeeName} · ${selectedLeave.departmentName}`
              : undefined
          }
          footer={
            selectedLeave && selectedLeave.status === 'Chờ duyệt' && canApprove ? (
              <div {...stylex.props(qhrmStyles.drawerActionsEnd)}>
                <Button
                  variant="destructive"
                  size="sm"
                  label="Từ chối"
                  onClick={() => openRejectModal(selectedLeave)}
                />
                <Button
                  variant="primary"
                  size="sm"
                  label="Duyệt đơn"
                  onClick={() => onApproveLeave(selectedLeave.id, me.name)}
                />
              </div>
            ) : (
              <div {...stylex.props(qhrmStyles.drawerActionsEnd)}>
                <Button
                  variant="secondary"
                  size="sm"
                  label="Đóng"
                  onClick={() => setSelectedLeaveId(null)}
                />
              </div>
            )
          }
        >
          {selectedLeave ? (
            <VStack gap={4}>
              <MetadataList>
                <MetadataListItem label="Mã đơn">
                  <Text type="code" size="sm" hasTabularNumbers>
                    {selectedLeave.code}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Nhân sự">
                  {`${selectedLeave.employeeName} (${selectedLeave.employeeCode})`}
                </MetadataListItem>
                <MetadataListItem label="Phòng ban">{selectedLeave.departmentName}</MetadataListItem>
                <MetadataListItem label="Loại phép">{selectedLeave.type}</MetadataListItem>
                <MetadataListItem label="Từ ngày – Đến ngày">
                  <Text size="sm" hasTabularNumbers>
                    {formatLeaveDateRange(selectedLeave.fromDate, selectedLeave.toDate)}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Số ngày nghỉ">
                  <Text size="sm" hasTabularNumbers>
                    {`${selectedLeave.days} ngày`}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Người duyệt">{selectedLeave.approverName}</MetadataListItem>
                <MetadataListItem label="Thời gian gửi">
                  <Text size="sm" hasTabularNumbers>
                    {selectedLeave.createdAtLabel}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Trạng thái">
                  <Badge
                    variant={leaveStatusBadgeVariant(selectedLeave.status)}
                    label={selectedLeave.status}
                  />
                </MetadataListItem>
                {selectedLeave.reviewedByName ? (
                  <>
                    <MetadataListItem label="Người xử lý">
                      {selectedLeave.reviewedByName}
                    </MetadataListItem>
                    <MetadataListItem label="Thời gian xử lý">
                      <Text size="sm" hasTabularNumbers>
                        {selectedLeave.reviewedAtLabel ?? '—'}
                      </Text>
                    </MetadataListItem>
                  </>
                ) : null}
              </MetadataList>

              <div {...stylex.props(qhrmStyles.noteBox)}>
                <Text type="supporting" color="secondary" weight="medium">
                  Lý do xin nghỉ phép
                </Text>
                <Text as="p" size="sm">
                  {selectedLeave.reason}
                </Text>
              </div>

              {selectedLeave.status === 'Từ chối' && selectedLeave.rejectionReason ? (
                <div {...stylex.props(qhrmStyles.noteBox, qhrmStyles.noteBoxDanger)}>
                  <Text type="supporting" color="secondary" weight="medium">
                    Lý do từ chối
                  </Text>
                  <Text as="p" size="sm">
                    {selectedLeave.rejectionReason}
                  </Text>
                </div>
              ) : null}

              {selectedLeave.status === 'Đã duyệt' ? (
                <div {...stylex.props(qhrmStyles.noteBox, qhrmStyles.noteBoxSuccess)}>
                  <Text type="supporting" color="secondary" weight="medium">
                    Kết quả đồng bộ
                  </Text>
                  <Text as="p" size="sm" hasTabularNumbers>
                    {`Đã cập nhật trạng thái Nghỉ phép trên bảng chấm công cho ${formatLeaveDateRange(selectedLeave.fromDate, selectedLeave.toDate)}.`}
                  </Text>
                </div>
              ) : null}
            </VStack>
          ) : null}
        </DetailDrawer>
      </div>

      <CreateLeaveModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        me={me}
        users={users}
        remainingAnnualDays={myBalance.remainingDays}
        onSubmit={onCreateLeave}
      />

      <Dialog
        isOpen={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRejectTarget(null);
            setRejectionReason('');
            setRejectionError(null);
          }
        }}
        width={480}
        padding={5}
        purpose="form"
      >
        {rejectTarget ? (
          <form
            onSubmit={handleConfirmReject}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
                event.preventDefault();
              }
            }}
            noValidate
            {...stylex.props(qhrmStyles.formColumn)}
          >
            <Layout
              header={
                <DialogHeader
                  title={`Từ chối đơn ${rejectTarget.code}`}
                  subtitle={`Nhân sự: ${rejectTarget.employeeName} · ${formatLeaveDateRange(rejectTarget.fromDate, rejectTarget.toDate)} (${rejectTarget.days} ngày)`}
                  onOpenChange={(open) => {
                    if (!open) {
                      setRejectTarget(null);
                      setRejectionReason('');
                      setRejectionError(null);
                    }
                  }}
                  hasDivider
                />
              }
              content={
                <LayoutContent padding={5}>
                  <TextArea
                    ref={rejectReasonRef}
                    id="leave-reject-reason"
                    label="Lý do từ chối"
                    isRequired
                    width="100%"
                    rows={3}
                    value={rejectionReason}
                    onChange={(val) => {
                      setRejectionReason(val);
                      if (rejectionError) setRejectionError(null);
                    }}
                    placeholder="Nhập lý do từ chối để nhân sự nắm rõ và sắp xếp lại lịch"
                    status={
                      rejectionError ? { type: 'error', message: rejectionError } : undefined
                    }
                  />
                </LayoutContent>
              }
              footer={
                <LayoutFooter hasDivider>
                  <div {...stylex.props(qhrmStyles.modalFooterBar)}>
                    <Button
                      variant="secondary"
                      label="Hủy"
                      onClick={() => setRejectTarget(null)}
                    />
                    <Button type="submit" variant="destructive" label="Xác nhận từ chối" />
                  </div>
                </LayoutFooter>
              }
            />
          </form>
        ) : null}
      </Dialog>
        </>
      )}
    </section>
  );
}
