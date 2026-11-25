import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Nhân sự & Tổ chức',
};

export default function OrgLayout({ children }: { children: React.ReactNode }) {
  return children;
}
