'use client';

import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, motion, type PanInfo } from 'motion/react';
import { APPLE_SPRING_SHEET, APPLE_TAP_SCALE } from './MotionProvider';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  className = '',
}: SheetProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 420) {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        <div
          className="qts-sheet-root"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-closedby="any"
        >
          <motion.div
            className="qts-sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            className={`qts-sheet-panel ${className}`.trim()}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={APPLE_SPRING_SHEET}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.4 }}
            onDragEnd={handleDragEnd}
          >
            <div className="qts-sheet-grabber-wrap" aria-hidden="true">
              <span className="qts-sheet-grabber" />
            </div>
            <div className="qts-sheet-header">
              <div className="qts-sheet-title-group">
                <h2 className="qts-sheet-title">{title}</h2>
                {subtitle ? <p className="qts-sheet-subtitle">{subtitle}</p> : null}
              </div>
              <motion.button
                type="button"
                whileTap={APPLE_TAP_SCALE}
                onClick={onClose}
                className="qts-sheet-close"
                aria-label="Đóng"
              >
                <X size={18} aria-hidden="true" />
              </motion.button>
            </div>
            <div className="qts-sheet-body">{children}</div>
            {footer ? <div className="qts-sheet-footer">{footer}</div> : null}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
