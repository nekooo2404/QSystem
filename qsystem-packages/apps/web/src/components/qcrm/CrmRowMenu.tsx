'use client';

import * as React from 'react';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';

export interface CrmRowMenuProps {
  items: DropdownMenuOption[];
  triggerLabel: string;
  isMenuOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  isDisabled?: boolean;
}

/**
 * Accessible row overflow menu backed by Astryx `<MoreMenu>`.
 */
export function CrmRowMenu({
  items,
  triggerLabel,
  isMenuOpen,
  onOpenChange,
  isDisabled = false,
}: CrmRowMenuProps) {
  return (
    <MoreMenu
      label={triggerLabel}
      size="sm"
      variant="ghost"
      placement="below"
      alignment="end"
      items={items}
      isMenuOpen={isMenuOpen}
      onOpenChange={onOpenChange}
      isDisabled={isDisabled}
    />
  );
}
