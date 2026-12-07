import * as React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetWorkspace } from '../src/features/asset';
import { FinanceWorkspace } from '../src/features/finance';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { SessionProvider } from '../src/lib/auth/session-context';
import { ThemeProvider } from '../src/lib/theme';

let mockSearchParams = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => mockSearchParams,
}));

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const DIRECTOR_ME = {
  id: 'u-dir',
  email: 'admin@qtsgroup.vn',
  name: 'Quản trị viên QTS',
  role: 'DIRECTOR' as const,
  departmentId: null,
  managedDepartmentIds: [],
};

describe('Phase 4 UI: QAsset & QFinance Workspaces', () => {
  beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/v1/assets/sources')) {
          return json(200, { flowRequests: [] });
        }
        if (url.includes('/api/v1/assets')) {
          return json(200, {
            items: [
              {
                id: 'a-1',
                code: 'TS-MBP01',
                name: 'MacBook Pro 14 M4',
                category: 'Thiết bị CNTT',
                serialNumber: 'SN-1234',
                status: 'ASSIGNED',
                purchaseDate: '2026-12-01',
                purchaseCostVnd: 36_000_000,
                salvageValueVnd: 0,
                usefulLifeMonths: 36,
                monthlyDepreciationVnd: 1_000_000,
                accumulatedDepreciationVnd: 1_000_000,
                netBookValueVnd: 35_000_000,
                lastDepreciationMonth: '2026-12',
                assignedUserId: 'u-emp',
                assignedUserName: 'Nguyễn Minh Anh',
                assignedDepartmentName: 'Phòng Kỹ thuật',
                location: 'Văn phòng HN',
                flowRequestId: null,
                purchaseOrderId: null,
                notes: null,
                assignments: [],
                maintenanceLogs: [],
                createdAt: '2026-12-01T08:00:00.000Z',
              },
            ],
            summary: {
              totalCount: 1,
              assignedCount: 1,
              availableCount: 0,
              maintenanceCount: 0,
              totalCostVnd: 36_000_000,
              totalAccumulatedDepreciationVnd: 1_000_000,
              totalNetBookValueVnd: 35_000_000,
            },
          });
        }
        if (url.includes('/api/v1/finance/accounts')) {
          return json(200, {
            items: [
              {
                id: 'acc-1',
                code: 'TM-VND',
                name: 'Quỹ tiền mặt công ty',
                type: 'CASH',
                bankName: null,
                accountNumber: null,
                openingBalanceVnd: 10_000_000,
                currentBalanceVnd: 25_000_000,
                isDefault: true,
                createdAt: '2026-12-01T08:00:00.000Z',
              },
            ],
            summary: {
              totalBalanceVnd: 25_000_000,
              cashBalanceVnd: 25_000_000,
              bankBalanceVnd: 0,
            },
          });
        }
        if (url.includes('/api/v1/finance/vouchers')) {
          return json(200, {
            items: [
              {
                id: 'v-1',
                code: 'PT-0001',
                type: 'RECEIPT',
                status: 'POSTED',
                accountId: 'acc-1',
                accountCode: 'TM-VND',
                accountName: 'Quỹ tiền mặt công ty',
                accountType: 'CASH',
                amountVnd: 15_000_000,
                category: 'Thu tiền bán hàng (QCRM)',
                counterpartyName: 'Công ty Minh Phát',
                description: 'Thu tiền hóa đơn HD-001',
                voucherDate: '2026-12-02T08:00:00.000Z',
                referenceType: 'SALES_INVOICE',
                referenceId: 'inv-1',
                referenceCode: 'HD-001',
                balanceAfterVnd: 25_000_000,
                approvedAt: '2026-12-02T08:00:00.000Z',
                postedAt: '2026-12-02T08:00:00.000Z',
                notes: null,
                createdAt: '2026-12-02T08:00:00.000Z',
              },
            ],
            summary: {
              postedReceiptsVnd: 15_000_000,
              postedPaymentsVnd: 0,
              netCashflowVnd: 15_000_000,
              pendingCount: 0,
            },
          });
        }
        if (url.includes('/api/v1/finance/sources')) {
          return json(200, {
            flowRequests: [],
            salesInvoices: [],
            purchaseOrders: [],
            payrollPeriods: [],
          });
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

  it('renders QAsset workspace with asset list, assignee, and depreciation KPIs', async () => {
    render(
      <ThemeProvider>
        <SessionProvider me={DIRECTOR_ME}>
          <AssetWorkspace />
          <ToastRegion position="bottom-right" />
        </SessionProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByText('MacBook Pro 14 M4')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Minh Anh')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Danh sách tài sản/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Khấu hao đường thẳng/i })).toBeInTheDocument();
    expect(screen.getByText('Đang cấp phát')).toBeInTheDocument();
  });

  it('renders QFinance workspace with cashbook balance, vouchers, and cross-module link tab', async () => {
    render(
      <ThemeProvider>
        <SessionProvider me={DIRECTOR_ME}>
          <FinanceWorkspace />
          <ToastRegion position="bottom-right" />
        </SessionProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByText('Thu tiền hóa đơn HD-001')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Phiếu Thu \/ Chi/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Sổ quỹ & Tài khoản/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Liên thông chứng từ/i })).toBeInTheDocument();
    expect(screen.getByText('Đã ghi sổ')).toBeInTheDocument();
    expect(screen.queryByLabelText('Tổng quan sổ quỹ và dòng tiền')).toBeNull();
  });

  it('renders dedicated Tổng quan KPI strip only on muc=tong-quan for QAsset and QFinance', async () => {
    mockSearchParams = new URLSearchParams('muc=tong-quan');
    const { unmount } = render(
      <ThemeProvider>
        <SessionProvider me={DIRECTOR_ME}>
          <AssetWorkspace />
          <ToastRegion position="bottom-right" />
        </SessionProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByLabelText('Tổng quan quản lý tài sản')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Tổng quan' })).toBeInTheDocument();
    unmount();

    render(
      <ThemeProvider>
        <SessionProvider me={DIRECTOR_ME}>
          <FinanceWorkspace />
          <ToastRegion position="bottom-right" />
        </SessionProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByLabelText('Tổng quan sổ quỹ và dòng tiền')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Tổng quan' })).toBeInTheDocument();
  });
});
