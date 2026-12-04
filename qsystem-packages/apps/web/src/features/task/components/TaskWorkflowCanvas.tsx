'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Flag,
  Folder,
  GitBranch,
  Link2,
  Maximize2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader, toast } from '../../../components/ui';
import { createTask } from '../../../lib/adapters/tasks.adapter';
import { apiFetch, ApiError } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import { addLocalDaysIso } from '../../../lib/date';
import { humanizeApiError } from '../../../lib/errors/humanize';
import {
  createTaskWorkflowDependency,
  deleteTaskWorkflowDependency,
  fetchTaskWorkflowGraph,
  type WorkflowGraphResponse,
} from '../api/task-workflow.api';
import {
  buildN8nExportJson,
  generateTaskWorkflowGraph,
  NODE_HEIGHT,
  NODE_WIDTH,
  type GeneratedWorkflowEdge,
  type GeneratedWorkflowNode,
  type WorkflowLayoutMode,
} from '../lib/task-workflow-engine';
import { workflowCanvasStyles as s } from './task-workflow.styles';

const FILTER_ALL = '__all__';

function statusBadgeVariant(status?: string): BadgeVariant {
  if (status === 'Hoàn thành') return 'success';
  if (status === 'Đang làm') return 'info';
  if (status === 'Chờ duyệt') return 'warning';
  return 'neutral';
}

interface ActionItemSummary {
  id: string;
  title: string;
  statusLabel: string;
}

function summarizeTaskActions(task: {
  status: string;
  progress?: number;
  checklistTotal?: number;
  checklistDone?: number;
  subtaskCount?: number;
  subtaskDoneCount?: number;
  checklistItems?: Array<{ id: string; title: string; isDone: boolean }>;
  subtaskItems?: Array<{ id: string; code: string; title: string; status: string }>;
}) {
  const items: ActionItemSummary[] = [
    ...(task.checklistItems ?? []).map((item) => ({
      id: `chk-${item.id}`,
      title: item.title,
      statusLabel: item.isDone ? 'Hoàn thành' : 'Cần làm',
    })),
    ...(task.subtaskItems ?? []).map((sub) => ({
      id: `sub-${sub.id}`,
      title: `${sub.code}: ${sub.title}`,
      statusLabel: sub.status,
    })),
  ];
  const totalItems = items.length > 0 ? items.length : (task.checklistTotal ?? 0) + (task.subtaskCount ?? 0);
  const doneItems =
    items.length > 0
      ? items.filter((i) => i.statusLabel === 'Hoàn thành').length
      : (task.checklistDone ?? 0) + (task.subtaskDoneCount ?? 0);
  const fallbackPct =
    task.status === 'Hoàn thành' ? 100 : task.status === 'Chờ duyệt' ? 80 : task.status === 'Đang làm' ? 50 : 0;
  const progressPct =
    typeof task.progress === 'number'
      ? task.progress
      : totalItems > 0
        ? Math.round((doneItems / totalItems) * 100)
        : fallbackPct;
  return { items, totalItems, doneItems, progressPct };
}

function errMsg(err: unknown): string {
  if (err instanceof ApiError) return err.message || humanizeApiError(err.code, err.status);
  return 'Không thể xử lý thao tác trên sơ đồ workflow.';
}

function computeBezierPath(sx: number, sy: number, tx: number, ty: number): string {
  const dx = Math.max(48, Math.abs(tx - sx) * 0.45);
  return `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`;
}

function formatDueShort(raw?: string | null): string {
  if (!raw) return 'Không hạn';
  const ymd = raw.trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    const [, mm, dd] = ymd.split('-');
    return `${dd}/${mm}`;
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return 'Không hạn';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export interface TaskWorkflowCanvasProps {
  projectId?: string;
  embedded?: boolean;
  onWorkflowChanged?: () => void;
}

export function TaskWorkflowCanvas({
  projectId,
  embedded = false,
  onWorkflowChanged,
}: TaskWorkflowCanvasProps = {}) {
  const { me } = useSession();
  const [data, setData] = React.useState<WorkflowGraphResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [mode, setMode] = React.useState<WorkflowLayoutMode>('auto');
  const [projectFilter, setProjectFilter] = React.useState(projectId ?? FILTER_ALL);
  const [deptFilter, setDeptFilter] = React.useState(FILTER_ALL);

  // Add flow modal state
  const [addingFlow, setAddingFlow] = React.useState(false);
  const [flowAddKind, setFlowAddKind] = React.useState<'task' | 'subtask' | 'sub_item' | 'condition'>('task');
  const [flowBranchMode, setFlowBranchMode] = React.useState<'parallel' | 'sequential'>('parallel');
  const [flowParentTaskId, setFlowParentTaskId] = React.useState('__none__');
  const [flowStepsText, setFlowStepsText] = React.useState('');
  const [flowProjectId, setFlowProjectId] = React.useState(projectId ?? FILTER_ALL);
  const [flowAssigneeId, setFlowAssigneeId] = React.useState('');
  const [flowDueDate, setFlowDueDate] = React.useState(() => addLocalDaysIso(3));
  const [flowAfterTaskId, setFlowAfterTaskId] = React.useState('__none__');
  const [orgUsers, setOrgUsers] = React.useState<Array<{ id: string; name: string }>>([]);
  const [savingFlow, setSavingFlow] = React.useState(false);

  const effectiveProjectId = projectId ?? (projectFilter !== FILTER_ALL ? projectFilter : undefined);

  // Interactive canvas state
  const [zoom, setZoom] = React.useState(1);
  const [pan, setPan] = React.useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = React.useState(false);
  const panOriginRef = React.useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);

  const [nodePositions, setNodePositions] = React.useState<Record<string, { x: number; y: number }>>({});
  const dragRef = React.useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  // Selection & edge-connecting
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = React.useState<string | null>(null);
  const [connectFromTaskId, setConnectFromTaskId] = React.useState<string | null>(null);
  const [busyAction, setBusyAction] = React.useState(false);

  const panelId = React.useId();

  const loadGraph = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchTaskWorkflowGraph({
        projectId: effectiveProjectId,
        departmentId: deptFilter !== FILTER_ALL ? deptFilter : undefined,
      });
      setData(res);
    } catch (err) {
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, [effectiveProjectId, deptFilter]);

  React.useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  React.useEffect(() => {
    if (!addingFlow) return;
    let active = true;
    if (!flowAssigneeId && me?.id) {
      setFlowAssigneeId(me.id);
    }
    apiFetch<Array<{ id: string; name: string }>>('/api/org/users')
      .then((users) => {
        if (!active) return;
        setOrgUsers(users);
        if (!flowAssigneeId && users.length > 0) {
          setFlowAssigneeId(me?.id ?? users[0]!.id);
        }
      })
      .catch(() => {
        if (!active) return;
        if (me) setOrgUsers([{ id: me.id, name: me.name }]);
      });
    return () => {
      active = false;
    };
  }, [addingFlow, effectiveProjectId, flowAssigneeId, me]);

  // Cancel connect mode on Escape
  React.useEffect(() => {
    if (!connectFromTaskId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConnectFromTaskId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connectFromTaskId]);

  const graph = React.useMemo(
    () => generateTaskWorkflowGraph(data?.tasks ?? [], data?.dependencies ?? [], mode),
    [data, mode],
  );

  // Reset custom dragged node positions when mode or filters change
  React.useEffect(() => {
    setNodePositions({});
  }, [mode, projectFilter, deptFilter, data?.generatedAt]);

  const resolvedNodes = React.useMemo<GeneratedWorkflowNode[]>(() => {
    return graph.nodes.map((node) => {
      const custom = nodePositions[node.id];
      return custom ? { ...node, x: custom.x, y: custom.y } : node;
    });
  }, [graph.nodes, nodePositions]);

  const nodeMap = React.useMemo(
    () => new Map(resolvedNodes.map((n) => [n.id, n])),
    [resolvedNodes],
  );

  const selectedEdge = selectedEdgeId ? graph.edges.find((e) => e.id === selectedEdgeId) ?? null : null;
  const connectFromNode = connectFromTaskId ? nodeMap.get(connectFromTaskId) ?? null : null;

  const showInspector = Boolean(selectedEdge);

  // Canvas background pan
  function handleCanvasPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setIsPanning(true);
    panOriginRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }

  function handleCanvasPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (dragRef.current) {
      const dx = (e.clientX - dragRef.current.startClientX) / zoom;
      const dy = (e.clientY - dragRef.current.startClientY) / zoom;
      const nextX = Math.max(16, Math.round(dragRef.current.origX + dx));
      const nextY = Math.max(16, Math.round(dragRef.current.origY + dy));
      const id = dragRef.current.nodeId;
      setNodePositions((prev) => ({ ...prev, [id]: { x: nextX, y: nextY } }));
      return;
    }
    if (panOriginRef.current) {
      setPan({
        x: panOriginRef.current.panX + (e.clientX - panOriginRef.current.startX),
        y: panOriginRef.current.panY + (e.clientY - panOriginRef.current.startY),
      });
    }
  }

  function handleCanvasPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (dragRef.current) {
      dragRef.current = null;
    }
    if (panOriginRef.current) {
      panOriginRef.current = null;
      setIsPanning(false);
    }
    if (
      typeof e.currentTarget.hasPointerCapture === 'function' &&
      e.currentTarget.hasPointerCapture(e.pointerId)
    ) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  function handleNodePointerDown(e: React.PointerEvent<HTMLDivElement>, node: GeneratedWorkflowNode) {
    e.stopPropagation();
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    dragRef.current = {
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: node.x,
      origY: node.y,
    };
  }

  async function handleConnectNodes(fromTaskId: string, toTaskId: string) {
    if (fromTaskId === toTaskId) {
      toast.error('Không thể nối công việc với chính nó.');
      setConnectFromTaskId(null);
      return;
    }
    setBusyAction(true);
    try {
      await createTaskWorkflowDependency(toTaskId, fromTaskId);
      setConnectFromTaskId(null);
      setSelectedEdgeId(null);
      toast.success('Đã lưu liên kết phụ thuộc trực tiếp vào sơ đồ QTask.');
      await loadGraph();
      onWorkflowChanged?.();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteDependency(fromTaskId: string, toTaskId: string) {
    setBusyAction(true);
    try {
      await deleteTaskWorkflowDependency(toTaskId, fromTaskId);
      setSelectedEdgeId(null);
      toast.success('Đã gỡ liên kết phụ thuộc.');
      await loadGraph();
      onWorkflowChanged?.();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  function openAddFlowModal(opts?: {
    kind?: 'task' | 'subtask' | 'sub_item' | 'condition';
    parentTaskId?: string;
    projId?: string;
  }) {
    const nextKind = opts?.kind ?? 'task';
    setFlowAddKind(nextKind);
    setFlowBranchMode(nextKind === 'task' ? 'sequential' : 'parallel');
    setFlowParentTaskId(opts?.parentTaskId ?? '__none__');
    setFlowProjectId(opts?.projId ?? effectiveProjectId ?? FILTER_ALL);
    setFlowAfterTaskId('__none__');
    setAddingFlow(true);
  }

  async function handleCreateFlow(event: React.FormEvent) {
    event.preventDefault();
    const stepTitles = flowStepsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (stepTitles.length === 0) {
      toast.error('Nhập ít nhất một tên bước để thêm vào workflow.');
      return;
    }
    const assignee = orgUsers.find((u) => u.id === flowAssigneeId) ?? (me ? { id: me.id, name: me.name } : null);
    if (!assignee) {
      toast.error('Vui lòng chọn người phụ trách.');
      return;
    }

    const parentTask =
      flowParentTaskId !== '__none__'
        ? (data?.tasks.find((t) => t.id === flowParentTaskId) ?? null)
        : null;
    if (flowAddKind !== 'task' && !parentTask) {
      toast.error('Vui lòng chọn công việc hoặc công việc con cha.');
      return;
    }

    const targetProjectId =
      parentTask?.projectId ?? projectId ?? (flowProjectId !== FILTER_ALL ? flowProjectId : undefined);
    setSavingFlow(true);
    try {
      let prevTaskId = flowAddKind === 'task' && flowAfterTaskId !== '__none__' ? flowAfterTaskId : null;
      for (const rawTitle of stepTitles) {
        const finalTitle =
          flowAddKind === 'condition' && !rawTitle.startsWith('[Điều kiện]')
            ? `[Điều kiện] ${rawTitle}`
            : rawTitle;
        const created = await createTask({
          title: finalTitle,
          assigneeId: assignee.id,
          assigneeName: assignee.name,
          dueDate: flowDueDate || addLocalDaysIso(3),
          status: 'Cần làm',
          ...(targetProjectId ? { projectId: targetProjectId } : {}),
          ...(parentTask ? { parentTaskId: parentTask.id } : {}),
        });
        if (flowAddKind === 'condition' && parentTask) {
          // Link dependency so parentTask tracks blockedByCount until condition branch completes
          await createTaskWorkflowDependency(parentTask.id, created.id);
        } else if (flowBranchMode === 'sequential' && prevTaskId) {
          await createTaskWorkflowDependency(created.id, prevTaskId);
        }
        prevTaskId = created.id;
      }
      const successMessage =
        flowAddKind === 'condition'
          ? `Đã thêm ${stepTitles.length} nhánh điều kiện để hoàn thành "${parentTask?.title}".`
          : flowAddKind === 'subtask' || flowAddKind === 'sub_item'
            ? `Đã thêm ${stepTitles.length} công việc con vào "${parentTask?.title}".`
            : targetProjectId
              ? `Đã thêm ${stepTitles.length} công việc vào workflow và cập nhật dự án.`
              : `Đã thêm ${stepTitles.length} công việc vào workflow.`;
      toast.success(successMessage);
      setAddingFlow(false);
      setFlowStepsText('');
      setFlowAfterTaskId('__none__');
      await loadGraph();
      onWorkflowChanged?.();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingFlow(false);
    }
  }

  function handleExportN8nJson() {
    const payload = buildN8nExportJson(
      { ...graph, nodes: resolvedNodes },
      projectFilter !== FILTER_ALL
        ? `QTask Workflow - ${data?.projects.find((p) => p.id === projectFilter)?.name ?? 'Dự án'}`
        : 'QTask Auto-Generated Workflow',
    );
    const jsonText = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qtask-n8n-workflow-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Đã xuất file JSON chuẩn n8n (.json) từ các công việc QTask.');
  }

  function handleResetLayout() {
    setNodePositions({});
    setPan({ x: 0, y: 0 });
    setZoom(1);
    toast.info('Đã tự động sắp xếp lại sơ đồ workflow.');
  }

  function edgeStrokeColor(edge: GeneratedWorkflowEdge): string {
    if (selectedEdgeId === edge.id) return 'var(--color-text-primary)';
    if (edge.kind === 'dependency' || edge.kind === 'subtask') {
      return 'var(--color-text-primary)';
    }
    return 'var(--color-text-secondary)';
  }

  const projectOptions = React.useMemo(
    () => [
      { value: FILTER_ALL, label: 'Tất cả dự án' },
      ...(data?.projects ?? []).map((p) => ({ value: p.id, label: p.name })),
    ],
    [data?.projects],
  );

  const deptOptions = React.useMemo(
    () => [
      { value: FILTER_ALL, label: 'Tất cả phòng ban' },
      ...(data?.departments ?? []).map((d) => ({ value: d.id, label: d.name })),
    ],
    [data?.departments],
  );

  const afterTaskOptions = React.useMemo(
    () => [
      { value: '__none__', label: 'Không nối (bắt đầu độc lập)' },
      ...(data?.tasks ?? []).map((t) => ({ value: t.id, label: `${t.code} · ${t.title}` })),
    ],
    [data?.tasks],
  );

  const parentTaskOptions = React.useMemo(
    () => [
      { value: '__none__', label: 'Chọn công việc / công việc con cha' },
      ...(data?.tasks ?? []).map((t) => ({
        value: t.id,
        label: `${t.parentTaskId ? '↳ ' : ''}${t.code} · ${t.title}`,
      })),
    ],
    [data?.tasks],
  );

  const userOptions = React.useMemo(() => {
    const list = orgUsers.length > 0 ? orgUsers : me ? [{ id: me.id, name: me.name }] : [];
    return list.map((u) => ({ value: u.id, label: u.name }));
  }, [orgUsers, me]);

  const projectBreakdowns = React.useMemo(() => {
    const groups = new Map<string, NonNullable<WorkflowGraphResponse['tasks']>[number][]>();
    for (const task of data?.tasks ?? []) {
      const label = task.projectName?.trim() || task.departmentName?.trim() || 'Chưa gắn dự án';
      const list = groups.get(label) ?? [];
      list.push(task);
      groups.set(label, list);
    }
    return Array.from(groups.entries()).map(([projectName, tasks]) => {
      const summaries = tasks.map((task) => ({ task, summary: summarizeTaskActions(task) }));
      const totalTasks = tasks.length;
      const doneTasks = tasks.filter((t) => t.status === 'Hoàn thành').length;
      const totalActionItems = summaries.reduce((acc, row) => acc + row.summary.totalItems, 0);
      const doneActionItems = summaries.reduce((acc, row) => acc + row.summary.doneItems, 0);
      const progressPct =
        totalTasks > 0
          ? Math.round(summaries.reduce((acc, row) => acc + row.summary.progressPct, 0) / totalTasks)
          : 0;
      return {
        projectName,
        totalTasks,
        doneTasks,
        totalActionItems,
        doneActionItems,
        progressPct,
        rows: summaries,
      };
    });
  }, [data?.tasks]);

  return (
    <section {...stylex.props(s.page)} aria-label="Sơ đồ Workflow tự sinh kiểu n8n cho QTask">
      {!embedded ? (
        <PageHeader
          title="Workflow Công việc (n8n)"
          subtitle="Tự động sinh sơ đồ luồng thực thi từ danh sách công việc, phụ thuộc và dự án hiện có trên QTask. Hỗ trợ kéo-thả, nối dây phụ thuộc trực tiếp, thêm flow vào dự án và xuất JSON chuẩn n8n."
          actions={
            <HStack gap={2} wrap="wrap">
              <Link href="/">
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<ArrowLeft size={14} strokeWidth={1.7} aria-hidden="true" />}
                  label="Danh sách công việc"
                />
              </Link>
              <Button
                variant="primary"
                size="sm"
                icon={<Plus size={14} strokeWidth={1.7} aria-hidden="true" />}
                label="Thêm flow"
                isDisabled={loading}
                onClick={() => openAddFlowModal()}
              />
              <Button
                variant="secondary"
                size="sm"
                icon={<Download size={14} strokeWidth={1.7} aria-hidden="true" />}
                label="Xuất JSON n8n"
                isDisabled={loading}
                onClick={handleExportN8nJson}
              />
            </HStack>
          }
        />
      ) : null}

      <KpiGrid
        ariaLabel="Tổng quan sơ đồ workflow QTask"
        items={[
          {
            id: 'wf-nodes',
            label: 'Nút công việc',
            value: String(graph.stats.taskCount),
            note: `${graph.stats.doneCount} đã hoàn thành`,
            icon: <GitBranch size={16} strokeWidth={1.6} aria-hidden="true" />,
          },
          {
            id: 'wf-edges',
            label: 'Liên kết luồng',
            value: String(graph.stats.explicitEdgeCount + graph.stats.suggestedEdgeCount),
            note: `${graph.stats.explicitEdgeCount} phụ thuộc thật · ${graph.stats.suggestedEdgeCount} tự động đề xuất`,
            icon: <Link2 size={16} strokeWidth={1.6} aria-hidden="true" />,
          },
          {
            id: 'wf-blocked',
            label: 'Nút đang bị chặn',
            value: String(graph.stats.blockedCount),
            note: 'Chờ công việc tiên quyết hoàn tất',
            tone: graph.stats.blockedCount > 0 ? 'warning' : 'neutral',
            icon: <ShieldCheck size={16} strokeWidth={1.6} aria-hidden="true" />,
          },
          {
            id: 'wf-overdue',
            label: 'Cảnh báo quá hạn',
            value: String(graph.stats.overdueCount),
            note: 'Nút thắt cần ưu tiên xử lý',
            tone: graph.stats.overdueCount > 0 ? 'error' : 'success',
            icon: <AlertTriangle size={16} strokeWidth={1.6} aria-hidden="true" />,
          },
        ]}
      />

      <Card padding={0} xstyle={s.toolbarCard}>
        <div {...stylex.props(s.toolbarRow)}>
          <TabList
            value={mode}
            onChange={(v) => setMode(v as WorkflowLayoutMode)}
            size="sm"
            role="tablist"
            aria-label="Chế độ hiển thị workflow"
          >
            <Tab value="auto" label="Luồng dự án" panelId={panelId} />
          </TabList>

          <div {...stylex.props(s.filterGroup)}>
            {!projectId ? (
              <div {...stylex.props(s.filterSelect)}>
                <Selector
                  label="Lọc theo dự án"
                  isLabelHidden
                  size="sm"
                  width="100%"
                  value={projectFilter}
                  options={projectOptions}
                  onChange={(v) => setProjectFilter(String(v))}
                />
              </div>
            ) : null}
            <div {...stylex.props(s.filterSelect)}>
              <Selector
                label="Lọc theo phòng ban"
                isLabelHidden
                size="sm"
                width="100%"
                value={deptFilter}
                options={deptOptions}
                onChange={(v) => setDeptFilter(String(v))}
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} strokeWidth={1.6} aria-hidden="true" />}
              label="Tự sắp xếp"
              onClick={handleResetLayout}
            />
            {embedded ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Download size={14} strokeWidth={1.7} aria-hidden="true" />}
                  label="Xuất JSON n8n"
                  isDisabled={loading}
                  onClick={handleExportN8nJson}
                />
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus size={14} strokeWidth={1.7} aria-hidden="true" />}
                  label="Thêm flow"
                  isDisabled={loading}
                  onClick={() => openAddFlowModal()}
                />
              </>
            ) : null}
          </div>
        </div>

        {connectFromNode ? (
          <div {...stylex.props(s.connectBanner)} role="status">
            <Text type="supporting">
              Đang nối phụ thuộc từ <strong>{connectFromNode.task?.code ?? connectFromNode.title}</strong> → bấm vào cổng đầu vào bên trái của công việc đích để lưu (hoặc nhấn Esc để hủy).
            </Text>
            <Button variant="ghost" size="sm" label="Hủy nối" onClick={() => setConnectFromTaskId(null)} />
          </div>
        ) : null}
      </Card>

      {loadError ? (
        <ErrorState title="Không tải được sơ đồ Workflow QTask" description={loadError} onRetry={() => void loadGraph()} />
      ) : loading ? (
        <LoadingSkeleton rows={6} label="Đang tự sinh sơ đồ workflow từ công việc QTask" />
      ) : graph.stats.taskCount === 0 ? (
        <Card padding={6}>
          <VStack gap={3} hAlign="center">
            <EmptyState
              inline
              icon={<GitBranch size={22} strokeWidth={1.6} aria-hidden="true" />}
              title="Chưa có công việc để sinh sơ đồ workflow"
              description="Hãy thêm bước/flow mới ngay tại đây hoặc tạo công việc trong QTask để hệ thống tự động dựng sơ đồ luồng kiểu n8n."
            />
            <Button
              variant="primary"
              size="sm"
              icon={<Plus size={14} strokeWidth={1.7} aria-hidden="true" />}
              label="Thêm flow vào workflow"
              onClick={() => openAddFlowModal()}
            />
          </VStack>
        </Card>
      ) : (
        <div
          id={panelId}
          role="tabpanel"
          {...stylex.props(showInspector ? s.workspaceSplitWithInspector : s.workspaceSplit)}
        >
          {/* Interactive n8n-style Dot-Grid Canvas */}
          <div
            {...stylex.props(s.canvasShell, isPanning && s.canvasShellPanning)}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            aria-label="Không gian sơ đồ workflow tương tác"
          >
            <div
              {...stylex.props(s.canvasViewport)}
              style={{
                width: `${Math.max(graph.width, 960)}px`,
                height: `${Math.max(graph.height, 560)}px`,
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              {/* SVG Bezier Wires */}
              <svg
                {...stylex.props(s.svgLayer)}
                width={Math.max(graph.width, 960)}
                height={Math.max(graph.height, 560)}
              >
                <defs>
                  <marker
                    id="qtask-wf-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="currentColor" />
                  </marker>
                </defs>
                {graph.edges.map((edge) => {
                  const src = nodeMap.get(edge.sourceId);
                  const tgt = nodeMap.get(edge.targetId);
                  if (!src || !tgt) return null;
                  const sx = src.x + NODE_WIDTH + 6;
                  const sy = src.y + NODE_HEIGHT / 2;
                  const tx = tgt.x - 8;
                  const ty = tgt.y + NODE_HEIGHT / 2;
                  const d = computeBezierPath(sx, sy, tx, ty);
                  const isSuggested = edge.kind === 'suggested';
                  const isSystem = edge.kind === 'system';
                  const strokeColor = edgeStrokeColor(edge);

                  return (
                    <g key={edge.id} style={{ color: strokeColor }}>
                      <path
                        d={d}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={selectedEdgeId === edge.id ? 2.5 : isSystem ? 1.4 : 1.85}
                        strokeDasharray={isSuggested ? '6 5' : undefined}
                        markerEnd="url(#qtask-wf-arrow)"
                        opacity={isSystem ? 0.55 : 0.92}
                      />
                      {edge.kind !== 'system' ? (
                        <path
                          d={d}
                          {...stylex.props(s.edgeHitPath)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEdgeId(edge.id);
                            setSelectedNodeId(null);
                          }}
                        />
                      ) : null}
                    </g>
                  );
                })}
              </svg>

              {/* Draggable n8n Node Cards */}
              {resolvedNodes.map((node) => {
                const isSelected = selectedNodeId === node.id;
                const task = node.task;

                return (
                  <div
                    key={node.id}
                    data-testid={`workflow-node-${node.id}`}
                    {...stylex.props(
                      s.nodeCard,
                      node.kind === 'project' && s.nodeCardProject,
                      node.kind === 'subtask' && s.nodeCardSubtask,
                      node.isCondition && s.nodeCardCondition,
                      node.kind === 'trigger' && s.nodeCardTrigger,
                      node.kind === 'output' && s.nodeCardOutput,
                      isSelected && s.nodeCardSelected,
                    )}
                    style={{ left: `${node.x}px`, top: `${node.y}px` }}
                    onPointerDown={(e) => handleNodePointerDown(e, node)}
                  >
                    {/* Input Port (left) */}
                    {node.kind !== 'trigger' && node.kind !== 'project' ? (
                      <button
                        type="button"
                        aria-label={`Cổng đầu vào của ${node.title}`}
                        title={
                          connectFromTaskId && task
                            ? 'Bấm để hoàn tất nối phụ thuộc vào công việc này'
                            : 'Cổng đầu vào'
                        }
                        {...stylex.props(
                          s.portButton,
                          s.portInput,
                          Boolean(connectFromTaskId && task && connectFromTaskId !== task.id) && s.portActive,
                        )}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (connectFromTaskId && task) {
                            void handleConnectNodes(connectFromTaskId, task.id);
                          }
                        }}
                      />
                    ) : null}

                    {/* Output Port (right) */}
                    {node.kind !== 'output' && (node.kind !== 'subtask' || Boolean(task)) ? (
                      <button
                        type="button"
                        aria-label={`Cổng đầu ra của ${node.title}`}
                        title={task ? 'Bấm để kéo nối phụ thuộc sang công việc khác' : 'Nhánh dự án'}
                        {...stylex.props(
                          s.portButton,
                          s.portOutput,
                          Boolean(task && connectFromTaskId === task.id) && s.portActive,
                        )}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (task) {
                            setConnectFromTaskId((cur) => (cur === task.id ? null : task.id));
                          }
                        }}
                      />
                    ) : null}

                    {/* Header row */}
                    <div {...stylex.props(s.nodeHeader)}>
                      <HStack gap={1.5} vAlign="center">
                        {node.kind === 'project' ? (
                          <Folder size={14} strokeWidth={1.8} aria-hidden="true" />
                        ) : node.kind === 'trigger' ? (
                          <Zap size={14} strokeWidth={1.8} aria-hidden="true" />
                        ) : node.kind === 'output' ? (
                          <CheckCircle2 size={14} strokeWidth={1.8} aria-hidden="true" />
                        ) : node.kind === 'approval' ? (
                          <ShieldCheck size={14} strokeWidth={1.8} aria-hidden="true" />
                        ) : (
                          <GitBranch size={13} strokeWidth={1.8} aria-hidden="true" />
                        )}
                        <span {...stylex.props(s.nodeCode)}>
                          {task
                            ? task.code
                            : node.kind === 'project'
                              ? 'DỰ ÁN'
                              : node.kind === 'subtask'
                                ? 'CÔNG VIỆC CON'
                                : node.kind === 'trigger'
                                  ? 'TRIGGER'
                                  : 'OUTPUT'}
                        </span>
                      </HStack>

                      <HStack gap={1} vAlign="center">
                        {node.isCondition ? (
                          <Badge variant="warning" label="Điều kiện" />
                        ) : null}
                        {task ? (
                          <Badge variant={statusBadgeVariant(task.status)} label={task.status} />
                        ) : node.kind === 'project' ? (
                          <Badge
                            variant={(node.projectProgress ?? 0) === 100 ? 'success' : 'info'}
                            label={`${node.projectDoneCount ?? 0}/${node.projectTaskCount ?? 0} việc`}
                          />
                        ) : node.actionStatus ? (
                          <Badge variant={statusBadgeVariant(node.actionStatus)} label={node.actionStatus} />
                        ) : null}
                        {node.kind === 'project' || task ? (
                          <span onPointerDown={(e) => e.stopPropagation()}>
                            <IconButton
                              size="sm"
                              variant="ghost"
                              label={
                                node.kind === 'project'
                                  ? `Thêm công việc vào ${node.title}`
                                  : node.kind === 'subtask'
                                    ? `Thêm nhánh con hoặc điều kiện cho ${node.title}`
                                    : `Thêm công việc con cho ${node.title}`
                              }
                              icon={<Plus size={13} strokeWidth={1.9} aria-hidden="true" />}
                              onClick={() => {
                                if (node.kind === 'project') {
                                  const projMatch = data?.projects.find((p) => p.name === node.title);
                                  openAddFlowModal({ kind: 'task', projId: projMatch?.id });
                                } else if (task) {
                                  openAddFlowModal({
                                    kind: node.kind === 'subtask' ? 'condition' : 'subtask',
                                    parentTaskId: task.id,
                                    projId: task.projectId ?? undefined,
                                  });
                                }
                              }}
                            />
                          </span>
                        ) : null}
                      </HStack>
                    </div>

                    {/* Node Title */}
                    <div {...stylex.props(s.nodeTitle)}>{node.title}</div>

                    {node.kind === 'project' ? (
                      <div {...stylex.props(s.nodeProgressRow)}>
                        <HStack gap={1.5} hAlign="between" vAlign="center">
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            Tiến độ dự án
                          </Text>
                          <Text type="supporting" weight="medium" hasTabularNumbers>
                            {node.projectProgress ?? 0}%
                          </Text>
                        </HStack>
                        <ProgressBar
                          label={`Tiến độ ${node.title}`}
                          isLabelHidden
                          value={node.projectProgress ?? 0}
                          max={100}
                        />
                      </div>
                    ) : null}

                    {task ? (() => {
                      const taskSummary = summarizeTaskActions(task);
                      return (
                        <div {...stylex.props(s.nodeProgressRow)}>
                          <HStack gap={1.5} hAlign="between" vAlign="center">
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {taskSummary.totalItems > 0
                                ? `Việc cần làm: ${taskSummary.doneItems}/${taskSummary.totalItems}`
                                : 'Tiến độ công việc'}
                            </Text>
                            <Text type="supporting" weight="medium" hasTabularNumbers>
                              {taskSummary.progressPct}%
                            </Text>
                          </HStack>
                          <ProgressBar
                            label={`Tiến độ ${task.title}`}
                            isLabelHidden
                            value={taskSummary.progressPct}
                            max={100}
                          />
                        </div>
                      );
                    })() : null}

                    {/* Footer meta row */}
                    <div {...stylex.props(s.nodeMetaRow)}>
                      <span {...stylex.props(s.nodeMetaTrunc)}>
                        {task ? task.assigneeName : node.subtitle}
                      </span>
                      {task ? (
                        <HStack gap={1.5} vAlign="center">
                          {task.isOverdue && task.status !== 'Hoàn thành' ? (
                            <AlertTriangle size={12} strokeWidth={1.9} aria-label="Quá hạn" />
                          ) : null}
                          {task.priority === 'Ưu tiên cao' ? (
                            <Flag size={12} strokeWidth={1.8} aria-label="Ưu tiên cao" />
                          ) : null}
                          <span>{formatDueShort(task.dueDate)}</span>
                        </HStack>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom-left Zoom controls */}
            <div {...stylex.props(s.floatingControls)} onPointerDown={(e) => e.stopPropagation()}>
              <IconButton
                size="sm"
                variant="ghost"
                label="Thu nhỏ sơ đồ"
                icon={<ZoomOut size={14} strokeWidth={1.7} aria-hidden="true" />}
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
              />
              <Text type="supporting">{Math.round(zoom * 100)}%</Text>
              <IconButton
                size="sm"
                variant="ghost"
                label="Phóng to sơ đồ"
                icon={<ZoomIn size={14} strokeWidth={1.7} aria-hidden="true" />}
                onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))}
              />
              <IconButton
                size="sm"
                variant="ghost"
                label="Đặt lại khung nhìn"
                icon={<Maximize2 size={14} strokeWidth={1.7} aria-hidden="true" />}
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
              />
            </div>

            {/* Bottom-right Legend */}
            <div {...stylex.props(s.floatingLegend)} onPointerDown={(e) => e.stopPropagation()}>
              <span>
                <span {...stylex.props(s.legendSwatchSolid)} />
                Phụ thuộc thật
              </span>
              <span>
                <span {...stylex.props(s.legendSwatchDashed)} />
                Tự sinh đề xuất
              </span>
            </div>
          </div>

          {/* Right Inspector Drawer */}
          {showInspector && selectedEdge ? (
            <Card padding={0} xstyle={s.inspectorCard}>
              <div {...stylex.props(s.inspectorHeader)}>
                <Text weight="semibold">Chi tiết liên kết</Text>
                <IconButton
                  size="sm"
                  variant="ghost"
                  label="Đóng bảng chi tiết"
                  icon={<X size={15} strokeWidth={1.7} aria-hidden="true" />}
                  onClick={() => {
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                  }}
                />
              </div>

              <div {...stylex.props(s.inspectorBody)}>
                <VStack gap={3}>
                  <VStack gap={1}>
                    <Badge
                      variant={selectedEdge.kind === 'dependency' ? 'info' : 'neutral'}
                      label={
                        selectedEdge.kind === 'dependency'
                          ? 'Phụ thuộc thật (PostgreSQL)'
                          : selectedEdge.kind === 'subtask'
                            ? 'Quan hệ Cha – Con'
                            : 'Liên kết tự sinh đề xuất'
                      }
                    />
                    <Text type="supporting" color="secondary">
                      Từ: <strong>{nodeMap.get(selectedEdge.sourceId)?.title}</strong>
                    </Text>
                    <Text type="supporting" color="secondary">
                      Đến: <strong>{nodeMap.get(selectedEdge.targetId)?.title}</strong>
                    </Text>
                  </VStack>

                  {selectedEdge.kind === 'suggested' ? (
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<Link2 size={14} strokeWidth={1.7} aria-hidden="true" />}
                      label="Chốt thành phụ thuộc thật"
                      isLoading={busyAction}
                      onClick={() => void handleConnectNodes(selectedEdge.sourceId, selectedEdge.targetId)}
                    />
                  ) : selectedEdge.kind === 'dependency' ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Trash2 size={14} strokeWidth={1.7} aria-hidden="true" />}
                      label="Gỡ liên kết phụ thuộc"
                      isLoading={busyAction}
                      onClick={() => void handleDeleteDependency(selectedEdge.sourceId, selectedEdge.targetId)}
                    />
                  ) : null}
                </VStack>
              </div>
            </Card>
          ) : null}
        </div>
      )}

      {!loading && !loadError && projectBreakdowns.length > 0 ? (
        <Card padding={0}>
          <div {...stylex.props(s.projectTreeSection)}>
            <VStack gap={1}>
              <Heading level={3}>Cơ cấu &amp; Tiến độ Dự án → Công việc → Việc cần làm</Heading>
              <Text type="supporting" color="secondary">
                Theo dõi mỗi dự án được chia thành bao nhiêu công việc, các việc cần làm cụ thể bên trong và tiến độ hoàn thành từng đầu việc.
              </Text>
            </VStack>

            {projectBreakdowns.map((group, idx) => (
              <div
                key={group.projectName}
                {...stylex.props(s.projectGroupBlock, idx === 0 && s.projectGroupFirst)}
              >
                <HStack gap={3} wrap="wrap" hAlign="between" vAlign="center">
                  <VStack gap={0.5}>
                    <Heading level={4}>{group.projectName}</Heading>
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      Chia thành {group.totalTasks} công việc ({group.doneTasks}/{group.totalTasks} hoàn thành)
                      {group.totalActionItems > 0
                        ? ` · ${group.doneActionItems}/${group.totalActionItems} việc cần làm đã xong`
                        : ''}
                    </Text>
                  </VStack>
                  <HStack gap={2} vAlign="center">
                    <Badge
                      variant={group.progressPct === 100 ? 'success' : 'info'}
                      label={`Tiến độ ${group.progressPct}%`}
                    />
                  </HStack>
                </HStack>

                <ProgressBar
                  label={`Tiến độ dự án ${group.projectName}`}
                  isLabelHidden
                  value={group.progressPct}
                  max={100}
                />

                <div {...stylex.props(s.taskBreakdownGrid)}>
                  {group.rows.map(({ task, summary }) => (
                    <div key={task.id} {...stylex.props(s.taskBreakdownBox)}>
                      <HStack gap={2} hAlign="between" vAlign="start">
                        <VStack gap={0.5}>
                          <Text type="code" size="sm" color="secondary" hasTabularNumbers>
                            {task.code} · {task.assigneeName}
                          </Text>
                          <Text weight="semibold">{task.title}</Text>
                        </VStack>
                        <Badge variant={statusBadgeVariant(task.status)} label={task.status} />
                      </HStack>

                      <HStack gap={2} hAlign="between" vAlign="center">
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {summary.totalItems > 0
                            ? `${summary.doneItems}/${summary.totalItems} việc cần làm`
                            : 'Tiến độ công việc'}
                        </Text>
                        <Text type="supporting" weight="semibold" hasTabularNumbers>
                          {summary.progressPct}%
                        </Text>
                      </HStack>

                      <ProgressBar
                        label={`Tiến độ ${task.title}`}
                        isLabelHidden
                        value={summary.progressPct}
                        max={100}
                      />

                      {summary.items.length > 0 ? (
                        <ul {...stylex.props(s.actionItemList)}>
                          {summary.items.map((item) => (
                            <li key={item.id} {...stylex.props(s.actionItemRow)}>
                              <Text type="supporting">{item.title}</Text>
                              <Badge
                                variant={statusBadgeVariant(item.statusLabel)}
                                label={item.statusLabel}
                              />
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <Text type="supporting" color="secondary">
                          Chưa tách việc cần làm con · Trạng thái hiện tại: {task.status} ({summary.progressPct}%)
                        </Text>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Dialog
        isOpen={addingFlow}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !savingFlow) setAddingFlow(false);
        }}
        width={520}
        padding={5}
        purpose="form"
      >
        <form onSubmit={(e) => void handleCreateFlow(e)}>
          <Layout
            header={
              <DialogHeader
                title="Thêm flow vào Workflow (n8n)"
                onOpenChange={(nextOpen) => {
                  if (!nextOpen && !savingFlow) setAddingFlow(false);
                }}
                hasDivider
              />
            }
            content={
              <LayoutContent padding={5}>
                <VStack gap={3}>
                  <Selector
                    label="Loại mục thêm vào Workflow"
                    width="100%"
                    value={flowAddKind}
                    options={[
                      { value: 'task', label: 'Công việc mới (thuộc Dự án)' },
                      { value: 'subtask', label: 'Công việc con (thuộc Công việc)' },
                      { value: 'sub_item', label: 'Công việc nhỏ hơn (thuộc Công việc con)' },
                      { value: 'condition', label: 'Nhánh điều kiện (phải xong để Công việc con hoàn thành)' },
                    ]}
                    onChange={(v) => {
                      const nextKind = v as 'task' | 'subtask' | 'sub_item' | 'condition';
                      setFlowAddKind(nextKind);
                      setFlowBranchMode(nextKind === 'task' ? 'sequential' : 'parallel');
                    }}
                  />
                  {flowAddKind !== 'task' ? (
                    <Selector
                      label={
                        flowAddKind === 'subtask'
                          ? 'Thuộc Công việc cha'
                          : 'Thuộc Công việc con / Công việc cha'
                      }
                      width="100%"
                      value={flowParentTaskId}
                      options={parentTaskOptions}
                      onChange={(v) => setFlowParentTaskId(String(v))}
                    />
                  ) : null}
                  <TextArea
                    label={
                      flowAddKind === 'condition'
                        ? 'Các nhánh điều kiện (mỗi dòng 1 điều kiện — tự động chặn hoàn thành cho đến khi xong)'
                        : 'Danh sách công việc / nhánh (mỗi dòng 1 mục)'
                    }
                    placeholder={
                      flowAddKind === 'condition'
                        ? 'Ví dụ:\nNghiệm thu thiết kế\nKý xác nhận khách hàng'
                        : 'Ví dụ:\nKhảo sát yêu cầu\nThiết kế giao diện\nKiểm thử & bàn giao'
                    }
                    rows={4}
                    value={flowStepsText}
                    onChange={setFlowStepsText}
                  />
                  {flowAddKind !== 'condition' ? (
                    <Selector
                      label="Cách sắp xếp nhiều dòng"
                      width="100%"
                      value={flowBranchMode}
                      options={[
                        { value: 'parallel', label: 'Rẽ nhánh song song (cùng phân cấp con)' },
                        { value: 'sequential', label: 'Nối tiếp tuần tự (bước sau nối bước trước)' },
                      ]}
                      onChange={(v) => setFlowBranchMode(v as 'parallel' | 'sequential')}
                    />
                  ) : null}
                  {!projectId && flowAddKind === 'task' ? (
                    <Selector
                      label="Cập nhật vào dự án"
                      width="100%"
                      value={flowProjectId}
                      options={projectOptions}
                      onChange={(v) => setFlowProjectId(String(v))}
                    />
                  ) : null}
                  <HStack gap={2} wrap="wrap">
                    <Selector
                      label="Người phụ trách"
                      value={flowAssigneeId}
                      options={userOptions}
                      onChange={(v) => setFlowAssigneeId(String(v))}
                    />
                    <TextInput
                      label="Hạn hoàn thành (YYYY-MM-DD)"
                      value={flowDueDate}
                      onChange={setFlowDueDate}
                    />
                  </HStack>
                  {flowAddKind === 'task' ? (
                    <Selector
                      label="Nối tiếp sau bước có sẵn"
                      width="100%"
                      value={flowAfterTaskId}
                      options={afterTaskOptions}
                      onChange={(v) => setFlowAfterTaskId(String(v))}
                    />
                  ) : null}
                </VStack>
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <HStack gap={2} hAlign="end">
                  <Button
                    type="button"
                    variant="secondary"
                    label="Đóng"
                    isDisabled={savingFlow}
                    onClick={() => setAddingFlow(false)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    label="Lưu vào Workflow & Dự án"
                    isLoading={savingFlow}
                  />
                </HStack>
              </LayoutFooter>
            }
          />
        </form>
      </Dialog>
    </section>
  );
}
