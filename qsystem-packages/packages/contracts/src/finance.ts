import { z } from 'zod';

export const CashAccountTypeSchema = z.enum(['CASH', 'BANK']);
export type CashAccountType = z.infer<typeof CashAccountTypeSchema>;

export const CashVoucherTypeSchema = z.enum(['RECEIPT', 'PAYMENT']);
export type CashVoucherType = z.infer<typeof CashVoucherTypeSchema>;

export const CashVoucherStatusSchema = z.enum(['DRAFT', 'APPROVED', 'POSTED', 'CANCELLED']);
export type CashVoucherStatus = z.infer<typeof CashVoucherStatusSchema>;

export const CreateCashAccountSchema = z.object({
  code: z.string().trim().min(2).max(40).optional(),
  name: z.string().trim().min(2, 'Tên quỹ/tài khoản tối thiểu 2 ký tự').max(160),
  type: CashAccountTypeSchema.default('CASH'),
  bankName: z.string().trim().max(120).nullable().optional(),
  accountNumber: z.string().trim().max(60).nullable().optional(),
  openingBalanceVnd: z.number().int().default(0),
  isDefault: z.boolean().optional(),
});
export type CreateCashAccountInput = z.infer<typeof CreateCashAccountSchema>;

export const CreateCashVoucherSchema = z.object({
  projectId: z.string().min(1).optional(),
  taskId: z.string().min(1).optional(),
  type: CashVoucherTypeSchema,
  accountId: z.string().trim().min(1).optional(),
  amountVnd: z.number().int().positive('Số tiền phải lớn hơn 0'),
  category: z.string().trim().min(1).max(80).default('Khác'),
  counterpartyName: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().min(2, 'Vui lòng nhập nội dung chứng từ').max(500),
  voucherDate: z.string().datetime().optional(),
  referenceType: z.string().trim().max(40).nullable().optional(),
  referenceId: z.string().trim().max(80).nullable().optional(),
  referenceCode: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  autoPost: z.boolean().optional(),
});
export type CreateCashVoucherInput = z.infer<typeof CreateCashVoucherSchema>;

export const CreateLinkedVoucherSchema = z.object({
  accountId: z.string().trim().min(1).optional(),
  amountVnd: z.number().int().positive().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  autoPost: z.boolean().optional(),
});
export type CreateLinkedVoucherInput = z.infer<typeof CreateLinkedVoucherSchema>;
