import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingSkeleton } from '../../../components/ui';
import { TaskWorkflowCanvas } from '../../../features/task';

export const metadata: Metadata = {
  title: 'Luồng công việc',
};

export default function TaskWorkflowPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} label="Đang tải sơ đồ Workflow QTask" />}>
      <TaskWorkflowCanvas />
    </Suspense>
  );
}
