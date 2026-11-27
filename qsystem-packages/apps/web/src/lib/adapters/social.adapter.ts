import type {
  Role,
  SocialCategory,
  SocialGroupPrivacy,
  SocialMediaKind,
  SocialPostVisibility,
  SocialReactionType,
} from '@qsystem/contracts';
import { apiFetch, getAccessToken } from '../api/client';

export interface SocialPostMediaItem {
  id: string;
  postId: string | null;
  albumId: string | null;
  kind: SocialMediaKind;
  provider: 'LOCAL' | 'R2' | 'CLOUDFLARE_STREAM';
  url: string;
  thumbnailUrl: string | null;
  streamUid: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sortOrder: number;
  createdAt: string;
}

export interface SocialAlbumItem {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string | null;
  coverUrl: string | null;
  mediaCount: number;
  media: SocialPostMediaItem[];
  createdAt: string;
  updatedAt: string;
}

export interface SocialCommentItem {
  id: string;
  postId: string;
  parentId?: string | null;
  authorId: string;
  authorName: string;
  authorRole: Role;
  content: string;
  mentionedUserIds?: string[];
  createdAt: string;
}

export interface SocialPollOptionItem {
  id: string;
  label: string;
  voteCount: number;
  votedByMe: boolean;
}

export interface SocialPollItem {
  id: string;
  postId: string;
  question: string;
  allowMultiple: boolean;
  endsAt: string | null;
  totalVotes: number;
  myOptionIds: string[];
  options: SocialPollOptionItem[];
}

export interface SocialStoryItem {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string | null;
  caption: string | null;
  background: string | null;
  media: {
    id: string;
    kind: SocialMediaKind;
    url: string;
    thumbnailUrl: string | null;
    fileName: string;
  } | null;
  viewedByMe: boolean;
  viewCount: number;
  viewers: Array<{ userId: string; name: string; avatarUrl: string | null; viewedAt: string }>;
  expiresAt: string;
  createdAt: string;
}

export type SocialEventRsvpStatus = 'GOING' | 'INTERESTED' | 'NOT_GOING';

export interface SocialEventItem {
  id: string;
  organizerId: string;
  organizerName: string;
  title: string;
  description: string | null;
  location: string | null;
  coverUrl: string | null;
  departmentId: string | null;
  departmentName: string | null;
  groupId: string | null;
  groupName: string | null;
  startsAt: string;
  endsAt: string | null;
  goingCount: number;
  interestedCount: number;
  myRsvp: SocialEventRsvpStatus | null;
  attendees: Array<{ userId: string; name: string; avatarUrl: string | null; status: SocialEventRsvpStatus }>;
  createdAt: string;
}

export interface SocialBirthdayItem {
  userId: string;
  name: string;
  avatarUrl: string | null;
  departmentName: string | null;
  birthMonth: number;
  birthDay: number;
  daysUntil: number;
  isToday: boolean;
}

export interface SocialPostItem {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: Role;
  departmentId: string | null;
  departmentName: string | null;
  groupId?: string | null;
  groupName?: string | null;
  category: SocialCategory;
  visibility?: SocialPostVisibility;
  content: string;
  hashtags?: string[];
  mentionedUserIds?: string[];
  pinned: boolean;
  likeCount: number;
  likedByMe: boolean;
  myReaction?: SocialReactionType | null;
  reactionCounts?: Partial<Record<SocialReactionType, number>>;
  commentCount: number;
  comments: SocialCommentItem[];
  media?: SocialPostMediaItem[];
  poll?: SocialPollItem | null;
  deletedAt?: string | null;
  purgeAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SocialHashtagItem {
  tag: string;
  count: number;
}

export interface SocialMentionCandidate {
  id: string;
  name: string;
  role: Role;
  avatarUrl: string | null;
  departmentName: string | null;
}

export interface SocialProfileItem {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarUrl: string | null;
  bio: string | null;
  coverUrl: string | null;
  jobTitle: string | null;
  departmentId: string | null;
  departmentName: string | null;
  postCount: number;
  followerCount: number;
  followingCount: number;
  friendCount: number;
  isFollowedByMe: boolean;
  friendshipStatus: 'NONE' | 'PENDING_SENT' | 'PENDING_RECEIVED' | 'ACCEPTED';
  friendshipId: string | null;
}

export interface SocialFriendsSummary {
  friends: Array<{
    id: string;
    friendshipId: string;
    name: string;
    role: Role;
    avatarUrl: string | null;
    departmentName: string | null;
  }>;
  incomingRequests: Array<{
    friendshipId: string;
    user: {
      id: string;
      name: string;
      role: Role;
      avatarUrl: string | null;
      departmentName: string | null;
    };
    createdAt: string;
  }>;
  outgoingRequests: Array<{
    friendshipId: string;
    user: {
      id: string;
      name: string;
      role: Role;
      avatarUrl: string | null;
      departmentName: string | null;
    };
    createdAt: string;
  }>;
}

export const SOCIAL_VISIBILITIES: readonly { id: SocialPostVisibility; label: string }[] = [
  { id: 'COMPANY', label: 'Toàn công ty' },
  { id: 'DEPARTMENT', label: 'Phòng ban' },
  { id: 'FRIENDS', label: 'Bạn bè' },
  { id: 'PRIVATE', label: 'Chỉ mình tôi' },
];

export function formatSocialVisibility(visibility: SocialPostVisibility | string | undefined): string {
  return SOCIAL_VISIBILITIES.find((v) => v.id === visibility)?.label ?? 'Toàn công ty';
}

export interface SocialFeedFilter {
  category?: SocialCategory;
  departmentId?: string;
  groupId?: string;
  authorId?: string;
  hashtag?: string;
  albumId?: string;
  followingOnly?: boolean;
  pinnedOnly?: boolean;
  q?: string;
  page?: number;
  pageSize?: number;
}

interface SocialFeedResponse {
  items: SocialPostItem[];
  total: number;
  page: number;
  pageSize: number;
}

export const SOCIAL_CATEGORIES: readonly { id: SocialCategory; label: string }[] = [
  { id: 'SHARING', label: 'Chia sẻ kinh nghiệm' },
  { id: 'ANNOUNCEMENT', label: 'Thông báo chung' },
  { id: 'KUDOS', label: 'Khen thưởng đồng nghiệp' },
  { id: 'QUESTION', label: 'Hỏi đáp công việc' },
];

export const SOCIAL_REACTIONS: readonly {
  type: SocialReactionType;
  label: string;
  emoji: string;
}[] = [
  { type: 'LIKE', label: 'Thích', emoji: '👍' },
  { type: 'LOVE', label: 'Yêu thích', emoji: '❤️' },
  { type: 'HAHA', label: 'Haha', emoji: '😂' },
  { type: 'WOW', label: 'Ngạc nhiên', emoji: '😮' },
  { type: 'SAD', label: 'Buồn', emoji: '😢' },
  { type: 'ANGRY', label: 'Phẫn nộ', emoji: '😡' },
];

const CATEGORY_LABELS: Record<SocialCategory, string> = {
  ANNOUNCEMENT: 'Thông báo chung',
  SHARING: 'Chia sẻ kinh nghiệm',
  KUDOS: 'Khen thưởng đồng nghiệp',
  QUESTION: 'Hỏi đáp công việc',
};

export function formatSocialCategory(category: SocialCategory | string): string {
  return CATEGORY_LABELS[category as SocialCategory] ?? 'Chia sẻ kinh nghiệm';
}

export function formatReactionMeta(type: SocialReactionType | null | undefined) {
  return SOCIAL_REACTIONS.find((r) => r.type === type) ?? SOCIAL_REACTIONS[0];
}

export async function listSocialPosts(filter?: SocialFeedFilter): Promise<SocialPostItem[]> {
  const params = new URLSearchParams();
  if (filter?.category) params.set('category', filter.category);
  if (filter?.departmentId) params.set('departmentId', filter.departmentId);
  if (filter?.groupId) params.set('groupId', filter.groupId);
  if (filter?.authorId) params.set('authorId', filter.authorId);
  if (filter?.hashtag) params.set('hashtag', filter.hashtag);
  if (filter?.albumId) params.set('albumId', filter.albumId);
  if (filter?.followingOnly) params.set('followingOnly', 'true');
  if (filter?.pinnedOnly) params.set('pinnedOnly', 'true');
  if (filter?.q) params.set('q', filter.q);
  if (filter?.page) params.set('page', String(filter.page));
  if (filter?.pageSize) params.set('pageSize', String(filter.pageSize));
  const qs = params.toString();
  const res = await apiFetch<SocialFeedResponse | SocialPostItem[]>(`/api/social/posts${qs ? `?${qs}` : ''}`);
  return Array.isArray(res) ? res : (res.items ?? []);
}

export async function listSocialTrash(): Promise<SocialPostItem[]> {
  const res = await apiFetch<{ items: SocialPostItem[]; total: number }>('/api/social/trash');
  return Array.isArray(res?.items) ? res.items : [];
}

export async function listSocialHashtags(): Promise<SocialHashtagItem[]> {
  const res = await apiFetch<SocialHashtagItem[]>('/api/social/hashtags');
  return Array.isArray(res) ? res : [];
}

export async function listSocialAlbums(): Promise<SocialAlbumItem[]> {
  const res = await apiFetch<SocialAlbumItem[]>('/api/social/albums');
  return Array.isArray(res) ? res : [];
}

export async function createSocialAlbum(input: {
  title: string;
  description?: string;
}): Promise<SocialAlbumItem> {
  const res = await apiFetch<{ ok: true; album: SocialAlbumItem }>('/api/social/albums', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return res.album;
}

export async function uploadSocialMediaFile(
  file: File,
  options?: { albumId?: string | null },
): Promise<SocialPostMediaItem> {
  const presign = await apiFetch<{
    ok: true;
    media: SocialPostMediaItem;
    uploadUrl: string;
    uploadMethod: 'PUT' | 'POST';
    provider: 'LOCAL' | 'R2' | 'CLOUDFLARE_STREAM';
  }>('/api/social/media/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size || 1,
      ...(options?.albumId ? { albumId: options.albumId } : {}),
    }),
  });

  if (presign.provider === 'CLOUDFLARE_STREAM') {
    const form = new FormData();
    form.append('file', file);
    const up = await fetch(presign.uploadUrl, { method: 'POST', body: form });
    if (!up.ok) throw new Error('Không tải được video lên máy chủ');
    return presign.media;
  }

  const headers: Record<string, string> = {
    'Content-Type': file.type || 'application/octet-stream',
  };
  if (presign.provider === 'LOCAL') {
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const uploadRes = await fetch(presign.uploadUrl, {
    method: presign.uploadMethod,
    headers,
    credentials: presign.provider === 'LOCAL' ? 'include' : 'omit',
    body: file,
  });
  if (!uploadRes.ok) {
    throw new Error('Không tải được tệp đa phương tiện lên máy chủ');
  }
  return presign.media;
}

export async function searchSocialMentions(q: string): Promise<SocialMentionCandidate[]> {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  const qs = params.toString();
  const res = await apiFetch<SocialMentionCandidate[]>(`/api/social/mentions${qs ? `?${qs}` : ''}`);
  return Array.isArray(res) ? res : [];
}

export async function createSocialPost(input: {
  content: string;
  category: SocialCategory;
  visibility?: SocialPostVisibility;
  departmentId?: string | null;
  groupId?: string | null;
  pinned?: boolean;
  mentionedUserIds?: string[];
  mediaIds?: string[];
  albumId?: string | null;
  poll?: {
    question: string;
    options: string[];
    allowMultiple?: boolean;
    endsAt?: string | null;
  } | null;
}): Promise<SocialPostItem> {
  const res = await apiFetch<{ ok: true; post: SocialPostItem }>('/api/social/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return res.post;
}

export async function updateSocialPost(
  id: string,
  input: { content?: string; category?: SocialCategory; pinned?: boolean; mentionedUserIds?: string[] },
): Promise<SocialPostItem> {
  const res = await apiFetch<{ ok: true; post: SocialPostItem }>(`/api/social/posts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return res.post;
}

export async function deleteSocialPost(id: string, permanent = false): Promise<void> {
  const suffix = permanent ? '?permanent=true' : '';
  await apiFetch<{ ok: true; id: string }>(`/api/social/posts/${encodeURIComponent(id)}${suffix}`, {
    method: 'DELETE',
  });
}

export async function restoreSocialPost(id: string): Promise<SocialPostItem> {
  const res = await apiFetch<{ ok: true; post: SocialPostItem }>(
    `/api/social/posts/${encodeURIComponent(id)}/restore`,
    { method: 'POST' },
  );
  return res.post;
}

export async function toggleSocialLike(id: string): Promise<{ liked: boolean; post: SocialPostItem }> {
  return apiFetch<{ ok: true; liked: boolean; post: SocialPostItem }>(
    `/api/social/posts/${encodeURIComponent(id)}/like`,
    { method: 'POST' },
  );
}

export async function reactSocialPost(
  id: string,
  type: SocialReactionType,
): Promise<{ liked: boolean; reaction: SocialReactionType | null; post: SocialPostItem }> {
  return apiFetch<{ ok: true; liked: boolean; reaction: SocialReactionType | null; post: SocialPostItem }>(
    `/api/social/posts/${encodeURIComponent(id)}/react`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type }),
    },
  );
}

export async function addSocialComment(
  id: string,
  content: string,
  options?: { parentId?: string | null; mentionedUserIds?: string[] },
): Promise<{ comment: SocialCommentItem; post: SocialPostItem }> {
  return apiFetch<{ ok: true; comment: SocialCommentItem; post: SocialPostItem }>(
    `/api/social/posts/${encodeURIComponent(id)}/comments`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content,
        ...(options?.parentId ? { parentId: options.parentId } : {}),
        ...(options?.mentionedUserIds?.length ? { mentionedUserIds: options.mentionedUserIds } : {}),
      }),
    },
  );
}

export async function getSocialProfile(userId: string): Promise<SocialProfileItem> {
  return apiFetch<SocialProfileItem>(`/api/social/profiles/${encodeURIComponent(userId)}`);
}

export async function updateSocialProfile(input: {
  bio?: string | null;
  coverUrl?: string | null;
}): Promise<SocialProfileItem> {
  const res = await apiFetch<{ ok: true; profile: SocialProfileItem }>('/api/social/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return res.profile;
}

export async function toggleSocialFollow(userId: string): Promise<{ following: boolean; followerCount: number }> {
  return apiFetch<{ ok: true; following: boolean; followerCount: number }>(
    `/api/social/users/${encodeURIComponent(userId)}/follow`,
    { method: 'POST' },
  );
}

export async function listSocialFollowing(): Promise<string[]> {
  const res = await apiFetch<string[]>('/api/social/following');
  return Array.isArray(res) ? res : [];
}

export async function listSocialFriends(): Promise<SocialFriendsSummary> {
  return apiFetch<SocialFriendsSummary>('/api/social/friends');
}

export async function sendSocialFriendRequest(userId: string): Promise<void> {
  await apiFetch(`/api/social/friends/request/${encodeURIComponent(userId)}`, { method: 'POST' });
}

export async function respondSocialFriendRequest(
  friendshipId: string,
  action: 'ACCEPT' | 'DECLINE',
): Promise<void> {
  await apiFetch(`/api/social/friends/${encodeURIComponent(friendshipId)}/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
}

export async function removeSocialFriend(userId: string): Promise<void> {
  await apiFetch(`/api/social/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

export interface SocialGroupSummary {
  id: string;
  name: string;
  description: string | null;
  privacy: SocialGroupPrivacy;
  ownerId: string;
  ownerName: string;
  departmentId: string | null;
  projectId: string | null;
  coverUrl: string | null;
  memberCount: number;
  postCount: number;
  myRole: 'ADMIN' | 'MEMBER' | null;
  myStatus: 'NONE' | 'PENDING' | 'ACTIVE';
  createdAt: string;
}

export interface SocialGroupDetail extends SocialGroupSummary {
  canViewPosts: boolean;
  members: Array<{
    userId: string;
    name: string;
    userRole: Role;
    groupRole: 'ADMIN' | 'MEMBER';
    avatarUrl: string | null;
    departmentName: string | null;
  }>;
  pendingRequests: Array<{
    userId: string;
    name: string;
    userRole: Role;
    avatarUrl: string | null;
    departmentName: string | null;
    requestedAt: string;
  }>;
}

export async function listSocialGroups(): Promise<SocialGroupSummary[]> {
  const res = await apiFetch<SocialGroupSummary[]>('/api/social/groups');
  return Array.isArray(res) ? res : [];
}

export async function getSocialGroup(groupId: string): Promise<SocialGroupDetail> {
  return apiFetch<SocialGroupDetail>(`/api/social/groups/${encodeURIComponent(groupId)}`);
}

export async function createSocialGroup(input: {
  name: string;
  description?: string;
  privacy: SocialGroupPrivacy;
}): Promise<SocialGroupSummary> {
  const res = await apiFetch<{ ok: true; group: SocialGroupSummary }>('/api/social/groups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return res.group;
}

export async function joinSocialGroup(groupId: string): Promise<{ status: 'ACTIVE' | 'PENDING' }> {
  return apiFetch<{ ok: true; status: 'ACTIVE' | 'PENDING' }>(
    `/api/social/groups/${encodeURIComponent(groupId)}/join`,
    { method: 'POST' },
  );
}

export async function addSocialGroupMember(groupId: string, userId: string): Promise<void> {
  await apiFetch(`/api/social/groups/${encodeURIComponent(groupId)}/members`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
}

export async function respondSocialGroupJoin(
  groupId: string,
  userId: string,
  action: 'APPROVE' | 'DECLINE',
): Promise<void> {
  await apiFetch(
    `/api/social/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/respond`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    },
  );
}

export async function leaveSocialGroup(groupId: string): Promise<void> {
  await apiFetch(`/api/social/groups/${encodeURIComponent(groupId)}/leave`, { method: 'DELETE' });
}

export async function deleteSocialGroup(groupId: string): Promise<void> {
  await apiFetch(`/api/social/groups/${encodeURIComponent(groupId)}`, { method: 'DELETE' });
}

export async function listSocialStories(): Promise<SocialStoryItem[]> {
  const res = await apiFetch<SocialStoryItem[]>('/api/social/stories');
  return Array.isArray(res) ? res : [];
}

export async function createSocialStory(input: {
  caption?: string;
  background?: 'blue' | 'purple' | 'sunset' | 'emerald' | 'dark';
  mediaId?: string | null;
}): Promise<SocialStoryItem> {
  return apiFetch<SocialStoryItem>('/api/social/stories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function markSocialStoryViewed(storyId: string): Promise<{ viewed: true; viewCount: number }> {
  return apiFetch<{ viewed: true; viewCount: number }>(
    `/api/social/stories/${encodeURIComponent(storyId)}/view`,
    { method: 'POST' },
  );
}

export async function deleteSocialStory(storyId: string): Promise<void> {
  await apiFetch(`/api/social/stories/${encodeURIComponent(storyId)}`, { method: 'DELETE' });
}

export async function voteSocialPoll(pollId: string, optionId: string): Promise<SocialPollItem> {
  return apiFetch<SocialPollItem>(`/api/social/polls/${encodeURIComponent(pollId)}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ optionId }),
  });
}

export async function listSocialEvents(): Promise<SocialEventItem[]> {
  const res = await apiFetch<SocialEventItem[]>('/api/social/events');
  return Array.isArray(res) ? res : [];
}

export async function createSocialEvent(input: {
  title: string;
  description?: string;
  location?: string;
  startsAt: string;
  endsAt?: string | null;
}): Promise<SocialEventItem> {
  return apiFetch<SocialEventItem>('/api/social/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function rsvpSocialEvent(
  eventId: string,
  status: SocialEventRsvpStatus,
): Promise<SocialEventItem> {
  return apiFetch<SocialEventItem>(`/api/social/events/${encodeURIComponent(eventId)}/rsvp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function deleteSocialEvent(eventId: string): Promise<void> {
  await apiFetch(`/api/social/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
}

export async function listSocialBirthdays(days = 14): Promise<SocialBirthdayItem[]> {
  const res = await apiFetch<SocialBirthdayItem[]>(`/api/social/birthdays?days=${days}`);
  return Array.isArray(res) ? res : [];
}
