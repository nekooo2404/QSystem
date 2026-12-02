import { z } from 'zod';
import {
  DomainEventEnvelopeSchema,
  createDomainEvent,
  type DomainEventEnvelope,
  type DomainEventMetadata,
} from './envelope';

export const DOMAIN_EVENT_CONSUMERS = {
  NOTIFY: 'notify-worker',
  AUDIT: 'audit-worker',
  SEARCH: 'search-worker',
  REPORTING: 'reporting-worker',
} as const;

export type DomainEventConsumerName =
  (typeof DOMAIN_EVENT_CONSUMERS)[keyof typeof DOMAIN_EVENT_CONSUMERS];

export const TaskCreatedPayloadSchema = z.object({
  taskId: z.string().min(1),
  taskCode: z.string().min(1),
  title: z.string().min(1),
  status: z.string().min(1),
  priority: z.string().min(1),
  ownerId: z.string().min(1),
  assigneeId: z.string().nullable().optional(),
  assigneeEmail: z.string().nullable().optional(),
  departmentId: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  assignmentMode: z.string().optional(),
});
export type TaskCreatedPayload = z.infer<typeof TaskCreatedPayloadSchema>;

export const TaskAssignedPayloadSchema = z.object({
  taskId: z.string().min(1),
  taskCode: z.string().min(1),
  title: z.string().min(1),
  assigneeId: z.string().min(1),
  assigneeEmail: z.string().nullable().optional(),
  assigneeName: z.string().optional(),
  assignedById: z.string().min(1),
  departmentId: z.string().nullable().optional(),
  managerId: z.string().nullable().optional(),
  assignmentMode: z.string().optional(),
  isReassignment: z.boolean().default(false),
});
export type TaskAssignedPayload = z.infer<typeof TaskAssignedPayloadSchema>;

export const TaskStatusChangedPayloadSchema = z.object({
  taskId: z.string().min(1),
  taskCode: z.string().min(1),
  title: z.string().min(1),
  previousStatus: z.string().min(1),
  nextStatus: z.string().min(1),
  changedById: z.string().min(1),
  assigneeId: z.string().nullable().optional(),
  departmentId: z.string().nullable().optional(),
});
export type TaskStatusChangedPayload = z.infer<typeof TaskStatusChangedPayloadSchema>;

export const WorkPackageAssignedPayloadSchema = z.object({
  workPackageId: z.string().min(1),
  projectId: z.string().min(1),
  name: z.string().min(1),
  managerId: z.string().min(1),
  assignedById: z.string().min(1),
});
export type WorkPackageAssignedPayload = z.infer<typeof WorkPackageAssignedPayloadSchema>;

export const CrmCustomerCreatedPayloadSchema = z.object({
  customerId: z.string().min(1),
  code: z.string().min(1),
  name: z.string().min(1),
  email: z.string().email(),
  stage: z.string().min(1),
  ownerId: z.string().min(1),
  departmentId: z.string().nullable().optional(),
});
export type CrmCustomerCreatedPayload = z.infer<typeof CrmCustomerCreatedPayloadSchema>;

export const CrmDealStageChangedPayloadSchema = z.object({
  dealId: z.string().min(1),
  code: z.string().min(1),
  name: z.string().min(1),
  customerId: z.string().min(1),
  previousStage: z.string().nullable().optional(),
  nextStage: z.string().min(1),
  amountVnd: z.number().nonnegative(),
  ownerId: z.string().nullable().optional(),
});
export type CrmDealStageChangedPayload = z.infer<typeof CrmDealStageChangedPayloadSchema>;

export const CrmContactInteractionAddedPayloadSchema = z.object({
  contactId: z.string().min(1),
  customerId: z.string().min(1),
  channel: z.string().min(1),
  dateIso: z.string().min(1),
  actorId: z.string().min(1),
});
export type CrmContactInteractionAddedPayload = z.infer<
  typeof CrmContactInteractionAddedPayloadSchema
>;

export const LeaveRequestedPayloadSchema = z.object({
  leaveId: z.string().min(1),
  code: z.string().min(1),
  userId: z.string().min(1),
  fromDate: z.string().min(1),
  toDate: z.string().min(1),
  days: z.number().int().positive(),
  type: z.string().min(1),
});
export type LeaveRequestedPayload = z.infer<typeof LeaveRequestedPayloadSchema>;

export const LeaveReviewedPayloadSchema = z.object({
  leaveId: z.string().min(1),
  code: z.string().min(1),
  userId: z.string().min(1),
  reviewerId: z.string().min(1),
  status: z.enum(['APPROVED', 'REJECTED']),
  rejectionReason: z.string().nullable().optional(),
});
export type LeaveReviewedPayload = z.infer<typeof LeaveReviewedPayloadSchema>;

export const BackgroundJobRequestedPayloadSchema = z.object({
  jobId: z.string().min(1),
  jobType: z.string().min(1),
  actorId: z.string().min(1),
});
export type BackgroundJobRequestedPayload = z.infer<typeof BackgroundJobRequestedPayloadSchema>;

export const BackgroundJobCompletedPayloadSchema = z.object({
  jobId: z.string().min(1),
  jobType: z.string().min(1),
  status: z.enum(['COMPLETED', 'FAILED', 'DEAD']),
  actorId: z.string().min(1),
});
export type BackgroundJobCompletedPayload = z.infer<typeof BackgroundJobCompletedPayloadSchema>;

export const FlowRequestCreatedPayloadSchema = z.object({
  requestId: z.string().min(1),
  code: z.string().min(1),
  category: z.string().min(1),
  title: z.string().min(1),
  requesterId: z.string().min(1),
  amountVnd: z.number().nonnegative().nullable().optional(),
});
export type FlowRequestCreatedPayload = z.infer<typeof FlowRequestCreatedPayloadSchema>;

export const FlowRequestDecidedPayloadSchema = z.object({
  requestId: z.string().min(1),
  code: z.string().min(1),
  category: z.string().min(1),
  requesterId: z.string().min(1),
  actorId: z.string().min(1),
  action: z.enum(['APPROVE', 'REJECT', 'CANCEL']),
  status: z.enum(['IN_PROGRESS', 'APPROVED', 'REJECTED', 'CANCELLED']),
  amountVnd: z.number().nonnegative().nullable().optional(),
});
export type FlowRequestDecidedPayload = z.infer<typeof FlowRequestDecidedPayloadSchema>;

export const SalesOrderConfirmedPayloadSchema = z.object({
  orderId: z.string().min(1),
  code: z.string().min(1),
  customerId: z.string().min(1),
  totalVnd: z.number().nonnegative(),
  actorId: z.string().min(1),
});
export type SalesOrderConfirmedPayload = z.infer<typeof SalesOrderConfirmedPayloadSchema>;

export const SalesInvoicePaidPayloadSchema = z.object({
  invoiceId: z.string().min(1),
  code: z.string().min(1),
  customerId: z.string().min(1),
  amountPaidVnd: z.number().positive(),
  totalPaidVnd: z.number().nonnegative(),
  totalVnd: z.number().nonnegative(),
  status: z.enum(['PARTIAL', 'PAID']),
  actorId: z.string().min(1),
});
export type SalesInvoicePaidPayload = z.infer<typeof SalesInvoicePaidPayloadSchema>;

export const StockMovementPostedPayloadSchema = z.object({
  movementId: z.string().min(1),
  code: z.string().min(1),
  type: z.enum(['RECEIPT', 'ISSUE', 'ADJUSTMENT']),
  warehouseId: z.string().min(1),
  productId: z.string().min(1),
  quantityDelta: z.number().int(),
  balanceAfter: z.number().int().nonnegative(),
  avgCostAfter: z.number().nonnegative(),
  referenceType: z.string().nullable().optional(),
  referenceId: z.string().nullable().optional(),
  actorId: z.string().min(1),
});
export type StockMovementPostedPayload = z.infer<typeof StockMovementPostedPayloadSchema>;

export const PurchaseOrderReceivedPayloadSchema = z.object({
  purchaseOrderId: z.string().min(1),
  code: z.string().min(1),
  supplierId: z.string().min(1),
  warehouseId: z.string().min(1),
  totalVnd: z.number().nonnegative(),
  actorId: z.string().min(1),
});
export type PurchaseOrderReceivedPayload = z.infer<typeof PurchaseOrderReceivedPayloadSchema>;

export const AssetAssignedPayloadSchema = z.object({
  assetId: z.string().min(1),
  code: z.string().min(1),
  name: z.string().min(1),
  assigneeUserId: z.string().nullable().optional(),
  assigneeName: z.string().min(1),
  actorId: z.string().min(1),
});
export type AssetAssignedPayload = z.infer<typeof AssetAssignedPayloadSchema>;

export const CashVoucherPostedPayloadSchema = z.object({
  voucherId: z.string().min(1),
  code: z.string().min(1),
  type: z.enum(['RECEIPT', 'PAYMENT']),
  accountId: z.string().min(1),
  amountVnd: z.number().positive(),
  balanceAfterVnd: z.number(),
  referenceType: z.string().nullable().optional(),
  referenceId: z.string().nullable().optional(),
  actorId: z.string().min(1),
});
export type CashVoucherPostedPayload = z.infer<typeof CashVoucherPostedPayloadSchema>;

export const DOMAIN_EVENT_SCHEMAS = {
  'TaskCreated.v1': TaskCreatedPayloadSchema,
  'TaskAssigned.v1': TaskAssignedPayloadSchema,
  'TaskStatusChanged.v1': TaskStatusChangedPayloadSchema,
  'WorkPackageAssigned.v1': WorkPackageAssignedPayloadSchema,
  'CrmCustomerCreated.v1': CrmCustomerCreatedPayloadSchema,
  'CrmDealStageChanged.v1': CrmDealStageChangedPayloadSchema,
  'CrmContactInteractionAdded.v1': CrmContactInteractionAddedPayloadSchema,
  'LeaveRequested.v1': LeaveRequestedPayloadSchema,
  'LeaveReviewed.v1': LeaveReviewedPayloadSchema,
  'BackgroundJobRequested.v1': BackgroundJobRequestedPayloadSchema,
  'BackgroundJobCompleted.v1': BackgroundJobCompletedPayloadSchema,
  'FlowRequestCreated.v1': FlowRequestCreatedPayloadSchema,
  'FlowRequestDecided.v1': FlowRequestDecidedPayloadSchema,
  'SalesOrderConfirmed.v1': SalesOrderConfirmedPayloadSchema,
  'SalesInvoicePaid.v1': SalesInvoicePaidPayloadSchema,
  'StockMovementPosted.v1': StockMovementPostedPayloadSchema,
  'PurchaseOrderReceived.v1': PurchaseOrderReceivedPayloadSchema,
  'AssetAssigned.v1': AssetAssignedPayloadSchema,
  'CashVoucherPosted.v1': CashVoucherPostedPayloadSchema,
} as const;

export type KnownDomainEventType = keyof typeof DOMAIN_EVENT_SCHEMAS;

export const DOMAIN_EVENT_TYPES = Object.keys(DOMAIN_EVENT_SCHEMAS) as KnownDomainEventType[];

export type DomainEventPayloadMap = {
  [K in KnownDomainEventType]: z.infer<(typeof DOMAIN_EVENT_SCHEMAS)[K]>;
};

export type TypedDomainEvent<K extends KnownDomainEventType = KnownDomainEventType> =
  DomainEventEnvelope<K, DomainEventPayloadMap[K]>;

export function buildDomainEvent<K extends KnownDomainEventType>(
  eventType: K,
  input: {
    aggregateType: string;
    aggregateId: string;
    payload: DomainEventPayloadMap[K];
    metadata?: Partial<DomainEventMetadata>;
    eventId?: string;
    occurredAt?: string;
  },
): TypedDomainEvent<K> {
  const schema = DOMAIN_EVENT_SCHEMAS[eventType];
  const validatedPayload = schema.parse(input.payload) as DomainEventPayloadMap[K];
  return createDomainEvent({
    eventType,
    aggregateType: input.aggregateType,
    aggregateId: input.aggregateId,
    payload: validatedPayload,
    metadata: input.metadata,
    eventId: input.eventId,
    occurredAt: input.occurredAt,
  });
}

export function parseDomainEvent(raw: unknown): DomainEventEnvelope {
  const envelope = DomainEventEnvelopeSchema.parse(raw);
  if (envelope.eventType in DOMAIN_EVENT_SCHEMAS) {
    const schema = DOMAIN_EVENT_SCHEMAS[envelope.eventType as KnownDomainEventType];
    const parsedPayload = schema.parse(envelope.payload) as Record<string, unknown>;
    return { ...envelope, payload: parsedPayload };
  }
  return envelope;
}
