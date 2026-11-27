'use client';

import * as React from 'react';
import Link from 'next/link';
import { Bell, CheckCheck } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import * as stylex from '@stylexjs/stylex';
import {
  formatNotificationRelativeTime,
  notificationBody,
  notificationTitle,
  type NotificationItem,
} from '../../lib/adapters/notifications.adapter';
import { shellStyles } from './shell.styles';

const MAX_POPOVER_ITEMS = 6;

export interface NotificationPopoverProps {
  items: NotificationItem[];
  unread: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  markingAll?: boolean;
  onMarkRead: (item: NotificationItem) => void;
  onMarkAllRead: () => void;
}

/**
 * Anchored bell notification popup for the workspace top bar.
 * Opens on click instead of redirecting directly; offers a footer CTA to `/notifications`.
 */
export function NotificationPopover({
  items,
  unread,
  open,
  onOpenChange,
  markingAll = false,
  onMarkRead,
  onMarkAllRead,
}: NotificationPopoverProps) {
  const previewItems = items.slice(0, MAX_POPOVER_ITEMS);

  const popoverContent = (
    <div>
      <div {...stylex.props(shellStyles.notifPopoverHead)}>
        <div {...stylex.props(shellStyles.notifPopoverTitleRow)}>
          <Text size="base" weight="semibold">
            Thông báo
          </Text>
          {unread > 0 ? <Badge variant="info" label={unread} /> : null}
        </div>
        {unread > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            isDisabled={markingAll}
            icon={<CheckCheck size={14} strokeWidth={1.6} aria-hidden="true" />}
            label="Đánh dấu đã đọc"
            onClick={onMarkAllRead}
          />
        ) : null}
      </div>

      {previewItems.length === 0 ? (
        <div {...stylex.props(shellStyles.notifPopoverEmpty)}>
          <Text as="p" type="supporting" color="secondary">
            Hiện chưa có thông báo nào.
          </Text>
        </div>
      ) : (
        <ul aria-label="Thông báo gần đây" {...stylex.props(shellStyles.notifPopoverList)}>
          {previewItems.map((item) => {
            const isUnread = !item.readAt;
            const title = notificationTitle(item);
            const body = notificationBody(item);
            const timeLabel = formatNotificationRelativeTime(item.createdAt);

            return (
              <li key={item.id} {...stylex.props(shellStyles.notifPopoverItemWrap)}>
                <button
                  type="button"
                  onClick={() => onMarkRead(item)}
                  {...stylex.props(
                    shellStyles.notifPopoverItemBtn,
                    isUnread && shellStyles.notifPopoverItemUnread,
                  )}
                >
                  {isUnread ? (
                    <span {...stylex.props(shellStyles.notifPopoverStatusDot)} aria-hidden="true" />
                  ) : null}
                  <div {...stylex.props(shellStyles.notifPopoverItemBody)}>
                    <Text size="sm" weight={isUnread ? 'semibold' : 'medium'} maxLines={1}>
                      {title}
                    </Text>
                    {body ? (
                      <Text type="supporting" color="secondary" maxLines={2}>
                        {body}
                      </Text>
                    ) : null}
                    {timeLabel ? (
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {timeLabel}
                      </Text>
                    ) : null}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div {...stylex.props(shellStyles.notifPopoverFoot)}>
        <Button
          as={Link}
          href="/notifications"
          variant="secondary"
          size="sm"
          width="100%"
          label="Tất cả thông báo"
          onClick={() => onOpenChange(false)}
        />
      </div>
    </div>
  );

  return (
    <div {...stylex.props(shellStyles.notifWrap)}>
      <Popover
        isOpen={open}
        onOpenChange={onOpenChange}
        placement="below"
        alignment="end"
        width={360}
        padding={0}
        label="Thông báo"
        role="dialog"
        content={popoverContent}
      >
        <IconButton
          variant="ghost"
          size="sm"
          label={unread > 0 ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'}
          icon={<Bell size={18} strokeWidth={1.5} aria-hidden="true" />}
          xstyle={shellStyles.coarseTouchTarget}
        />
      </Popover>
      {unread > 0 ? <span {...stylex.props(shellStyles.notifDot)} aria-hidden="true" /> : null}
    </div>
  );
}
