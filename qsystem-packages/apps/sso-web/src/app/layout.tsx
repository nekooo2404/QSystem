import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '../styles/sso-global.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Cổng SSO — Đăng nhập tập trung đa ứng dụng',
  description: 'Hệ thống xác thực tập trung OIDC/OAuth2 dùng chung cho nhiều ứng dụng web, SPA và mobile.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
