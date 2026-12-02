import * as React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupplyWorkspace } from '../src/features/supply';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { SessionProvider } from '../src/lib/auth/session-context';
import { ThemeProvider } from '../src/lib/theme';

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

describe('QSupply Workspace UI', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/v1/supply/warehouses')) {
          return json(200, { items: [{ id: 'w-1', code: 'KHO-CHINH', name: 'Kho trung tâm', location: 'HN', isDefault: true }] });
        }
        if (url.includes('/api/v1/supply/products')) {
          return json(200, {
            items: [
              {
                id: 'p-1',
                sku: 'LAP-M4',
                name: 'MacBook Pro 14 M4',
                category: 'Thiết bị',
                unit: 'Cái',
                salePriceVnd: 45_000_000,
                minStockQty: 2,
                description: null,
                totalQty: 12,
                avgUnitCostVnd: 38_000_000,
                totalValueVnd: 456_000_000,
                isLowStock: false,
                balances: [],
                createdAt: '2026-12-01T08:00:00.000Z',
              },
            ],
          });
        }
        if (url.includes('/api/v1/supply/movements')) return json(200, { items: [] });
        if (url.includes('/api/v1/supply/suppliers')) return json(200, { items: [] });
        if (url.includes('/api/v1/supply/purchase-orders')) return json(200, { items: [] });
        return json(200, {});
      }),
    );
  });

  afterEach(() => {
    dismissToast();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders QSupply tabs, Weighted Average Cost inventory value, and SKU catalog cleanly', async () => {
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
          <SupplyWorkspace />
          <ToastRegion position="bottom-right" />
        </SessionProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByText('MacBook Pro 14 M4')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Hàng hóa & Tồn kho/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Xuất – Nhập – Tồn/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Nhà cung cấp/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Mua hàng \(PO\)/i })).toBeInTheDocument();
    expect(screen.getByText('Đủ tồn kho')).toBeInTheDocument();
  });
});
