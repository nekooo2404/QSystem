import { z } from 'zod';

/** QCRM Phase 2 — Sales (Quotes, Orders, Invoices) & Marketing Campaigns */

export const MarketingChannelSchema = z.enum([
  'EMAIL',
  'SOCIAL',
  'PAID_ADS',
  'EVENT',
  'SEO',
  'REFERRAL',
  'OTHER',
]);
export type MarketingChannel = z.infer<typeof MarketingChannelSchema>;

export const MarketingCampaignStatusSchema = z.enum([
  'PLANNED',
  'ACTIVE',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
]);
export type MarketingCampaignStatus = z.infer<typeof MarketingCampaignStatusSchema>;

export const SalesQuoteStatusSchema = z.enum([
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
]);
export type SalesQuoteStatus = z.infer<typeof SalesQuoteStatusSchema>;

export const SalesOrderStatusSchema = z.enum([
  'DRAFT',
  'CONFIRMED',
  'FULFILLING',
  'DELIVERED',
  'CANCELLED',
]);
export type SalesOrderStatus = z.infer<typeof SalesOrderStatusSchema>;

export const SalesInvoiceStatusSchema = z.enum([
  'UNPAID',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'CANCELLED',
]);
export type SalesInvoiceStatus = z.infer<typeof SalesInvoiceStatusSchema>;

export const SalesLineItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  sku: z.string().trim().max(64).nullable().optional(),
  quantity: z.coerce.number().positive(),
  unitPriceVnd: z.coerce.number().int().min(0),
  discountVnd: z.coerce.number().int().min(0).default(0),
});
export type SalesLineItemInput = z.infer<typeof SalesLineItemSchema>;

export const CreateMarketingCampaignSchema = z.object({
  code: z.string().trim().min(2).max(40).optional(),
  name: z.string().trim().min(2).max(200),
  channel: MarketingChannelSchema.default('SOCIAL'),
  status: MarketingCampaignStatusSchema.default('PLANNED'),
  budgetVnd: z.coerce.number().int().min(0).default(0),
  spentVnd: z.coerce.number().int().min(0).default(0),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  utmCampaign: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
});
export type CreateMarketingCampaignInput = z.infer<typeof CreateMarketingCampaignSchema>;

export const UpdateMarketingCampaignSchema = CreateMarketingCampaignSchema.partial();
export type UpdateMarketingCampaignInput = z.infer<typeof UpdateMarketingCampaignSchema>;

export const CreateSalesQuoteSchema = z.object({
  customerId: z.string().min(1),
  dealId: z.string().min(1).nullable().optional(),
  title: z.string().trim().min(2).max(200),
  status: SalesQuoteStatusSchema.default('DRAFT'),
  items: z.array(SalesLineItemSchema).min(1).max(100),
  taxRatePercent: z.coerce.number().min(0).max(50).default(10),
  validUntil: z.string().nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});
export type CreateSalesQuoteInput = z.infer<typeof CreateSalesQuoteSchema>;

export const UpdateSalesQuoteSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  status: SalesQuoteStatusSchema.optional(),
  items: z.array(SalesLineItemSchema).min(1).max(100).optional(),
  taxRatePercent: z.coerce.number().min(0).max(50).optional(),
  validUntil: z.string().nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});
export type UpdateSalesQuoteInput = z.infer<typeof UpdateSalesQuoteSchema>;

export const CreateSalesOrderSchema = z.object({
  customerId: z.string().min(1),
  dealId: z.string().min(1).nullable().optional(),
  quoteId: z.string().min(1).nullable().optional(),
  title: z.string().trim().min(2).max(200),
  status: SalesOrderStatusSchema.default('DRAFT'),
  items: z.array(SalesLineItemSchema).min(1).max(100),
  taxRatePercent: z.coerce.number().min(0).max(50).default(10),
  expectedDeliveryDate: z.string().nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});
export type CreateSalesOrderInput = z.infer<typeof CreateSalesOrderSchema>;

export const UpdateSalesOrderStatusSchema = z.object({
  status: SalesOrderStatusSchema,
  notes: z.string().trim().max(2000).nullable().optional(),
});
export type UpdateSalesOrderStatusInput = z.infer<typeof UpdateSalesOrderStatusSchema>;

export const CreateSalesInvoiceSchema = z.object({
  customerId: z.string().min(1),
  orderId: z.string().min(1).nullable().optional(),
  title: z.string().trim().min(2).max(200),
  totalVnd: z.coerce.number().int().min(0),
  dueAt: z.string().nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});
export type CreateSalesInvoiceInput = z.infer<typeof CreateSalesInvoiceSchema>;

export const RecordSalesInvoicePaymentSchema = z.object({
  amountVnd: z.coerce.number().int().positive(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type RecordSalesInvoicePaymentInput = z.infer<typeof RecordSalesInvoicePaymentSchema>;
