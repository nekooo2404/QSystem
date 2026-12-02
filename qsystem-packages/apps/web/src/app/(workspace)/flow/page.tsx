import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingSkeleton } from '../../../components/ui';
import { FlowWorkspace } from '../../../features/flow';

export const metadata: Metadata = {
  title: 'Quy trình & Đơn từ',
};

export default function FlowPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} label="Đang tải phân hệ QFlow" />}>
      <FlowWorkspace />
    </Suspense>
  );
}
