'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import type { MeResponse, SocialCategory } from '@qsystem/contracts';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as stylex from '@stylexjs/stylex';
import {
  Bell,
  Bookmark,
  CalendarDays,
  ChevronDown,
  EyeOff,
  Heart,
  Info,
  Link2,
  MessageCircle,
  Paperclip,
  Pin,
  Plus,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ConfirmDialog, EmptyState, ErrorState, PageHeader, toast } from '../ui';
import {
  addSocialComment,
  createSocialPost,
  deleteSocialPost,
  listSocialPosts,
  toggleSocialLike,
  updateSocialPost,
  type SocialPostItem,
} from '../../lib/adapters/social.adapter';
import { formatRole } from '../../lib/adapters/notifications.adapter';
import { ApiError, apiFetch } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { qsocialStyles } from './qsocial.styles';

interface FeedComment {
  id: string;
  author: string;
  time: string;
  content: string;
}

interface FeedPost {
  id: string;
  authorId?: string;
  author: string;
  meta: string;
  title?: string;
  body: string;
  category: SocialCategory;
  departmentId?: string | null;
  pinned?: boolean;
  hero?: boolean;
  attachmentName?: string;
  likes: number;
  comments: number;
  liked: boolean;
  commentItems: FeedComment[];
  createdAtMs: number;
  real: boolean;
}

const STORAGE_POSTS_KEY = 'qsystem:social:posts:v1';
const STORAGE_SAVED_KEY = 'qsystem:social:saved:v1';
const STORAGE_HIDDEN_KEY = 'qsystem:social:hidden:v1';

const isTestEnv = process.env.NODE_ENV === 'test';
const isDemoMode = process.env.NODE_ENV === 'test' || process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

const CHANNELS = [
  { id: 'all', label: 'Toàn công ty', count: 36, icon: Users },
  { id: 'ANNOUNCEMENT', label: 'Thông báo chung', count: 8, icon: Bell },
  { id: 'SHARING', label: 'Chia sẻ kinh nghiệm', count: 12, icon: MessageCircle },
  { id: 'KUDOS', label: 'Khen thưởng', count: 4, icon: Bookmark },
  { id: 'QUESTION', label: 'Hỏi đáp công việc', count: 9, icon: Info },
] as const;

const TABS = [
  { id: 'feed', label: 'Bảng tin' },
  { id: 'following', label: 'Đang theo dõi' },
  { id: 'saved', label: 'Đã lưu' },
] as const;

const AUDIENCES = [
  'Toàn công ty',
  'Khối Công nghệ',
  'Khối Nhân sự',
  'Ban điều hành',
] as const;

const NOTICES = [
  {
    id: 'notice-1',
    title: 'Lịch họp toàn công ty',
    sub: 'Thứ Sáu · 15:00',
    icon: Bell,
    category: 'ANNOUNCEMENT' as SocialCategory,
  },
  {
    id: 'notice-2',
    title: 'Cập nhật chính sách nghỉ phép',
    sub: 'Áp dụng từ tháng 12',
    icon: CalendarDays,
    category: 'ANNOUNCEMENT' as SocialCategory,
  },
] as const;

const COLLEAGUES = [
  { name: 'Lan Anh', role: 'Nhân sự' },
  { name: 'Đức Anh', role: 'Công nghệ' },
  { name: 'Hà My', role: 'Kinh doanh' },
];

const FOLLOWING_AUTHORS = new Set(['Lan Anh', 'Đức Anh', 'Hà My']);

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return '';
  const h = Math.floor(diff / 3_600_000);
  if (h < 1) return 'Vừa xong';
  if (h < 24) return `${h} giờ trước`;
  if (h < 48) return 'Hôm qua';
  return new Date(iso).toLocaleDateString('vi-VN');
}

function toFeed(post: SocialPostItem): FeedPost {
  const ts = new Date(post.createdAt).getTime();
  return {
    id: post.id,
    authorId: post.authorId,
    author: post.authorName,
    meta: [post.departmentName, relativeTime(post.createdAt), post.departmentId ? null : 'Toàn công ty']
      .filter(Boolean)
      .join(' · '),
    body: post.content,
    category: post.category,
    departmentId: post.departmentId,
    pinned: post.pinned,
    hero: Boolean(post.pinned && post.category === 'ANNOUNCEMENT'),
    likes: post.likeCount,
    comments: post.commentCount,
    liked: post.likedByMe,
    commentItems: Array.isArray(post.comments)
      ? post.comments.map((c) => ({
          id: c.id,
          author: c.authorName,
          time: relativeTime(c.createdAt),
          content: c.content,
        }))
      : [],
    createdAtMs: Number.isNaN(ts) ? Date.now() : ts,
    real: true,
  };
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function errText(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function readStorageJson<T>(key: string, fallback: T): T {
  if (isTestEnv || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key: string, value: unknown) {
  if (isTestEnv || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
}

export function QSocialWorkspace({ me }: { me: MeResponse }) {
  const searchParams = useSearchParams();
  const muc = searchParams?.get('muc');

  const [persistedFeed] = React.useState<FeedPost[]>(() =>
    readStorageJson<FeedPost[]>(STORAGE_POSTS_KEY, []),
  );
  const [posts, setPosts] = React.useState<SocialPostItem[]>([]);
  const [localPosts, setLocalPosts] = React.useState<FeedPost[]>([]);
  const [feedError, setFeedError] = React.useState(false);
  const [channel, setChannel] = React.useState<string>('all');
  const [tab, setTab] = React.useState<(typeof TABS)[number]['id']>('feed');
  const [sortBy, setSortBy] = React.useState<'newest' | 'popular'>('newest');
  const [audienceIdx, setAudienceIdx] = React.useState(0);
  const [draft, setDraft] = React.useState('');
  const [attachment, setAttachment] = React.useState<{ name: string; sizeLabel: string } | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [composerError, setComposerError] = React.useState(false);
  const [composerOpen, setComposerOpen] = React.useState(false);

  const [likeOverrides, setLikeOverrides] = React.useState<Record<string, { liked: boolean; likes: number }>>({});
  const [pinnedOverrides, setPinnedOverrides] = React.useState<Record<string, boolean>>({});
  const [deletedIds, setDeletedIds] = React.useState<Set<string>>(() => new Set());
  const [savedIds, setSavedIds] = React.useState<Set<string>>(new Set());
  const [hiddenIds, setHiddenIds] = React.useState<Set<string>>(new Set());
  const [openComments, setOpenComments] = React.useState<Set<string>>(() => new Set());
  const [extraComments, setExtraComments] = React.useState<Record<string, FeedComment[]>>({});
  const [commentDrafts, setCommentDrafts] = React.useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [authorFilter, setAuthorFilter] = React.useState<string | null>(null);
  const [activeNoticeId, setActiveNoticeId] = React.useState<string | null>(null);
  const [confirmDeletePost, setConfirmDeletePost] = React.useState<FeedPost | null>(null);
  const [deletingPost, setDeletingPost] = React.useState(false);

  const composerRef = React.useRef<HTMLTextAreaElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const tabIdPrefix = React.useId();
  const feedPanelId = React.useId();

  React.useEffect(() => {
    if (muc === 'thong-bao') {
      setChannel('ANNOUNCEMENT');
      setTab('feed');
    } else if (muc === 'nhom') {
      setChannel('SHARING');
      setTab('feed');
    } else if (muc === 'da-luu') {
      setChannel('all');
      setTab('saved');
    }
  }, [muc]);

  const loadFeed = React.useCallback(() => {
    setFeedError(false);
    listSocialPosts().then(
      (feed) => {
        if (Array.isArray(feed)) {
          setPosts(feed);
          setFeedError(false);
        }
      },
      () => {
        if (!isDemoMode) {
          setFeedError(true);
        }
      },
    );
  }, []);

  React.useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  React.useEffect(() => {
    if (!composerOpen) return;
    composerRef.current?.focus();
  }, [composerOpen]);

  const audience = AUDIENCES[audienceIdx];

  const baseFeed = React.useMemo<FeedPost[]>(() => {
    const remote = posts.map(toFeed);
    const fallbackFeed = isDemoMode ? persistedFeed : [];
    const mergedRemote = remote.length > 0 ? remote : fallbackFeed;
    const combined = [
      ...localPosts,
      ...mergedRemote.filter((item) => !localPosts.some((loc) => loc.id === item.id)),
    ];
    return combined
      .filter((post) => !deletedIds.has(post.id))
      .map((post) => {
        const ov = likeOverrides[post.id];
        const added = extraComments[post.id] ?? [];
        const pinned = post.id in pinnedOverrides ? pinnedOverrides[post.id] : post.pinned;
        return {
          ...post,
          pinned,
          liked: ov ? ov.liked : post.liked,
          likes: ov ? ov.likes : post.likes,
          comments: post.comments + added.length,
          commentItems: [...post.commentItems, ...added],
        };
      });
  }, [posts, persistedFeed, localPosts, deletedIds, likeOverrides, pinnedOverrides, extraComments]);

  React.useEffect(() => {
    if (isDemoMode) writeStorageJson(STORAGE_POSTS_KEY, baseFeed);
  }, [baseFeed]);

  React.useEffect(() => {
    if (isDemoMode) return;
    void Promise.all([
      apiFetch<string[]>('/api/social/saved').catch(() => [] as string[]),
      apiFetch<string[]>('/api/social/hidden').catch(() => [] as string[]),
    ]).then(([saved, hidden]) => {
      if (Array.isArray(saved)) setSavedIds(new Set(saved));
      if (Array.isArray(hidden)) setHiddenIds(new Set(hidden));
    });
  }, []);

  const visible = React.useMemo(() => {
    const filtered = baseFeed.filter((post) => {
      if (hiddenIds.has(post.id)) return false;
      if (channel !== 'all' && post.category !== channel) return false;
      if (tab === 'saved' && !savedIds.has(post.id)) return false;
      if (tab === 'following' && !FOLLOWING_AUTHORS.has(post.author) && post.author !== me.name) {
        return false;
      }
      if (authorFilter && post.author !== authorFilter) return false;
      return true;
    });
    return filtered.toSorted((a, b) =>
      sortBy === 'popular' ? b.likes - a.likes || b.createdAtMs - a.createdAtMs : b.createdAtMs - a.createdAtMs,
    );
  }, [baseFeed, hiddenIds, channel, tab, savedIds, authorFilter, sortBy, me.name]);

  function canPinPost(post: FeedPost): boolean {
    if (me.role === 'DIRECTOR') return true;
    if (me.role === 'MANAGER') {
      if (!post.departmentId) return true;
      return me.managedDepartmentIds.includes(post.departmentId);
    }
    return false;
  }

  function canDeletePost(post: FeedPost): boolean {
    if (me.role === 'DIRECTOR') return true;
    if (post.authorId && post.authorId === me.id) return true;
    return post.author === me.name;
  }

  function focusComposer() {
    setComposerOpen(true);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    composerRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    composerRef.current?.focus();
  }

  async function handlePublish(event: React.FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content) {
      toast.error('Vui lòng nhập nội dung trước khi đăng bài');
      setComposerError(true);
      composerRef.current?.focus();
      return;
    }
    setComposerError(false);
    setSubmitting(true);
    const category: SocialCategory = channel === 'all' ? 'SHARING' : (channel as SocialCategory);
    try {
      const created = await createSocialPost({ content, category, departmentId: null });
      if (created && typeof created.id === 'string' && typeof created.content === 'string') {
        setPosts((current) => [created, ...current.filter((p) => p.id !== created.id)]);
      } else {
        throw new Error('offline-fallback');
      }
      setDraft('');
      setAttachment(null);
      toast.success('Đã đăng bài viết lên bảng tin');
    } catch (err) {
      if (!isDemoMode || (err instanceof ApiError && (err.status === 401 || err.status === 403))) {
        toast.error(errText(err));
      } else {
        const local: FeedPost = {
          id: `local-${Date.now()}`,
          authorId: me.id,
          author: me.name || 'Minh Khôi',
          meta: `${formatRole(me.role)} · Vừa xong · ${audience}`,
          body: content,
          category,
          departmentId: me.departmentId,
          pinned: false,
          attachmentName: attachment ? `${attachment.name} (${attachment.sizeLabel})` : undefined,
          likes: 0,
          comments: 0,
          liked: false,
          commentItems: [],
          createdAtMs: Date.now(),
          real: true,
        };
        setLocalPosts((current) => [local, ...current]);
        setDraft('');
        setAttachment(null);
        setTab('feed');
        toast.success('Đã đăng bài viết lên bảng tin');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLike(post: FeedPost) {
    const nextLiked = !post.liked;
    const nextLikes = Math.max(0, post.likes + (nextLiked ? 1 : -1));
    setLikeOverrides((current) => ({
      ...current,
      [post.id]: { liked: nextLiked, likes: nextLikes },
    }));
    if (post.real) {
      try {
        const result = await toggleSocialLike(post.id);
        if (result?.post?.id) {
          setPosts((current) => current.map((p) => (p.id === post.id ? result.post : p)));
        }
      } catch (err) {
        setLikeOverrides((current) => ({
          ...current,
          [post.id]: { liked: post.liked, likes: post.likes },
        }));
        toast.error(errText(err));
      }
    }
  }

  async function handleTogglePin(post: FeedPost) {
    const nextPinned = !post.pinned;
    setPinnedOverrides((current) => ({ ...current, [post.id]: nextPinned }));
    if (post.real) {
      try {
        const updated = await updateSocialPost(post.id, { pinned: nextPinned });
        if (updated?.id) {
          setPosts((current) => current.map((p) => (p.id === post.id ? updated : p)));
        }
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setPinnedOverrides((current) => ({ ...current, [post.id]: Boolean(post.pinned) }));
          toast.error(errText(err));
          return;
        }
      }
    }
    toast.success(nextPinned ? 'Đã ghim bài viết lên bảng tin' : 'Đã bỏ ghim bài viết');
  }

  async function handleDeletePost(post: FeedPost) {
    setDeletingPost(true);
    setDeletedIds((current) => new Set(current).add(post.id));
    try {
      if (post.real) {
        await deleteSocialPost(post.id);
      }
      setConfirmDeletePost(null);
      toast.success('Đã xóa bài viết');
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setDeletedIds((current) => {
          const next = new Set(current);
          next.delete(post.id);
          return next;
        });
        toast.error(errText(err));
        return;
      }
      setConfirmDeletePost(null);
      toast.success('Đã xóa bài viết');
    } finally {
      setDeletingPost(false);
    }
  }

  function toggleComments(postId: string) {
    setOpenComments((current) => {
      const next = new Set(current);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  }

  async function handleCommentSubmit(event: React.FormEvent, post: FeedPost) {
    event.preventDefault();
    const text = (commentDrafts[post.id] ?? '').trim();
    if (!text) return;

    const newComment: FeedComment = {
      id: `cmt-${Date.now()}`,
      author: me.name || 'Minh Khôi',
      time: 'Vừa xong',
      content: text,
    };
    setExtraComments((current) => ({
      ...current,
      [post.id]: [...(current[post.id] ?? []), newComment],
    }));
    setCommentDrafts((current) => ({ ...current, [post.id]: '' }));

    if (post.real) {
      try {
        const res = await addSocialComment(post.id, text);
        if (res?.post?.id) {
          setPosts((current) => current.map((p) => (p.id === post.id ? res.post : p)));
          setExtraComments((current) => {
            const copy = { ...current };
            delete copy[post.id];
            return copy;
          });
        }
      } catch (err) {
        setExtraComments((current) => ({
          ...current,
          [post.id]: (current[post.id] ?? []).filter((item) => item.id !== newComment.id),
        }));
        setCommentDrafts((current) => ({ ...current, [post.id]: text }));
        toast.error(errText(err));
      }
    }
  }

  function handleShare(postId: string) {
    const shareUrl =
      typeof window !== 'undefined' ? `${window.location.origin}/social#${postId}` : `/social#${postId}`;
    try {
      void navigator.clipboard?.writeText(shareUrl);
    } catch {
      /* ignore clipboard restrictions */
    }
    setCopiedId(postId);
    toast.success('Đã sao chép liên kết bài viết');
    window.setTimeout(() => {
      setCopiedId((current) => (current === postId ? null : current));
    }, 2000);
  }

  function toggleSave(postId: string) {
    const willSave = !savedIds.has(postId);
    setSavedIds((current) => {
      const next = new Set(current);
      if (willSave) next.add(postId);
      else next.delete(postId);
      return next;
    });
    if (isDemoMode) {
      writeStorageJson(STORAGE_SAVED_KEY, Array.from(savedIds));
      return;
    }
    void apiFetch(`/api/social/posts/${encodeURIComponent(postId)}/save`, { method: 'POST' }).catch(() => {
      setSavedIds((current) => {
        const next = new Set(current);
        if (willSave) next.delete(postId);
        else next.add(postId);
        return next;
      });
      toast.error('Không kết nối được máy chủ. Thay đổi chưa được lưu.');
    });
  }

  function hidePost(postId: string) {
    setHiddenIds((current) => new Set(current).add(postId));
    toast.info('Đã ẩn bài viết khỏi bảng tin');
    if (isDemoMode) {
      writeStorageJson(STORAGE_HIDDEN_KEY, Array.from(hiddenIds));
      return;
    }
    void apiFetch(`/api/social/posts/${encodeURIComponent(postId)}/hide`, { method: 'POST' }).catch(() => {
      setHiddenIds((current) => {
        const next = new Set(current);
        next.delete(postId);
        return next;
      });
      toast.error('Không kết nối được máy chủ. Thay đổi chưa được lưu.');
    });
  }

  function handleSelectNotice(notice: (typeof NOTICES)[number]) {
    if (activeNoticeId === notice.id) {
      setActiveNoticeId(null);
      setChannel('all');
      return;
    }
    setActiveNoticeId(notice.id);
    setChannel(notice.category);
    setTab('feed');
    setAuthorFilter(null);
    toast.info(`${notice.title} — ${notice.sub}`);
  }

  function handleSelectColleague(name: string) {
    setAuthorFilter((current) => (current === name ? null : name));
    setTab('feed');
  }

  function buildPostMenuItems(post: FeedPost): DropdownMenuOption[] {
    const isSaved = savedIds.has(post.id);
    const items: DropdownMenuOption[] = [];

    if (canPinPost(post)) {
      items.push({
        id: 'pin',
        label: post.pinned ? 'Bỏ ghim bài viết' : 'Ghim bài viết',
        icon: <Pin size={16} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => void handleTogglePin(post),
      });
    }

    items.push(
      {
        id: 'save',
        label: isSaved ? 'Bỏ lưu bài viết' : 'Lưu bài viết',
        icon: <Bookmark size={16} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => toggleSave(post.id),
      },
      {
        id: 'share',
        label: 'Sao chép liên kết',
        icon: <Link2 size={16} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => handleShare(post.id),
      },
      {
        id: 'hide',
        label: 'Ẩn bài viết',
        icon: <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" />,
        onClick: () => hidePost(post.id),
      },
    );

    if (canDeletePost(post)) {
      items.push(
        { type: 'divider' },
        {
          id: 'delete',
          label: 'Xóa bài viết',
          variant: 'destructive',
          icon: <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />,
          onClick: () => setConfirmDeletePost(post),
        },
      );
    }

    return items;
  }

  const activeChannelLabel = CHANNELS.find((c) => c.id === channel)?.label ?? 'Toàn công ty';

  return (
    <div {...stylex.props(qsocialStyles.page)}>
      <PageHeader
        title={`Bảng tin · ${activeChannelLabel}`}
        subtitle="Chia sẻ thông tin, điều phối vận hành và trao đổi nội bộ"
        actions={
          <Button
            variant="secondary"
            label="Tạo bài viết"
            icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
            onClick={focusComposer}
          />
        }
      />

      <div {...stylex.props(qsocialStyles.grid)}>
        <nav aria-label="Kênh nội bộ" {...stylex.props(qsocialStyles.channelsNav)}>
          <Card padding={3} xstyle={qsocialStyles.channelsCard}>
            <div {...stylex.props(qsocialStyles.channelsHead)}>
              <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                Không gian nội bộ
              </Heading>
              <Text as="p" type="supporting" size="sm" color="secondary" xstyle={qsocialStyles.panelSub}>
                Các kênh bạn theo dõi
              </Text>
            </div>
            <ul {...stylex.props(qsocialStyles.channelList)}>
              {CHANNELS.map(({ id, label, count, icon: Icon }) => {
                const isSelected = channel === id;
                return (
                  <li key={id} {...stylex.props(qsocialStyles.channelItem)}>
                    <button
                      type="button"
                      aria-current={isSelected ? 'true' : undefined}
                      {...stylex.props(
                        qsocialStyles.channelBtn,
                        isSelected && qsocialStyles.channelBtnActive,
                      )}
                      onClick={() => {
                        setChannel(id);
                        setActiveNoticeId(null);
                      }}
                    >
                      <Icon
                        size={16}
                        strokeWidth={1.5}
                        aria-hidden="true"
                        {...stylex.props(
                          qsocialStyles.channelIcon,
                          isSelected && qsocialStyles.channelIconActive,
                        )}
                      />
                      <span {...stylex.props(qsocialStyles.channelLabel)}>{label}</span>
                      <Text
                        as="span"
                        type="code"
                        size="sm"
                        color={isSelected ? 'primary' : 'secondary'}
                        hasTabularNumbers
                        xstyle={qsocialStyles.channelCount}
                      >
                        {count}
                      </Text>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        </nav>

        <section aria-label="Bảng tin" {...stylex.props(qsocialStyles.feed)}>
          {composerOpen ? (
            <Card padding={5} xstyle={qsocialStyles.composerCard}>
              <form onSubmit={handlePublish}>
                <div {...stylex.props(qsocialStyles.composerRow)}>
                  <Avatar name={me.name || 'Q'} size={32} tooltip={false} />
                  <div {...stylex.props(qsocialStyles.composerInputWrap)}>
                    <TextArea
                      ref={composerRef}
                      label="Nội dung bài viết"
                      isLabelHidden
                      rows={2}
                      width="100%"
                      placeholder="Chia sẻ thông tin, tài liệu hoặc câu hỏi công việc"
                      status={
                        composerError
                          ? { type: 'error', message: 'Vui lòng nhập nội dung trước khi đăng bài' }
                          : undefined
                      }
                      value={draft}
                      onChange={(nextValue) => {
                        setDraft(nextValue);
                        if (composerError) setComposerError(false);
                      }}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          (e.ctrlKey || e.metaKey) &&
                          !e.nativeEvent.isComposing &&
                          e.nativeEvent.keyCode !== 229
                        ) {
                          e.preventDefault();
                          e.currentTarget.closest('form')?.requestSubmit();
                        }
                      }}
                    />
                  </div>
                </div>

                {attachment ? (
                  <div {...stylex.props(qsocialStyles.attachChip)}>
                    <Paperclip size={16} strokeWidth={1.5} aria-hidden="true" />
                    <Text as="span" size="sm" color="secondary" hasTabularNumbers xstyle={qsocialStyles.attachName}>
                      {attachment.name} · {attachment.sizeLabel}
                    </Text>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      label="Xóa tệp đính kèm"
                      icon={<X size={16} strokeWidth={1.5} aria-hidden="true" />}
                      onClick={() => setAttachment(null)}
                    />
                  </div>
                ) : null}

                <input
                  ref={fileInputRef}
                  type="file"
                  hidden
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) {
                      setAttachment({ name: file.name, sizeLabel: formatFileSize(file.size) });
                    }
                    event.target.value = '';
                  }}
                />

                <div {...stylex.props(qsocialStyles.composerFoot)}>
                  <Button
                    variant="ghost"
                    size="sm"
                    label="Hình ảnh / Tệp"
                    icon={<Paperclip size={16} strokeWidth={1.5} aria-hidden="true" />}
                    onClick={() => fileInputRef.current?.click()}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    label={audience}
                    aria-label={`Đối tượng xem: ${audience}`}
                    icon={<Users size={16} strokeWidth={1.5} aria-hidden="true" />}
                    onClick={() => setAudienceIdx((idx) => (idx + 1) % AUDIENCES.length)}
                  />
                  <div {...stylex.props(qsocialStyles.composerSubmitWrap)}>
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      label={submitting ? 'Đang đăng' : 'Đăng bài'}
                      isLoading={submitting}
                      icon={<Send size={16} strokeWidth={1.5} aria-hidden="true" />}
                    />
                  </div>
                </div>
              </form>
            </Card>
          ) : null}

          <div {...stylex.props(qsocialStyles.tabbar)}>
            <TabList
              value={tab}
              onChange={(nextTab) => setTab(nextTab as (typeof TABS)[number]['id'])}
              size="md"
              role="tablist"
              aria-label="Chế độ xem bảng tin"
              xstyle={qsocialStyles.tabs}
            >
              {TABS.map((t) => (
                <Tab
                  key={t.id}
                  id={`${tabIdPrefix}-${t.id}`}
                  value={t.id}
                  label={t.label}
                  panelId={feedPanelId}
                />
              ))}
            </TabList>

            <Button
              variant="ghost"
              size="sm"
              label={sortBy === 'newest' ? 'Mới nhất' : 'Phổ biến nhất'}
              onClick={() => setSortBy((s) => (s === 'newest' ? 'popular' : 'newest'))}
            >
              {sortBy === 'newest' ? 'Mới nhất' : 'Phổ biến nhất'}{' '}
              <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </div>

          <div
            id={feedPanelId}
            role="tabpanel"
            aria-labelledby={`${tabIdPrefix}-${tab}`}
            {...stylex.props(qsocialStyles.feedPanel)}
          >
            {authorFilter ? (
              <div {...stylex.props(qsocialStyles.filterBar)}>
                <Text as="span" size="sm" color="secondary">
                  Đang lọc bài viết của <Text as="span" weight="semibold" color="primary">{authorFilter}</Text>
                </Text>
                <Button
                  variant="secondary"
                  size="sm"
                  label="Bỏ lọc"
                  icon={<X size={16} strokeWidth={1.5} aria-hidden="true" />}
                  onClick={() => setAuthorFilter(null)}
                />
              </div>
            ) : null}

            {feedError ? (
              <ErrorState
                title="Không tải được bảng tin"
                description="Không kết nối được máy chủ. Dữ liệu chưa được tải."
                onRetry={loadFeed}
              />
            ) : visible.length === 0 ? (
              <EmptyState
                title={
                  tab === 'saved'
                    ? 'Chưa có bài viết nào được lưu. Bấm biểu tượng tùy chọn trên bài viết để lưu lại.'
                    : 'Chưa có bài viết nào phù hợp với bộ lọc hiện tại.'
                }
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Xem tất cả bài viết"
                    onClick={() => {
                      setChannel('all');
                      setTab('feed');
                      setAuthorFilter(null);
                      setActiveNoticeId(null);
                    }}
                  />
                }
              />
            ) : (
              visible.map((post, index) => {
                const isCommentsOpen = openComments.has(post.id);
                const showFooter = post.likes > 0 || post.comments > 0 || post.real || isCommentsOpen;
                const isDeferred = index >= 3;

                return (
                  <article
                    key={post.id}
                    id={post.id}
                    data-deferred={isDeferred ? 'true' : undefined}
                    {...stylex.props(
                      qsocialStyles.postArticle,
                      isDeferred && qsocialStyles.postCardDeferred,
                    )}
                  >
                    <Card padding={5} xstyle={qsocialStyles.postCard}>
                      <div {...stylex.props(qsocialStyles.postHead)}>
                        <Avatar name={post.author} size={32} tooltip={false} />
                        <div {...stylex.props(qsocialStyles.postAuthorMeta)}>
                          <Text as="span" size="base" weight="medium" color="primary">
                            {post.author}
                          </Text>
                          <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                            {post.meta}
                          </Text>
                        </div>
                        <div {...stylex.props(qsocialStyles.postMoreWrap)}>
                          <MoreMenu
                            label="Tùy chọn bài viết"
                            size="sm"
                            alignment="end"
                            items={buildPostMenuItems(post)}
                          />
                        </div>
                      </div>

                      {post.title ? (
                        <Heading level={3} xstyle={qsocialStyles.postTitle}>
                          {post.title}
                        </Heading>
                      ) : null}

                      <Text
                        as="p"
                        size="base"
                        color={post.title ? 'secondary' : 'primary'}
                        xstyle={post.title ? qsocialStyles.postBody : qsocialStyles.postBodyPlain}
                      >
                        {post.body}
                      </Text>

                      {post.attachmentName ? (
                        <div {...stylex.props(qsocialStyles.postAttachment)}>
                          <Paperclip size={16} strokeWidth={1.5} aria-hidden="true" />
                          <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                            {post.attachmentName}
                          </Text>
                        </div>
                      ) : null}

                      {post.hero || post.pinned ? (
                        <div {...stylex.props(qsocialStyles.pinnedBannerWrap)}>
                          <Banner
                            status="info"
                            icon={<Pin size={16} strokeWidth={1.5} aria-hidden="true" />}
                            title="Thông báo vận hành đã ghim"
                            endContent={<Badge variant="neutral" label="TB-Q4" />}
                            collapsible={false}
                          >
                            <div {...stylex.props(qsocialStyles.pinnedBannerBody)}>
                              <Text as="span" size="base" weight="semibold" color="primary">
                                Lịch giao ban điều hành và rà soát chỉ tiêu tuần
                              </Text>
                              <Text as="span" type="supporting" size="sm" color="secondary">
                                Trưởng các bộ phận hoàn tất cập nhật tiến độ công việc trên QTask và danh sách trực ca trên QHRM trước 17:00 thứ Năm hằng tuần
                              </Text>
                            </div>
                          </Banner>
                        </div>
                      ) : null}

                      {showFooter ? (
                        <div {...stylex.props(qsocialStyles.postFoot)}>
                          <Button
                            variant={post.liked ? 'secondary' : 'ghost'}
                            size="sm"
                            label={`${post.likes} lượt thích`}
                            aria-pressed={post.liked}
                            icon={
                              <Heart
                                size={16}
                                strokeWidth={1.5}
                                aria-hidden="true"
                                fill={post.liked ? 'currentColor' : 'none'}
                              />
                            }
                            onClick={() => void handleLike(post)}
                          />
                          <Button
                            variant={isCommentsOpen ? 'secondary' : 'ghost'}
                            size="sm"
                            label={`${post.comments} bình luận`}
                            aria-expanded={isCommentsOpen}
                            icon={<MessageCircle size={16} strokeWidth={1.5} aria-hidden="true" />}
                            onClick={() => toggleComments(post.id)}
                          />
                          <div {...stylex.props(qsocialStyles.postShareWrap)}>
                            <Button
                              variant="ghost"
                              size="sm"
                              label={copiedId === post.id ? 'Đã sao chép' : 'Chia sẻ'}
                              onClick={() => handleShare(post.id)}
                            />
                          </div>
                        </div>
                      ) : null}

                      {isCommentsOpen ? (
                        <div {...stylex.props(qsocialStyles.commentsSection)}>
                          {post.commentItems.length > 0 ? (
                            <ul {...stylex.props(qsocialStyles.commentList)}>
                              {post.commentItems.map((cmt) => (
                                <li key={cmt.id} {...stylex.props(qsocialStyles.commentItem)}>
                                  <Avatar name={cmt.author} size="sm" tooltip={false} />
                                  <div {...stylex.props(qsocialStyles.commentBubble)}>
                                    <div {...stylex.props(qsocialStyles.commentHead)}>
                                      <Text as="span" size="sm" weight="medium" color="primary">
                                        {cmt.author}
                                      </Text>
                                      <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                                        {cmt.time}
                                      </Text>
                                    </div>
                                    <Text as="p" size="sm" color="secondary" xstyle={qsocialStyles.commentText}>
                                      {cmt.content}
                                    </Text>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          ) : null}

                          <form
                            {...stylex.props(qsocialStyles.commentForm)}
                            onSubmit={(e) => void handleCommentSubmit(e, post)}
                          >
                            <TextInput
                              type="text"
                              size="md"
                              width="100%"
                              label={`Bình luận bài viết của ${post.author}`}
                              isLabelHidden
                              placeholder="Viết bình luận phản hồi"
                              value={commentDrafts[post.id] ?? ''}
                              containerXstyle={qsocialStyles.commentInputWrap}
                              onChange={(val) =>
                                setCommentDrafts((current) => ({ ...current, [post.id]: val }))
                              }
                              onKeyDown={(e) => {
                                if (
                                  e.key === 'Enter' &&
                                  (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
                                ) {
                                  e.preventDefault();
                                }
                              }}
                            />
                            <Button
                              type="submit"
                              variant="secondary"
                              size="md"
                              label="Gửi"
                              isDisabled={!(commentDrafts[post.id] ?? '').trim()}
                            />
                          </form>
                        </div>
                      ) : null}
                    </Card>
                  </article>
                );
              })
            )}
          </div>
        </section>

        <aside {...stylex.props(qsocialStyles.aside)}>
          <Card padding={4} xstyle={qsocialStyles.sideCard}>
            <section>
              <div {...stylex.props(qsocialStyles.sideCardHead)}>
                <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                  Thông báo nổi bật
                </Heading>
                <Text as="span" type="code" size="sm" color="secondary" hasTabularNumbers>
                  {NOTICES.length} mục
                </Text>
              </div>
              <ul {...stylex.props(qsocialStyles.sideList)}>
                {NOTICES.map((notice) => {
                  const Icon = notice.icon;
                  const isSelected = activeNoticeId === notice.id;
                  return (
                    <li key={notice.id}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        {...stylex.props(
                          qsocialStyles.sideBtn,
                          isSelected && qsocialStyles.sideBtnSelected,
                        )}
                        onClick={() => handleSelectNotice(notice)}
                      >
                        <Icon
                          size={16}
                          strokeWidth={1.5}
                          aria-hidden="true"
                          {...stylex.props(qsocialStyles.sideNoticeIcon)}
                        />
                        <span {...stylex.props(qsocialStyles.sideBtnText)}>
                          <Text as="span" size="sm" weight="medium" color="primary">
                            {notice.title}
                          </Text>
                          <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                            {notice.sub}
                          </Text>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </Card>

          <Card padding={4} xstyle={qsocialStyles.sideCard}>
            <section>
              <div {...stylex.props(qsocialStyles.sideCardHead)}>
                <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                  Đầu mối phòng ban
                </Heading>
                <Text as="span" type="code" size="sm" color="secondary" hasTabularNumbers>
                  {COLLEAGUES.length} người
                </Text>
              </div>
              <ul {...stylex.props(qsocialStyles.sideList)}>
                {COLLEAGUES.map((c) => {
                  const isSelected = authorFilter === c.name;
                  return (
                    <li key={c.name}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        {...stylex.props(
                          qsocialStyles.sideBtn,
                          qsocialStyles.sideBtnCenter,
                          isSelected && qsocialStyles.sideBtnSelected,
                        )}
                        onClick={() => handleSelectColleague(c.name)}
                      >
                        <Avatar name={c.name} size={32} tooltip={false} />
                        <span {...stylex.props(qsocialStyles.sideBtnText)}>
                          <Text as="span" size="sm" weight="medium" color="primary">
                            {c.name}
                          </Text>
                          <Text as="span" size="sm" color="secondary">
                            {c.role}
                          </Text>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </Card>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmDeletePost !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDeletePost(null);
        }}
        title="Xóa bài viết"
        description="Bài viết này sẽ bị xóa khỏi bảng tin nội bộ và không thể hoàn tác."
        confirmLabel="Xóa bài viết"
        cancelLabel="Hủy"
        destructive
        loading={deletingPost}
        onConfirm={() => {
          if (confirmDeletePost) void handleDeletePost(confirmDeletePost);
        }}
      />
    </div>
  );
}
