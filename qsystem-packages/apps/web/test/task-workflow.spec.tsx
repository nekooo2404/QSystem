import * as React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildN8nExportJson,
  generateTaskWorkflowGraph,
  simulateWorkflowExecution,
  TaskWorkflowCanvas,
  type WorkflowTaskItem,
} from '../src/features/task';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { ThemeProvider } from '../src/lib/theme';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_TASKS: WorkflowTaskItem[] = [
  {
    id: 't-1',
    code: 'TSK-101',
    title: 'Khảo sát nghiệp vụ khách hàng',
    status: 'Hoàn thành',
    priority: 'Ưu tiên cao',
    dueDate: '2026-12-05',
    assigneeName: 'Nguyễn Minh Anh',
    departmentName: 'Kỹ thuật',
    projectId: 'p-1',
    projectName: 'QSystem ERP',
    blockedByCount: 0,
    isOverdue: false,
    checklistItems: [
      { id: 'c-1', title: 'Phỏng vấn trưởng bộ phận', isDone: true },
    ],
  },
  {
    id: 't-2',
    code: 'TSK-102',
    title: 'Phát triển API Sổ quỹ',
    status: 'Đang làm',
    priority: 'Trung bình',
    dueDate: '2026-12-10',
    assigneeName: 'Trần Quốc Bảo',
    departmentName: 'Kỹ thuật',
    projectId: 'p-1',
    projectName: 'QSystem ERP',
    blockedByCount: 0,
    isOverdue: false,
    checklistItems: [
      { id: 'c-2', title: 'Viết endpoint thu chi', isDone: false },
    ],
  },
  {
    id: 't-3',
    code: 'TSK-103',
    title: 'Kiểm thử API Sổ quỹ',
    status: 'Cần làm',
    priority: 'Ưu tiên cao',
    dueDate: '2026-12-18',
    assigneeName: 'Lê Thu Hà',
    departmentName: 'Kỹ thuật',
    projectId: 'p-1',
    projectName: 'QSystem ERP',
    parentTaskId: 't-2',
    blockedByCount: 1,
    isOverdue: false,
  },
  {
    id: 't-4',
    code: 'TSK-104',
    title: '[Điều kiện] Ký biên bản test UAT',
    status: 'Cần làm',
    priority: 'Trung bình',
    dueDate: '2026-12-17',
    assigneeName: 'Lê Thu Hà',
    departmentName: 'Kỹ thuật',
    projectId: 'p-1',
    projectName: 'QSystem ERP',
    parentTaskId: 't-3',
    blockedByCount: 0,
    isOverdue: false,
  },
];

const SAMPLE_DEPS = [
  { id: 'd-1', fromTaskId: 't-1', toTaskId: 't-2' },
  { id: 'd-cond-1', fromTaskId: 't-4', toTaskId: 't-3' },
];

describe('QTask n8n Workflow Engine & Canvas', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/v1/tasks/workflow-graph')) {
          return json(200, {
            tasks: SAMPLE_TASKS,
            dependencies: SAMPLE_DEPS,
            projects: [{ id: 'p-1', name: 'QSystem ERP' }],
            departments: [{ id: 'dept-1', name: 'Kỹ thuật' }],
            generatedAt: '2026-12-03T03:00:00.000Z',
          });
        }
        return json(200, { ok: true });
      }),
    );
  });

  afterEach(() => {
    dismissToast();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('auto-generates Project -> Task -> Subtask -> Condition branch n8n DAG and exports valid n8n JSON', () => {
    const graph = generateTaskWorkflowGraph(SAMPLE_TASKS, SAMPLE_DEPS, 'auto');
    // 1 project + 2 parent tasks (t-1, t-2) + 1 subtask (t-3) + 1 condition sub-item (t-4) + 2 checklist items = 7 nodes
    expect(graph.nodes).toHaveLength(7);
    expect(graph.stats.explicitEdgeCount).toBe(4); // d-1 + d-cond-1 + parent(t-3) + parent(t-4)

    const colOf = (id: string) => graph.nodes.find((n) => n.id === id)?.column;
    expect(colOf('__project__:proj:p-1')).toBe(0);
    expect(colOf('t-1')).toBe(1);
    expect(colOf('t-2')).toBe(2);
    expect(colOf('t-3')).toBe(3);
    expect(colOf('t-4')).toBe(4);
    expect(graph.nodes.find((n) => n.id === 't-4')?.isCondition).toBe(true);
    expect(colOf('__chk__:c-2')).toBe(3);

    const sim = simulateWorkflowExecution(graph);
    expect(sim.nodeStates['t-1']).toBe('done');
    expect(sim.nodeStates['t-2']).toBe('running');
    expect(sim.nodeStates['t-3']).toBe('blocked');
    expect(sim.summary.blockedCount).toBe(2);

    const exported = buildN8nExportJson(graph, 'Test QTask n8n') as {
      name: string;
      nodes: Array<{ type: string }>;
      connections: Record<string, unknown>;
    };
    expect(exported.name).toBe('Test QTask n8n');
    expect(exported.nodes.some((n) => n.type === 'n8n-nodes-base.manualTrigger')).toBe(true);
    expect(exported.nodes.some((n) => n.type === 'n8n-nodes-base.httpRequest')).toBe(true);
    expect(Object.keys(exported.connections).length).toBeGreaterThanOrEqual(4);
  });

  it('renders interactive Project -> Task -> Subtask -> Condition canvas cleanly', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <TaskWorkflowCanvas />
        <ToastRegion position="bottom-right" />
      </ThemeProvider>,
    );

    expect((await screen.findAllByText('Khảo sát nghiệp vụ khách hàng')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Phát triển API Sổ quỹ').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Kiểm thử API Sổ quỹ').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId('workflow-node-__project__:proj:p-1')).toHaveTextContent('QSystem ERP');
    expect(screen.getByTestId('workflow-node-t-1')).toHaveTextContent('TSK-101');
    expect(screen.getByTestId('workflow-node-t-3')).toHaveTextContent('TSK-103');
    expect(screen.getByTestId('workflow-node-t-4')).toHaveTextContent('Điều kiện');
    expect(screen.getByTestId('workflow-node-__chk__:c-2')).toHaveTextContent('Viết endpoint thu chi');
    expect(screen.getByRole('tab', { name: 'Luồng dự án' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Luồng trạng thái/i })).toBeNull();

    // Quick-add subtask/condition button on subtask node opens pre-configured modal
    await user.click(screen.getByRole('button', { name: 'Thêm nhánh con hoặc điều kiện cho Kiểm thử API Sổ quỹ' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Đóng' }).length).toBeGreaterThanOrEqual(2);
  });
});
