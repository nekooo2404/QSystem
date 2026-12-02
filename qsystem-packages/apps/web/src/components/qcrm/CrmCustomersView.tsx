'use client';

import * as React from 'react';
import { Building2, Plus, Search, Upload, User, UserCheck, Users } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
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
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { ApiError, apiFetch, invalidateApiCache } from '../../lib/api/client';
import {
  ConfirmDialog,
  DetailDrawer,
  EmptyState,
  ErrorState,
  KpiGrid,
  PageHeader,
  WorkspaceSkeleton,
  toast,
  useDesktopViewport,
} from '../ui';
import { CrmRowMenu } from './CrmRowMenu';
import {
  canUseCrmApiFallback,
  CUSTOMER_INDUSTRIES,
  CUSTOMER_STAGE_LIST,
  formatViCount,
  initialsOf,
  normalizeCustomerStage,
  ownerInitialsOf,
  sanitizeCrmCell,
  todayViDisplay,
  toneForOwner,
  type ContactRow,
  type CustomerRow,
  type CustomerSegment,
  type CustomerStage,
  type OpportunityRow,
} from './crm.storage';
import { qcrmStyles } from './qcrm.styles';

type SelectorOptionItem = SelectorProps['options'][number];

const MAX_IMPORT_ROWS = 500;
const STAGE_CYCLE: CustomerStage[] = ['Mới', 'Tiềm năng', 'Đàm phán', 'Đang chăm sóc'];

const CUSTOMER_STAGE_BADGE_VARIANT: Record<CustomerStage, BadgeVariant> = {
  'Đang chăm sóc': 'success',
  'Tiềm năng': 'warning',
  'Đàm phán': 'info',
  Mới: 'neutral',
};

const SEGMENT_OPTIONS: SelectorOptionItem[] = [
  { value: 'enterprise', label: 'Doanh nghiệp' },
  { value: 'individual', label: 'Cá nhân' },
];

const INDUSTRY_OPTIONS: SelectorOptionItem[] = CUSTOMER_INDUSTRIES.map((item) => ({
  value: item,
  label: item,
}));

const CUSTOMER_STAGE_OPTIONS: SelectorOptionItem[] = CUSTOMER_STAGE_LIST.map((stage) => ({
  value: stage,
  label: stage,
}));

const CUSTOMER_STAGE_FILTER_OPTIONS: SelectorOptionItem[] = [
  { value: 'all', label: 'Tất cả trạng thái' },
  ...CUSTOMER_STAGE_OPTIONS,
];

function parseCsvRecords(rawText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i += 1) {
    const ch = rawText[i];
    if (inQuotes) {
      if (ch === '"' && rawText[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (rawText[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

interface ParsedImportResult {
  rows: CustomerRow[];
  skipped: number;
  truncated: number;
  error?: string;
}

function parseImportedCustomers(
  fileName: string,
  rawText: string,
  existingEmails: Set<string>,
): ParsedImportResult {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    return {
      rows: [],
      skipped: 0,
      truncated: 0,
      error:
        'Định dạng Excel (.xlsx) chưa hỗ trợ nhập trực tiếp. Vui lòng xuất sang tệp .csv (UTF-8) hoặc .json.',
    };
  }

  const stamped = todayViDisplay();
  const baseStamp = Date.now();
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { rows: [], skipped: 0, truncated: 0, error: 'Tệp nhập dữ liệu trống.' };
  }

  const seenEmails = new Set(existingEmails);
  let skipped = 0;
  let truncated = 0;

  if (lowerName.endsWith('.json')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      const validObjects = items.filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object'),
      );
      if (validObjects.length > MAX_IMPORT_ROWS) {
        truncated = validObjects.length - MAX_IMPORT_ROWS;
      }
      const rows: CustomerRow[] = [];
      for (const [idx, item] of validObjects.slice(0, MAX_IMPORT_ROWS).entries()) {
        const name = sanitizeCrmCell(String(item.name ?? item.company ?? ''));
        const email = sanitizeCrmCell(String(item.email ?? '')).toLowerCase();
        if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seenEmails.has(email)) {
          skipped += 1;
          continue;
        }
        seenEmails.add(email);
        const owner = sanitizeCrmCell(String(item.ownerName ?? item.owner ?? 'Lan Anh')) || 'Lan Anh';
        const segment: CustomerSegment =
          item.segment === 'individual' || item.segment === 'Cá nhân' ? 'individual' : 'enterprise';
        rows.push({
          id: `c-imp-${baseStamp}-${idx}`,
          code: initialsOf(name),
          name,
          email,
          industry: sanitizeCrmCell(String(item.industry ?? 'Công nghệ')) || 'Công nghệ',
          segment,
          ownerInitials: ownerInitialsOf(owner),
          ownerName: owner,
          ownerTone: toneForOwner(owner),
          stage: normalizeCustomerStage(typeof item.stage === 'string' ? item.stage : undefined),
          lastContact: stamped,
        });
      }
      if (rows.length === 0) {
        return {
          rows: [],
          skipped,
          truncated,
          error: 'Không có khách hàng hợp lệ hoặc chưa trùng lặp trong tệp JSON.',
        };
      }
      return { rows, skipped, truncated };
    } catch {
      return { rows: [], skipped: 0, truncated: 0, error: 'Tệp JSON không đúng định dạng.' };
    }
  }

  if (lowerName.endsWith('.csv')) {
    const records = parseCsvRecords(trimmed);
    const hasHeader =
      records.length > 0 &&
      records[0].some((cell) => /name|email|khách hàng|tên/i.test(cell));
    const dataLines = hasHeader ? records.slice(1) : records;
    if (dataLines.length > MAX_IMPORT_ROWS) {
      truncated = dataLines.length - MAX_IMPORT_ROWS;
    }
    const rows: CustomerRow[] = [];
    for (const [idx, cols] of dataLines.slice(0, MAX_IMPORT_ROWS).entries()) {
      const name = sanitizeCrmCell(cols[0] ?? '');
      const email = sanitizeCrmCell(cols[1] ?? '').toLowerCase();
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seenEmails.has(email)) {
        skipped += 1;
        continue;
      }
      seenEmails.add(email);
      const industry = sanitizeCrmCell(cols[2] ?? '') || 'Công nghệ';
      const owner = sanitizeCrmCell(cols[3] ?? '') || 'Lan Anh';
      const stage = normalizeCustomerStage(sanitizeCrmCell(cols[4] ?? ''));
      const segRaw = sanitizeCrmCell(cols[5] ?? '').toLowerCase();
      const segment: CustomerSegment =
        segRaw === 'individual' || segRaw === 'cá nhân' ? 'individual' : 'enterprise';
      rows.push({
        id: `c-imp-${baseStamp}-${idx}`,
        code: initialsOf(name),
        name,
        email,
        industry,
        segment,
        ownerInitials: ownerInitialsOf(owner),
        ownerName: owner,
        ownerTone: toneForOwner(owner),
        stage,
        lastContact: stamped,
      });
    }
    if (rows.length === 0) {
      return {
        rows: [],
        skipped,
        truncated,
        error: 'Không có dòng CSV hợp lệ (cần Tên khách hàng, Email hợp lệ và không trùng lặp).',
      };
    }
    return { rows, skipped, truncated };
  }

  return {
    rows: [],
    skipped: 0,
    truncated: 0,
    error: 'Chỉ hỗ trợ nhập tệp .csv hoặc .json.',
  };
}

function CreateCustomerModal({
  open,
  onOpenChange,
  existingEmails,
  ownerNames,
  isDemoFallback,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingEmails: Set<string>;
  ownerNames: readonly string[];
  isDemoFallback: boolean;
  onCreated: (row: CustomerRow) => void;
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
        <CreateCustomerDialog
          onOpenChange={onOpenChange}
          existingEmails={existingEmails}
          ownerNames={ownerNames}
          isDemoFallback={isDemoFallback}
          onCreated={onCreated}
        />
      ) : null}
    </Dialog>
  );
}

function CreateCustomerDialog({
  onOpenChange,
  existingEmails,
  ownerNames,
  isDemoFallback,
  onCreated,
}: {
  onOpenChange: (open: boolean) => void;
  existingEmails: Set<string>;
  ownerNames: readonly string[];
  isDemoFallback: boolean;
  onCreated: (row: CustomerRow) => void;
}) {
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [industry, setIndustry] = React.useState<string>(CUSTOMER_INDUSTRIES[0]);
  const [segment, setSegment] = React.useState<CustomerSegment>('enterprise');
  const [ownerName, setOwnerName] = React.useState<string>(ownerNames[0] ?? '');
  const [stage, setStage] = React.useState<CustomerStage>('Mới');
  const [errors, setErrors] = React.useState<{ name?: string; email?: string; form?: string }>({});
  const [saving, setSaving] = React.useState(false);

  const nameInputRef = React.useRef<HTMLInputElement>(null);
  const emailInputRef = React.useRef<HTMLInputElement>(null);

  const close = React.useCallback(() => {
    if (!saving) onOpenChange(false);
  }, [onOpenChange, saving]);

  const ownerOptions = React.useMemo<SelectorOptionItem[]>(
    () => ownerNames.map((owner) => ({ value: owner, label: owner })),
    [ownerNames],
  );

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = sanitizeCrmCell(name);
    const normalizedEmail = sanitizeCrmCell(email).toLowerCase();
    const nextErrors: typeof errors = {};
    if (!trimmedName) nextErrors.name = 'Vui lòng nhập tên khách hàng.';
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      nextErrors.email = 'Vui lòng nhập email hợp lệ.';
    } else if (existingEmails.has(normalizedEmail)) {
      nextErrors.email = 'Email khách hàng này đã tồn tại.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.name) {
        nameInputRef.current?.focus();
      } else if (nextErrors.email) {
        emailInputRef.current?.focus();
      }
      return;
    }

    const lastContact = todayViDisplay();
    const payload = {
      name: trimmedName,
      email: normalizedEmail,
      industry: sanitizeCrmCell(industry) || 'Dịch vụ',
      segment,
      ownerName: sanitizeCrmCell(ownerName) || 'Chưa phân công',
      stage,
      lastContact,
    };

    setSaving(true);
    try {
      const response = await apiFetch<{ customer?: CustomerRow } | CustomerRow>(
        '/api/org/crm/customers',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const created =
        response && typeof response === 'object' && 'customer' in response && response.customer
          ? response.customer
          : (response as CustomerRow);
      onCreated(created);
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'CONFLICT' || err.status === 409)) {
        setErrors({ email: 'Email khách hàng này đã tồn tại.' });
        emailInputRef.current?.focus();
        return;
      }
      if (err instanceof ApiError && err.status === 400) {
        setErrors({ form: err.message || 'Thông tin khách hàng chưa hợp lệ.' });
        return;
      }
      const allowLocal =
        canUseCrmApiFallback() &&
        (isDemoFallback ||
          !(err instanceof ApiError) ||
          err.status === 404 ||
          err.status >= 500);
      if (allowLocal) {
        onCreated({
          id: `c-${Date.now()}`,
          code: initialsOf(payload.name),
          name: payload.name,
          email: payload.email,
          industry: payload.industry,
          segment: payload.segment,
          ownerInitials: ownerInitialsOf(payload.ownerName),
          ownerName: payload.ownerName,
          ownerTone: toneForOwner(payload.ownerName),
          stage: payload.stage,
          lastContact,
        });
        onOpenChange(false);
        return;
      }
      setErrors({ form: 'Không lưu được khách hàng, vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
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
            title="Thêm khách hàng mới"
            subtitle="Tạo hồ sơ khách hàng mới vào danh sách theo dõi QCRM"
            onOpenChange={(nextOpen) => {
              if (!nextOpen) close();
            }}
            hasDivider
          />
        }
        content={
          <LayoutContent padding={5}>
            <div {...stylex.props(qcrmStyles.modalGrid)}>
              {errors.form ? (
                <div role="alert" {...stylex.props(qcrmStyles.modalFullSpan)}>
                  <Banner status="error" title="Không thể lưu khách hàng" description={errors.form} />
                </div>
              ) : null}

              <div {...stylex.props(qcrmStyles.modalField)}>
                <TextInput
                  ref={nameInputRef}
                  id="crm-name"
                  htmlName="name"
                  label="Tên khách hàng"
                  isRequired
                  width="100%"
                  value={name}
                  onChange={(val) => {
                    setName(val);
                    if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  placeholder="Công ty Cổ phần QTS"
                  status={errors.name ? { type: 'error', message: errors.name } : undefined}
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <TextInput
                  ref={emailInputRef}
                  id="crm-email"
                  htmlName="email"
                  type="email"
                  label="Email liên hệ"
                  isRequired
                  hasSpellCheck={false}
                  width="100%"
                  value={email}
                  onChange={(val) => {
                    setEmail(val);
                    if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                  placeholder="lienhe@congty.vn"
                  status={errors.email ? { type: 'error', message: errors.email } : undefined}
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  id="crm-segment"
                  label="Loại khách hàng"
                  width="100%"
                  value={segment}
                  onChange={(val) => {
                    if (val) setSegment(val as CustomerSegment);
                  }}
                  options={SEGMENT_OPTIONS}
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  id="crm-industry"
                  label="Ngành"
                  width="100%"
                  value={industry}
                  onChange={(val) => {
                    if (val) setIndustry(val);
                  }}
                  options={INDUSTRY_OPTIONS}
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  id="crm-owner"
                  label="Phụ trách"
                  width="100%"
                  value={ownerName}
                  onChange={(val) => {
                    if (val) setOwnerName(val);
                  }}
                  options={ownerOptions}
                  isDisabled={saving}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  id="crm-stage"
                  label="Trạng thái"
                  width="100%"
                  value={stage}
                  onChange={(val) => {
                    if (val) setStage(val as CustomerStage);
                  }}
                  options={CUSTOMER_STAGE_OPTIONS}
                  isDisabled={saving}
                />
              </div>
            </div>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <div {...stylex.props(qcrmStyles.modalFooterBar)}>
              <Button variant="secondary" label="Hủy" onClick={close} isDisabled={saving} />
              <Button
                type="submit"
                variant="primary"
                label={saving ? 'Đang lưu…' : 'Lưu khách hàng'}
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                isDisabled={saving}
                isLoading={saving}
              />
            </div>
          </LayoutFooter>
        }
      />
    </form>
  );
}

export interface CrmCustomersViewProps {
  customers: CustomerRow[] | null;
  opportunities: OpportunityRow[];
  contacts: ContactRow[];
  ownerNames: readonly string[];
  isDemoFallback: boolean;
  loadError: string | null;
  initialSearch?: string;
  onRetry: () => void;
  onUpdateCustomers: (next: CustomerRow[]) => void;
}

export function CrmCustomersView({
  customers,
  opportunities,
  contacts,
  ownerNames,
  isDemoFallback,
  loadError,
  initialSearch = '',
  onRetry,
  onUpdateCustomers,
}: CrmCustomersViewProps) {
  const [tab, setTab] = React.useState<'all' | CustomerSegment>('all');
  const [stageFilter, setStageFilter] = React.useState<'all' | CustomerStage>('all');
  const [ownerFilter, setOwnerFilter] = React.useState<string>('all');
  const [search, setSearch] = React.useState(initialSearch);
  const prevInitialSearch = React.useRef(initialSearch);
  React.useEffect(() => {
    if (prevInitialSearch.current !== initialSearch) {
      prevInitialSearch.current = initialSearch;
      setSearch(initialSearch);
    }
  }, [initialSearch]);
  const [creating, setCreating] = React.useState(false);
  const [detailCustomerId, setDetailCustomerId] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<CustomerRow | null>(null);

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tao-khach-hang') === '1') {
        setCreating(true);
      }
    }
  }, []);

  const importInputRef = React.useRef<HTMLInputElement>(null);
  const tabIdPrefix = React.useId();
  const panelId = React.useId();
  const isDesktopSplit = useDesktopViewport();

  const ownerFilterOptions = React.useMemo<SelectorOptionItem[]>(
    () => [
      { value: 'all', label: 'Tất cả phụ trách' },
      ...ownerNames.map((name) => ({ value: name, label: name })),
    ],
    [ownerNames],
  );

  if (loadError) {
    return (
      <section aria-label="Khách hàng" {...stylex.props(qcrmStyles.page)}>
        <ErrorState description={loadError} onRetry={onRetry} />
      </section>
    );
  }

  if (customers === null) {
    return (
      <section aria-label="Khách hàng" {...stylex.props(qcrmStyles.page)}>
        <PageHeader
          title="Khách hàng"
          subtitle="Quản lý hồ sơ khách hàng doanh nghiệp và cá nhân đang theo dõi"
        />
        <WorkspaceSkeleton
          kpiCount={4}
          rows={6}
          tableColumns={['Khách hàng', 'Loại', 'Ngành', 'Phụ trách', 'Trạng thái', 'Liên hệ gần nhất']}
          label="Đang tải danh sách khách hàng"
        />
      </section>
    );
  }

  const existingEmails = new Set(customers.map((c) => c.email.trim().toLowerCase()));
  const enterpriseCount = customers.filter((c) => c.segment === 'enterprise').length;
  const individualCount = customers.filter((c) => c.segment === 'individual').length;
  const activeCareCount = customers.filter((c) => c.stage === 'Đang chăm sóc').length;
  const normalizedQuery = search.trim().toLowerCase();

  const visibleCustomers = customers.filter((item) => {
    if (tab !== 'all' && item.segment !== tab) return false;
    if (stageFilter !== 'all' && item.stage !== stageFilter) return false;
    if (ownerFilter !== 'all' && item.ownerName !== ownerFilter) return false;
    if (!normalizedQuery) return true;
    return (
      item.name.toLowerCase().includes(normalizedQuery) ||
      item.email.toLowerCase().includes(normalizedQuery) ||
      item.industry.toLowerCase().includes(normalizedQuery) ||
      item.ownerName.toLowerCase().includes(normalizedQuery)
    );
  });

  async function handleUpdateStage(customerId: string, nextStage: CustomerStage) {
    if (!customers) return;
    const target = customers.find((c) => c.id === customerId);
    if (!target) return;
    const stamped = todayViDisplay();

    const applyUpdate = () => {
      const nextList = customers.map((c) =>
        c.id === customerId ? { ...c, stage: nextStage, lastContact: stamped } : c,
      );
      onUpdateCustomers(nextList);
      toast.success(`Đã chuyển ${target.name} sang ${nextStage}`);
    };

    try {
      await apiFetch(`/api/org/crm/customers/${encodeURIComponent(customerId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: nextStage, lastContact: stamped }),
      });
      applyUpdate();
    } catch {
      if (canUseCrmApiFallback() || isDemoFallback) {
        applyUpdate();
        return;
      }
      toast.error('Không cập nhật được trạng thái khách hàng.');
    }
  }

  async function handleAdvanceStage(customerId: string) {
    const target = customers?.find((c) => c.id === customerId);
    if (!target) return;
    const idx = STAGE_CYCLE.indexOf(target.stage);
    const nextStage = STAGE_CYCLE[(idx + 1) % STAGE_CYCLE.length];
    await handleUpdateStage(customerId, nextStage);
  }

  async function handleDeleteCustomer(customerId: string) {
    if (!customers) return;
    const target = customers.find((c) => c.id === customerId);
    if (!target) return;

    const applyDelete = () => {
      const nextList = customers.filter((c) => c.id !== customerId);
      onUpdateCustomers(nextList);
      if (detailCustomerId === customerId) setDetailCustomerId(null);
      setDeleteTarget(null);
      toast.success(`Đã xóa khách hàng ${target.name}`);
    };

    try {
      await apiFetch(`/api/org/crm/customers/${encodeURIComponent(customerId)}`, {
        method: 'DELETE',
      });
      applyDelete();
    } catch {
      if (canUseCrmApiFallback() || isDemoFallback) {
        applyDelete();
        return;
      }
      toast.error('Không xóa được khách hàng, vui lòng thử lại.');
    }
  }

  function handleImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !customers) return;

    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
      toast.error(
        'Định dạng Excel (.xlsx) chưa hỗ trợ nhập trực tiếp. Vui lòng xuất tệp sang .csv (UTF-8) hoặc .json.',
      );
      return;
    }

    void file.text().then(
      async (text) => {
        const result = parseImportedCustomers(file.name, text, existingEmails);
        if (result.error) {
          toast.error(result.error);
          return;
        }
        const persistedRows: CustomerRow[] = [];
        for (const row of result.rows) {
          try {
            const res = await apiFetch<{ customer?: CustomerRow } | CustomerRow>(
              '/api/org/crm/customers',
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  name: row.name,
                  email: row.email,
                  industry: row.industry,
                  segment: row.segment,
                  ownerName: row.ownerName,
                  stage: row.stage,
                  lastContact: row.lastContact,
                }),
              },
            );
            const created =
              res && typeof res === 'object' && 'customer' in res && res.customer
                ? res.customer
                : (res as CustomerRow);
            persistedRows.push(created);
          } catch {
            if (canUseCrmApiFallback() || isDemoFallback) {
              persistedRows.push(row);
            }
          }
        }
        if (persistedRows.length === 0) {
          toast.error('Không nhập được khách hàng lên máy chủ, vui lòng thử lại.');
          return;
        }
        onUpdateCustomers([...persistedRows, ...customers]);
        const notes: string[] = [];
        if (result.skipped > 0) notes.push(`bỏ qua ${result.skipped} dòng trùng/lỗi`);
        if (result.truncated > 0) notes.push(`giới hạn ${MAX_IMPORT_ROWS} dòng/lần`);
        const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
        toast.success(`Đã nhập ${persistedRows.length} khách hàng từ ${file.name}${suffix}`);
      },
      () => {
        toast.error(`Không đọc được nội dung tệp ${file.name}.`);
      },
    );
  }

  function handleCopyEmail(email: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(email).then(
        () => toast.success(`Đã sao chép ${email}`),
        () => toast.info(email),
      );
      return;
    }
    toast.info(email);
  }

  function buildRowMenuItems(row: CustomerRow): DropdownMenuOption[] {
    return [
      {
        id: 'detail',
        label: 'Xem chi tiết KH',
        onClick: () => setDetailCustomerId(row.id),
      },
      {
        id: 'advance-stage',
        label: 'Chuyển trạng thái tiếp theo',
        onClick: () => {
          void handleAdvanceStage(row.id);
        },
      },
      {
        id: 'copy-email',
        label: 'Sao chép email',
        onClick: () => handleCopyEmail(row.email),
      },
      { type: 'divider' },
      {
        id: 'delete',
        label: 'Xóa khách hàng',
        variant: 'destructive',
        onClick: () => setDeleteTarget(row),
      },
    ];
  }

  const detailRow = detailCustomerId
    ? (customers.find((c) => c.id === detailCustomerId) ?? null)
    : null;
  const isSplitOpen = Boolean(detailRow) && isDesktopSplit;
  const detailOppsCount = detailRow
    ? opportunities.filter((o) => o.customerId === detailRow.id || o.customerName === detailRow.name).length
    : 0;
  const detailContactsCount = detailRow
    ? contacts.filter((c) => c.customerId === detailRow.id || c.customerName === detailRow.name).length
    : 0;

  const segmentTabs: Array<{ id: 'all' | CustomerSegment; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: customers.length },
    { id: 'enterprise', label: 'Doanh nghiệp', count: enterpriseCount },
    { id: 'individual', label: 'Cá nhân', count: individualCount },
  ];

  return (
    <section aria-label="Khách hàng" {...stylex.props(qcrmStyles.page)}>
      <PageHeader
        title="Khách hàng"
        subtitle="Quản lý hồ sơ khách hàng doanh nghiệp và cá nhân đang theo dõi"
        actions={
          <>
            <input
              ref={importInputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              hidden
              aria-label="Chọn tệp CSV hoặc JSON khách hàng"
              onChange={handleImportFile}
            />
            <Button
              variant="secondary"
              label="Nhập CSV/JSON"
              icon={<Upload size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => importInputRef.current?.click()}
            />
            <Button
              variant="primary"
              label="Thêm khách hàng"
              icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => setCreating(true)}
            />
          </>
        }
      />

      <KpiGrid
        ariaLabel="Thống kê khách hàng"
        items={[
          {
            id: 'total-customers',
            label: 'Tổng khách hàng',
            value: formatViCount(customers.length),
            note: 'Hồ sơ đang lưu trong hệ thống',
            icon: <Users size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'enterprise-customers',
            label: 'Doanh nghiệp',
            value: formatViCount(enterpriseCount),
            note: 'Khách hàng tổ chức',
            icon: <Building2 size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'individual-customers',
            label: 'Cá nhân',
            value: formatViCount(individualCount),
            note: 'Khách hàng cá nhân',
            icon: <User size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'active-care',
            label: 'Đang chăm sóc',
            value: formatViCount(activeCareCount),
            note: 'Khách hàng đã ký hoặc duy trì',
            tone: 'success',
            icon: <UserCheck size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
        ]}
      />

      <div {...stylex.props(qcrmStyles.splitBody)}>
        <div {...stylex.props(qcrmStyles.splitMain)}>
          <Card padding={0} xstyle={qcrmStyles.sectionCard}>
            <div {...stylex.props(qcrmStyles.cardHeadBar)}>
              <div {...stylex.props(qcrmStyles.cardHeadMeta)}>
                <Heading level={2}>Danh sách khách hàng</Heading>
                <Badge variant="neutral" label={formatViCount(visibleCustomers.length)} />
              </div>
              <div {...stylex.props(qcrmStyles.filterControls)}>
                <div {...stylex.props(qcrmStyles.headerSearchItem)}>
                  <TextInput
                    type="search"
                    label="Tìm khách hàng"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    hasClear
                    startIcon={<Search size={15} strokeWidth={1.5} aria-hidden="true" />}
                    value={search}
                    onChange={setSearch}
                    placeholder="Tìm khách hàng"
                  />
                </div>
                <div {...stylex.props(qcrmStyles.filterSelectItem)}>
                  <Selector
                    label="Lọc theo trạng thái khách hàng"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    value={stageFilter}
                    onChange={(val) => {
                      if (val) setStageFilter(val as 'all' | CustomerStage);
                    }}
                    options={CUSTOMER_STAGE_FILTER_OPTIONS}
                  />
                </div>
                <div {...stylex.props(qcrmStyles.filterSelectItem)}>
                  <Selector
                    label="Lọc theo phụ trách"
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
              </div>
            </div>

            <div {...stylex.props(qcrmStyles.toolbar)}>
              <div {...stylex.props(qcrmStyles.tabStripWrap)}>
                <TabList
                  value={tab}
                  onChange={(val) => setTab(val as 'all' | CustomerSegment)}
                  size="sm"
                  role="tablist"
                  aria-label="Loại khách hàng"
                >
                  {segmentTabs.map((item) => (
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

            <div id={panelId} role="tabpanel" aria-labelledby={`${tabIdPrefix}-${tab}`}>
              {visibleCustomers.length === 0 ? (
                <div {...stylex.props(qcrmStyles.emptyPad)}>
                  <EmptyState
                    inline
                    icon={<Building2 size={20} strokeWidth={1.6} aria-hidden="true" />}
                    title={
                      customers.length === 0
                        ? 'Chưa có hồ sơ khách hàng nào'
                        : 'Không tìm thấy khách hàng phù hợp'
                    }
                    description={
                      customers.length === 0
                        ? 'Thêm khách hàng mới hoặc nhập danh sách từ tệp CSV/JSON để bắt đầu theo dõi.'
                        : 'Thử điều chỉnh từ khóa tìm kiếm, phân loại hoặc bộ lọc phụ trách.'
                    }
                    action={
                      customers.length === 0 ? (
                        <Button
                          variant="primary"
                          size="sm"
                          label="Thêm khách hàng"
                          icon={<Plus size={15} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={() => setCreating(true)}
                        />
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          label="Xóa bộ lọc"
                          onClick={() => {
                            setTab('all');
                            setStageFilter('all');
                            setOwnerFilter('all');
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
                    aria-label="Danh sách khách hàng"
                  >
                    <TableHeader>
                      <TableRow isHeaderRow>
                        <TableHeaderCell>Khách hàng</TableHeaderCell>
                        {!isSplitOpen ? <TableHeaderCell>Loại</TableHeaderCell> : null}
                        {!isSplitOpen ? <TableHeaderCell>Ngành</TableHeaderCell> : null}
                        <TableHeaderCell>Phụ trách</TableHeaderCell>
                        <TableHeaderCell>Trạng thái</TableHeaderCell>
                        {!isSplitOpen ? <TableHeaderCell>Liên hệ gần nhất</TableHeaderCell> : null}
                        <TableHeaderCell aria-label="Thao tác" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleCustomers.map((row) => {
                        const selected = detailCustomerId === row.id;
                        return (
                          <TableRow
                            key={row.id}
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
                              setDetailCustomerId(row.id);
                            }}
                          >
                            <TableCell xstyle={qcrmStyles.titleColCell}>
                              <HStack gap={2} vAlign="center">
                                <Avatar name={row.name} size="sm" tooltip={false} />
                                <VStack gap={0.5}>
                                  <button
                                    type="button"
                                    aria-current={selected ? 'true' : undefined}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setDetailCustomerId(row.id);
                                    }}
                                    {...stylex.props(qcrmStyles.rowTriggerBtn)}
                                  >
                                    {row.name}
                                  </button>
                                  <Text type="supporting" color="secondary">
                                    {row.email}
                                  </Text>
                                </VStack>
                              </HStack>
                            </TableCell>
                            {!isSplitOpen ? (
                              <TableCell>
                                <Text size="sm">
                                  {row.segment === 'enterprise' ? 'Doanh nghiệp' : 'Cá nhân'}
                                </Text>
                              </TableCell>
                            ) : null}
                            {!isSplitOpen ? (
                              <TableCell>
                                <Text size="sm">{row.industry}</Text>
                              </TableCell>
                            ) : null}
                            <TableCell xstyle={qcrmStyles.nowrapCell}>
                              <HStack gap={2} vAlign="center">
                                <Avatar name={row.ownerName} size="xsm" tooltip={false} />
                                <Text size="sm">{row.ownerName}</Text>
                              </HStack>
                            </TableCell>
                            <TableCell xstyle={qcrmStyles.nowrapCell}>
                              <Badge
                                variant={CUSTOMER_STAGE_BADGE_VARIANT[row.stage]}
                                label={row.stage}
                              />
                            </TableCell>
                            {!isSplitOpen ? (
                              <TableCell xstyle={qcrmStyles.nowrapCell}>
                                <Text size="sm" hasTabularNumbers>
                                  {row.lastContact}
                                </Text>
                              </TableCell>
                            ) : null}
                            <TableCell xstyle={qcrmStyles.nowrapCell}>
                              <div
                                {...stylex.props(qcrmStyles.interactiveSlot)}
                                onClick={(event) => event.stopPropagation()}
                              >
                                <CrmRowMenu
                                  triggerLabel={`Thao tác với ${row.name}`}
                                  items={buildRowMenuItems(row)}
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
          open={Boolean(detailRow)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDetailCustomerId(null);
          }}
          title={detailRow?.name ?? ''}
          subtitle={
            detailRow
              ? `${detailRow.segment === 'enterprise' ? 'Doanh nghiệp' : 'Cá nhân'} · ${detailRow.industry}`
              : ''
          }
          footer={
            detailRow ? (
              <div {...stylex.props(qcrmStyles.drawerActionsEnd)}>
                <Button
                  variant="secondary"
                  size="sm"
                  label="Sao chép email"
                  onClick={() => handleCopyEmail(detailRow.email)}
                />
                <Button
                  variant="primary"
                  size="sm"
                  label="Chuyển trạng thái tiếp theo"
                  onClick={() => {
                    void handleAdvanceStage(detailRow.id);
                  }}
                />
              </div>
            ) : null
          }
        >
          {detailRow ? (
            <div {...stylex.props(qcrmStyles.drawerStack)}>
              <MetadataList>
                <MetadataListItem label="Email liên hệ">{detailRow.email}</MetadataListItem>
                <MetadataListItem label="Loại">
                  {detailRow.segment === 'enterprise' ? 'Doanh nghiệp' : 'Cá nhân'}
                </MetadataListItem>
                <MetadataListItem label="Ngành">{detailRow.industry}</MetadataListItem>
                <MetadataListItem label="Phụ trách">{detailRow.ownerName}</MetadataListItem>
                <MetadataListItem label="Liên hệ gần nhất">
                  <Text size="sm" hasTabularNumbers>
                    {detailRow.lastContact}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Cơ hội liên quan">
                  <Text size="sm" hasTabularNumbers>
                    {`${detailOppsCount} cơ hội`}
                  </Text>
                </MetadataListItem>
                <MetadataListItem label="Đầu mối liên hệ">
                  <Text size="sm" hasTabularNumbers>
                    {`${detailContactsCount} đầu mối`}
                  </Text>
                </MetadataListItem>
              </MetadataList>

              <Selector
                id="crm-detail-stage"
                label="Cập nhật trạng thái khách hàng"
                width="100%"
                value={detailRow.stage}
                onChange={(next) => {
                  if (next) void handleUpdateStage(detailRow.id, next as CustomerStage);
                }}
                options={CUSTOMER_STAGE_OPTIONS}
              />
            </div>
          ) : null}
        </DetailDrawer>
      </div>

      <CreateCustomerModal
        open={creating}
        onOpenChange={setCreating}
        existingEmails={existingEmails}
        ownerNames={ownerNames}
        isDemoFallback={isDemoFallback}
        onCreated={(created) => {
          invalidateApiCache('/api/org/crm');
          const nextList = [created, ...customers.filter((c) => c.id !== created.id)];
          onUpdateCustomers(nextList);
          toast.success(`Đã thêm khách hàng ${created.name}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeleteTarget(null);
        }}
        title="Xóa khách hàng?"
        description={
          deleteTarget
            ? `Bạn có chắc chắn muốn xóa hồ sơ khách hàng ${deleteTarget.name}?`
            : ''
        }
        confirmLabel="Xóa khách hàng"
        onConfirm={() => {
          if (deleteTarget) {
            void handleDeleteCustomer(deleteTarget.id);
          }
        }}
      />
    </section>
  );
}
