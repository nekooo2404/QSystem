import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Bảng tin nội bộ',
};

export default function SocialLayout({ children }: { children: React.ReactNode }) {
  return children;
}
