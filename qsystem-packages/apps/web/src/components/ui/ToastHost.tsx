'use client';

import * as React from 'react';
import { Toast } from '@astryxdesign/core/Toast';
import { HStack } from '@astryxdesign/core/HStack';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error' | 'default';
export type ToastPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';
export type ToastTheme = 'light' | 'dark' | 'system';

export interface ToastOptions {
  duration?: number;
  variant?: ToastVariant;
}

export interface ToastItem {
  id: number;
  message: React.ReactNode;
  variant: ToastVariant;
  /** Unset means "use the ToastRegion duration prop". */
  duration?: number;
}

type Listener = () => void;

let nextId = 1;
let toasts: ToastItem[] = [];
const listeners = new Set<Listener>();

function notify() {
  for (const listener of listeners) listener();
}

function push(message: React.ReactNode, variant: ToastVariant, options?: ToastOptions): number {
  const id = nextId++;
  const item: ToastItem = { id, message, variant, duration: options?.duration };
  toasts = [...toasts, item];
  if (typeof document !== 'undefined' && typeof message === 'string') {
    const ariaNotify = (
      document as Document & {
        ariaNotify?: (text: string, opts?: { priority?: string }) => void;
      }
    ).ariaNotify;
    if (typeof ariaNotify === 'function') {
      try {
        ariaNotify.call(document, message, {
          priority: variant === 'error' || variant === 'warning' ? 'high' : 'normal',
        });
      } catch {
        // Fallback to standard ARIA live roles on the toast wrapper.
      }
    }
  }
  notify();
  return id;
}

/**
 * Dismiss a single toast by id, or all active toasts when `id` is omitted.
 */
export function dismissToast(id?: number) {
  if (id === undefined) {
    toasts = [];
  } else {
    toasts = toasts.filter((item) => item.id !== id);
  }
  notify();
}

export interface ToastApi {
  (message: React.ReactNode, options?: ToastOptions): number;
  success(message: React.ReactNode, options?: ToastOptions): number;
  info(message: React.ReactNode, options?: ToastOptions): number;
  warning(message: React.ReactNode, options?: ToastOptions): number;
  error(message: React.ReactNode, options?: ToastOptions): number;
  dismiss(id?: number): void;
}

/**
 * Imperative toast API bridged onto Astryx `<Toast>` notifications.
 */
export const toast: ToastApi = Object.assign(
  (message: React.ReactNode, options?: ToastOptions) =>
    push(message, options?.variant ?? 'default', options),
  {
    success: (message: React.ReactNode, options?: ToastOptions) => push(message, 'success', options),
    info: (message: React.ReactNode, options?: ToastOptions) => push(message, 'info', options),
    warning: (message: React.ReactNode, options?: ToastOptions) => push(message, 'warning', options),
    error: (message: React.ReactNode, options?: ToastOptions) => push(message, 'error', options),
    dismiss: dismissToast,
  },
);

function getSnapshot(): ToastItem[] {
  return toasts;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function roleFor(variant: ToastVariant): 'status' | 'alert' {
  return variant === 'error' || variant === 'warning' ? 'alert' : 'status';
}

function VariantIcon({ variant }: { variant: ToastVariant }) {
  switch (variant) {
    case 'success':
      return <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />;
    case 'error':
      return <AlertCircle size={16} strokeWidth={1.75} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle size={16} strokeWidth={1.75} aria-hidden="true" />;
    case 'info':
      return <Info size={16} strokeWidth={1.75} aria-hidden="true" />;
    default:
      return null;
  }
}

const styles = stylex.create({
  region: {
    position: 'fixed',
    zIndex: 60,
    display: 'flex',
    flexDirection: 'column',
    gap: spacingVars['--spacing-2'],
    maxWidth: 'calc(100dvw - 32px)',
    width: 380,
    pointerEvents: 'none',
  },
  topLeft: {
    top: spacingVars['--spacing-4'],
    insetInlineStart: spacingVars['--spacing-4'],
  },
  topCenter: {
    top: spacingVars['--spacing-4'],
    left: '50%',
    transform: 'translateX(-50%)',
  },
  topRight: {
    top: spacingVars['--spacing-4'],
    insetInlineEnd: spacingVars['--spacing-4'],
  },
  bottomLeft: {
    bottom: spacingVars['--spacing-4'],
    insetInlineStart: spacingVars['--spacing-4'],
  },
  bottomCenter: {
    bottom: spacingVars['--spacing-4'],
    left: '50%',
    transform: 'translateX(-50%)',
  },
  bottomRight: {
    bottom: spacingVars['--spacing-4'],
    insetInlineEnd: spacingVars['--spacing-4'],
  },
  item: {
    pointerEvents: 'auto',
    width: '100%',
  },
  itemHidden: {
    display: 'none',
  },
  iconWrap: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
  },
});

const positionStyleMap: Record<ToastPosition, stylex.StyleXStyles> = {
  'top-left': styles.topLeft,
  'top-center': styles.topCenter,
  'top-right': styles.topRight,
  'bottom-left': styles.bottomLeft,
  'bottom-center': styles.bottomCenter,
  'bottom-right': styles.bottomRight,
};

export interface ToastRegionProps {
  position?: ToastPosition;
  theme?: ToastTheme;
  visibleToasts?: number;
  duration?: number;
  richColors?: boolean;
  closeButton?: boolean;
  expand?: boolean;
  xstyle?: stylex.StyleXStyles;
  className?: string;
}

/**
 * Accessible notification region rendering imperative `toast.*` items with Astryx `<Toast>`.
 */
export function ToastRegion({
  position = 'bottom-right',
  theme = 'system',
  visibleToasts = 3,
  duration = 4000,
  richColors,
  closeButton,
  expand,
  xstyle,
  className,
}: ToastRegionProps) {
  const items = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const maxVisible = Math.max(1, visibleToasts);
  const hiddenCount = Math.max(0, items.length - maxVisible);
  const regionProps = stylex.props(styles.region, positionStyleMap[position], xstyle);

  return (
    <div
      role="region"
      aria-label="Thông báo"
      data-position={position}
      data-theme={theme}
      data-rich-colors={richColors ? 'true' : undefined}
      data-close-button={closeButton ? 'true' : undefined}
      data-expand={expand ? 'true' : undefined}
      className={[regionProps.className, className].filter(Boolean).join(' ') || undefined}
      style={regionProps.style}
    >
      {items.map((item, index) => {
        const isHidden = index < hiddenCount;
        const resolvedDuration = item.duration ?? duration;
        const icon = <VariantIcon variant={item.variant} />;

        return (
          <div
            key={item.id}
            role={roleFor(item.variant)}
            aria-label={typeof item.message === 'string' ? item.message : undefined}
            data-variant={item.variant}
            hidden={isHidden}
            {...stylex.props(styles.item, isHidden && styles.itemHidden)}
          >
            <Toast
              type={item.variant === 'error' ? 'error' : 'info'}
              body={
                item.variant === 'default' ? (
                  item.message
                ) : (
                  <HStack gap={2} vAlign="center">
                    <span {...stylex.props(styles.iconWrap)}>{icon}</span>
                    <span>{item.message}</span>
                  </HStack>
                )
              }
              isAutoHide={resolvedDuration > 0}
              autoHideDuration={resolvedDuration}
              onDismiss={() => dismissToast(item.id)}
            />
          </div>
        );
      })}
    </div>
  );
}
