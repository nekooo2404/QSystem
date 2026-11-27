import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ForgetPasswordView } from '../../components/auth/ForgetPasswordView';

export const metadata: Metadata = {
  title: 'Quên mật khẩu',
};

export default function ForgetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ForgetPasswordView />
    </Suspense>
  );
}
