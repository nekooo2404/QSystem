import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingSkeleton } from '../../../components/ui';
import { AssetWorkspace } from '../../../features/asset';

export const metadata: Metadata = {
  title: 'Quản lý Tài sản',
};

export default function AssetsPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} label="Đang tải phân hệ QAsset" />}>
      <AssetWorkspace />
    </Suspense>
  );
}
