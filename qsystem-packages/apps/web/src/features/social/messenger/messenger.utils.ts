import { ApiError } from '../../../lib/api/client';
import { humanizeApiError } from '../../../lib/errors/humanize';

export const MAX_OPEN_WINDOWS = 3;
export const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🎉', '🙏', '🔥'];
export type ChatBubbleTheme = 'blue' | 'purple' | 'emerald';

export function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

export function formatShortTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

