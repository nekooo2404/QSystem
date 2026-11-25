import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CrmWorkspace } from '../../../components/qcrm/CrmCustomers';

export const metadata: Metadata = {
  title: 'Khách hàng & Kinh doanh',
};

export default function CrmPage() {
  return (
    <Suspense fallback={null}>
      <CrmWorkspace />
    </Suspense>
  );
}
