'use client';

import * as React from 'react';
import { SquarePen, X } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import type { ChatConversationItem } from '../../lib/adapters/social-chat.adapter';
import { FloatingChatWindow } from '../../features/social/messenger/FloatingChatWindow';
import { FloatingComposeWindow } from '../../features/social/messenger/FloatingComposeWindow';
import {
  MessengerProvider,
  useMessenger,
  type MessengerContextValue,
} from '../../features/social/messenger/MessengerContext';
import { MessengerHeaderPopover } from '../../features/social/messenger/MessengerHeaderPopover';

export { MessengerHeaderPopover, MessengerProvider, useMessenger, type MessengerContextValue };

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

