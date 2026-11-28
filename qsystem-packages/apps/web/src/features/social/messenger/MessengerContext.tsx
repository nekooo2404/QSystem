'use client';

import * as React from 'react';
import type { MeResponse } from '@qsystem/contracts';
import type { Socket } from 'socket.io-client';
import { toast } from '../../../components/ui';
import {
  clearChatHistory,
  connectSocialChatSocket,
  createChatConversation,
  listChatConversations,
  markChatRead,
  setChatArchived,
  type ChatConversationItem,
  type ChatMessageItem,
} from '../../../lib/adapters/social-chat.adapter';
import { MessengerDock } from '../../../components/qsocial/MessengerDock';
import { errMsg, MAX_OPEN_WINDOWS } from './messenger.utils';

export interface MessengerContextValue {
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
    const onOffline = () => setSocketConnected(false);
    const onOnline = () => {
      if (socket.disconnected) socket.connect();
      void refreshConversations(false);
    };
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
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    socket.on('chat:message_created', onAnyChatUpdate);
    socket.on('chat:message_revoked', onAnyChatUpdate);
    socket.on('chat:message_hidden', onAnyChatUpdate);
    socket.on('chat:conversation_cleared', onAnyChatUpdate);
    socket.on('chat:conversation_updated', onAnyChatUpdate);
    socket.on('chat:read', onAnyChatUpdate);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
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
