'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  CheckCircle2,
  Clock,
  FileCheck2,
  GitBranch,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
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
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import type { FlowCategory, FlowRequestStatus, FlowStepStatus, Role } from '@qsystem/contracts';
import {
  DetailDrawer,
  EmptyState,
  ErrorState,
  KpiGrid,
  LoadingSkeleton,
  PageHeader,
  toast,
} from '../../../components/ui';
import { formatRole } from '../../../lib/adapters/notifications.adapter';
import { ApiError, apiFetch } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import { humanizeApiError } from '../../../lib/errors/humanize';
import {
  createApprovalDelegation,
  createFlowRequest,
  createWorkflowDefinition,
  decideFlowRequest,
  deleteApprovalDelegation,
  deleteWorkflowDefinition,
  FLOW_CATEGORY_LABELS,
  FLOW_STATUS_LABELS,
  FLOW_STEP_STATUS_LABELS,
  formatFlowVnd,
  listApprovalDelegations,
  listFlowRequests,
  listWorkflowDefinitions,
  updateWorkflowDefinition,
  type ApprovalDelegationDto,
  type FlowRequestDto,
  type WorkflowDefinitionDto,
} from '../api/flow.api';
import { flowStyles } from './flow.styles';

type FlowMuc = 'tong-quan' | 'don-cua-toi' | 'cho-duyet' | 'uy-quyen' | 'quy-trinh';
type StatusTabId = 'all' | 'pending' | 'approved' | 'rejected';
type SelectorOptionItem = SelectorProps['options'][number];

const ALL_ROLES: Role[] = [
  'MANAGER',
  'DIRECTOR',
  'ACCOUNTANT',
  'HR',
  'BUYER',
  'WAREHOUSE',
  'ASSET_MANAGER',
  'MARKETER',
  'EMPLOYEE',
];

const ROLE_OPTIONS: SelectorOptionItem[] = ALL_ROLES.map((r) => ({
  value: r,
  label: formatRole(r),
}));

const CATEGORY_OPTIONS: SelectorOptionItem[] = (Object.keys(FLOW_CATEGORY_LABELS) as FlowCategory[]).map(
  (key) => ({
    value: key,
    label: FLOW_CATEGORY_LABELS[key],
  }),
);

function statusBadgeVariant(status: FlowRequestStatus): BadgeVariant {
  if (status === 'APPROVED') return 'success';
  if (status === 'REJECTED') return 'error';
  if (status === 'PENDING' || status === 'IN_PROGRESS') return 'warning';
  return 'neutral';
}

function stepBadgeVariant(status: FlowStepStatus): BadgeVariant {
  if (status === 'APPROVED') return 'success';
  if (status === 'REJECTED') return 'error';
  if (status === 'PENDING') return 'warning';
  return 'neutral';
}

function formatDateVi(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

function errMsg(err: unknown): string {
  if (err instanceof ApiError) {
    return err.message || humanizeApiError(err.code, err.status);
  }
  return 'Không thể thực hiện thao tác. Vui lòng thử lại.';
}

function useSafeSearchParams() {
  try {
    return useSearchParams();
  } catch {
    return null;
  }
}

interface BuilderStepDraft {
  key: string;
  name: string;
  requiredRole: Role;
  minAmountVnd: string;
  allowDelegation: boolean;
}

export function FlowWorkspace() {
  const router = useRouter();
  const searchParams = useSafeSearchParams();
  const { me } = useSession();

  const rawMuc = searchParams?.get('muc');
  const activeMuc: FlowMuc =
    rawMuc === 'tong-quan' || rawMuc === 'cho-duyet' || rawMuc === 'uy-quyen' || rawMuc === 'quy-trinh'
      ? rawMuc
      : 'don-cua-toi';

  const isDirector = me?.role === 'DIRECTOR';
  const canCreateDelegation = Boolean(me && me.role !== 'EMPLOYEE');

  const [definitions, setDefinitions] = React.useState<WorkflowDefinitionDto[]>([]);
  const [requests, setRequests] = React.useState<FlowRequestDto[]>([]);
  const [delegations, setDelegations] = React.useState<ApprovalDelegationDto[]>([]);
  const [orgUsers, setOrgUsers] = React.useState<Array<{ id: string; name: string; email: string }>>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  // Filters
  const [statusTab, setStatusTab] = React.useState<StatusTabId>('all');
  const [search, setSearch] = React.useState('');

  // Active drawer
  const [selectedRequest, setSelectedRequest] = React.useState<FlowRequestDto | null>(null);
  const [decisionComment, setDecisionComment] = React.useState('');
  const [deciding, setDeciding] = React.useState(false);

  // Create Request Dialog
  const [createOpen, setCreateOpen] = React.useState(false);
  const [reqDefinitionId, setReqDefinitionId] = React.useState('');
  const [reqTitle, setReqTitle] = React.useState('');
  const [reqAmount, setReqAmount] = React.useState('');
  const [reqDueDate, setReqDueDate] = React.useState('');
  const [reqDescription, setReqDescription] = React.useState('');
  const [creatingReq, setCreatingReq] = React.useState(false);

  // Create Delegation Dialog
  const [delegationOpen, setDelegationOpen] = React.useState(false);
  const [delToUserId, setDelToUserId] = React.useState('');
  const [delStart, setDelStart] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [delEnd, setDelEnd] = React.useState(() =>
    new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
  );
  const [delScope, setDelScope] = React.useState('QFLOW');
  const [creatingDel, setCreatingDel] = React.useState(false);

  // Create Workflow Definition Dialog (DIRECTOR)
  const [defOpen, setDefOpen] = React.useState(false);
  const [defCode, setDefCode] = React.useState('');
  const [defName, setDefName] = React.useState('');
  const [defCategory, setDefCategory] = React.useState<FlowCategory>('GENERAL_ADMIN');
  const [defDesc, setDefDesc] = React.useState('');
  const [defAllowSelf, setDefAllowSelf] = React.useState(false);
  const [defSteps, setDefSteps] = React.useState<BuilderStepDraft[]>([
    { key: 's1', name: 'Trưởng phòng xác nhận', requiredRole: 'MANAGER', minAmountVnd: '', allowDelegation: true },
    { key: 's2', name: 'Giám đốc phê duyệt', requiredRole: 'DIRECTOR', minAmountVnd: '', allowDelegation: false },
  ]);
  const [creatingDef, setCreatingDef] = React.useState(false);

  const panelId = React.useId();
  const statusPanelId = React.useId();

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [defsRes, reqsRes, delsRes, usersRes] = await Promise.all([
        listWorkflowDefinitions(false),
        listFlowRequests({ scope: 'all' }),
        listApprovalDelegations().catch(() => [] as ApprovalDelegationDto[]),
        apiFetch<Array<{ id: string; name: string; email: string }>>('/api/org/users').catch(() => []),
      ]);
      setDefinitions(defsRes.items);
      setRequests(reqsRes.items);
      setDelegations(Array.isArray(delsRes) ? delsRes : []);
      setOrgUsers(Array.isArray(usersRes) ? usersRes : []);
      if (defsRes.items.length > 0) {
        const firstActive = defsRes.items.find((d) => d.isActive) ?? defsRes.items[0];
        if (firstActive) {
          setReqDefinitionId((cur) => cur || firstActive.id);
        }
      }
    } catch (err) {
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeDefinitions = React.useMemo(
    () => definitions.filter((d) => d.isActive),
    [definitions],
  );

  const myRequests = React.useMemo(
    () => (me ? requests.filter((r) => r.requesterId === me.id) : requests),
    [requests, me],
  );

  const pendingMyApproval = React.useMemo(
    () => requests.filter((r) => r.canAct),
    [requests],
  );

  const baseListForView = activeMuc === 'cho-duyet' ? pendingMyApproval : myRequests;

  const statusCounts = React.useMemo(() => {
    const pending = baseListForView.filter(
      (r) => r.status === 'PENDING' || r.status === 'IN_PROGRESS',
    ).length;
    const approved = baseListForView.filter((r) => r.status === 'APPROVED').length;
    const rejected = baseListForView.filter(
      (r) => r.status === 'REJECTED' || r.status === 'CANCELLED',
    ).length;
    return {
      all: baseListForView.length,
      pending,
      approved,
      rejected,
    };
  }, [baseListForView]);

  const filteredRequests = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return baseListForView.filter((item) => {
      if (statusTab === 'pending' && item.status !== 'PENDING' && item.status !== 'IN_PROGRESS') {
        return false;
      }
      if (statusTab === 'approved' && item.status !== 'APPROVED') return false;
      if (statusTab === 'rejected' && item.status !== 'REJECTED' && item.status !== 'CANCELLED') {
        return false;
      }
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.definitionName.toLowerCase().includes(q) ||
        item.requesterName.toLowerCase().includes(q)
      );
    });
  }, [baseListForView, statusTab, search]);

  const selectedDefForCreate = React.useMemo(
    () => activeDefinitions.find((d) => d.id === reqDefinitionId) ?? activeDefinitions[0] ?? null,
    [activeDefinitions, reqDefinitionId],
  );

  const previewStepsForCreate = React.useMemo(() => {
    if (!selectedDefForCreate) return [];
    const parsedAmt = reqAmount.trim() ? Number(reqAmount.replace(/[^\d]/g, '')) : null;
    const matched = selectedDefForCreate.steps.filter(
      (s) => s.minAmountVnd == null || (parsedAmt != null && parsedAmt >= s.minAmountVnd),
    );
    return matched.length > 0 ? matched : selectedDefForCreate.steps.slice(0, 1);
  }, [selectedDefForCreate, reqAmount]);

  function switchMuc(next: FlowMuc) {
    const href = next === 'don-cua-toi' ? '/flow' : `/flow?muc=${next}`;
    router.push(href);
  }

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    const targetDefId = reqDefinitionId || activeDefinitions[0]?.id;
    if (!targetDefId) {
      toast.error('Chưa có quy trình phê duyệt nào đang hoạt động.');
      return;
    }
    if (reqTitle.trim().length < 2) {
      toast.error('Vui lòng nhập tiêu đề đơn từ.');
      return;
    }
    setCreatingReq(true);
    try {
      const cleanedAmount = reqAmount.trim() ? Number(reqAmount.replace(/[^\d]/g, '')) : null;
      const res = await createFlowRequest({
        definitionId: targetDefId,
        title: reqTitle.trim(),
        description: reqDescription.trim() || null,
        amountVnd: cleanedAmount != null && Number.isFinite(cleanedAmount) ? cleanedAmount : null,
        dueDate: reqDueDate.trim() || null,
      });
      setRequests((prev) => [res.request, ...prev]);
      setCreateOpen(false);
      setReqTitle('');
      setReqAmount('');
      setReqDueDate('');
      setReqDescription('');
      toast.success(`Đã gửi đơn ${res.request.code} vào quy trình duyệt.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setCreatingReq(false);
    }
  }

  async function handleDecision(requestId: string, action: 'APPROVE' | 'REJECT' | 'CANCEL') {
    setDeciding(true);
    try {
      const res = await decideFlowRequest(requestId, {
        action,
        comment: decisionComment.trim() || null,
      });
      setRequests((prev) => prev.map((r) => (r.id === requestId ? res.request : r)));
      setSelectedRequest(res.request);
      setDecisionComment('');
      const label =
        action === 'APPROVE'
          ? 'Đã phê duyệt đơn từ.'
          : action === 'REJECT'
            ? 'Đã từ chối đơn từ.'
            : 'Đã hủy đơn từ.';
      toast.success(label);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setDeciding(false);
    }
  }

  async function handleCreateDelegation(e: React.FormEvent) {
    e.preventDefault();
    if (!delToUserId) {
      toast.error('Vui lòng chọn người nhận ủy quyền.');
      return;
    }
    setCreatingDel(true);
    try {
      const res = await createApprovalDelegation({
        toUserId: delToUserId,
        startsAt: `${delStart}T00:00:00.000Z`,
        endsAt: `${delEnd}T23:59:59.000Z`,
        moduleScope: delScope.trim() || null,
      });
      setDelegations((prev) => [res.delegation, ...prev]);
      setDelegationOpen(false);
      setDelToUserId('');
      toast.success('Đã thiết lập ủy quyền phê duyệt.');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setCreatingDel(false);
    }
  }

  async function handleRevokeDelegation(id: string) {
    try {
      await deleteApprovalDelegation(id);
      setDelegations((prev) => prev.filter((d) => d.id !== id));
      toast.success('Đã thu hồi ủy quyền phê duyệt.');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleCreateDefinition(e: React.FormEvent) {
    e.preventDefault();
    const cleanCode = defCode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (cleanCode.length < 2 || defName.trim().length < 2) {
      toast.error('Vui lòng nhập mã quy trình và tên quy trình hợp lệ.');
      return;
    }
    const validSteps = defSteps.filter((s) => s.name.trim().length > 0);
    if (validSteps.length === 0) {
      toast.error('Cần ít nhất 1 bước phê duyệt.');
      return;
    }
    setCreatingDef(true);
    try {
      const res = await createWorkflowDefinition({
        code: cleanCode,
        name: defName.trim(),
        category: defCategory,
        description: defDesc.trim() || null,
        allowSelfApproval: defAllowSelf,
        isActive: true,
        steps: validSteps.map((s) => ({
          name: s.name.trim(),
          requiredRole: s.requiredRole,
          minAmountVnd: s.minAmountVnd.trim() ? Number(s.minAmountVnd.replace(/[^\d]/g, '')) : null,
          allowDelegation: s.allowDelegation,
        })),
      });
      setDefinitions((prev) => [...prev, res.definition]);
      setDefOpen(false);
      setDefCode('');
      setDefName('');
      setDefDesc('');
      toast.success(`Đã tạo quy trình ${res.definition.name}.`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setCreatingDef(false);
    }
  }

  async function handleToggleDefinition(def: WorkflowDefinitionDto) {
    try {
      const res = await updateWorkflowDefinition(def.id, { isActive: !def.isActive });
      setDefinitions((prev) => prev.map((d) => (d.id === def.id ? res.definition : d)));
      toast.success(
        res.definition.isActive ? 'Đã kích hoạt lại quy trình.' : 'Đã tạm ngưng quy trình.',
      );
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleDeleteDefinition(def: WorkflowDefinitionDto) {
    try {
      const res = await deleteWorkflowDefinition(def.id);
      if (res.deactivated) {
        setDefinitions((prev) =>
          prev.map((d) => (d.id === def.id ? { ...d, isActive: false } : d)),
        );
        toast.success('Quy trình đã có đơn phát sinh nên được chuyển sang Tạm ngưng.');
      } else {
        setDefinitions((prev) => prev.filter((d) => d.id !== def.id));
        toast.success('Đã xóa quy trình.');
      }
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  const kpiItems = React.useMemo(
    () => [
      {
        id: 'mine',
        label: 'Đơn của tôi',
        value: String(myRequests.length),
        note: 'Tổng đơn đã gửi',
        icon: <FileCheck2 size={16} strokeWidth={1.6} aria-hidden="true" />,
      },
      {
        id: 'pending-me',
        label: 'Chờ tôi duyệt',
        value: String(pendingMyApproval.length),
        note: 'Cần xử lý ngay',
        icon: <Clock size={16} strokeWidth={1.6} aria-hidden="true" />,
        tone: pendingMyApproval.length > 0 ? ('warning' as const) : ('neutral' as const),
      },
      {
        id: 'approved',
        label: 'Đã phê duyệt',
        value: String(requests.filter((r) => r.status === 'APPROVED').length),
        note: 'Hoàn tất toàn bộ bước',
        icon: <CheckCircle2 size={16} strokeWidth={1.6} aria-hidden="true" />,
        tone: 'success' as const,
      },
      {
        id: 'defs',
        label: 'Quy trình đang bật',
        value: String(activeDefinitions.length),
        note: `Tổng ${definitions.length} mẫu cấu hình`,
        icon: <GitBranch size={16} strokeWidth={1.6} aria-hidden="true" />,
      },
    ],
    [myRequests.length, pendingMyApproval.length, requests, activeDefinitions.length, definitions.length],
  );

  const userOptions = React.useMemo<SelectorOptionItem[]>(
    () =>
      orgUsers
        .filter((u) => u.id !== me?.id)
        .map((u) => ({ value: u.id, label: `${u.name} (${u.email})` })),
    [orgUsers, me?.id],
  );

  const definitionOptions = React.useMemo<SelectorOptionItem[]>(
    () => activeDefinitions.map((d) => ({ value: d.id, label: d.name })),
    [activeDefinitions],
  );

  if (loading) {
    return (
      <section aria-label="Quy trình và Đơn từ" {...stylex.props(flowStyles.page)}>
        <LoadingSkeleton rows={6} label="Đang tải dữ liệu QFlow" />
      </section>
    );
  }

  if (loadError) {
    return (
      <section aria-label="Quy trình và Đơn từ" {...stylex.props(flowStyles.page)}>
        <ErrorState
          title="Không tải được dữ liệu QFlow"
          description={loadError}
          onRetry={() => void loadAll()}
        />
      </section>
    );
  }

  return (
    <section aria-label="Quy trình và Đơn từ" {...stylex.props(flowStyles.page)}>
      <PageHeader
        title="Quy trình & Đơn từ"
        actions={
          <HStack gap={2}>
            {activeMuc === 'quy-trinh' && isDirector ? (
              <Button
                variant="primary"
                size="sm"
                icon={<Plus size={15} strokeWidth={1.7} aria-hidden="true" />}
                label="Tạo quy trình mới"
                onClick={() => setDefOpen(true)}
              />
            ) : activeMuc === 'uy-quyen' && canCreateDelegation ? (
              <Button
                variant="primary"
                size="sm"
                icon={<UserCheck size={15} strokeWidth={1.7} aria-hidden="true" />}
                label="Tạo ủy quyền"
                onClick={() => setDelegationOpen(true)}
              />
            ) : (
              <Button
                variant="primary"
                size="sm"
                icon={<Plus size={15} strokeWidth={1.7} aria-hidden="true" />}
                label="Gửi đơn từ mới"
                onClick={() => setCreateOpen(true)}
              />
            )}
          </HStack>
        }
      />

      <TabList
        value={activeMuc}
        onChange={(next) => switchMuc(next as FlowMuc)}
        size="sm"
        role="tablist"
        aria-label="Chuyên mục QFlow"
      >
        <Tab value="tong-quan" label="Tổng quan" panelId={panelId} />
        <Tab
          value="don-cua-toi"
          label="Đơn của tôi"
          endContent={<Badge variant="neutral" label={myRequests.length} />}
          panelId={panelId}
        />
        <Tab
          value="cho-duyet"
          label="Chờ tôi duyệt"
          endContent={<Badge variant="neutral" label={pendingMyApproval.length} />}
          panelId={panelId}
        />
        <Tab
          value="uy-quyen"
          label="Ủy quyền duyệt"
          endContent={<Badge variant="neutral" label={delegations.length} />}
          panelId={panelId}
        />
        <Tab
          value="quy-trinh"
          label="Cấu hình quy trình"
          endContent={<Badge variant="neutral" label={definitions.length} />}
          panelId={panelId}
        />
      </TabList>

      <div id={panelId} role="tabpanel">
        {activeMuc === 'tong-quan' ? (
          <VStack gap={4}>
            <KpiGrid items={kpiItems} ariaLabel="Tổng quan quy trình và đơn từ" />
            <Card padding={4} xstyle={flowStyles.sectionCard}>
              <VStack gap={3}>
                <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                  <Heading level={2}>Đơn từ cần xử lý ngay</Heading>
                  <Button
                    size="sm"
                    variant="secondary"
                    label="Mở hàng chờ duyệt"
                    onClick={() => switchMuc('cho-duyet')}
                  />
                </HStack>
                {pendingMyApproval.length === 0 ? (
                  <EmptyState
                    inline
                    title="Không có đơn chờ bạn phê duyệt"
                    description="Mọi quy trình phê duyệt đang được xử lý đúng hạn."
                  />
                ) : (
                  <Table density="balanced" dividers="rows">
                    <TableHeader>
                      <TableRow isHeaderRow>
                        <TableHeaderCell>Mã đơn</TableHeaderCell>
                        <TableHeaderCell>Tiêu đề</TableHeaderCell>
                        <TableHeaderCell>Người gửi</TableHeaderCell>
                        <TableHeaderCell>Trạng thái</TableHeaderCell>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pendingMyApproval.slice(0, 5).map((req) => (
                        <TableRow key={req.id}>
                          <TableCell>
                            <Text size="sm" weight="semibold" hasTabularNumbers>
                              {req.code}
                            </Text>
                          </TableCell>
                          <TableCell>
                            <Text size="sm">{req.title}</Text>
                          </TableCell>
                          <TableCell>
                            <Text size="sm" color="secondary">
                              {req.requesterName}
                            </Text>
                          </TableCell>
                          <TableCell>
                            <Badge variant="warning" label="Chờ duyệt" />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </VStack>
            </Card>
          </VStack>
        ) : activeMuc === 'don-cua-toi' || activeMuc === 'cho-duyet' ? (
          <Card padding={0} xstyle={flowStyles.sectionCard}>
            <div {...stylex.props(flowStyles.toolbar)}>
              <div {...stylex.props(flowStyles.tabWrap)}>
                <TabList
                  value={statusTab}
                  onChange={(v) => setStatusTab(v as StatusTabId)}
                  size="sm"
                  role="tablist"
                  aria-label="Lọc trạng thái đơn từ"
                >
                  <Tab
                    value="all"
                    label="Tất cả"
                    endContent={<Badge variant="neutral" label={statusCounts.all} />}
                    panelId={statusPanelId}
                  />
                  <Tab
                    value="pending"
                    label="Đang duyệt"
                    endContent={<Badge variant="neutral" label={statusCounts.pending} />}
                    panelId={statusPanelId}
                  />
                  <Tab
                    value="approved"
                    label="Đã duyệt"
                    endContent={<Badge variant="neutral" label={statusCounts.approved} />}
                    panelId={statusPanelId}
                  />
                  <Tab
                    value="rejected"
                    label="Từ chối / Hủy"
                    endContent={<Badge variant="neutral" label={statusCounts.rejected} />}
                    panelId={statusPanelId}
                  />
                </TabList>
              </div>
              <div {...stylex.props(flowStyles.toolbarFilters)}>
                <div {...stylex.props(flowStyles.searchWrap)}>
                  <TextInput
                    type="search"
                    label="Tìm kiếm đơn từ"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    hasClear
                    startIcon={<Search size={14} strokeWidth={1.5} aria-hidden="true" />}
                    value={search}
                    onChange={setSearch}
                    placeholder="Tìm mã đơn, tiêu đề..."
                  />
                </div>
              </div>
            </div>

            {filteredRequests.length === 0 ? (
              <div {...stylex.props(flowStyles.emptyPad)}>
                <EmptyState
                  inline
                  icon={<FileCheck2 size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title={
                    activeMuc === 'cho-duyet'
                      ? 'Không có đơn nào đang chờ bạn phê duyệt'
                      : 'Chưa có đơn từ nào phù hợp'
                  }
                  description={
                    activeMuc === 'cho-duyet'
                      ? 'Khi có đề xuất thuộc thẩm quyền vai trò hoặc ủy quyền của bạn, đơn sẽ hiển thị tại đây.'
                      : 'Nhấn "Gửi đơn từ mới" để tạo đề nghị thanh toán, tạm ứng, công tác, mua sắm hoặc cấp tài sản.'
                  }
                  action={
                    activeMuc === 'don-cua-toi' ? (
                      <Button
                        variant="primary"
                        size="sm"
                        icon={<Plus size={14} strokeWidth={1.7} aria-hidden="true" />}
                        label="Gửi đơn từ mới"
                        onClick={() => setCreateOpen(true)}
                      />
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div {...stylex.props(flowStyles.tableWrap)}>
                <Table aria-label="Danh sách đơn từ">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Mã đơn</TableHeaderCell>
                      <TableHeaderCell>Tiêu đề & Loại quy trình</TableHeaderCell>
                      <TableHeaderCell>Người gửi</TableHeaderCell>
                      <TableHeaderCell>Giá trị</TableHeaderCell>
                      <TableHeaderCell>Bước hiện tại</TableHeaderCell>
                      <TableHeaderCell>Trạng thái</TableHeaderCell>
                      <TableHeaderCell>Ngày tạo</TableHeaderCell>
                      <TableHeaderCell>Thao tác</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRequests.map((req) => {
                      const activeStep = req.steps.find((s) => s.stepIndex === req.currentStepIndex);
                      return (
                        <TableRow
                          key={req.id}
                          onClick={() => {
                            setSelectedRequest(req);
                            setDecisionComment('');
                          }}
                        >
                          <TableCell>
                            <span {...stylex.props(flowStyles.codeText)}>{req.code}</span>
                          </TableCell>
                          <TableCell>
                            <VStack gap={0.5}>
                              <Text weight="medium">{req.title}</Text>
                              <Text type="supporting" color="secondary">
                                {req.definitionName}
                              </Text>
                            </VStack>
                          </TableCell>
                          <TableCell>
                            <VStack gap={0.5}>
                              <Text>{req.requesterName}</Text>
                              <Text type="supporting" color="secondary">
                                {req.departmentName ?? formatRole(req.requesterRole)}
                              </Text>
                            </VStack>
                          </TableCell>
                          <TableCell>
                            <span {...stylex.props(flowStyles.amountText)}>
                              {formatFlowVnd(req.amountVnd)}
                            </span>
                          </TableCell>
                          <TableCell>
                            {req.status === 'APPROVED' ? (
                              <Text type="supporting" color="secondary">
                                Hoàn tất ({req.steps.length}/{req.steps.length})
                              </Text>
                            ) : activeStep ? (
                              <Text type="supporting" color="secondary">
                                Bước {activeStep.stepIndex + 1}/{req.steps.length}: {formatRole(activeStep.requiredRole)}
                              </Text>
                            ) : (
                              <Text type="supporting" color="secondary">—</Text>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={statusBadgeVariant(req.status)}
                              label={FLOW_STATUS_LABELS[req.status]}
                            />
                          </TableCell>
                          <TableCell>
                            <Text type="supporting" color="secondary">
                              {formatDateVi(req.createdAt)}
                            </Text>
                          </TableCell>
                          <TableCell>
                            <div
                              {...stylex.props(flowStyles.actionRow)}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {req.canAct ? (
                                <>
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    icon={<Check size={14} strokeWidth={1.7} aria-hidden="true" />}
                                    label="Duyệt"
                                    isDisabled={deciding}
                                    onClick={() => void handleDecision(req.id, 'APPROVE')}
                                  />
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    icon={<X size={14} strokeWidth={1.7} aria-hidden="true" />}
                                    label="Từ chối"
                                    isDisabled={deciding}
                                    onClick={() => {
                                      setSelectedRequest(req);
                                      setDecisionComment('');
                                    }}
                                  />
                                </>
                              ) : (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  label="Xem chi tiết"
                                  onClick={() => {
                                    setSelectedRequest(req);
                                    setDecisionComment('');
                                  }}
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
          </Card>
        ) : activeMuc === 'uy-quyen' ? (
          <Card padding={0} xstyle={flowStyles.sectionCard}>
            {delegations.length === 0 ? (
              <div {...stylex.props(flowStyles.emptyPad)}>
                <EmptyState
                  inline
                  icon={<UserCheck size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title="Chưa có ủy quyền phê duyệt nào"
                  description="Khi đi công tác hoặc nghỉ phép, quản lý hoặc trưởng bộ phận có thể ủy quyền phê duyệt tạm thời cho đồng nghiệp."
                  action={
                    canCreateDelegation ? (
                      <Button
                        variant="primary"
                        size="sm"
                        icon={<Plus size={14} strokeWidth={1.7} aria-hidden="true" />}
                        label="Tạo ủy quyền"
                        onClick={() => setDelegationOpen(true)}
                      />
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div {...stylex.props(flowStyles.tableWrap)}>
                <Table aria-label="Danh sách ủy quyền phê duyệt">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Người ủy quyền</TableHeaderCell>
                      <TableHeaderCell>Người nhận ủy quyền</TableHeaderCell>
                      <TableHeaderCell>Phạm vi</TableHeaderCell>
                      <TableHeaderCell>Hiệu lực</TableHeaderCell>
                      <TableHeaderCell>Thao tác</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {delegations.map((del) => {
                      const canRevoke = isDirector || del.fromUserId === me?.id;
                      return (
                        <TableRow key={del.id}>
                          <TableCell>
                            <Text weight="medium">{del.from.name}</Text>
                          </TableCell>
                          <TableCell>
                            <Text>{del.to.name}</Text>
                          </TableCell>
                          <TableCell>
                            <Badge variant="neutral" label={del.moduleScope || 'Toàn bộ QFlow'} />
                          </TableCell>
                          <TableCell>
                            <Text type="supporting" color="secondary">
                              {formatDateVi(del.startsAt)} – {formatDateVi(del.endsAt)}
                            </Text>
                          </TableCell>
                          <TableCell>
                            {canRevoke ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />}
                                label="Thu hồi"
                                onClick={() => void handleRevokeDelegation(del.id)}
                              />
                            ) : (
                              <Text type="supporting" color="secondary">—</Text>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
        ) : definitions.length === 0 ? (
          <Card padding={0} xstyle={flowStyles.sectionCard}>
            <div {...stylex.props(flowStyles.emptyPad)}>
              <EmptyState
                inline
                icon={<GitBranch size={20} strokeWidth={1.6} aria-hidden="true" />}
                title="Chưa có quy trình phê duyệt nào"
                description="Ban Giám đốc có thể thiết lập quy trình phê duyệt theo nhu cầu vận hành thực tế của doanh nghiệp."
                action={
                  isDirector ? (
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<Plus size={14} strokeWidth={1.7} aria-hidden="true" />}
                      label="Tạo quy trình mới"
                      onClick={() => setDefOpen(true)}
                    />
                  ) : undefined
                }
              />
            </div>
          </Card>
        ) : (
          <div {...stylex.props(flowStyles.defGrid)}>
            {definitions.map((def) => (
              <Card key={def.id} padding={5} xstyle={flowStyles.defCard}>
                <div {...stylex.props(flowStyles.defHeader)}>
                  <VStack gap={1}>
                    <HStack gap={2} vAlign="center">
                      <Heading level={3}>{def.name}</Heading>
                      <Badge
                        variant={def.isActive ? 'success' : 'neutral'}
                        label={def.isActive ? 'Đang áp dụng' : 'Tạm ngưng'}
                      />
                    </HStack>
                    <HStack gap={2} vAlign="center">
                      <span {...stylex.props(flowStyles.codeText)}>{def.code}</span>
                      <Text type="supporting" color="secondary">
                        · {FLOW_CATEGORY_LABELS[def.category]}
                      </Text>
                    </HStack>
                  </VStack>
                </div>

                {def.description ? (
                  <Text type="supporting" color="secondary">
                    {def.description}
                  </Text>
                ) : null}

                <div {...stylex.props(flowStyles.stepChipRow)}>
                  {def.steps.map((s) => (
                    <span key={s.id} {...stylex.props(flowStyles.stepChip)}>
                      <strong>B{s.stepIndex + 1}:</strong> {s.name} ({formatRole(s.requiredRole)}
                      {s.minAmountVnd ? ` · từ ${formatFlowVnd(s.minAmountVnd)}` : ''})
                    </span>
                  ))}
                </div>

                {isDirector ? (
                  <HStack gap={2}>
                    <Button
                      variant="secondary"
                      size="sm"
                      label={def.isActive ? 'Tạm ngưng' : 'Kích hoạt'}
                      onClick={() => void handleToggleDefinition(def)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />}
                      label="Xóa"
                      onClick={() => void handleDeleteDefinition(def)}
                    />
                  </HStack>
                ) : null}
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Request Detail Drawer */}
      <DetailDrawer
        open={Boolean(selectedRequest)}
        onOpenChange={(open) => {
          if (!open) setSelectedRequest(null);
        }}
        title={selectedRequest ? `${selectedRequest.code} · ${selectedRequest.title}` : 'Chi tiết đơn từ'}
        subtitle={
          selectedRequest
            ? `${selectedRequest.definitionName} · Người gửi: ${selectedRequest.requesterName}`
            : undefined
        }
      >
        {selectedRequest ? (
          <div {...stylex.props(flowStyles.drawerSection)}>
            <HStack gap={2} vAlign="center">
              <Badge
                variant={statusBadgeVariant(selectedRequest.status)}
                label={FLOW_STATUS_LABELS[selectedRequest.status]}
              />
              {selectedRequest.amountVnd != null ? (
                <Badge variant="neutral" label={formatFlowVnd(selectedRequest.amountVnd)} />
              ) : null}
              {selectedRequest.dueDate ? (
                <Text type="supporting" color="secondary">
                  Hạn xử lý: {formatDateVi(selectedRequest.dueDate)}
                </Text>
              ) : null}
            </HStack>

            {selectedRequest.description ? (
              <Card padding={4}>
                <Text as="p">{selectedRequest.description}</Text>
              </Card>
            ) : null}

            <VStack gap={2}>
              <Heading level={3}>Tiến trình phê duyệt</Heading>
              <ol {...stylex.props(flowStyles.stepList)}>
                {selectedRequest.steps.map((step) => {
                  const isCurrent =
                    (selectedRequest.status === 'PENDING' ||
                      selectedRequest.status === 'IN_PROGRESS') &&
                    step.stepIndex === selectedRequest.currentStepIndex;
                  return (
                    <li
                      key={step.id}
                      {...stylex.props(flowStyles.stepItem, isCurrent && flowStyles.stepItemActive)}
                    >
                      <span {...stylex.props(flowStyles.stepNumber)}>{step.stepIndex + 1}</span>
                      <div {...stylex.props(flowStyles.stepBody)}>
                        <div {...stylex.props(flowStyles.stepHead)}>
                          <Text weight="semibold">{step.name}</Text>
                          <Badge
                            variant={stepBadgeVariant(step.status)}
                            label={FLOW_STEP_STATUS_LABELS[step.status]}
                          />
                        </div>
                        <Text type="supporting" color="secondary">
                          Vai trò duyệt: {formatRole(step.requiredRole)}
                          {step.actorName ? ` · Xử lý bởi: ${step.actorName}` : ''}
                          {step.decidedAt ? ` (${formatDateVi(step.decidedAt)})` : ''}
                        </Text>
                        {step.comment ? (
                          <Text type="supporting">Ghi chú: {step.comment}</Text>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </VStack>

            {selectedRequest.canAct || selectedRequest.canCancel ? (
              <Card padding={4}>
                <VStack gap={3}>
                  <TextArea
                    label="Ghi chú phê duyệt / lý do"
                    value={decisionComment}
                    onChange={setDecisionComment}
                    placeholder="Nhập ghi chú phản hồi (không bắt buộc khi duyệt)..."
                    width="100%"
                  />
                  <div {...stylex.props(flowStyles.actionRow)}>
                    {selectedRequest.canAct ? (
                      <>
                        <Button
                          variant="primary"
                          size="sm"
                          icon={<Check size={15} strokeWidth={1.7} aria-hidden="true" />}
                          label="Phê duyệt"
                          isLoading={deciding}
                          onClick={() => void handleDecision(selectedRequest.id, 'APPROVE')}
                        />
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<XCircle size={15} strokeWidth={1.7} aria-hidden="true" />}
                          label="Từ chối"
                          isDisabled={deciding}
                          onClick={() => void handleDecision(selectedRequest.id, 'REJECT')}
                        />
                      </>
                    ) : null}
                    {selectedRequest.canCancel ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        label="Hủy đơn"
                        isDisabled={deciding}
                        onClick={() => void handleDecision(selectedRequest.id, 'CANCEL')}
                      />
                    ) : null}
                  </div>
                </VStack>
              </Card>
            ) : null}
          </div>
        ) : null}
      </DetailDrawer>

      {/* Create Request Dialog */}
      <Dialog isOpen={createOpen} onOpenChange={setCreateOpen} aria-label="Gửi đơn từ mới">
        <form onSubmit={handleCreateRequest}>
          <Layout>
            <DialogHeader title="Gửi đơn từ mới" />
            <LayoutContent>
              <VStack gap={4}>
                <Selector
                  label="Loại quy trình / biểu mẫu"
                  width="100%"
                  value={reqDefinitionId}
                  onChange={(val) => {
                    if (val) setReqDefinitionId(val);
                  }}
                  options={definitionOptions}
                />
                <TextInput
                  label="Tiêu đề đơn từ"
                  isRequired
                  width="100%"
                  value={reqTitle}
                  onChange={setReqTitle}
                  placeholder="VD: Thanh toán chi phí công tác Hà Nội tháng 12"
                />
                <div {...stylex.props(flowStyles.formGrid)}>
                  <TextInput
                    label="Số tiền đề nghị (VND, nếu có)"
                    width="100%"
                    value={reqAmount}
                    onChange={setReqAmount}
                    placeholder="VD: 12000000"
                  />
                  <TextInput
                    label="Ngày cần hoàn tất (YYYY-MM-DD)"
                    width="100%"
                    value={reqDueDate}
                    onChange={setReqDueDate}
                    placeholder="2026-12-31"
                  />
                </div>
                <TextArea
                  label="Nội dung chi tiết"
                  width="100%"
                  value={reqDescription}
                  onChange={setReqDescription}
                  placeholder="Mô tả rõ lý do, chứng từ liên quan hoặc hạng mục cần phê duyệt..."
                />
                {previewStepsForCreate.length > 0 ? (
                  <div {...stylex.props(flowStyles.previewBox)}>
                    <VStack gap={1.5}>
                      <HStack gap={1.5} vAlign="center">
                        <ShieldCheck size={14} strokeWidth={1.7} aria-hidden="true" />
                        <Text type="supporting" weight="semibold">
                          Luồng duyệt dự kiến ({previewStepsForCreate.length} bước)
                        </Text>
                      </HStack>
                      <div {...stylex.props(flowStyles.stepChipRow)}>
                        {previewStepsForCreate.map((s, i) => (
                          <span key={s.id} {...stylex.props(flowStyles.stepChip)}>
                            B{i + 1}: {s.name} ({formatRole(s.requiredRole)})
                          </span>
                        ))}
                      </div>
                    </VStack>
                  </div>
                ) : null}
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button
                  type="button"
                  variant="secondary"
                  label="Đóng"
                  onClick={() => setCreateOpen(false)}
                />
                <Button
                  type="submit"
                  variant="primary"
                  icon={<Send size={14} strokeWidth={1.7} aria-hidden="true" />}
                  label={creatingReq ? 'Đang gửi...' : 'Gửi phê duyệt'}
                  isLoading={creatingReq}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>

      {/* Create Delegation Dialog */}
      <Dialog isOpen={delegationOpen} onOpenChange={setDelegationOpen} aria-label="Tạo ủy quyền phê duyệt">
        <form onSubmit={handleCreateDelegation}>
          <Layout>
            <DialogHeader title="Tạo ủy quyền phê duyệt" />
            <LayoutContent>
              <VStack gap={4}>
                <Selector
                  label="Người nhận ủy quyền"
                  width="100%"
                  value={delToUserId}
                  onChange={(val) => {
                    if (val) setDelToUserId(val);
                  }}
                  options={userOptions}
                  placeholder="Chọn đồng nghiệp nhận ủy quyền"
                />
                <div {...stylex.props(flowStyles.formGrid)}>
                  <TextInput
                    label="Từ ngày (YYYY-MM-DD)"
                    isRequired
                    width="100%"
                    value={delStart}
                    onChange={setDelStart}
                    placeholder="2026-12-03"
                  />
                  <TextInput
                    label="Đến ngày (YYYY-MM-DD)"
                    isRequired
                    width="100%"
                    value={delEnd}
                    onChange={setDelEnd}
                    placeholder="2026-12-10"
                  />
                </div>
                <TextInput
                  label="Phạm vi ủy quyền"
                  width="100%"
                  value={delScope}
                  onChange={setDelScope}
                  placeholder="QFLOW (hoặc để trống cho toàn bộ)"
                />
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button
                  type="button"
                  variant="secondary"
                  label="Hủy"
                  onClick={() => setDelegationOpen(false)}
                />
                <Button
                  type="submit"
                  variant="primary"
                  label={creatingDel ? 'Đang lưu...' : 'Lưu ủy quyền'}
                  isLoading={creatingDel}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>

      {/* Create Workflow Definition Dialog (DIRECTOR) */}
      <Dialog isOpen={defOpen} onOpenChange={setDefOpen} aria-label="Tạo quy trình phê duyệt mới">
        <form onSubmit={handleCreateDefinition}>
          <Layout>
            <DialogHeader title="Tạo quy trình phê duyệt mới" />
            <LayoutContent>
              <VStack gap={4}>
                <div {...stylex.props(flowStyles.formGrid)}>
                  <TextInput
                    label="Mã quy trình"
                    isRequired
                    width="100%"
                    value={defCode}
                    onChange={setDefCode}
                    placeholder="VD: TRAVEL_EXPENSE"
                  />
                  <Selector
                    label="Nhóm nghiệp vụ"
                    width="100%"
                    value={defCategory}
                    onChange={(val) => {
                      if (val) setDefCategory(val as FlowCategory);
                    }}
                    options={CATEGORY_OPTIONS}
                  />
                </div>
                <TextInput
                  label="Tên quy trình"
                  isRequired
                  width="100%"
                  value={defName}
                  onChange={setDefName}
                  placeholder="VD: Phê duyệt chi phí tiếp khách"
                />
                <TextArea
                  label="Mô tả ngắn"
                  width="100%"
                  value={defDesc}
                  onChange={setDefDesc}
                  placeholder="Giải thích điều kiện áp dụng và các cấp phê duyệt..."
                />
                <CheckboxInput
                  label="Cho phép người gửi tự duyệt nếu trùng vai trò"
                  value={defAllowSelf}
                  onChange={setDefAllowSelf}
                />
                <VStack gap={2}>
                  <HStack hAlign="between" vAlign="center">
                    <Text weight="semibold">Các bước phê duyệt tuần tự</Text>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={<Plus size={14} strokeWidth={1.7} aria-hidden="true" />}
                      label="Thêm bước"
                      onClick={() =>
                        setDefSteps((prev) => [
                          ...prev,
                          {
                            key: `s${Date.now()}`,
                            name: `Bước phê duyệt ${prev.length + 1}`,
                            requiredRole: 'DIRECTOR',
                            minAmountVnd: '',
                            allowDelegation: true,
                          },
                        ])
                      }
                    />
                  </HStack>
                  {defSteps.map((step, idx) => (
                    <div key={step.key} {...stylex.props(flowStyles.builderStepRow)}>
                      <TextInput
                        label={`Bước ${idx + 1} · Tên bước`}
                        size="sm"
                        width="100%"
                        value={step.name}
                        onChange={(v) =>
                          setDefSteps((prev) =>
                            prev.map((s) => (s.key === step.key ? { ...s, name: v } : s)),
                          )
                        }
                      />
                      <Selector
                        label="Vai trò duyệt"
                        size="sm"
                        width="100%"
                        value={step.requiredRole}
                        onChange={(v) => {
                          if (!v) return;
                          setDefSteps((prev) =>
                            prev.map((s) =>
                              s.key === step.key ? { ...s, requiredRole: v as Role } : s,
                            ),
                          );
                        }}
                        options={ROLE_OPTIONS}
                      />
                      <TextInput
                        label="Ngưỡng tối thiểu (VND)"
                        size="sm"
                        width="100%"
                        value={step.minAmountVnd}
                        onChange={(v) =>
                          setDefSteps((prev) =>
                            prev.map((s) => (s.key === step.key ? { ...s, minAmountVnd: v } : s)),
                          )
                        }
                        placeholder="Bỏ trống = luôn chạy"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        icon={<Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />}
                        label="Xóa bước"
                        isDisabled={defSteps.length <= 1}
                        onClick={() =>
                          setDefSteps((prev) => prev.filter((s) => s.key !== step.key))
                        }
                      />
                    </div>
                  ))}
                </VStack>
              </VStack>
            </LayoutContent>
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button
                  type="button"
                  variant="secondary"
                  label="Hủy"
                  onClick={() => setDefOpen(false)}
                />
                <Button
                  type="submit"
                  variant="primary"
                  label={creatingDef ? 'Đang tạo...' : 'Tạo quy trình'}
                  isLoading={creatingDef}
                />
              </HStack>
            </LayoutFooter>
          </Layout>
        </form>
      </Dialog>
    </section>
  );
}
