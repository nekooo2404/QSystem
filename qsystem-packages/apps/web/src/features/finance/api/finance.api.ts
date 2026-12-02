import type {
  CashAccountType,
  CashVoucherStatus,
  CashVoucherType,
  CreateCashAccountInput,
  CreateCashVoucherInput,
  CreateLinkedVoucherInput,
} from '@qsystem/contracts';
import { apiFetch } from '../../../lib/api/client';

export interface CashAccountDto {
  id: string;
  code: string;
  name: string;
  type: CashAccountType;
  bankName: string | null;
  accountNumber: string | null;
  openingBalanceVnd: number;
  currentBalanceVnd: number;
  isDefault: boolean;
  createdAt: string;
}

export interface CashAccountSummaryDto {
  totalBalanceVnd: number;
  cashBalanceVnd: number;
  bankBalanceVnd: number;
}

export interface CashVoucherDto {
  id: string;
  code: string;
  type: CashVoucherType;
  status: CashVoucherStatus;
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: CashAccountType;
  amountVnd: number;
  category: string;
  counterpartyName: string | null;
  description: string;
  voucherDate: string;
  referenceType: string | null;
  referenceId: string | null;
  referenceCode: string | null;
  balanceAfterVnd: number | null;
  approvedAt: string | null;
  postedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface CashVoucherSummaryDto {
  postedReceiptsVnd: number;
  postedPaymentsVnd: number;
  netCashflowVnd: number;
  pendingCount: number;
}

export interface FinanceLinkableSourcesDto {
  flowRequests: Array<{
    id: string;
    code: string;
    title: string;
    categoryName: string;
    requesterName: string;
    amountVnd: number;
    updatedAt: string;
  }>;
  salesInvoices: Array<{
    id: string;
    code: string;
    customerName: string;
    totalVnd: number;
    paidVnd: number;
    remainingVnd: number;
    status: string;
    createdAt: string;
  }>;
  purchaseOrders: Array<{
    id: string;
    code: string;
    title: string;
    supplierName: string;
    totalVnd: number;
    status: string;
    createdAt: string;
  }>;
  payrollPeriods: Array<{
    id: string;
    month: string;
    totalNetVnd: number;
    totalGrossVnd: number;
    status: string;
  }>;
}

export const VOUCHER_TYPE_LABELS: Record<CashVoucherType, string> = {
  RECEIPT: 'Phiếu thu',
  PAYMENT: 'Phiếu chi',
};

export const VOUCHER_STATUS_LABELS: Record<CashVoucherStatus, string> = {
  DRAFT: 'Nháp',
  APPROVED: 'Đã duyệt',
  POSTED: 'Đã ghi sổ',
  CANCELLED: 'Đã hủy',
};

export const ACCOUNT_TYPE_LABELS: Record<CashAccountType, string> = {
  CASH: 'Quỹ tiền mặt',
  BANK: 'Tài khoản ngân hàng',
};

export function formatFinanceVnd(amount: number | null | undefined): string {
  if (amount == null) return '—';
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))} ₫`;
}

export async function listCashAccounts(): Promise<{
  items: CashAccountDto[];
  summary: CashAccountSummaryDto;
}> {
  return apiFetch('/api/v1/finance/accounts', { useCache: false });
}

export async function createCashAccount(
  input: CreateCashAccountInput,
): Promise<{ ok: true; account: CashAccountDto }> {
  return apiFetch('/api/v1/finance/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function listCashVouchers(
  type?: CashVoucherType,
): Promise<{ items: CashVoucherDto[]; summary: CashVoucherSummaryDto }> {
  const qs = type ? `?type=${encodeURIComponent(type)}` : '';
  return apiFetch(`/api/v1/finance/vouchers${qs}`, { useCache: false });
}

export async function createCashVoucher(
  input: CreateCashVoucherInput,
): Promise<{ ok: true; voucher: CashVoucherDto }> {
  return apiFetch('/api/v1/finance/vouchers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function approveCashVoucher(voucherId: string): Promise<{ ok: true; voucher: CashVoucherDto }> {
  return apiFetch(`/api/v1/finance/vouchers/${encodeURIComponent(voucherId)}/approve`, { method: 'POST' });
}

export async function postCashVoucher(voucherId: string): Promise<{ ok: true; voucher: CashVoucherDto }> {
  return apiFetch(`/api/v1/finance/vouchers/${encodeURIComponent(voucherId)}/post`, { method: 'POST' });
}

export async function cancelCashVoucher(voucherId: string): Promise<{ ok: true; voucher: CashVoucherDto }> {
  return apiFetch(`/api/v1/finance/vouchers/${encodeURIComponent(voucherId)}/cancel`, { method: 'POST' });
}

export async function listFinanceSources(): Promise<FinanceLinkableSourcesDto> {
  return apiFetch('/api/v1/finance/sources', { useCache: false });
}

export async function linkFlowRequestToVoucher(
  requestId: string,
  input: CreateLinkedVoucherInput = {},
): Promise<{ ok: true; voucher: CashVoucherDto }> {
  return apiFetch(`/api/v1/finance/links/flow-requests/${encodeURIComponent(requestId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function linkSalesInvoiceToVoucher(
  invoiceId: string,
  input: CreateLinkedVoucherInput = {},
): Promise<{ ok: true; voucher: CashVoucherDto }> {
  return apiFetch(`/api/v1/finance/links/sales-invoices/${encodeURIComponent(invoiceId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function linkPurchaseOrderToVoucher(
  poId: string,
  input: CreateLinkedVoucherInput = {},
): Promise<{ ok: true; voucher: CashVoucherDto }> {
  return apiFetch(`/api/v1/finance/links/purchase-orders/${encodeURIComponent(poId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function linkPayrollPeriodToVoucher(
  periodId: string,
  input: CreateLinkedVoucherInput = {},
): Promise<{ ok: true; voucher: CashVoucherDto }> {
  return apiFetch(`/api/v1/finance/links/payroll-periods/${encodeURIComponent(periodId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
