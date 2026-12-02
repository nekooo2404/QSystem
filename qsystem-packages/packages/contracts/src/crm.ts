import { z } from 'zod';

export const CrmSegmentSchema = z.enum(['enterprise', 'individual']);
export type CrmSegmentDto = z.infer<typeof CrmSegmentSchema>;

export const CrmStageSchema = z.enum(['Mới', 'Tiềm năng', 'Đàm phán', 'Đang chăm sóc']);
export type CrmStageDto = z.infer<typeof CrmStageSchema>;

export const CrmDealStageSchema = z.enum([
  'Tiếp cận',
  'Khảo sát',
  'Báo giá',
  'Đàm phán',
  'Chốt thành công',
  'Thất bại',
]);
export type CrmDealStageDto = z.infer<typeof CrmDealStageSchema>;

export const CrmContactRoleSchema = z.enum([
  'Đầu mối chính',
  'Đầu mối kỹ thuật',
  'Đầu mối thanh toán',
  'Liên hệ phụ',
]);
export type CrmContactRoleDto = z.infer<typeof CrmContactRoleSchema>;

export const CrmContactChannelSchema = z.enum([
  'Điện thoại',
  'Email',
  'Zalo',
  'Gặp trực tiếp',
]);
export type CrmContactChannelDto = z.infer<typeof CrmContactChannelSchema>;

export const CreateCrmCustomerSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email(),
  industry: z.string().trim().max(120).optional(),
  segment: CrmSegmentSchema.default('enterprise'),
  stage: CrmStageSchema.default('Mới'),
  ownerId: z.string().min(1).optional(),
  ownerName: z.string().trim().max(120).optional(),
  departmentId: z.string().min(1).nullable().optional(),
  campaignId: z.string().min(1).nullable().optional(),
  lastContact: z.string().trim().max(40).optional(),
});
export type CreateCrmCustomerInput = z.infer<typeof CreateCrmCustomerSchema>;

export const UpdateCrmCustomerSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email().optional(),
  industry: z.string().trim().max(120).optional(),
  segment: CrmSegmentSchema.optional(),
  stage: CrmStageSchema.optional(),
  ownerId: z.string().min(1).optional(),
  departmentId: z.string().min(1).nullable().optional(),
  campaignId: z.string().min(1).nullable().optional(),
  lastContact: z.string().trim().max(40).optional(),
  version: z.coerce.number().int().min(1).optional(),
});
export type UpdateCrmCustomerInput = z.infer<typeof UpdateCrmCustomerSchema>;

export const CrmCustomerQuerySchema = z.object({
  q: z.string().optional(),
  segment: z.string().optional(),
  stage: z.string().optional(),
  campaignId: z.string().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type CrmCustomerQueryInput = z.infer<typeof CrmCustomerQuerySchema>;

export const CreateCrmDealSchema = z.object({
  code: z.string().trim().max(40).optional(),
  name: z.string().trim().min(1).max(200),
  customerId: z.string().min(1),
  campaignId: z.string().min(1).nullable().optional(),
  amountVnd: z.coerce.number().min(0),
  stage: CrmDealStageSchema,
  probability: z.coerce.number().int().min(0).max(100).optional(),
  expectedCloseIso: z.string().nullable().optional(),
  ownerId: z.string().min(1).optional(),
  notes: z.string().max(2000).optional(),
});
export type CreateCrmDealInput = z.infer<typeof CreateCrmDealSchema>;

export const UpdateCrmDealSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  campaignId: z.string().min(1).nullable().optional(),
  amountVnd: z.coerce.number().min(0).optional(),
  stage: CrmDealStageSchema.optional(),
  probability: z.coerce.number().int().min(0).max(100).optional(),
  expectedCloseIso: z.string().nullable().optional(),
  ownerId: z.string().min(1).optional(),
  notes: z.string().max(2000).optional(),
  version: z.coerce.number().int().min(1).optional(),
});
export type UpdateCrmDealInput = z.infer<typeof UpdateCrmDealSchema>;

export const CrmDealQuerySchema = z.object({
  q: z.string().optional(),
  stage: z.string().optional(),
  ownerId: z.string().optional(),
  customerId: z.string().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type CrmDealQueryInput = z.infer<typeof CrmDealQuerySchema>;

export const CreateCrmContactSchema = z.object({
  fullName: z.string().trim().min(1).max(160),
  jobTitle: z.string().trim().min(1).max(120),
  customerId: z.string().min(1),
  phone: z.string().trim().min(8).max(40),
  email: z.string().trim().email(),
  contactRole: CrmContactRoleSchema,
  channel: CrmContactChannelSchema,
  ownerId: z.string().min(1).optional(),
  lastInteractionIso: z.string().optional(),
  initialNote: z.string().max(1000).optional(),
});
export type CreateCrmContactInput = z.infer<typeof CreateCrmContactSchema>;

export const UpdateCrmContactSchema = z.object({
  fullName: z.string().trim().min(1).max(160).optional(),
  jobTitle: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().min(8).max(40).optional(),
  email: z.string().trim().email().optional(),
  contactRole: CrmContactRoleSchema.optional(),
  channel: CrmContactChannelSchema.optional(),
  ownerId: z.string().min(1).optional(),
  lastInteractionIso: z.string().optional(),
  version: z.coerce.number().int().min(1).optional(),
});
export type UpdateCrmContactInput = z.infer<typeof UpdateCrmContactSchema>;

export const AddCrmContactInteractionSchema = z.object({
  channel: CrmContactChannelSchema,
  note: z.string().trim().min(1).max(2000),
  dateIso: z.string().optional(),
});
export type AddCrmContactInteractionInput = z.infer<typeof AddCrmContactInteractionSchema>;

export const CrmContactQuerySchema = z.object({
  q: z.string().optional(),
  customerId: z.string().optional(),
  contactRole: z.string().optional(),
  channel: z.string().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type CrmContactQueryInput = z.infer<typeof CrmContactQuerySchema>;
