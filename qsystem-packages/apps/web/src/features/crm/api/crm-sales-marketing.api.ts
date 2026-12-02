import type {
  CreateMarketingCampaignInput,
  CreateSalesInvoiceInput,
  CreateSalesOrderInput,
  CreateSalesQuoteInput,
  MarketingCampaignStatus,
  MarketingChannel,
  RecordSalesInvoicePaymentInput,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesQuoteStatus,
  UpdateMarketingCampaignInput,
} from '@qsystem/contracts';
import { apiFetch } from '../../../lib/api/client';

export interface SalesLineItemDto {
  name: string;
  sku: string | null;
  quantity: number;
  unitPriceVnd: number;
  discountVnd: number;
  totalVnd: number;
}

export interface SalesQuoteDto {
  id: string;
  code: string;
  customerId: string;
  customerName: string;
  dealId: string | null;
  dealName: string | null;
  title: string;
  status: SalesQuoteStatus;
  items: SalesLineItemDto[];
  subtotalVnd: number;
  taxVnd: number;
  totalVnd: number;
  validUntil: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderDto {
  id: string;
  code: string;
  customerId: string;
  customerName: string;
  dealId: string | null;
  quoteId: string | null;
  quoteCode: string | null;
  title: string;
  status: SalesOrderStatus;
  items: SalesLineItemDto[];
  subtotalVnd: number;
  taxVnd: number;
  totalVnd: number;
  orderDate: string;
  expectedDeliveryDate: string | null;
  notes: string | null;
  invoiceCount: number;
  createdAt: string;
}

export interface SalesInvoiceDto {
  id: string;
  code: string;
  customerId: string;
  customerName: string;
  orderId: string | null;
  orderCode: string | null;
  title: string;
  status: SalesInvoiceStatus;
  totalVnd: number;
  paidVnd: number;
  remainingVnd: number;
  issuedAt: string;
  dueAt: string | null;
  paidAt: string | null;
  notes: string | null;
}

export interface MarketingCampaignDto {
  id: string;
  code: string;
  name: string;
  channel: MarketingChannel;
  status: MarketingCampaignStatus;
  budgetVnd: number;
  spentVnd: number;
  startDate: string | null;
  endDate: string | null;
  utmCampaign: string | null;
  description: string | null;
  ownerId: string | null;
  leadsCount: number;
  dealsCount: number;
  wonDealsCount: number;
  wonRevenueVnd: number;
  roiPercent: number | null;
  createdAt: string;
  updatedAt: string;
}

export const MARKETING_CHANNEL_LABELS: Record<MarketingChannel, string> = {
  EMAIL: 'Email Marketing',
  SOCIAL: 'Mạng xã hội',
  PAID_ADS: 'Quảng cáo trả phí',
  EVENT: 'Sự kiện / Hội thảo',
  SEO: 'SEO / Nội dung',
  REFERRAL: 'Giới thiệu đối tác',
  OTHER: 'Kênh khác',
};

export const MARKETING_STATUS_LABELS: Record<MarketingCampaignStatus, string> = {
  PLANNED: 'Lên kế hoạch',
  ACTIVE: 'Đang chạy',
  PAUSED: 'Tạm dừng',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
};

export const QUOTE_STATUS_LABELS: Record<SalesQuoteStatus, string> = {
  DRAFT: 'Nháp',
  SENT: 'Đã gửi KH',
  ACCEPTED: 'Đã chốt',
  REJECTED: 'Từ chối',
  EXPIRED: 'Hết hạn',
};

export const ORDER_STATUS_LABELS: Record<SalesOrderStatus, string> = {
  DRAFT: 'Nháp',
  CONFIRMED: 'Đã xác nhận',
  FULFILLING: 'Đang giao hàng',
  DELIVERED: 'Đã giao đủ',
  CANCELLED: 'Đã hủy',
};

export const INVOICE_STATUS_LABELS: Record<SalesInvoiceStatus, string> = {
  UNPAID: 'Chưa thanh toán',
  PARTIAL: 'Thanh toán một phần',
  PAID: 'Đã thanh toán',
  OVERDUE: 'Quá hạn',
  CANCELLED: 'Đã hủy',
};

export function formatCrmVnd(amount: number | null | undefined): string {
  if (amount == null) return '—';
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))} ₫`;
}

export async function listMarketingCampaigns(params?: {
  status?: MarketingCampaignStatus;
  q?: string;
}): Promise<{ items: MarketingCampaignDto[] }> {
  const sp = new URLSearchParams();
  if (params?.status) sp.set('status', params.status);
  if (params?.q?.trim()) sp.set('q', params.q.trim());
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  return apiFetch<{ items: MarketingCampaignDto[] }>(`/api/v1/crm/campaigns${qs}`, { useCache: false });
}

export async function createMarketingCampaign(
  input: CreateMarketingCampaignInput,
): Promise<{ ok: true; campaign: MarketingCampaignDto }> {
  return apiFetch<{ ok: true; campaign: MarketingCampaignDto }>('/api/v1/crm/campaigns', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function updateMarketingCampaign(
  id: string,
  input: UpdateMarketingCampaignInput,
): Promise<{ ok: true; campaign: Partial<MarketingCampaignDto> }> {
  return apiFetch<{ ok: true; campaign: Partial<MarketingCampaignDto> }>(
    `/api/v1/crm/campaigns/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export async function deleteMarketingCampaign(id: string): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/api/v1/crm/campaigns/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function listSalesQuotes(): Promise<{ items: SalesQuoteDto[] }> {
  return apiFetch<{ items: SalesQuoteDto[] }>('/api/v1/crm/quotes', { useCache: false });
}

export async function createSalesQuote(
  input: CreateSalesQuoteInput,
): Promise<{ ok: true; quote: SalesQuoteDto }> {
  return apiFetch<{ ok: true; quote: SalesQuoteDto }>('/api/v1/crm/quotes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function convertSalesQuoteToOrder(
  quoteId: string,
): Promise<{ ok: true; order: SalesOrderDto }> {
  return apiFetch<{ ok: true; order: SalesOrderDto }>(
    `/api/v1/crm/quotes/${encodeURIComponent(quoteId)}/convert-to-order`,
    { method: 'POST' },
  );
}

export async function listSalesOrders(): Promise<{ items: SalesOrderDto[] }> {
  return apiFetch<{ items: SalesOrderDto[] }>('/api/v1/crm/orders', { useCache: false });
}

export async function createSalesOrder(
  input: CreateSalesOrderInput,
): Promise<{ ok: true; order: SalesOrderDto }> {
  return apiFetch<{ ok: true; order: SalesOrderDto }>('/api/v1/crm/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function updateSalesOrderStatus(
  orderId: string,
  status: SalesOrderStatus,
): Promise<{ ok: true; order: { id: string; code: string; status: SalesOrderStatus; totalVnd: number } }> {
  return apiFetch<{ ok: true; order: { id: string; code: string; status: SalesOrderStatus; totalVnd: number } }>(
    `/api/v1/crm/orders/${encodeURIComponent(orderId)}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    },
  );
}

export async function createSalesInvoiceFromOrder(
  orderId: string,
): Promise<{ ok: true; invoice: SalesInvoiceDto }> {
  return apiFetch<{ ok: true; invoice: SalesInvoiceDto }>(
    `/api/v1/crm/orders/${encodeURIComponent(orderId)}/create-invoice`,
    { method: 'POST' },
  );
}

export async function listSalesInvoices(): Promise<{ items: SalesInvoiceDto[] }> {
  return apiFetch<{ items: SalesInvoiceDto[] }>('/api/v1/crm/invoices', { useCache: false });
}

export async function createSalesInvoice(
  input: CreateSalesInvoiceInput,
): Promise<{ ok: true; invoice: SalesInvoiceDto }> {
  return apiFetch<{ ok: true; invoice: SalesInvoiceDto }>('/api/v1/crm/invoices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function recordSalesInvoicePayment(
  invoiceId: string,
  input: RecordSalesInvoicePaymentInput,
): Promise<{ ok: true; invoice: SalesInvoiceDto }> {
  return apiFetch<{ ok: true; invoice: SalesInvoiceDto }>(
    `/api/v1/crm/invoices/${encodeURIComponent(invoiceId)}/payments`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}
