'use client';

import type { ReactNode } from 'react';
import { MotionConfig } from 'motion/react';

export const APPLE_SPRING_DEFAULT = {
  type: 'spring' as const,
  bounce: 0,
  duration: 0.35,
};

export const APPLE_SPRING_SHEET = {
  type: 'spring' as const,
  bounce: 0.18,
  duration: 0.4,
};

export const APPLE_TAP_SCALE = { scale: 0.97 };

export interface MotionProviderProps {
  children: ReactNode;
}

export function MotionProvider({ children }: MotionProviderProps) {
  return (
    <MotionConfig reducedMotion="user" transition={APPLE_SPRING_DEFAULT}>
      {children}
    </MotionConfig>
  );
}
