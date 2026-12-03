import { z } from 'zod';

/** QSupply Phase 3 — Inventory (Weighted Average Cost) & Procurement (Suppliers, PR, PO) */

export const StockMovementTypeSchema = z.enum(['RECEIPT', 'ISSUE', 'ADJUSTMENT']);
export type StockMovementType = z.infer<typeof StockMovementTypeSchema>;

export const PurchaseRequestStatusSchema = z.enum([
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'CONVERTED',
  'REJECTED',
]);
export type PurchaseRequestStatus = z.infer<typeof PurchaseRequestStatusSchema>;

export const PurchaseOrderStatusSchema = z.enum([
  'DRAFT',
  'ORDERED',
  'RECEIVED',
  'CANCELLED',
]);
export type PurchaseOrderStatus = z.infer<typeof PurchaseOrderStatusSchema>;

export const CreateWarehouseSchema = z.object({
  code: z.string().trim().min(2).max(32),
  name: z.string().trim().min(2).max(160),
  location: z.string().trim().max(240).nullable().optional(),
  isDefault: z.boolean().default(false),
});
export type CreateWarehouseInput = z.infer<typeof CreateWarehouseSchema>;

export const CreateProductCatalogItemSchema = z.object({
  sku: z.string().trim().min(2).max(48),
  name: z.string().trim().min(2).max(200),
  category: z.string().trim().min(1).max(80).default('Hàng hóa'),
  unit: z.string().trim().min(1).max(32).default('Cái'),
  salePriceVnd: z.coerce.number().int().min(0).default(0),
  minStockQty: z.coerce.number().int().min(0).default(0),
  description: z.string().trim().max(1000).nullable().optional(),
});
export type CreateProductCatalogItemInput = z.infer<typeof CreateProductCatalogItemSchema>;

export const CreateStockMovementSchema = z.object({
  type: StockMovementTypeSchema,
  warehouseId: z.string().min(1),
  productId: z.string().min(1),
  quantity: z.coerce.number().int().refine((v) => v !== 0, 'Số lượng phải khác 0'),
  unitCostVnd: z.coerce.number().int().min(0).optional(),
  referenceType: z.string().trim().max(64).nullable().optional(),
  referenceId: z.string().trim().max(64).nullable().optional(),
  referenceCode: z.string().trim().max(64).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateStockMovementInput = z.infer<typeof CreateStockMovementSchema>;

export const CreateSupplierSchema = z.object({
  code: z.string().trim().min(2).max(40).optional(),
  name: z.string().trim().min(2).max(200),
  taxCode: z.string().trim().max(40).nullable().optional(),
  contactName: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().email().or(z.literal('')).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateSupplierInput = z.infer<typeof CreateSupplierSchema>;

export const PurchaseLineItemSchema = z.object({
  productId: z.string().min(1),
  sku: z.string().trim().max(48).optional(),
  name: z.string().trim().min(1).max(200),
  quantity: z.coerce.number().int().positive(),
  unitCostVnd: z.coerce.number().int().min(0),
});
export type PurchaseLineItemInput = z.infer<typeof PurchaseLineItemSchema>;

export const CreatePurchaseRequestSchema = z.object({
  projectId: z.string().min(1).optional(),
  title: z.string().trim().min(2).max(200),
  items: z.array(PurchaseLineItemSchema).min(1).max(100),
  flowRequestId: z.string().min(1).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreatePurchaseRequestInput = z.infer<typeof CreatePurchaseRequestSchema>;

export const CreatePurchaseOrderSchema = z.object({
  supplierId: z.string().min(1),
  purchaseRequestId: z.string().min(1).nullable().optional(),
  warehouseId: z.string().min(1).nullable().optional(),
  title: z.string().trim().min(2).max(200),
  items: z.array(PurchaseLineItemSchema).min(1).max(100),
  expectedDate: z.string().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreatePurchaseOrderInput = z.infer<typeof CreatePurchaseOrderSchema>;

export const IssueSalesOrderStockSchema = z.object({
  warehouseId: z.string().min(1),
  items: z.array(
    z.object({
      productId: z.string().min(1),
      quantity: z.coerce.number().int().positive(),
    }),
  ).min(1),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type IssueSalesOrderStockInput = z.infer<typeof IssueSalesOrderStockSchema>;
