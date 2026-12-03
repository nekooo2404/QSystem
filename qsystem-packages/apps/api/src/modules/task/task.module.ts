import { Module } from '@nestjs/common';
import { IamModule } from '../../iam';
import { ProjectOperationsService } from './application/project-operations.service';
import { ProjectService } from './application/project.service';
import { TagService } from './application/tag.service';
import { TaskAccessHelper } from './application/task-access.helper';
import { TaskChecklistService } from './application/task-checklist.service';
import { TaskCollaborationService } from './application/task-collaboration.service';
import { TaskDependencyService } from './application/task-dependency.service';
import { TaskService } from './application/task.service';
import { TaskRepository } from './infrastructure/task.repository';
import { ProjectController } from './presentation/project.controller';
import { TagController } from './presentation/tag.controller';
import { TaskController } from './presentation/task.controller';

@Module({
  imports: [IamModule],
  controllers: [TaskController, ProjectController, TagController],
  providers: [
    TaskRepository,
    TaskAccessHelper,
    TaskCollaborationService,
    TaskChecklistService,
    TaskDependencyService,
    TaskService,
    ProjectService,
    ProjectOperationsService,
    TagService,
  ],
  exports: [TaskService, ProjectService, TagService],
})
export class TaskModule {}
