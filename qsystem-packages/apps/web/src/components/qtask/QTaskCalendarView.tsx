'use client';

import * as React from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Calendar, type ISODateString } from '@astryxdesign/core/Calendar';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { Plus, Trash2, Video } from 'lucide-react';
import { apiFetch } from '../../lib/api/client';
import { getLocalDateIso } from '../../lib/date';
import { EmptyState, LoadingSkeleton, PageHeader, toast } from '../ui';
import {
  canUseDevPersistence,
  loadStoredCalendarEvents,
  saveStoredCalendarEvents,
} from './qtask.storage';
import { qtaskStyles } from './qtask.styles';

const TIME_SUGGESTIONS = ['08:00', '09:00', '10:00', '14:00', '16:00'];
const TIME_OPTIONS = TIME_SUGGESTIONS.map((slot) => ({ value: slot, label: slot }));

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

function getEventBarStyle(color: string) {
  if (color === 'amber') return qtaskStyles.eventBarAmber;
  if (color === 'green') return qtaskStyles.eventBarGreen;
  if (color === 'purple') return qtaskStyles.eventBarPurple;
  return undefined;
}

export function QTaskCalendarView() {
  const [selectedIso, setSelectedIso] = React.useState<ISODateString>(
    () => getLocalDateIso() as ISODateString,
  );
  const [focusIso, setFocusIso] = React.useState<ISODateString>(
    () => getLocalDateIso() as ISODateString,
  );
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
    const timer = window.setTimeout(() => setLoading(false), 240);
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

  if (loading) {
    return (
      <section aria-label="Lịch công việc QTask" {...stylex.props(qtaskStyles.page)}>
        <LoadingSkeleton rows={5} label="Đang tải lịch công việc" />
      </section>
    );
  }

  const { year: selectedYear, month: selectedMonth, day: selectedDay } = parseIsoParts(selectedIso);
  const { year: visibleYear, month: visibleMonth } = parseIsoParts(focusIso);

  const allEvents = [...deadlineEvents, ...customEvents];
  const events = allEvents
    .filter(
      (event) =>
        event.year === selectedYear && event.month === selectedMonth && event.day === selectedDay,
    )
    .sort((a, b) => a.time.localeCompare(b.time));

  const activeMonthEventDays = Array.from(
    new Set(
      allEvents
        .filter((event) => event.year === visibleYear && event.month === visibleMonth)
        .map((event) => event.day),
    ),
  ).sort((a, b) => a - b);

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
        subtitle="Theo dõi lịch họp, hạn chót và các mốc quan trọng của công việc."
        actions={
          <Button
            variant="primary"
            label="Thêm sự kiện"
            icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
            onClick={() => setEventOpen(true)}
          />
        }
      />

      {loadError ? (
        <div role="alert">
          <Banner status="warning" title="Lưu ý đồng bộ lịch" description={loadError} />
        </div>
      ) : null}

      <div {...stylex.props(qtaskStyles.calendarLayout)}>
        <Card padding={4}>
          <VStack gap={4}>
            <Calendar
              mode="single"
              value={selectedIso}
              onChange={(nextIso) => {
                setSelectedIso(nextIso);
                setFocusIso(nextIso);
              }}
              focusDate={focusIso}
              onFocusDateChange={setFocusIso}
              weekStartsOn={1}
            />

            <VStack gap={2} xstyle={qtaskStyles.dividerTopBlock}>
              <HStack gap={4} wrap="wrap">
                <HStack gap={1.5} vAlign="center">
                  <StatusDot variant="accent" label="Ngày đang chọn" aria-hidden="true" />
                  <Text type="supporting" color="secondary">
                    Ngày đang chọn
                  </Text>
                </HStack>
                <HStack gap={1.5} vAlign="center">
                  <StatusDot variant="warning" label="Có sự kiện hoặc hạn chót" aria-hidden="true" />
                  <Text type="supporting" color="secondary">
                    Có sự kiện / hạn chót
                  </Text>
                </HStack>
              </HStack>

              {activeMonthEventDays.length > 0 ? (
                <VStack gap={1.5}>
                  <Text type="supporting" color="secondary">
                    {`Ngày có lịch trong tháng ${visibleMonth}/${visibleYear}:`}
                  </Text>
                  <div {...stylex.props(qtaskStyles.calendarDateChips)}>
                    {activeMonthEventDays.map((dayNum) => {
                      const iso = `${visibleYear}-${pad2(visibleMonth)}-${pad2(dayNum)}` as ISODateString;
                      return (
                        <Button
                          key={iso}
                          variant={iso === selectedIso ? 'primary' : 'secondary'}
                          size="sm"
                          label={`${pad2(dayNum)}/${pad2(visibleMonth)}`}
                          onClick={() => {
                            setSelectedIso(iso);
                            setFocusIso(iso);
                          }}
                        />
                      );
                    })}
                  </div>
                </VStack>
              ) : null}
            </VStack>
          </VStack>
        </Card>

        <Card padding={5} xstyle={qtaskStyles.sectionCard}>
          <VStack gap={4}>
            <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
              <VStack gap={0.5}>
                <Heading level={2}>Sự kiện trong ngày</Heading>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {`Ngày ${pad2(selectedDay)}/${pad2(selectedMonth)}/${selectedYear}`}
                </Text>
              </VStack>
              <Badge variant="neutral" label={`${events.length} mục`} />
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
                title="Không có sự kiện trong ngày đã chọn"
                description="Chọn ngày khác trên lịch hoặc nhấn Thêm sự kiện để tạo lịch mới."
              />
            )}
          </VStack>
        </Card>
      </div>

      <Dialog
        isOpen={eventOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeEventModal();
        }}
        width={440}
        padding={0}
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
            height="auto"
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
              <LayoutFooter padding={4} hasDivider>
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
