import { Body, Controller, Delete, Get, HttpException, HttpStatus, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  CreateProjectSchema,
  CreateWorkPackageSchema,
  UpdateProjectSchema,
  UpdateWorkPackageSchema,
} from '@qsystem/contracts';
import { CurrentUser } from '../../../iam/current-user.decorator';
import type { RequestViewer } from '../../../iam/iam.service';
import { AbilitiesFactory } from '../../../org/abilities.factory';
import { ProjectService } from '../application/project.service';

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
export class ProjectController {
  constructor(
    @Inject(ProjectService) private readonly projects: ProjectService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('work-packages')
  async listWorkPackages(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('projectId') projectId?: string,
  ) {
    return this.projects.listWorkPackages(await this.viewer(user), projectId);
  }

  @Post('work-packages')
  async createWorkPackage(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.projects.createWorkPackage(
      await this.viewer(user),
      parseBody(CreateWorkPackageSchema, body),
    );
  }

  @Patch('work-packages/:id')
  async updateWorkPackage(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.projects.updateWorkPackage(
      await this.viewer(user),
      id,
      parseBody(UpdateWorkPackageSchema, body),
    );
  }

  @Get('projects')
  async listProjects(@CurrentUser() user: RequestViewer | undefined) {
    return this.projects.listProjects(await this.viewer(user));
  }

  @Post('projects')
  async createProject(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.projects.createProject(
      await this.viewer(user),
      parseBody(CreateProjectSchema, body),
    );
  }

  @Patch('projects/:id')
  async updateProject(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.projects.updateProject(
      await this.viewer(user),
      id,
      parseBody(UpdateProjectSchema, body),
    );
  }

  @Delete('projects/:id')
  async deleteProject(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.projects.deleteProject(await this.viewer(user), id);
  }
}
