'use client';

import * as React from 'react';
import { BarChart3, Check } from 'lucide-react';
import { Text } from '@astryxdesign/core/Text';
import { toast } from '../ui';
import { voteSocialPoll, type SocialPollItem } from '../../lib/adapters/social.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

export interface PollCardProps {
  poll: SocialPollItem;
  onUpdated: (next: SocialPollItem) => void;
}

export function PollCard({ poll, onUpdated }: PollCardProps) {
  const [busyOptionId, setBusyOptionId] = React.useState<string | null>(null);
  const ended = Boolean(poll.endsAt && new Date(poll.endsAt).getTime() < Date.now());

  async function handleVote(optionId: string) {
    if (busyOptionId || ended) return;
    setBusyOptionId(optionId);
    try {
      const updated = await voteSocialPoll(poll.id, optionId);
      onUpdated(updated);
    } catch (err) {
      toast.error(
        humanizeApiError(
          err instanceof ApiError ? err.code : undefined,
          err instanceof ApiError ? err.status : undefined,
        ),
      );
    } finally {
      setBusyOptionId(null);
    }
  }

  return (
    <div className="qsocial-poll-card" aria-label={`Khảo sát: ${poll.question}`}>
      <div className="qsocial-poll-head">
        <BarChart3 size={15} strokeWidth={1.7} aria-hidden="true" />
        <Text as="span" size="sm" weight="semibold">
          {poll.question}
        </Text>
      </div>

      <div className="qsocial-poll-options">
        {poll.options.map((opt) => {
          const pct = poll.totalVotes > 0 ? Math.round((opt.voteCount / poll.totalVotes) * 100) : 0;
          return (
            <button
              key={opt.id}
              type="button"
              className={`qsocial-poll-option${opt.votedByMe ? ' qsocial-poll-option-voted' : ''}`}
              disabled={ended || busyOptionId !== null}
              aria-pressed={opt.votedByMe}
              onClick={() => void handleVote(opt.id)}
            >
              <div className="qsocial-poll-option-top">
                <span className="qsocial-poll-option-label">
                  {opt.votedByMe ? <Check size={14} strokeWidth={2.2} aria-hidden="true" /> : null}
                  <span>{opt.label}</span>
                </span>
                <span className="qsocial-poll-option-stat">
                  {opt.voteCount} phiếu · {pct}%
                </span>
              </div>
              <span className="qsocial-poll-progress-wrap">
                <progress
                  className="qsocial-poll-progress"
                  value={pct}
                  max={100}
                  aria-label={`${opt.label}: ${pct}%`}
                />
                <span
                  className="qsocial-poll-progress-fill"
                  style={{ transform: `scaleX(${pct / 100})` }}
                  aria-hidden="true"
                />
              </span>
            </button>
          );
        })}
      </div>

      <Text as="p" size="sm" color="secondary">
        {poll.totalVotes} lượt bình chọn · {poll.allowMultiple ? 'Chọn nhiều phương án' : 'Chọn 1 phương án'}
        {ended ? ' · Đã kết thúc' : ''}
      </Text>
    </div>
  );
}
