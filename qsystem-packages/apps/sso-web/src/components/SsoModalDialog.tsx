'use client';

import * as React from 'react';
import { X } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import * as stylex from '@stylexjs/stylex';
import { ssoStyles } from '../styles/sso.styles';

interface SsoModalDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  closeOnBackdrop?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/**
 * Native <dialog> modal following modern-web-guidance:
 * - Uses showModal() (no redundant role="dialog" or aria-modal).
 * - Progressive closedby="any" with pointer-outside fallback where closedBy is unsupported.
 * - Clears returnValue on close to prevent stale button values.
 */
export function SsoModalDialog({
  open,
  title,
  onClose,
  closeOnBackdrop = true,
  children,
  footer,
}: SsoModalDialogProps) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const handleClose = () => {
      el.returnValue = '';
      onClose();
    };
    el.addEventListener('close', handleClose);

    // Light-dismiss fallback when HTMLDialogElement.prototype.closedBy is unavailable (e.g. Safari)
    const needsFallback = closeOnBackdrop && !('closedBy' in HTMLDialogElement.prototype);
    let pressedOutside = false;

    const isOutside = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && el.open) {
        el.close();
      }
      pressedOutside = false;
    };

    if (needsFallback) {
      el.addEventListener('pointerdown', handlePointerDown);
      el.addEventListener('pointerup', handlePointerUp);
    }

    return () => {
      el.removeEventListener('close', handleClose);
      if (needsFallback) {
        el.removeEventListener('pointerdown', handlePointerDown);
        el.removeEventListener('pointerup', handlePointerUp);
      }
    };
  }, [closeOnBackdrop, onClose]);

  const dialogAttrs = closeOnBackdrop ? ({ closedby: 'any' } as Record<string, string>) : {};

  return (
    <dialog ref={ref} className="sso-dialog" aria-labelledby={titleId} {...dialogAttrs}>
      <div {...stylex.props(ssoStyles.dialogHeader)}>
        <Heading level={1} id={titleId}>
          {title}
        </Heading>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          icon={<X size={16} aria-hidden="true" />}
          label="Đóng"
          onClick={() => ref.current?.close()}
        />
      </div>
      <div {...stylex.props(ssoStyles.dialogBody)}>{children}</div>
      {footer ? <div {...stylex.props(ssoStyles.dialogFooter)}>{footer}</div> : null}
    </dialog>
  );
}
