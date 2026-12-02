'use client';

import * as React from 'react';
import { Badge, type BadgeVariant } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import { KpiGrid, type KpiItem, type KpiTone } from '../ui';

export interface TaskSummaryStripProps {
  items: ReadonlyArray<KpiItem>;
  ariaLabel: string;
}

const TONE_TO_BADGE: Record<KpiTone, BadgeVariant> = {
  neutral: 'neutral',
  accent: 'info',
  info: 'info',
  success: 'success',
  warning: 'warning',
  error: 'error',
};

const summaryStyles = stylex.create({
  wrapper: {
    width: '100%',
    minWidth: 0,
  },
  barCard: {
    width: '100%',
    minWidth: 0,
    paddingBlock: spacingVars['--spacing-2'],
    paddingInline: spacingVars['--spacing-3'],
  },
  metrics: {
    minWidth: 0,
    flexGrow: 1,
  },
});

/**
 * Compact 1-row metric bar that keeps task lists above the fold while letting
 * users expand the full 4-card KPI breakdown on demand.
 */
export function TaskSummaryStrip({ items, ariaLabel }: TaskSummaryStripProps) {
  const [expanded, setExpanded] = React.useState(false);

  return (
    <VStack gap={3} xstyle={summaryStyles.wrapper}>
      <Card padding={0} xstyle={summaryStyles.barCard}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap" role="region" aria-label={ariaLabel}>
          <HStack gap={3} vAlign="center" wrap="wrap" xstyle={summaryStyles.metrics}>
            {items.map((item, idx) => (
              <HStack key={item.id ?? idx} gap={1} vAlign="center">
                <Text size="sm" color="secondary">
                  {item.label}:
                </Text>
                <Badge
                  variant={TONE_TO_BADGE[item.tone ?? 'neutral']}
                  label={String(item.value)}
                />
              </HStack>
            ))}
          </HStack>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            label={expanded ? 'Thu gọn số liệu' : 'Xem chi tiết số liệu'}
            icon={
              expanded ? (
                <ChevronUp size={15} strokeWidth={1.6} aria-hidden="true" />
              ) : (
                <BarChart3 size={15} strokeWidth={1.6} aria-hidden="true" />
              )
            }
            endContent={
              expanded ? undefined : (
                <ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" />
              )
            }
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          />
        </HStack>
      </Card>

      {expanded ? <KpiGrid ariaLabel={`${ariaLabel} chi tiết`} items={items} /> : null}
    </VStack>
  );
}
