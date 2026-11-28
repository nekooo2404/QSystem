'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight, Eye, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import type { MeResponse } from '@qsystem/contracts';
import { toast } from '../ui';
import {
  createSocialStory,
  deleteSocialStory,
  listSocialStories,
  markSocialStoryViewed,
  uploadSocialMediaFile,
  type SocialPostMediaItem,
  type SocialStoryItem,
} from '../../lib/adapters/social.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

const STORY_BACKGROUNDS: Array<{ key: 'blue' | 'purple' | 'sunset' | 'emerald' | 'dark'; label: string }> = [
  { key: 'blue', label: 'Xanh dương' },
  { key: 'purple', label: 'Tím' },
  { key: 'sunset', label: 'Hoàng hôn' },
  { key: 'emerald', label: 'Xanh ngọc' },
  { key: 'dark', label: 'Tối giản' },
];

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function formatRelativeHour(iso: string): string {
  const diffMin = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 60) return `${diffMin} phút trước`;
  const h = Math.round(diffMin / 60);
  return `${h} giờ trước`;
}

export interface StoriesBarProps {
  me: MeResponse;
}

export function StoriesBar({ me }: StoriesBarProps) {
  const [stories, setStories] = React.useState<SocialStoryItem[]>([]);
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [caption, setCaption] = React.useState('');
  const [background, setBackground] = React.useState<'blue' | 'purple' | 'sunset' | 'emerald' | 'dark'>('blue');
  const [uploadedMedia, setUploadedMedia] = React.useState<SocialPostMediaItem | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState('');
  const [canScrollPrev, setCanScrollPrev] = React.useState(false);
  const [canScrollNext, setCanScrollNext] = React.useState(false);

  const trackRef = React.useRef<HTMLDivElement>(null);
  const prevBtnRef = React.useRef<HTMLButtonElement>(null);
  const nextBtnRef = React.useRef<HTMLButtonElement>(null);
  const viewerDialogRef = React.useRef<HTMLDialogElement>(null);
  const createDialogRef = React.useRef<HTMLDialogElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const loadStories = React.useCallback(() => {
    void listSocialStories().then(
      (list) => setStories(list),
      () => {
        /* non-blocking */
      },
    );
  }, []);

  React.useEffect(() => {
    loadStories();
  }, [loadStories]);

  const syncScrollControls = React.useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const prevAvail = track.scrollLeft > 4;
    const nextAvail = track.scrollLeft + track.clientWidth < track.scrollWidth - 4;
    // Redirect focus if a currently focused control becomes disabled (carousel guidance)
    if (!prevAvail && document.activeElement === prevBtnRef.current && nextAvail) {
      nextBtnRef.current?.focus();
    } else if (!nextAvail && document.activeElement === nextBtnRef.current && prevAvail) {
      prevBtnRef.current?.focus();
    }
    setCanScrollPrev(prevAvail);
    setCanScrollNext(nextAvail);
  }, []);

  React.useEffect(() => {
    syncScrollControls();
  }, [stories.length, syncScrollControls]);

  // Settle listener using scrollend with debounced scroll fallback (carousel guidance)
  React.useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const hasScrollEnd = 'onscrollend' in window;

    const onScroll = () => {
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          syncScrollControls();
        });
      }
      if (!hasScrollEnd) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(syncScrollControls, 140);
      }
    };

    track.addEventListener('scroll', onScroll, { passive: true });
    if (hasScrollEnd) {
      track.addEventListener('scrollend', syncScrollControls);
    }
    return () => {
      track.removeEventListener('scroll', onScroll);
      if (hasScrollEnd) track.removeEventListener('scrollend', syncScrollControls);
      if (raf) cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [syncScrollControls]);

  // Open/close native <dialog> modals cleanly
  React.useEffect(() => {
    const dlg = viewerDialogRef.current;
    if (!dlg) return;
    if (activeIndex !== null && stories[activeIndex]) {
      if (!dlg.open) {
        if (typeof dlg.showModal === 'function') dlg.showModal();
        else dlg.setAttribute('open', '');
      }
    } else if (dlg.open) {
      if (typeof dlg.close === 'function') dlg.close();
      else dlg.removeAttribute('open');
    }
  }, [activeIndex, stories]);

  React.useEffect(() => {
    const dlg = createDialogRef.current;
    if (!dlg) return;
    if (createOpen) {
      if (!dlg.open) {
        if (typeof dlg.showModal === 'function') dlg.showModal();
        else dlg.setAttribute('open', '');
      }
    } else if (dlg.open) {
      if (typeof dlg.close === 'function') dlg.close();
      else dlg.removeAttribute('open');
    }
  }, [createOpen]);

  const activeStory = activeIndex !== null ? stories[activeIndex] ?? null : null;

  // Mark story viewed when opened
  React.useEffect(() => {
    if (!activeStory) return;
    setStatusMessage(`Đang xem tin ${activeIndex! + 1} trên ${stories.length} của ${activeStory.authorName}`);
    if (!activeStory.viewedByMe) {
      void markSocialStoryViewed(activeStory.id).then(
        (res) => {
          setStories((prev) =>
            prev.map((s) =>
              s.id === activeStory.id ? { ...s, viewedByMe: true, viewCount: res.viewCount } : s,
            ),
          );
        },
        () => {
          /* ignore */
        },
      );
    }
  }, [activeStory?.id]);

  function scrollTrack(direction: -1 | 1) {
    const track = trackRef.current;
    if (!track) return;
    const step = Math.max(240, Math.round(track.clientWidth * 0.72));
    track.scrollBy({ left: direction * step });
  }

  async function handlePickFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadSocialMediaFile(file);
      setUploadedMedia(uploaded);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleCreateStory(event: React.FormEvent) {
    event.preventDefault();
    if (creating) return;
    if (!caption.trim() && !uploadedMedia) {
      toast.error('Vui lòng nhập nội dung hoặc chọn ảnh/video cho tin');
      return;
    }
    setCreating(true);
    try {
      const created = await createSocialStory({
        caption: caption.trim() || undefined,
        background,
        mediaId: uploadedMedia?.id ?? null,
      });
      setStories((prev) => [created, ...prev]);
      setCaption('');
      setUploadedMedia(null);
      setCreateOpen(false);
      toast.success('Đã đăng tin 24 giờ');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteStory(story: SocialStoryItem) {
    try {
      await deleteSocialStory(story.id);
      setStories((prev) => prev.filter((s) => s.id !== story.id));
      setActiveIndex(null);
      toast.success('Đã xóa tin');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  function handleDialogBackdropClick(
    event: React.MouseEvent<HTMLDialogElement>,
    close: () => void,
  ) {
    // Coordinate fallback for Safari where closedby="any" is unsupported (light-dismiss-a-dialog)
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) {
      close();
    }
  }

  const totalSlides = stories.length + 1;

  return (
    <Card padding={4}>
      <section
        className="qsocial-stories-carousel"
        aria-roledescription="carousel"
        aria-label="Tin 24 giờ"
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 12,
          }}
        >
          <Heading level={2}>Tin nội bộ</Heading>
          <Text as="span" type="supporting" color="secondary">
            Chia sẻ cập nhật ngắn với đồng nghiệp.
          </Text>
        </div>
      <div className="qsocial-stories-controls">
        <button
          ref={prevBtnRef}
          type="button"
          className="qsocial-stories-nav-btn qsocial-stories-nav-prev"
          aria-label="Xem tin trước"
          disabled={!canScrollPrev}
          hidden={!canScrollPrev}
          onClick={() => scrollTrack(-1)}
        >
          <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          ref={nextBtnRef}
          type="button"
          className="qsocial-stories-nav-btn qsocial-stories-nav-next"
          aria-label="Xem tin tiếp theo"
          disabled={!canScrollNext}
          hidden={!canScrollNext}
          onClick={() => scrollTrack(1)}
        >
          <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <div ref={trackRef} className="qsocial-stories-track" role="group" aria-label="Danh sách tin 24 giờ">
        {/* Card 1: Tạo tin (Facebook-style vertical card) */}
        <div role="group" aria-roledescription="slide" aria-label={`1 trên ${totalSlides}`}>
          <button
            type="button"
            className="qsocial-story-card qsocial-story-create-card"
            onClick={() => setCreateOpen(true)}
          >
            <div className="qsocial-story-create-top">
              {me.avatarUrl ? (
                <img src={me.avatarUrl} alt="" className="qsocial-story-bg-img" />
              ) : (
                <div className="qsocial-story-create-avatar-fallback">
                  <Avatar name={me.name} size="lg" tooltip={false} />
                </div>
              )}
            </div>
            <div className="qsocial-story-create-bottom">
              <span className="qsocial-story-plus-badge" aria-hidden="true">
                <Plus size={20} strokeWidth={2.5} />
              </span>
              <span className="qsocial-story-create-label">Tạo tin</span>
            </div>
          </button>
        </div>

        {/* Active 24h Story cards */}
        {stories.map((story, idx) => (
          <div
            key={story.id}
            role="group"
            aria-roledescription="slide"
            aria-label={`${idx + 2} trên ${totalSlides}`}
          >
            <button
              type="button"
              className="qsocial-story-card"
              data-bg={story.background ?? 'blue'}
              onClick={() => setActiveIndex(idx)}
            >
              {story.media?.kind === 'IMAGE' ? (
                <img src={story.media.url} alt="" className="qsocial-story-bg-img" loading="lazy" decoding="async" />
              ) : story.media?.kind === 'VIDEO' ? (
                <video
                  src={story.media.url}
                  muted
                  playsInline
                  preload="metadata"
                  className="qsocial-story-bg-img"
                />
              ) : (
                <div className="qsocial-story-text-preview">{story.caption}</div>
              )}

              <span className="qsocial-story-scrim" aria-hidden="true" />

              <span
                className={`qsocial-story-ring${story.viewedByMe ? ' qsocial-story-ring-seen' : ''}`}
                aria-hidden="true"
              >
                <Avatar
                  name={story.authorName}
                  src={story.authorAvatarUrl ?? undefined}
                  size="sm"
                  tooltip={false}
                />
              </span>

              <span className="qsocial-story-author">{story.authorName}</span>
            </button>
          </div>
        ))}
      </div>

      <p className="qsocial-sr-only" role="status" aria-live="polite">
        {statusMessage}
      </p>

      {/* Create Story Modal */}
      <dialog
        ref={createDialogRef}
        className="qsocial-story-dialog"
        aria-label="Tạo tin 24 giờ"
        {...({ closedby: 'any' } as Record<string, unknown>)}
        onCancel={() => setCreateOpen(false)}
        onClose={() => setCreateOpen(false)}
        onClick={(e) => handleDialogBackdropClick(e, () => setCreateOpen(false))}
      >
        <form onSubmit={handleCreateStory} className="qsocial-story-modal-body">
          <div className="qsocial-story-modal-head">
            <Text as="span" size="base" weight="semibold">
              Tạo tin 24 giờ
            </Text>
            <button
              type="button"
              className="qsocial-lightbox-close"
              aria-label="Đóng tạo tin"
              onClick={() => setCreateOpen(false)}
            >
              <X size={16} />
            </button>
          </div>

          <div className="qsocial-story-preview-box" data-bg={background}>
            {uploadedMedia?.kind === 'IMAGE' ? (
              <img src={uploadedMedia.url} alt={uploadedMedia.fileName} className="qsocial-story-bg-img" />
            ) : uploadedMedia?.kind === 'VIDEO' ? (
              <video src={uploadedMedia.url} controls className="qsocial-story-bg-img" />
            ) : (
              <div className="qsocial-story-preview-text">
                {caption.trim() || 'Chia sẻ khoảnh khắc nổi bật trong ngày (tự ẩn sau 24 giờ)'}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {STORY_BACKGROUNDS.map((bg) => (
              <button
                key={bg.key}
                type="button"
                aria-label={`Chọn nền ${bg.label}`}
                aria-pressed={background === bg.key}
                className={`qsocial-story-swatch${background === bg.key ? ' qsocial-story-swatch-active' : ''}`}
                data-bg={bg.key}
                onClick={() => setBackground(bg.key)}
              />
            ))}
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Chọn ảnh hoặc video cho tin 24 giờ"
              accept="image/*,video/mp4,video/webm"
              onChange={handlePickFile}
              style={{ display: 'none' }}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              label={uploading ? 'Đang tải...' : uploadedMedia ? 'Đổi ảnh/video' : 'Thêm ảnh/video'}
              icon={<ImagePlus size={14} strokeWidth={1.6} aria-hidden="true" />}
              isDisabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            />
            {uploadedMedia ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                label="Gỡ media"
                onClick={() => setUploadedMedia(null)}
              />
            ) : null}
          </div>

          <label className="qsocial-sr-only" htmlFor="qsocial-story-caption">
            Nội dung tin 24 giờ
          </label>
          <textarea
            id="qsocial-story-caption"
            className="qsocial-chat-composer-input"
            rows={2}
            maxLength={300}
            placeholder="Nhập dòng chữ cho tin của bạn..."
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button type="button" variant="ghost" size="sm" label="Hủy" onClick={() => setCreateOpen(false)} />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              label={creating ? 'Đang đăng...' : 'Chia sẻ lên tin'}
              isDisabled={creating || (!caption.trim() && !uploadedMedia)}
            />
          </div>
        </form>
      </dialog>

      {/* Story Viewer Modal */}
      <dialog
        ref={viewerDialogRef}
        className="qsocial-story-dialog"
        aria-label={activeStory ? `Tin của ${activeStory.authorName}` : 'Xem tin 24 giờ'}
        {...({ closedby: 'any' } as Record<string, unknown>)}
        onCancel={() => setActiveIndex(null)}
        onClose={() => setActiveIndex(null)}
        onClick={(e) => handleDialogBackdropClick(e, () => setActiveIndex(null))}
      >
        {activeStory ? (
          <div className="qsocial-story-viewer" data-bg={activeStory.background ?? 'blue'}>
            <div className="qsocial-story-segments">
              {stories.map((s, idx) => (
                <progress
                  key={s.id}
                  className="qsocial-story-progress"
                  value={idx <= (activeIndex ?? 0) ? 100 : 0}
                  max={100}
                  aria-label={`Tin ${idx + 1} trên ${stories.length}`}
                />
              ))}
            </div>

            <div className="qsocial-story-viewer-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Avatar
                  name={activeStory.authorName}
                  src={activeStory.authorAvatarUrl ?? undefined}
                  size="sm"
                  tooltip={false}
                />
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{activeStory.authorName}</div>
                  <div style={{ fontSize: '0.75rem', opacity: 0.85 }}>
                    {formatRelativeHour(activeStory.createdAt)}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {activeStory.authorId === me.id || me.role === 'DIRECTOR' ? (
                  <button
                    type="button"
                    className="qsocial-lightbox-close"
                    aria-label="Xóa tin này"
                    onClick={() => void handleDeleteStory(activeStory)}
                  >
                    <Trash2 size={15} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="qsocial-lightbox-close"
                  aria-label="Đóng trình xem tin"
                  onClick={() => setActiveIndex(null)}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="qsocial-story-viewer-stage">
              {activeIndex !== null && activeIndex > 0 ? (
                <button
                  type="button"
                  className="qsocial-lightbox-nav"
                  aria-label="Tin trước"
                  onClick={() => setActiveIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
                >
                  <ChevronLeft size={18} />
                </button>
              ) : (
                <span />
              )}

              <div className="qsocial-story-viewer-content">
                {activeStory.media?.kind === 'IMAGE' ? (
                  <img
                    src={activeStory.media.url}
                    alt={activeStory.caption || activeStory.authorName}
                    className="qsocial-story-viewer-media"
                  />
                ) : activeStory.media?.kind === 'VIDEO' ? (
                  <video
                    src={activeStory.media.url}
                    controls
                    autoPlay
                    muted
                    playsInline
                    className="qsocial-story-viewer-media"
                  />
                ) : null}
                {activeStory.caption ? (
                  <p className="qsocial-story-viewer-caption">{activeStory.caption}</p>
                ) : null}
              </div>

              {activeIndex !== null && activeIndex < stories.length - 1 ? (
                <button
                  type="button"
                  className="qsocial-lightbox-nav"
                  aria-label="Tin tiếp theo"
                  onClick={() =>
                    setActiveIndex((i) => (i !== null && i < stories.length - 1 ? i + 1 : i))
                  }
                >
                  <ChevronRight size={18} />
                </button>
              ) : (
                <span />
              )}
            </div>

            <div className="qsocial-story-viewer-foot">
              <Eye size={14} aria-hidden="true" />
              <span>{activeStory.viewCount} lượt xem</span>
              {activeStory.viewers.length > 0 ? (
                <span>
                  · {activeStory.viewers.slice(0, 4).map((v) => v.name).join(', ')}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
      </dialog>
      </section>
    </Card>
  );
}
