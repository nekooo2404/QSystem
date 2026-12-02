'use client';

import * as React from 'react';
import { HStack } from '@astryxdesign/core/HStack';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { EmptyState } from './PageState';

export type DonutBarVariant = 'accent' | 'success' | 'warning' | 'error' | 'neutral';

export interface DonutSegment {
  id: string;
  label: string;
  count: number;
  color: string;
  barVariant: DonutBarVariant;
}

export interface AccurateDonutChartProps {
  segments: ReadonlyArray<DonutSegment>;
  centerValue: React.ReactNode;
  centerLabel: string;
  emptyTitle?: string;
}

const RADIUS = 46;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * Multi-segment SVG donut chart whose arc lengths and legend percentages are
 * strictly proportional to the underlying counts.
 */
export function AccurateDonutChart({
  segments,
  centerValue,
  centerLabel,
  emptyTitle = 'Chưa có dữ liệu',
}: AccurateDonutChartProps) {
  const total = segments.reduce((sum, seg) => sum + Math.max(0, seg.count), 0);

  if (total === 0) {
    return <EmptyState inline title={emptyTitle} />;
  }

  let cumulativeLength = 0;
  const arcs = segments
    .filter((seg) => seg.count > 0)
    .map((seg) => {
      const length = (seg.count / total) * CIRCUMFERENCE;
      const offset = -cumulativeLength;
      cumulativeLength += length;
      return {
        ...seg,
        length,
        offset,
      };
    });

  return (
    <div className="sapphire-donut-layout">
      <div className="sapphire-donut-wrap" aria-hidden="true">
        <svg className="sapphire-donut-svg" viewBox="0 0 120 120">
          <circle
            cx="60"
            cy="60"
            r={RADIUS}
            fill="none"
            stroke="var(--color-track)"
            strokeWidth="12"
          />
          {arcs.map((arc) => (
            <circle
              key={arc.id}
              cx="60"
              cy="60"
              r={RADIUS}
              fill="none"
              stroke={arc.color}
              strokeWidth="12"
              strokeLinecap="butt"
              strokeDasharray={`${arc.length} ${CIRCUMFERENCE}`}
              strokeDashoffset={arc.offset}
            />
          ))}
        </svg>
        <div className="sapphire-donut-center">
          <Text as="span" type="large" weight="bold" hasTabularNumbers>
            {centerValue}
          </Text>
          <Text as="span" type="supporting" color="secondary">
            {centerLabel}
          </Text>
        </div>
      </div>

      <div className="sapphire-donut-legend">
        {segments.map((seg) => {
          const pct = Math.round((Math.max(0, seg.count) / total) * 100);
          return (
            <VStack key={seg.id} gap={1.5}>
              <HStack gap={2} hAlign="between" vAlign="center">
                <Text size="sm" color="secondary">
                  {seg.label}
                </Text>
                <Text size="sm" weight="semibold" hasTabularNumbers>
                  {`${seg.count} (${pct}%)`}
                </Text>
              </HStack>
              <ProgressBar
                label={`${seg.label}: ${seg.count} (${pct}%)`}
                isLabelHidden
                value={pct}
                max={100}
                variant={seg.barVariant}
              />
            </VStack>
          );
        })}
      </div>
    </div>
  );
}
