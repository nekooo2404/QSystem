import type { Metadata } from 'next';
import { QTaskCalendarView } from '../../../components/qtask/QTaskCalendarView';

export const metadata: Metadata = {
  title: 'Lịch công việc',
};

export default function CalendarPage() {
  return <QTaskCalendarView />;
}
