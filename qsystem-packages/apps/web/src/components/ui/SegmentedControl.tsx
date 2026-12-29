'use client';

import { useId } from 'react';
import { motion } from 'motion/react';
import { APPLE_SPRING_DEFAULT, APPLE_TAP_SCALE } from './MotionProvider';

export interface SegmentedOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  layoutId?: string;
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  layoutId,
  className = '',
}: SegmentedControlProps<T>) {
  const autoId = useId();
  const pillId = layoutId ?? `qts-segmented-pill-${autoId}`;

  return (
    <div
      className={`qts-segmented ${className}`.trim()}
      role="tablist"
      aria-label={ariaLabel}
    >
      {options.map((option) => {
        const active = option.id === value;
        return (
          <motion.button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={active}
            whileTap={APPLE_TAP_SCALE}
            onClick={() => onChange(option.id)}
            className={`qts-segmented__item${active ? ' is-active' : ''}`}
          >
            {active ? (
              <motion.span
                layoutId={pillId}
                transition={APPLE_SPRING_DEFAULT}
                className="qts-segmented__pill"
                aria-hidden="true"
              />
            ) : null}
            <span className="qts-segmented__label">
              {option.label}
              {typeof option.count === 'number' ? (
                <span className="qts-segmented__count">{option.count}</span>
              ) : null}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
