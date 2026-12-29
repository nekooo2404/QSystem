'use client';

import type { ReactNode } from 'react';
import type { StatusTone } from '../../domain/task-filters';

export interface StatusBadgeProps {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
}

export function StatusBadge({
  tone = 'neutral',
  children,
  className = '',
}: StatusBadgeProps) {
  return (
    <span className={`qts-status-badge qts-status-badge--${tone} ${className}`.trim()}>
      {children}
    </span>
  );
}
