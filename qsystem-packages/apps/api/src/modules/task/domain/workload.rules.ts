export type ScheduledTask = {
  id: string; title: string; assigneeId: string | null; dueDate: string;
  startDate: string | null; estimatedHours: number | null; status: string;
};
export type Absence = { userId: string; fromDate: string; toDate: string };
const DAY = 86_400_000;
const date = (value: string) => Date.parse(value + 'T00:00:00Z');
export function workingDays(from: string, to: string): string[] {
  const start = date(from), end = date(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || end - start > DAY * 3660) return [];
  const days: string[] = [];
  for (let time = start; time <= end; time += DAY) {
    const d = new Date(time);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) days.push(d.toISOString().slice(0, 10));
  }
  return days;
}
/** Estimated effort spread across weekdays; missing estimates are explicitly unknown. */
export function calculateWorkload(
  users: { id: string; name: string; status: string }[],
  tasks: ScheduledTask[], leaves: Absence[], from: string, to: string, dailyCapacity = 8,
) {
  const days = workingDays(from, to);
  return users.map(user => {
    const assigned = tasks.filter(t => t.assigneeId === user.id && t.status !== 'Hoàn thành');
    const totals = new Map(days.map(day => [day, 0]));
    const unscheduled: string[] = [], conflicts: string[] = [];
    for (const task of assigned) {
      const planned = task.startDate ? workingDays(task.startDate, task.dueDate) : [];
      if (!planned.length || task.estimatedHours === null) { unscheduled.push(task.id); continue; }
      const share = task.estimatedHours / planned.length;
      for (const day of planned) if (totals.has(day)) {
        totals.set(day, totals.get(day)! + share);
        if (leaves.some(l => l.userId === user.id && l.fromDate <= day && l.toDate >= day)) conflicts.push(task.id);
      }
    }
    const daily = days.map(day => {
      const absent = user.status !== 'ACTIVE' || leaves.some(l => l.userId === user.id && l.fromDate <= day && l.toDate >= day);
      return { day, hours: Math.round(totals.get(day)! * 100) / 100, capacity: absent ? 0 : dailyCapacity };
    });
    const plannedHours = Math.round(daily.reduce((sum, d) => sum + d.hours, 0) * 100) / 100;
    const capacityHours = daily.reduce((sum, d) => sum + d.capacity, 0);
    return {
      userId: user.id, name: user.name, status: user.status, activeTasks: assigned.length,
      plannedHours, capacityHours, daily, unscheduled, conflicts: Array.from(new Set(conflicts)),
      overloaded: daily.some(d => d.hours > d.capacity),
      taskIds: assigned.map(t => t.id),
    };
  });
}
