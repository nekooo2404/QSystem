'use client';

import * as React from 'react';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addLocalDaysIso, getLocalDateIso } from '../../lib/date';
import type { TaskOverviewDailyPoint } from '../../features/task/types/task-workspace.types';
import { EmptyState } from '../ui';
import type { TaskViewItem } from './TaskDetailContent';
import { qtaskStyles } from './qtask.styles';

type ChartRange = 'this-week' | 'next-7';

const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!Number.isFinite(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function toIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getMondayOfIsoWeek(todayIso: string): string {
  const parts = parseIsoParts(todayIso);
  if (!parts) return todayIso;
  const d = new Date(parts.year, parts.month - 1, parts.day);
  const dow = d.getDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diffToMon);
  return toIsoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

function weekdayLabelForIso(iso: string): string {
  const parts = parseIsoParts(iso);
  if (!parts) return '';
  const d = new Date(parts.year, parts.month - 1, parts.day);
  const dow = d.getDay();
  return WEEKDAY_SHORT[dow === 0 ? 6 : dow - 1];
}

function buildSmoothPath(points: ReadonlyArray<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function OverviewSplineChart({
  tasks,
  serverDailySeries,
}: {
  tasks: TaskViewItem[];
  serverDailySeries?: ReadonlyArray<TaskOverviewDailyPoint>;
}) {
  const [range, setRange] = React.useState<ChartRange>('this-week');
  const todayIso = getLocalDateIso();
  const gradientId = React.useId();

  const series = React.useMemo(() => {
    const startIso = range === 'this-week' ? getMondayOfIsoWeek(todayIso) : todayIso;
    const startParts = parseIsoParts(startIso);
    const startDate = startParts
      ? new Date(startParts.year, startParts.month - 1, startParts.day)
      : new Date();
    const dates = Array.from({ length: 7 }, (_, i) => addLocalDaysIso(i, startDate));

    const serverByDate = new Map<string, TaskOverviewDailyPoint>();
    if (serverDailySeries && serverDailySeries.length > 0) {
      for (const point of serverDailySeries) {
        serverByDate.set(point.date, point);
      }
    }

    const fallbackByDate = new Map<string, { due: number; completed: number }>();
    if (serverByDate.size === 0) {
      for (const task of tasks) {
        if (!task.dueDate) continue;
        const entry = fallbackByDate.get(task.dueDate) ?? { due: 0, completed: 0 };
        entry.due += 1;
        if (task.status === 'Hoàn thành') entry.completed += 1;
        fallbackByDate.set(task.dueDate, entry);
      }
    }

    return dates.map((iso) => {
      const parts = parseIsoParts(iso);
      const fromServer = serverByDate.get(iso);
      const fromLocal = fallbackByDate.get(iso);
      return {
        iso,
        label: weekdayLabelForIso(iso),
        shortDate: parts
          ? `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}`
          : iso,
        due: fromServer ? fromServer.due : (fromLocal?.due ?? 0),
        completed: fromServer ? fromServer.completed : (fromLocal?.completed ?? 0),
        isToday: iso === todayIso,
      };
    });
  }, [tasks, serverDailySeries, range, todayIso]);

  const defaultIndex = React.useMemo(() => {
    const todayIdx = series.findIndex((s) => s.isToday);
    if (todayIdx >= 0) return todayIdx;
    let peakIdx = 0;
    for (let i = 1; i < series.length; i += 1) {
      if (series[i].due > series[peakIdx].due) peakIdx = i;
    }
    return peakIdx;
  }, [series]);

  const [activeIndex, setActiveIndex] = React.useState<number>(defaultIndex);
  React.useEffect(() => {
    setActiveIndex(defaultIndex);
  }, [defaultIndex]);

  const viewW = 420;
  const viewH = 180;
  const padL = 28;
  const padR = 16;
  const padT = 36;
  const padB = 18;
  const chartW = viewW - padL - padR;
  const chartH = viewH - padT - padB;
  const maxVal = Math.max(3, ...series.map((s) => Math.max(s.due, s.completed)));
  const yCeiling = Math.ceil(maxVal / 3) * 3;
  const yTicks = [0, Math.round(yCeiling / 3), Math.round((yCeiling * 2) / 3), yCeiling];

  const duePoints = series.map((item, idx) => {
    const x = padL + (chartW * idx) / Math.max(1, series.length - 1);
    const y = padT + chartH - (yCeiling > 0 ? item.due / yCeiling : 0) * chartH;
    return { ...item, x, y };
  });

  const donePoints = series.map((item, idx) => {
    const x = padL + (chartW * idx) / Math.max(1, series.length - 1);
    const y = padT + chartH - (yCeiling > 0 ? item.completed / yCeiling : 0) * chartH;
    return { ...item, x, y };
  });

  const dueLinePath = buildSmoothPath(duePoints);
  const doneLinePath = buildSmoothPath(donePoints);
  const dueAreaPath =
    duePoints.length > 0
      ? `${dueLinePath} L ${duePoints[duePoints.length - 1].x.toFixed(1)} ${(padT + chartH).toFixed(1)} L ${duePoints[0].x.toFixed(1)} ${(padT + chartH).toFixed(1)} Z`
      : '';

  const safeIdx = Math.min(activeIndex, Math.max(0, duePoints.length - 1));
  const activePoint = duePoints[safeIdx];
  const tooltipText = activePoint ? `${activePoint.due} tới hạn · ${activePoint.completed} xong` : '';
  const tooltipW = 128;
  const tooltipX = activePoint
    ? Math.min(viewW - tooltipW - 4, Math.max(padL, activePoint.x - tooltipW / 2))
    : padL;
  const tooltipY = activePoint ? Math.max(4, activePoint.y - 34) : 4;

  return (
    <Card padding={5} xstyle={qtaskStyles.sectionCard}>
      <VStack gap={3}>
        <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
          <VStack gap={1}>
            <Heading level={2}>Tiến độ công việc</Heading>
            <div {...stylex.props(qtaskStyles.splineLegendRow)}>
              <HStack gap={1.5} vAlign="center">
                <span {...stylex.props(qtaskStyles.splineLegendDotDue)} aria-hidden="true" />
                <Text type="supporting" color="secondary">
                  Tới hạn
                </Text>
              </HStack>
              <HStack gap={1.5} vAlign="center">
                <span {...stylex.props(qtaskStyles.splineLegendDotDone)} aria-hidden="true" />
                <Text type="supporting" color="secondary">
                  Hoàn thành
                </Text>
              </HStack>
            </div>
          </VStack>

          <div {...stylex.props(qtaskStyles.overviewSelectorCompact)}>
            <Selector
              id="overview-chart-range"
              label="Khoảng thời gian biểu đồ"
              isLabelHidden
              size="sm"
              width="100%"
              value={range}
              onChange={(val) => setRange((val as ChartRange) || 'this-week')}
              options={[
                { value: 'this-week', label: 'Tuần này' },
                { value: 'next-7', label: '7 ngày tới' },
              ]}
            />
          </div>
        </HStack>

        <div {...stylex.props(qtaskStyles.splineWrap)}>
          <svg
            viewBox={`0 0 ${viewW} ${viewH}`}
            role="img"
            aria-label="Biểu đồ khối lượng công việc tới hạn và hoàn thành theo ngày"
            {...stylex.props(qtaskStyles.splineSvg)}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.18" />
                <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {yTicks.map((tick) => {
              const y = padT + chartH - (tick / yCeiling) * chartH;
              return (
                <g key={tick}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={viewW - padR}
                    y2={y}
                    stroke="var(--color-border)"
                    strokeWidth="1"
                    strokeDasharray={tick === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="10"
                    fill="var(--color-text-secondary)"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {dueAreaPath ? <path d={dueAreaPath} fill={`url(#${gradientId})`} /> : null}
            {dueLinePath ? (
              <path
                d={dueLinePath}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
            {doneLinePath ? (
              <path
                d={doneLinePath}
                fill="none"
                stroke="var(--color-icon-green)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}

            {donePoints.map((pt, idx) => (
              <circle
                key={`done-${pt.iso}`}
                cx={pt.x}
                cy={pt.y}
                r={idx === safeIdx ? 4.2 : 2.6}
                fill={idx === safeIdx ? 'var(--color-background-card)' : 'var(--color-icon-green)'}
                stroke="var(--color-icon-green)"
                strokeWidth={idx === safeIdx ? 2 : 1.2}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => setActiveIndex(idx)}
              />
            ))}

            {duePoints.map((pt, idx) => {
              const isSelected = idx === safeIdx;
              return (
                <circle
                  key={`due-${pt.iso}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 5 : 3.2}
                  fill={isSelected ? 'var(--color-background-card)' : 'var(--color-accent)'}
                  stroke="var(--color-accent)"
                  strokeWidth={isSelected ? 2.5 : 1.5}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => setActiveIndex(idx)}
                />
              );
            })}

            {activePoint ? (
              <g>
                <rect
                  x={tooltipX}
                  y={tooltipY}
                  width={tooltipW}
                  height={24}
                  rx={6}
                  fill="var(--color-background-card)"
                  stroke="var(--color-border-emphasized)"
                  strokeWidth="1"
                />
                <text
                  x={tooltipX + tooltipW / 2}
                  y={tooltipY + 15.5}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="600"
                  fill="var(--color-text-primary)"
                >
                  {tooltipText}
                </text>
              </g>
            ) : null}
          </svg>

          <div {...stylex.props(qtaskStyles.splineDayRow)}>
            {duePoints.map((pt, idx) => {
              const isSelected = idx === safeIdx;
              return (
                <button
                  key={pt.iso}
                  type="button"
                  aria-label={`${pt.label} (${pt.shortDate}): ${pt.due} tới hạn, ${pt.completed} hoàn thành`}
                  aria-pressed={isSelected}
                  onClick={() => setActiveIndex(idx)}
                  onMouseEnter={() => setActiveIndex(idx)}
                  {...stylex.props(
                    qtaskStyles.splineDayBtn,
                    isSelected && qtaskStyles.splineDayBtnActive,
                  )}
                >
                  {pt.label}
                </button>
              );
            })}
          </div>
        </div>
      </VStack>
    </Card>
  );
}

const DONUT_RADIUS = 46;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

export function OverviewPriorityDonut({
  tasks,
  serverByPriority,
  serverTotal,
}: {
  tasks: TaskViewItem[];
  serverByPriority?: Record<string, number>;
  serverTotal?: number;
}) {
  const hasServerPriority =
    serverByPriority !== undefined &&
    typeof serverTotal === 'number' &&
    serverTotal >= 0;

  const highCount = hasServerPriority
    ? (serverByPriority.HIGH ?? 0) + (serverByPriority.URGENT ?? 0)
    : tasks.filter((t) => t.priority === 'Ưu tiên cao').length;
  const lowCount = hasServerPriority
    ? (serverByPriority.LOW ?? 0)
    : tasks.filter((t) => t.priority === 'Thấp').length;
  const total = hasServerPriority ? serverTotal : tasks.length;
  const mediumCount = hasServerPriority
    ? Math.max(0, serverByPriority.NORMAL ?? total - highCount - lowCount)
    : Math.max(0, total - highCount - lowCount);

  const segments = [
    {
      id: 'high',
      label: 'Cao',
      count: highCount,
      color: 'var(--color-icon-red)',
      dotStyle: qtaskStyles.priorityDotHigh,
    },
    {
      id: 'medium',
      label: 'Trung bình',
      count: mediumCount,
      color: 'var(--color-icon-yellow)',
      dotStyle: qtaskStyles.priorityDotMedium,
    },
    {
      id: 'low',
      label: 'Thấp',
      count: lowCount,
      color: 'var(--color-icon-green)',
      dotStyle: qtaskStyles.priorityDotLow,
    },
  ];

  let cumulativeLength = 0;
  const arcs = segments
    .filter((s) => s.count > 0)
    .map((seg) => {
      const length = total > 0 ? (seg.count / total) * DONUT_CIRCUMFERENCE : 0;
      const offset = -cumulativeLength;
      cumulativeLength += length;
      return { ...seg, length, offset };
    });

  return (
    <Card padding={5} xstyle={qtaskStyles.sectionCard}>
      <VStack gap={3}>
        <Heading level={2}>Theo mức ưu tiên</Heading>

        {total === 0 ? (
          <EmptyState inline title="Chưa có dữ liệu ưu tiên" />
        ) : (
          <div {...stylex.props(qtaskStyles.priorityDonutWrap)}>
            <div {...stylex.props(qtaskStyles.priorityDonutCanvas)} aria-hidden="true">
              <svg viewBox="0 0 120 120" {...stylex.props(qtaskStyles.priorityDonutSvg)}>
                <circle
                  cx="60"
                  cy="60"
                  r={DONUT_RADIUS}
                  fill="none"
                  stroke="var(--color-track)"
                  strokeWidth="16"
                />
                {arcs.map((arc) => (
                  <circle
                    key={arc.id}
                    cx="60"
                    cy="60"
                    r={DONUT_RADIUS}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth="16"
                    strokeLinecap="butt"
                    strokeDasharray={`${arc.length} ${DONUT_CIRCUMFERENCE}`}
                    strokeDashoffset={arc.offset}
                  />
                ))}
              </svg>
              <div {...stylex.props(qtaskStyles.priorityDonutCenter)}>
                <Text as="span" type="large" weight="bold" hasTabularNumbers>
                  {total}
                </Text>
                <Text as="span" type="supporting" color="secondary">
                  Tổng việc
                </Text>
              </div>
            </div>

            <div {...stylex.props(qtaskStyles.priorityLegend)}>
              {segments.map((seg) => {
                const pct = total > 0 ? Math.round((seg.count / total) * 100) : 0;
                return (
                  <div key={seg.id} {...stylex.props(qtaskStyles.priorityLegendRow)}>
                    <HStack gap={2} vAlign="center">
                      <span
                        {...stylex.props(qtaskStyles.priorityDot, seg.dotStyle)}
                        aria-hidden="true"
                      />
                      <Text size="sm" color="secondary">
                        {seg.label}
                      </Text>
                    </HStack>
                    <Text size="sm" weight="semibold" hasTabularNumbers>
                      {`${seg.count} (${pct}%)`}
                    </Text>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </VStack>
    </Card>
  );
}

export function OverviewMiniCalendar({
  taskDueDates,
  selectedDate,
  onSelectDate,
}: {
  taskDueDates: ReadonlySet<string>;
  selectedDate: string | null;
  onSelectDate: (iso: string | null) => void;
}) {
  const todayIso = getLocalDateIso();
  const initialParts = parseIsoParts(todayIso) ?? { year: 2026, month: 1, day: 1 };
  const [cursor, setCursor] = React.useState<{ year: number; month: number }>({
    year: initialParts.year,
    month: initialParts.month,
  });

  const cells = React.useMemo(() => {
    const firstDay = new Date(cursor.year, cursor.month - 1, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(cursor.year, cursor.month, 0).getDate();
    const prevMonthDays = new Date(cursor.year, cursor.month - 1, 0).getDate();

    const list: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = startOffset - 1; i >= 0; i -= 1) {
      const d = prevMonthDays - i;
      const pm = cursor.month === 1 ? 12 : cursor.month - 1;
      const py = cursor.month === 1 ? cursor.year - 1 : cursor.year;
      list.push({ iso: toIsoDate(py, pm, d), day: d, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      list.push({ iso: toIsoDate(cursor.year, cursor.month, d), day: d, inMonth: true });
    }
    const trailing = (7 - (list.length % 7)) % 7;
    const nm = cursor.month === 12 ? 1 : cursor.month + 1;
    const ny = cursor.month === 12 ? cursor.year + 1 : cursor.year;
    for (let d = 1; d <= trailing; d += 1) {
      list.push({ iso: toIsoDate(ny, nm, d), day: d, inMonth: false });
    }
    return list;
  }, [cursor]);

  const shiftMonth = (delta: number) => {
    setCursor((prev) => {
      const d = new Date(prev.year, prev.month - 1 + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() + 1 };
    });
  };

  return (
    <Card padding={4} xstyle={qtaskStyles.sectionCard}>
      <VStack gap={3}>
        <HStack gap={2} hAlign="between" vAlign="center">
          <Heading level={2}>Lịch</Heading>
          <HStack gap={1} vAlign="center">
            <IconButton
              size="sm"
              variant="ghost"
              label="Tháng trước"
              icon={<ChevronLeft size={15} strokeWidth={1.7} aria-hidden="true" />}
              onClick={() => shiftMonth(-1)}
            />
            <IconButton
              size="sm"
              variant="ghost"
              label="Tháng sau"
              icon={<ChevronRight size={15} strokeWidth={1.7} aria-hidden="true" />}
              onClick={() => shiftMonth(1)}
            />
          </HStack>
        </HStack>

        <Text size="sm" weight="medium" color="secondary" hasTabularNumbers>
          {`Tháng ${cursor.month}, ${cursor.year}`}
        </Text>

        <div {...stylex.props(qtaskStyles.miniCalGrid)} role="grid" aria-label="Lịch công việc theo tháng">
          {WEEKDAY_SHORT.map((wd) => (
            <span key={wd} {...stylex.props(qtaskStyles.miniCalWeekday)}>
              {wd}
            </span>
          ))}
          {cells.map((cell) => {
            const isToday = cell.iso === todayIso;
            const isSelected = selectedDate === cell.iso;
            const hasDue = taskDueDates.has(cell.iso);
            return (
              <button
                key={cell.iso}
                type="button"
                aria-label={`Ngày ${cell.day} tháng ${cursor.month}${hasDue ? ', có công việc đến hạn' : ''}`}
                aria-pressed={isSelected}
                onClick={() => onSelectDate(isSelected ? null : cell.iso)}
                {...stylex.props(
                  qtaskStyles.miniCalDayBtn,
                  !cell.inMonth && qtaskStyles.miniCalDayOutside,
                  isToday && qtaskStyles.miniCalDayToday,
                  isSelected && !isToday && qtaskStyles.miniCalDaySelected,
                )}
              >
                <span>{cell.day}</span>
                {hasDue ? (
                  <span
                    {...stylex.props(
                      qtaskStyles.miniCalDot,
                      isToday && qtaskStyles.miniCalDotOnToday,
                    )}
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </VStack>
    </Card>
  );
}
