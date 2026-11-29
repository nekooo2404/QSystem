'use client';

import * as React from 'react';
import { Archive, MessageCircle, SquarePen, Users } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { EmptyState, LoadingSkeleton } from '../../../components/ui';
import { useMessenger } from './messenger-context.store';
import { formatShortTime } from './messenger.utils';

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
