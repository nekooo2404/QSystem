import { io, type Socket } from 'socket.io-client';
import type { Role, SocialConversationType, SocialMediaKind } from '@qsystem/contracts';
import { apiFetch, getAccessToken } from '../api/client';

export interface ChatMediaItem {
  id: string;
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
}

export interface ChatMemberItem {
  userId: string;
  name: string;
  role: Role;
  avatarUrl: string | null;
  departmentName: string | null;
  groupRole: 'ADMIN' | 'MEMBER';
  lastReadAt: string | null;
}

export interface ChatMessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string | null;
  content: string;
  revoked: boolean;
  revokedAt: string | null;
  media: ChatMediaItem | null;
  createdAt: string;
}

export interface ChatConversationItem {
  id: string;
  type: SocialConversationType;
  title: string | null;
  displayName: string;
  avatarUrl: string | null;
  members: ChatMemberItem[];
  lastMessage: ChatMessageItem | null;
  unreadCount: number;
  archived: boolean;
  archivedAt: string | null;
  clearedBeforeAt: string | null;
  lastMessageAt: string | null;
  createdAt: string;
}

export async function listChatConversations(params?: {
  archived?: boolean;
  q?: string;
}): Promise<ChatConversationItem[]> {
  const qs = new URLSearchParams();
  if (params?.archived) qs.set('archived', 'true');
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiFetch<ChatConversationItem[]>(`/api/social/chat/conversations${suffix}`);
  return Array.isArray(res) ? res : [];
}

export async function createChatConversation(input: {
  type: SocialConversationType;
  title?: string;
  memberIds: string[];
}): Promise<ChatConversationItem> {
  return apiFetch<ChatConversationItem>('/api/social/chat/conversations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function addChatMembers(
  conversationId: string,
  memberIds: string[],
): Promise<ChatConversationItem> {
  return apiFetch<ChatConversationItem>(
    `/api/social/chat/conversations/${encodeURIComponent(conversationId)}/members`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberIds }),
    },
  );
}

export async function listChatMessages(
  conversationId: string,
  params?: { limit?: number; before?: string },
): Promise<{ messages: ChatMessageItem[]; members: ChatMemberItem[] }> {
  const qs = new URLSearchParams();
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.before) qs.set('before', params.before);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<{ messages: ChatMessageItem[]; members: ChatMemberItem[] }>(
    `/api/social/chat/conversations/${encodeURIComponent(conversationId)}/messages${suffix}`,
  );
}

export async function sendChatMessage(
  conversationId: string,
  input: { content?: string; mediaId?: string | null },
): Promise<ChatMessageItem> {
  return apiFetch<ChatMessageItem>(
    `/api/social/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: input.content ?? '',
        ...(input.mediaId ? { mediaId: input.mediaId } : {}),
      }),
    },
  );
}

export async function markChatRead(conversationId: string): Promise<{ lastReadAt: string }> {
  return apiFetch<{ lastReadAt: string }>(
    `/api/social/chat/conversations/${encodeURIComponent(conversationId)}/read`,
    { method: 'POST' },
  );
}

export async function setChatArchived(
  conversationId: string,
  archived: boolean,
): Promise<{ archived: boolean; archivedAt: string | null }> {
  return apiFetch<{ archived: boolean; archivedAt: string | null }>(
    `/api/social/chat/conversations/${encodeURIComponent(conversationId)}/archive`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived }),
    },
  );
}

export async function clearChatHistory(
  conversationId: string,
): Promise<{ clearedBeforeAt: string }> {
  return apiFetch<{ clearedBeforeAt: string }>(
    `/api/social/chat/conversations/${encodeURIComponent(conversationId)}/history`,
    { method: 'DELETE' },
  );
}

export async function deleteChatMessage(
  messageId: string,
  mode: 'for_me' | 'everyone',
): Promise<{ id: string; mode: 'for_me' | 'everyone'; revokedAt?: string }> {
  return apiFetch<{ id: string; mode: 'for_me' | 'everyone'; revokedAt?: string }>(
    `/api/social/chat/messages/${encodeURIComponent(messageId)}?mode=${encodeURIComponent(mode)}`,
    { method: 'DELETE' },
  );
}

export interface ChatFriendPresenceItem {
  id: string;
  name: string;
  avatarUrl: string | null;
  departmentName: string | null;
  online: boolean;
}

export async function listChatFriendsPresence(init?: {
  priority?: RequestPriority;
}): Promise<ChatFriendPresenceItem[]> {
  const res = await apiFetch<ChatFriendPresenceItem[]>(
    '/api/social/chat/friends-presence',
    init?.priority ? { priority: init.priority } : undefined,
  );
  return Array.isArray(res) ? res : [];
}

function resolveSocketBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (typeof window === 'undefined') return 'http://localhost:3001';
  if (window.location.port === '3000') {
    return `${window.location.protocol}//${window.location.hostname}:3001`;
  }
  return window.location.origin;
}

export function connectSocialChatSocket(): Socket | null {
  if (typeof window === 'undefined') return null;
  const token = getAccessToken();
  if (!token) return null;
  const baseUrl = resolveSocketBaseUrl();
  return io(`${baseUrl}/social-chat`, {
    path: '/socket.io',
    auth: { token },
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 5,
    reconnectionDelay: 1500,
  });
}
