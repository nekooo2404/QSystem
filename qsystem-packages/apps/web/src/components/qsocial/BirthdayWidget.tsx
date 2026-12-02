'use client';

import * as React from 'react';
import { Cake, MessageCircle } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { toast } from '../ui';
import { listSocialBirthdays, type SocialBirthdayItem } from '../../lib/adapters/social.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { useMessenger } from './MessengerDock';

const birthdayStyles = stylex.create({
  rowMain: {
    display: 'flex',
    alignItems: 'center',
    gap: spacingVars['--spacing-2'],
    minWidth: 0,
  },
  metaCol: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
  },
});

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
      <VStack gap={3}>
        <HStack align="center" gap={2}>
          <Cake size={16} strokeWidth={1.7} aria-hidden="true" />
          <Heading level={3}>Sinh nhật đồng nghiệp</Heading>
        </HStack>

        {birthdays.length === 0 ? (
          <Text as="p" size="sm" color="secondary">
            Không có sinh nhật đồng nghiệp nào trong 14 ngày tới.
          </Text>
        ) : (
          <VStack gap={2}>
            {birthdays.slice(0, 6).map((b) => (
              <HStack key={b.userId} align="center" justify="between" gap={2}>
                <div {...stylex.props(birthdayStyles.rowMain)}>
                  <Avatar name={b.name} src={b.avatarUrl ?? undefined} size="sm" tooltip={false} />
                  <div {...stylex.props(birthdayStyles.metaCol)}>
                    <Text as="span" size="sm" weight="semibold" color="primary">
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
                    type="button"
                    variant="ghost"
                    size="sm"
                    label="Chúc mừng"
                    icon={<MessageCircle size={13} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() =>
                      void messenger.openDirectWithUser(b.userId).catch((err: unknown) => {
                        toast.error(
                          err instanceof ApiError
                            ? humanizeApiError(err.code, err.status)
                            : 'Không mở được cửa sổ trò chuyện',
                        );
                      })
                    }
                  />
                ) : null}
              </HStack>
            ))}
          </VStack>
        )}
      </VStack>
    </Card>
  );
}
