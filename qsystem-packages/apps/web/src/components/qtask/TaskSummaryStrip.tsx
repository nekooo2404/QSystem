'use client';

import * as React from 'react';
import { KpiGrid, type KpiItem } from '../ui';

export interface TaskSummaryStripProps {
  items: ReadonlyArray<KpiItem>;
  ariaLabel: string;
}

/**
 * Single-surface unified KPI strip for QTask workspaces — shows all key counts
 * cleanly in one scannable horizontal row without duplicating metrics or hiding
 * them behind an extra toggle bar.
 */
export function TaskSummaryStrip({ items, ariaLabel }: TaskSummaryStripProps) {
  return <KpiGrid ariaLabel={ariaLabel} items={items} />;
}
