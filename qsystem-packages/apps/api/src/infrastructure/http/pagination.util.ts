import { HttpException, HttpStatus } from '@nestjs/common';
import {
  decodeCursor,
  encodeCursor,
  type CursorPageMeta,
  type KeysetCursorPayload,
} from '@qsystem/contracts';

export function parseCursorOrThrow(raw: string | undefined): KeysetCursorPayload | null {
  if (!raw) return null;
  const decoded = decodeCursor(raw);
  if (!decoded) {
    throw new HttpException(
      { code: 'INVALID_CURSOR', message: 'Invalid pagination cursor' },
      HttpStatus.BAD_REQUEST,
    );
  }
  return decoded;
}

export function buildCursorPage<T extends { id: string }>(
  rowsPlusOne: T[],
  limit: number,
  getTimestamp?: (item: T) => Date | string | undefined,
): { items: T[]; pageInfo: CursorPageMeta } {
  const hasMore = rowsPlusOne.length > limit;
  const items = hasMore ? rowsPlusOne.slice(0, limit) : rowsPlusOne;
  const last = items[items.length - 1];
  const rawTs = last && getTimestamp ? getTimestamp(last) : undefined;
  const ts = rawTs instanceof Date ? rawTs.toISOString() : rawTs;
  const nextCursor = hasMore && last ? encodeCursor({ id: last.id, ...(ts ? { ts } : {}) }) : null;
  return {
    items,
    pageInfo: {
      nextCursor,
      hasMore,
      limit,
    },
  };
}
