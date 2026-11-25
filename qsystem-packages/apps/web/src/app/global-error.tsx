'use client';

import * as React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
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

export interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

const THEME_RESTORE = `(function(){try{var p=localStorage.getItem('qsystem-theme');var t=p==='light'?'light':p==='system'?(window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):'dark';document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

const RESILIENT_TOKEN_FALLBACKS = `
  :root {
    color-scheme: dark light;
    --font-family-body: 'IBM Plex Sans', system-ui, -apple-system, sans-serif;
    --font-family-heading: 'Be Vietnam Pro', system-ui, -apple-system, sans-serif;
    --font-family-code: 'IBM Plex Mono', ui-monospace, monospace;
    --color-background-body: light-dark(Canvas, Canvas);
    --color-background-card: light-dark(Canvas, Canvas);
    --color-background-surface: light-dark(Canvas, Canvas);
    --color-text-primary: light-dark(CanvasText, CanvasText);
    --color-text-secondary: light-dark(GrayText, GrayText);
    --color-accent: AccentColor;
    --color-on-accent: AccentColorText;
    --color-border: light-dark(color-mix(in srgb, CanvasText 14%, transparent), color-mix(in srgb, CanvasText 18%, transparent));
    --color-border-emphasized: light-dark(color-mix(in srgb, CanvasText 26%, transparent), color-mix(in srgb, CanvasText 30%, transparent));
    --color-error-muted: color-mix(in srgb, Mark 18%, transparent);
    --color-text-error: CanvasText;
    --spacing-1: 0.25rem;
    --spacing-2: 0.5rem;
    --spacing-3: 0.75rem;
    --spacing-4: 1rem;
    --spacing-6: 1.5rem;
    --radius-element: 8px;
    --radius-container: 12px;
    --border-width: 1px;
  }
  [data-theme='dark'] { color-scheme: dark; }
  [data-theme='light'] { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100dvh;
    background: var(--color-background-body);
    color: var(--color-text-primary);
    font-family: var(--font-family-body);
  }
`;

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  React.useEffect(() => {
    console.error('[qsystem:global-error]', {
      digest: error.digest ?? null,
      message: error.message,
    });
  }, [error]);

  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="dark light" />
        <title>QSystem — Khôi phục hệ thống</title>
        <script dangerouslySetInnerHTML={{ __html: THEME_RESTORE }} />
        <style>{RESILIENT_TOKEN_FALLBACKS}</style>
      </head>
      <body>
        <main {...stylex.props(routeBoundaryStyles.viewport)}>
          <Center minHeight="100dvh" padding={6}>
            <Card padding={6} xstyle={routeBoundaryStyles.card}>
              <section role="alert" aria-labelledby="global-error-title">
                <VStack gap={4}>
                  <HStack gap={2} vAlign="center">
                    <span aria-hidden="true" {...stylex.props(routeBoundaryStyles.errorBadge)}>
                      <AlertTriangle size={18} strokeWidth={1.5} aria-hidden="true" />
                    </span>
                    <span {...stylex.props(routeBoundaryStyles.brandName)}>QSystem</span>
                  </HStack>

                  <VStack gap={2}>
                    <Heading level={1} id="global-error-title">
                      Hệ thống đang khôi phục
                    </Heading>
                    <Text as="p" color="secondary">
                      Ứng dụng vừa gặp lỗi nghiêm trọng ở lớp gốc. Vui lòng tải lại ứng dụng hoặc quay về trang đăng nhập.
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
                      label="Tải lại ứng dụng"
                      icon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />}
                      onClick={() => reset()}
                    />
                    <Button
                      href="/login"
                      variant="secondary"
                      size="md"
                      label="Về trang đăng nhập"
                    />
                  </HStack>
                </VStack>
              </section>
            </Card>
          </Center>
        </main>
      </body>
    </html>
  );
}
