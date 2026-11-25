import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Thông báo',
};

export default function NotificationsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
