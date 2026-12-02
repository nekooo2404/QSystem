import { z } from 'zod';

/** Shared role enum (matches Prisma Role + iam/org DTO literals). */
export const RoleSchema = z.enum([
  'DIRECTOR',
  'MANAGER',
  'EMPLOYEE',
  'HR',
  'ACCOUNTANT',
  'WAREHOUSE',
  'BUYER',
  'ASSET_MANAGER',
  'MARKETER',
]);
export type Role = z.infer<typeof RoleSchema>;

export const DepartmentTypeSchema = z.enum([
  'GENERAL',
  'HR',
  'SALES',
  'FINANCE',
  'ENGINEERING',
  'OPERATIONS',
]);
export type DepartmentType = z.infer<typeof DepartmentTypeSchema>;

/**
 * POST /auth/login body. Mirrors LoginDto (@IsEmail + @MinLength(1));
 * shape pinned verbatim by plan R2.
 */
export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
  remember: z.boolean().optional(),
});
export type LoginInput = z.infer<typeof LoginSchema>;

/** PATCH /me/password body. Mirrors ChangePasswordDto (old min 1, new 8..128). */
export const ChangePasswordSchema = z.object({
  oldPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});
export type ChangePasswordInput = z.infer<typeof ChangePasswordSchema>;

/**
 * GET /me response. Verbatim R2 shape: 6 core fields + optional departmentName and avatarUrl.
 */
export const MeResponseSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  role: RoleSchema,
  departmentId: z.string().nullable(),
  tenantId: z.string().optional(),
  departmentName: z.string().nullable().optional(),
  departmentType: DepartmentTypeSchema.optional(),
  managedDepartmentIds: z.array(z.string()),
  permissions: z.array(z.string()).optional(),
  avatarUrl: z.string().nullable().optional(),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

/** PATCH /me body. Updates editable profile fields on the signed-in user. */
export const UpdateProfileSchema = z.object({
  name: z.string().trim().min(1).max(120),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

/** PATCH /me/avatar body. Accepts a base64 raster data URL or null to clear. */
export const UpdateAvatarSchema = z.object({
  avatarUrl: z.string().max(350_000).nullable(),
});
export type UpdateAvatarInput = z.infer<typeof UpdateAvatarSchema>;

/** Standard coded error body {code, message, details?}. */
export const ApiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
