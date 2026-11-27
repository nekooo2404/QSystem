'use client';

import * as React from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { toast } from '../ui';
import {
  listChatFriendsPresence,
  type ChatFriendPresenceItem,
} from '../../lib/adapters/social-chat.adapter';
import { useMessenger } from './MessengerDock';

export function FriendsContactsWidget() {
  const messenger = useMessenger();
  const [friends, setFriends] = React.useState<ChatFriendPresenceItem[]>([]);
  const [loaded, setLoaded] = React.useState(false);

  const loadFriends = React.useCallback(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    void listChatFriendsPresence({ priority: 'low' }).then(
      (list) => {
        setFriends(list);
        setLoaded(true);
      },
      () => {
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
          <Heading level={2}>Người liên hệ</Heading>
          <Text as="span" size="sm" color="secondary" hasTabularNumbers>
            {friends.filter((f) => f.online).length}/{friends.length}
          </Text>
        </div>

        {loaded && friends.length === 0 ? (
          <Text as="p" size="sm" color="secondary">
            Chưa có bạn bè nào. Hãy kết bạn ở tab Bạn bè để trò chuyện nhanh tại đây.
          </Text>
        ) : (
          <ul className="qsocial-contacts-list">
            {friends.map((friend) => (
              <li key={friend.id}>
                <button
                  type="button"
                  className="qsocial-contact-btn"
                  onClick={() => {
                    if (!messenger) return;
                    void messenger.openDirectWithUser(friend.id).catch(() => {
                      toast.error('Không mở được cửa sổ trò chuyện');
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
      </section>
    </Card>
  );
}
