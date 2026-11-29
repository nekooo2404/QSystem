'use client';

import * as React from 'react';
import type { MeResponse } from '@qsystem/contracts';
import type {
  ChatConversationItem,
  ChatMessageItem,
} from '../../../lib/adapters/social-chat.adapter';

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

export const MessengerContext = React.createContext<MessengerContextValue | null>(null);

export function useMessenger(): MessengerContextValue | null {
  return React.useContext(MessengerContext);
}
