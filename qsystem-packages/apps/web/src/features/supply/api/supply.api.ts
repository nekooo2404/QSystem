import type {
  CreateProductCatalogItemInput,
  CreatePurchaseOrderInput,
  CreateStockMovementInput,
  CreateSupplierInput,
  PurchaseOrderStatus,
  StockMovementType,
} from '@qsystem/contracts';
import { apiFetch } from '../../../lib/api/client';

export interface WarehouseDto {
  id: string;
  code: string;
  name: string;
  location: string | null;
  isDefault: boolean;
}

export interface ProductCatalogDto {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  salePriceVnd: number;
  minStockQty: number;
  description: string | null;
  totalQty: number;
  avgUnitCostVnd: number;
  totalValueVnd: number;
  isLowStock: boolean;
  balances: Array<{
    warehouseId: string;
    warehouseName: string;
    quantityOnHand: number;
    avgUnitCostVnd: number;
  }>;
  createdAt: string;
}

export interface StockMovementDto {
  id: string;
  code: string;
  type: StockMovementType;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productSku: string;
  productName: string;
  unit: string;
  quantityDelta: number;
  unitCostVnd: number;
  totalCostVnd: number;
  balanceAfter: number;
  avgCostAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  referenceCode: string | null;
  notes: string | null;
  createdAt: string;
}

export interface SupplierDto {
  id: string;
  code: string;
  name: string;
  taxCode: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  orderCount: number;
  createdAt: string;
}

export interface PurchaseOrderDto {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  purchaseRequestId: string | null;
  warehouseId: string | null;
  title: string;
  status: PurchaseOrderStatus;
  items: Array<{
    productId: string;
    sku?: string;
    name: string;
    quantity: number;
    unitCostVnd: number;
  }>;
  totalVnd: number;
  expectedDate: string | null;
  receivedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  RECEIPT: 'Nhập kho',
  ISSUE: 'Xuất kho',
  ADJUSTMENT: 'Kiểm kê / Điều chỉnh',
};

export const PO_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  DRAFT: 'Nháp',
  ORDERED: 'Đã đặt hàng',
  RECEIVED: 'Đã nhập kho',
  CANCELLED: 'Đã hủy',
};

export function formatSupplyVnd(amount: number | null | undefined): string {
  if (amount == null) return '—';
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))} ₫`;
}

export async function listWarehouses(): Promise<{ items: WarehouseDto[] }> {
  return apiFetch<{ items: WarehouseDto[] }>('/api/v1/supply/warehouses', { useCache: false });
}

export async function listProducts(q?: string): Promise<{ items: ProductCatalogDto[] }> {
  const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  return apiFetch<{ items: ProductCatalogDto[] }>(`/api/v1/supply/products${qs}`, { useCache: false });
}

export async function createProduct(
  input: CreateProductCatalogItemInput,
): Promise<{ ok: true; product: ProductCatalogDto }> {
  return apiFetch<{ ok: true; product: ProductCatalogDto }>('/api/v1/supply/products', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function listStockMovements(type?: StockMovementType): Promise<{ items: StockMovementDto[] }> {
  const qs = type ? `?type=${encodeURIComponent(type)}` : '';
  return apiFetch<{ items: StockMovementDto[] }>(`/api/v1/supply/movements${qs}`, { useCache: false });
}

export async function createStockMovement(
  input: CreateStockMovementInput,
): Promise<{ ok: true; movement: StockMovementDto }> {
  return apiFetch<{ ok: true; movement: StockMovementDto }>('/api/v1/supply/movements', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function listSuppliers(): Promise<{ items: SupplierDto[] }> {
  return apiFetch<{ items: SupplierDto[] }>('/api/v1/supply/suppliers', { useCache: false });
}

export async function createSupplier(
  input: CreateSupplierInput,
): Promise<{ ok: true; supplier: SupplierDto }> {
  return apiFetch<{ ok: true; supplier: SupplierDto }>('/api/v1/supply/suppliers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function listPurchaseOrders(): Promise<{ items: PurchaseOrderDto[] }> {
  return apiFetch<{ items: PurchaseOrderDto[] }>('/api/v1/supply/purchase-orders', { useCache: false });
}

export async function createPurchaseOrder(
  input: CreatePurchaseOrderInput,
): Promise<{ ok: true; purchaseOrder: PurchaseOrderDto }> {
  return apiFetch<{ ok: true; purchaseOrder: PurchaseOrderDto }>('/api/v1/supply/purchase-orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function receivePurchaseOrder(
  poId: string,
  warehouseId?: string,
): Promise<{ ok: true; purchaseOrder: { id: string; code: string; status: PurchaseOrderStatus; receivedAt: string | null }; movements: StockMovementDto[] }> {
  return apiFetch(`/api/v1/supply/purchase-orders/${encodeURIComponent(poId)}/receive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(warehouseId ? { warehouseId } : {}),
  });
}

export async function issueStockForSalesOrder(
  orderId: string,
  input: {
    warehouseId?: string;
    items: Array<{ productId: string; quantity: number }>;
    notes?: string;
  },
): Promise<{ ok: true; orderCode: string; movements: StockMovementDto[] }> {
  return apiFetch(`/api/v1/supply/sales-orders/${encodeURIComponent(orderId)}/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
