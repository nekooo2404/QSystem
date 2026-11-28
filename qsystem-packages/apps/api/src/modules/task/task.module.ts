import { Module } from '@nestjs/common';
import { IamModule } from '../../iam/iam.module';
import { ProjectService } from './application/project.service';
import { TagService } from './application/tag.service';
import { TaskService } from './application/task.service';
import { TaskRepository } from './infrastructure/task.repository';
import { ProjectController } from './presentation/project.controller';
import { TagController } from './presentation/tag.controller';
import { TaskController } from './presentation/task.controller';

@Module({
  imports: [IamModule],
  controllers: [TaskController, ProjectController, TagController],
  providers: [TaskRepository, TaskService, ProjectService, TagService],
  exports: [TaskService, ProjectService, TagService],
})
export class TaskModule {}
