import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MyTasksView } from '../../../components/qtask/MyTasksView';

export const metadata: Metadata = {
  title: 'Công việc của tôi',
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <MyTasksView />
    </Suspense>
  );
}
