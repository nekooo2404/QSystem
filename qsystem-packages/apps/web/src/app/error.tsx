'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { routeBoundaryStyles } from './route-boundaries.styles';

export interface RouteErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function RouteError({ error, reset }: RouteErrorProps) {
  React.useEffect(() => {
    // Emit structured metadata without exposing secrets or raw stack traces in UI.
    console.error('[qsystem:route-error]', {
      digest: error.digest ?? null,
      message: error.message,
    });
  }, [error]);

  return (
    <main {...stylex.props(routeBoundaryStyles.viewport)}>
      <Center minHeight="100dvh" padding={6}>
        <Card padding={6} xstyle={routeBoundaryStyles.card}>
          <section role="alert" aria-labelledby="route-error-title">
            <VStack gap={4}>
              <HStack gap={2} vAlign="center">
                <span aria-hidden="true" {...stylex.props(routeBoundaryStyles.errorBadge)}>
                  <AlertTriangle size={18} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span {...stylex.props(routeBoundaryStyles.brandName)}>QSystem</span>
              </HStack>

              <VStack gap={2}>
                <Heading level={1} id="route-error-title">
                  Đã xảy ra sự cố ngoài ý muốn
                </Heading>
                <Text as="p" color="secondary">
                  Không gian làm việc gặp lỗi khi xử lý yêu cầu hiện tại. Vui lòng thử lại hoặc quay về trang chủ.
                </Text>
                {error.digest ? (
                  <Banner
                    status="error"
                    title={
                      <Text as="span" size="sm" color="secondary">
                        Mã tra cứu sự cố:{' '}
                        <code {...stylex.props(routeBoundaryStyles.digestCode)}>
                          {error.digest}
                        </code>
                      </Text>
                    }
                  />
                ) : null}
              </VStack>

              <HStack gap={3} wrap="wrap" xstyle={routeBoundaryStyles.actionsRow}>
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  label="Thử lại"
                  icon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />}
                  onClick={() => reset()}
                />
                <Button
                  as={Link}
                  href="/"
                  variant="secondary"
                  size="md"
                  label="Về trang chủ"
                  icon={<Home size={16} strokeWidth={1.5} aria-hidden="true" />}
                />
              </HStack>
            </VStack>
          </section>
        </Card>
      </Center>
    </main>
  );
}
