'use client';

import * as React from 'react';
import { Archive, MessageCircle, SquarePen } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { borderVars, colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { EmptyState, LoadingSkeleton, toast } from '../../../components/ui';
import { useMessenger } from './messenger-context.store';

const popoverStyles = stylex.create({
  triggerWrap: {
    position: 'relative',
    display: 'inline-flex',
  },
  body: {
    display: 'grid',
    gridTemplateRows: 'auto auto minmax(0, 1fr) auto',
    maxHeight: '440px',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-2'],
    paddingBlockStart: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-3'],
    paddingBlockEnd: spacingVars['--spacing-2'],
  },
  filterBox: {
    paddingBlockStart: spacingVars['--spacing-0'],
    paddingInline: spacingVars['--spacing-3'],
    paddingBlockEnd: spacingVars['--spacing-3'],
    display: 'grid',
    gap: spacingVars['--spacing-2'],
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
  },
  scroller: {
    maxHeight: '280px',
    overflowY: 'auto',
  },
  paddedState: {
    padding: spacingVars['--spacing-4'],
  },
  convMeta: {
    minWidth: 0,
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
  },
  ellipsisText: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
});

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
    <div {...stylex.props(popoverStyles.body)}>
      <div {...stylex.props(popoverStyles.header)}>
        <HStack align="center" gap={2}>
          <Text size="base" weight="semibold">
            Đoạn chat
          </Text>
          {ctx.totalUnread > 0 ? <Badge variant="info" label={ctx.totalUnread} /> : null}
        </HStack>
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

      <div {...stylex.props(popoverStyles.filterBox)}>
        <HStack gap={1.5}>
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
        </HStack>
        <TextInput
          type="text"
          size="sm"
          width="100%"
          label="Tìm đoạn chat"
          isLabelHidden
          placeholder="Tìm đoạn chat"
          value={search}
          onChange={setSearch}
        />
      </div>

      <div {...stylex.props(popoverStyles.scroller)}>
        {ctx.loading ? (
          <div {...stylex.props(popoverStyles.paddedState)}>
            <LoadingSkeleton rows={3} label="Đang tải đoạn chat" />
          </div>
        ) : filtered.length === 0 ? (
          <div {...stylex.props(popoverStyles.paddedState)}>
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
                    void ctx
                      .setArchivedState(conv.id, false)
                      .then(() => ctx.openConversation(conv.id))
                      .catch(() => toast.error('Không khôi phục được đoạn chat'));
                  } else {
                    ctx.openConversation(conv.id);
                  }
                }}
              >
                <Avatar name={conv.displayName} src={conv.avatarUrl ?? undefined} size="md" tooltip={false} />
                <div {...stylex.props(popoverStyles.convMeta)}>
                  <HStack align="center" justify="between" gap={1.5}>
                    <Text
                      as="span"
                      size="sm"
                      weight={conv.unreadCount > 0 ? 'semibold' : 'medium'}
                      xstyle={popoverStyles.ellipsisText}
                    >
                      {conv.displayName}
                    </Text>
                    {conv.unreadCount > 0 ? <Badge variant="info" label={String(conv.unreadCount)} /> : null}
                  </HStack>
                  <Text
                    as="span"
                    size="sm"
                    color="secondary"
                    xstyle={popoverStyles.ellipsisText}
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
    <VStack xstyle={popoverStyles.triggerWrap}>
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
    </VStack>
  );
}

/** Individual Facebook-style floating chat popup window anchored bottom-right. */
