'use client';

import * as React from 'react';
import { BarChart3, Clock, MessageSquare, Plus, Search, UserCheck, Users } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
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
import * as stylex from '@stylexjs/stylex';
import { getLocalDateIso } from '../../lib/date';
import { ConfirmDialog, DetailDrawer, EmptyState, KpiGrid, PageHeader, toast, useDesktopViewport } from '../ui';
import { CrmRowMenu } from './CrmRowMenu';
import {
  CONTACT_CHANNELS,
  CONTACT_ROLES,
  formatCrmDate,
  formatCrmRelativeDate,
  formatViCount,
  getIsoDaysDiff,
  ownerInitialsOf,
  sanitizeCrmCell,
  toneForOwner,
  type ContactChannel,
  type ContactRoleType,
  type ContactRow,
  type CustomerRow,
} from './crm.storage';
import { qcrmStyles } from './qcrm.styles';

type SelectorOptionItem = SelectorProps['options'][number];
type RoleTabFilter = 'all' | ContactRoleType;

const CONTACT_ROLE_BADGE_VARIANT: Record<ContactRoleType, BadgeVariant> = {
  'Đầu mối chính': 'success',
  'Đầu mối kỹ thuật': 'info',
  'Đầu mối thanh toán': 'warning',
  'Liên hệ phụ': 'neutral',
};

const ROLE_OPTIONS: SelectorOptionItem[] = CONTACT_ROLES.map((role) => ({
  value: role,
  label: role,
}));

const CHANNEL_OPTIONS: SelectorOptionItem[] = CONTACT_CHANNELS.map((channel) => ({
  value: channel,
  label: channel,
}));

const CHANNEL_FILTER_OPTIONS: SelectorOptionItem[] = [
  { value: 'all', label: 'Tất cả kênh' },
  ...CHANNEL_OPTIONS,
];

function CreateContactModal({
  open,
  onOpenChange,
  customers,
  ownerNames,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customers: readonly CustomerRow[];
  ownerNames: readonly string[];
  onCreated: (contact: ContactRow) => void;
}) {
  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      width={560}
      padding={5}
      purpose="form"
    >
      {open ? (
        <CreateContactDialog
          onOpenChange={onOpenChange}
          customers={customers}
          ownerNames={ownerNames}
          onCreated={onCreated}
        />
      ) : null}
    </Dialog>
  );
}

function CreateContactDialog({
  onOpenChange,
  customers,
  ownerNames,
  onCreated,
}: {
  onOpenChange: (open: boolean) => void;
  customers: readonly CustomerRow[];
  ownerNames: readonly string[];
  onCreated: (contact: ContactRow) => void;
}) {
  const [fullName, setFullName] = React.useState('');
  const [jobTitle, setJobTitle] = React.useState('');
  const [customerId, setCustomerId] = React.useState(customers[0]?.id ?? '');
  const [phone, setPhone] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [contactRole, setContactRole] = React.useState<ContactRoleType>('Đầu mối chính');
  const [channel, setChannel] = React.useState<ContactChannel>('Điện thoại');
  const [ownerName, setOwnerName] = React.useState(ownerNames[0] ?? 'Lan Anh');
  const [initialNote, setInitialNote] = React.useState('');
  const [errors, setErrors] = React.useState<{
    fullName?: string;
    jobTitle?: string;
    customerId?: string;
    phone?: string;
    email?: string;
  }>({});

  const fullNameRef = React.useRef<HTMLInputElement>(null);
  const jobTitleRef = React.useRef<HTMLInputElement>(null);
  const customerRef = React.useRef<HTMLButtonElement>(null);
  const phoneRef = React.useRef<HTMLInputElement>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);

  const close = React.useCallback(() => onOpenChange(false), [onOpenChange]);

  const customerOptions = React.useMemo<SelectorOptionItem[]>(
    () => customers.map((c) => ({ value: c.id, label: c.name, description: c.industry })),
    [customers],
  );

  const ownerOptions = React.useMemo<SelectorOptionItem[]>(
    () => ownerNames.map((o) => ({ value: o, label: o })),
    [ownerNames],
  );

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = sanitizeCrmCell(fullName);
    const trimmedTitle = sanitizeCrmCell(jobTitle);
    const trimmedPhone = sanitizeCrmCell(phone);
    const trimmedEmail = sanitizeCrmCell(email).toLowerCase();

    const nextErrors: typeof errors = {};
    if (!trimmedName) nextErrors.fullName = 'Vui lòng nhập họ tên đầu mối.';
    if (!trimmedTitle) nextErrors.jobTitle = 'Vui lòng nhập vai trò hoặc chức vụ.';
    if (!customerId) nextErrors.customerId = 'Vui lòng chọn khách hàng.';
    if (!trimmedPhone || trimmedPhone.replace(/\D/g, '').length < 8) {
      nextErrors.phone = 'Vui lòng nhập số điện thoại hợp lệ.';
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = 'Vui lòng nhập email hợp lệ.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.fullName) fullNameRef.current?.focus();
      else if (nextErrors.jobTitle) jobTitleRef.current?.focus();
      else if (nextErrors.customerId) customerRef.current?.focus();
      else if (nextErrors.phone) phoneRef.current?.focus();
      else if (nextErrors.email) emailRef.current?.focus();
      return;
    }

    const customer = customers.find((c) => c.id === customerId);
    const todayIso = getLocalDateIso();
    const finalOwner = sanitizeCrmCell(ownerName) || 'Lan Anh';
    const noteText = sanitizeCrmCell(initialNote) || 'Khởi tạo hồ sơ đầu mối liên hệ.';

    onCreated({
      id: `ct-${Date.now()}`,
      fullName: trimmedName,
      jobTitle: trimmedTitle,
      customerId,
      customerName: customer?.name ?? 'Khách hàng mới',
      phone: trimmedPhone,
      email: trimmedEmail,
      contactRole,
      channel,
      lastInteractionIso: todayIso,
      ownerName: finalOwner,
      ownerInitials: ownerInitialsOf(finalOwner),
      ownerTone: toneForOwner(finalOwner),
      interactions: [
        {
          id: `int-${Date.now()}`,
          dateIso: todayIso,
          channel,
          note: noteText,
          by: finalOwner,
        },
      ],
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
      {...stylex.props(qcrmStyles.formColumn)}
    >
      <Layout
        header={
          <DialogHeader
            title="Thêm đầu mối liên hệ"
            subtitle="Lưu thông tin đầu mối phụ trách phía khách hàng và kênh làm việc chính"
            onOpenChange={(nextOpen) => {
              if (!nextOpen) close();
            }}
            hasDivider
          />
        }
        content={
          <LayoutContent padding={5}>
            <div {...stylex.props(qcrmStyles.modalGrid)}>
              <div {...stylex.props(qcrmStyles.modalField)}>
                <TextInput
                  ref={fullNameRef}
                  id="ct-fullname"
                  label="Họ tên đầu mối"
                  isRequired
                  width="100%"
                  value={fullName}
                  onChange={(val) => {
                    setFullName(val);
                    if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: undefined }));
                  }}
                  placeholder="Nguyễn Văn An"
                  status={errors.fullName ? { type: 'error', message: errors.fullName } : undefined}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <TextInput
                  ref={jobTitleRef}
                  id="ct-jobtitle"
                  label="Vai trò / Chức vụ"
                  isRequired
                  width="100%"
                  value={jobTitle}
                  onChange={(val) => {
                    setJobTitle(val);
                    if (errors.jobTitle) setErrors((prev) => ({ ...prev, jobTitle: undefined }));
                  }}
                  placeholder="Giám đốc vận hành"
                  status={errors.jobTitle ? { type: 'error', message: errors.jobTitle } : undefined}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  ref={customerRef}
                  id="ct-customer"
                  label="Khách hàng"
                  isRequired
                  width="100%"
                  value={customerId || undefined}
                  onChange={(val) => {
                    setCustomerId(val ?? '');
                    if (errors.customerId) setErrors((prev) => ({ ...prev, customerId: undefined }));
                  }}
                  options={customerOptions}
                  placeholder="Chọn khách hàng"
                  status={
                    errors.customerId ? { type: 'error', message: errors.customerId } : undefined
                  }
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  id="ct-role"
                  label="Vai trò đầu mối"
                  width="100%"
                  value={contactRole}
                  onChange={(val) => {
                    if (val) setContactRole(val as ContactRoleType);
                  }}
                  options={ROLE_OPTIONS}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <TextInput
                  ref={phoneRef}
                  id="ct-phone"
                  type="tel"
                  label="Số điện thoại"
                  isRequired
                  width="100%"
                  value={phone}
                  onChange={(val) => {
                    setPhone(val);
                    if (errors.phone) setErrors((prev) => ({ ...prev, phone: undefined }));
                  }}
                  placeholder="0903 123 456"
                  status={errors.phone ? { type: 'error', message: errors.phone } : undefined}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <TextInput
                  ref={emailRef}
                  id="ct-email"
                  type="email"
                  label="Email"
                  isRequired
                  hasSpellCheck={false}
                  width="100%"
                  value={email}
                  onChange={(val) => {
                    setEmail(val);
                    if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                  placeholder="an.nguyen@congty.vn"
                  status={errors.email ? { type: 'error', message: errors.email } : undefined}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  id="ct-channel"
                  label="Kênh liên hệ"
                  width="100%"
                  value={channel}
                  onChange={(val) => {
                    if (val) setChannel(val as ContactChannel);
                  }}
                  options={CHANNEL_OPTIONS}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  id="ct-owner"
                  label="Phụ trách"
                  width="100%"
                  value={ownerName}
                  onChange={(val) => {
                    if (val) setOwnerName(val);
                  }}
                  options={ownerOptions}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalFullSpan)}>
                <TextArea
                  id="ct-note"
                  label="Ghi chú tương tác ban đầu"
                  rows={2}
                  width="100%"
                  value={initialNote}
                  onChange={setInitialNote}
                  placeholder="Nội dung trao đổi gần nhất với đầu mối"
                />
              </div>
            </div>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <div {...stylex.props(qcrmStyles.modalFooterBar)}>
              <Button variant="secondary" label="Hủy" onClick={close} />
              <Button
                type="submit"
                variant="primary"
                label="Lưu liên hệ"
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
              />
            </div>
          </LayoutFooter>
        }
      />
    </form>
  );
}

function ContactDetailContent({
  contact,
  onLogInteraction,
  onUpdateRole,
}: {
  contact: ContactRow;
  onLogInteraction: (channel: ContactChannel, note: string) => void;
  onUpdateRole: (role: ContactRoleType) => void;
}) {
  const [logChannel, setLogChannel] = React.useState<ContactChannel>(contact.channel);
  const [logNote, setLogNote] = React.useState('');

  React.useEffect(() => {
    setLogChannel(contact.channel);
    setLogNote('');
  }, [contact.id, contact.channel]);

  function handleRecordClick() {
    onLogInteraction(
      logChannel,
      sanitizeCrmCell(logNote) || `Trao đổi với ${contact.fullName} qua ${logChannel}.`,
    );
    setLogNote('');
  }

  return (
    <div {...stylex.props(qcrmStyles.drawerStack)}>
      <MetadataList>
        <MetadataListItem label="Khách hàng">{contact.customerName}</MetadataListItem>
        <MetadataListItem label="Chức vụ">{contact.jobTitle}</MetadataListItem>
        <MetadataListItem label="Số điện thoại">
          <Text size="sm" hasTabularNumbers>
            {contact.phone}
          </Text>
        </MetadataListItem>
        <MetadataListItem label="Email">{contact.email}</MetadataListItem>
        <MetadataListItem label="Kênh chính">{contact.channel}</MetadataListItem>
        <MetadataListItem label="Tương tác gần nhất">
          <Text size="sm" hasTabularNumbers>
            {`${formatCrmRelativeDate(contact.lastInteractionIso)} (${formatCrmDate(contact.lastInteractionIso)})`}
          </Text>
        </MetadataListItem>
        <MetadataListItem label="Phụ trách">{contact.ownerName}</MetadataListItem>
      </MetadataList>

      <Selector
        id="ct-detail-role"
        label="Vai trò đầu mối"
        width="100%"
        value={contact.contactRole}
        onChange={(val) => {
          if (val) onUpdateRole(val as ContactRoleType);
        }}
        options={ROLE_OPTIONS}
      />

      <div {...stylex.props(qcrmStyles.interactionBox)}>
        <Heading level={3}>Cập nhật tương tác mới</Heading>
        <Selector
          id="ct-log-channel"
          label="Kênh tương tác"
          size="sm"
          width="100%"
          value={logChannel}
          onChange={(val) => {
            if (val) setLogChannel(val as ContactChannel);
          }}
          options={CHANNEL_OPTIONS}
        />
        <TextArea
          id="ct-log-note"
          label="Nội dung trao đổi"
          rows={2}
          width="100%"
          value={logNote}
          onChange={setLogNote}
          placeholder="Ghi chú ngắn gọn kết quả cuộc gọi, email hoặc buổi gặp"
        />
        <div>
          <Button
            variant="secondary"
            size="sm"
            label="Ghi nhận tương tác"
            icon={<MessageSquare size={15} strokeWidth={1.5} aria-hidden="true" />}
            onClick={handleRecordClick}
          />
        </div>
      </div>

      <div {...stylex.props(qcrmStyles.drawerStack)}>
        <Heading level={3}>
          {`Lịch sử tương tác (${formatViCount(contact.interactions.length)})`}
        </Heading>
        <ul {...stylex.props(qcrmStyles.historyList)}>
          {contact.interactions.map((entry) => (
            <li key={entry.id} {...stylex.props(qcrmStyles.historyItem)}>
              <div {...stylex.props(qcrmStyles.historyMeta)}>
                <Badge variant="neutral" label={entry.channel} />
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {formatCrmRelativeDate(entry.dateIso)}
                </Text>
              </div>
              <Text as="p" type="supporting" color="secondary">
                {entry.note}
              </Text>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export interface CrmContactsViewProps {
  contacts: ContactRow[];
  customers: CustomerRow[];
  ownerNames: readonly string[];
  onUpdateContacts: (next: ContactRow[]) => void;
}

export function CrmContactsView({
  contacts,
  customers,
  ownerNames,
  onUpdateContacts,
}: CrmContactsViewProps) {
  const [roleTab, setRoleTab] = React.useState<RoleTabFilter>('all');
  const [customerFilter, setCustomerFilter] = React.useState<string>('all');
  const [channelFilter, setChannelFilter] = React.useState<'all' | ContactChannel>('all');
  const [search, setSearch] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [detailContactId, setDetailContactId] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<ContactRow | null>(null);

  const tabIdPrefix = React.useId();
  const panelId = React.useId();
  const isDesktopSplit = useDesktopViewport();

  const customerFilterOptions = React.useMemo<SelectorOptionItem[]>(
    () => [
      { value: 'all', label: 'Tất cả khách hàng' },
      ...customers.map((c) => ({ value: c.id, label: c.name })),
    ],
    [customers],
  );

  const primaryContactsCount = contacts.filter((c) => c.contactRole === 'Đầu mối chính').length;
  const interactedLast7Days = contacts.filter((c) => {
    const diff = getIsoDaysDiff(c.lastInteractionIso);
    return Number.isFinite(diff) && diff >= -7 && diff <= 0;
  }).length;
  const totalInteractionsCount = contacts.reduce((sum, c) => sum + c.interactions.length, 0);

  const normalizedQuery = search.trim().toLowerCase();
  const visibleContacts = contacts.filter((ct) => {
    if (roleTab !== 'all' && ct.contactRole !== roleTab) return false;
    if (customerFilter !== 'all' && ct.customerId !== customerFilter) return false;
    if (channelFilter !== 'all' && ct.channel !== channelFilter) return false;
    if (!normalizedQuery) return true;
    return (
      ct.fullName.toLowerCase().includes(normalizedQuery) ||
      ct.jobTitle.toLowerCase().includes(normalizedQuery) ||
      ct.customerName.toLowerCase().includes(normalizedQuery) ||
      ct.phone.toLowerCase().includes(normalizedQuery) ||
      ct.email.toLowerCase().includes(normalizedQuery) ||
      ct.ownerName.toLowerCase().includes(normalizedQuery)
    );
  });

  function handleRecordInteraction(contactId: string, channel: ContactChannel, note: string) {
    const target = contacts.find((c) => c.id === contactId);
    if (!target) return;
    const todayIso = getLocalDateIso();
    const newEntry = {
      id: `int-${Date.now()}`,
      dateIso: todayIso,
      channel,
      note,
      by: target.ownerName,
    };
    const next = contacts.map((item) =>
      item.id === contactId
        ? {
            ...item,
            lastInteractionIso: todayIso,
            interactions: [newEntry, ...item.interactions],
          }
        : item,
    );
    onUpdateContacts(next);
    toast.success(`Đã ghi nhận tương tác với ${target.fullName}`);
  }

  function handleDeleteContact(contactId: string) {
    const target = contacts.find((c) => c.id === contactId);
    if (!target) return;
    onUpdateContacts(contacts.filter((c) => c.id !== contactId));
    if (detailContactId === contactId) setDetailContactId(null);
    setDeleteTarget(null);
    toast.success(`Đã xóa đầu mối ${target.fullName}`);
  }

  function buildRowMenuItems(ct: ContactRow): DropdownMenuOption[] {
    return [
      {
        id: 'detail',
        label: 'Xem chi tiết đầu mối',
        onClick: () => setDetailContactId(ct.id),
      },
      {
        id: 'log-interaction',
        label: 'Ghi nhận tương tác',
        onClick: () =>
          handleRecordInteraction(
            ct.id,
            ct.channel,
            `Trao đổi nhanh với ${ct.fullName} qua ${ct.channel}.`,
          ),
      },
      { type: 'divider' },
      {
        id: 'delete',
        label: 'Xóa đầu mối',
        variant: 'destructive',
        onClick: () => setDeleteTarget(ct),
      },
    ];
  }

  const detailContact = detailContactId
    ? (contacts.find((c) => c.id === detailContactId) ?? null)
    : null;
  const isSplitOpen = Boolean(detailContact) && isDesktopSplit;

  const roleTabs: Array<{ id: RoleTabFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: contacts.length },
    ...CONTACT_ROLES.map((roleName) => ({
      id: roleName,
      label: roleName,
      count: contacts.filter((c) => c.contactRole === roleName).length,
    })),
  ];

  return (
    <section aria-label="Liên hệ" {...stylex.props(qcrmStyles.page)}>
      <PageHeader
        title="Liên hệ"
        subtitle="Quản lý đầu mối liên hệ theo khách hàng, vai trò phụ trách và lịch sử tương tác"
        actions={
          <Button
            variant="primary"
            label="Thêm liên hệ"
            icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
            onClick={() => setCreating(true)}
          />
        }
      />

      <KpiGrid
        ariaLabel="Thống kê đầu mối liên hệ"
        items={[
          {
            id: 'total-contacts',
            label: 'Tổng đầu mối liên hệ',
            value: formatViCount(contacts.length),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {`Gắn với ${formatViCount(customers.length)} khách hàng`}
              </Text>
            ),
            icon: <Users size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'primary-contacts',
            label: 'Đầu mối chính',
            value: formatViCount(primaryContactsCount),
            note: 'Người quyết định và phê duyệt chính',
            tone: 'success',
            icon: <UserCheck size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'recent-contacts',
            label: 'Tương tác 7 ngày qua',
            value: formatViCount(interactedLast7Days),
            note: 'Đầu mối vừa có trao đổi gần đây',
            tone: 'info',
            icon: <Clock size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'total-interactions',
            label: 'Tổng lượt tương tác',
            value: formatViCount(totalInteractionsCount),
            note: 'Lịch sử trao đổi đã ghi nhận',
            icon: <BarChart3 size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
        ]}
      />

      <div {...stylex.props(qcrmStyles.splitBody)}>
        <div {...stylex.props(qcrmStyles.splitMain)}>
          <Card padding={0} xstyle={qcrmStyles.sectionCard}>
            <div {...stylex.props(qcrmStyles.cardHeadBar)}>
              <div {...stylex.props(qcrmStyles.cardHeadMeta)}>
                <Heading level={2}>Danh sách đầu mối liên hệ</Heading>
                <Badge variant="neutral" label={formatViCount(visibleContacts.length)} />
              </div>
              <div {...stylex.props(qcrmStyles.filterControls)}>
                <div {...stylex.props(qcrmStyles.headerSearchItem)}>
                  <TextInput
                    type="search"
                    label="Tìm đầu mối liên hệ"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    hasClear
                    startIcon={<Search size={15} strokeWidth={1.5} aria-hidden="true" />}
                    value={search}
                    onChange={setSearch}
                    placeholder="Tìm tên đầu mối, SĐT, email"
                  />
                </div>
                <div {...stylex.props(qcrmStyles.filterSelectItem)}>
                  <Selector
                    label="Lọc theo khách hàng"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    value={customerFilter}
                    onChange={(val) => {
                      if (val) setCustomerFilter(val);
                    }}
                    options={customerFilterOptions}
                  />
                </div>
                <div {...stylex.props(qcrmStyles.filterSelectItem)}>
                  <Selector
                    label="Lọc theo kênh chính"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    value={channelFilter}
                    onChange={(val) => {
                      if (val) setChannelFilter(val as 'all' | ContactChannel);
                    }}
                    options={CHANNEL_FILTER_OPTIONS}
                  />
                </div>
              </div>
            </div>

            <div {...stylex.props(qcrmStyles.toolbar)}>
              <div {...stylex.props(qcrmStyles.tabStripWrap)}>
                <TabList
                  value={roleTab}
                  onChange={(val) => setRoleTab(val as RoleTabFilter)}
                  size="sm"
                  role="tablist"
                  aria-label="Vai trò đầu mối"
                >
                  {roleTabs.map((item) => (
                    <Tab
                      key={item.id}
                      id={`${tabIdPrefix}-${item.id}`}
                      value={item.id}
                      label={item.label}
                      endContent={<Badge variant="neutral" label={formatViCount(item.count)} />}
                      panelId={panelId}
                    />
                  ))}
                </TabList>
              </div>
            </div>

            <div id={panelId} role="tabpanel" aria-labelledby={`${tabIdPrefix}-${roleTab}`}>
              {visibleContacts.length === 0 ? (
                <div {...stylex.props(qcrmStyles.emptyPad)}>
                  <EmptyState
                    inline
                    icon={<Users size={20} strokeWidth={1.6} aria-hidden="true" />}
                    title={
                      contacts.length === 0
                        ? 'Chưa có đầu mối liên hệ nào'
                        : 'Không tìm thấy đầu mối liên hệ phù hợp'
                    }
                    description={
                      contacts.length === 0
                        ? 'Lưu người liên hệ phía khách hàng để quản lý lịch sử trao đổi tập trung.'
                        : 'Thử xóa bộ lọc vai trò, khách hàng hoặc từ khóa tìm kiếm.'
                    }
                    action={
                      contacts.length === 0 ? (
                        <Button
                          variant="primary"
                          size="sm"
                          label="Thêm liên hệ"
                          icon={<Plus size={15} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={() => setCreating(true)}
                        />
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          label="Xóa bộ lọc"
                          onClick={() => {
                            setRoleTab('all');
                            setCustomerFilter('all');
                            setChannelFilter('all');
                            setSearch('');
                          }}
                        />
                      )
                    }
                  />
                </div>
              ) : (
                <div tabIndex={0} {...stylex.props(qcrmStyles.tableScroll)}>
                  <Table
                    density="balanced"
                    dividers="rows"
                    hasHover
                    aria-label="Danh sách đầu mối liên hệ"
                  >
                    <TableHeader>
                      <TableRow isHeaderRow>
                        <TableHeaderCell>Đầu mối / Chức vụ</TableHeaderCell>
                        {!isSplitOpen ? <TableHeaderCell>Khách hàng</TableHeaderCell> : null}
                        {!isSplitOpen ? <TableHeaderCell>Thông tin liên hệ</TableHeaderCell> : null}
                        <TableHeaderCell>Vai trò</TableHeaderCell>
                        <TableHeaderCell>Tương tác gần nhất</TableHeaderCell>
                        {!isSplitOpen ? <TableHeaderCell>Phụ trách</TableHeaderCell> : null}
                        <TableHeaderCell aria-label="Thao tác" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleContacts.map((ct) => {
                        const selected = detailContactId === ct.id;
                        const relativeDate = formatCrmRelativeDate(ct.lastInteractionIso);
                        return (
                          <TableRow
                            key={ct.id}
                            data-selected={selected ? 'true' : undefined}
                            xstyle={
                              selected
                                ? [qcrmStyles.clickableRow, qcrmStyles.selectedRow]
                                : [qcrmStyles.clickableRow]
                            }
                            onClick={(event) => {
                              if ((event.target as HTMLElement).closest('button, a, input, [role="menu"]')) {
                                return;
                              }
                              setDetailContactId(ct.id);
                            }}
                          >
                            <TableCell xstyle={qcrmStyles.titleColCell}>
                              <button
                                type="button"
                                aria-current={selected ? 'true' : undefined}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setDetailContactId(ct.id);
                                }}
                                {...stylex.props(qcrmStyles.rowTriggerBtn)}
                              >
                                {ct.fullName}
                              </button>
                              <div {...stylex.props(qcrmStyles.cellSubtext)}>
                                <Text type="supporting" color="secondary">
                                  {isSplitOpen
                                    ? `${ct.jobTitle} · ${ct.customerName}`
                                    : ct.jobTitle}
                                </Text>
                              </div>
                            </TableCell>
                            {!isSplitOpen ? (
                              <TableCell>
                                <Text size="sm">{ct.customerName}</Text>
                              </TableCell>
                            ) : null}
                            {!isSplitOpen ? (
                              <TableCell>
                                <div>
                                  <Text size="sm" hasTabularNumbers>
                                    {ct.phone}
                                  </Text>
                                </div>
                                <div {...stylex.props(qcrmStyles.cellSubtext)}>
                                  <Text type="supporting" color="secondary">
                                    {ct.email}
                                  </Text>
                                </div>
                              </TableCell>
                            ) : null}
                            <TableCell xstyle={qcrmStyles.nowrapCell}>
                              <Badge
                                variant={CONTACT_ROLE_BADGE_VARIANT[ct.contactRole]}
                                label={ct.contactRole}
                              />
                            </TableCell>
                            <TableCell xstyle={qcrmStyles.nowrapCell}>
                              <div>
                                <Text size="sm" hasTabularNumbers>
                                  {relativeDate}
                                </Text>
                              </div>
                              <div {...stylex.props(qcrmStyles.cellSubtext)}>
                                <Text type="supporting" color="secondary">
                                  {ct.channel}
                                </Text>
                              </div>
                            </TableCell>
                            {!isSplitOpen ? (
                              <TableCell xstyle={qcrmStyles.nowrapCell}>
                                <HStack gap={2} vAlign="center">
                                  <Avatar name={ct.ownerName} size="xsm" tooltip={false} />
                                  <Text size="sm">{ct.ownerName}</Text>
                                </HStack>
                              </TableCell>
                            ) : null}
                            <TableCell xstyle={qcrmStyles.nowrapCell}>
                              <div
                                {...stylex.props(qcrmStyles.interactiveSlot)}
                                onClick={(event) => event.stopPropagation()}
                              >
                                <CrmRowMenu
                                  triggerLabel={`Thao tác với ${ct.fullName}`}
                                  items={buildRowMenuItems(ct)}
                                />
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
          </Card>
        </div>

        <DetailDrawer
          open={Boolean(detailContact)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDetailContactId(null);
          }}
          title={detailContact?.fullName ?? ''}
          subtitle={
            detailContact ? `${detailContact.jobTitle} · ${detailContact.customerName}` : ''
          }
        >
          {detailContact ? (
            <ContactDetailContent
              contact={detailContact}
              onLogInteraction={(channel, note) =>
                handleRecordInteraction(detailContact.id, channel, note)
              }
              onUpdateRole={(nextRole) => {
                onUpdateContacts(
                  contacts.map((c) =>
                    c.id === detailContact.id ? { ...c, contactRole: nextRole } : c,
                  ),
                );
                toast.success(`Đã cập nhật vai trò cho ${detailContact.fullName}`);
              }}
            />
          ) : null}
        </DetailDrawer>
      </div>

      <CreateContactModal
        open={creating}
        onOpenChange={setCreating}
        customers={customers}
        ownerNames={ownerNames}
        onCreated={(created) => {
          onUpdateContacts([created, ...contacts]);
          toast.success(`Đã thêm đầu mối ${created.fullName}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeleteTarget(null);
        }}
        title="Xóa đầu mối liên hệ?"
        description={
          deleteTarget
            ? `Bạn có chắc chắn muốn xóa đầu mối ${deleteTarget.fullName}?`
            : ''
        }
        confirmLabel="Xóa đầu mối"
        onConfirm={() => {
          if (deleteTarget) {
            handleDeleteContact(deleteTarget.id);
          }
        }}
      />
    </section>
  );
}
