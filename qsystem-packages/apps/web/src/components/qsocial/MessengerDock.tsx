'use client';

import * as React from 'react';
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ImagePlus,
  MessageCircle,
  Minus,
  MoreHorizontal,
  Palette,
  Send,
  Smile,
  SquarePen,
  ThumbsUp,
  Trash2,
  Undo2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { IconButton } from '@astryxdesign/core/IconButton';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { MeResponse } from '@qsystem/contracts';
import type { Socket } from 'socket.io-client';
import { ConfirmDialog, EmptyState, LoadingSkeleton, toast } from '../ui';
import {
  addChatMembers,
  clearChatHistory,
  connectSocialChatSocket,
  createChatConversation,
  deleteChatMessage,
  listChatConversations,
  listChatMessages,
  markChatRead,
  sendChatMessage,
  setChatArchived,
  type ChatConversationItem,
  type ChatMemberItem,
  type ChatMessageItem,
} from '../../lib/adapters/social-chat.adapter';
import {
  searchSocialMentions,
  uploadSocialMediaFile,
  type SocialMentionCandidate,
  type SocialPostMediaItem,
} from '../../lib/adapters/social.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { MediaLightbox } from './MediaLightbox';

const MAX_OPEN_WINDOWS = 3;
const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🎉', '🙏', '🔥'];
type ChatBubbleTheme = 'blue' | 'purple' | 'emerald';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

function formatShortTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

interface MessengerContextValue {
  conversations: ChatConversationItem[];
  archivedConversations: ChatConversationItem[];
  loading: boolean;
  totalUnread: number;
  socketConnected: boolean;
  openIds: string[];
  minimizedIds: string[];
  composeOpen: boolean;
  openConversation: (conversationId: string) => void;
  openDirectWithUser: (userId: string) => Promise<void>;
  minimizeConversation: (conversationId: string) => void;
  closeConversation: (conversationId: string) => void;
  openCompose: () => void;
  closeCompose: () => void;
  refreshConversations: (archived?: boolean) => Promise<void>;
  setArchivedState: (convId: string, archived: boolean) => Promise<void>;
  clearHistoryState: (convId: string) => Promise<void>;
  createNewConversation: (input: {
    type: 'DIRECT' | 'GROUP';
    title?: string;
    memberIds: string[];
  }) => Promise<ChatConversationItem>;
  upsertMessageInCache: (msg: ChatMessageItem) => void;
  me: MeResponse | null;
}

const MessengerContext = React.createContext<MessengerContextValue | null>(null);

export function useMessenger(): MessengerContextValue | null {
  return React.useContext(MessengerContext);
}

const STORAGE_KEY_PREFIX = 'qsystem:messenger-dock:v1:';

function loadDockState(userId: string): { openIds: string[]; minimizedIds: string[] } {
  if (typeof window === 'undefined') return { openIds: [], minimizedIds: [] };
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_KEY_PREFIX}${userId}`);
    if (!raw) return { openIds: [], minimizedIds: [] };
    const parsed = JSON.parse(raw) as { openIds?: unknown; minimizedIds?: unknown };
    const openIds = Array.isArray(parsed.openIds)
      ? parsed.openIds.filter((x): x is string => typeof x === 'string').slice(-MAX_OPEN_WINDOWS)
      : [];
    const openSet = new Set(openIds);
    const minimizedIds = Array.isArray(parsed.minimizedIds)
      ? parsed.minimizedIds.filter((x): x is string => typeof x === 'string' && !openSet.has(x))
      : [];
    return { openIds, minimizedIds };
  } catch {
    return { openIds: [], minimizedIds: [] };
  }
}

function saveDockState(userId: string, openIds: string[], minimizedIds: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `${STORAGE_KEY_PREFIX}${userId}`,
      JSON.stringify({ openIds, minimizedIds }),
    );
  } catch {
    /* ignore restricted storage */
  }
}

export function MessengerProvider({
  me,
  children,
}: {
  me?: MeResponse | null;
  children: React.ReactNode;
}) {
  const [conversations, setConversations] = React.useState<ChatConversationItem[]>([]);
  const [archivedConversations, setArchivedConversations] = React.useState<ChatConversationItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [socketConnected, setSocketConnected] = React.useState(false);
  const [openIds, setOpenIds] = React.useState<string[]>([]);
  const [minimizedIds, setMinimizedIds] = React.useState<string[]>([]);
  const [composeOpen, setComposeOpen] = React.useState(false);
  const hydratedUserRef = React.useRef<string | null>(null);
  const socketRef = React.useRef<Socket | null>(null);

  React.useEffect(() => {
    if (!me?.id) {
      setOpenIds([]);
      setMinimizedIds([]);
      setConversations([]);
      setArchivedConversations([]);
      hydratedUserRef.current = null;
      return;
    }
    if (hydratedUserRef.current !== me.id) {
      hydratedUserRef.current = me.id;
      const saved = loadDockState(me.id);
      setOpenIds(saved.openIds);
      setMinimizedIds(saved.minimizedIds);
    }
  }, [me?.id]);

  React.useEffect(() => {
    if (!me?.id || hydratedUserRef.current !== me.id) return;
    saveDockState(me.id, openIds, minimizedIds);
  }, [me?.id, openIds, minimizedIds]);

  const refreshConversations = React.useCallback(
    async (archived = false) => {
      if (!me?.id) return;
      try {
        const list = await listChatConversations({ archived });
        if (archived) {
          setArchivedConversations(list);
        } else {
          setConversations(list);
        }
      } catch {
        /* keep previous state */
      }
    },
    [me?.id],
  );

  React.useEffect(() => {
    if (!me?.id) return;
    setLoading(true);
    void Promise.all([refreshConversations(false), refreshConversations(true)]).finally(() =>
      setLoading(false),
    );
  }, [me?.id, refreshConversations]);

  const openConversation = React.useCallback((conversationId: string) => {
    setComposeOpen(false);
    setMinimizedIds((prev) => prev.filter((id) => id !== conversationId));
    setOpenIds((prev) => {
      const without = prev.filter((id) => id !== conversationId);
      const next = [...without, conversationId];
      if (next.length > MAX_OPEN_WINDOWS) {
        const overflow = next.slice(0, next.length - MAX_OPEN_WINDOWS);
        setMinimizedIds((minPrev) => {
          const merged = [...minPrev.filter((id) => !overflow.includes(id) && id !== conversationId), ...overflow];
          return merged.slice(-8);
        });
        return next.slice(-MAX_OPEN_WINDOWS);
      }
      return next;
    });
  }, []);

  const minimizeConversation = React.useCallback((conversationId: string) => {
    setOpenIds((prev) => prev.filter((id) => id !== conversationId));
    setMinimizedIds((prev) => (prev.includes(conversationId) ? prev : [...prev, conversationId].slice(-8)));
  }, []);

  const closeConversation = React.useCallback((conversationId: string) => {
    setOpenIds((prev) => prev.filter((id) => id !== conversationId));
    setMinimizedIds((prev) => prev.filter((id) => id !== conversationId));
  }, []);

  const createNewConversation = React.useCallback(
    async (input: { type: 'DIRECT' | 'GROUP'; title?: string; memberIds: string[] }) => {
      const conv = await createChatConversation(input);
      setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
      openConversation(conv.id);
      return conv;
    },
    [openConversation],
  );

  const openDirectWithUser = React.useCallback(
    async (userId: string) => {
      await createNewConversation({ type: 'DIRECT', memberIds: [userId] });
    },
    [createNewConversation],
  );

  const setArchivedState = React.useCallback(
    async (convId: string, archived: boolean) => {
      await setChatArchived(convId, archived);
      if (archived) {
        closeConversation(convId);
      }
      await Promise.all([refreshConversations(false), refreshConversations(true)]);
    },
    [closeConversation, refreshConversations],
  );

  const clearHistoryState = React.useCallback(
    async (convId: string) => {
      await clearChatHistory(convId);
      closeConversation(convId);
      await Promise.all([refreshConversations(false), refreshConversations(true)]);
    },
    [closeConversation, refreshConversations],
  );

  const upsertMessageInCache = React.useCallback((msg: ChatMessageItem) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === msg.conversationId
          ? { ...c, lastMessage: msg, lastMessageAt: msg.createdAt }
          : c,
      ),
    );
  }, []);

  // Global Socket.IO listener keeps conversation badges & incoming popups synced
  React.useEffect(() => {
    if (!me?.id) return;
    const socket = connectSocialChatSocket();
    if (!socket) return;
    socketRef.current = socket;

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    const onAnyChatUpdate = (payload?: { conversationId?: string; message?: ChatMessageItem }) => {
      if (payload?.message && payload.message.senderId !== me.id) {
        // Automatically pop up chat head / keep conversation fresh on incoming message
        setOpenIds((curOpen) => {
          if (curOpen.includes(payload.conversationId ?? '')) return curOpen;
          if (payload.conversationId) {
            setMinimizedIds((curMin) =>
              curMin.includes(payload.conversationId!)
                ? curMin
                : [...curMin, payload.conversationId!].slice(-8),
            );
          }
          return curOpen;
        });
      }
      void refreshConversations(false);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('chat:message_created', onAnyChatUpdate);
    socket.on('chat:message_revoked', onAnyChatUpdate);
    socket.on('chat:message_hidden', onAnyChatUpdate);
    socket.on('chat:conversation_cleared', onAnyChatUpdate);
    socket.on('chat:conversation_updated', onAnyChatUpdate);
    socket.on('chat:read', onAnyChatUpdate);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('chat:message_created', onAnyChatUpdate);
      socket.off('chat:message_revoked', onAnyChatUpdate);
      socket.off('chat:message_hidden', onAnyChatUpdate);
      socket.off('chat:conversation_cleared', onAnyChatUpdate);
      socket.off('chat:conversation_updated', onAnyChatUpdate);
      socket.off('chat:read', onAnyChatUpdate);
      socket.disconnect();
      socketRef.current = null;
      setSocketConnected(false);
    };
  }, [me?.id, refreshConversations]);

  const totalUnread = React.useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations],
  );

  const value: MessengerContextValue = React.useMemo(
    () => ({
      conversations,
      archivedConversations,
      loading,
      totalUnread,
      socketConnected,
      openIds,
      minimizedIds,
      composeOpen,
      openConversation,
      openDirectWithUser,
      minimizeConversation,
      closeConversation,
      openCompose: () => setComposeOpen(true),
      closeCompose: () => setComposeOpen(false),
      refreshConversations,
      setArchivedState,
      clearHistoryState,
      createNewConversation,
      upsertMessageInCache,
      me: me ?? null,
    }),
    [
      conversations,
      archivedConversations,
      loading,
      totalUnread,
      socketConnected,
      openIds,
      minimizedIds,
      composeOpen,
      openConversation,
      openDirectWithUser,
      minimizeConversation,
      closeConversation,
      refreshConversations,
      setArchivedState,
      clearHistoryState,
      createNewConversation,
      upsertMessageInCache,
      me,
    ],
  );

  return (
    <MessengerContext.Provider value={value}>
      {children}
      {me ? <MessengerDock /> : null}
    </MessengerContext.Provider>
  );
}

/** TopNav Messenger icon button + dropdown list (like Facebook top bar Messenger icon). */
export function MessengerHeaderPopover() {
  const ctx = useMessenger();
  const [open, setOpen] = React.useState(false);
  const [showArchived, setShowArchived] = React.useState(false);
  const [search, setSearch] = React.useState('');

  if (!ctx?.me) return null;

  const list = showArchived ? ctx.archivedConversations : ctx.conversations;
  const filtered = search.trim()
    ? list.filter((c) => c.displayName.toLowerCase().includes(search.trim().toLowerCase()))
    : list;

  const popoverBody = (
    <div style={{ display: 'grid', gridTemplateRows: 'auto auto minmax(0, 1fr) auto', maxHeight: 440 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '12px 14px 8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Text size="base" weight="semibold">
            Đoạn chat
          </Text>
          {ctx.totalUnread > 0 ? <Badge variant="info" label={ctx.totalUnread} /> : null}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          label="Tin nhắn mới"
          icon={<SquarePen size={14} strokeWidth={1.6} aria-hidden="true" />}
          onClick={() => {
            setOpen(false);
            ctx.openCompose();
          }}
        />
      </div>

      <div style={{ padding: '0 14px 10px', display: 'grid', gap: 8, borderBottom: '1px solid var(--color-border, #e4e4e7)' }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <Button
            type="button"
            variant={!showArchived ? 'primary' : 'ghost'}
            size="sm"
            label="Hộp thư"
            onClick={() => setShowArchived(false)}
          />
          <Button
            type="button"
            variant={showArchived ? 'primary' : 'ghost'}
            size="sm"
            label={`Lưu trữ (${ctx.archivedConversations.length})`}
            icon={<Archive size={13} strokeWidth={1.6} aria-hidden="true" />}
            onClick={() => setShowArchived(true)}
          />
        </div>
        <TextInput
          type="text"
          size="sm"
          width="100%"
          label="Tìm đoạn chat"
          isLabelHidden
          placeholder="Tìm trên Messenger"
          value={search}
          onChange={setSearch}
        />
      </div>

      <div className="qsocial-chat-scroller" style={{ maxHeight: 280 }}>
        {ctx.loading ? (
          <div style={{ padding: 12 }}>
            <LoadingSkeleton rows={3} label="Đang tải đoạn chat" />
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 18 }}>
            <EmptyState
              title={showArchived ? 'Chưa có đoạn chat lưu trữ' : 'Chưa có đoạn chat nào'}
              description="Bấm Tin nhắn mới để bắt đầu trò chuyện."
            />
          </div>
        ) : (
          filtered.map((conv) => {
            const preview = conv.lastMessage
              ? conv.lastMessage.revoked
                ? 'Tin nhắn đã được thu hồi'
                : conv.lastMessage.content || (conv.lastMessage.media ? '[Tệp đính kèm]' : '')
              : 'Bắt đầu trò chuyện';

            return (
              <button
                key={conv.id}
                type="button"
                className="qsocial-chat-conv-btn"
                onClick={() => {
                  setOpen(false);
                  if (conv.archived) {
                    void ctx.setArchivedState(conv.id, false).then(() => ctx.openConversation(conv.id));
                  } else {
                    ctx.openConversation(conv.id);
                  }
                }}
              >
                <Avatar name={conv.displayName} src={conv.avatarUrl ?? undefined} size="md" tooltip={false} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <Text
                      as="span"
                      size="sm"
                      weight={conv.unreadCount > 0 ? 'semibold' : 'medium'}
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {conv.displayName}
                    </Text>
                    {conv.unreadCount > 0 ? <Badge variant="info" label={String(conv.unreadCount)} /> : null}
                  </div>
                  <Text
                    as="span"
                    size="sm"
                    color="secondary"
                    style={{
                      display: 'block',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {conv.type === 'GROUP' ? 'Nhóm · ' : ''}
                    {preview}
                  </Text>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div style={{ position: 'relative', display: 'inline-flex' }}>
      <Popover
        isOpen={open}
        onOpenChange={setOpen}
        placement="below"
        alignment="end"
        width={340}
        padding={0}
        label="Messenger nội bộ"
        role="dialog"
        content={popoverBody}
      >
        <IconButton
          variant="ghost"
          size="sm"
          label={ctx.totalUnread > 0 ? `Tin nhắn Messenger, ${ctx.totalUnread} chưa đọc` : 'Tin nhắn Messenger'}
          icon={<MessageCircle size={18} strokeWidth={1.5} aria-hidden="true" />}
        />
      </Popover>
      {ctx.totalUnread > 0 ? <span className="qsocial-messenger-top-dot" aria-hidden="true" /> : null}
    </div>
  );
}

/** Individual Facebook-style floating chat popup window anchored bottom-right. */
function FloatingChatWindow({ conversation }: { conversation: ChatConversationItem }) {
  const ctx = useMessenger()!;
  const me = ctx.me!;

  const [messages, setMessages] = React.useState<ChatMessageItem[]>([]);
  const [members, setMembers] = React.useState<ChatMemberItem[]>(conversation.members);
  const [loading, setLoading] = React.useState(true);
  const [draft, setDraft] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [pendingMedia, setPendingMedia] = React.useState<SocialPostMediaItem | null>(null);
  const [typingNames, setTypingNames] = React.useState<Record<string, string>>({});
  const [theme, setTheme] = React.useState<ChatBubbleTheme>('blue');
  const [showAddMember, setShowAddMember] = React.useState(false);
  const [addMemberQuery, setAddMemberQuery] = React.useState('');
  const [addMemberResults, setAddMemberResults] = React.useState<SocialMentionCandidate[]>([]);
  const [confirmClear, setConfirmClear] = React.useState(false);
  const [lightboxItems, setLightboxItems] = React.useState<SocialPostMediaItem[] | null>(null);

  const formRef = React.useRef<HTMLFormElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const latestMsgRef = React.useRef<HTMLDivElement>(null);
  const emojiPanelRef = React.useRef<HTMLDivElement>(null);
  const socketRef = React.useRef<Socket | null>(null);
  const typingTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputId = React.useId();
  const emojiPopoverId = React.useId();
  const [emojiFallbackOpen, setEmojiFallbackOpen] = React.useState(false);

  const supportsNativePopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

  function closeEmojiPanel() {
    if (supportsNativePopover) {
      try {
        (emojiPanelRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null)?.hidePopover?.();
      } catch {
        /* ignore if closed */
      }
    }
    setEmojiFallbackOpen(false);
  }

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    void listChatMessages(conversation.id, { limit: 60 })
      .then((res) => {
        if (!active) return;
        setMessages(res.messages);
        setMembers(res.members);
        void markChatRead(conversation.id)
          .then(() => ctx.refreshConversations(false))
          .catch(() => {
            /* non-blocking */
          });
      })
      .catch((err) => {
        if (active) toast.error(errMsg(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [conversation.id]);

  // Connect window socket room for live messages, typing, revokes, read receipts
  React.useEffect(() => {
    const socket = connectSocialChatSocket();
    if (!socket) return;
    socketRef.current = socket;

    const onConnect = () => {
      socket.emit('chat:join', { conversationId: conversation.id });
    };
    const onMessageCreated = (payload: { conversationId: string; message: ChatMessageItem }) => {
      if (payload.conversationId !== conversation.id) return;
      setMessages((prev) =>
        prev.some((m) => m.id === payload.message.id) ? prev : [...prev, payload.message],
      );
      if (payload.message.senderId !== me.id) {
        void markChatRead(conversation.id).catch(() => {
          /* ignore */
        });
      }
    };
    const onMessageRevoked = (payload: {
      conversationId: string;
      messageId: string;
      revokedAt: string;
    }) => {
      if (payload.conversationId !== conversation.id) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.messageId
            ? { ...m, content: '', media: null, revoked: true, revokedAt: payload.revokedAt }
            : m,
        ),
      );
    };
    const onMessageHidden = (payload: { conversationId: string; messageId: string }) => {
      if (payload.conversationId !== conversation.id) return;
      setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
    };
    const onCleared = (payload: { conversationId: string }) => {
      if (payload.conversationId === conversation.id) setMessages([]);
    };
    const onRead = (payload: { conversationId: string; userId: string; lastReadAt: string }) => {
      if (payload.conversationId !== conversation.id) return;
      setMembers((prev) =>
        prev.map((m) => (m.userId === payload.userId ? { ...m, lastReadAt: payload.lastReadAt } : m)),
      );
    };
    const onTyping = (payload: {
      conversationId: string;
      userId: string;
      userName: string;
      typing: boolean;
    }) => {
      if (payload.conversationId !== conversation.id || payload.userId === me.id) return;
      setTypingNames((prev) => {
        const next = { ...prev };
        if (payload.typing) next[payload.userId] = payload.userName;
        else delete next[payload.userId];
        return next;
      });
    };

    socket.on('connect', onConnect);
    if (socket.connected) onConnect();
    socket.on('chat:message_created', onMessageCreated);
    socket.on('chat:message_revoked', onMessageRevoked);
    socket.on('chat:message_hidden', onMessageHidden);
    socket.on('chat:conversation_cleared', onCleared);
    socket.on('chat:read', onRead);
    socket.on('chat:typing', onTyping);

    return () => {
      socket.emit('chat:leave', { conversationId: conversation.id });
      socket.off('connect', onConnect);
      socket.off('chat:message_created', onMessageCreated);
      socket.off('chat:message_revoked', onMessageRevoked);
      socket.off('chat:message_hidden', onMessageHidden);
      socket.off('chat:conversation_cleared', onCleared);
      socket.off('chat:read', onRead);
      socket.off('chat:typing', onTyping);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [conversation.id, me.id]);

  // Modern Web Guidance: scroll-target-on-load fallback when native CSS scroll-initial-target is unavailable
  React.useEffect(() => {
    const el = latestMsgRef.current;
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const supportsNative =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('scroll-initial-target', 'nearest');
    if (!supportsNative || messages.length > 0) {
      el.scrollIntoView({ behavior: 'instant', block: 'end' });
    }
  }, [messages.length, conversation.id]);

  React.useEffect(() => {
    if (!showAddMember) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchSocialMentions(addMemberQuery.trim()).then((items) => {
        if (cancelled) return;
        const memberSet = new Set(members.map((m) => m.userId));
        setAddMemberResults(items.filter((u) => !memberSet.has(u.id)));
      });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showAddMember, addMemberQuery, members]);

  function emitTyping(typing: boolean) {
    if (!socketRef.current?.connected) return;
    socketRef.current.emit('chat:typing', { conversationId: conversation.id, typing });
  }

  function handleDraftChange(val: string) {
    setDraft(val);
    emitTyping(val.trim().length > 0);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => emitTyping(false), 1800);
  }

  async function sendPayload(contentText: string, media: SocialPostMediaItem | null) {
    if (sending) return;
    const text = contentText.trim();
    if (!text && !media) return;
    setSending(true);
    emitTyping(false);
    try {
      const created = await sendChatMessage(conversation.id, {
        content: text,
        mediaId: media?.id ?? null,
      });
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      ctx.upsertMessageInCache(created);
      if (media === pendingMedia) setPendingMedia(null);
      if (contentText === draft) setDraft('');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSending(false);
    }
  }

  async function handleFilePicked(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadSocialMediaFile(file);
      setPendingMedia(uploaded);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteForMe(msg: ChatMessageItem) {
    try {
      await deleteChatMessage(msg.id, 'for_me');
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      toast.success('Đã xóa tin nhắn ở phía bạn');
      void ctx.refreshConversations(false);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleRevokeEveryone(msg: ChatMessageItem) {
    try {
      const res = await deleteChatMessage(msg.id, 'everyone');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                content: '',
                media: null,
                revoked: true,
                revokedAt: res.revokedAt ?? new Date().toISOString(),
              }
            : m,
        ),
      );
      toast.success('Đã thu hồi tin nhắn với mọi người');
      void ctx.refreshConversations(false);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  const latestOwnMsg = React.useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].senderId === me.id) return messages[i];
    }
    return null;
  }, [messages, me.id]);

  const seenByNames = React.useMemo(() => {
    if (!latestOwnMsg) return [];
    const sentAt = new Date(latestOwnMsg.createdAt).getTime();
    return members
      .filter((m) => m.userId !== me.id && m.lastReadAt && new Date(m.lastReadAt).getTime() >= sentAt)
      .map((m) => m.name);
  }, [latestOwnMsg, members, me.id]);

  const headerMenuItems: DropdownMenuOption[] = [
    ...(conversation.type === 'GROUP'
      ? [
          {
            id: 'add-member',
            label: 'Thêm thành viên',
            icon: <UserPlus size={14} strokeWidth={1.6} aria-hidden="true" />,
            onClick: () => setShowAddMember((v) => !v),
          },
        ]
      : []),
    {
      id: 'theme-cycle',
      label: 'Đổi màu bong bóng chat',
      icon: <Palette size={14} strokeWidth={1.6} aria-hidden="true" />,
      onClick: () =>
        setTheme((cur) => (cur === 'blue' ? 'purple' : cur === 'purple' ? 'emerald' : 'blue')),
    },
    {
      id: 'archive',
      label: conversation.archived ? 'Bỏ lưu trữ cuộc trò chuyện' : 'Lưu trữ cuộc trò chuyện',
      icon: conversation.archived ? (
        <ArchiveRestore size={14} strokeWidth={1.6} aria-hidden="true" />
      ) : (
        <Archive size={14} strokeWidth={1.6} aria-hidden="true" />
      ),
      onClick: () => {
        void ctx.setArchivedState(conversation.id, !conversation.archived).then(() => {
          toast.success(
            conversation.archived ? 'Đã bỏ lưu trữ cuộc trò chuyện' : 'Đã lưu trữ cuộc trò chuyện',
          );
        });
      },
    },
    { type: 'divider' },
    {
      id: 'clear',
      label: 'Xóa cuộc trò chuyện',
      icon: <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />,
      variant: 'destructive',
      onClick: () => setConfirmClear(true),
    },
  ];

  const typingList = Object.values(typingNames);

  return (
    <section
      className="qsocial-messenger-win"
      data-theme={theme}
      aria-label={`Trò chuyện với ${conversation.displayName}`}
    >
      <header className="qsocial-messenger-win-head">
        <div className="qsocial-messenger-win-user">
          <div style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
            <Avatar
              name={conversation.displayName}
              src={conversation.avatarUrl ?? undefined}
              size="sm"
              tooltip={false}
            />
            {ctx.socketConnected ? <span className="qsocial-messenger-online-dot" aria-hidden="true" /> : null}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="qsocial-messenger-win-title">{conversation.displayName}</div>
            <div className="qsocial-messenger-win-sub">
              {conversation.type === 'GROUP'
                ? `${members.length} thành viên`
                : ctx.socketConnected
                  ? 'Đang hoạt động'
                  : 'Trò chuyện nội bộ'}
            </div>
          </div>
        </div>

        <div className="qsocial-messenger-win-actions">
          <MoreMenu
            label={`Tùy chọn đoạn chat ${conversation.displayName}`}
            size="sm"
            alignment="end"
            items={headerMenuItems}
          />
          <button
            type="button"
            className="qsocial-messenger-icon-btn"
            aria-label={`Thu nhỏ đoạn chat ${conversation.displayName}`}
            title="Thu nhỏ"
            onClick={() => ctx.minimizeConversation(conversation.id)}
          >
            <Minus size={16} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="qsocial-messenger-icon-btn"
            aria-label={`Đóng đoạn chat ${conversation.displayName}`}
            title="Đóng đoạn chat"
            onClick={() => ctx.closeConversation(conversation.id)}
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </header>

      {showAddMember && conversation.type === 'GROUP' ? (
        <div className="qsocial-messenger-subbar">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <Text as="span" size="sm" weight="medium">
              Thêm vào nhóm
            </Text>
            <button
              type="button"
              className="qsocial-messenger-icon-btn"
              aria-label="Đóng thêm thành viên"
              onClick={() => setShowAddMember(false)}
            >
              <X size={14} />
            </button>
          </div>
          <TextInput
            type="text"
            size="sm"
            width="100%"
            label="Tìm đồng nghiệp thêm vào nhóm"
            isLabelHidden
            placeholder="Tìm đồng nghiệp..."
            value={addMemberQuery}
            onChange={setAddMemberQuery}
          />
          {addMemberResults.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {addMemberResults.slice(0, 5).map((u) => (
                <Button
                  key={u.id}
                  type="button"
                  variant="ghost"
                  size="sm"
                  label={`+ ${u.name}`}
                  onClick={() => {
                    void addChatMembers(conversation.id, [u.id]).then((updated) => {
                      setMembers(updated.members);
                      setAddMemberQuery('');
                      toast.success(`Đã thêm ${u.name} vào nhóm`);
                      void ctx.refreshConversations(false);
                    });
                  }}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        className="qsocial-chat-scroller qsocial-messenger-thread"
        role="log"
        aria-live="polite"
        aria-label={`Tin nhắn với ${conversation.displayName}`}
      >
        {loading ? (
          <div style={{ padding: 12 }}>
            <LoadingSkeleton rows={3} label="Đang tải tin nhắn" />
          </div>
        ) : messages.length === 0 ? (
          <div className="qsocial-messenger-empty">
            <Avatar
              name={conversation.displayName}
              src={conversation.avatarUrl ?? undefined}
              size="lg"
              tooltip={false}
            />
            <Text as="p" size="sm" weight="semibold">
              {conversation.displayName}
            </Text>
            <Text as="p" size="sm" color="secondary">
              Hãy gửi lời chào để bắt đầu trò chuyện.
            </Text>
          </div>
        ) : (
          <div className="qsocial-messenger-msg-list">
            {messages.map((msg, idx) => {
              const isOwn = msg.senderId === me.id;
              const isLatest = idx === messages.length - 1;
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const showTimeDivider =
                !prevMsg ||
                new Date(msg.createdAt).getTime() - new Date(prevMsg.createdAt).getTime() > 15 * 60 * 1000;

              const msgMenuItems: DropdownMenuOption[] = [
                {
                  id: 'delete-for-me',
                  label: 'Xóa phía tôi',
                  icon: <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />,
                  onClick: () => void handleDeleteForMe(msg),
                },
                ...(isOwn && !msg.revoked
                  ? [
                      {
                        id: 'revoke-everyone',
                        label: 'Thu hồi với mọi người',
                        icon: <Undo2 size={14} strokeWidth={1.6} aria-hidden="true" />,
                        variant: 'destructive' as const,
                        onClick: () => void handleRevokeEveryone(msg),
                      },
                    ]
                  : []),
              ];

              return (
                <React.Fragment key={msg.id}>
                  {showTimeDivider ? (
                    <div className="qsocial-messenger-time-divider">{formatShortTime(msg.createdAt)}</div>
                  ) : null}

                  <div
                    ref={isLatest ? latestMsgRef : undefined}
                    className={`qsocial-messenger-row${isOwn ? ' qsocial-messenger-row-own' : ''}${
                      isLatest ? ' qsocial-chat-msg-latest' : ''
                    }`}
                  >
                    {!isOwn ? (
                      <Avatar
                        name={msg.senderName}
                        src={msg.senderAvatarUrl ?? undefined}
                        size="sm"
                        tooltip={false}
                      />
                    ) : null}

                    <div className="qsocial-messenger-bubble-col">
                      {!isOwn && conversation.type === 'GROUP' ? (
                        <span className="qsocial-messenger-sender">{msg.senderName}</span>
                      ) : null}

                      <div
                        className={`qsocial-messenger-bubble${
                          msg.revoked
                            ? ' qsocial-messenger-bubble-revoked'
                            : isOwn
                              ? ' qsocial-messenger-bubble-own'
                              : ''
                        }`}
                        title={formatShortTime(msg.createdAt)}
                      >
                        {msg.revoked ? (
                          <span>Tin nhắn đã được thu hồi</span>
                        ) : (
                          <>
                            {msg.content ? <span>{msg.content}</span> : null}
                            {msg.media ? (
                              msg.media.kind === 'IMAGE' ? (
                                <button
                                  type="button"
                                  className="qsocial-messenger-media-btn"
                                  onClick={() =>
                                    setLightboxItems([
                                      {
                                        ...msg.media!,
                                        postId: null,
                                        albumId: null,
                                        sortOrder: 0,
                                        createdAt: msg.createdAt,
                                      },
                                    ])
                                  }
                                >
                                  <img
                                    src={msg.media.url}
                                    alt={msg.media.fileName}
                                    className="qsocial-messenger-media-img"
                                    loading="lazy"
                                  />
                                </button>
                              ) : msg.media.kind === 'VIDEO' ? (
                                <video
                                  src={msg.media.url}
                                  controls
                                  preload="metadata"
                                  className="qsocial-messenger-media-img"
                                />
                              ) : (
                                <a
                                  href={msg.media.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="qsocial-file-link"
                                >
                                  {msg.media.fileName}
                                </a>
                              )
                            ) : null}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="qsocial-messenger-msg-more">
                      <MoreMenu
                        label="Tùy chọn tin nhắn"
                        size="sm"
                        alignment={isOwn ? 'end' : 'start'}
                        items={msgMenuItems}
                      />
                    </div>
                  </div>
                </React.Fragment>
              );
            })}

            {seenByNames.length > 0 ? (
              <div className="qsocial-messenger-seen">Đã xem bởi {seenByNames.join(', ')}</div>
            ) : latestOwnMsg ? (
              <div className="qsocial-messenger-seen">Đã gửi</div>
            ) : null}

            {typingList.length > 0 ? (
              <div className="qsocial-messenger-typing">{typingList.join(', ')} đang nhập...</div>
            ) : null}
          </div>
        )}
      </div>

      {pendingMedia ? (
        <div className="qsocial-messenger-attach-bar">
          <Text as="span" size="sm">
            Đính kèm: {pendingMedia.fileName}
          </Text>
          <button
            type="button"
            className="qsocial-messenger-icon-btn"
            aria-label="Gỡ tệp đính kèm"
            onClick={() => setPendingMedia(null)}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      <form
        ref={formRef}
        className="qsocial-messenger-foot"
        onSubmit={(e) => {
          e.preventDefault();
          void sendPayload(draft, pendingMedia);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/mp4,video/webm,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
          onChange={handleFilePicked}
          style={{ display: 'none' }}
          aria-label="Đính kèm ảnh hoặc tệp"
        />

        <button
          type="button"
          className="qsocial-messenger-foot-btn"
          aria-label="Đính kèm ảnh hoặc tệp"
          title="Đính kèm ảnh/tệp"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus size={18} strokeWidth={1.7} aria-hidden="true" />
        </button>

        <div className="qsocial-messenger-input-wrap">
          <label htmlFor={inputId} className="qsocial-sr-only">
            Nhập tin nhắn tới {conversation.displayName}
          </label>
          <textarea
            id={inputId}
            className="qsocial-messenger-input"
            rows={1}
            placeholder="Aa"
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
                  return;
                }
                formRef.current?.requestSubmit();
              }
            }}
          />
          <button
            type="button"
            className="qsocial-messenger-foot-btn"
            aria-label="Chọn biểu tượng cảm xúc"
            {...(supportsNativePopover
              ? ({ popoverTarget: emojiPopoverId } as React.ButtonHTMLAttributes<HTMLButtonElement>)
              : {
                  'aria-expanded': emojiFallbackOpen,
                  onClick: () => setEmojiFallbackOpen((open) => !open),
                })}
          >
            <Smile size={17} strokeWidth={1.7} aria-hidden="true" />
          </button>
          <div
            ref={emojiPanelRef}
            id={emojiPopoverId}
            role="group"
            aria-label="Chọn biểu tượng cảm xúc"
            {...(supportsNativePopover ? { popover: 'auto' } : {})}
            className={`qsocial-reaction-popover${
              !supportsNativePopover && emojiFallbackOpen ? ' qsocial-reaction-popover-open' : ''
            }`}
          >
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="qsocial-reaction-option"
                onClick={() => {
                  setDraft((cur) => `${cur}${emoji}`);
                  closeEmojiPanel();
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>

        {draft.trim() || pendingMedia ? (
          <button
            type="submit"
            className="qsocial-messenger-foot-btn qsocial-messenger-send-btn"
            aria-label="Gửi tin nhắn"
            disabled={sending}
          >
            <Send size={17} strokeWidth={1.8} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className="qsocial-messenger-foot-btn qsocial-messenger-send-btn"
            aria-label="Gửi lượt thích nhanh"
            disabled={sending}
            onClick={() => void sendPayload('👍', null)}
          >
            <ThumbsUp size={17} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}
      </form>

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Xóa cuộc trò chuyện"
        description="Toàn bộ lịch sử cuộc trò chuyện này sẽ bị xóa ở phía bạn và không ảnh hưởng tới người khác."
        confirmLabel="Xóa phía tôi"
        destructive
        onConfirm={() => {
          void ctx.clearHistoryState(conversation.id).then(() => {
            setConfirmClear(false);
            toast.success('Đã xóa lịch sử cuộc trò chuyện ở phía bạn');
          });
        }}
      />

      {lightboxItems ? (
        <MediaLightbox
          items={lightboxItems}
          activeIndex={0}
          onClose={() => setLightboxItems(null)}
          onChangeIndex={() => {
            /* single media preview */
          }}
        />
      ) : null}
    </section>
  );
}

/** Floating "Tin nhắn mới" composer popup window (opened by clicking the Compose FAB). */
function FloatingComposeWindow() {
  const ctx = useMessenger()!;
  const me = ctx.me!;

  const [mode, setMode] = React.useState<'DIRECT' | 'GROUP'>('DIRECT');
  const [groupTitle, setGroupTitle] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<SocialMentionCandidate[]>([]);
  const [selected, setSelected] = React.useState<SocialMentionCandidate[]>([]);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchSocialMentions(query.trim()).then((items) => {
        if (!cancelled) {
          setResults(items.filter((u) => u.id !== me.id));
        }
      });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, me.id]);

  async function handleStart(event: React.FormEvent) {
    event.preventDefault();
    if (selected.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await ctx.createNewConversation({
        type: mode,
        title: mode === 'GROUP' ? groupTitle.trim() || undefined : undefined,
        memberIds: selected.map((u) => u.id),
      });
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="qsocial-messenger-win" aria-label="Tin nhắn mới">
      <header className="qsocial-messenger-win-head">
        <Text as="span" size="sm" weight="semibold">
          Tin nhắn mới
        </Text>
        <button
          type="button"
          className="qsocial-messenger-icon-btn"
          aria-label="Đóng tin nhắn mới"
          onClick={ctx.closeCompose}
        >
          <X size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>

      <form
        onSubmit={handleStart}
        style={{
          display: 'grid',
          gridTemplateRows: 'auto minmax(0, 1fr) auto',
          minHeight: 0,
          flex: 1,
        }}
      >
        <div style={{ padding: 10, borderBottom: '1px solid var(--color-border, #e4e4e7)', display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              type="button"
              size="sm"
              variant={mode === 'DIRECT' ? 'primary' : 'ghost'}
              label="Nhắn 1-1"
              onClick={() => {
                setMode('DIRECT');
                setSelected((cur) => cur.slice(0, 1));
              }}
            />
            <Button
              type="button"
              size="sm"
              variant={mode === 'GROUP' ? 'primary' : 'ghost'}
              label="Nhóm chat"
              icon={<Users size={13} strokeWidth={1.6} aria-hidden="true" />}
              onClick={() => setMode('GROUP')}
            />
          </div>

          {mode === 'GROUP' ? (
            <TextInput
              type="text"
              size="sm"
              width="100%"
              label="Tên nhóm trò chuyện"
              isLabelHidden
              placeholder="Tên nhóm chat..."
              value={groupTitle}
              onChange={setGroupTitle}
            />
          ) : null}

          <TextInput
            type="text"
            size="sm"
            width="100%"
            label="Đến đồng nghiệp"
            isLabelHidden
            placeholder="Đến: Tìm tên đồng nghiệp"
            value={query}
            onChange={setQuery}
          />

          {selected.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {selected.map((u) => (
                <Badge key={u.id} variant="info" label={u.name} />
              ))}
            </div>
          ) : null}
        </div>

        <div className="qsocial-chat-scroller" style={{ padding: 8 }}>
          {results.map((u) => {
            const picked = selected.some((s) => s.id === u.id);
            return (
              <button
                key={u.id}
                type="button"
                className={`qsocial-chat-conv-btn${picked ? ' qsocial-chat-conv-btn-active' : ''}`}
                onClick={() => {
                  if (mode === 'DIRECT') {
                    void ctx.createNewConversation({ type: 'DIRECT', memberIds: [u.id] });
                  } else {
                    setSelected((cur) =>
                      picked ? cur.filter((x) => x.id !== u.id) : [...cur, u],
                    );
                  }
                }}
              >
                <Avatar name={u.name} src={u.avatarUrl ?? undefined} size="sm" tooltip={false} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Text as="span" size="sm" weight="medium">
                    {u.name}
                  </Text>
                  {u.departmentName ? (
                    <Text as="span" size="sm" color="secondary" style={{ display: 'block' }}>
                      {u.departmentName}
                    </Text>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>

        {mode === 'GROUP' ? (
          <div style={{ padding: 10, borderTop: '1px solid var(--color-border, #e4e4e7)' }}>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              width="100%"
              label={submitting ? 'Đang tạo...' : 'Tạo nhóm chat'}
              isDisabled={selected.length === 0 || submitting}
            />
          </div>
        ) : null}
      </form>
    </section>
  );
}

/** Bottom-right Facebook Messenger dock: up to 3 floating chat windows + Chat Heads stack + Compose FAB. */
export function MessengerDock() {
  const ctx = useMessenger();
  if (!ctx?.me) return null;

  const convMap = new Map<string, ChatConversationItem>();
  for (const c of ctx.conversations) convMap.set(c.id, c);
  for (const c of ctx.archivedConversations) {
    if (!convMap.has(c.id)) convMap.set(c.id, c);
  }

  const openConversations = ctx.openIds
    .map((id) => convMap.get(id))
    .filter((c): c is ChatConversationItem => Boolean(c));

  const minimizedConversations = ctx.minimizedIds
    .map((id) => convMap.get(id))
    .filter((c): c is ChatConversationItem => Boolean(c));

  return (
    <div className="qsocial-messenger-dock" aria-label="Cửa sổ trò chuyện Messenger">
      <div className="qsocial-messenger-windows">
        {openConversations.map((conv) => (
          <FloatingChatWindow key={conv.id} conversation={conv} />
        ))}
        {ctx.composeOpen ? <FloatingComposeWindow /> : null}
      </div>

      <div className="qsocial-messenger-heads">
        {minimizedConversations.map((conv) => (
          <div key={conv.id} className="qsocial-chat-head-wrap">
            <button
              type="button"
              className="qsocial-chat-head-btn"
              aria-label={`Mở đoạn chat ${conv.displayName}`}
              title={conv.displayName}
              onClick={() => ctx.openConversation(conv.id)}
            >
              <Avatar name={conv.displayName} src={conv.avatarUrl ?? undefined} size="lg" tooltip={false} />
              {conv.unreadCount > 0 ? (
                <span className="qsocial-chat-head-unread">{conv.unreadCount}</span>
              ) : null}
            </button>
            <button
              type="button"
              className="qsocial-chat-head-close"
              aria-label={`Đóng bong bóng ${conv.displayName}`}
              onClick={() => ctx.closeConversation(conv.id)}
            >
              <X size={11} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>
        ))}

        <button
          type="button"
          className="qsocial-chat-compose-fab"
          aria-label="Tin nhắn mới"
          title="Tin nhắn mới"
          onClick={() => (ctx.composeOpen ? ctx.closeCompose() : ctx.openCompose())}
        >
          <SquarePen size={20} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
