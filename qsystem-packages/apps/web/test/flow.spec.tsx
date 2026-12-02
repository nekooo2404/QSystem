import * as React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FlowWorkspace } from '../src/features/flow';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { SessionProvider } from '../src/lib/auth/session-context';
import { ThemeProvider } from '../src/lib/theme';
import { formatRole } from '../src/lib/adapters/notifications.adapter';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_DEFINITIONS = [
  {
    id: 'def-exp',
    code: 'EXPENSE_CLAIM',
    name: 'Đề nghị thanh toán chi phí',
    category: 'EXPENSE_CLAIM',
    description: 'Quy trình duyệt thanh toán',
    allowSelfApproval: false,
    isActive: true,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
    steps: [
      {
        id: 'st-1',
        stepIndex: 0,
        name: 'Kế toán kiểm tra',
        requiredRole: 'ACCOUNTANT',
        minAmountVnd: null,
        allowDelegation: true,
      },
    ],
  },
];

const SAMPLE_REQUESTS = [
  {
    id: 'req-1',
    code: 'FLW-202612-1001',
    definitionId: 'def-exp',
    definitionCode: 'EXPENSE_CLAIM',
    definitionName: 'Đề nghị thanh toán chi phí',
    category: 'EXPENSE_CLAIM',
    title: 'Thanh toán tiếp khách tháng 12',
    description: 'Hóa đơn đỏ đầy đủ',
    amountVnd: 3_500_000,
    dueDate: null,
    metadata: null,
    requesterId: 'u-dir',
    requesterName: 'Quản trị viên QTS',
    requesterEmail: 'admin@qtsgroup.vn',
    requesterRole: 'DIRECTOR',
    departmentId: null,
    departmentName: 'Toàn công ty',
    status: 'PENDING',
    currentStepIndex: 0,
    canAct: true,
    canCancel: true,
    actingForUserId: null,
    decidedAt: null,
    createdAt: '2026-12-02T09:00:00.000Z',
    updatedAt: '2026-12-02T09:00:00.000Z',
    steps: [
      {
        id: 'step-1',
        stepIndex: 0,
        name: 'Kế toán kiểm tra',
        requiredRole: 'ACCOUNTANT',
        allowDelegation: true,
        status: 'PENDING',
        actorId: null,
        actorName: null,
        actingForUserId: null,
        comment: null,
        decidedAt: null,
      },
    ],
  },
];

describe('QFlow Workspace & 9-Role Vietnamese Formatting', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.includes('/api/me')) {
          return json(200, {
            id: 'u-dir',
            email: 'admin@qtsgroup.vn',
            name: 'Quản trị viên QTS',
            role: 'DIRECTOR',
            departmentId: null,
            managedDepartmentIds: [],
          });
        }
        if (url.includes('/api/v1/flow/definitions')) {
          return json(200, { items: SAMPLE_DEFINITIONS });
        }
        if (url.includes('/api/v1/flow/requests') && method === 'GET') {
          return json(200, { items: SAMPLE_REQUESTS });
        }
        if (url.includes('/api/v1/flow/requests/req-1/decide') && method === 'POST') {
          return json(200, {
            ok: true,
            request: {
              ...SAMPLE_REQUESTS[0],
              status: 'APPROVED',
              canAct: false,
              canCancel: false,
            },
          });
        }
        if (url.includes('/api/v1/flow/delegations')) {
          return json(200, []);
        }
        if (url.includes('/api/org/users')) {
          return json(200, []);
        }
        return json(200, {});
      }),
    );
  });

  afterEach(() => {
    dismissToast();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('formats all 9 enterprise roles in natural Vietnamese without leaking raw enums', () => {
    expect(formatRole('DIRECTOR')).toBe('Giám đốc');
    expect(formatRole('MANAGER')).toBe('Quản lý');
    expect(formatRole('EMPLOYEE')).toBe('Nhân viên');
    expect(formatRole('HR')).toBe('Nhân sự (HR)');
    expect(formatRole('ACCOUNTANT')).toBe('Kế toán');
    expect(formatRole('WAREHOUSE')).toBe('Thủ kho');
    expect(formatRole('BUYER')).toBe('Mua hàng');
    expect(formatRole('ASSET_MANAGER')).toBe('Quản lý tài sản');
    expect(formatRole('MARKETER')).toBe('Marketing');
  });

  it('renders QFlow tabs, KPIs, and approves a pending request cleanly', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <SessionProvider
          me={{
            id: 'u-dir',
            email: 'admin@qtsgroup.vn',
            name: 'Quản trị viên QTS',
            role: 'DIRECTOR',
            departmentId: null,
            managedDepartmentIds: [],
          }}
        >
          <FlowWorkspace />
          <ToastRegion position="bottom-right" />
        </SessionProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByText('Thanh toán tiếp khách tháng 12')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Đơn của tôi/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Chờ tôi duyệt/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Ủy quyền duyệt/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Cấu hình quy trình/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Duyệt' }));
    await waitFor(() => {
      expect(screen.getAllByText('Đã duyệt').length).toBeGreaterThanOrEqual(1);
    });
  });
});
