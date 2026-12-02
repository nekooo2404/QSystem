import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingSkeleton } from '../../../components/ui';
import { FinanceWorkspace } from '../../../features/finance';

export const metadata: Metadata = {
  title: 'Sổ quỹ & Dòng tiền',
};

export default function FinancePage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} label="Đang tải phân hệ QFinance" />}>
      <FinanceWorkspace />
    </Suspense>
  );
}
