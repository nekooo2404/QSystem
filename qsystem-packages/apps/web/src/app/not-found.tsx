'use client';

import Link from 'next/link';
import { ArrowLeft, Compass } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { routeBoundaryStyles } from './route-boundaries.styles';

export default function NotFound() {
  return (
    <main {...stylex.props(routeBoundaryStyles.viewport)}>
      <Center minHeight="100dvh" padding={6}>
        <Card padding={6} xstyle={routeBoundaryStyles.card}>
          <section aria-labelledby="not-found-title">
            <VStack gap={4}>
              <HStack gap={3} vAlign="center" hAlign="between">
                <HStack gap={2} vAlign="center">
                  <span aria-hidden="true" {...stylex.props(routeBoundaryStyles.brandBadge)}>
                    Q
                  </span>
                  <span {...stylex.props(routeBoundaryStyles.brandName)}>QSystem</span>
                </HStack>
                <Badge label="404" variant="neutral" />
              </HStack>

              <VStack gap={2}>
                <Heading level={1} id="not-found-title">
                  Không tìm thấy trang
                </Heading>
                <Text as="p" color="secondary">
                  Đường dẫn bạn truy cập không tồn tại, đã được di chuyển hoặc không còn hiệu lực.
                </Text>
              </VStack>

              <HStack gap={3} wrap="wrap" xstyle={routeBoundaryStyles.actionsRow}>
                <Button
                  as={Link}
                  href="/"
                  variant="primary"
                  size="md"
                  label="Về không gian làm việc"
                  icon={<ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />}
                />
                <Button
                  as={Link}
                  href="/login"
                  variant="secondary"
                  size="md"
                  label="Đăng nhập"
                  icon={<Compass size={16} strokeWidth={1.5} aria-hidden="true" />}
                />
              </HStack>
            </VStack>
          </section>
        </Card>
      </Center>
    </main>
  );
}
