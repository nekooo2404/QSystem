'use client';

import * as React from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => unknown;
}

/**
 * Accessible confirmation dialog backed by Astryx `<AlertDialog>`.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Hủy',
  destructive = true,
  loading = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <AlertDialog
      isOpen={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      actionLabel={confirmLabel}
      cancelLabel={cancelLabel}
      actionVariant={destructive ? 'destructive' : 'primary'}
      isActionLoading={loading}
      onAction={onConfirm}
    />
  );
}
