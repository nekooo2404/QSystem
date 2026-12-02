import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '../../../iam';
import type { RequestViewer } from '../../../iam';
import { AbilitiesFactory } from '../../../common/abilities.factory';
import { Idempotent } from '../../../infrastructure/http/idempotent.decorator';
import { TaskService } from '../application/task.service';

@Controller(['api/v1/tasks', 'org/tasks'])
export class TaskController {
  constructor(
    @Inject(TaskService) private readonly tasks: TaskService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get()
  async listTasks(
    @CurrentUser() user: RequestViewer | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.tasks.listTasks(await this.viewer(user), query);
  }

  @Get('workflow-graph')
  async getWorkflowGraph(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('projectId') projectId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('status') status?: string,
  ) {
    return this.tasks.getWorkflowGraph(await this.viewer(user), {
      projectId: projectId?.trim() || undefined,
      departmentId: departmentId?.trim() || undefined,
      status: status?.trim() || undefined,
    });
  }

  @Post()
  @Idempotent()
  async createTask(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.tasks.createTask(await this.viewer(user), body);
  }

  @Post('recurring/run-due')
  async runDueRecurringTasks(@CurrentUser() user: RequestViewer | undefined) {
    return this.tasks.runDueRecurringTasks(await this.viewer(user));
  }

  @Patch(':id')
  async updateTask(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.tasks.updateTask(await this.viewer(user), id, body);
  }

  @Get(':id/comments')
  async listTaskComments(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.tasks.listTaskComments(await this.viewer(user), id);
  }

  @Post(':id/comments')
  async addTaskComment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.tasks.addTaskComment(await this.viewer(user), id, body);
  }

  @Get(':id/history')
  async listTaskHistory(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.tasks.listTaskHistory(await this.viewer(user), id);
  }

  @Post(':id/history')
  async addTaskHistory(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.tasks.addTaskHistory(await this.viewer(user), id, body);
  }

  @Post(':id/attachments')
  async addTaskAttachment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.tasks.addTaskAttachment(await this.viewer(user), id, body);
  }

  @Get(':id/attachments')
  async listTaskAttachments(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.tasks.listTaskAttachments(await this.viewer(user), id);
  }

  @Get(':taskId/attachments/:attachmentId/download')
  async downloadTaskAttachment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('taskId') taskId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.tasks.getTaskAttachmentDownload(await this.viewer(user), taskId, attachmentId);
  }

  @Delete(':taskId/attachments/:attachmentId')
  async deleteTaskAttachment(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('taskId') taskId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.tasks.deleteTaskAttachment(await this.viewer(user), taskId, attachmentId);
  }

  @Get(':id/checklist')
  async listTaskChecklist(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.tasks.listTaskChecklist(await this.viewer(user), id);
  }

  @Post(':id/checklist')
  async addTaskChecklistItem(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.tasks.addTaskChecklistItem(await this.viewer(user), id, body);
  }

  @Patch(':id/checklist/:itemId')
  async updateTaskChecklistItem(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
  ) {
    return this.tasks.updateTaskChecklistItem(await this.viewer(user), id, itemId, body);
  }

  @Delete(':id/checklist/:itemId')
  async deleteTaskChecklistItem(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.tasks.deleteTaskChecklistItem(await this.viewer(user), id, itemId);
  }

  @Post(':id/checklist/:itemId/convert')
  async convertChecklistItemToSubtask(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
  ) {
    return this.tasks.convertChecklistItemToSubtask(await this.viewer(user), id, itemId, body);
  }

  @Get(':id/subtasks')
  async listTaskSubtasks(@CurrentUser() user: RequestViewer | undefined, @Param('id') id: string) {
    return this.tasks.listTaskSubtasks(await this.viewer(user), id);
  }

  @Get(':id/dependencies')
  async listTaskDependencies(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
  ) {
    return this.tasks.listTaskDependencies(await this.viewer(user), id);
  }

  @Post(':id/dependencies')
  async addTaskDependency(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.tasks.addTaskDependency(await this.viewer(user), id, body);
  }

  @Delete(':id/dependencies/:depTaskId')
  async removeTaskDependency(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Param('depTaskId') depTaskId: string,
  ) {
    return this.tasks.removeTaskDependency(await this.viewer(user), id, depTaskId);
  }

  @Put(':id/tags')
  async setTaskTags(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.tasks.setTaskTags(await this.viewer(user), id, body);
  }
}
