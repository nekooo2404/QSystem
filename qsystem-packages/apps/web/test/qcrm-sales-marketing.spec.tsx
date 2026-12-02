import * as React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrmMarketingView } from '../src/components/qcrm/CrmMarketingView';
import { CrmSalesView } from '../src/components/qcrm/CrmSalesView';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { SessionProvider } from '../src/lib/auth/session-context';
import { ThemeProvider } from '../src/lib/theme';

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

describe('QCRM Phase 2: CrmSalesView & CrmMarketingView', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.includes('/api/v1/crm/quotes') && method === 'GET') {
          return json(200, {
            items: [
              {
                id: 'q-1',
                code: 'BG-202612-1001',
                customerId: 'c-1',
                customerName: 'Công ty Cổ phần Sao Việt',
                dealId: null,
                dealName: null,
                title: 'Báo giá gói ERP năm 2026',
                status: 'SENT',
                items: [],
                subtotalVnd: 20_000_000,
                taxVnd: 2_000_000,
                totalVnd: 22_000_000,
                validUntil: null,
                notes: null,
                createdAt: '2026-12-01T08:00:00.000Z',
                updatedAt: '2026-12-01T08:00:00.000Z',
              },
            ],
          });
        }
        if (url.includes('/api/v1/crm/quotes/q-1/convert-to-order') && method === 'POST') {
          return json(201, {
            ok: true,
            order: {
              id: 'o-1',
              code: 'DH-202612-2001',
              customerId: 'c-1',
              customerName: 'Công ty Cổ phần Sao Việt',
              dealId: null,
              quoteId: 'q-1',
              quoteCode: 'BG-202612-1001',
              title: 'Báo giá gói ERP năm 2026',
              status: 'CONFIRMED',
              items: [],
              subtotalVnd: 20_000_000,
              taxVnd: 2_000_000,
              totalVnd: 22_000_000,
              orderDate: '2026-12-02T08:00:00.000Z',
              expectedDeliveryDate: null,
              notes: null,
              invoiceCount: 0,
              createdAt: '2026-12-02T08:00:00.000Z',
            },
          });
        }
        if (url.includes('/api/v1/crm/orders')) return json(200, { items: [] });
        if (url.includes('/api/v1/crm/invoices')) return json(200, { items: [] });
        if (url.includes('/api/v1/crm/campaigns')) {
          return json(200, {
            items: [
              {
                id: 'm-1',
                code: 'MKT-202612-3001',
                name: 'Chiến dịch Ra mắt QSystem',
                channel: 'PAID_ADS',
                status: 'ACTIVE',
                budgetVnd: 30_000_000,
                spentVnd: 10_000_000,
                startDate: null,
                endDate: null,
                utmCampaign: 'launch_q4',
                description: null,
                ownerId: 'u-dir',
                leadsCount: 14,
                dealsCount: 4,
                wonDealsCount: 2,
                wonRevenueVnd: 80_000_000,
                roiPercent: 700,
                createdAt: '2026-12-01T08:00:00.000Z',
                updatedAt: '2026-12-01T08:00:00.000Z',
              },
            ],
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

  it('renders CrmSalesView and converts a Quote into a Sales Order in 1 click', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <SessionProvider me={DIRECTOR_ME}>
          <CrmSalesView customers={[]} opportunities={[]} />
          <ToastRegion position="bottom-right" />
        </SessionProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByText('Báo giá gói ERP năm 2026')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Chốt → Đơn hàng/i }));
    await waitFor(() => {
      expect(screen.getByText('Đã chốt')).toBeInTheDocument();
    });
  });

  it('renders CrmMarketingView with live Leads, Won Revenue, and ROI metrics', async () => {
    render(
      <ThemeProvider>
        <SessionProvider me={DIRECTOR_ME}>
          <CrmMarketingView />
          <ToastRegion position="bottom-right" />
        </SessionProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByText('Chiến dịch Ra mắt QSystem')).toBeInTheDocument();
    expect(screen.getByText(/ROI: 700%/i)).toBeInTheDocument();
    expect(screen.getByText(/14 KH · 4 cơ hội/i)).toBeInTheDocument();
  });
});
