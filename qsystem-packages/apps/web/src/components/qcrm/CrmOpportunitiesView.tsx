'use client';

import * as React from 'react';
import { ArrowRight, Banknote, CheckCircle2, Columns3, List, Plus, Search, Target, TrendingUp } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import type { ISODateString } from '@astryxdesign/core/Calendar';
import { Card } from '@astryxdesign/core/Card';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@astryxdesign/core/SegmentedControl';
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
import { addLocalDaysIso, getLocalDateIso } from '../../lib/date';
import { ConfirmDialog, DetailDrawer, EmptyState, KpiGrid, PageHeader, toast, useDesktopViewport } from '../ui';
import { CrmRowMenu } from './CrmRowMenu';
import {
  formatCrmDate,
  formatCrmRelativeDate,
  formatViCount,
  formatVnd,
  formatVndCompact,
  getIsoDaysDiff,
  nextOpportunityCode,
  OPEN_OPPORTUNITY_STAGES,
  OPPORTUNITY_STAGE_PROBABILITY,
  OPPORTUNITY_STAGES,
  ownerInitialsOf,
  sanitizeCrmCell,
  toneForOwner,
  type CustomerRow,
  type OpportunityRow,
  type OpportunityStage,
} from './crm.storage';
import { qcrmStyles } from './qcrm.styles';

type SelectorOptionItem = SelectorProps['options'][number];
type StageTabFilter = 'all' | OpportunityStage;

const OPPORTUNITY_STAGE_BADGE_VARIANT: Record<OpportunityStage, BadgeVariant> = {
  'Tiếp cận': 'neutral',
  'Khảo sát': 'info',
  'Báo giá': 'warning',
  'Đàm phán': 'info',
  'Chốt thành công': 'success',
  'Thất bại': 'error',
};

const STAGE_OPTIONS: SelectorOptionItem[] = OPPORTUNITY_STAGES.map((stage) => ({
  value: stage,
  label: stage,
}));

const NEXT_OPEN_STAGE: Partial<Record<OpportunityStage, OpportunityStage>> = {
  'Tiếp cận': 'Khảo sát',
  'Khảo sát': 'Báo giá',
  'Báo giá': 'Đàm phán',
  'Đàm phán': 'Chốt thành công',
};

function CreateOpportunityModal({
  open,
  onOpenChange,
  customers,
  ownerNames,
  existingOpportunities,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customers: readonly CustomerRow[];
  ownerNames: readonly string[];
  existingOpportunities: readonly OpportunityRow[];
  onCreated: (opp: OpportunityRow) => void;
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
        <CreateOpportunityDialog
          onOpenChange={onOpenChange}
          customers={customers}
          ownerNames={ownerNames}
          existingOpportunities={existingOpportunities}
          onCreated={onCreated}
        />
      ) : null}
    </Dialog>
  );
}

function CreateOpportunityDialog({
  onOpenChange,
  customers,
  ownerNames,
  existingOpportunities,
  onCreated,
}: {
  onOpenChange: (open: boolean) => void;
  customers: readonly CustomerRow[];
  ownerNames: readonly string[];
  existingOpportunities: readonly OpportunityRow[];
  onCreated: (opp: OpportunityRow) => void;
}) {
  const defaultCustomerId = customers[0]?.id ?? '';
  const defaultOwner = ownerNames[0] ?? 'Lan Anh';

  const [name, setName] = React.useState('');
  const [customerId, setCustomerId] = React.useState(defaultCustomerId);
  const [amountInput, setAmountInput] = React.useState('250000000');
  const [expectedCloseIso, setExpectedCloseIso] = React.useState(() => addLocalDaysIso(14));
  const [stage, setStage] = React.useState<OpportunityStage>('Tiếp cận');
  const [probabilityInput, setProbabilityInput] = React.useState(
    String(OPPORTUNITY_STAGE_PROBABILITY['Tiếp cận']),
  );
  const [probabilityTouched, setProbabilityTouched] = React.useState(false);
  const [ownerName, setOwnerName] = React.useState(defaultOwner);
  const [notes, setNotes] = React.useState('');
  const [errors, setErrors] = React.useState<{
    name?: string;
    customerId?: string;
    amount?: string;
    expectedCloseIso?: string;
    probability?: string;
  }>({});

  const nameRef = React.useRef<HTMLInputElement>(null);
  const customerRef = React.useRef<HTMLButtonElement>(null);
  const amountRef = React.useRef<HTMLInputElement>(null);
  const closeDateRef = React.useRef<HTMLInputElement>(null);
  const probabilityRef = React.useRef<HTMLInputElement>(null);

  const close = React.useCallback(() => onOpenChange(false), [onOpenChange]);

  const customerOptions = React.useMemo<SelectorOptionItem[]>(
    () => customers.map((c) => ({ value: c.id, label: c.name, description: c.industry })),
    [customers],
  );

  const ownerOptions = React.useMemo<SelectorOptionItem[]>(
    () => ownerNames.map((o) => ({ value: o, label: o })),
    [ownerNames],
  );

  function handleStageChange(nextStage: OpportunityStage) {
    setStage(nextStage);
    if (!probabilityTouched) {
      setProbabilityInput(String(OPPORTUNITY_STAGE_PROBABILITY[nextStage]));
    }
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = sanitizeCrmCell(name);
    const parsedAmount = Number(amountInput.replace(/[^\d]/g, ''));
    const parsedProb = probabilityInput.trim() === '' ? Number.NaN : Number(probabilityInput);
    const nextErrors: typeof errors = {};

    if (!trimmedName) nextErrors.name = 'Vui lòng nhập tên cơ hội.';
    if (!customerId) nextErrors.customerId = 'Vui lòng chọn khách hàng.';
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      nextErrors.amount = 'Giá trị dự kiến phải lớn hơn 0 VNĐ.';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expectedCloseIso)) {
      nextErrors.expectedCloseIso = 'Vui lòng chọn ngày dự kiến chốt hợp lệ.';
    }
    if (!Number.isFinite(parsedProb) || parsedProb < 0 || parsedProb > 100) {
      nextErrors.probability = 'Xác suất phải từ 0% đến 100%.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.name) nameRef.current?.focus();
      else if (nextErrors.customerId) customerRef.current?.focus();
      else if (nextErrors.amount) amountRef.current?.focus();
      else if (nextErrors.expectedCloseIso) closeDateRef.current?.focus();
      else if (nextErrors.probability) probabilityRef.current?.focus();
      return;
    }

    const customer = customers.find((c) => c.id === customerId);
    const todayIso = getLocalDateIso();
    const code = nextOpportunityCode(existingOpportunities);
    const finalOwner = sanitizeCrmCell(ownerName) || 'Lan Anh';
    const isClosed = stage === 'Chốt thành công' || stage === 'Thất bại';

    onCreated({
      id: `opp-${Date.now()}`,
      code,
      name: trimmedName,
      customerId,
      customerName: customer?.name ?? 'Khách hàng mới',
      amountVnd: Math.round(parsedAmount),
      expectedCloseIso,
      stage,
      probability: Math.round(parsedProb),
      ownerName: finalOwner,
      ownerInitials: ownerInitialsOf(finalOwner),
      ownerTone: toneForOwner(finalOwner),
      createdAtIso: todayIso,
      closedAtIso: isClosed ? todayIso : undefined,
      notes: sanitizeCrmCell(notes),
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
            title="Thêm cơ hội bán hàng"
            subtitle="Ghi nhận cơ hội mới kèm giá trị dự kiến, ngày chốt và giai đoạn"
            onOpenChange={(nextOpen) => {
              if (!nextOpen) close();
            }}
            hasDivider
          />
        }
        content={
          <LayoutContent padding={5}>
            <div {...stylex.props(qcrmStyles.modalGrid)}>
              <div {...stylex.props(qcrmStyles.modalFullSpan)}>
                <TextInput
                  ref={nameRef}
                  id="opp-name"
                  label="Tên cơ hội"
                  isRequired
                  width="100%"
                  value={name}
                  onChange={(val) => {
                    setName(val);
                    if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  placeholder="Triển khai gói quản trị doanh nghiệp"
                  status={errors.name ? { type: 'error', message: errors.name } : undefined}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  ref={customerRef}
                  id="opp-customer"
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
                <TextInput
                  ref={amountRef}
                  id="opp-amount"
                  label="Giá trị dự kiến (VNĐ)"
                  isRequired
                  inputMode="numeric"
                  width="100%"
                  value={amountInput}
                  onChange={(val) => {
                    setAmountInput(val);
                    if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }));
                  }}
                  status={errors.amount ? { type: 'error', message: errors.amount } : undefined}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <DateInput
                  ref={closeDateRef}
                  id="opp-close-date"
                  label="Ngày dự kiến chốt"
                  isRequired
                  width="100%"
                  format="system_date"
                  value={(expectedCloseIso || undefined) as ISODateString | undefined}
                  onChange={(val) => {
                    setExpectedCloseIso(val ?? '');
                    if (errors.expectedCloseIso) {
                      setErrors((prev) => ({ ...prev, expectedCloseIso: undefined }));
                    }
                  }}
                  status={
                    errors.expectedCloseIso
                      ? { type: 'error', message: errors.expectedCloseIso }
                      : undefined
                  }
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  id="opp-stage"
                  label="Giai đoạn"
                  width="100%"
                  value={stage}
                  onChange={(val) => {
                    if (val) handleStageChange(val as OpportunityStage);
                  }}
                  options={STAGE_OPTIONS}
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <TextInput
                  ref={probabilityRef}
                  id="opp-prob"
                  label="Xác suất (%)"
                  inputMode="numeric"
                  width="100%"
                  value={probabilityInput}
                  onChange={(val) => {
                    setProbabilityTouched(true);
                    setProbabilityInput(val);
                    if (errors.probability) {
                      setErrors((prev) => ({ ...prev, probability: undefined }));
                    }
                  }}
                  status={
                    errors.probability ? { type: 'error', message: errors.probability } : undefined
                  }
                />
              </div>

              <div {...stylex.props(qcrmStyles.modalField)}>
                <Selector
                  id="opp-owner"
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
                  id="opp-notes"
                  label="Ghi chú"
                  rows={3}
                  width="100%"
                  value={notes}
                  onChange={setNotes}
                  placeholder="Bối cảnh nhu cầu, hạng mục trọng tâm hoặc bước tiếp theo"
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
                label="Lưu cơ hội"
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
              />
            </div>
          </LayoutFooter>
        }
      />
    </form>
  );
}

function OpportunityDetailContent({
  opportunity,
  ownerOptions,
  onSave,
  onAdvanceStage,
}: {
  opportunity: OpportunityRow;
  ownerOptions: SelectorOptionItem[];
  onSave: (patch: Partial<OpportunityRow>) => void;
  onAdvanceStage: () => void;
}) {
  const [stage, setStage] = React.useState<OpportunityStage>(opportunity.stage);
  const [amountInput, setAmountInput] = React.useState(String(opportunity.amountVnd));
  const [expectedCloseIso, setExpectedCloseIso] = React.useState(opportunity.expectedCloseIso);
  const [probabilityInput, setProbabilityInput] = React.useState(String(opportunity.probability));
  const [ownerName, setOwnerName] = React.useState(opportunity.ownerName);
  const [notes, setNotes] = React.useState(opportunity.notes);
  const [errors, setErrors] = React.useState<{
    amount?: string;
    expectedCloseIso?: string;
  }>({});
  const amountInputRef = React.useRef<HTMLInputElement>(null);
  const closeInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setStage(opportunity.stage);
    setAmountInput(String(opportunity.amountVnd));
    setExpectedCloseIso(opportunity.expectedCloseIso);
    setProbabilityInput(String(opportunity.probability));
    setOwnerName(opportunity.ownerName);
    setNotes(opportunity.notes);
    setErrors({});
  }, [opportunity]);

  const nextStage = NEXT_OPEN_STAGE[opportunity.stage];

  function handleStageChange(next: OpportunityStage) {
    setStage(next);
    setProbabilityInput(String(OPPORTUNITY_STAGE_PROBABILITY[next]));
    const todayIso = getLocalDateIso();
    const isClosed = next === 'Chốt thành công' || next === 'Thất bại';
    onSave({
      stage: next,
      probability: OPPORTUNITY_STAGE_PROBABILITY[next],
      closedAtIso: isClosed ? todayIso : undefined,
    });
  }

  function handleSaveDetails(event: React.FormEvent) {
    event.preventDefault();
    const parsedAmount = Number(amountInput.replace(/[^\d]/g, ''));
    const parsedProb = Math.max(0, Math.min(100, Number(probabilityInput) || 0));
    const nextErrors: { amount?: string; expectedCloseIso?: string } = {};
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      nextErrors.amount = 'Giá trị dự kiến phải lớn hơn 0 VNĐ.';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expectedCloseIso)) {
      nextErrors.expectedCloseIso = 'Ngày dự kiến chốt chưa hợp lệ.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast.error(nextErrors.amount ?? nextErrors.expectedCloseIso!);
      if (nextErrors.amount) {
        amountInputRef.current?.focus();
      } else if (nextErrors.expectedCloseIso) {
        closeInputRef.current?.focus();
      }
      return;
    }
    const todayIso = getLocalDateIso();
    const isClosed = stage === 'Chốt thành công' || stage === 'Thất bại';
    onSave({
      amountVnd: Math.round(parsedAmount),
      expectedCloseIso,
      stage,
      probability: Math.round(parsedProb),
      ownerName,
      ownerInitials: ownerInitialsOf(ownerName),
      ownerTone: toneForOwner(ownerName),
      closedAtIso: isClosed ? (opportunity.closedAtIso ?? todayIso) : undefined,
      notes: sanitizeCrmCell(notes),
    });
  }

  return (
    <form
      onSubmit={handleSaveDetails}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
          event.preventDefault();
        }
      }}
      noValidate
      {...stylex.props(qcrmStyles.drawerStack)}
    >
      <MetadataList>
        <MetadataListItem label="Mã cơ hội">
          <Text type="code" size="sm" hasTabularNumbers>
            {opportunity.code}
          </Text>
        </MetadataListItem>
        <MetadataListItem label="Khách hàng">{opportunity.customerName}</MetadataListItem>
        <MetadataListItem label="Ngày tạo">
          <Text size="sm" hasTabularNumbers>
            {formatCrmDate(opportunity.createdAtIso)}
          </Text>
        </MetadataListItem>
      </MetadataList>

      <Selector
        id="opp-detail-stage"
        label="Giai đoạn bán hàng"
        width="100%"
        value={stage}
        onChange={(val) => {
          if (val) handleStageChange(val as OpportunityStage);
        }}
        options={STAGE_OPTIONS}
      />

      <div {...stylex.props(qcrmStyles.drawerGrid2)}>
        <TextInput
          ref={amountInputRef}
          id="opp-detail-amount"
          label="Giá trị dự kiến (VNĐ)"
          inputMode="numeric"
          width="100%"
          value={amountInput}
          onChange={(val) => {
            setAmountInput(val);
            if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }));
          }}
          status={errors.amount ? { type: 'error', message: errors.amount } : undefined}
        />

        <TextInput
          id="opp-detail-prob"
          label="Xác suất (%)"
          inputMode="numeric"
          width="100%"
          value={probabilityInput}
          onChange={setProbabilityInput}
        />
      </div>

      <div {...stylex.props(qcrmStyles.drawerGrid2)}>
        <DateInput
          ref={closeInputRef}
          id="opp-detail-close"
          label="Ngày dự kiến chốt"
          width="100%"
          format="system_date"
          value={(expectedCloseIso || undefined) as ISODateString | undefined}
          onChange={(val) => {
            setExpectedCloseIso(val ?? '');
            if (errors.expectedCloseIso) {
              setErrors((prev) => ({ ...prev, expectedCloseIso: undefined }));
            }
          }}
          status={
            errors.expectedCloseIso
              ? { type: 'error', message: errors.expectedCloseIso }
              : undefined
          }
        />

        <Selector
          id="opp-detail-owner"
          label="Phụ trách"
          width="100%"
          value={ownerName}
          onChange={(val) => {
            if (val) setOwnerName(val);
          }}
          options={ownerOptions}
        />
      </div>

      <TextArea
        id="opp-detail-notes"
        label="Ghi chú trao đổi"
        rows={3}
        width="100%"
        value={notes}
        onChange={setNotes}
        placeholder="Cập nhật diễn biến thương lượng"
      />

      <div {...stylex.props(qcrmStyles.drawerActionsEnd)}>
        {nextStage ? (
          <Button
            variant="secondary"
            size="sm"
            label={`Chuyển sang ${nextStage}`}
            onClick={onAdvanceStage}
          />
        ) : null}
        <Button type="submit" variant="primary" size="sm" label="Lưu thay đổi" />
      </div>
    </form>
  );
}

export interface CrmOpportunitiesViewProps {
  opportunities: OpportunityRow[];
  customers: CustomerRow[];
  ownerNames: readonly string[];
  initialSelectedId?: string | null;
  onUpdateOpportunities: (next: OpportunityRow[]) => void;
}

export function CrmOpportunitiesView({
  opportunities,
  customers,
  ownerNames,
  initialSelectedId = null,
  onUpdateOpportunities,
}: CrmOpportunitiesViewProps) {
  const [stageTab, setStageTab] = React.useState<StageTabFilter>('all');
  const [viewMode, setViewMode] = React.useState<'table' | 'kanban'>('table');
  const [ownerFilter, setOwnerFilter] = React.useState<string>('all');
  const [search, setSearch] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [detailOppId, setDetailOppId] = React.useState<string | null>(initialSelectedId);
  const [deleteTarget, setDeleteTarget] = React.useState<OpportunityRow | null>(null);

  const tabIdPrefix = React.useId();
  const panelId = React.useId();
  const isDesktopSplit = useDesktopViewport();

  React.useEffect(() => {
    if (initialSelectedId) setDetailOppId(initialSelectedId);
  }, [initialSelectedId]);

  const ownerFilterOptions = React.useMemo<SelectorOptionItem[]>(
    () => [
      { value: 'all', label: 'Tất cả phụ trách' },
      ...ownerNames.map((name) => ({ value: name, label: name })),
    ],
    [ownerNames],
  );

  const ownerSelectOptions = React.useMemo<SelectorOptionItem[]>(
    () => ownerNames.map((name) => ({ value: name, label: name })),
    [ownerNames],
  );

  const openDeals = opportunities.filter((o) => OPEN_OPPORTUNITY_STAGES.has(o.stage));
  const wonDeals = opportunities.filter((o) => o.stage === 'Chốt thành công');
  const openPipelineVnd = openDeals.reduce((sum, o) => sum + o.amountVnd, 0);
  const weightedPipelineVnd = openDeals.reduce(
    (sum, o) => sum + Math.round((o.amountVnd * o.probability) / 100),
    0,
  );
  const wonRevenueVnd = wonDeals.reduce((sum, o) => sum + o.amountVnd, 0);

  const normalizedQuery = search.trim().toLowerCase();
  const visibleOpportunities = opportunities.filter((opp) => {
    if (stageTab !== 'all' && opp.stage !== stageTab) return false;
    if (ownerFilter !== 'all' && opp.ownerName !== ownerFilter) return false;
    if (!normalizedQuery) return true;
    return (
      opp.code.toLowerCase().includes(normalizedQuery) ||
      opp.name.toLowerCase().includes(normalizedQuery) ||
      opp.customerName.toLowerCase().includes(normalizedQuery) ||
      opp.ownerName.toLowerCase().includes(normalizedQuery)
    );
  });

  function updateOpportunity(id: string, patch: Partial<OpportunityRow>, toastMsg?: string) {
    const next = opportunities.map((item) => (item.id === id ? { ...item, ...patch } : item));
    onUpdateOpportunities(next);
    if (toastMsg) toast.success(toastMsg);
  }

  function advanceOpportunityStage(opp: OpportunityRow) {
    const nextStage = NEXT_OPEN_STAGE[opp.stage];
    if (!nextStage) return;
    const todayIso = getLocalDateIso();
    const isClosed = nextStage === 'Chốt thành công' || nextStage === 'Thất bại';
    updateOpportunity(
      opp.id,
      {
        stage: nextStage,
        probability: OPPORTUNITY_STAGE_PROBABILITY[nextStage],
        closedAtIso: isClosed ? todayIso : undefined,
      },
      `Đã chuyển ${opp.code} sang ${nextStage}`,
    );
  }

  function deleteOpportunity(opp: OpportunityRow) {
    const next = opportunities.filter((item) => item.id !== opp.id);
    onUpdateOpportunities(next);
    if (detailOppId === opp.id) setDetailOppId(null);
    setDeleteTarget(null);
    toast.success(`Đã xóa cơ hội ${opp.code}`);
  }

  function buildRowMenuItems(opp: OpportunityRow): DropdownMenuOption[] {
    const nextStage = NEXT_OPEN_STAGE[opp.stage];
    return [
      {
        id: 'detail',
        label: 'Xem chi tiết cơ hội',
        onClick: () => setDetailOppId(opp.id),
      },
      ...(nextStage
        ? [
            {
              id: 'advance-stage',
              label: `Chuyển sang ${nextStage}`,
              onClick: () => advanceOpportunityStage(opp),
            },
          ]
        : []),
      { type: 'divider' },
      {
        id: 'delete',
        label: 'Xóa cơ hội',
        variant: 'destructive',
        onClick: () => setDeleteTarget(opp),
      },
    ];
  }

  const detailOpportunity = detailOppId
    ? (opportunities.find((o) => o.id === detailOppId) ?? null)
    : null;
  const isSplitOpen = Boolean(detailOpportunity) && isDesktopSplit;

  const stageTabs: Array<{ id: StageTabFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: opportunities.length },
    ...OPPORTUNITY_STAGES.map((stageName) => ({
      id: stageName,
      label: stageName,
      count: opportunities.filter((o) => o.stage === stageName).length,
    })),
  ];

  return (
    <section aria-label="Cơ hội bán hàng" {...stylex.props(qcrmStyles.page)}>
      <PageHeader
        title="Cơ hội bán hàng"
        subtitle="Theo dõi giá trị dự kiến, ngày chốt và xác suất qua từng giai đoạn bán hàng"
        actions={
          <Button
            variant="primary"
            label="Thêm cơ hội"
            icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
            onClick={() => setCreating(true)}
          />
        }
      />

      <KpiGrid
        ariaLabel="Thống kê cơ hội bán hàng"
        items={[
          {
            id: 'open-deals',
            label: 'Cơ hội đang mở',
            value: formatViCount(openDeals.length),
            note: 'Trên 4 giai đoạn đang xử lý',
            icon: <Target size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'open-pipeline',
            label: 'Giá trị pipeline đang mở',
            value: formatVndCompact(openPipelineVnd),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {formatVnd(openPipelineVnd)}
              </Text>
            ),
            tone: 'info',
            icon: <Banknote size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'weighted-pipeline',
            label: 'Giá trị theo xác suất',
            value: formatVndCompact(weightedPipelineVnd),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {formatVnd(weightedPipelineVnd)}
              </Text>
            ),
            icon: <TrendingUp size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
          {
            id: 'won-deals',
            label: 'Chốt thành công',
            value: formatViCount(wonDeals.length),
            note: (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {formatVndCompact(wonRevenueVnd)}
              </Text>
            ),
            tone: 'success',
            icon: <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />,
          },
        ]}
      />

      <div {...stylex.props(qcrmStyles.splitBody)}>
        <div {...stylex.props(qcrmStyles.splitMain)}>
          <Card padding={0} xstyle={qcrmStyles.sectionCard}>
            <div {...stylex.props(qcrmStyles.cardHeadBar)}>
              <div {...stylex.props(qcrmStyles.cardHeadMeta)}>
                <Heading level={2}>Danh sách cơ hội</Heading>
                <Badge variant="neutral" label={formatViCount(visibleOpportunities.length)} />
              </div>
              <div {...stylex.props(qcrmStyles.filterControls)}>
                <SegmentedControl
                  value={viewMode}
                  onChange={(next) => setViewMode(next as 'table' | 'kanban')}
                  label="Chế độ xem cơ hội"
                  size="sm"
                >
                  <SegmentedControlItem
                    value="table"
                    label="Bảng"
                    icon={<List size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                  <SegmentedControlItem
                    value="kanban"
                    label="Kanban"
                    icon={<Columns3 size={15} strokeWidth={1.5} aria-hidden="true" />}
                  />
                </SegmentedControl>
                <div {...stylex.props(qcrmStyles.headerSearchItem)}>
                  <TextInput
                    type="search"
                    label="Tìm cơ hội bán hàng"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    hasClear
                    startIcon={<Search size={15} strokeWidth={1.5} aria-hidden="true" />}
                    value={search}
                    onChange={setSearch}
                    placeholder="Tìm mã, tên cơ hội, khách hàng"
                  />
                </div>
                <div {...stylex.props(qcrmStyles.filterSelectItem)}>
                  <Selector
                    label="Lọc cơ hội theo phụ trách"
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
                  value={stageTab}
                  onChange={(val) => setStageTab(val as StageTabFilter)}
                  size="sm"
                  role="tablist"
                  aria-label="Giai đoạn cơ hội"
                >
                  {stageTabs.map((item) => (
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

            <div id={panelId} role="tabpanel" aria-labelledby={`${tabIdPrefix}-${stageTab}`}>
              {visibleOpportunities.length === 0 ? (
                <div {...stylex.props(qcrmStyles.emptyPad)}>
                  <EmptyState
                    inline
                    icon={<Target size={20} strokeWidth={1.6} aria-hidden="true" />}
                    title={
                      opportunities.length === 0
                        ? 'Chưa có cơ hội bán hàng nào'
                        : 'Chưa có cơ hội nào khớp với bộ lọc hiện tại'
                    }
                    description={
                      opportunities.length === 0
                        ? 'Ghi nhận cơ hội mới để theo dõi giá trị pipeline và tiến độ chốt hợp đồng.'
                        : 'Thử chuyển giai đoạn hoặc xóa từ khóa tìm kiếm để xem toàn bộ danh sách.'
                    }
                    action={
                      opportunities.length === 0 ? (
                        <Button
                          variant="primary"
                          size="sm"
                          label="Thêm cơ hội"
                          icon={<Plus size={15} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={() => setCreating(true)}
                        />
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          label="Xóa bộ lọc"
                          onClick={() => {
                            setStageTab('all');
                            setOwnerFilter('all');
                            setSearch('');
                          }}
                        />
                      )
                    }
                  />
                </div>
              ) : viewMode === 'kanban' ? (
                <div {...stylex.props(qcrmStyles.kanbanBoard)} aria-label="Phễu bán hàng Kanban">
                  {OPPORTUNITY_STAGES.map((stageName) => {
                    const colDeals = visibleOpportunities.filter((o) => o.stage === stageName);
                    const colSum = colDeals.reduce((sum, o) => sum + o.amountVnd, 0);
                    return (
                      <section
                        key={stageName}
                        aria-label={`Cột ${stageName}`}
                        {...stylex.props(qcrmStyles.kanbanCol)}
                      >
                        <div {...stylex.props(qcrmStyles.kanbanColHead)}>
                          <Badge
                            variant={OPPORTUNITY_STAGE_BADGE_VARIANT[stageName]}
                            label={stageName}
                          />
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {`${colDeals.length} · ${formatVndCompact(colSum)}`}
                          </Text>
                        </div>
                        <div {...stylex.props(qcrmStyles.kanbanColBody)}>
                          {colDeals.length === 0 ? (
                            <Text type="supporting" color="secondary">
                              Chưa có cơ hội
                            </Text>
                          ) : (
                            colDeals.map((opp) => {
                              const nextStage = NEXT_OPEN_STAGE[opp.stage];
                              return (
                                <div key={opp.id} {...stylex.props(qcrmStyles.kanbanCard)}>
                                  <button
                                    type="button"
                                    {...stylex.props(qcrmStyles.kanbanCardBtn)}
                                    onClick={() => setDetailOppId(opp.id)}
                                  >
                                    {opp.name}
                                  </button>
                                  <Text type="supporting" color="secondary">
                                    {`${opp.code} · ${opp.customerName}`}
                                  </Text>
                                  <HStack gap={2} hAlign="between" vAlign="center">
                                    <Text size="sm" weight="semibold" hasTabularNumbers>
                                      {formatVndCompact(opp.amountVnd)}
                                    </Text>
                                    <Badge variant="neutral" label={`${opp.probability}%`} />
                                  </HStack>
                                  {nextStage ? (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      label={`Sang ${nextStage}`}
                                      endContent={<ArrowRight size={13} aria-hidden="true" />}
                                      onClick={() => advanceOpportunityStage(opp)}
                                    />
                                  ) : null}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <div tabIndex={0} {...stylex.props(qcrmStyles.tableScroll)}>
                  <Table
                    density="balanced"
                    dividers="rows"
                    hasHover
                    aria-label="Danh sách cơ hội bán hàng"
                  >
                    <TableHeader>
                      <TableRow isHeaderRow>
                        <TableHeaderCell>Cơ hội</TableHeaderCell>
                        {!isSplitOpen ? <TableHeaderCell>Khách hàng</TableHeaderCell> : null}
                        <TableHeaderCell>Giá trị dự kiến</TableHeaderCell>
                        {!isSplitOpen ? <TableHeaderCell>Ngày dự kiến chốt</TableHeaderCell> : null}
                        <TableHeaderCell>Giai đoạn</TableHeaderCell>
                        {!isSplitOpen ? <TableHeaderCell>Xác suất</TableHeaderCell> : null}
                        {!isSplitOpen ? <TableHeaderCell>Phụ trách</TableHeaderCell> : null}
                        <TableHeaderCell aria-label="Thao tác" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleOpportunities.map((opp) => {
                        const selected = detailOppId === opp.id;
                        const isOpen = OPEN_OPPORTUNITY_STAGES.has(opp.stage);
                        const daysLeft = getIsoDaysDiff(opp.expectedCloseIso);
                        const overdueOpen = isOpen && Number.isFinite(daysLeft) && daysLeft < 0;
                        const relativeText = formatCrmRelativeDate(opp.expectedCloseIso);
                        const dateDisplay = formatCrmDate(opp.expectedCloseIso);
                        return (
                          <TableRow
                            key={opp.id}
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
                              setDetailOppId(opp.id);
                            }}
                          >
                            <TableCell xstyle={qcrmStyles.titleColCell}>
                              <button
                                type="button"
                                aria-current={selected ? 'true' : undefined}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setDetailOppId(opp.id);
                                }}
                                {...stylex.props(qcrmStyles.rowTriggerBtn)}
                              >
                                {opp.name}
                              </button>
                              <div {...stylex.props(qcrmStyles.cellSubtext)}>
                                <Text type="code" size="sm" color="secondary" hasTabularNumbers>
                                  {opp.code}
                                </Text>
                                {isSplitOpen ? (
                                  <Text type="supporting" color="secondary">
                                    {` · ${opp.customerName}`}
                                  </Text>
                                ) : null}
                              </div>
                            </TableCell>
                            {!isSplitOpen ? (
                              <TableCell>
                                <Text size="sm">{opp.customerName}</Text>
                              </TableCell>
                            ) : null}
                            <TableCell xstyle={qcrmStyles.nowrapCell}>
                              <span title={formatVnd(opp.amountVnd)}>
                                <Text size="sm" weight="semibold" hasTabularNumbers>
                                  {formatVndCompact(opp.amountVnd)}
                                </Text>
                              </span>
                            </TableCell>
                            {!isSplitOpen ? (
                              <TableCell xstyle={qcrmStyles.nowrapCell}>
                                <div>
                                  <Text
                                    size="sm"
                                    hasTabularNumbers
                                    xstyle={overdueOpen ? qcrmStyles.overdueDate : undefined}
                                  >
                                    {dateDisplay}
                                  </Text>
                                </div>
                                {relativeText !== dateDisplay ? (
                                  <div {...stylex.props(qcrmStyles.cellSubtext)}>
                                    <Text type="supporting" color="secondary" hasTabularNumbers>
                                      {relativeText}
                                    </Text>
                                  </div>
                                ) : null}
                              </TableCell>
                            ) : null}
                            <TableCell xstyle={qcrmStyles.nowrapCell}>
                              <Badge
                                variant={OPPORTUNITY_STAGE_BADGE_VARIANT[opp.stage]}
                                label={opp.stage}
                              />
                            </TableCell>
                            {!isSplitOpen ? (
                              <TableCell xstyle={qcrmStyles.nowrapCell}>
                                <Text size="sm" hasTabularNumbers>
                                  {`${opp.probability}%`}
                                </Text>
                              </TableCell>
                            ) : null}
                            {!isSplitOpen ? (
                              <TableCell xstyle={qcrmStyles.nowrapCell}>
                                <HStack gap={2} vAlign="center">
                                  <Avatar name={opp.ownerName} size="xsm" tooltip={false} />
                                  <Text size="sm">{opp.ownerName}</Text>
                                </HStack>
                              </TableCell>
                            ) : null}
                            <TableCell xstyle={qcrmStyles.nowrapCell}>
                              <div
                                {...stylex.props(qcrmStyles.interactiveSlot)}
                                onClick={(event) => event.stopPropagation()}
                              >
                                <CrmRowMenu
                                  triggerLabel={`Thao tác với ${opp.code}`}
                                  items={buildRowMenuItems(opp)}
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
          open={Boolean(detailOpportunity)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDetailOppId(null);
          }}
          title={detailOpportunity?.name ?? ''}
          subtitle={
            detailOpportunity
              ? `${detailOpportunity.code} · ${detailOpportunity.customerName}`
              : ''
          }
        >
          {detailOpportunity ? (
            <OpportunityDetailContent
              opportunity={detailOpportunity}
              ownerOptions={ownerSelectOptions}
              onSave={(patch) =>
                updateOpportunity(
                  detailOpportunity.id,
                  patch,
                  `Đã cập nhật cơ hội ${detailOpportunity.code}`,
                )
              }
              onAdvanceStage={() => advanceOpportunityStage(detailOpportunity)}
            />
          ) : null}
        </DetailDrawer>
      </div>

      <CreateOpportunityModal
        open={creating}
        onOpenChange={setCreating}
        customers={customers}
        ownerNames={ownerNames}
        existingOpportunities={opportunities}
        onCreated={(created) => {
          onUpdateOpportunities([created, ...opportunities]);
          toast.success(`Đã thêm cơ hội ${created.code}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeleteTarget(null);
        }}
        title="Xóa cơ hội bán hàng?"
        description={
          deleteTarget
            ? `Bạn có chắc chắn muốn xóa cơ hội ${deleteTarget.code} (${deleteTarget.name})?`
            : ''
        }
        confirmLabel="Xóa cơ hội"
        onConfirm={() => {
          if (deleteTarget) {
            deleteOpportunity(deleteTarget);
          }
        }}
      />
    </section>
  );
}
