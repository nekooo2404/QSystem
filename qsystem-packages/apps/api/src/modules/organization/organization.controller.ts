import { Body, Controller, Get, HttpException, HttpStatus, Inject, Param, Patch, Post } from '@nestjs/common';
import {
  CreateDepartmentSchema,
  UpdateDepartmentSchema,
  UpdateUserSchema,
} from '@qsystem/contracts';
import { CurrentUser } from '../../iam/current-user.decorator';
import type { RequestViewer } from '../../iam/iam.service';
import { AbilitiesFactory } from '../../org/abilities.factory';
import { OrganizationService } from './organization.service';

function parseBody<T>(
  schema: { safeParse: (v: unknown) => { success: boolean; error?: { issues: unknown }; data?: T } },
  body: unknown,
): T {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new HttpException(
      { code: 'INVALID_INPUT', message: 'Invalid request body', details: parsed.error?.issues },
      HttpStatus.BAD_REQUEST,
    );
  }
  return parsed.data as T;
}

@Controller(['api/v1', 'org'])
export class OrganizationController {
  constructor(
    @Inject(OrganizationService) private readonly organization: OrganizationService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('departments')
  async listDepartments(@CurrentUser() user: RequestViewer | undefined) {
    return this.organization.listDepartments(await this.viewer(user));
  }

  @Post('departments')
  async createDepartment(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.organization.createDepartment(
      await this.viewer(user),
      parseBody<{ name: string; managerId?: string; parentId?: string }>(CreateDepartmentSchema, body),
    );
  }

  @Patch('departments/:id')
  async updateDepartment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.organization.updateDepartment(
      await this.viewer(user),
      id,
      parseBody<{ name?: string; managerId?: string; parentId?: string }>(UpdateDepartmentSchema, body),
    );
  }

  @Get('users')
  async listUsers(@CurrentUser() user: RequestViewer | undefined) {
    return this.organization.listUsers(await this.viewer(user));
  }

  @Post('users')
  async createUser(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.organization.createUser(await this.viewer(user), body);
  }

  @Patch('users/:id')
  async updateUser(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.organization.updateUser(
      await this.viewer(user),
      id,
      parseBody<{
        role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE';
        status?: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
        jobTitle?: string | null;
        departmentId?: string | null;
        reportsToId?: string | null;
      }>(UpdateUserSchema, body),
    );
  }
}
