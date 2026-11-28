import { Body, Controller, Delete, Get, HttpException, HttpStatus, Inject, Param, Patch, Post, Put, Query } from '@nestjs/common';
import {
  CreateDepartmentSchema,
  CreateProjectSchema,
  CreateWorkPackageSchema,
  UpdateDepartmentSchema,
  UpdateProjectSchema,
  UpdateUserSchema,
  UpdateWorkPackageSchema,
} from '@qsystem/contracts';
import { CurrentUser } from '../iam/current-user.decorator';
import type { RequestViewer } from '../iam/iam.service';
import { AbilitiesFactory } from './abilities.factory';
import { OrgService } from './org.service';

/** Inline @Body() types are invisible to ValidationPipe — parse explicitly. */
function parseBody<T>(schema: { safeParse: (v: unknown) => { success: boolean; error?: { issues: unknown }; data?: T } }, body: unknown): T {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new HttpException(
      { code: 'INVALID_INPUT', message: 'Invalid request body', details: parsed.error?.issues },
      HttpStatus.BAD_REQUEST,
    );
  }
  return parsed.data as T;
}

@Controller('org')
export class OrgController {
  // NOTE: explicit @Inject — vitest runs through esbuild, which does not emit
  // decorator metadata, so constructor-param DI needs explicit tokens.
  constructor(
    @Inject(OrgService) private readonly org: OrgService,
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
    return this.org.listDepartments(await this.viewer(user));
  }

  @Post('departments')
  async createDepartment(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.org.createDepartment(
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
    return this.org.updateDepartment(
      await this.viewer(user),
      id,
      parseBody<{ name?: string; managerId?: string; parentId?: string }>(UpdateDepartmentSchema, body),
    );
  }

  @Get('users')
  async listUsers(@CurrentUser() user: RequestViewer | undefined) {
    return this.org.listUsers(await this.viewer(user));
  }

  @Post('users')
  async createUser(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.org.createUser(await this.viewer(user), body);
  }

  @Patch('users/:id')
  async updateUser(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.updateUser(
      await this.viewer(user),
      id,
      parseBody<{ role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE'; status?: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED'; jobTitle?: string | null; departmentId?: string | null; reportsToId?: string | null }>(UpdateUserSchema, body),
    );
  }

  // ---- TASK stubs (Ruling R6: no TASK table yet — generic payload layer) ----

  /** GET /org/tasks: RLS-scoped, paginated, filtered task list. */
  @Get('tasks')
  async listTasks(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.org.listTasks(await this.viewer(user), query);
  }

  /** POST /org/tasks: 4W-validated by SensorsInterceptor; persisted in Postgres. */
  @Post('tasks')
  async createTask(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.org.createTask(await this.viewer(user), body);
  }

  @Post('tasks/recurring/run-due')
  async runDueRecurringTasks(@CurrentUser() user: RequestViewer | undefined) {
    return this.org.runDueRecurringTasks(await this.viewer(user));
  }

  /** PATCH /org/tasks/:id: LDP-guarded by SensorsInterceptor; persisted in Postgres. */
  @Patch('tasks/:id')
  async updateTask(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.org.updateTask(await this.viewer(user), id, body);
  }

  @Get('tasks/:id/comments')
  async listTaskComments(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.org.listTaskComments(await this.viewer(user), id);
  }

  @Post('tasks/:id/comments')
  async addTaskComment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.addTaskComment(await this.viewer(user), id, body);
  }

  @Get('tasks/:id/history')
  async listTaskHistory(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.org.listTaskHistory(await this.viewer(user), id);
  }

  @Post('tasks/:id/history')
  async addTaskHistory(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.addTaskHistory(await this.viewer(user), id, body);
  }

  @Post('tasks/:id/attachments')
  async addTaskAttachment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.addTaskAttachment(await this.viewer(user), id, body);
  }

  @Get('tasks/:id/attachments')
  async listTaskAttachments(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.org.listTaskAttachments(await this.viewer(user), id);
  }

  @Get('tasks/:taskId/attachments/:attachmentId/download')
  async downloadTaskAttachment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('taskId') taskId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.org.getTaskAttachmentDownload(await this.viewer(user), taskId, attachmentId);
  }

  @Delete('tasks/:taskId/attachments/:attachmentId')
  async deleteTaskAttachment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('taskId') taskId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.org.deleteTaskAttachment(await this.viewer(user), taskId, attachmentId);
  }

  @Get('tasks/:id/checklist')
  async listTaskChecklist(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.org.listTaskChecklist(await this.viewer(user), id);
  }

  @Post('tasks/:id/checklist')
  async addTaskChecklistItem(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.addTaskChecklistItem(await this.viewer(user), id, body);
  }

  @Patch('tasks/:id/checklist/:itemId')
  async updateTaskChecklistItem(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
  ) {
    return this.org.updateTaskChecklistItem(await this.viewer(user), id, itemId, body);
  }

  @Delete('tasks/:id/checklist/:itemId')
  async deleteTaskChecklistItem(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.org.deleteTaskChecklistItem(await this.viewer(user), id, itemId);
  }

  @Post('tasks/:id/checklist/:itemId/convert')
  async convertChecklistItemToSubtask(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
  ) {
    return this.org.convertChecklistItemToSubtask(await this.viewer(user), id, itemId, body);
  }

  @Get('tasks/:id/subtasks')
  async listTaskSubtasks(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.org.listTaskSubtasks(await this.viewer(user), id);
  }

  @Get('tasks/:id/dependencies')
  async listTaskDependencies(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.org.listTaskDependencies(await this.viewer(user), id);
  }

  @Post('tasks/:id/dependencies')
  async addTaskDependency(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.addTaskDependency(await this.viewer(user), id, body);
  }

  @Delete('tasks/:id/dependencies/:depTaskId')
  async removeTaskDependency(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Param('depTaskId') depTaskId: string,
  ) {
    return this.org.removeTaskDependency(await this.viewer(user), id, depTaskId);
  }

  @Put('tasks/:id/tags')
  async setTaskTags(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.setTaskTags(await this.viewer(user), id, body);
  }

  @Get('tags')
  async listTags(@CurrentUser() user: RequestViewer | undefined) {
    return this.org.listTags(await this.viewer(user));
  }

  @Post('tags')
  async createTag(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.org.createTag(await this.viewer(user), body);
  }

  @Patch('tags/:id')
  async updateTag(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.updateTag(await this.viewer(user), id, body);
  }

  @Delete('tags/:id')
  async deleteTag(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.org.deleteTag(await this.viewer(user), id);
  }

  @Get('leaves')
  async listLeaves(@CurrentUser() user: RequestViewer | undefined) {
    return this.org.listLeaves(await this.viewer(user));
  }

  @Post('leaves')
  async createLeave(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.org.createLeave(await this.viewer(user), body);
  }

  @Patch('leaves/:id')
  async reviewLeave(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.reviewLeave(await this.viewer(user), id, body);
  }

  @Get('events')
  async listCalendarEvents(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.org.listCalendarEvents(await this.viewer(user), from, to);
  }

  @Post('events')
  async createCalendarEvent(@CurrentUser() user: RequestViewer | undefined, @Body() body: unknown) {
    return this.org.createCalendarEvent(await this.viewer(user), body);
  }

  @Patch('events/:id')
  async updateCalendarEvent(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.updateCalendarEvent(await this.viewer(user), id, body);
  }

  @Delete('events/:id')
  async deleteCalendarEvent(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.org.deleteCalendarEvent(await this.viewer(user), id);
  }

  @Get('attendance')
  async listAttendance(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('date') date?: string,
  ) {
    return this.org.listAttendance(await this.viewer(user), date);
  }

  @Post('attendance/check-in')
  async attendanceCheckIn(@CurrentUser() user: RequestViewer | undefined) {
    return this.org.attendanceCheckIn(await this.viewer(user));
  }

  @Post('attendance/check-out')
  async attendanceCheckOut(@CurrentUser() user: RequestViewer | undefined) {
    return this.org.attendanceCheckOut(await this.viewer(user));
  }

  @Get('work-packages')
  async listWorkPackages(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('projectId') projectId?: string,
  ) {
    return this.org.listWorkPackages(await this.viewer(user), projectId);
  }

  @Get('projects')
  async listProjects(@CurrentUser() user: RequestViewer | undefined) {
    return this.org.listProjects(await this.viewer(user));
  }

  @Post('projects')
  async createProject(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.org.createProject(await this.viewer(user), parseBody(CreateProjectSchema, body));
  }

  @Patch('projects/:id')
  async updateProject(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.updateProject(await this.viewer(user), id, parseBody(UpdateProjectSchema, body));
  }

  @Delete('projects/:id')
  async deleteProject(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.org.deleteProject(await this.viewer(user), id);
  }

  @Get('analytics/overview')
  async taskAnalytics(@CurrentUser() user: RequestViewer | undefined) {
    return this.org.taskAnalytics(await this.viewer(user));
  }

  @Post('work-packages')
  async createWorkPackage(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.org.createWorkPackage(await this.viewer(user), parseBody(CreateWorkPackageSchema, body));
  }

  @Patch('work-packages/:id')
  async updateWorkPackage(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.updateWorkPackage(await this.viewer(user), id, parseBody(UpdateWorkPackageSchema, body));
  }

  // ---- QCRM customer endpoints ----

  @Get('crm/customers')
  async listCrmCustomers(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: { q?: string; segment?: string; stage?: string },
  ) {
    return this.org.listCrmCustomers(await this.viewer(user), query);
  }

  @Post('crm/customers')
  async createCrmCustomer(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.org.createCrmCustomer(await this.viewer(user), body);
  }

  @Patch('crm/customers/:id')
  async updateCrmCustomer(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.updateCrmCustomer(await this.viewer(user), id, body);
  }

  @Delete('crm/customers/:id')
  async deleteCrmCustomer(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.org.deleteCrmCustomer(await this.viewer(user), id);
  }

  @Get('crm/summary')
  async crmSummary(@CurrentUser() user: RequestViewer | undefined) {
    return this.org.crmSummary(await this.viewer(user));
  }

  @Get('crm/opportunities')
  async listCrmOpportunities(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: { q?: string; stage?: string; ownerId?: string; customerId?: string },
  ) {
    return this.org.listCrmOpportunities(await this.viewer(user), query);
  }

  @Post('crm/opportunities')
  async createCrmOpportunity(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.org.createCrmOpportunity(await this.viewer(user), body);
  }

  @Patch('crm/opportunities/:id')
  async updateCrmOpportunity(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.updateCrmOpportunity(await this.viewer(user), id, body);
  }

  @Delete('crm/opportunities/:id')
  async deleteCrmOpportunity(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.org.deleteCrmOpportunity(await this.viewer(user), id);
  }

  @Get('crm/contacts')
  async listCrmContacts(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: { q?: string; customerId?: string; contactRole?: string; channel?: string },
  ) {
    return this.org.listCrmContacts(await this.viewer(user), query);
  }

  @Post('crm/contacts')
  async createCrmContact(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.org.createCrmContact(await this.viewer(user), body);
  }

  @Patch('crm/contacts/:id')
  async updateCrmContact(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.updateCrmContact(await this.viewer(user), id, body);
  }

  @Post('crm/contacts/:id/interactions')
  async addCrmContactInteraction(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.org.addCrmContactInteraction(await this.viewer(user), id, body);
  }

  @Delete('crm/contacts/:id')
  async deleteCrmContact(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.org.deleteCrmContact(await this.viewer(user), id);
  }
}
