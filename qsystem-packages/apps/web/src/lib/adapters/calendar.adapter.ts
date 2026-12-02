import { apiFetch } from '../api/client';
import { formatLocalTimeHm, getLocalDateIso, getUserTimeZone, resolveCalendarIso } from '../date';
import type { Task } from './tasks.adapter';

export interface OrgCalendarEventRecord {
  id: string;
  title: string;
  startsAt: string;
  endsAt?: string | null;
  color: string;
  description?: string | null;
}

export interface CalendarEventView {
  id: string;
  iso: string;
  title: string;
  time: string;
  duration: string;
  color: string;
  day: number;
  month: number;
  year: number;
}

export interface WeeklyAgendaEntry {
  id: string;
  iso: string;
  title: string;
  subtitle: string;
  timeSort: string;
  kind: 'event' | 'task';
  taskId?: string;
}

export const CALENDAR_CHANGED_EVENT = 'qsystem:calendar-changed';

export function notifyCalendarChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CALENDAR_CHANGED_EVENT));
  }
}

export async function listCalendarEvents(): Promise<OrgCalendarEventRecord[]> {
  const rows = await apiFetch<OrgCalendarEventRecord[]>('/api/org/events');
  return Array.isArray(rows) ? rows : [];
}

export async function createCalendarEvent(input: {
  title: string;
  startsAt: string;
  color: string;
}): Promise<OrgCalendarEventRecord> {
  const created = await apiFetch<OrgCalendarEventRecord>('/api/org/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  notifyCalendarChanged();
  return created;
}

export async function deleteCalendarEvent(eventId: string): Promise<void> {
  await apiFetch(`/api/org/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
  notifyCalendarChanged();
}

export function mapOrgEventToCalendarView(
  row: OrgCalendarEventRecord,
  timeZone: string = getUserTimeZone(),
): CalendarEventView | null {
  const start = new Date(row.startsAt);
  if (Number.isNaN(start.getTime())) return null;
  const iso = getLocalDateIso(start, timeZone);
  const [y, m, d] = iso.split('-').map(Number);
  return {
    id: row.id,
    iso,
    title: row.title,
    time: formatLocalTimeHm(start, timeZone),
    duration: 'Sự kiện',
    color: row.color || 'blue',
    day: d || start.getDate(),
    month: m || start.getMonth() + 1,
    year: y || start.getFullYear(),
  };
}

export function mapTaskDeadlineToCalendarView(
  task: Pick<Task, 'id' | 'code' | 'title' | 'dueDate'> & { status: string },
  timeZone: string = getUserTimeZone(),
): CalendarEventView | null {
  if (task.status === 'Hoàn thành') return null;
  const iso = resolveCalendarIso(task.dueDate, timeZone);
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const parsed = new Date(task.dueDate);
  const hasExplicitTime =
    typeof task.dueDate === 'string' &&
    task.dueDate.includes('T') &&
    !Number.isNaN(parsed.getTime());
  return {
    id: `task-${task.id}`,
    iso,
    title: `Hạn chót · ${task.title}`,
    time: hasExplicitTime ? formatLocalTimeHm(parsed, timeZone) : '23:59',
    duration: task.code,
    color: 'amber',
    day: d,
    month: m,
    year: y,
  };
}

export function buildWeeklyAgendaEntries(
  events: ReadonlyArray<CalendarEventView>,
  tasks: ReadonlyArray<Pick<Task, 'id' | 'code' | 'title' | 'dueDate' | 'status' | 'assigneeName'>>,
  timeZone: string = getUserTimeZone(),
): WeeklyAgendaEntry[] {
  const entries: WeeklyAgendaEntry[] = [];
  for (const ev of events) {
    entries.push({
      id: ev.id,
      iso: ev.iso,
      title: ev.time ? `${ev.time} · ${ev.title}` : ev.title,
      subtitle: ev.duration || 'Sự kiện lịch',
      timeSort: `0_${ev.time || '00:00'}`,
      kind: 'event',
    });
  }
  for (const task of tasks) {
    if (task.status === 'Hoàn thành') continue;
    const iso = resolveCalendarIso(task.dueDate, timeZone);
    if (!iso) continue;
    entries.push({
      id: `task-${task.id}`,
      iso,
      title: `Hạn chót · ${task.title}`,
      subtitle: task.assigneeName ? `${task.code} · ${task.assigneeName}` : task.code,
      timeSort: '1_23:59',
      kind: 'task',
      taskId: task.id,
    });
  }
  return entries.sort((a, b) => a.timeSort.localeCompare(b.timeSort));
}
