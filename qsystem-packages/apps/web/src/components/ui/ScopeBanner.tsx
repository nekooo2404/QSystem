'use client';

import type { ReactNode } from 'react';

export interface ScopeBannerProps {
  label: string;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}

export function ScopeBanner({
  label,
  action,
  icon,
  className = '',
}: ScopeBannerProps) {
  return (
    <div className={`qts-scope-banner ${className}`.trim()} role="status" aria-live="polite">
      <div className="qts-scope-banner__content">
        {icon ? <span className="qts-scope-banner__icon" aria-hidden="true">{icon}</span> : null}
        <span className="qts-scope-banner__label">{label}</span>
      </div>
      {action ? <div className="qts-scope-banner__action">{action}</div> : null}
    </div>
  );
}
