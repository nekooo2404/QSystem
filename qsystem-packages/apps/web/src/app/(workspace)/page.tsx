import type { Metadata } from 'next';
import { Suspense } from 'react';
import { QTaskWorkspace } from '../../components/qtask/QTaskWorkspace';

export const metadata: Metadata = {
  title: 'Tất cả công việc',
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <QTaskWorkspace />
    </Suspense>
  );
}
