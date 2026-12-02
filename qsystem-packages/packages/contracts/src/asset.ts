import { z } from 'zod';

export const AssetStatusSchema = z.enum(['AVAILABLE', 'ASSIGNED', 'MAINTENANCE', 'RETIRED']);
export type AssetStatus = z.infer<typeof AssetStatusSchema>;

export const AssetMaintenanceStatusSchema = z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED']);
export type AssetMaintenanceStatus = z.infer<typeof AssetMaintenanceStatusSchema>;

export const CreateAssetSchema = z.object({
  code: z.string().trim().min(2).max(40).optional(),
  name: z.string().trim().min(2, 'Tên tài sản tối thiểu 2 ký tự').max(200),
  category: z.string().trim().min(1).max(80).default('Thiết bị CNTT'),
  serialNumber: z.string().trim().max(100).nullable().optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày mua phải đúng định dạng YYYY-MM-DD'),
  purchaseCostVnd: z.number().int().nonnegative(),
  salvageValueVnd: z.number().int().nonnegative().default(0),
  usefulLifeMonths: z.number().int().min(1).max(600).default(36),
  location: z.string().trim().max(160).nullable().optional(),
  flowRequestId: z.string().trim().min(1).nullable().optional(),
  purchaseOrderId: z.string().trim().min(1).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateAssetInput = z.infer<typeof CreateAssetSchema>;

export const AssignAssetSchema = z.object({
  assigneeUserId: z.string().trim().min(1).nullable().optional(),
  assigneeName: z.string().trim().min(2, 'Vui lòng nhập tên người nhận').max(160),
  departmentName: z.string().trim().max(160).nullable().optional(),
  location: z.string().trim().max(160).nullable().optional(),
  conditionNote: z.string().trim().max(500).nullable().optional(),
});
export type AssignAssetInput = z.infer<typeof AssignAssetSchema>;

export const ReturnAssetSchema = z.object({
  conditionNote: z.string().trim().max(500).nullable().optional(),
  location: z.string().trim().max(160).nullable().optional(),
});
export type ReturnAssetInput = z.infer<typeof ReturnAssetSchema>;

export const CreateAssetMaintenanceSchema = z.object({
  title: z.string().trim().min(2, 'Vui lòng nhập nội dung bảo trì').max(200),
  vendorName: z.string().trim().max(160).nullable().optional(),
  costVnd: z.number().int().nonnegative().default(0),
  maintenanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày bảo trì phải đúng định dạng YYYY-MM-DD'),
  status: AssetMaintenanceStatusSchema.default('COMPLETED'),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateAssetMaintenanceInput = z.infer<typeof CreateAssetMaintenanceSchema>;

export const RunMonthlyDepreciationSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Kỳ khấu hao phải đúng định dạng YYYY-MM'),
});
export type RunMonthlyDepreciationInput = z.infer<typeof RunMonthlyDepreciationSchema>;
