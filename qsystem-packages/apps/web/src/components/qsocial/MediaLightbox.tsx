'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { SocialPostMediaItem } from '../../lib/adapters/social.adapter';

export interface MediaLightboxProps {
  items: SocialPostMediaItem[];
  activeIndex: number | null;
  onClose: () => void;
  onChangeIndex: (index: number) => void;
}

export function MediaLightbox({
  items,
  activeIndex,
  onClose,
  onChangeIndex,
}: MediaLightboxProps) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const isOpen = activeIndex !== null && items.length > 0 && activeIndex >= 0 && activeIndex < items.length;
  const current = isOpen ? items[activeIndex] : null;

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [isOpen]);

  // MANDATORY fallback from light-dismiss-a-dialog for browsers without closedby (Safari).
  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => onClose();
    dialog.addEventListener('close', handleClose);

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (isDialogContent) return;
      if (typeof dialog.close === 'function') dialog.close();
      else onClose();
    };

    const needsClosedByFallback =
      typeof HTMLDialogElement === 'undefined' || !('closedBy' in HTMLDialogElement.prototype);
    if (needsClosedByFallback) {
      dialog.addEventListener('click', handleBackdropClick);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (needsClosedByFallback) {
        dialog.removeEventListener('click', handleBackdropClick);
      }
    };
  }, [onClose]);

  const handleCloseClick = () => {
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.close === 'function' && dialog.open) {
      dialog.close();
    } else {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-label="Xem ảnh và video"
      className="qsocial-lightbox-dialog"
    >
      {current ? (
        <div className="qsocial-lightbox-inner">
          <div className="qsocial-lightbox-bar">
            <span className="qsocial-lightbox-caption">
              {current.fileName} ({(activeIndex ?? 0) + 1}/{items.length})
            </span>
            <button
              type="button"
              className="qsocial-lightbox-close"
              aria-label="Đóng trình xem"
              onClick={handleCloseClick}
            >
              <X size={18} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

          <div className="qsocial-lightbox-stage">
            {items.length > 1 ? (
              <button
                type="button"
                className="qsocial-lightbox-nav"
                aria-label="Ảnh trước"
                onClick={() => onChangeIndex(((activeIndex ?? 0) - 1 + items.length) % items.length)}
              >
                <ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" />
              </button>
            ) : null}

            {current.kind === 'VIDEO' ? (
              <video
                key={current.id}
                src={current.url}
                poster={current.thumbnailUrl ?? undefined}
                controls
                className="qsocial-lightbox-media"
              />
            ) : (
              <img
                key={current.id}
                src={current.url}
                alt={current.fileName}
                className="qsocial-lightbox-media"
              />
            )}

            {items.length > 1 ? (
              <button
                type="button"
                className="qsocial-lightbox-nav"
                aria-label="Ảnh tiếp theo"
                onClick={() => onChangeIndex(((activeIndex ?? 0) + 1) % items.length)}
              >
                <ChevronRight size={20} strokeWidth={1.8} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
