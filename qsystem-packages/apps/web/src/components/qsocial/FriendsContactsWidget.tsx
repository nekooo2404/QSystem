'use client';

import * as React from 'react';
import { Users } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { EmptyState, toast } from '../ui';
import {
  listChatFriendsPresence,
  type ChatFriendPresenceItem,
} from '../../lib/adapters/social-chat.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { useMessenger } from './MessengerDock';

export function FriendsContactsWidget() {
  const messenger = useMessenger();
  const [friends, setFriends] = React.useState<ChatFriendPresenceItem[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [loadFailed, setLoadFailed] = React.useState(false);

  const loadFriends = React.useCallback(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    void listChatFriendsPresence({ priority: 'low' }).then(
      (list) => {
        setFriends(list);
        setLoadFailed(false);
        setLoaded(true);
      },
      () => {
        setLoadFailed(true);
        setLoaded(true);
      },
    );
  }, []);

  React.useEffect(() => {
    loadFriends();
    const timer = setInterval(loadFriends, 30_000);
    const onVis = () => {
      if (!document.hidden) loadFriends();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [loadFriends]);

  return (
    <Card padding={4}>
      <section aria-label="Người liên hệ">
        <VStack gap={3}>
          <HStack justify="between" align="center" gap={2}>
            <Heading level={2}>Người liên hệ</Heading>
            <Text as="span" size="sm" color="secondary" hasTabularNumbers>
              {friends.filter((f) => f.online).length}/{friends.length}
            </Text>
          </HStack>

        {loadFailed && friends.length === 0 ? (
          <EmptyState
            inline
            icon={<Users size={18} strokeWidth={1.6} aria-hidden="true" />}
            title="Không tải được danh sách liên hệ"
            description="Kiểm tra kết nối mạng và thử tải lại."
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                label="Tải lại liên hệ"
                onClick={loadFriends}
              />
            }
          />
        ) : loaded && friends.length === 0 ? (
          <EmptyState
            inline
            icon={<Users size={18} strokeWidth={1.6} aria-hidden="true" />}
            title="Chưa có liên hệ"
            description="Bạn chưa có bạn bè trong danh sách liên hệ."
          />
        ) : (
          <ul className="qsocial-contacts-list">
            {friends.map((friend) => (
              <li key={friend.id}>
                <button
                  type="button"
                  className="qsocial-contact-btn"
                  onClick={() => {
                    if (!messenger) return;
                    void messenger.openDirectWithUser(friend.id).catch((err: unknown) => {
                      toast.error(
                        err instanceof ApiError
                          ? humanizeApiError(err.code, err.status)
                          : 'Không mở được cửa sổ trò chuyện',
                      );
                    });
                  }}
                >
                  <span className="qsocial-contact-avatar-wrap">
                    <Avatar
                      name={friend.name}
                      src={friend.avatarUrl ?? undefined}
                      size="sm"
                      tooltip={false}
                    />
                    <span
                      className={`qsocial-presence-dot ${
                        friend.online ? 'qsocial-presence-online' : 'qsocial-presence-offline'
                      }`}
                      aria-label={friend.online ? 'Đang hoạt động' : 'Ngoại tuyến'}
                      title={friend.online ? 'Đang hoạt động' : 'Ngoại tuyến'}
                    />
                  </span>
                  <span className="qsocial-contact-meta">
                    <Text as="span" size="sm" weight="medium" color="primary">
                      {friend.name}
                    </Text>
                    <Text as="span" size="sm" color="secondary">
                      {friend.online ? 'Đang hoạt động' : 'Ngoại tuyến'}
                    </Text>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        </VStack>
      </section>
    </Card>
  );
}
