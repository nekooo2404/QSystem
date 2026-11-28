'use client';

import * as React from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import type { ISODateString } from '@astryxdesign/core/Calendar';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2, Video } from 'lucide-react';
import { apiFetch } from '../../lib/api/client';
import { getLocalDateIso } from '../../lib/date';
import { EmptyState, PageHeader, WorkspaceSkeleton, toast } from '../ui';
import {
  canUseDevPersistence,
  loadStoredCalendarEvents,
  saveStoredCalendarEvents,
} from './qtask.storage';
import { qtaskStyles } from './qtask.styles';

const TIME_SUGGESTIONS = ['08:00', '09:00', '10:00', '14:00', '16:00'];
const TIME_OPTIONS = TIME_SUGGESTIONS.map((slot) => ({ value: slot, label: slot }));
const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;
const VI_WEEKDAYS = [
  'Chủ Nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
] as const;

interface CalendarEventItem {
  id: string;
  title: string;
  time: string;
  duration: string;
  color: string;
  day: number;
  month: number;
  year: number;
}

interface MonthGridCell {
  iso: ISODateString;
  day: number;
  month: number;
  year: number;
  inCurrentMonth: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function parseIsoParts(iso: ISODateString): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return {
    year: y || new Date().getFullYear(),
    month: m || new Date().getMonth() + 1,
    day: d || new Date().getDate(),
  };
}

function buildMonthGrid(year: number, month: number): MonthGridCell[] {
  const firstDay = new Date(year, month - 1, 1);
  const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
  const startDate = new Date(year, month - 1, 1 - startOffset);
  const cells: MonthGridCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    const cellYear = d.getFullYear();
    const cellMonth = d.getMonth() + 1;
    const cellDay = d.getDate();
    cells.push({
      iso: `${cellYear}-${pad2(cellMonth)}-${pad2(cellDay)}` as ISODateString,
      day: cellDay,
      month: cellMonth,
      year: cellYear,
      inCurrentMonth: cellYear === year && cellMonth === month,
    });
  }
  return cells;
}

function formatAgendaHeading(year: number, month: number, day: number): string {
  const dt = new Date(year, month - 1, day);
  const dow = VI_WEEKDAYS[dt.getDay()] ?? '';
  return `${dow}, ${day} tháng ${month}`;
}

function getEventBarStyle(color: string) {
  if (color === 'amber') return qtaskStyles.eventBarAmber;
  if (color === 'green') return qtaskStyles.eventBarGreen;
  return undefined;
}

export function QTaskCalendarView() {
  const todayIso = getLocalDateIso() as ISODateString;
  const [selectedIso, setSelectedIso] = React.useState<ISODateString>(todayIso);
  const [visibleYm, setVisibleYm] = React.useState<{ year: number; month: number }>(() => {
    const parts = parseIsoParts(todayIso);
    return { year: parts.year, month: parts.month };
  });
  const [eventOpen, setEventOpen] = React.useState(false);
  const [eventTitle, setEventTitle] = React.useState('');
  const [eventTitleError, setEventTitleError] = React.useState('');
  const [eventTime, setEventTime] = React.useState('09:00');
  const [customEvents, setCustomEvents] = React.useState<CalendarEventItem[]>([]);
  const [deadlineEvents, setDeadlineEvents] = React.useState<CalendarEventItem[]>([]);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(process.env.NODE_ENV !== 'test');
  const eventNameRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setLoading(false), 180);
    return () => window.clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    if (canUseDevPersistence()) setCustomEvents(loadStoredCalendarEvents());
    let active = true;
    apiFetch<Array<{ id: string; title: string; startsAt: string; color: string }>>('/api/org/events')
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        const remote = rows.map((row) => {
          const start = new Date(row.startsAt);
          return {
            id: row.id,
            title: row.title,
            time: `${pad2(start.getHours())}:${pad2(start.getMinutes())}`,
            duration: 'Sự kiện',
            color: row.color,
            day: start.getDate(),
            month: start.getMonth() + 1,
            year: start.getFullYear(),
          };
        });
        setCustomEvents((current) => {
          const stored = current.filter((item) => item.id.startsWith('evt-'));
          return [...stored, ...remote.filter((item) => !stored.some((local) => local.id === item.id))];
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    let active = true;
    apiFetch<{ items: { id: string; title: string; code: string; dueDate: string; status: string }[] }>(
      '/api/org/tasks?pageSize=100',
      { useCache: true },
    )
      .then((rows) => {
        if (!active || !Array.isArray(rows.items)) return;
        setDeadlineEvents(
          rows.items
            .filter((task) => task.status !== 'Hoàn thành')
            .map((task) => {
              const due = new Date(task.dueDate);
              return {
                id: `task-${task.id}`,
                title: `Hạn chót · ${task.title}`,
                time: !Number.isNaN(due.getTime())
                  ? `${pad2(due.getHours())}:${pad2(due.getMinutes())}`
                  : '23:59',
                duration: task.code,
                color: 'amber',
                day: due.getDate(),
                month: due.getMonth() + 1,
                year: due.getFullYear(),
              } satisfies CalendarEventItem;
            }),
        );
        setLoadError(null);
      })
      .catch(() => {
        if (active) setLoadError('Không tải được hạn chót công việc từ máy chủ.');
      });
    return () => {
      active = false;
    };
  }, []);

  const { year: selectedYear, month: selectedMonth, day: selectedDay } = parseIsoParts(selectedIso);
  const allEvents = [...deadlineEvents, ...customEvents];
  const eventsByDate = React.useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const ev of allEvents) {
      const key = `${ev.year}-${pad2(ev.month)}-${pad2(ev.day)}`;
      const bucket = map.get(key) ?? [];
      bucket.push(ev);
      map.set(key, bucket);
    }
    return map;
  }, [allEvents]);

  const events = (eventsByDate.get(selectedIso) ?? []).toSorted((a, b) =>
    a.time.localeCompare(b.time),
  );
  const monthCells = React.useMemo(
    () => buildMonthGrid(visibleYm.year, visibleYm.month),
    [visibleYm.year, visibleYm.month],
  );

  function shiftMonth(delta: number) {
    const next = new Date(visibleYm.year, visibleYm.month - 1 + delta, 1);
    setVisibleYm({ year: next.getFullYear(), month: next.getMonth() + 1 });
  }

  function jumpToToday() {
    const parts = parseIsoParts(todayIso);
    setVisibleYm({ year: parts.year, month: parts.month });
    setSelectedIso(todayIso);
  }

  function removeEvent(eventId: string) {
    if (canUseDevPersistence()) {
      setCustomEvents((current) => {
        const updated = current.filter((item) => item.id !== eventId);
        saveStoredCalendarEvents(updated);
        return updated;
      });
      toast.success('Đã xóa sự kiện');
      return;
    }
    setCustomEvents((current) => current.filter((item) => item.id !== eventId));
    void apiFetch(`/api/org/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' })
      .then(() => {
        toast.success('Đã xóa sự kiện');
      })
      .catch(() => {
        setLoadError('Không kết nối được máy chủ. Sự kiện chưa được xóa.');
      });
  }

  function closeEventModal() {
    setEventOpen(false);
    setEventTitle('');
    setEventTitleError('');
  }

  function createEvent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = eventTitle.trim();
    if (!title) {
      setEventTitleError('Vui lòng nhập tên sự kiện.');
      eventNameRef.current?.focus();
      return;
    }
    const next: CalendarEventItem = {
      id: `evt-${Date.now()}`,
      title,
      time: eventTime,
      duration: '30 phút',
      color: 'blue',
      day: selectedDay,
      month: selectedMonth,
      year: selectedYear,
    };
    if (!canUseDevPersistence()) {
      void apiFetch('/api/org/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: next.title,
          startsAt: `${next.year}-${pad2(next.month)}-${pad2(next.day)}T${next.time}:00`,
          color: next.color,
        }),
      })
        .then(() =>
          apiFetch<Array<{ id: string; title: string; startsAt: string; color: string }>>(
            '/api/org/events',
          ),
        )
        .then((rows) => {
          if (!Array.isArray(rows)) return;
          const remote = rows.map((row) => {
            const start = new Date(row.startsAt);
            return {
              id: row.id,
              title: row.title,
              time: `${pad2(start.getHours())}:${pad2(start.getMinutes())}`,
              duration: 'Sự kiện',
              color: row.color,
              day: start.getDate(),
              month: start.getMonth() + 1,
              year: start.getFullYear(),
            } satisfies CalendarEventItem;
          });
          setCustomEvents((current) => {
            const stored = current.filter((item) => item.id.startsWith('evt-'));
            return [...stored, ...remote];
          });
          toast.success(`Đã thêm sự kiện "${title}"`);
        })
        .catch(() => setLoadError('Không kết nối được máy chủ. Sự kiện chưa được lưu.'));
    } else {
      setCustomEvents((current) => {
        const updated = [...current, next];
        saveStoredCalendarEvents(updated);
        return updated;
      });
      toast.success(`Đã thêm sự kiện "${title}"`);
    }
    closeEventModal();
  }

  return (
    <section aria-label="Lịch công việc QTask" {...stylex.props(qtaskStyles.page)}>
      <PageHeader
        title="Lịch công việc"
        subtitle="Theo dõi lịch họp, công việc và các mốc thời hạn."
        actions={
          <Button
            variant="primary"
            label="Thêm sự kiện"
            icon={<Plus size={16} strokeWidth={1.6} aria-hidden="true" />}
            onClick={() => setEventOpen(true)}
          />
        }
      />

      {loadError ? (
        <div role="alert">
          <Banner status="warning" title="Lưu ý đồng bộ lịch" description={loadError} />
        </div>
      ) : null}

      {loading ? (
        <WorkspaceSkeleton
          kpiCount={0}
          tableTitle={`Tháng ${visibleYm.month}, ${visibleYm.year}`}
          tableColumns={['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']}
          rows={5}
          label="Đang tải lịch công việc"
        />
      ) : (
        <div {...stylex.props(qtaskStyles.dashboardGrid)}>
          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <div className="sapphire-cal-grid-wrap">
              <div className="sapphire-cal-head">
                <HStack gap={2} vAlign="center">
                  <Heading level={2}>{`Tháng ${visibleYm.month}, ${visibleYm.year}`}</Heading>
                </HStack>
                <HStack gap={1.5} vAlign="center">
                  <IconButton
                    variant="secondary"
                    size="sm"
                    label="Tháng trước"
                    icon={<ChevronLeft size={16} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => shiftMonth(-1)}
                  />
                  <Button variant="ghost" size="sm" label="Hôm nay" onClick={jumpToToday} />
                  <IconButton
                    variant="secondary"
                    size="sm"
                    label="Tháng sau"
                    icon={<ChevronRight size={16} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => shiftMonth(1)}
                  />
                </HStack>
              </div>

              <div role="grid" aria-label={`Lịch tháng ${visibleYm.month} năm ${visibleYm.year}`} className="sapphire-cal-table">
                {WEEKDAYS.map((dayName) => (
                  <div key={dayName} role="columnheader" className="sapphire-cal-dow">
                    {dayName}
                  </div>
                ))}
                {monthCells.map((cell) => {
                  const cellEvents = eventsByDate.get(cell.iso) ?? [];
                  const isSelected = cell.iso === selectedIso;
                  const isToday = cell.iso === todayIso;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      aria-pressed={isSelected}
                      aria-label={`Ngày ${cell.day} tháng ${cell.month} năm ${cell.year}${cellEvents.length > 0 ? `, ${cellEvents.length} sự kiện` : ''}`}
                      className={[
                        'sapphire-cal-cell',
                        !cell.inCurrentMonth ? 'sapphire-cal-cell-outside' : '',
                        isSelected ? 'sapphire-cal-cell-selected' : '',
                        isToday ? 'sapphire-cal-cell-today' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => {
                        setSelectedIso(cell.iso);
                        if (!cell.inCurrentMonth) {
                          setVisibleYm({ year: cell.year, month: cell.month });
                        }
                      }}
                    >
                      <span className="sapphire-cal-cell-day">{cell.day}</span>
                      {cellEvents.slice(0, 2).map((ev) => (
                        <span
                          key={ev.id}
                          className={`sapphire-cal-pill${ev.color === 'amber' ? ' sapphire-cal-pill-warn' : ''}`}
                        >
                          {ev.title}
                        </span>
                      ))}
                      {cellEvents.length > 2 ? (
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {`+${cellEvents.length - 2}`}
                        </Text>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

          <Card padding={5} xstyle={qtaskStyles.sectionCard}>
            <VStack gap={4}>
              <HStack gap={2} hAlign="between" vAlign="start" wrap="wrap">
                <VStack gap={0.5}>
                  <Heading level={2}>{formatAgendaHeading(selectedYear, selectedMonth, selectedDay)}</Heading>
                  <Text type="supporting" color="secondary">
                    Chương trình trong ngày
                  </Text>
                </VStack>
                {events.length > 0 ? <Badge variant="info" label={`${events.length} mục`} /> : null}
              </HStack>

              {events.length > 0 ? (
                <VStack gap={3}>
                  {events.map((item) => (
                    <div key={item.id} {...stylex.props(qtaskStyles.eventRow)}>
                      <span
                        {...stylex.props(qtaskStyles.eventBar, getEventBarStyle(item.color))}
                        aria-hidden="true"
                      />
                      <VStack gap={1} xstyle={qtaskStyles.flexGrowMinZero}>
                        <Text size="sm" weight="semibold">
                          {item.title}
                        </Text>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {`${pad2(item.day)}/${pad2(item.month)} · ${item.time}`}
                          </Text>
                          <Badge
                            variant={item.color === 'amber' ? 'warning' : 'info'}
                            label={item.duration}
                            icon={<Video size={12} aria-hidden="true" />}
                          />
                        </HStack>
                      </VStack>
                      {item.id.startsWith('evt-') ? (
                        <IconButton
                          variant="ghost"
                          size="sm"
                          label={`Xóa sự kiện ${item.title}`}
                          icon={<Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />}
                          onClick={() => removeEvent(item.id)}
                        />
                      ) : null}
                    </div>
                  ))}
                </VStack>
              ) : (
                <EmptyState
                  inline
                  icon={<CalendarDays size={20} strokeWidth={1.6} aria-hidden="true" />}
                  title={selectedIso === todayIso ? 'Không có sự kiện hôm nay' : 'Không có sự kiện trong ngày'}
                  description="Sắp xếp lịch làm việc bằng cách tạo một sự kiện mới."
                  action={
                    <Button
                      variant="primary"
                      size="sm"
                      label="Tạo sự kiện mới"
                      icon={<Plus size={15} strokeWidth={1.6} aria-hidden="true" />}
                      onClick={() => setEventOpen(true)}
                    />
                  }
                />
              )}
            </VStack>
          </Card>
        </div>
      )}

      <Dialog
        isOpen={eventOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeEventModal();
        }}
        width={440}
        padding={5}
        purpose="form"
      >
        <form
          onSubmit={createEvent}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
              event.preventDefault();
            }
          }}
          noValidate
          {...stylex.props(qtaskStyles.formColumn)}
        >
          <Layout
            header={
              <DialogHeader
                title="Thêm sự kiện"
                subtitle={`Ngày ${pad2(selectedDay)}/${pad2(selectedMonth)}/${selectedYear}`}
                onOpenChange={(nextOpen) => {
                  if (!nextOpen) closeEventModal();
                }}
                hasDivider
              />
            }
            content={
              <LayoutContent padding={5}>
                <VStack gap={4}>
                  <TextInput
                    ref={eventNameRef}
                    label="Tên sự kiện"
                    isRequired
                    hasAutoFocus
                    width="100%"
                    value={eventTitle}
                    onChange={(value) => {
                      setEventTitle(value);
                      if (eventTitleError) setEventTitleError('');
                    }}
                    placeholder="Ví dụ: Họp rà soát tiến độ tuần"
                    status={eventTitleError ? { type: 'error', message: eventTitleError } : undefined}
                  />

                  <Selector
                    label="Thời gian"
                    width="100%"
                    value={eventTime}
                    onChange={setEventTime}
                    options={TIME_OPTIONS}
                  />
                </VStack>
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <div {...stylex.props(qtaskStyles.modalFooterBar)}>
                  <Button variant="secondary" label="Hủy" onClick={closeEventModal} />
                  <Button
                    type="submit"
                    variant="primary"
                    label="Thêm sự kiện"
                    icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                  />
                </div>
              </LayoutFooter>
            }
          />
        </form>
      </Dialog>
    </section>
  );
}
