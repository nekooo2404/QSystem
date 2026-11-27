'use client';

import * as React from 'react';
import type { SocialReactionType } from '@qsystem/contracts';
import { Heart, SmilePlus } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { formatReactionMeta, SOCIAL_REACTIONS } from '../../lib/adapters/social.adapter';

export interface ReactionPickerProps {
  postId: string;
  count: number;
  myReaction: SocialReactionType | null;
  reactionCounts?: Partial<Record<SocialReactionType, number>>;
  onQuickToggle: () => void;
  onSelectReaction: (type: SocialReactionType) => void;
}

export function ReactionPicker({
  postId,
  count,
  myReaction,
  reactionCounts,
  onQuickToggle,
  onSelectReaction,
}: ReactionPickerProps) {
  const popoverId = React.useId();
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [fallbackOpen, setFallbackOpen] = React.useState(false);

  const supportsNativePopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

  const activeMeta = myReaction ? formatReactionMeta(myReaction) : null;
  const triggerLabel =
    activeMeta && myReaction !== 'LIKE'
      ? `${activeMeta.label}${count > 0 ? ` · ${count}` : ''}`
      : `${count} lượt thích`;

  const topReactionEmojis = React.useMemo(() => {
    if (!reactionCounts) return [];
    return SOCIAL_REACTIONS.filter((r) => (reactionCounts[r.type] ?? 0) > 0)
      .sort((a, b) => (reactionCounts[b.type] ?? 0) - (reactionCounts[a.type] ?? 0))
      .slice(0, 3);
  }, [reactionCounts]);

  function closePanel() {
    if (supportsNativePopover) {
      try {
        (panelRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null)?.hidePopover?.();
      } catch {
        // Ignore if already closed.
      }
    }
    setFallbackOpen(false);
  }

  return (
    <div className="qsocial-reaction-wrap" data-post-id={postId}>
      <Button
        variant={myReaction ? 'secondary' : 'ghost'}
        size="sm"
        label={triggerLabel}
        aria-pressed={Boolean(myReaction)}
        icon={
          activeMeta ? (
            <span aria-hidden="true" className="qsocial-reaction-emoji-inline">
              {activeMeta.emoji}
            </span>
          ) : (
            <Heart size={16} strokeWidth={1.5} aria-hidden="true" />
          )
        }
        onClick={onQuickToggle}
      />

      <button
        type="button"
        className="qsocial-reaction-picker-trigger"
        aria-label="Chọn cảm xúc"
        {...(supportsNativePopover
          ? ({ popoverTarget: popoverId } as React.ButtonHTMLAttributes<HTMLButtonElement>)
          : {
              'aria-expanded': fallbackOpen,
              onClick: () => setFallbackOpen((open) => !open),
            })}
      >
        <SmilePlus size={15} strokeWidth={1.6} aria-hidden="true" />
      </button>

      {topReactionEmojis.length > 0 ? (
        <span className="qsocial-reaction-summary" aria-hidden="true">
          {topReactionEmojis.map((item) => item.emoji).join('')}
        </span>
      ) : null}

      <div
        ref={panelRef}
        id={popoverId}
        role="group"
        aria-label="Chọn cảm xúc cho bài viết"
        className={`qsocial-reaction-popover${fallbackOpen ? ' qsocial-reaction-popover-open' : ''}`}
        {...(supportsNativePopover ? ({ popover: 'auto' } as React.HTMLAttributes<HTMLDivElement>) : {})}
      >
        {SOCIAL_REACTIONS.map((item) => {
          const isSelected = myReaction === item.type;
          const itemCount = reactionCounts?.[item.type] ?? 0;
          return (
            <button
              key={item.type}
              type="button"
              className={`qsocial-reaction-option${isSelected ? ' qsocial-reaction-option-active' : ''}`}
              aria-label={item.label}
              aria-pressed={isSelected}
              title={itemCount > 0 ? `${item.label} (${itemCount})` : item.label}
              onClick={() => {
                onSelectReaction(item.type);
                closePanel();
              }}
            >
              <span aria-hidden="true">{item.emoji}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
