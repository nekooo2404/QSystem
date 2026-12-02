import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingSkeleton } from '../../../components/ui';
import { SupplyWorkspace } from '../../../features/supply';

export const metadata: Metadata = {
  title: 'Kho & Mua hàng',
};

export default function SupplyPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} label="Đang tải phân hệ QSupply" />}>
      <SupplyWorkspace />
    </Suspense>
  );
}
