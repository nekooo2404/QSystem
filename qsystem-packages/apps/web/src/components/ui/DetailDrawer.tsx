'use client';

import * as React from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { borderVars, colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { X } from 'lucide-react';

export interface DetailDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  /** Breakpoint width (px) at which the drawer renders inline instead of a modal overlay. */
  desktopBreakpointPx?: number;
}

const styles = stylex.create({
  inlinePane: {
    width: 390,
    flexGrow: 0,
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    maxHeight: 'calc(100dvh - 96px)',
    overflow: 'hidden',
    alignSelf: 'flex-start',
    contain: 'layout style',
  },
  inlineHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-2'],
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-4'],
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
  },
  inlineHeading: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacingVars['--spacing-0-5'],
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
  },
  inlineSubtitle: {
    margin: 0,
  },
  inlineTitle: {
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  inlineHeaderActions: {
    flexShrink: 0,
  },
  inlineBody: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 0,
    overflowY: 'auto',
    padding: spacingVars['--spacing-4'],
  },
  inlineFooter: {
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-4'],
    borderTopWidth: borderVars['--border-width'],
    borderTopStyle: 'solid',
    borderTopColor: colorVars['--color-border'],
  },
});

function subscribeToResize(onStoreChange: () => void): () => void {
  window.addEventListener('resize', onStoreChange);
  return () => {
    window.removeEventListener('resize', onStoreChange);
  };
}

function getServerDesktopSnapshot(): boolean {
  return true;
}

export function useDesktopViewport(breakpointPx = 1280): boolean {
  const getSnapshot = React.useCallback(
    () => (typeof window === 'undefined' ? true : window.innerWidth >= breakpointPx),
    [breakpointPx],
  );

  return React.useSyncExternalStore(subscribeToResize, getSnapshot, getServerDesktopSnapshot);
}

/**
 * Dual-mode detail inspector:
 * - At `>= desktopBreakpointPx` (default 1280px), renders a non-modal inline `390px`
 *   split-pane (`role="region"`) so operators can keep scanning/clicking rows.
 * - Below `desktopBreakpointPx`, renders an Astryx modal `<Drawer>` (`role="dialog"`),
 *   closing on `Escape` or scrim interaction.
 */
export function DetailDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  headerActions,
  footer,
  children,
  desktopBreakpointPx = 1280,
}: DetailDrawerProps) {
  const isDesktop = useDesktopViewport(desktopBreakpointPx);
  const titleId = React.useId();

  if (isDesktop) {
    if (!open) return null;

    return (
      <Card
        padding={0}
        xstyle={styles.inlinePane}
        role="region"
        aria-labelledby={titleId}
      >
        <div {...stylex.props(styles.inlineHeader)}>
          <div {...stylex.props(styles.inlineHeading)}>
            {subtitle ? (
              <Text as="p" type="supporting" color="secondary" xstyle={styles.inlineSubtitle}>
                {subtitle}
              </Text>
            ) : null}
            <Heading level={2} id={titleId} xstyle={styles.inlineTitle}>
              {title}
            </Heading>
          </div>
          <HStack gap={1} vAlign="center" xstyle={styles.inlineHeaderActions}>
            {headerActions}
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              icon={<X size={16} strokeWidth={1.75} aria-hidden="true" />}
              label="Đóng chi tiết"
              onClick={() => onOpenChange(false)}
            />
          </HStack>
        </div>
        <div {...stylex.props(styles.inlineBody)}>{children}</div>
        {footer ? <div {...stylex.props(styles.inlineFooter)}>{footer}</div> : null}
      </Card>
    );
  }

  return (
    <Drawer
      isOpen={open}
      onOpenChange={onOpenChange}
      label={typeof title === 'string' ? title : 'Chi tiết'}
      width={390}
      hasScrim
    >
      <Layout
        header={
          <DrawerHeader
            title={title}
            subtitle={subtitle}
            endContent={headerActions}
            onOpenChange={onOpenChange}
            hasDivider
          />
        }
        content={<LayoutContent>{children}</LayoutContent>}
        footer={footer ? <LayoutFooter hasDivider>{footer}</LayoutFooter> : undefined}
      />
    </Drawer>
  );
}
