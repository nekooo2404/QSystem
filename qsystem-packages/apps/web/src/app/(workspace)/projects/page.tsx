import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProjectsView } from '../../../components/qtask/ProjectsView';

export const metadata: Metadata = {
  title: 'Dự án',
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ProjectsView />
    </Suspense>
  );
}
