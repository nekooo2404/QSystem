import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingSkeleton } from '../../../components/ui';
import { CrmWorkspace } from '../../../components/qcrm/CrmCustomers';

export const metadata: Metadata = {
  title: 'Khách hàng & Kinh doanh',
};

export default function CrmPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} label="Đang tải phân hệ QCRM" />}>
      <CrmWorkspace />
    </Suspense>
  );
}
