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
  },
  {
    id: 't-3',
    code: 'TSK-103',
    title: 'Nghiệm thu & triển khai Go-Live',
    status: 'Cần làm',
    priority: 'Ưu tiên cao',
    dueDate: '2026-12-18',
    assigneeName: 'Lê Thu Hà',
    departmentName: 'Kỹ thuật',
    projectId: 'p-1',
    projectName: 'QSystem ERP',
    blockedByCount: 1,
    isOverdue: false,
  },
];

const SAMPLE_DEPS = [
  { id: 'd-1', fromTaskId: 't-1', toTaskId: 't-2' },
  { id: 'd-2', fromTaskId: 't-2', toTaskId: 't-3' },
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

  it('auto-generates layered n8n DAG, simulates bottlenecks, and exports valid n8n JSON', () => {
    const graph = generateTaskWorkflowGraph(SAMPLE_TASKS, SAMPLE_DEPS, 'auto');
    expect(graph.nodes).toHaveLength(5); // trigger + 3 tasks + output
    expect(graph.stats.explicitEdgeCount).toBe(2);

    const colOf = (id: string) => graph.nodes.find((n) => n.id === id)?.column;
    expect(colOf('__trigger__')).toBe(0);
    expect(colOf('t-1')).toBe(1);
    expect(colOf('t-2')).toBe(2);
    expect(colOf('t-3')).toBe(3);
    expect(colOf('__output__')).toBe(4);

    const sim = simulateWorkflowExecution(graph);
    expect(sim.nodeStates['t-1']).toBe('done');
    expect(sim.nodeStates['t-2']).toBe('running');
    expect(sim.nodeStates['t-3']).toBe('blocked');
    expect(sim.summary.blockedCount).toBe(1);

    const exported = buildN8nExportJson(graph, 'Test QTask n8n') as {
      name: string;
      nodes: Array<{ type: string }>;
      connections: Record<string, unknown>;
    };
    expect(exported.name).toBe('Test QTask n8n');
    expect(exported.nodes.some((n) => n.type === 'n8n-nodes-base.manualTrigger')).toBe(true);
    expect(exported.nodes.some((n) => n.type === 'n8n-nodes-base.httpRequest')).toBe(true);
    expect(Object.keys(exported.connections).length).toBeGreaterThanOrEqual(3);
  });

  it('renders interactive QTask Workflow canvas, runs simulation, and opens node inspector', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <TaskWorkflowCanvas />
        <ToastRegion position="bottom-right" />
      </ThemeProvider>,
    );

    expect(await screen.findByText('Khảo sát nghiệp vụ khách hàng')).toBeInTheDocument();
    expect(screen.getByText('Phát triển API Sổ quỹ')).toBeInTheDocument();
    expect(screen.getByText('Nghiệm thu & triển khai Go-Live')).toBeInTheDocument();

    // Run workflow simulation
    await user.click(screen.getByRole('button', { name: /Chạy thử luồng/i }));
    expect(await screen.findByText('Kết quả chạy thử luồng')).toBeInTheDocument();
    expect(screen.getAllByText('Bị chặn').length).toBeGreaterThanOrEqual(1);

    // Switch layout mode tab
    await user.click(screen.getByRole('tab', { name: /Luồng trạng thái/i }));
    expect(screen.getByText('Khảo sát nghiệp vụ khách hàng')).toBeInTheDocument();
  });
});
