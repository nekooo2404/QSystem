import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'QSystem SSO — Đăng nhập tập trung',
  description: 'Hệ thống xác thực tập trung OIDC/OAuth2 dùng chung cho QSystem và các ứng dụng web.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
