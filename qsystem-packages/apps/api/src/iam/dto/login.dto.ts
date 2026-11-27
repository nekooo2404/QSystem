import { IsBoolean, IsEmail, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';
import type {
  ChangePasswordInput,
  LoginInput,
  UpdateAvatarInput,
  UpdateProfileInput,
} from '@qsystem/contracts';

/** POST /auth/login body. Shape pinned by plan R2 (standardized in @qsystem/contracts). */
export class LoginDto implements LoginInput {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsBoolean()
  remember?: boolean;
}

/** PATCH /me/password body. Rules mirror ChangePasswordSchema. */
export class ChangePasswordDto implements ChangePasswordInput {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  oldPassword!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}

/** PATCH /me body. Updates editable profile fields on the signed-in user. */
export class UpdateProfileDto implements UpdateProfileInput {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;
}

/** PATCH /me/avatar body. Accepts a base64 raster data URL or null to clear. */
export class UpdateAvatarDto implements UpdateAvatarInput {
  @ValidateIf((_obj, value) => value !== null)
  @IsString()
  @MaxLength(350_000)
  avatarUrl!: string | null;
}

/** GET /me response. Shape pinned by plan R2 — canonical type lives in @qsystem/contracts. */
export type { MeResponse } from '@qsystem/contracts';
