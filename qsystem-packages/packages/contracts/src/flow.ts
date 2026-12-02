import { z } from 'zod';
import { RoleSchema } from './auth';

/** QFlow — Dynamic Workflow Definitions & Approval Requests */

export const FlowCategorySchema = z.enum([
  'EXPENSE_CLAIM',
  'ADVANCE_PAYMENT',
  'BUSINESS_TRIP',
  'PROCUREMENT_REQUEST',
  'ASSET_REQUEST',
  'LEAVE_REQUEST',
  'CONTRACT_APPROVAL',
  'GENERAL_ADMIN',
]);
export type FlowCategory = z.infer<typeof FlowCategorySchema>;

export const FlowRequestStatusSchema = z.enum([
  'DRAFT',
  'PENDING',
  'IN_PROGRESS',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);
export type FlowRequestStatus = z.infer<typeof FlowRequestStatusSchema>;

export const FlowStepStatusSchema = z.enum([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'SKIPPED',
]);
export type FlowStepStatus = z.infer<typeof FlowStepStatusSchema>;

export const WorkflowDefinitionStepInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  requiredRole: RoleSchema,
  minAmountVnd: z.coerce.number().int().min(0).nullable().optional(),
  allowDelegation: z.boolean().default(true),
});
export type WorkflowDefinitionStepInput = z.infer<typeof WorkflowDefinitionStepInputSchema>;

export const CreateWorkflowDefinitionSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(48)
    .regex(/^[A-Z0-9_]+$/, 'Mã quy trình chỉ gồm chữ in hoa, số và dấu gạch dưới'),
  name: z.string().trim().min(2).max(160),
  category: FlowCategorySchema.default('GENERAL_ADMIN'),
  description: z.string().trim().max(500).nullable().optional(),
  allowSelfApproval: z.boolean().default(false),
  isActive: z.boolean().default(true),
  steps: z.array(WorkflowDefinitionStepInputSchema).min(1).max(10),
});
export type CreateWorkflowDefinitionInput = z.infer<typeof CreateWorkflowDefinitionSchema>;

export const UpdateWorkflowDefinitionSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  category: FlowCategorySchema.optional(),
  description: z.string().trim().max(500).nullable().optional(),
  allowSelfApproval: z.boolean().optional(),
  isActive: z.boolean().optional(),
  steps: z.array(WorkflowDefinitionStepInputSchema).min(1).max(10).optional(),
});
export type UpdateWorkflowDefinitionInput = z.infer<typeof UpdateWorkflowDefinitionSchema>;

export const CreateFlowRequestSchema = z.object({
  definitionId: z.string().min(1),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).nullable().optional(),
  amountVnd: z.coerce.number().int().min(0).nullable().optional(),
  dueDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type CreateFlowRequestInput = z.infer<typeof CreateFlowRequestSchema>;

export const DecideFlowRequestSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT', 'CANCEL']),
  comment: z.string().trim().max(2000).nullable().optional(),
});
export type DecideFlowRequestInput = z.infer<typeof DecideFlowRequestSchema>;

export const CreateApprovalDelegationSchema = z.object({
  toUserId: z.string().min(1),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  moduleScope: z.string().trim().max(64).nullable().optional(),
});
export type CreateApprovalDelegationInput = z.infer<typeof CreateApprovalDelegationSchema>;
