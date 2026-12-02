'use client';

import * as React from 'react';
import NextLink from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type {
  MeResponse,
  SocialCategory,
  SocialGroupPrivacy,
  SocialPostVisibility,
  SocialReactionType,
} from '@qsystem/contracts';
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
  BarChart3,
  Bell,
  Bookmark,
  Building2,
  Check,
  ChevronDown,
  EyeOff,
  Globe,
  Hash,
  Image as ImageIcon,
  Info,
  Link2,
  Lock,
  MessageCircle,
  Newspaper,
  Paperclip,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  User,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { ConfirmDialog, EmptyState, ErrorState, PageHeader, toast } from '../ui';
import {
  addSocialComment,
  createSocialAlbum,
  createSocialGroup,
  createSocialPost,
  deleteSocialPost,
  formatSocialVisibility,
  joinSocialGroup,
  listSocialAlbums,
  listSocialFollowing,
  listSocialFriends,
  listSocialGroups,
  listSocialHashtags,
  listSocialPosts,
  listSocialTrash,
  reactSocialPost,
  removeSocialFriend,
  respondSocialFriendRequest,
  restoreSocialPost,
  searchSocialMentions,
  SOCIAL_VISIBILITIES,
  toggleSocialLike,
  updateSocialPost,
  uploadSocialMediaFile,
  type SocialAlbumItem,
  type SocialFriendsSummary,
  type SocialGroupSummary,
  type SocialHashtagItem,
  type SocialMentionCandidate,
  type SocialPostItem,
  type SocialPostMediaItem,
} from '../../lib/adapters/social.adapter';
import { formatRole } from '../../lib/adapters/notifications.adapter';
import { ApiError, apiFetch, invalidateApiCache } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { BirthdayWidget } from './BirthdayWidget';
import { EventsPanel } from './EventsPanel';
import { FriendsContactsWidget } from './FriendsContactsWidget';
import { MediaGallery } from './MediaGallery';
import { MediaLightbox } from './MediaLightbox';
import { PollCard } from './PollCard';
import { ReactionPicker } from './ReactionPicker';
import { RichPostContent } from './RichPostContent';
import { StoriesBar } from './StoriesBar';
import { qsocialStyles } from './qsocial.styles';

interface FeedComment {
  id: string;
  parentId?: string | null;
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
  hashtags: string[];
  category: SocialCategory;
  visibility: SocialPostVisibility;
  departmentId?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  pinned?: boolean;
  hero?: boolean;
  attachmentName?: string;
  likes: number;
  comments: number;
  liked: boolean;
  myReaction: SocialReactionType | null;
  reactionCounts: Partial<Record<SocialReactionType, number>>;
  commentItems: FeedComment[];
  media: SocialPostMediaItem[];
  poll?: import('../../lib/adapters/social.adapter').SocialPollItem | null;
  deletedAt?: string | null;
  purgeAt?: string | null;
  createdAtMs: number;
  real: boolean;
}

const STORAGE_POSTS_KEY = 'qsystem:social:posts:v1';
const STORAGE_SAVED_KEY = 'qsystem:social:saved:v1';
const STORAGE_HIDDEN_KEY = 'qsystem:social:hidden:v1';

const isTestEnv = process.env.NODE_ENV === 'test';
const isDemoMode = process.env.NODE_ENV === 'test' || process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

const CHANNELS = [
  { id: 'all', label: 'Toàn công ty', icon: Users },
  { id: 'ANNOUNCEMENT', label: 'Thông báo chung', icon: Bell },
  { id: 'SHARING', label: 'Chia sẻ kinh nghiệm', icon: MessageCircle },
  { id: 'KUDOS', label: 'Khen thưởng', icon: Bookmark },
  { id: 'QUESTION', label: 'Hỏi đáp công việc', icon: Info },
] as const;

const TABS = [
  { id: 'feed', label: 'Bảng tin' },
  { id: 'following', label: 'Đang theo dõi' },
  { id: 'groups', label: 'Nhóm' },
  { id: 'events', label: 'Sự kiện' },
  { id: 'friends', label: 'Bạn bè' },
  { id: 'saved', label: 'Đã lưu' },
  { id: 'albums', label: 'Album' },
  { id: 'trash', label: 'Thùng rác' },
] as const;

const AUDIENCES = [
  'Toàn công ty',
  'Khối Công nghệ',
  'Khối Nhân sự',
  'Ban điều hành',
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

function extractClientHashtags(content: string): string[] {
  const seen = new Set<string>();
  const matches = content.matchAll(/(?:^|[\s(])#([A-Za-z0-9_\u00C0-\u024F\u1E00-\u1EFF-]{1,50})/g);
  for (const match of matches) {
    const tag = match[1]?.trim().toLowerCase();
    if (tag) seen.add(tag);
  }
  return Array.from(seen);
}

function toFeed(post: SocialPostItem): FeedPost {
  const ts = new Date(post.createdAt).getTime();
  const fallbackReaction: SocialReactionType | null = post.myReaction ?? (post.likedByMe ? 'LIKE' : null);
  const fallbackCounts: Partial<Record<SocialReactionType, number>> =
    post.reactionCounts && Object.keys(post.reactionCounts).length > 0
      ? post.reactionCounts
      : post.likeCount > 0
        ? { LIKE: post.likeCount }
        : {};
  const visibility: SocialPostVisibility = post.visibility ?? 'COMPANY';
  return {
    id: post.id,
    authorId: post.authorId,
    author: post.authorName,
    meta: [post.departmentName, relativeTime(post.createdAt), formatSocialVisibility(visibility)]
      .filter(Boolean)
      .join(' · '),
    body: post.content,
    hashtags: Array.isArray(post.hashtags) && post.hashtags.length > 0 ? post.hashtags : extractClientHashtags(post.content),
    category: post.category,
    visibility,
    departmentId: post.departmentId,
    groupId: post.groupId ?? null,
    groupName: post.groupName ?? null,
    pinned: post.pinned,
    hero: Boolean(post.pinned && post.category === 'ANNOUNCEMENT'),
    likes: post.likeCount,
    comments: post.commentCount,
    liked: post.likedByMe,
    myReaction: fallbackReaction,
    reactionCounts: fallbackCounts,
    commentItems: Array.isArray(post.comments)
      ? post.comments.map((c) => ({
          id: c.id,
          parentId: c.parentId ?? null,
          author: c.authorName,
          time: relativeTime(c.createdAt),
          content: c.content,
        }))
      : [],
    media: Array.isArray(post.media) ? post.media : [],
    poll: post.poll ?? null,
    deletedAt: post.deletedAt ?? null,
    purgeAt: post.purgeAt ?? null,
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

type SocialTabId = (typeof TABS)[number]['id'];

function resolveSocialStateFromMuc(muc: string | null): { tab: SocialTabId; channel: string } {
  if (muc === 'thong-bao') return { tab: 'feed', channel: 'ANNOUNCEMENT' };
  if (muc === 'nhom') return { tab: 'groups', channel: 'all' };
  if (muc === 'su-kien') return { tab: 'events', channel: 'all' };
  if (muc === 'da-luu') return { tab: 'saved', channel: 'all' };
  return { tab: 'feed', channel: 'all' };
}

function mucForSocialState(tab: SocialTabId, channel: string): string | null {
  if (tab === 'groups') return 'nhom';
  if (tab === 'events') return 'su-kien';
  if (tab === 'saved') return 'da-luu';
  if (tab === 'feed' && channel === 'ANNOUNCEMENT') return 'thong-bao';
  return null;
}

function useSafeRouter() {
  try {
    return useRouter();
  } catch {
    return null;
  }
}

export function QSocialWorkspace({ me }: { me: MeResponse }) {
  const router = useSafeRouter();
  const searchParams = useSearchParams();
  const muc = searchParams?.get('muc') ?? null;
  const dangBai = searchParams?.get('dang-bai') === '1';

  const [persistedFeed] = React.useState<FeedPost[]>(() =>
    readStorageJson<FeedPost[]>(STORAGE_POSTS_KEY, []),
  );
  const [posts, setPosts] = React.useState<SocialPostItem[]>([]);
  const [localPosts, setLocalPosts] = React.useState<FeedPost[]>([]);
  const [feedError, setFeedError] = React.useState(false);
  const [channel, setChannel] = React.useState<string>(() => resolveSocialStateFromMuc(muc).channel);
  const [tab, setTab] = React.useState<SocialTabId>(() => resolveSocialStateFromMuc(muc).tab);
  const [groupFilter, setGroupFilter] = React.useState<'all' | 'mine'>('all');
  const [savedSearch, setSavedSearch] = React.useState('');
  const [eventCreateOpen, setEventCreateOpen] = React.useState(false);
  const [sortBy, setSortBy] = React.useState<'newest' | 'popular'>('newest');
  const [audienceIdx, setAudienceIdx] = React.useState(0);
  const [draft, setDraft] = React.useState('');
  const [attachment, setAttachment] = React.useState<{ name: string; sizeLabel: string } | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [composerError, setComposerError] = React.useState(false);
  const [composerOpen, setComposerOpen] = React.useState(dangBai);

  const [likeOverrides, setLikeOverrides] = React.useState<
    Record<
      string,
      {
        liked: boolean;
        likes: number;
        myReaction: SocialReactionType | null;
        reactionCounts: Partial<Record<SocialReactionType, number>>;
      }
    >
  >({});
  const [pinnedOverrides, setPinnedOverrides] = React.useState<Record<string, boolean>>({});
  const [deletedIds, setDeletedIds] = React.useState<Set<string>>(() => new Set());
  const [savedIds, setSavedIds] = React.useState<Set<string>>(new Set());
  const [hiddenIds, setHiddenIds] = React.useState<Set<string>>(new Set());
  const [followingIds, setFollowingIds] = React.useState<Set<string>>(new Set());
  const [friendsSummary, setFriendsSummary] = React.useState<SocialFriendsSummary>({
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
  });
  const [openComments, setOpenComments] = React.useState<Set<string>>(() => new Set());
  const [extraComments, setExtraComments] = React.useState<Record<string, FeedComment[]>>({});
  const [commentDrafts, setCommentDrafts] = React.useState<Record<string, string>>({});
  const [replyTargets, setReplyTargets] = React.useState<Record<string, { id: string; author: string }>>({});
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [authorFilter, setAuthorFilter] = React.useState<string | null>(null);
  const [hashtagFilter, setHashtagFilter] = React.useState<string | null>(null);
  const [remoteHashtags, setRemoteHashtags] = React.useState<SocialHashtagItem[]>([]);
  const [remoteHashtagsLoaded, setRemoteHashtagsLoaded] = React.useState(false);
  const [trashPosts, setTrashPosts] = React.useState<SocialPostItem[]>([]);
  const [albums, setAlbums] = React.useState<SocialAlbumItem[]>([]);
  const [newAlbumTitle, setNewAlbumTitle] = React.useState('');
  const [creatingAlbum, setCreatingAlbum] = React.useState(false);
  const [groups, setGroups] = React.useState<SocialGroupSummary[]>([]);
  const [newGroupName, setNewGroupName] = React.useState('');
  const [newGroupDesc, setNewGroupDesc] = React.useState('');
  const [newGroupPrivacy, setNewGroupPrivacy] = React.useState<SocialGroupPrivacy>('PUBLIC');
  const [creatingGroup, setCreatingGroup] = React.useState(false);
  const [uploadedMedia, setUploadedMedia] = React.useState<SocialPostMediaItem[]>([]);
  const [uploadingMedia, setUploadingMedia] = React.useState(false);
  const [pollOpen, setPollOpen] = React.useState(false);
  const [pollQuestion, setPollQuestion] = React.useState('');
  const [pollOptions, setPollOptions] = React.useState<string[]>(['', '']);
  const [pollAllowMultiple, setPollAllowMultiple] = React.useState(false);
  const [selectedAlbumId, setSelectedAlbumId] = React.useState<string | null>(null);
  const [lightboxState, setLightboxState] = React.useState<{
    items: SocialPostMediaItem[];
    index: number;
  } | null>(null);
  const [mentionCandidates, setMentionCandidates] = React.useState<SocialMentionCandidate[]>([]);
  const [mentionedUserIds, setMentionedUserIds] = React.useState<string[]>([]);
  const [activeNoticeId, setActiveNoticeId] = React.useState<string | null>(null);
  const [confirmDeletePost, setConfirmDeletePost] = React.useState<FeedPost | null>(null);
  const [deletingPost, setDeletingPost] = React.useState(false);

  const composerRef = React.useRef<HTMLTextAreaElement>(null);
  const groupNameInputRef = React.useRef<HTMLInputElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const tabIdPrefix = React.useId();
  const feedPanelId = React.useId();
  const groupTabIdPrefix = React.useId();
  const groupPanelId = React.useId();
  const lastSyncedMucRef = React.useRef<string | null>(muc);

  React.useEffect(() => {
    if (muc === lastSyncedMucRef.current) return;
    lastSyncedMucRef.current = muc;
    const next = resolveSocialStateFromMuc(muc);
    setChannel(next.channel);
    setTab(next.tab);
  }, [muc]);

  React.useEffect(() => {
    if (!dangBai) return;
    setTab('feed');
    setComposerOpen(true);
    const id = window.setTimeout(() => {
      composerRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(id);
  }, [dangBai]);

  const navigateSection = React.useCallback(
    (nextTab: SocialTabId, nextChannel?: string) => {
      const resolvedChannel = nextChannel ?? (nextTab === 'feed' ? channel : 'all');
      const targetMuc = mucForSocialState(nextTab, resolvedChannel);
      lastSyncedMucRef.current = targetMuc;
      setTab(nextTab);
      if (nextChannel !== undefined || nextTab !== 'feed') {
        setChannel(resolvedChannel);
      }
      const nextHref = targetMuc ? `/social?muc=${targetMuc}` : '/social';
      if (targetMuc !== muc) {
        router?.replace(nextHref, { scroll: false });
      }
    },
    [channel, muc, router],
  );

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

  const refreshHashtags = React.useCallback(() => {
    if (isDemoMode) return;
    invalidateApiCache('/api/social/hashtags');
    listSocialHashtags()
      .then((items) => {
        setRemoteHashtags(items);
        setRemoteHashtagsLoaded(true);
      })
      .catch(() => {
        /* ignore hashtag fetch errors */
      });
  }, []);

  React.useEffect(() => {
    refreshHashtags();
  }, [refreshHashtags, posts.length]);

  React.useEffect(() => {
    if (tab !== 'albums') return;
    listSocialAlbums()
      .then((items) => setAlbums(items))
      .catch(() => {
        /* ignore album fetch errors */
      });
  }, [tab]);

  const refreshFriends = React.useCallback(() => {
    if (isDemoMode) return;
    listSocialFriends()
      .then((summary) => {
        if (summary && Array.isArray(summary.friends)) setFriendsSummary(summary);
      })
      .catch(() => {
        /* ignore friends fetch errors */
      });
  }, []);

  React.useEffect(() => {
    if (tab !== 'friends') return;
    refreshFriends();
  }, [tab, refreshFriends]);

  const refreshGroups = React.useCallback(() => {
    listSocialGroups()
      .then((items) => setGroups(items))
      .catch(() => {
        /* ignore group fetch errors */
      });
  }, []);

  React.useEffect(() => {
    if (tab !== 'groups') return;
    refreshGroups();
  }, [tab, refreshGroups]);

  React.useEffect(() => {
    if (tab !== 'trash') return;
    listSocialTrash()
      .then((items) => setTrashPosts(items))
      .catch(() => {
        /* ignore trash fetch errors */
      });
  }, [tab]);

  React.useEffect(() => {
    const match = draft.match(/(?:^|\s)@([A-Za-z0-9_.\u00C0-\u024F\u1E00-\u1EFF-]{1,30})$/);
    if (!match) {
      setMentionCandidates([]);
      return;
    }
    const query = match[1] ?? '';
    let active = true;
    searchSocialMentions(query)
      .then((items) => {
        if (active) setMentionCandidates(items);
      })
      .catch(() => {
        if (active) setMentionCandidates([]);
      });
    return () => {
      active = false;
    };
  }, [draft]);

  React.useEffect(() => {
    if (!composerOpen) return;
    composerRef.current?.focus();
  }, [composerOpen]);

  const activeVisibility = SOCIAL_VISIBILITIES[audienceIdx % SOCIAL_VISIBILITIES.length]!;
  const audience = activeVisibility.label;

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
          myReaction: ov ? ov.myReaction : post.myReaction,
          reactionCounts: ov ? ov.reactionCounts : post.reactionCounts,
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
      listSocialFollowing().catch(() => [] as string[]),
    ]).then(([saved, hidden, following]) => {
      if (Array.isArray(saved)) setSavedIds(new Set(saved));
      if (Array.isArray(hidden)) setHiddenIds(new Set(hidden));
      if (Array.isArray(following)) setFollowingIds(new Set(following));
    });
  }, []);

  const visible = React.useMemo(() => {
    const savedQuery = tab === 'saved' ? savedSearch.trim().toLowerCase() : '';
    const filtered = baseFeed.filter((post) => {
      if (hiddenIds.has(post.id)) return false;
      if (channel !== 'all' && post.category !== channel) return false;
      if (tab === 'saved') {
        if (!savedIds.has(post.id)) return false;
        if (
          savedQuery &&
          !post.body.toLowerCase().includes(savedQuery) &&
          !post.author.toLowerCase().includes(savedQuery) &&
          !(post.title ?? '').toLowerCase().includes(savedQuery)
        ) {
          return false;
        }
      }
      if (tab === 'following') {
        const isSelf = post.authorId ? post.authorId === me.id : post.author === me.name;
        const isFollowed =
          (post.authorId && followingIds.has(post.authorId)) ||
          (isDemoMode && FOLLOWING_AUTHORS.has(post.author));
        if (!isSelf && !isFollowed) return false;
      }
      if (authorFilter && post.author !== authorFilter) return false;
      if (hashtagFilter && !post.hashtags.includes(hashtagFilter)) return false;
      return true;
    });
    return filtered.toSorted((a, b) =>
      sortBy === 'popular' ? b.likes - a.likes || b.createdAtMs - a.createdAtMs : b.createdAtMs - a.createdAtMs,
    );
  }, [
    baseFeed,
    hiddenIds,
    channel,
    tab,
    savedIds,
    savedSearch,
    followingIds,
    authorFilter,
    hashtagFilter,
    sortBy,
    me.id,
    me.name,
  ]);

  const trendingHashtags = React.useMemo<SocialHashtagItem[]>(() => {
    if (remoteHashtagsLoaded) return remoteHashtags;
    const counts = new Map<string, number>();
    for (const post of baseFeed) {
      for (const tag of post.hashtags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, 8);
  }, [remoteHashtags, baseFeed]);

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
    const cleanedPollOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
    const pollPayload =
      pollOpen && pollQuestion.trim().length >= 2 && cleanedPollOptions.length >= 2
        ? {
            question: pollQuestion.trim(),
            options: cleanedPollOptions,
            allowMultiple: pollAllowMultiple,
          }
        : undefined;
    try {
      const created = await createSocialPost({
        content,
        category,
        visibility: activeVisibility.id,
        departmentId: activeVisibility.id === 'DEPARTMENT' ? me.departmentId : null,
        ...(mentionedUserIds.length > 0 ? { mentionedUserIds } : {}),
        ...(uploadedMedia.length > 0 ? { mediaIds: uploadedMedia.map((m) => m.id) } : {}),
        ...(selectedAlbumId ? { albumId: selectedAlbumId } : {}),
        ...(pollPayload ? { poll: pollPayload } : {}),
      });
      if (created && typeof created.id === 'string' && typeof created.content === 'string') {
        setPosts((current) => [created, ...current.filter((p) => p.id !== created.id)]);
      } else {
        throw new Error('offline-fallback');
      }
      setDraft('');
      setMentionedUserIds([]);
      setMentionCandidates([]);
      setUploadedMedia([]);
      setSelectedAlbumId(null);
      setAttachment(null);
      setPollOpen(false);
      setPollQuestion('');
      setPollOptions(['', '']);
      setPollAllowMultiple(false);
      refreshHashtags();
      toast.success('Đã đăng bài viết lên bảng tin');
    } catch (err) {
      if (!isDemoMode || (err instanceof ApiError && (err.status === 401 || err.status === 403))) {
        toast.error(errText(err));
      } else {
        const local: FeedPost = {
          id: `local-${Date.now()}`,
          authorId: me.id,
          author: me.name || 'Thành viên',
          meta: `${formatRole(me.role)} · Vừa xong · ${audience}`,
          body: content,
          hashtags: extractClientHashtags(content),
          category,
          visibility: activeVisibility.id,
          departmentId: me.departmentId,
          pinned: false,
          attachmentName: attachment ? `${attachment.name} (${attachment.sizeLabel})` : undefined,
          likes: 0,
          comments: 0,
          liked: false,
          myReaction: null,
          reactionCounts: {},
          commentItems: [],
          media: uploadedMedia,
          createdAtMs: Date.now(),
          real: true,
        };
        setLocalPosts((current) => [local, ...current]);
        setDraft('');
        setMentionedUserIds([]);
        setMentionCandidates([]);
        setUploadedMedia([]);
        setSelectedAlbumId(null);
        setAttachment(null);
        setTab('feed');
        toast.success('Đã đăng bài viết lên bảng tin');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).slice(0, 10);
    setUploadingMedia(true);
    try {
      for (const file of files) {
        try {
          const uploaded = await uploadSocialMediaFile(file, { albumId: selectedAlbumId });
          setUploadedMedia((current) => [...current, uploaded]);
        } catch (err) {
          if (isDemoMode) {
            setAttachment({ name: file.name, sizeLabel: formatFileSize(file.size) });
          } else {
            toast.error(err instanceof Error ? err.message : 'Không tải được tệp lên');
          }
        }
      }
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleCreateAlbum(event: React.FormEvent) {
    event.preventDefault();
    const title = newAlbumTitle.trim();
    if (!title || creatingAlbum) return;
    setCreatingAlbum(true);
    try {
      const created = await createSocialAlbum({ title });
      setAlbums((current) => [created, ...current]);
      setNewAlbumTitle('');
      toast.success('Đã tạo album ảnh mới');
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setCreatingAlbum(false);
    }
  }

  async function handleCreateGroup(event: React.FormEvent) {
    event.preventDefault();
    const name = newGroupName.trim();
    if (!name || creatingGroup) return;
    setCreatingGroup(true);
    try {
      const created = await createSocialGroup({
        name,
        description: newGroupDesc.trim() || undefined,
        privacy: newGroupPrivacy,
      });
      setGroups((current) => [created, ...current]);
      setNewGroupName('');
      setNewGroupDesc('');
      toast.success('Đã tạo nhóm nội bộ mới');
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setCreatingGroup(false);
    }
  }

  function applyOptimisticReaction(post: FeedPost, nextReaction: SocialReactionType | null) {
    const nextCounts: Partial<Record<SocialReactionType, number>> = { ...post.reactionCounts };
    if (post.myReaction) {
      const prevCount = nextCounts[post.myReaction] ?? 0;
      if (prevCount <= 1) delete nextCounts[post.myReaction];
      else nextCounts[post.myReaction] = prevCount - 1;
    }
    if (nextReaction) {
      nextCounts[nextReaction] = (nextCounts[nextReaction] ?? 0) + 1;
    }
    const delta = (nextReaction ? 1 : 0) - (post.myReaction ? 1 : 0);
    return {
      liked: nextReaction !== null,
      likes: Math.max(0, post.likes + delta),
      myReaction: nextReaction,
      reactionCounts: nextCounts,
    };
  }

  async function handleLike(post: FeedPost) {
    const nextReaction: SocialReactionType | null = post.myReaction ? null : 'LIKE';
    setLikeOverrides((current) => ({
      ...current,
      [post.id]: applyOptimisticReaction(post, nextReaction),
    }));
    if (post.real) {
      try {
        const result = await toggleSocialLike(post.id);
        if (result?.post?.id) {
          setPosts((current) => current.map((p) => (p.id === post.id ? result.post : p)));
          setLikeOverrides((current) => {
            const copy = { ...current };
            delete copy[post.id];
            return copy;
          });
        }
      } catch (err) {
        setLikeOverrides((current) => ({
          ...current,
          [post.id]: {
            liked: post.liked,
            likes: post.likes,
            myReaction: post.myReaction,
            reactionCounts: post.reactionCounts,
          },
        }));
        toast.error(errText(err));
      }
    }
  }

  async function handleReact(post: FeedPost, type: SocialReactionType) {
    const nextReaction: SocialReactionType | null = post.myReaction === type ? null : type;
    setLikeOverrides((current) => ({
      ...current,
      [post.id]: applyOptimisticReaction(post, nextReaction),
    }));
    if (post.real) {
      try {
        const result = await reactSocialPost(post.id, type);
        if (result?.post?.id) {
          setPosts((current) => current.map((p) => (p.id === post.id ? result.post : p)));
          setLikeOverrides((current) => {
            const copy = { ...current };
            delete copy[post.id];
            return copy;
          });
        }
      } catch (err) {
        setLikeOverrides((current) => ({
          ...current,
          [post.id]: {
            liked: post.liked,
            likes: post.likes,
            myReaction: post.myReaction,
            reactionCounts: post.reactionCounts,
          },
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
      setPosts((current) => current.filter((item) => item.id !== post.id));
      setConfirmDeletePost(null);
      refreshHashtags();
      toast.success('Đã chuyển bài viết vào Thùng rác (lưu 30 ngày)');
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
      setPosts((current) => current.filter((item) => item.id !== post.id));
      setConfirmDeletePost(null);
      refreshHashtags();
      toast.success('Đã chuyển bài viết vào Thùng rác (lưu 30 ngày)');
    } finally {
      setDeletingPost(false);
    }
  }

  async function handleRestorePost(post: SocialPostItem) {
    try {
      const restored = await restoreSocialPost(post.id);
      setTrashPosts((current) => current.filter((item) => item.id !== post.id));
      setDeletedIds((current) => {
        const next = new Set(current);
        next.delete(post.id);
        return next;
      });
      if (restored?.id) {
        setPosts((current) => [restored, ...current.filter((item) => item.id !== restored.id)]);
      }
      refreshHashtags();
      toast.success('Đã khôi phục bài viết về bảng tin');
    } catch (err) {
      toast.error(errText(err));
    }
  }

  async function handlePermanentDelete(post: SocialPostItem) {
    try {
      await deleteSocialPost(post.id, true);
      setTrashPosts((current) => current.filter((item) => item.id !== post.id));
      setPosts((current) => current.filter((item) => item.id !== post.id));
      refreshHashtags();
      toast.success('Đã xóa vĩnh viễn bài viết');
    } catch (err) {
      toast.error(errText(err));
    }
  }

  function handleSelectHashtag(tag: string) {
    const normalized = tag.replace(/^#+/, '').trim().toLowerCase();
    setHashtagFilter((current) => (current === normalized ? null : normalized));
    setTab('feed');
  }

  function handlePickMention(candidate: SocialMentionCandidate) {
    const mentionTag = `@${candidate.name.replace(/\s+/g, '_')}`;
    setDraft((current) =>
      current.replace(/((?:^|\s))@[A-Za-z0-9_.\u00C0-\u024F\u1E00-\u1EFF-]{1,30}$/, `$1${mentionTag} `),
    );
    setMentionedUserIds((current) => (current.includes(candidate.id) ? current : [...current, candidate.id]));
    setMentionCandidates([]);
    composerRef.current?.focus();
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
    const replyTarget = replyTargets[post.id] ?? null;

    const newComment: FeedComment = {
      id: `cmt-${Date.now()}`,
      parentId: replyTarget?.id ?? null,
      author: me.name || 'Minh Khôi',
      time: 'Vừa xong',
      content: text,
    };
    setExtraComments((current) => ({
      ...current,
      [post.id]: [...(current[post.id] ?? []), newComment],
    }));
    setCommentDrafts((current) => ({ ...current, [post.id]: '' }));
    setReplyTargets((current) => {
      if (!current[post.id]) return current;
      const copy = { ...current };
      delete copy[post.id];
      return copy;
    });

    if (post.real) {
      try {
        const res = await addSocialComment(post.id, text, {
          parentId: replyTarget?.id ?? null,
        });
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
        if (replyTarget) {
          setReplyTargets((current) => ({ ...current, [post.id]: replyTarget }));
        }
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

  const highlightedNotices = React.useMemo(
    () =>
      baseFeed
        .filter((post) => !hiddenIds.has(post.id) && (post.pinned || post.category === 'ANNOUNCEMENT'))
        .toSorted(
          (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.createdAtMs - a.createdAtMs,
        )
        .slice(0, 4),
    [baseFeed, hiddenIds],
  );

  function handleSelectNotice(post: FeedPost) {
    if (activeNoticeId === post.id) {
      setActiveNoticeId(null);
      return;
    }
    setActiveNoticeId(post.id);
    setAuthorFilter(null);
    setHashtagFilter(null);
    navigateSection('feed', 'all');
    if (typeof document !== 'undefined') {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.setTimeout(() => {
        document.getElementById(post.id)?.scrollIntoView?.({
          behavior: reduced ? 'auto' : 'smooth',
          block: 'center',
        });
      }, 40);
    }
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
  const isAnnouncementView = tab === 'feed' && channel === 'ANNOUNCEMENT';
  const isGroupsView = tab === 'groups';
  const isEventsView = tab === 'events';
  const isSavedView = tab === 'saved';
  const isFocusedSubView = isGroupsView || isEventsView || isSavedView;

  const visibleGroups = React.useMemo(
    () =>
      groupFilter === 'mine'
        ? groups.filter((grp) => grp.myStatus === 'ACTIVE' || grp.myStatus === 'PENDING')
        : groups,
    [groups, groupFilter],
  );

  const pageMeta = isGroupsView
    ? {
        title: 'Nhóm & chủ đề',
        subtitle: 'Kết nối theo phòng ban, dự án và sở thích.',
      }
    : isEventsView
      ? {
          title: 'Sự kiện nội bộ',
          subtitle: 'Theo dõi lịch họp, sự kiện và hoạt động nội bộ.',
        }
      : isSavedView
        ? {
            title: 'Bài viết đã lưu',
            subtitle: 'Truy cập nhanh nội dung bạn muốn xem lại.',
          }
        : isAnnouncementView
          ? {
              title: 'Thông báo chung',
              subtitle: 'Các thông báo chính thức và cập nhật vận hành toàn công ty.',
            }
          : {
              title: `Bảng tin · ${activeChannelLabel}`,
              subtitle: 'Chia sẻ thông tin, điều phối vận hành và kết nối nội bộ.',
            };

  return (
    <div {...stylex.props(qsocialStyles.page)}>
      <PageHeader
        title={pageMeta.title}
        subtitle={pageMeta.subtitle}
        actions={
          <div {...stylex.props(qsocialStyles.profileActions)}>
            <Button
              as={NextLink}
              href={`/social/profile/${encodeURIComponent(me.id)}`}
              variant="secondary"
              label="Trang cá nhân"
              icon={<User size={16} strokeWidth={1.5} aria-hidden="true" />}
            />
            {isGroupsView ? (
              <Button
                variant="primary"
                label="Tạo nhóm"
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => groupNameInputRef.current?.focus()}
              />
            ) : isEventsView ? (
              <Button
                variant="primary"
                label="Tạo sự kiện"
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => setEventCreateOpen(true)}
              />
            ) : isSavedView ? null : (
              <Button
                variant="primary"
                label={isAnnouncementView ? 'Tạo thông báo' : 'Tạo bài viết'}
                icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={focusComposer}
              />
            )}
          </div>
        }
      />

      <div {...stylex.props(qsocialStyles.grid)}>
        <section
          aria-label={isFocusedSubView ? pageMeta.title : 'Bảng tin'}
          {...stylex.props(qsocialStyles.feed)}
        >
          {/* Composer Card (shown on Feed / Announcements, hidden on dedicated Groups/Events/Saved views) */}
          {!isFocusedSubView && !composerOpen ? (
            <Card padding={4} xstyle={qsocialStyles.composerCard}>
              <div style={{ display: 'grid', gap: 12 }}>
                <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                  {isAnnouncementView ? 'Đăng thông báo chung' : 'Tạo bài viết'}
                </Heading>
                <div className="qsocial-fb-composer-bar">
                  <Avatar name={me.name || 'Q'} src={me.avatarUrl ?? undefined} size="md" tooltip={false} />
                  <button
                    type="button"
                    className="qsocial-fb-composer-pill"
                    onClick={focusComposer}
                  >
                    {`${(me.name || 'Bạn').split(' ').slice(-1)[0]} ơi, bạn đang nghĩ gì thế?`}
                  </button>
                </div>
                <div {...stylex.props(qsocialStyles.composerFoot)} style={{ marginTop: 0 }}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    label="Ảnh"
                    icon={<ImageIcon size={15} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => {
                      setComposerOpen(true);
                      setTimeout(() => fileInputRef.current?.click(), 50);
                    }}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    label="Khảo sát"
                    icon={<BarChart3 size={15} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => {
                      setComposerOpen(true);
                      setPollOpen(true);
                    }}
                  />
                  <div {...stylex.props(qsocialStyles.composerSubmitWrap)}>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      label="Đăng bài"
                      icon={<Send size={15} strokeWidth={1.6} aria-hidden="true" />}
                      onClick={focusComposer}
                    />
                  </div>
                </div>
              </div>
            </Card>
          ) : null}

          {!isFocusedSubView && composerOpen ? (
            <Card padding={5} xstyle={qsocialStyles.composerCard}>
              <form onSubmit={handlePublish}>
                <div {...stylex.props(qsocialStyles.composerRow)}>
                  <Avatar name={me.name || 'Q'} src={me.avatarUrl ?? undefined} size={32} tooltip={false} />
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
                    {mentionCandidates.length > 0 ? (
                      <ul aria-label="Gợi ý nhắc tên" {...stylex.props(qsocialStyles.mentionList)}>
                        {mentionCandidates.map((candidate) => (
                          <li key={candidate.id}>
                            <button
                              type="button"
                              {...stylex.props(qsocialStyles.mentionBtn)}
                              onClick={() => handlePickMention(candidate)}
                            >
                              <Avatar name={candidate.name} src={candidate.avatarUrl ?? undefined} size="sm" tooltip={false} />
                              <span>{candidate.name}</span>
                              {candidate.departmentName ? (
                                <Text as="span" size="sm" color="secondary">
                                  · {candidate.departmentName}
                                </Text>
                              ) : null}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </div>

                {uploadedMedia.length > 0 ? (
                  <div {...stylex.props(qsocialStyles.composerMediaGrid)}>
                    {uploadedMedia.map((item) => (
                      <div key={item.id} {...stylex.props(qsocialStyles.composerMediaChip)}>
                        {item.kind === 'IMAGE' ? (
                          <img src={item.url} alt={item.fileName} {...stylex.props(qsocialStyles.composerThumb)} />
                        ) : (
                          <Paperclip size={16} strokeWidth={1.5} aria-hidden="true" />
                        )}
                        <Text as="span" size="sm" color="secondary" xstyle={qsocialStyles.attachName}>
                          {item.fileName}
                        </Text>
                        <IconButton
                          variant="ghost"
                          size="sm"
                          label={`Gỡ ${item.fileName}`}
                          icon={<X size={14} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={() =>
                            setUploadedMedia((current) => current.filter((m) => m.id !== item.id))
                          }
                        />
                      </div>
                    ))}
                  </div>
                ) : null}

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
                  multiple
                  hidden
                  accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                  onChange={(event) => {
                    void handleFilesSelected(event.target.files);
                    event.target.value = '';
                  }}
                />

                {pollOpen ? (
                  <div className="qsocial-poll-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text as="span" size="sm" weight="semibold">
                        Khảo sát nhanh kèm bài viết
                      </Text>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        label="Gỡ khảo sát"
                        onClick={() => {
                          setPollOpen(false);
                          setPollQuestion('');
                          setPollOptions(['', '']);
                        }}
                      />
                    </div>
                    <TextInput
                      type="text"
                      size="sm"
                      width="100%"
                      label="Câu hỏi khảo sát"
                      isLabelHidden
                      placeholder="Nhập câu hỏi bình chọn..."
                      value={pollQuestion}
                      onChange={setPollQuestion}
                    />
                    {pollOptions.map((opt, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: 6 }}>
                        <TextInput
                          type="text"
                          size="sm"
                          width="100%"
                          label={`Phương án ${idx + 1}`}
                          isLabelHidden
                          placeholder={`Phương án ${idx + 1}`}
                          value={opt}
                          onChange={(val) =>
                            setPollOptions((cur) => cur.map((item, i) => (i === idx ? val : item)))
                          }
                        />
                        {pollOptions.length > 2 ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            label="Xóa"
                            onClick={() =>
                              setPollOptions((cur) => cur.filter((_, i) => i !== idx))
                            }
                          />
                        ) : null}
                      </div>
                    ))}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {pollOptions.length < 6 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          label="Thêm phương án"
                          icon={<Plus size={14} />}
                          onClick={() => setPollOptions((cur) => [...cur, ''])}
                        />
                      ) : (
                        <span />
                      )}
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.875rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={pollAllowMultiple}
                          onChange={(e) => setPollAllowMultiple(e.target.checked)}
                        />
                        <span>Cho phép chọn nhiều phương án</span>
                      </label>
                    </div>
                  </div>
                ) : null}

                <div {...stylex.props(qsocialStyles.composerFoot)}>
                  <Button
                    variant="ghost"
                    size="sm"
                    label={uploadingMedia ? 'Đang tải tệp' : 'Ảnh / Video / Tệp'}
                    isDisabled={uploadingMedia}
                    icon={<ImageIcon size={16} strokeWidth={1.5} aria-hidden="true" />}
                    onClick={() => fileInputRef.current?.click()}
                  />
                  <Button
                    type="button"
                    variant={pollOpen ? 'secondary' : 'ghost'}
                    size="sm"
                    label="Khảo sát"
                    icon={<BarChart3 size={16} strokeWidth={1.5} aria-hidden="true" />}
                    onClick={() => setPollOpen((v) => !v)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    label={audience}
                    aria-label={`Quyền riêng tư: ${audience}`}
                    icon={
                      activeVisibility.id === 'PRIVATE' ? (
                        <Lock size={16} strokeWidth={1.5} aria-hidden="true" />
                      ) : activeVisibility.id === 'FRIENDS' ? (
                        <Users size={16} strokeWidth={1.5} aria-hidden="true" />
                      ) : activeVisibility.id === 'DEPARTMENT' ? (
                        <Building2 size={16} strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <Globe size={16} strokeWidth={1.5} aria-hidden="true" />
                      )
                    }
                    onClick={() => setAudienceIdx((idx) => (idx + 1) % SOCIAL_VISIBILITIES.length)}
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

          {!isFocusedSubView && !isAnnouncementView ? <StoriesBar me={me} /> : null}

          {!isFocusedSubView ? (
            <Card padding={0} xstyle={qsocialStyles.sectionCard}>
              <div {...stylex.props(qsocialStyles.sectionCardHead)}>
                <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                  {isAnnouncementView ? 'Danh sách thông báo' : 'Bài viết'}
                </Heading>
                <Button
                  variant="secondary"
                  size="sm"
                  label={sortBy === 'newest' ? 'Mới nhất' : 'Phổ biến nhất'}
                  endContent={<ChevronDown size={15} strokeWidth={1.6} aria-hidden="true" />}
                  xstyle={qsocialStyles.sortBtn}
                  onClick={() => setSortBy((s) => (s === 'newest' ? 'popular' : 'newest'))}
                />
              </div>
              {!isAnnouncementView ? (
                <div {...stylex.props(qsocialStyles.sectionCardTabsBar)}>
                  <TabList
                    value={tab}
                    onChange={(nextTab) => navigateSection(nextTab as SocialTabId)}
                    size="sm"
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
                </div>
              ) : null}

              {tab !== 'friends' && tab !== 'albums' && tab !== 'trash' && !feedError && visible.length === 0 ? (
                <div {...stylex.props(qsocialStyles.sectionCardBody)}>
                  <EmptyState
                    inline
                    icon={<Newspaper size={20} strokeWidth={1.6} aria-hidden="true" />}
                    title={
                      isAnnouncementView
                        ? 'Chưa có thông báo chung nào'
                        : 'Chưa có bài viết phù hợp'
                    }
                    description={
                      isAnnouncementView
                        ? 'Thông báo chính thức từ ban điều hành và các phòng ban sẽ hiển thị tại đây.'
                        : 'Hãy viết bài mới để chia sẻ với mọi người hoặc xem tất cả bài viết.'
                    }
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        label={isAnnouncementView ? 'Tạo thông báo' : 'Xem tất cả bài viết'}
                        onClick={() => {
                          if (isAnnouncementView) {
                            focusComposer();
                          } else {
                            navigateSection('feed', 'all');
                            setAuthorFilter(null);
                            setHashtagFilter(null);
                            setActiveNoticeId(null);
                          }
                        }}
                      />
                    }
                  />
                </div>
              ) : null}
            </Card>
          ) : null}

          <div
            id={feedPanelId}
            role="tabpanel"
            aria-labelledby={!isFocusedSubView && !isAnnouncementView ? `${tabIdPrefix}-${tab}` : undefined}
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

            {hashtagFilter ? (
              <div {...stylex.props(qsocialStyles.filterBar)}>
                <Text as="span" size="sm" color="secondary">
                  Đang lọc theo chủ đề{' '}
                  <Text as="span" weight="semibold" color="primary">
                    #{hashtagFilter}
                  </Text>
                </Text>
                <Button
                  variant="secondary"
                  size="sm"
                  label="Bỏ lọc chủ đề"
                  icon={<X size={16} strokeWidth={1.5} aria-hidden="true" />}
                  onClick={() => setHashtagFilter(null)}
                />
              </div>
            ) : null}

            {tab === 'events' ? (
              <EventsPanel
                me={me}
                createOpen={eventCreateOpen}
                onCreateOpenChange={setEventCreateOpen}
              />
            ) : tab === 'groups' ? (
              <div {...stylex.props(qsocialStyles.feedPanel)}>
                <Card padding={0} xstyle={qsocialStyles.sectionCard}>
                  <div {...stylex.props(qsocialStyles.sectionCardHead)}>
                    <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                      Tạo nhóm mới
                    </Heading>
                  </div>
                  <form
                    onSubmit={(e) => void handleCreateGroup(e)}
                    {...stylex.props(qsocialStyles.sectionCardBody)}
                  >
                    <TextInput
                      ref={groupNameInputRef}
                      type="text"
                      size="md"
                      width="100%"
                      label="Tên nhóm"
                      placeholder="Nhập tên nhóm (phòng ban, dự án, sở thích)"
                      value={newGroupName}
                      onChange={setNewGroupName}
                    />
                    <TextInput
                      type="text"
                      size="md"
                      width="100%"
                      label="Mô tả (tùy chọn)"
                      placeholder="Mô tả mục tiêu hoặc phạm vi trao đổi"
                      value={newGroupDesc}
                      onChange={setNewGroupDesc}
                    />
                    <div {...stylex.props(qsocialStyles.groupFormFooter)}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        label={newGroupPrivacy === 'PRIVATE' ? 'Nhóm riêng tư' : 'Nhóm công khai'}
                        icon={
                          newGroupPrivacy === 'PRIVATE' ? (
                            <Lock size={15} strokeWidth={1.6} aria-hidden="true" />
                          ) : (
                            <Globe size={15} strokeWidth={1.6} aria-hidden="true" />
                          )
                        }
                        onClick={() =>
                          setNewGroupPrivacy((cur) => (cur === 'PUBLIC' ? 'PRIVATE' : 'PUBLIC'))
                        }
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        isLoading={creatingGroup}
                        isDisabled={!newGroupName.trim() || creatingGroup}
                        icon={<Plus size={15} strokeWidth={1.6} aria-hidden="true" />}
                        label="Tạo nhóm"
                      />
                    </div>
                  </form>
                </Card>

                <Card padding={0} xstyle={qsocialStyles.sectionCard}>
                  <div {...stylex.props(qsocialStyles.sectionCardHead)}>
                    <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                      Nhóm nội bộ
                    </Heading>
                    <Badge variant="neutral" label={`${visibleGroups.length}`} />
                  </div>
                  <div {...stylex.props(qsocialStyles.sectionCardTabsBar)}>
                    <TabList
                      value={groupFilter}
                      onChange={(val) => setGroupFilter(val as 'all' | 'mine')}
                      size="sm"
                      role="tablist"
                      aria-label="Lọc nhóm nội bộ"
                    >
                      <Tab
                        id={`${groupTabIdPrefix}-all`}
                        value="all"
                        label="Tất cả nhóm"
                        panelId={groupPanelId}
                      />
                      <Tab
                        id={`${groupTabIdPrefix}-mine`}
                        value="mine"
                        label="Nhóm của tôi"
                        panelId={groupPanelId}
                      />
                    </TabList>
                  </div>

                  <div id={groupPanelId} role="tabpanel" aria-labelledby={`${groupTabIdPrefix}-${groupFilter}`}>
                    {visibleGroups.length === 0 ? (
                      <div {...stylex.props(qsocialStyles.sectionCardBody)}>
                        <EmptyState
                          inline
                          icon={<Hash size={20} strokeWidth={1.6} aria-hidden="true" />}
                          title={
                            groupFilter === 'mine'
                              ? 'Bạn chưa tham gia nhóm nào'
                              : 'Chưa có nhóm nội bộ'
                          }
                          description="Tạo nhóm công khai hoặc riêng tư để bắt đầu cộng tác."
                          action={
                            <Button
                              variant="primary"
                              size="sm"
                              label="Tạo nhóm"
                              icon={<Plus size={15} strokeWidth={1.6} aria-hidden="true" />}
                              onClick={() => groupNameInputRef.current?.focus()}
                            />
                          }
                        />
                      </div>
                    ) : (
                      visibleGroups.map((grp, idx) => (
                        <div
                          key={grp.id}
                          {...stylex.props(
                            qsocialStyles.listRowItem,
                            idx === visibleGroups.length - 1 && qsocialStyles.listRowItemLast,
                          )}
                        >
                          <div {...stylex.props(qsocialStyles.profileHeaderRow)}>
                            <div {...stylex.props(qsocialStyles.postAuthorMeta)}>
                              <NextLink
                                href={`/social/groups/${encodeURIComponent(grp.id)}`}
                                {...stylex.props(qsocialStyles.authorLink)}
                              >
                                {grp.name}
                              </NextLink>
                              <div {...stylex.props(qsocialStyles.profileBadges)}>
                                <Badge
                                  label={grp.privacy === 'PRIVATE' ? 'Riêng tư' : 'Công khai'}
                                  variant={grp.privacy === 'PRIVATE' ? 'warning' : 'neutral'}
                                />
                                <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                                  {grp.memberCount} thành viên · {grp.postCount} bài viết
                                </Text>
                              </div>
                              {grp.description ? (
                                <Text as="p" size="sm" color="secondary">
                                  {grp.description}
                                </Text>
                              ) : null}
                            </div>

                            <div {...stylex.props(qsocialStyles.profileActions)}>
                              {grp.myStatus === 'NONE' ? (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  label={grp.privacy === 'PRIVATE' ? 'Xin tham gia' : 'Tham gia'}
                                  onClick={() => {
                                    void joinSocialGroup(grp.id).then((res) => {
                                      refreshGroups();
                                      loadFeed();
                                      toast.success(
                                        res.status === 'ACTIVE'
                                          ? `Đã tham gia nhóm ${grp.name}`
                                          : 'Đã gửi yêu cầu tham gia nhóm riêng tư',
                                      );
                                    });
                                  }}
                                />
                              ) : grp.myStatus === 'PENDING' ? (
                                <Badge label="Chờ duyệt" variant="neutral" />
                              ) : null}
                              <Button
                                as={NextLink}
                                href={`/social/groups/${encodeURIComponent(grp.id)}`}
                                variant="ghost"
                                size="sm"
                                label="Mở nhóm"
                              />
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </Card>
              </div>
            ) : tab === 'friends' ? (
              <div {...stylex.props(qsocialStyles.feedPanel)}>
                {friendsSummary.incomingRequests.length > 0 ? (
                  <Card padding={4} xstyle={qsocialStyles.postCard}>
                    <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                      Lời mời kết bạn ({friendsSummary.incomingRequests.length})
                    </Heading>
                    {friendsSummary.incomingRequests.map((req) => (
                      <div key={req.friendshipId} {...stylex.props(qsocialStyles.friendRow)}>
                        <div {...stylex.props(qsocialStyles.profileIdentity)}>
                          <Avatar name={req.user.name} src={req.user.avatarUrl ?? undefined} size={32} tooltip={false} />
                          <div {...stylex.props(qsocialStyles.postAuthorMeta)}>
                            <NextLink
                              href={`/social/profile/${encodeURIComponent(req.user.id)}`}
                              {...stylex.props(qsocialStyles.authorLink)}
                            >
                              {req.user.name}
                            </NextLink>
                            {req.user.departmentName ? (
                              <Text as="span" size="sm" color="secondary">
                                {req.user.departmentName}
                              </Text>
                            ) : null}
                          </div>
                        </div>
                        <div {...stylex.props(qsocialStyles.profileActions)}>
                          <Button
                            variant="primary"
                            size="sm"
                            label="Chấp nhận"
                            icon={<Check size={14} strokeWidth={1.6} aria-hidden="true" />}
                            onClick={() => {
                              void respondSocialFriendRequest(req.friendshipId, 'ACCEPT').then(() => {
                                refreshFriends();
                                toast.success(`Đã kết bạn với ${req.user.name}`);
                              });
                            }}
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            label="Từ chối"
                            icon={<X size={14} strokeWidth={1.6} aria-hidden="true" />}
                            onClick={() => {
                              void respondSocialFriendRequest(req.friendshipId, 'DECLINE').then(() => {
                                refreshFriends();
                                toast.info('Đã từ chối lời mời kết bạn');
                              });
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </Card>
                ) : null}

                {friendsSummary.friends.length === 0 ? (
                  <EmptyState title="Chưa có bạn bè nội bộ nào. Bấm vào tên đồng nghiệp trên bảng tin để xem trang cá nhân và gửi lời mời kết bạn." />
                ) : (
                  <Card padding={4} xstyle={qsocialStyles.postCard}>
                    <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                      Danh sách bạn bè ({friendsSummary.friends.length})
                    </Heading>
                    {friendsSummary.friends.map((friend) => (
                      <div key={friend.id} {...stylex.props(qsocialStyles.friendRow)}>
                        <div {...stylex.props(qsocialStyles.profileIdentity)}>
                          <Avatar name={friend.name} src={friend.avatarUrl ?? undefined} size={32} tooltip={false} />
                          <div {...stylex.props(qsocialStyles.postAuthorMeta)}>
                            <NextLink
                              href={`/social/profile/${encodeURIComponent(friend.id)}`}
                              {...stylex.props(qsocialStyles.authorLink)}
                            >
                              {friend.name}
                            </NextLink>
                            {friend.departmentName ? (
                              <Text as="span" size="sm" color="secondary">
                                {friend.departmentName}
                              </Text>
                            ) : null}
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          label="Hủy kết bạn"
                          icon={<UserMinus size={14} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={() => {
                            void removeSocialFriend(friend.id).then(() => {
                              refreshFriends();
                              toast.info(`Đã hủy kết bạn với ${friend.name}`);
                            });
                          }}
                        />
                      </div>
                    ))}
                  </Card>
                )}
              </div>
            ) : tab === 'albums' ? (
              <div {...stylex.props(qsocialStyles.feedPanel)}>
                <Card padding={4} xstyle={qsocialStyles.postCard}>
                  <form onSubmit={(e) => void handleCreateAlbum(e)} {...stylex.props(qsocialStyles.albumCreateForm)}>
                    <TextInput
                      type="text"
                      size="md"
                      width="100%"
                      label="Tên album ảnh mới"
                      isLabelHidden
                      placeholder="Nhập tên album ảnh mới"
                      value={newAlbumTitle}
                      containerXstyle={qsocialStyles.commentInputWrap}
                      onChange={setNewAlbumTitle}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      label={creatingAlbum ? 'Đang tạo' : 'Tạo album'}
                      isDisabled={!newAlbumTitle.trim() || creatingAlbum}
                    />
                  </form>
                </Card>

                {albums.length === 0 ? (
                  <EmptyState title="Chưa có album ảnh nào. Tạo album mới để gom nhóm hình ảnh hoạt động nội bộ." />
                ) : (
                  <div {...stylex.props(qsocialStyles.albumGrid)}>
                    {albums.map((album) => (
                      <Card key={album.id} padding={0} xstyle={qsocialStyles.albumCard}>
                        <button
                          type="button"
                          {...stylex.props(qsocialStyles.albumCoverBtn)}
                          onClick={() => {
                            if (album.media.length > 0) {
                              setLightboxState({ items: album.media, index: 0 });
                            } else {
                              setSelectedAlbumId(album.id);
                              setComposerOpen(true);
                              setTab('feed');
                              toast.info(`Đang chọn album "${album.title}" cho bài viết mới`);
                            }
                          }}
                        >
                          {album.coverUrl ? (
                            <img
                              src={album.coverUrl}
                              alt={album.title}
                              loading="lazy"
                              {...stylex.props(qsocialStyles.albumCoverImg)}
                            />
                          ) : (
                            <div {...stylex.props(qsocialStyles.albumPlaceholder)}>
                              <ImageIcon size={28} strokeWidth={1.5} aria-hidden="true" />
                            </div>
                          )}
                          <div {...stylex.props(qsocialStyles.albumMeta)}>
                            <Text as="span" size="base" weight="semibold" color="primary">
                              {album.title}
                            </Text>
                            <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                              {album.ownerName} · {album.mediaCount} ảnh/video
                            </Text>
                          </div>
                        </button>
                      </Card>
                    ))}
                  </div>
                )}
              </div>
            ) : tab === 'trash' ? (
              trashPosts.length === 0 ? (
                <EmptyState
                  title="Thùng rác hiện đang trống. Bài viết bạn xóa sẽ được lưu tạm tại đây trong 30 ngày."
                />
              ) : (
                trashPosts.map((trashed) => (
                  <article key={trashed.id} id={trashed.id} {...stylex.props(qsocialStyles.postArticle)}>
                    <Card padding={5} xstyle={qsocialStyles.postCard}>
                      <div {...stylex.props(qsocialStyles.postHead)}>
                        <Avatar name={trashed.authorName} size={32} tooltip={false} />
                        <div {...stylex.props(qsocialStyles.postAuthorMeta)}>
                          <Text as="span" size="base" weight="medium" color="primary">
                            {trashed.authorName}
                          </Text>
                          <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                            {trashed.purgeAt
                              ? `Tự động xóa vĩnh viễn sau ${new Date(trashed.purgeAt).toLocaleDateString('vi-VN')}`
                              : 'Lưu tạm trong Thùng rác 30 ngày'}
                          </Text>
                        </div>
                      </div>
                      <Text as="p" size="base" color="primary" xstyle={qsocialStyles.postBodyPlain}>
                        {trashed.content}
                      </Text>
                      <div {...stylex.props(qsocialStyles.trashActions)}>
                        <Button
                          variant="secondary"
                          size="sm"
                          label="Khôi phục"
                          icon={<RotateCcw size={15} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={() => void handleRestorePost(trashed)}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          label="Xóa vĩnh viễn"
                          icon={<Trash2 size={15} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={() => void handlePermanentDelete(trashed)}
                        />
                      </div>
                    </Card>
                  </article>
                ))
              )
            ) : feedError ? (
              <ErrorState
                title="Không tải được bảng tin"
                description="Không kết nối được máy chủ. Dữ liệu chưa được tải."
                onRetry={loadFeed}
              />
            ) : isSavedView ? (
              <div {...stylex.props(qsocialStyles.feedPanel)}>
                <Card padding={0} xstyle={qsocialStyles.sectionCard}>
                  <div {...stylex.props(qsocialStyles.sectionCardHead)}>
                    <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                      Nội dung đã lưu
                    </Heading>
                    <Badge variant="neutral" label={`${visible.length}`} />
                  </div>
                  <div {...stylex.props(qsocialStyles.savedToolbar)}>
                    <div {...stylex.props(qsocialStyles.savedSearchWrap)}>
                      <TextInput
                        type="search"
                        label="Tìm bài viết đã lưu"
                        isLabelHidden
                        size="sm"
                        width="100%"
                        hasClear
                        startIcon={<Search size={15} strokeWidth={1.6} aria-hidden="true" />}
                        value={savedSearch}
                        onChange={setSavedSearch}
                        placeholder="Tìm bài viết đã lưu"
                      />
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      label={sortBy === 'newest' ? 'Mới nhất' : 'Phổ biến nhất'}
                      endContent={<ChevronDown size={15} strokeWidth={1.6} aria-hidden="true" />}
                      xstyle={qsocialStyles.sortBtn}
                      onClick={() => setSortBy((s) => (s === 'newest' ? 'popular' : 'newest'))}
                    />
                  </div>
                  {visible.length === 0 ? (
                    <div {...stylex.props(qsocialStyles.sectionCardBody)}>
                      <EmptyState
                        inline
                        icon={<Bookmark size={20} strokeWidth={1.6} aria-hidden="true" />}
                        title={
                          savedSearch.trim()
                            ? 'Không tìm thấy bài viết đã lưu phù hợp'
                            : 'Chưa có bài viết đã lưu'
                        }
                        description={
                          savedSearch.trim()
                            ? 'Thử đổi từ khóa tìm kiếm hoặc xóa bộ lọc.'
                            : 'Chọn Lưu bài viết từ menu bài viết để dễ dàng quay lại sau.'
                        }
                        action={
                          savedSearch.trim() ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              label="Xóa tìm kiếm"
                              onClick={() => setSavedSearch('')}
                            />
                          ) : (
                            <Button
                              variant="secondary"
                              size="sm"
                              label="Khám phá bảng tin"
                              onClick={() => navigateSection('feed', 'all')}
                            />
                          )
                        }
                      />
                    </div>
                  ) : null}
                </Card>

                {visible.map((post, index) => {
                  const isCommentsOpen = openComments.has(post.id);
                  return (
                    <article key={post.id} id={post.id} {...stylex.props(qsocialStyles.postArticle)}>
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
                        <Text as="p" size="base" color="primary" xstyle={qsocialStyles.postBodyPlain}>
                          <RichPostContent text={post.body} onHashtagClick={handleSelectHashtag} />
                        </Text>
                        {post.media.length > 0 ? (
                          <MediaGallery
                            items={post.media}
                            isLeadPost={index === 0}
                            onOpenLightbox={(items, activeIdx) =>
                              setLightboxState({ items, index: activeIdx })
                            }
                          />
                        ) : null}
                        <div {...stylex.props(qsocialStyles.postFoot)}>
                          <ReactionPicker
                            postId={post.id}
                            count={post.likes}
                            myReaction={post.myReaction}
                            reactionCounts={post.reactionCounts}
                            onQuickToggle={() => void handleLike(post)}
                            onSelectReaction={(type) => void handleReact(post, type)}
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
                              label="Bỏ lưu"
                              icon={<Bookmark size={15} strokeWidth={1.6} aria-hidden="true" />}
                              onClick={() => toggleSave(post.id)}
                            />
                          </div>
                        </div>
                      </Card>
                    </article>
                  );
                })}
              </div>
            ) : visible.length === 0 ? null : (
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
                          <div {...stylex.props(qsocialStyles.profileBadges)}>
                            {post.authorId ? (
                              <NextLink
                                href={`/social/profile/${encodeURIComponent(post.authorId)}`}
                                {...stylex.props(qsocialStyles.authorLink)}
                              >
                                {post.author}
                              </NextLink>
                            ) : (
                              <Text as="span" size="base" weight="medium" color="primary">
                                {post.author}
                              </Text>
                            )}
                            {post.groupId && post.groupName ? (
                              <>
                                <Text as="span" size="sm" color="secondary" aria-hidden="true">
                                  ▸
                                </Text>
                                <NextLink
                                  href={`/social/groups/${encodeURIComponent(post.groupId)}`}
                                  {...stylex.props(qsocialStyles.authorLink)}
                                >
                                  {post.groupName}
                                </NextLink>
                              </>
                            ) : null}
                          </div>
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
                        <RichPostContent text={post.body} onHashtagClick={handleSelectHashtag} />
                      </Text>

                      {post.media.length > 0 ? (
                        <MediaGallery
                          items={post.media}
                          isLeadPost={index === 0}
                          onOpenLightbox={(items, activeIdx) =>
                            setLightboxState({ items, index: activeIdx })
                          }
                        />
                      ) : null}

                      {post.poll ? (
                        <PollCard
                          poll={post.poll}
                          onUpdated={(nextPoll) => {
                            setPosts((current) =>
                              current.map((p) => (p.id === post.id ? { ...p, poll: nextPoll } : p)),
                            );
                          }}
                        />
                      ) : null}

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
                          <ReactionPicker
                            postId={post.id}
                            count={post.likes}
                            myReaction={post.myReaction}
                            reactionCounts={post.reactionCounts}
                            onQuickToggle={() => void handleLike(post)}
                            onSelectReaction={(type) => void handleReact(post, type)}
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
                              {post.commentItems
                                .filter((cmt) => !cmt.parentId)
                                .map((cmt) => {
                                  const replies = post.commentItems.filter((r) => r.parentId === cmt.id);
                                  return (
                                    <li key={cmt.id}>
                                      <div {...stylex.props(qsocialStyles.commentItem)}>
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
                                            <RichPostContent text={cmt.content} onHashtagClick={handleSelectHashtag} />
                                          </Text>
                                          <div {...stylex.props(qsocialStyles.commentActions)}>
                                            <button
                                              type="button"
                                              {...stylex.props(qsocialStyles.replyBtn)}
                                              onClick={() =>
                                                setReplyTargets((current) => ({
                                                  ...current,
                                                  [post.id]: { id: cmt.id, author: cmt.author },
                                                }))
                                              }
                                            >
                                              Trả lời
                                            </button>
                                          </div>
                                        </div>
                                      </div>

                                      {replies.length > 0 ? (
                                        <ul aria-label={`Phản hồi cho ${cmt.author}`} {...stylex.props(qsocialStyles.replyList)}>
                                          {replies.map((reply) => (
                                            <li key={reply.id} {...stylex.props(qsocialStyles.commentItem)}>
                                              <Avatar name={reply.author} size="sm" tooltip={false} />
                                              <div {...stylex.props(qsocialStyles.commentBubble)}>
                                                <div {...stylex.props(qsocialStyles.commentHead)}>
                                                  <Text as="span" size="sm" weight="medium" color="primary">
                                                    {reply.author}
                                                  </Text>
                                                  <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                                                    {reply.time}
                                                  </Text>
                                                </div>
                                                <Text as="p" size="sm" color="secondary" xstyle={qsocialStyles.commentText}>
                                                  <RichPostContent text={reply.content} onHashtagClick={handleSelectHashtag} />
                                                </Text>
                                              </div>
                                            </li>
                                          ))}
                                        </ul>
                                      ) : null}
                                    </li>
                                  );
                                })}
                            </ul>
                          ) : null}

                          {replyTargets[post.id] ? (
                            <div {...stylex.props(qsocialStyles.replyBanner)}>
                              <Text as="span" size="sm" color="secondary">
                                Đang trả lời <Text as="span" weight="semibold" color="primary">{replyTargets[post.id]!.author}</Text>
                              </Text>
                              <IconButton
                                variant="ghost"
                                size="sm"
                                label="Hủy trả lời"
                                icon={<X size={14} strokeWidth={1.6} aria-hidden="true" />}
                                onClick={() =>
                                  setReplyTargets((current) => {
                                    const copy = { ...current };
                                    delete copy[post.id];
                                    return copy;
                                  })
                                }
                              />
                            </div>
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
          <FriendsContactsWidget />

          <Card padding={4} xstyle={qsocialStyles.sideCard}>
            <section>
              <div {...stylex.props(qsocialStyles.sideCardHead)}>
                <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                  Thông báo nổi bật
                </Heading>
                <button
                  type="button"
                  {...stylex.props(qsocialStyles.sideSeeAllBtn)}
                  onClick={() => navigateSection('feed', 'ANNOUNCEMENT')}
                >
                  Xem
                </button>
              </div>
              {highlightedNotices.length === 0 ? (
                <EmptyState
                  inline
                  title="Chưa có thông báo nổi bật"
                  description="Bài viết được ghim hoặc thông báo chung sẽ hiển thị tại đây."
                />
              ) : (
                <ul {...stylex.props(qsocialStyles.sideList)}>
                  {highlightedNotices.map((notice) => {
                    const Icon = notice.pinned ? Pin : Bell;
                    const isSelected = activeNoticeId === notice.id;
                    const previewTitle =
                      notice.title?.trim() ||
                      (notice.body.length > 56 ? `${notice.body.slice(0, 56).trimEnd()}…` : notice.body);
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
                              {previewTitle}
                            </Text>
                            <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                              {notice.author} · {notice.meta}
                            </Text>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </Card>

          <BirthdayWidget meId={me.id} />

          {trendingHashtags.length > 0 ? (
            <Card padding={4} xstyle={qsocialStyles.sideCard}>
              <section>
                <div {...stylex.props(qsocialStyles.sideCardHead)}>
                  <Heading level={2} xstyle={qsocialStyles.panelTitle}>
                    Chủ đề nổi bật
                  </Heading>
                  <Hash size={15} strokeWidth={1.6} aria-hidden="true" />
                </div>
                <div {...stylex.props(qsocialStyles.hashtagCloud)}>
                  {trendingHashtags.map(({ tag, count }) => {
                    const isSelected = hashtagFilter === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={isSelected}
                        {...stylex.props(
                          qsocialStyles.hashtagChip,
                          isSelected && qsocialStyles.hashtagChipActive,
                        )}
                        onClick={() => handleSelectHashtag(tag)}
                      >
                        <span>#{tag}</span>
                        <Text as="span" type="code" size="sm" color="secondary" hasTabularNumbers>
                          {count}
                        </Text>
                      </button>
                    );
                  })}
                </div>
              </section>
            </Card>
          ) : null}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmDeletePost !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDeletePost(null);
        }}
        title="Xóa bài viết"
        description="Bài viết này sẽ được chuyển vào Thùng rác trong 30 ngày. Bạn có thể khôi phục hoặc xóa vĩnh viễn bất cứ lúc nào."
        confirmLabel="Xóa bài viết"
        cancelLabel="Hủy"
        destructive
        loading={deletingPost}
        onConfirm={() => {
          if (confirmDeletePost) void handleDeletePost(confirmDeletePost);
        }}
      />

      {lightboxState ? (
        <MediaLightbox
          items={lightboxState.items}
          activeIndex={lightboxState.index}
          onClose={() => setLightboxState(null)}
          onChangeIndex={(nextIndex) =>
            setLightboxState((current) => (current ? { ...current, index: nextIndex } : null))
          }
        />
      ) : null}
    </div>
  );
}
