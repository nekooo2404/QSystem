import type { WorkflowDependencyLink, WorkflowTaskItem } from '../api/task-workflow.api';

export type WorkflowLayoutMode = 'auto' | 'status' | 'group';
export type WorkflowNodeKind = 'project' | 'trigger' | 'task' | 'approval' | 'subtask' | 'output';
export type WorkflowEdgeKind = 'dependency' | 'subtask' | 'suggested' | 'system';
export type WorkflowRunNodeState = 'idle' | 'done' | 'running' | 'ready' | 'blocked';

export const NODE_WIDTH = 252;
export const NODE_HEIGHT = 146;
export const COL_GAP = 108;
export const ROW_GAP = 40;
export const CANVAS_PAD_X = 64;
export const CANVAS_PAD_Y = 56;

export interface GeneratedWorkflowNode {
  id: string;
  kind: WorkflowNodeKind;
  title: string;
  subtitle: string;
  x: number;
  y: number;
  column: number;
  groupLabel?: string;
  task?: WorkflowTaskItem;
  projectTaskCount?: number;
  projectDoneCount?: number;
  projectProgress?: number;
  actionStatus?: string;
  isCondition?: boolean;
  depth?: number;
}

export interface GeneratedWorkflowEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: WorkflowEdgeKind;
  label?: string;
}

export interface GeneratedWorkflowGraph {
  mode: WorkflowLayoutMode;
  nodes: GeneratedWorkflowNode[];
  edges: GeneratedWorkflowEdge[];
  width: number;
  height: number;
  stats: {
    taskCount: number;
    explicitEdgeCount: number;
    suggestedEdgeCount: number;
    blockedCount: number;
    overdueCount: number;
    doneCount: number;
  };
}

export interface WorkflowSimulationStep {
  nodeId: string;
  title: string;
  state: WorkflowRunNodeState;
  detail: string;
}

export interface WorkflowSimulationResult {
  nodeStates: Record<string, WorkflowRunNodeState>;
  steps: WorkflowSimulationStep[];
  summary: {
    doneCount: number;
    runningCount: number;
    readyCount: number;
    blockedCount: number;
  };
}

const STATUS_STAGE_ORDER: Record<string, number> = {
  'Cần làm': 1,
  'Đang làm': 2,
  'Chờ duyệt': 3,
  'Hoàn thành': 4,
};

function sortByChronology(a: WorkflowTaskItem, b: WorkflowTaskItem): number {
  const da = a.dueDate ?? '9999-12-31';
  const db = b.dueDate ?? '9999-12-31';
  if (da !== db) return da.localeCompare(db);
  return a.code.localeCompare(b.code);
}

function nodeKindForTask(task: WorkflowTaskItem): WorkflowNodeKind {
  return task.status === 'Chờ duyệt' ? 'approval' : 'task';
}

function taskGroupName(task: WorkflowTaskItem): string {
  return task.projectName?.trim() || task.departmentName?.trim() || 'QTask Chung';
}

/**
 * Auto-generates an n8n-style DAG workflow from live QTask tasks & dependencies.
 */
export function generateTaskWorkflowGraph(
  tasks: WorkflowTaskItem[],
  dependencies: WorkflowDependencyLink[],
  mode: WorkflowLayoutMode = 'auto',
): GeneratedWorkflowGraph {
  const triggerId = '__trigger__';
  const outputId = '__output__';

  const hasRecurring = tasks.some((t) => Boolean(t.recurrenceRule));
  const triggerNodeBase = {
    id: triggerId,
    kind: 'trigger' as const,
    title: hasRecurring ? 'Trigger: Lịch & Khởi tạo QTask' : 'Trigger: Bắt đầu luồng QTask',
    subtitle: tasks.length > 0 ? `${tasks.length} công việc đang hoạt động` : 'Chờ công việc đầu tiên',
  };
  const outputNodeBase = {
    id: outputId,
    kind: 'output' as const,
    title: 'Hoàn tất & Báo cáo',
    subtitle: 'Tổng hợp tiến độ & gửi thông báo',
  };

  if (tasks.length === 0) {
    const nodes: GeneratedWorkflowNode[] = [
      { ...triggerNodeBase, x: CANVAS_PAD_X, y: CANVAS_PAD_Y + 40, column: 0 },
      { ...outputNodeBase, x: CANVAS_PAD_X + NODE_WIDTH + COL_GAP, y: CANVAS_PAD_Y + 40, column: 1 },
    ];
    return {
      mode,
      nodes,
      edges: [{ id: 'e-empty', sourceId: triggerId, targetId: outputId, kind: 'system' }],
      width: CANVAS_PAD_X * 2 + NODE_WIDTH * 2 + COL_GAP,
      height: CANVAS_PAD_Y * 2 + NODE_HEIGHT + 80,
      stats: {
        taskCount: 0,
        explicitEdgeCount: 0,
        suggestedEdgeCount: 0,
        blockedCount: 0,
        overdueCount: 0,
        doneCount: 0,
      },
    };
  }

  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const edges: GeneratedWorkflowEdge[] = [];
  const edgeKeys = new Set<string>();

  const pushEdge = (sourceId: string, targetId: string, kind: WorkflowEdgeKind, label?: string) => {
    if (sourceId === targetId) return;
    const key = `${sourceId}->${targetId}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ id: `e:${key}`, sourceId, targetId, kind, label });
  };

  // 1. Add real DB dependency edges & parent-subtask edges
  let explicitEdgeCount = 0;
  const conditionChildIds = new Set<string>();
  for (const t of tasks) {
    if (t.title.trim().startsWith('[Điều kiện]')) {
      conditionChildIds.add(t.id);
    }
  }
  for (const dep of dependencies) {
    if (taskMap.has(dep.fromTaskId) && taskMap.has(dep.toTaskId)) {
      const fromTask = taskMap.get(dep.fromTaskId);
      // When a child task blocks its own parent as a completion condition, keep left-to-right tree flow
      if (mode === 'auto' && fromTask?.parentTaskId === dep.toTaskId) {
        conditionChildIds.add(dep.fromTaskId);
        explicitEdgeCount += 1;
        continue;
      }
      pushEdge(dep.fromTaskId, dep.toTaskId, 'dependency', 'Phụ thuộc');
      explicitEdgeCount += 1;
    }
  }
  for (const t of tasks) {
    if (t.parentTaskId && taskMap.has(t.parentTaskId)) {
      const isCond = conditionChildIds.has(t.id);
      pushEdge(
        t.parentTaskId,
        t.id,
        isCond ? 'dependency' : 'subtask',
        isCond ? 'Điều kiện hoàn thành' : 'Việc con',
      );
      explicitEdgeCount += 1;
    }
  }

  if (mode === 'auto') {
    // Hierarchical Recursive Project Tree: Dự án -> Công việc -> Công việc con -> Việc nhỏ hơn / Điều kiện
    const projectGroups = new Map<
      string,
      { title: string; tasks: WorkflowTaskItem[] }
    >();
    for (const t of tasks) {
      const key = t.projectId ? `proj:${t.projectId}` : `dept:${taskGroupName(t)}`;
      const existing = projectGroups.get(key);
      if (existing) {
        existing.tasks.push(t);
      } else {
        projectGroups.set(key, { title: taskGroupName(t), tasks: [t] });
      }
    }

    const nodes: GeneratedWorkflowNode[] = [];
    let cursorY = CANVAS_PAD_Y;
    let maxCol = 2;

    for (const [groupKey, group] of projectGroups) {
      const groupTaskIds = new Set(group.tasks.map((t) => t.id));
      const childrenByParent = new Map<string, WorkflowTaskItem[]>();
      const parentTasks: WorkflowTaskItem[] = [];

      for (const t of [...group.tasks].sort(sortByChronology)) {
        if (t.parentTaskId && groupTaskIds.has(t.parentTaskId)) {
          const list = childrenByParent.get(t.parentTaskId) ?? [];
          list.push(t);
          childrenByParent.set(t.parentTaskId, list);
        } else {
          parentTasks.push(t);
        }
      }

      const parentIds = new Set(parentTasks.map((t) => t.id));
      const parentLayer = new Map<string, number>();
      const parentInDegree = new Map<string, number>();
      const parentOutgoing = new Map<string, string[]>();
      for (const p of parentTasks) {
        parentInDegree.set(p.id, 0);
        parentOutgoing.set(p.id, []);
      }
      for (const dep of dependencies) {
        if (parentIds.has(dep.fromTaskId) && parentIds.has(dep.toTaskId)) {
          parentOutgoing.get(dep.fromTaskId)?.push(dep.toTaskId);
          parentInDegree.set(dep.toTaskId, (parentInDegree.get(dep.toTaskId) ?? 0) + 1);
        }
      }
      const q: string[] = [];
      for (const [pid, deg] of parentInDegree) {
        if (deg === 0) {
          parentLayer.set(pid, 1);
          q.push(pid);
        }
      }
      while (q.length > 0) {
        const curr = q.shift()!;
        const currCol = parentLayer.get(curr) ?? 1;
        for (const nxt of parentOutgoing.get(curr) ?? []) {
          parentLayer.set(nxt, Math.max(parentLayer.get(nxt) ?? 1, currCol + 1));
          const nxtDeg = (parentInDegree.get(nxt) ?? 1) - 1;
          parentInDegree.set(nxt, nxtDeg);
          if (nxtDeg === 0) q.push(nxt);
        }
      }

      const projectNodeId = `__project__:${groupKey}`;
      const doneParents = parentTasks.filter((t) => t.status === 'Hoàn thành').length;
      const avgProgress =
        parentTasks.length > 0
          ? Math.round(
              parentTasks.reduce((sum, t) => {
                if (typeof t.progress === 'number') return sum + t.progress;
                if (t.status === 'Hoàn thành') return sum + 100;
                if (t.status === 'Chờ duyệt') return sum + 80;
                if (t.status === 'Đang làm') return sum + 50;
                return sum;
              }, 0) / parentTasks.length,
            )
          : 0;

      const visitedLayout = new Set<string>();
      const layoutTaskSubtree = (
        task: WorkflowTaskItem,
        col: number,
        depth: number,
      ): { nodeY: number } => {
        if (col > maxCol) maxCol = col;
        visitedLayout.add(task.id);

        const childTasks = (childrenByParent.get(task.id) ?? []).filter((c) => !visitedLayout.has(c.id));
        const existingChildIds = new Set(childTasks.map((c) => c.id));

        const extraLeafSpecs: Array<Omit<GeneratedWorkflowNode, 'x' | 'y' | 'column'>> = [
          ...(task.subtaskItems ?? [])
            .filter((sub) => !existingChildIds.has(sub.id) && !groupTaskIds.has(sub.id))
            .map((sub) => ({
              id: sub.id,
              kind: 'subtask' as const,
              title: sub.title,
              subtitle: sub.code,
              groupLabel: group.title,
              actionStatus: sub.status,
              isCondition: sub.title.trim().startsWith('[Điều kiện]'),
              depth: depth + 1,
            })),
          ...(task.checklistItems ?? []).map((item) => ({
            id: `__chk__:${item.id}`,
            kind: 'subtask' as const,
            title: item.title,
            subtitle: 'Việc cần làm',
            groupLabel: group.title,
            actionStatus: item.isDone ? 'Hoàn thành' : 'Cần làm',
            isCondition: item.title.trim().startsWith('[Điều kiện]'),
            depth: depth + 1,
          })),
        ];

        const childYs: number[] = [];

        for (const childTask of childTasks) {
          const res = layoutTaskSubtree(childTask, col + 1, depth + 1);
          childYs.push(res.nodeY);
        }

        for (const spec of extraLeafSpecs) {
          const leafCol = col + 1;
          if (leafCol > maxCol) maxCol = leafCol;
          const cy = cursorY;
          nodes.push({
            ...spec,
            column: leafCol,
            x: CANVAS_PAD_X + leafCol * (NODE_WIDTH + COL_GAP),
            y: cy,
          });
          pushEdge(
            task.id,
            spec.id,
            spec.isCondition ? 'dependency' : 'subtask',
            spec.isCondition ? 'Điều kiện hoàn thành' : 'Công việc con',
          );
          childYs.push(cy);
          cursorY += NODE_HEIGHT + ROW_GAP;
        }

        const nodeY =
          childYs.length > 0
            ? Math.round((childYs[0] + childYs[childYs.length - 1]) / 2)
            : cursorY;

        if (childYs.length === 0) {
          cursorY += NODE_HEIGHT + ROW_GAP;
        }

        const isCond = conditionChildIds.has(task.id);
        nodes.push({
          id: task.id,
          kind: depth === 1 ? nodeKindForTask(task) : 'subtask',
          title: task.title,
          subtitle: `${task.code} · ${task.assigneeName}`,
          column: col,
          groupLabel: group.title,
          task,
          actionStatus: task.status,
          isCondition: isCond,
          depth,
          x: CANVAS_PAD_X + col * (NODE_WIDTH + COL_GAP),
          y: nodeY,
        });

        return { nodeY };
      };

      const parentYs: number[] = [];
      const projTopY = cursorY;

      for (const parent of parentTasks) {
        const pCol = parentLayer.get(parent.id) ?? 1;
        const hasParentDep =
          (parentInDegree.get(parent.id) ?? 0) > 0 ||
          dependencies.some((d) => parentIds.has(d.fromTaskId) && d.toTaskId === parent.id);
        if (!hasParentDep) {
          pushEdge(projectNodeId, parent.id, 'system', 'Công việc');
        }
        const { nodeY } = layoutTaskSubtree(parent, pCol, 1);
        parentYs.push(nodeY);
      }

      const projectY =
        parentYs.length > 0
          ? Math.round((parentYs[0] + parentYs[parentYs.length - 1]) / 2)
          : projTopY;

      nodes.push({
        id: projectNodeId,
        kind: 'project',
        title: group.title,
        subtitle: `${parentTasks.length} công việc · ${doneParents}/${parentTasks.length} hoàn thành`,
        column: 0,
        groupLabel: group.title,
        projectTaskCount: parentTasks.length,
        projectDoneCount: doneParents,
        projectProgress: avgProgress,
        depth: 0,
        x: CANVAS_PAD_X,
        y: projectY,
      });

      cursorY += ROW_GAP;
    }

    const totalCols = Math.max(2, maxCol + 1);
    const width = CANVAS_PAD_X * 2 + totalCols * NODE_WIDTH + (totalCols - 1) * COL_GAP;
    const maxY = nodes.reduce((m, n) => Math.max(m, n.y + NODE_HEIGHT), CANVAS_PAD_Y + NODE_HEIGHT);
    const height = maxY + CANVAS_PAD_Y;

    return {
      mode,
      nodes,
      edges,
      width,
      height,
      stats: {
        taskCount: tasks.length,
        explicitEdgeCount,
        suggestedEdgeCount: 0,
        blockedCount: tasks.filter((t) => (t.blockedByCount ?? 0) > 0 && t.status !== 'Hoàn thành').length,
        overdueCount: tasks.filter((t) => Boolean(t.isOverdue) && t.status !== 'Hoàn thành').length,
        doneCount: tasks.filter((t) => t.status === 'Hoàn thành').length,
      },
    };
  }

  // 2. Legacy non-auto layout modes (status / group)
  let suggestedEdgeCount = 0;
  const columnByNodeId = new Map<string, number>();
  columnByNodeId.set(triggerId, 0);

  if (mode === 'status') {
    for (const t of tasks) {
      const col = STATUS_STAGE_ORDER[t.status] ?? 1;
      columnByNodeId.set(t.id, col);
    }

    // Connect stage-to-stage gently when there are no explicit edges
    const byCol = new Map<number, WorkflowTaskItem[]>();
    for (const t of tasks) {
      const c = columnByNodeId.get(t.id) ?? 1;
      const arr = byCol.get(c) ?? [];
      arr.push(t);
      byCol.set(c, arr);
    }
    const occupiedCols = Array.from(byCol.keys()).sort((a, b) => a - b);
    const firstCol = occupiedCols[0];
    for (const t of byCol.get(firstCol) ?? []) {
      pushEdge(triggerId, t.id, 'system');
    }
    for (let i = 0; i < occupiedCols.length - 1; i += 1) {
      const curr = (byCol.get(occupiedCols[i]) ?? []).slice(0, 6);
      const next = (byCol.get(occupiedCols[i + 1]) ?? []).slice(0, 6);
      for (let j = 0; j < Math.min(curr.length, next.length); j += 1) {
        if (!edgeKeys.has(`${curr[j].id}->${next[j].id}`)) {
          pushEdge(curr[j].id, next[j].id, 'suggested', 'Chuyển bước');
          suggestedEdgeCount += 1;
        }
      }
      if (curr.length > 0 && next.length > curr.length) {
        for (let j = curr.length; j < next.length; j += 1) {
          pushEdge(curr[curr.length - 1].id, next[j].id, 'suggested', 'Chuyển bước');
          suggestedEdgeCount += 1;
        }
      }
    }
    const lastCol = occupiedCols[occupiedCols.length - 1];
    for (const t of byCol.get(lastCol) ?? []) {
      pushEdge(t.id, outputId, 'system');
    }
    columnByNodeId.set(outputId, lastCol + 1);
  } else if (mode === 'group') {
    // Group into parallel horizontal pipelines per Project / Department
    const groups = new Map<string, WorkflowTaskItem[]>();
    for (const t of tasks) {
      const g = taskGroupName(t);
      const arr = groups.get(g) ?? [];
      arr.push(t);
      groups.set(g, arr);
    }
    let maxCol = 1;
    for (const [, list] of groups) {
      const sorted = [...list].sort(sortByChronology);
      sorted.forEach((t, idx) => {
        const col = Math.min(idx + 1, 5);
        columnByNodeId.set(t.id, col);
        if (col > maxCol) maxCol = col;
        if (idx === 0) {
          pushEdge(triggerId, t.id, 'system');
        } else {
          const prev = sorted[idx - 1];
          if (!edgeKeys.has(`${prev.id}->${t.id}`)) {
            pushEdge(prev.id, t.id, 'suggested', 'Tiếp nối');
            suggestedEdgeCount += 1;
          }
        }
      });
      const tail = sorted[sorted.length - 1];
      if (tail) pushEdge(tail.id, outputId, 'system');
    }
    columnByNodeId.set(outputId, maxCol + 1);
  } else {
    // 'auto' mode: respect explicit dependencies + infer chronological pipeline inside each group for unlinked tasks
    const hasExplicitEdge = new Set<string>();
    for (const e of edges) {
      hasExplicitEdge.add(e.sourceId);
      hasExplicitEdge.add(e.targetId);
    }

    const unlinkedByGroup = new Map<string, WorkflowTaskItem[]>();
    for (const t of tasks) {
      if (!hasExplicitEdge.has(t.id)) {
        const g = taskGroupName(t);
        const arr = unlinkedByGroup.get(g) ?? [];
        arr.push(t);
        unlinkedByGroup.set(g, arr);
      }
    }

    for (const [, list] of unlinkedByGroup) {
      const sorted = [...list].sort(sortByChronology);
      // Chain up to 4 tasks per lane so auto-generated workflow stays readable
      for (let i = 0; i < sorted.length; i += 1) {
        if (i % 4 !== 0) {
          pushEdge(sorted[i - 1].id, sorted[i].id, 'suggested', 'Đề xuất nối');
          suggestedEdgeCount += 1;
        }
      }
    }

    // Topological longest-path layering (Kahn's algorithm)
    const inDegree = new Map<string, number>();
    const outgoing = new Map<string, string[]>();
    for (const t of tasks) {
      inDegree.set(t.id, 0);
      outgoing.set(t.id, []);
    }
    for (const e of edges) {
      if (taskMap.has(e.sourceId) && taskMap.has(e.targetId)) {
        outgoing.get(e.sourceId)?.push(e.targetId);
        inDegree.set(e.targetId, (inDegree.get(e.targetId) ?? 0) + 1);
      }
    }

    const layer = new Map<string, number>();
    const queue: string[] = [];
    for (const [id, deg] of inDegree) {
      if (deg === 0) {
        layer.set(id, 1);
        queue.push(id);
      }
    }
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const currLayer = layer.get(curr) ?? 1;
      for (const next of outgoing.get(curr) ?? []) {
        const nextLayer = Math.max(layer.get(next) ?? 1, currLayer + 1);
        layer.set(next, nextLayer);
        const nextDeg = (inDegree.get(next) ?? 1) - 1;
        inDegree.set(next, nextDeg);
        if (nextDeg === 0) queue.push(next);
      }
    }

    let maxCol = 1;
    for (const t of tasks) {
      const col = layer.get(t.id) ?? 1;
      columnByNodeId.set(t.id, col);
      if (col > maxCol) maxCol = col;
    }

    // Connect Trigger -> roots (inDegree === 0) and leaves (outgoing === 0) -> Output
    const incomingTaskSet = new Set(edges.filter((e) => taskMap.has(e.sourceId)).map((e) => e.targetId));
    const outgoingTaskSet = new Set(edges.filter((e) => taskMap.has(e.targetId)).map((e) => e.sourceId));

    for (const t of tasks) {
      if (!incomingTaskSet.has(t.id)) {
        pushEdge(triggerId, t.id, 'system');
      }
      if (!outgoingTaskSet.has(t.id)) {
        pushEdge(t.id, outputId, 'system');
      }
    }
    columnByNodeId.set(outputId, maxCol + 1);
  }

  // 3. Coordinate assignment (vertically centered columns like n8n)
  const colBuckets = new Map<number, GeneratedWorkflowNode[]>();
  const addToCol = (col: number, node: Omit<GeneratedWorkflowNode, 'x' | 'y' | 'column'>) => {
    const arr = colBuckets.get(col) ?? [];
    arr.push({ ...node, x: 0, y: 0, column: col });
    colBuckets.set(col, arr);
  };

  addToCol(0, triggerNodeBase);
  const sortedTasks = [...tasks].sort((a, b) => {
    const ga = taskGroupName(a);
    const gb = taskGroupName(b);
    if (ga !== gb) return ga.localeCompare(gb);
    return sortByChronology(a, b);
  });
  for (const t of sortedTasks) {
    addToCol(columnByNodeId.get(t.id) ?? 1, {
      id: t.id,
      kind: nodeKindForTask(t),
      title: t.title,
      subtitle: `${t.code} · ${t.assigneeName}`,
      groupLabel: taskGroupName(t),
      task: t,
    });
  }
  const outputCol = columnByNodeId.get(outputId) ?? 2;
  addToCol(outputCol, outputNodeBase);

  const maxRowsInAnyCol = Math.max(1, ...Array.from(colBuckets.values()).map((b) => b.length));
  const totalContentHeight = maxRowsInAnyCol * NODE_HEIGHT + (maxRowsInAnyCol - 1) * ROW_GAP;

  const nodes: GeneratedWorkflowNode[] = [];
  const colIndices = Array.from(colBuckets.keys()).sort((a, b) => a - b);
  const denseColIndex = new Map(colIndices.map((c, idx) => [c, idx]));

  for (const col of colIndices) {
    const bucket = colBuckets.get(col) ?? [];
    const colIdx = denseColIndex.get(col) ?? 0;
    const x = CANVAS_PAD_X + colIdx * (NODE_WIDTH + COL_GAP);
    const colHeight = bucket.length * NODE_HEIGHT + Math.max(0, bucket.length - 1) * ROW_GAP;
    const centerHeight = Math.min(totalContentHeight, 480);
    const startY =
      colHeight >= centerHeight
        ? CANVAS_PAD_Y
        : CANVAS_PAD_Y + Math.round((centerHeight - colHeight) / 2);

    bucket.forEach((node, rowIdx) => {
      nodes.push({
        ...node,
        x,
        y: startY + rowIdx * (NODE_HEIGHT + ROW_GAP),
      });
    });
  }

  const totalCols = Math.max(2, colIndices.length);
  const width = CANVAS_PAD_X * 2 + totalCols * NODE_WIDTH + (totalCols - 1) * COL_GAP;
  const height = CANVAS_PAD_Y * 2 + totalContentHeight;

  return {
    mode,
    nodes,
    edges,
    width,
    height,
    stats: {
      taskCount: tasks.length,
      explicitEdgeCount,
      suggestedEdgeCount,
      blockedCount: tasks.filter((t) => (t.blockedByCount ?? 0) > 0 && t.status !== 'Hoàn thành').length,
      overdueCount: tasks.filter((t) => Boolean(t.isOverdue) && t.status !== 'Hoàn thành').length,
      doneCount: tasks.filter((t) => t.status === 'Hoàn thành').length,
    },
  };
}

/**
 * Simulates n8n-style execution over the generated graph to highlight ready tasks & bottlenecks.
 */
export function simulateWorkflowExecution(graph: GeneratedWorkflowGraph): WorkflowSimulationResult {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const incomingDeps = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (e.kind === 'dependency' || e.kind === 'subtask') {
      const arr = incomingDeps.get(e.targetId) ?? [];
      arr.push(e.sourceId);
      incomingDeps.set(e.targetId, arr);
    }
  }

  const nodeStates: Record<string, WorkflowRunNodeState> = {};
  const steps: WorkflowSimulationStep[] = [];
  let doneCount = 0;
  let runningCount = 0;
  let readyCount = 0;
  let blockedCount = 0;

  const sortedNodes = [...graph.nodes].sort((a, b) => a.column - b.column || a.y - b.y);

  for (const node of sortedNodes) {
    if (node.kind === 'trigger') {
      nodeStates[node.id] = 'done';
      steps.push({
        nodeId: node.id,
        title: node.title,
        state: 'done',
        detail: 'Kích hoạt luồng tự động thành công.',
      });
      continue;
    }

    if (node.kind === 'output') {
      const allTasksDone = graph.stats.taskCount > 0 && doneCount === graph.stats.taskCount;
      const st: WorkflowRunNodeState = allTasksDone ? 'done' : blockedCount > 0 ? 'blocked' : 'ready';
      nodeStates[node.id] = st;
      steps.push({
        nodeId: node.id,
        title: node.title,
        state: st,
        detail: allTasksDone
          ? 'Toàn bộ nhánh công việc đã hoàn tất 100%.'
          : `Đang chờ ${graph.stats.taskCount - doneCount} đầu việc hoàn thành.`,
      });
      continue;
    }

    const t = node.task;
    if (!t) continue;

    if (t.status === 'Hoàn thành') {
      nodeStates[node.id] = 'done';
      doneCount += 1;
      steps.push({
        nodeId: node.id,
        title: `${t.code} · ${t.title}`,
        state: 'done',
        detail: `Đã hoàn thành (${t.assigneeName}).`,
      });
      continue;
    }

    const upstreamIds = incomingDeps.get(node.id) ?? [];
    const unfinishedBlockers = upstreamIds.filter((uid) => nodeMap.get(uid)?.task?.status !== 'Hoàn thành');

    if (unfinishedBlockers.length > 0 || (t.blockedByCount ?? 0) > 0) {
      nodeStates[node.id] = 'blocked';
      blockedCount += 1;
      steps.push({
        nodeId: node.id,
        title: `${t.code} · ${t.title}`,
        state: 'blocked',
        detail: `Đang bị chặn bởi ${Math.max(unfinishedBlockers.length, t.blockedByCount ?? 0)} đầu việc tiên quyết.`,
      });
    } else if (t.status === 'Đang làm' || t.status === 'Chờ duyệt') {
      nodeStates[node.id] = 'running';
      runningCount += 1;
      steps.push({
        nodeId: node.id,
        title: `${t.code} · ${t.title}`,
        state: 'running',
        detail:
          t.status === 'Chờ duyệt'
            ? `Đang chờ phê duyệt (${t.assigneeName}).`
            : `Đang thực thi bởi ${t.assigneeName}${t.isOverdue ? ' · QUÁ HẠN' : ''}.`,
      });
    } else {
      nodeStates[node.id] = 'ready';
      readyCount += 1;
      steps.push({
        nodeId: node.id,
        title: `${t.code} · ${t.title}`,
        state: 'ready',
        detail: `Sẵn sàng triển khai ngay (${t.assigneeName}).`,
      });
    }
  }

  return {
    nodeStates,
    steps,
    summary: { doneCount, runningCount, readyCount, blockedCount },
  };
}

/**
 * Generates an importable n8n workflow JSON schema from the current QTask graph.
 */
export function buildN8nExportJson(
  graph: GeneratedWorkflowGraph,
  workflowName = 'QTask Auto-Generated Workflow',
): Record<string, unknown> {
  const idToName = new Map<string, string>();
  const usedNames = new Set<string>();

  const uniqueName = (raw: string): string => {
    let candidate = raw.trim() || 'Node';
    let suffix = 2;
    while (usedNames.has(candidate)) {
      candidate = `${raw.trim()} (${suffix})`;
      suffix += 1;
    }
    usedNames.add(candidate);
    return candidate;
  };

  const n8nNodes = graph.nodes.map((node) => {
    const name = uniqueName(node.task ? `${node.task.code} - ${node.title}` : node.title);
    idToName.set(node.id, name);

    if (node.kind === 'trigger' || node.kind === 'project') {
      return {
        id: node.id,
        name,
        type: 'n8n-nodes-base.manualTrigger',
        typeVersion: 1,
        position: [Math.round(node.x), Math.round(node.y)],
        parameters: {},
      };
    }

    if (node.kind === 'output') {
      return {
        id: node.id,
        name,
        type: 'n8n-nodes-base.noOp',
        typeVersion: 1,
        position: [Math.round(node.x), Math.round(node.y)],
        parameters: {},
      };
    }

    return {
      id: node.id,
      name,
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      position: [Math.round(node.x), Math.round(node.y)],
      parameters: {
        method: 'PATCH',
        url: `={{$env.QSYSTEM_API_URL || "http://localhost:3001"}}/api/v1/tasks/${node.task?.id ?? node.id}`,
        sendBody: true,
        specifyBody: 'json',
        jsonBody: JSON.stringify({
          code: node.task?.code,
          status: node.task?.status ?? 'Đang làm',
          assignee: node.task?.assigneeName,
          dueDate: node.task?.dueDate ?? null,
        }),
      },
      notes: `${node.groupLabel ?? 'QTask'} · ${node.task?.status ?? ''} · ${node.task?.assigneeName ?? ''}`,
    };
  });

  const connections: Record<string, { main: Array<Array<{ node: string; type: 'main'; index: number }>> }> = {};
  for (const edge of graph.edges) {
    const sourceName = idToName.get(edge.sourceId);
    const targetName = idToName.get(edge.targetId);
    if (!sourceName || !targetName) continue;
    if (!connections[sourceName]) {
      connections[sourceName] = { main: [[]] };
    }
    connections[sourceName].main[0].push({
      node: targetName,
      type: 'main',
      index: 0,
    });
  }

  return {
    name: workflowName,
    active: false,
    nodes: n8nNodes,
    connections,
    settings: {
      executionOrder: 'v1',
    },
    meta: {
      generatedBy: 'QSystem QTask Workflow Generator',
      generatedAt: new Date().toISOString(),
      mode: graph.mode,
    },
  };
}
