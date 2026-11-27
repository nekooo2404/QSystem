'use client';

import * as React from 'react';
import { Cake, MessageCircle } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { listSocialBirthdays, type SocialBirthdayItem } from '../../lib/adapters/social.adapter';
import { useMessenger } from './MessengerDock';

export interface BirthdayWidgetProps {
  meId: string;
}

export function BirthdayWidget({ meId }: BirthdayWidgetProps) {
  const messenger = useMessenger();
  const [birthdays, setBirthdays] = React.useState<SocialBirthdayItem[]>([]);

  React.useEffect(() => {
    void listSocialBirthdays(14).then(
      (list) => setBirthdays(list),
      () => {
        /* ignore */
      },
    );
  }, []);

  return (
    <Card padding={4}>
      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Cake size={16} strokeWidth={1.7} aria-hidden="true" />
          <Heading level={3}>Sinh nhật đồng nghiệp</Heading>
        </div>

        {birthdays.length === 0 ? (
          <Text as="p" size="sm" color="secondary">
            Không có sinh nhật đồng nghiệp nào trong 14 ngày tới.
          </Text>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {birthdays.slice(0, 6).map((b) => (
              <div
                key={b.userId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <Avatar name={b.name} src={b.avatarUrl ?? undefined} size="sm" tooltip={false} />
                  <div style={{ minWidth: 0 }}>
                    <Text as="span" size="sm" weight="semibold" style={{ display: 'block' }}>
                      {b.name}
                    </Text>
                    <Text as="span" size="sm" color="secondary">
                      {b.isToday
                        ? 'Sinh nhật hôm nay'
                        : `Ngày ${String(b.birthDay).padStart(2, '0')}/${String(b.birthMonth).padStart(2, '0')} · còn ${b.daysUntil} ngày`}
                    </Text>
                  </div>
                </div>

                {b.userId !== meId && messenger ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    label="Chúc mừng"
                    icon={<MessageCircle size={13} />}
                    onClick={() => void messenger.openDirectWithUser(b.userId)}
                  />
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
