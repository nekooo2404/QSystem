import type { Metadata } from 'next';
import { QTaskAnalyticsView } from '../../../components/qtask/QTaskAnalyticsView';

export const metadata: Metadata = {
  title: 'Phân tích hiệu suất',
};

export default function AnalyticsPage() {
  return <QTaskAnalyticsView />;
}
