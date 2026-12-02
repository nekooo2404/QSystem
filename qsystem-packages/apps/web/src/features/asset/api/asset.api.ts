import type {
  AssetMaintenanceStatus,
  AssetStatus,
  AssignAssetInput,
  CreateAssetInput,
  CreateAssetMaintenanceInput,
  ReturnAssetInput,
} from '@qsystem/contracts';
import { apiFetch } from '../../../lib/api/client';

export interface AssetAssignmentDto {
  id: string;
  assigneeUserId: string | null;
  assigneeName: string;
  departmentName: string | null;
  assignedAt: string;
  returnedAt: string | null;
  conditionNote: string | null;
}

export interface AssetMaintenanceDto {
  id: string;
  title: string;
  vendorName: string | null;
  costVnd: number;
  maintenanceDate: string;
  status: AssetMaintenanceStatus;
  notes: string | null;
}

export interface AssetDto {
  id: string;
  code: string;
  name: string;
  category: string;
  serialNumber: string | null;
  status: AssetStatus;
  purchaseDate: string;
  purchaseCostVnd: number;
  salvageValueVnd: number;
  usefulLifeMonths: number;
  monthlyDepreciationVnd: number;
  accumulatedDepreciationVnd: number;
  netBookValueVnd: number;
  lastDepreciationMonth: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
  assignedDepartmentName: string | null;
  location: string | null;
  flowRequestId: string | null;
  purchaseOrderId: string | null;
  notes: string | null;
  assignments: AssetAssignmentDto[];
  maintenanceLogs: AssetMaintenanceDto[];
  createdAt: string;
}

export interface AssetSummaryDto {
  totalCount: number;
  assignedCount: number;
  availableCount: number;
  maintenanceCount: number;
  totalCostVnd: number;
  totalAccumulatedDepreciationVnd: number;
  totalNetBookValueVnd: number;
}

export interface AssetFlowSourceDto {
  id: string;
  code: string;
  title: string;
  amountVnd: number;
  requesterId: string;
  requesterName: string;
  departmentName: string | null;
  updatedAt: string;
}

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  AVAILABLE: 'Sẵn sàng',
  ASSIGNED: 'Đang cấp phát',
  MAINTENANCE: 'Đang bảo trì',
  RETIRED: 'Đã thanh lý',
};

export function formatAssetVnd(amount: number | null | undefined): string {
  if (amount == null) return '—';
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))} ₫`;
}

export async function listAssets(q?: string): Promise<{ items: AssetDto[]; summary: AssetSummaryDto }> {
  const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  return apiFetch<{ items: AssetDto[]; summary: AssetSummaryDto }>(`/api/v1/assets${qs}`, { useCache: false });
}

export async function listAssetSources(): Promise<{ flowRequests: AssetFlowSourceDto[] }> {
  return apiFetch<{ flowRequests: AssetFlowSourceDto[] }>('/api/v1/assets/sources', { useCache: false });
}

export async function createAsset(input: CreateAssetInput): Promise<{ ok: true; asset: AssetDto }> {
  return apiFetch<{ ok: true; asset: AssetDto }>('/api/v1/assets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function assignAsset(
  assetId: string,
  input: AssignAssetInput,
): Promise<{ ok: true; asset: AssetDto }> {
  return apiFetch<{ ok: true; asset: AssetDto }>(`/api/v1/assets/${encodeURIComponent(assetId)}/assign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function returnAsset(
  assetId: string,
  input: ReturnAssetInput = {},
): Promise<{ ok: true; asset: AssetDto }> {
  return apiFetch<{ ok: true; asset: AssetDto }>(`/api/v1/assets/${encodeURIComponent(assetId)}/return`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function addAssetMaintenance(
  assetId: string,
  input: CreateAssetMaintenanceInput,
): Promise<{ ok: true; asset: AssetDto }> {
  return apiFetch<{ ok: true; asset: AssetDto }>(`/api/v1/assets/${encodeURIComponent(assetId)}/maintenance`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function runMonthlyDepreciation(month: string): Promise<{
  ok: true;
  month: string;
  processedCount: number;
  totalDepreciatedVnd: number;
}> {
  return apiFetch('/api/v1/assets/depreciation/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ month }),
  });
}
