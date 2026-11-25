'use client';

import * as React from 'react';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import {
  ToastViewport,
  useToast,
  type ToastDismissFn,
  type ToastPosition as AstryxToastPosition,
} from '@astryxdesign/core/Toast';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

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
        // Fallback to Astryx live-region announcements inside ToastViewport.
      }
    }
  }
  notify();
  return id;
}

function removeFromStore(id: number) {
  const next = toasts.filter((item) => item.id !== id);
  if (next.length !== toasts.length) {
    toasts = next;
    notify();
  }
}

/**
 * Dismiss a single toast by id, or all active toasts when `id` is omitted.
 */
export function dismissToast(id?: number) {
  if (id === undefined) {
    if (toasts.length === 0) return;
    toasts = [];
  } else {
    const next = toasts.filter((item) => item.id !== id);
    if (next.length === toasts.length) return;
    toasts = next;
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
 * Imperative toast API bridged onto Astryx `<ToastViewport>` + `useToast()` notifications.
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

const POSITION_MAP: Record<ToastPosition, AstryxToastPosition> = {
  'top-left': 'topStart',
  'top-center': 'topEnd',
  'top-right': 'topEnd',
  'bottom-left': 'bottomStart',
  'bottom-center': 'bottomEnd',
  'bottom-right': 'bottomEnd',
};

const styles = stylex.create({
  toastRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacingVars['--spacing-2'],
    width: '100%',
  },
  bodyText: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  iconWrap: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
  },
  closeWrap: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
  },
});

function hasActiveRowTransition(row: Element): boolean {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return false;
  }
  const duration = window.getComputedStyle(row).transitionDuration;
  if (!duration) return false;
  return duration
    .split(',')
    .map((part) => Number.parseFloat(part))
    .some((value) => Number.isFinite(value) && value > 0);
}

function ToastStoreBridge({ defaultDuration }: { defaultDuration: number }) {
  const items = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const showAstryxToast = useToast();
  const activeToastsRef = React.useRef<Map<number, ToastDismissFn>>(new Map());
  const hiddenByViewportRef = React.useRef<Set<number>>(new Set());
  const exitingIdsRef = React.useRef<Set<number>>(new Set());
  const [exitFlushTick, setExitFlushTick] = React.useState(0);

  React.useEffect(() => {
    const activeMap = activeToastsRef.current;
    const itemIds = new Set(items.map((item) => item.id));
    let queuedExit = false;

    for (const [id, astryxDismiss] of [...activeMap.entries()]) {
      if (itemIds.has(id)) continue;
      activeMap.delete(id);
      exitingIdsRef.current.add(id);
      queuedExit = true;
      if (hiddenByViewportRef.current.delete(id)) {
        continue;
      }
      astryxDismiss();
    }

    for (const item of items) {
      if (activeMap.has(item.id)) continue;
      const resolvedDuration = item.duration ?? defaultDuration;
      const astryxType = item.variant === 'error' ? 'error' : 'info';
      const itemLabel = typeof item.message === 'string' ? item.message : undefined;
      const icon = <VariantIcon variant={item.variant} />;

      const dismissFn = showAstryxToast({
        type: astryxType,
        uniqueID: `qsystem-toast-${item.id}`,
        isAutoHide: resolvedDuration > 0,
        autoHideDuration: resolvedDuration,
        body: item.message,
        onHide: () => {
          hiddenByViewportRef.current.add(item.id);
          exitingIdsRef.current.add(item.id);
          removeFromStore(item.id);
          setExitFlushTick((tick) => tick + 1);
        },
        renderContent: ({ dismiss }) => (
          <div
            role={roleFor(item.variant)}
            aria-label={itemLabel}
            data-variant={item.variant}
            data-qsystem-toast-id={item.id}
            {...stylex.props(styles.toastRow)}
          >
            <div {...stylex.props(styles.bodyText)}>
              {item.variant === 'default' ? (
                item.message
              ) : (
                <HStack gap={2} vAlign="center">
                  <span {...stylex.props(styles.iconWrap)}>{icon}</span>
                  <span>{item.message}</span>
                </HStack>
              )}
            </div>
            <div {...stylex.props(styles.closeWrap)}>
              <Button
                variant="ghost"
                size="sm"
                isIconOnly
                icon={<X size={14} strokeWidth={1.75} aria-hidden="true" />}
                label="Bỏ qua thông báo"
                onClick={dismiss}
              />
            </div>
          </div>
        ),
      });

      activeMap.set(item.id, dismissFn);
    }

    if (queuedExit) {
      setExitFlushTick((tick) => tick + 1);
    }
  }, [items, defaultDuration, showAstryxToast]);

  // `ToastViewport` waits for CSS `transitionend` (`grid-template-rows`) before
  // unmounting an exiting row; in jsdom or reduced-motion 0s runs we complete it.
  React.useEffect(() => {
    if (exitingIdsRef.current.size === 0 || typeof document === 'undefined') {
      return;
    }
    for (const id of [...exitingIdsRef.current]) {
      const marker = document.querySelector(`[data-qsystem-toast-id="${id}"]`);
      const row = marker?.closest('[data-toast-id]');
      if (!row) {
        exitingIdsRef.current.delete(id);
        continue;
      }
      if (!hasActiveRowTransition(row)) {
        const event = new Event('transitionend', { bubbles: true });
        Object.defineProperty(event, 'propertyName', { value: 'grid-template-rows' });
        row.dispatchEvent(event);
        exitingIdsRef.current.delete(id);
      }
    }
  }, [exitFlushTick]);

  React.useEffect(() => {
    const activeMap = activeToastsRef.current;
    return () => {
      for (const dismissFn of activeMap.values()) {
        dismissFn();
      }
      activeMap.clear();
    };
  }, []);

  return null;
}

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
  children?: React.ReactNode;
}

/**
 * Accessible top-layer notification region bridging `toast.*` onto Astryx
 * `<ToastViewport>`, promoting into active modal outlets so toasts stay
 * visible and operable above `<AlertDialog>`, `<Dialog>`, and `<Drawer>`.
 */
export function ToastRegion({
  position = 'bottom-right',
  visibleToasts = 3,
  duration = 4000,
  children,
}: ToastRegionProps) {
  return (
    <ToastViewport position={POSITION_MAP[position]} maxVisible={Math.max(1, visibleToasts)}>
      <ToastStoreBridge defaultDuration={duration} />
      {children}
    </ToastViewport>
  );
}
