'use client';

import * as React from 'react';
import { CalendarDays, Check, MapPin, Plus, Star, Trash2, X } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { MeResponse } from '@qsystem/contracts';
import { EmptyState, LoadingSkeleton, toast } from '../ui';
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
}

export function EventsPanel({ me }: EventsPanelProps) {
  const [events, setEvents] = React.useState<SocialEventItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [showCreate, setShowCreate] = React.useState(false);
  const [title, setTitle] = React.useState('');
  const [location, setLocation] = React.useState('');
  const [startsAtLocal, setStartsAtLocal] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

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

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <Card padding={4}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <Heading level={2}>Sự kiện nội bộ</Heading>
            <Text as="p" size="sm" color="secondary">
              Lịch hội thảo, teambuilding, sinh nhật quý và hoạt động toàn công ty.
            </Text>
          </div>
          <Button
            variant="primary"
            size="sm"
            label={showCreate ? 'Đóng biểu mẫu' : 'Tạo sự kiện'}
            icon={showCreate ? <X size={14} /> : <Plus size={14} />}
            onClick={() => setShowCreate((v) => !v)}
          />
        </div>

        {showCreate ? (
          <form onSubmit={handleCreate} style={{ display: 'grid', gap: 10, marginTop: 14 }}>
            <TextInput
              type="text"
              size="md"
              width="100%"
              label="Tên sự kiện"
              placeholder="Ví dụ: Townhall Quý 4 & Trao thưởng"
              value={title}
              onChange={setTitle}
            />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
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
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                label={submitting ? 'Đang tạo...' : 'Đăng sự kiện'}
                isDisabled={submitting || !title.trim() || !startsAtLocal}
              />
            </div>
          </form>
        ) : null}
      </Card>

      {loading ? (
        <LoadingSkeleton rows={3} label="Đang tải danh sách sự kiện" />
      ) : events.length === 0 ? (
        <EmptyState
          title="Chưa có sự kiện nội bộ nào"
          description="Tạo sự kiện đầu tiên để mời đồng nghiệp đăng ký tham gia."
        />
      ) : (
        events.map((ev) => (
          <Card key={ev.id} padding={4}>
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

              <Text as="p" size="sm" color="secondary">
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
          </Card>
        ))
      )}
    </div>
  );
}
