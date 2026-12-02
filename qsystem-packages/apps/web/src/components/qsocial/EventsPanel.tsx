'use client';

import * as React from 'react';
import { CalendarDays, Check, MapPin, Plus, Star, Trash2, X } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { EmptyState, LoadingSkeleton, toast } from '../ui';
import { qsocialStyles } from './qsocial.styles';
import {
  createSocialEvent,
  deleteSocialEvent,
  listSocialEvents,
  rsvpSocialEvent,
  type SocialEventItem,
  type SocialEventRsvpStatus,
} from '../../lib/adapters/social.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function formatEventDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export interface EventsPanelProps {
  me: MeResponse;
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
}

export function EventsPanel({ me, createOpen, onCreateOpenChange }: EventsPanelProps) {
  const [events, setEvents] = React.useState<SocialEventItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [internalShowCreate, setInternalShowCreate] = React.useState(false);
  const [eventTab, setEventTab] = React.useState<'upcoming' | 'past'>('upcoming');
  const [title, setTitle] = React.useState('');
  const [location, setLocation] = React.useState('');
  const [startsAtLocal, setStartsAtLocal] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const tabIdPrefix = React.useId();
  const panelId = React.useId();

  const showCreate = createOpen ?? internalShowCreate;
  const setShowCreate = React.useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(showCreate) : next;
      setInternalShowCreate(resolved);
      onCreateOpenChange?.(resolved);
    },
    [onCreateOpenChange, showCreate],
  );

  const loadEvents = React.useCallback(() => {
    setLoading(true);
    void listSocialEvents()
      .then((list) => setEvents(list))
      .catch(() => {
        /* ignore */
      })
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || !startsAtLocal || submitting) return;
    setSubmitting(true);
    try {
      const created = await createSocialEvent({
        title: title.trim(),
        location: location.trim() || undefined,
        description: description.trim() || undefined,
        startsAt: new Date(startsAtLocal).toISOString(),
      });
      setEvents((prev) =>
        [...prev, created].sort(
          (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime(),
        ),
      );
      setTitle('');
      setLocation('');
      setStartsAtLocal('');
      setDescription('');
      setShowCreate(false);
      toast.success('Đã tạo sự kiện nội bộ');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRsvp(eventId: string, status: SocialEventRsvpStatus) {
    try {
      const updated = await rsvpSocialEvent(eventId, status);
      setEvents((prev) => prev.map((ev) => (ev.id === eventId ? updated : ev)));
      toast.success(
        status === 'GOING'
          ? 'Đã xác nhận tham gia sự kiện'
          : status === 'INTERESTED'
            ? 'Đã đánh dấu quan tâm sự kiện'
            : 'Đã cập nhật không tham gia',
      );
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleDelete(eventId: string) {
    try {
      await deleteSocialEvent(eventId);
      setEvents((prev) => prev.filter((ev) => ev.id !== eventId));
      toast.success('Đã xóa sự kiện');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  const nowMs = Date.now();
  const upcomingEvents = events.filter((ev) => new Date(ev.startsAt).getTime() >= nowMs);
  const pastEvents = events.filter((ev) => new Date(ev.startsAt).getTime() < nowMs);
  const visibleEvents = eventTab === 'upcoming' ? upcomingEvents : pastEvents;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {showCreate ? (
        <Card padding={0} xstyle={qsocialStyles.sectionCard}>
          <div {...stylex.props(qsocialStyles.sectionCardHead)}>
            <Heading level={2} xstyle={qsocialStyles.panelTitle}>
              Tạo sự kiện mới
            </Heading>
            <Button
              variant="ghost"
              size="sm"
              label="Đóng"
              icon={<X size={14} strokeWidth={1.6} aria-hidden="true" />}
              onClick={() => setShowCreate(false)}
            />
          </div>
          <form onSubmit={handleCreate} {...stylex.props(qsocialStyles.sectionCardBody)}>
            <TextInput
              type="text"
              size="md"
              width="100%"
              label="Tên sự kiện"
              placeholder="Ví dụ: Townhall Quý 4 & Trao thưởng"
              value={title}
              onChange={setTitle}
            />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 10 }}>
              <label style={{ display: 'grid', gap: 4 }}>
                <Text as="span" size="sm" weight="medium">
                  Thời gian bắt đầu
                </Text>
                <input
                  type="datetime-local"
                  className="qsocial-chat-composer-input"
                  value={startsAtLocal}
                  onChange={(e) => setStartsAtLocal(e.target.value)}
                  required
                />
              </label>
              <TextInput
                type="text"
                size="md"
                width="100%"
                label="Địa điểm"
                placeholder="Phòng họp lớn tầng 5 hoặc Google Meet"
                value={location}
                onChange={setLocation}
              />
            </div>
            <label style={{ display: 'grid', gap: 4 }}>
              <Text as="span" size="sm" weight="medium">
                Mô tả chi tiết
              </Text>
              <textarea
                className="qsocial-chat-composer-input"
                rows={2}
                placeholder="Nội dung chương trình, lưu ý chuẩn bị..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button type="button" variant="secondary" size="sm" label="Hủy" onClick={() => setShowCreate(false)} />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                label={submitting ? 'Đang tạo...' : 'Đăng sự kiện'}
                isDisabled={submitting || !title.trim() || !startsAtLocal}
              />
            </div>
          </form>
        </Card>
      ) : null}

      <Card padding={0} xstyle={qsocialStyles.sectionCard}>
        <div {...stylex.props(qsocialStyles.sectionCardHead)}>
          <Heading level={2} xstyle={qsocialStyles.panelTitle}>
            Lịch sự kiện
          </Heading>
          <Badge variant="neutral" label={`${visibleEvents.length}`} />
        </div>
        <div {...stylex.props(qsocialStyles.sectionCardTabsBar)}>
          <TabList
            value={eventTab}
            onChange={(val) => setEventTab(val as 'upcoming' | 'past')}
            size="sm"
            role="tablist"
            aria-label="Phân loại lịch sự kiện"
          >
            <Tab
              id={`${tabIdPrefix}-upcoming`}
              value="upcoming"
              label="Sắp tới"
              panelId={panelId}
            />
            <Tab
              id={`${tabIdPrefix}-past`}
              value="past"
              label="Đã diễn ra"
              panelId={panelId}
            />
          </TabList>
        </div>

        <div id={panelId} role="tabpanel" aria-labelledby={`${tabIdPrefix}-${eventTab}`}>
          {loading ? (
            <div {...stylex.props(qsocialStyles.sectionCardBody)}>
              <LoadingSkeleton rows={3} label="Đang tải danh sách sự kiện" />
            </div>
          ) : visibleEvents.length === 0 ? (
            <div {...stylex.props(qsocialStyles.sectionCardBody)}>
              <EmptyState
                inline
                icon={<CalendarDays size={20} strokeWidth={1.6} aria-hidden="true" />}
                title={
                  eventTab === 'upcoming'
                    ? 'Chưa có sự kiện nội bộ'
                    : 'Chưa có sự kiện đã diễn ra'
                }
                description="Tạo sự kiện đầu tiên để chia sẻ lịch họp hoặc hoạt động cùng đồng nghiệp."
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    label="Tạo sự kiện"
                    icon={<Plus size={15} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => setShowCreate(true)}
                  />
                }
              />
            </div>
          ) : (
            visibleEvents.map((ev, idx) => (
              <div
                key={ev.id}
                {...stylex.props(
                  qsocialStyles.listRowItem,
                  idx === visibleEvents.length - 1 && qsocialStyles.listRowItemLast,
                )}
              >
                <div style={{ display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                    <div style={{ display: 'grid', gap: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Heading level={3}>{ev.title}</Heading>
                        {ev.myRsvp === 'GOING' ? <Badge variant="success" label="Đã tham gia" /> : null}
                        {ev.myRsvp === 'INTERESTED' ? <Badge variant="info" label="Quan tâm" /> : null}
                      </div>
                      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                        <Text as="span" size="sm" color="secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <CalendarDays size={14} aria-hidden="true" />
                          {formatEventDate(ev.startsAt)}
                        </Text>
                        {ev.location ? (
                          <Text as="span" size="sm" color="secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <MapPin size={14} aria-hidden="true" />
                            {ev.location}
                          </Text>
                        ) : null}
                      </div>
                    </div>
                    {ev.organizerId === me.id || me.role === 'DIRECTOR' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        label="Xóa"
                        icon={<Trash2 size={14} />}
                        onClick={() => void handleDelete(ev.id)}
                      />
                    ) : null}
                  </div>

                  {ev.description ? (
                    <Text as="p" size="sm" color="primary">
                      {ev.description}
                    </Text>
                  ) : null}

                  <Text as="p" size="sm" color="secondary" hasTabularNumbers>
                    Tổ chức bởi {ev.organizerName} · {ev.goingCount} người tham gia · {ev.interestedCount} người quan tâm
                  </Text>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button
                      variant={ev.myRsvp === 'GOING' ? 'primary' : 'secondary'}
                      size="sm"
                      label="Tham gia"
                      icon={<Check size={14} />}
                      onClick={() => void handleRsvp(ev.id, 'GOING')}
                    />
                    <Button
                      variant={ev.myRsvp === 'INTERESTED' ? 'primary' : 'ghost'}
                      size="sm"
                      label="Quan tâm"
                      icon={<Star size={14} />}
                      onClick={() => void handleRsvp(ev.id, 'INTERESTED')}
                    />
                    <Button
                      variant={ev.myRsvp === 'NOT_GOING' ? 'secondary' : 'ghost'}
                      size="sm"
                      label="Không tham gia"
                      onClick={() => void handleRsvp(ev.id, 'NOT_GOING')}
                    />
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
