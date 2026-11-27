/**
 * Vietnam (Asia/Ho_Chi_Minh, UTC+7) calendar & clock helpers.
 * Ensures attendance, payroll, leave, and analytics calculations stay anchored
 * to Vietnam time regardless of container/server OS timezone (typically UTC).
 */

const VN_TZ = 'Asia/Ho_Chi_Minh';

const VN_PARTS_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: VN_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export interface VnNowParts {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  isoDate: string;
  ym: string;
}

export function getVnNowParts(now: Date = new Date()): VnNowParts {
  const parts = VN_PARTS_FMT.formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '00';
  const yStr = pick('year');
  const mStr = pick('month');
  const dStr = pick('day');
  const rawHour = Number(pick('hour'));
  // Intl may format midnight as "24" in some Node/ICU locales
  const hours = rawHour === 24 ? 0 : rawHour;
  const minutes = Number(pick('minute'));
  return {
    year: Number(yStr),
    month: Number(mStr),
    day: Number(dStr),
    hours,
    minutes,
    isoDate: `${yStr}-${mStr}-${dStr}`,
    ym: `${yStr}-${mStr}`,
  };
}

export function getVnTodayIso(now: Date = new Date()): string {
  return getVnNowParts(now).isoDate;
}

export function getVnCurrentMonth(now: Date = new Date()): string {
  return getVnNowParts(now).ym;
}

export function getVnCurrentYear(now: Date = new Date()): number {
  return getVnNowParts(now).year;
}

/**
 * Midnight UTC corresponding to today's Vietnam calendar date — matches
 * PostgreSQL `@db.Date` columns serialized by Prisma as `YYYY-MM-DDT00:00:00.000Z`.
 */
export function getVnTodayUtcStart(now: Date = new Date()): Date {
  return new Date(`${getVnTodayIso(now)}T00:00:00.000Z`);
}
