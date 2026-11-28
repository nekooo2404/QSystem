import { Inject, Injectable } from '@nestjs/common';
import type { ScopeViewer } from '../prisma/prisma.service';
import {
  CrmService,
  type CrmContactChannel,
  type CrmContactInteractionRecord,
  type CrmContactRecord,
  type CrmContactRole,
  type CrmCustomerRecord,
  type CrmOpportunityRecord,
  type CrmOpportunityStage,
  type CrmSegment,
  type CrmStage,
} from '../modules/crm/crm.service';
import { HrmCoreService } from '../modules/hrm/hrm-core.service';
import { OrganizationService } from '../modules/organization/organization.service';
import { ReportingService } from '../modules/reporting/reporting.service';
import { ProjectService } from '../modules/task/application/project.service';
import { TagService } from '../modules/task/application/tag.service';
import { TaskService } from '../modules/task/application/task.service';

export type {
  CrmSegment,
  CrmStage,
  CrmCustomerRecord,
  CrmOpportunityStage,
  CrmContactRole,
  CrmContactChannel,
  CrmOpportunityRecord,
  CrmContactInteractionRecord,
  CrmContactRecord,
};

/**
 * Compatibility facade preserving the legacy `OrgService` injection token
 * while delegating every domain operation to its dedicated bounded-context
 * service under `src/modules/`.
 */
@Injectable()
export class OrgService {
  constructor(
    @Inject(OrganizationService) private readonly organization: OrganizationService,
    @Inject(TaskService) private readonly tasks: TaskService,
    @Inject(ProjectService) private readonly projects: ProjectService,
    @Inject(TagService) private readonly tags: TagService,
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(HrmCoreService) private readonly hrmCore: HrmCoreService,
    @Inject(ReportingService) private readonly reporting: ReportingService,
  ) {}

  // Organization
  listDepartments = (viewer: ScopeViewer) => this.organization.listDepartments(viewer);
  createDepartment = (viewer: ScopeViewer, body: { name: string; managerId?: string; parentId?: string }) =>
    this.organization.createDepartment(viewer, body);
  updateDepartment = (
    viewer: ScopeViewer,
    id: string,
    body: { name?: string; managerId?: string; parentId?: string },
  ) => this.organization.updateDepartment(viewer, id, body);
  listUsers = (viewer: ScopeViewer) => this.organization.listUsers(viewer);
  createUser = (viewer: ScopeViewer, raw: unknown) => this.organization.createUser(viewer, raw);
  updateUser = (
    viewer: ScopeViewer,
    id: string,
    body: {
      role?: 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE';
      status?: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
      jobTitle?: string | null;
      departmentId?: string | null;
      reportsToId?: string | null;
    },
  ) => this.organization.updateUser(viewer, id, body);

  // Projects & Work Packages
  listWorkPackages = (viewer: ScopeViewer, projectId?: string) =>
    this.projects.listWorkPackages(viewer, projectId);
  listProjects = (viewer: ScopeViewer) => this.projects.listProjects(viewer);
  createProject = (viewer: ScopeViewer, raw: unknown) => this.projects.createProject(viewer, raw);
  updateProject = (viewer: ScopeViewer, id: string, raw: unknown) =>
    this.projects.updateProject(viewer, id, raw);
  deleteProject = (viewer: ScopeViewer, id: string) => this.projects.deleteProject(viewer, id);
  createWorkPackage = (viewer: ScopeViewer, raw: unknown) =>
    this.projects.createWorkPackage(viewer, raw);
  updateWorkPackage = (viewer: ScopeViewer, id: string, raw: unknown) =>
    this.projects.updateWorkPackage(viewer, id, raw);

  // Tasks, Checklists, Subtasks, Dependencies & Recurrence
  listTasks = (viewer: ScopeViewer, rawQuery: Record<string, unknown>) =>
    this.tasks.listTasks(viewer, rawQuery);
  createTask = (viewer: ScopeViewer, raw: unknown) => this.tasks.createTask(viewer, raw);
  updateTask = (viewer: ScopeViewer, id: string, raw: unknown) =>
    this.tasks.updateTask(viewer, id, raw);
  runDueRecurringTasks = (viewer: ScopeViewer) => this.tasks.runDueRecurringTasks(viewer);
  listTaskComments = (viewer: ScopeViewer, taskId: string) =>
    this.tasks.listTaskComments(viewer, taskId);
  addTaskComment = (viewer: ScopeViewer, taskId: string, raw: unknown) =>
    this.tasks.addTaskComment(viewer, taskId, raw);
  listTaskHistory = (viewer: ScopeViewer, taskId: string) =>
    this.tasks.listTaskHistory(viewer, taskId);
  addTaskHistory = (viewer: ScopeViewer, taskId: string, raw: unknown) =>
    this.tasks.addTaskHistory(viewer, taskId, raw);
  addTaskAttachment = (viewer: ScopeViewer, taskId: string, raw: unknown) =>
    this.tasks.addTaskAttachment(viewer, taskId, raw);
  listTaskAttachments = (viewer: ScopeViewer, taskId: string) =>
    this.tasks.listTaskAttachments(viewer, taskId);
  getTaskAttachmentDownload = (viewer: ScopeViewer, taskId: string, attachmentId: string) =>
    this.tasks.getTaskAttachmentDownload(viewer, taskId, attachmentId);
  deleteTaskAttachment = (viewer: ScopeViewer, taskId: string, attachmentId: string) =>
    this.tasks.deleteTaskAttachment(viewer, taskId, attachmentId);
  listTaskChecklist = (viewer: ScopeViewer, taskId: string) =>
    this.tasks.listTaskChecklist(viewer, taskId);
  addTaskChecklistItem = (viewer: ScopeViewer, taskId: string, raw: unknown) =>
    this.tasks.addTaskChecklistItem(viewer, taskId, raw);
  updateTaskChecklistItem = (viewer: ScopeViewer, taskId: string, itemId: string, raw: unknown) =>
    this.tasks.updateTaskChecklistItem(viewer, taskId, itemId, raw);
  deleteTaskChecklistItem = (viewer: ScopeViewer, taskId: string, itemId: string) =>
    this.tasks.deleteTaskChecklistItem(viewer, taskId, itemId);
  convertChecklistItemToSubtask = (
    viewer: ScopeViewer,
    taskId: string,
    itemId: string,
    raw: unknown,
  ) => this.tasks.convertChecklistItemToSubtask(viewer, taskId, itemId, raw);
  listTaskSubtasks = (viewer: ScopeViewer, taskId: string) =>
    this.tasks.listTaskSubtasks(viewer, taskId);
  listTaskDependencies = (viewer: ScopeViewer, taskId: string) =>
    this.tasks.listTaskDependencies(viewer, taskId);
  addTaskDependency = (viewer: ScopeViewer, taskId: string, raw: unknown) =>
    this.tasks.addTaskDependency(viewer, taskId, raw);
  removeTaskDependency = (viewer: ScopeViewer, taskId: string, dependsOnTaskId: string) =>
    this.tasks.removeTaskDependency(viewer, taskId, dependsOnTaskId);
  setTaskTags = (viewer: ScopeViewer, taskId: string, raw: unknown) =>
    this.tasks.setTaskTags(viewer, taskId, raw);

  // Tags
  listTags = (viewer: ScopeViewer) => this.tags.listTags(viewer);
  createTag = (viewer: ScopeViewer, raw: unknown) => this.tags.createTag(viewer, raw);
  updateTag = (viewer: ScopeViewer, id: string, raw: unknown) => this.tags.updateTag(viewer, id, raw);
  deleteTag = (viewer: ScopeViewer, id: string) => this.tags.deleteTag(viewer, id);

  // HRM Core (Leaves, Calendar, Attendance)
  listLeaves = (viewer: ScopeViewer) => this.hrmCore.listLeaves(viewer);
  createLeave = (viewer: ScopeViewer, raw: unknown) => this.hrmCore.createLeave(viewer, raw);
  reviewLeave = (viewer: ScopeViewer, id: string, raw: unknown) =>
    this.hrmCore.reviewLeave(viewer, id, raw);
  listCalendarEvents = (viewer: ScopeViewer, from?: string, to?: string) =>
    this.hrmCore.listCalendarEvents(viewer, from, to);
  createCalendarEvent = (viewer: ScopeViewer, raw: unknown) =>
    this.hrmCore.createCalendarEvent(viewer, raw);
  updateCalendarEvent = (viewer: ScopeViewer, id: string, raw: unknown) =>
    this.hrmCore.updateCalendarEvent(viewer, id, raw);
  deleteCalendarEvent = (viewer: ScopeViewer, id: string) =>
    this.hrmCore.deleteCalendarEvent(viewer, id);
  listAttendance = (viewer: ScopeViewer, date?: string) => this.hrmCore.listAttendance(viewer, date);
  attendanceCheckIn = (viewer: ScopeViewer) => this.hrmCore.attendanceCheckIn(viewer);
  attendanceCheckOut = (viewer: ScopeViewer) => this.hrmCore.attendanceCheckOut(viewer);

  // CRM
  listCrmCustomers = (
    viewer: ScopeViewer,
    query?: { q?: string; segment?: string; stage?: string; cursor?: string; limit?: string | number },
  ) => this.crm.listCustomers(viewer, query);
  createCrmCustomer = (viewer: ScopeViewer, raw: unknown) => this.crm.createCustomer(viewer, raw);
  updateCrmCustomer = (viewer: ScopeViewer, id: string, raw: unknown) =>
    this.crm.updateCustomer(viewer, id, raw);
  deleteCrmCustomer = (viewer: ScopeViewer, id: string) => this.crm.deleteCustomer(viewer, id);
  listCrmOpportunities = (
    viewer: ScopeViewer,
    query?: { q?: string; stage?: string; ownerId?: string; customerId?: string; cursor?: string; limit?: string | number },
  ) => this.crm.listDeals(viewer, query);
  createCrmOpportunity = (viewer: ScopeViewer, raw: unknown) => this.crm.createDeal(viewer, raw);
  updateCrmOpportunity = (viewer: ScopeViewer, id: string, raw: unknown) =>
    this.crm.updateDeal(viewer, id, raw);
  deleteCrmOpportunity = (viewer: ScopeViewer, id: string) => this.crm.deleteDeal(viewer, id);
  listCrmContacts = (
    viewer: ScopeViewer,
    query?: { q?: string; customerId?: string; contactRole?: string; channel?: string; cursor?: string; limit?: string | number },
  ) => this.crm.listContacts(viewer, query);
  createCrmContact = (viewer: ScopeViewer, raw: unknown) => this.crm.createContact(viewer, raw);
  updateCrmContact = (viewer: ScopeViewer, id: string, raw: unknown) =>
    this.crm.updateContact(viewer, id, raw);
  addCrmContactInteraction = (viewer: ScopeViewer, id: string, raw: unknown) =>
    this.crm.addContactInteraction(viewer, id, raw);
  deleteCrmContact = (viewer: ScopeViewer, id: string) => this.crm.deleteContact(viewer, id);

  // Reporting
  crmSummary = (viewer: ScopeViewer) => this.reporting.crmSummary(viewer);
  taskAnalytics = (viewer: ScopeViewer) => this.reporting.taskAnalytics(viewer);
}
