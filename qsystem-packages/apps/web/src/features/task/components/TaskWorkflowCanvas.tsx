'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Flag,
  GitBranch,
  Link2,
  Maximize2,
  Play,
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
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { EmptyState, ErrorState, KpiGrid, LoadingSkeleton, PageHeader, toast } from '../../../components/ui';
import { TASK_STATUSES, type TaskStatus } from '../../../lib/adapters/tasks.adapter';
import { ApiError } from '../../../lib/api/client';
import { humanizeApiError } from '../../../lib/errors/humanize';
import {
  createTaskWorkflowDependency,
  deleteTaskWorkflowDependency,
  fetchTaskWorkflowGraph,
  updateWorkflowTaskStatus,
  type WorkflowGraphResponse,
} from '../api/task-workflow.api';
import {
  buildN8nExportJson,
  generateTaskWorkflowGraph,
  NODE_HEIGHT,
  NODE_WIDTH,
  simulateWorkflowExecution,
  type GeneratedWorkflowEdge,
  type GeneratedWorkflowNode,
  type WorkflowLayoutMode,
  type WorkflowSimulationResult,
} from '../lib/task-workflow-engine';
import { workflowCanvasStyles as s } from './task-workflow.styles';

const FILTER_ALL = '__all__';

function statusBadgeVariant(status?: string): BadgeVariant {
  if (status === 'Hoàn thành') return 'success';
  if (status === 'Đang làm') return 'info';
  if (status === 'Chờ duyệt') return 'warning';
  return 'neutral';
}

function simBadgeVariant(state: string): BadgeVariant {
  if (state === 'done') return 'success';
  if (state === 'running') return 'info';
  if (state === 'ready') return 'warning';
  if (state === 'blocked') return 'error';
  return 'neutral';
}

function simStateLabel(state: string): string {
  if (state === 'done') return 'Hoàn tất';
  if (state === 'running') return 'Đang chạy';
  if (state === 'ready') return 'Sẵn sàng';
  if (state === 'blocked') return 'Bị chặn';
  return 'Chờ';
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

export function TaskWorkflowCanvas() {
  const [data, setData] = React.useState<WorkflowGraphResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [mode, setMode] = React.useState<WorkflowLayoutMode>('auto');
  const [projectFilter, setProjectFilter] = React.useState(FILTER_ALL);
  const [deptFilter, setDeptFilter] = React.useState(FILTER_ALL);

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

  // Selection, edge-connecting & simulation
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = React.useState<string | null>(null);
  const [connectFromTaskId, setConnectFromTaskId] = React.useState<string | null>(null);
  const [simulation, setSimulation] = React.useState<WorkflowSimulationResult | null>(null);
  const [busyAction, setBusyAction] = React.useState(false);

  const panelId = React.useId();

  const loadGraph = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchTaskWorkflowGraph({
        projectId: projectFilter !== FILTER_ALL ? projectFilter : undefined,
        departmentId: deptFilter !== FILTER_ALL ? deptFilter : undefined,
      });
      setData(res);
    } catch (err) {
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, [projectFilter, deptFilter]);

  React.useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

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

  // Reset custom dragged node positions & simulation when mode or filters change
  React.useEffect(() => {
    setNodePositions({});
    setSimulation(null);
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

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null;
  const selectedEdge = selectedEdgeId ? graph.edges.find((e) => e.id === selectedEdgeId) ?? null : null;
  const connectFromNode = connectFromTaskId ? nodeMap.get(connectFromTaskId) ?? null : null;

  const showInspector = Boolean(selectedNode || selectedEdge || simulation);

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
    e.currentTarget.setPointerCapture(e.pointerId);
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
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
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
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleChangeNodeStatus(taskId: string, nextStatus: TaskStatus) {
    setBusyAction(true);
    try {
      await updateWorkflowTaskStatus(taskId, nextStatus);
      toast.success(`Đã chuyển trạng thái sang "${nextStatus}".`);
      await loadGraph();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  function handleRunSimulation() {
    const res = simulateWorkflowExecution(graph);
    setSimulation(res);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    toast.success(
      `Chạy thử luồng xong: ${res.summary.doneCount} hoàn tất · ${res.summary.runningCount} đang chạy · ${res.summary.readyCount} sẵn sàng · ${res.summary.blockedCount} bị chặn.`,
    );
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
    if (simulation) {
      const targetState = simulation.nodeStates[edge.targetId];
      if (targetState === 'done') return 'var(--color-success)';
      if (targetState === 'blocked') return 'var(--color-error)';
      if (targetState === 'running') return 'var(--color-info)';
    }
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

  return (
    <section {...stylex.props(s.page)} aria-label="Sơ đồ Workflow tự sinh kiểu n8n cho QTask">
      <PageHeader
        title="Workflow Công việc (n8n)"
        subtitle="Tự động sinh sơ đồ luồng thực thi từ danh sách công việc, phụ thuộc và dự án hiện có trên QTask. Hỗ trợ kéo-thả, nối dây phụ thuộc trực tiếp, chạy thử luồng và xuất JSON chuẩn n8n."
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
              icon={<Play size={14} strokeWidth={1.8} aria-hidden="true" />}
              label="Chạy thử luồng"
              isDisabled={loading}
              onClick={handleRunSimulation}
            />
          </HStack>
        }
      />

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
            aria-label="Chế độ tự sinh workflow"
          >
            <Tab value="auto" label="Tự động (n8n)" panelId={panelId} />
            <Tab value="status" label="Luồng trạng thái" panelId={panelId} />
            <Tab value="group" label="Nhánh dự án / phòng ban" panelId={panelId} />
          </TabList>

          <div {...stylex.props(s.filterGroup)}>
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
          <EmptyState
            inline
            icon={<GitBranch size={22} strokeWidth={1.6} aria-hidden="true" />}
            title="Chưa có công việc để sinh sơ đồ workflow"
            description="Hãy tạo ít nhất một công việc trong QTask (hoặc bỏ bộ lọc dự án/phòng ban) để hệ thống tự động dựng sơ đồ luồng kiểu n8n."
          />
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
                  const sx = src.x + NODE_WIDTH;
                  const sy = src.y + NODE_HEIGHT / 2;
                  const tx = tgt.x;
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
                const simState = simulation?.nodeStates[node.id] ?? 'idle';
                const task = node.task;

                return (
                  <div
                    key={node.id}
                    data-testid={`workflow-node-${node.id}`}
                    {...stylex.props(
                      s.nodeCard,
                      node.kind === 'trigger' && s.nodeCardTrigger,
                      node.kind === 'output' && s.nodeCardOutput,
                      simState === 'done' && s.nodeCardStateDone,
                      simState === 'running' && s.nodeCardStateRunning,
                      simState === 'blocked' && s.nodeCardStateBlocked,
                      simState === 'ready' && s.nodeCardStateReady,
                      isSelected && s.nodeCardSelected,
                    )}
                    style={{ left: `${node.x}px`, top: `${node.y}px` }}
                    onPointerDown={(e) => handleNodePointerDown(e, node)}
                  >
                    {/* Input Port (left) */}
                    {node.kind !== 'trigger' ? (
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
                    {node.kind !== 'output' ? (
                      <button
                        type="button"
                        aria-label={`Cổng đầu ra của ${node.title}`}
                        title={task ? 'Bấm để kéo nối phụ thuộc sang công việc khác' : 'Cổng kích hoạt'}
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
                        {node.kind === 'trigger' ? (
                          <Zap size={14} strokeWidth={1.8} aria-hidden="true" />
                        ) : node.kind === 'output' ? (
                          <CheckCircle2 size={14} strokeWidth={1.8} aria-hidden="true" />
                        ) : node.kind === 'approval' ? (
                          <ShieldCheck size={14} strokeWidth={1.8} aria-hidden="true" />
                        ) : (
                          <GitBranch size={13} strokeWidth={1.8} aria-hidden="true" />
                        )}
                        <span {...stylex.props(s.nodeCode)}>
                          {task ? task.code : node.kind === 'trigger' ? 'TRIGGER' : 'OUTPUT'}
                        </span>
                      </HStack>

                      {simulation && simState !== 'idle' ? (
                        <Badge variant={simBadgeVariant(simState)} label={simStateLabel(simState)} />
                      ) : task ? (
                        <Badge variant={statusBadgeVariant(task.status)} label={task.status} />
                      ) : null}
                    </div>

                    {/* Node Title */}
                    <div {...stylex.props(s.nodeTitle)}>{node.title}</div>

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
          {showInspector ? (
            <Card padding={0} xstyle={s.inspectorCard}>
              <div {...stylex.props(s.inspectorHeader)}>
                <Text weight="semibold">
                  {selectedNode
                    ? 'Chi tiết nút Workflow'
                    : selectedEdge
                      ? 'Chi tiết liên kết'
                      : 'Kết quả chạy thử luồng'}
                </Text>
                <IconButton
                  size="sm"
                  variant="ghost"
                  label="Đóng bảng chi tiết"
                  icon={<X size={15} strokeWidth={1.7} aria-hidden="true" />}
                  onClick={() => {
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                    setSimulation(null);
                  }}
                />
              </div>

              <div {...stylex.props(s.inspectorBody)}>
                {selectedNode ? (
                  selectedNode.task ? (
                    <>
                      <VStack gap={1}>
                        <span {...stylex.props(s.nodeCode)}>{selectedNode.task.code}</span>
                        <Text weight="semibold">{selectedNode.task.title}</Text>
                        <Text type="supporting" color="secondary">
                          {selectedNode.groupLabel} · Phụ trách: {selectedNode.task.assigneeName}
                        </Text>
                      </VStack>

                      <Selector
                        label="Trạng thái công việc"
                        width="100%"
                        value={selectedNode.task.status}
                        options={TASK_STATUSES.map((st) => ({ value: st, label: st }))}
                        onChange={(v) => void handleChangeNodeStatus(selectedNode.task!.id, v as TaskStatus)}
                      />

                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<Link2 size={14} strokeWidth={1.7} aria-hidden="true" />}
                        label={
                          connectFromTaskId === selectedNode.task.id
                            ? 'Đang chọn đích nối...'
                            : 'Nối phụ thuộc sang việc khác'
                        }
                        onClick={() =>
                          setConnectFromTaskId((cur) =>
                            cur === selectedNode.task!.id ? null : selectedNode.task!.id,
                          )
                        }
                      />

                      <VStack gap={2}>
                        <Text type="supporting" weight="semibold">
                          Liên kết phụ thuộc hiện tại
                        </Text>
                        {graph.edges.filter(
                          (e) =>
                            e.kind === 'dependency' &&
                            (e.sourceId === selectedNode.id || e.targetId === selectedNode.id),
                        ).length === 0 ? (
                          <Text type="supporting" color="secondary">
                            Chưa có phụ thuộc cố định. Bấm cổng tròn bên phải nút hoặc bấm vào đường nét đứt để chốt liên kết.
                          </Text>
                        ) : (
                          graph.edges
                            .filter(
                              (e) =>
                                e.kind === 'dependency' &&
                                (e.sourceId === selectedNode.id || e.targetId === selectedNode.id),
                            )
                            .map((edge) => {
                              const isOutgoing = edge.sourceId === selectedNode.id;
                              const other = nodeMap.get(isOutgoing ? edge.targetId : edge.sourceId);
                              return (
                                <div key={edge.id} {...stylex.props(s.depRow)}>
                                  <VStack gap={0.5}>
                                    <Text type="supporting" color="secondary">
                                      {isOutgoing ? 'Mở khóa cho →' : '← Phụ thuộc vào'}
                                    </Text>
                                    <Text type="supporting" weight="medium">
                                      {other?.task?.code ?? ''} {other?.title ?? ''}
                                    </Text>
                                  </VStack>
                                  <IconButton
                                    size="sm"
                                    variant="ghost"
                                    label="Gỡ phụ thuộc"
                                    icon={<Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />}
                                    isDisabled={busyAction}
                                    onClick={() => void handleDeleteDependency(edge.sourceId, edge.targetId)}
                                  />
                                </div>
                              );
                            })
                        )}
                      </VStack>
                    </>
                  ) : (
                    <VStack gap={2}>
                      <Text weight="semibold">{selectedNode.title}</Text>
                      <Text type="supporting" color="secondary">
                        {selectedNode.subtitle}
                      </Text>
                    </VStack>
                  )
                ) : selectedEdge ? (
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
                ) : simulation ? (
                  <VStack gap={2}>
                    <Text type="supporting" color="secondary">
                      {simulation.summary.doneCount} hoàn tất · {simulation.summary.runningCount} đang chạy ·{' '}
                      {simulation.summary.readyCount} sẵn sàng · {simulation.summary.blockedCount} bị chặn
                    </Text>
                    {simulation.steps.map((step) => (
                      <div key={step.nodeId} {...stylex.props(s.simStepRow)}>
                        <div {...stylex.props(s.simStepHead)}>
                          <Text type="supporting" weight="medium">
                            {step.title}
                          </Text>
                          <div {...stylex.props(s.simStepBadge)}>
                            <Badge variant={simBadgeVariant(step.state)} label={simStateLabel(step.state)} />
                          </div>
                        </div>
                        <Text type="supporting" color="secondary">
                          {step.detail}
                        </Text>
                      </div>
                    ))}
                  </VStack>
                ) : null}
              </div>
            </Card>
          ) : null}
        </div>
      )}
    </section>
  );
}
