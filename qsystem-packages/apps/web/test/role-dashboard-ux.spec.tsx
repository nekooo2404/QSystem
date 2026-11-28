import * as React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleDashboard } from '../src/components/qtask/RoleDashboard';
import type { TaskViewItem } from '../src/components/qtask/TaskDetailContent';

function makeTask(id: string, assigneeName: string, status: TaskViewItem['status'], overdue: boolean): TaskViewItem {
  return {
    id,
    code: `CV-${id}`,
    title: `Task ${id}`,
    assigneeId: `u-${assigneeName}`,
    assigneeName,
    dueDate: overdue ? '2025-01-01' : '2027-12-31',
    status,
    priority: 'Trung bình',
    isOverdue: overdue,
    project: 'QSystem',
    displayStatus: status,
    departmentName: 'Kỹ thuật',
  };
}

describe('Section 7 UI/UX: RoleDashboard Accurate KPIs & Per-Widget Error Recovery', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('7.1: Separates aggregate KPI counts from bounded preview slices (12 overdue != 5, 7 active members != 4)', () => {
    // 12 overdue tasks across 7 distinct assignees, 8 awaiting approval
    const tasks: TaskViewItem[] = Array.from({ length: 12 }, (_, i) =>
      makeTask(
        String(i + 1),
        `Member ${(i % 7) + 1}`,
        i < 8 ? 'Chờ duyệt' : 'Đang làm',
        true,
      ),
    );

    render(
      <RoleDashboard
        tasks={tasks}
        statTotal={12}
        statInProgress={4}
        statDone={0}
        statOverdue="12"
        completionPct={0}
        role="MANAGER"
        departmentName="Kỹ thuật"
        onSelectTask={vi.fn()}
        isOverdue={(t) => Boolean(t.isOverdue)}
      />,
    );

    // KPIs must show full aggregate totals (12 team total + 12 overdue, 8 pending approval, 7 active members), NOT sliced 5/4!
    expect(screen.getAllByText('12')).toHaveLength(2);
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(screen.getByText('7 người đang có việc')).toBeInTheDocument();
    // Preview subtitle clearly indicates 4/7 displayed
    expect(screen.getByText('Hiển thị 4/7 thành viên theo số việc đang mở.')).toBeInTheDocument();
  });

  it('7.2: Displays "—" and retry controls instead of fake "0 đ" when CRM API fails, and recovers on retry', async () => {
    let crmAttempts = 0;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('/api/org/crm/summary')) {
        crmAttempts += 1;
        if (crmAttempts === 1) {
          return new Response(JSON.stringify({ code: 'INTERNAL' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({ pipelineCents: 250_000_000_00, wonCents: 100_000_000_00, dealCount: 14 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const user = userEvent.setup();
    render(
      <RoleDashboard
        tasks={[]}
        statTotal={0}
        statInProgress={0}
        statDone={0}
        statOverdue="0"
        completionPct={0}
        role="EMPLOYEE"
        departmentName="Kinh doanh"
        onSelectTask={vi.fn()}
        isOverdue={() => false}
      />,
    );

    // Must show error status & retry button, NEVER "0 đ"
    const retryBtn = await screen.findByRole('button', { name: /Thử lại CRM \/ Doanh thu/i });
    expect(retryBtn).toBeInTheDocument();
    expect(screen.queryByText('0 đ')).not.toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);

    // Clicking retry recovers real KPI values
    await user.click(retryBtn);
    await waitFor(() => {
      expect(screen.getByText('14')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Thử lại CRM \/ Doanh thu/i })).not.toBeInTheDocument();
    });
  });
});
