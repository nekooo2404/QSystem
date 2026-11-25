import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Tài liệu',
};

export default function FilesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
