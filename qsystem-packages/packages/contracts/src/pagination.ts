import { z } from 'zod';

export const CursorPaginationQuerySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type CursorPaginationQuery = z.infer<typeof CursorPaginationQuerySchema>;

export const CursorPageMetaSchema = z.object({
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  limit: z.number().int().min(1),
});
export type CursorPageMeta = z.infer<typeof CursorPageMetaSchema>;

export interface CursorPage<T> {
  items: T[];
  total?: number;
  pageInfo: CursorPageMeta;
}

export interface KeysetCursorPayload {
  id: string;
  ts?: string;
}

export function encodeCursor(payload: KeysetCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string | undefined | null): KeysetCursorPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as { id?: unknown }).id === 'string' &&
      (parsed as { id: string }).id.length > 0
    ) {
      const ts = (parsed as { ts?: unknown }).ts;
      return {
        id: (parsed as { id: string }).id,
        ...(typeof ts === 'string' ? { ts } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}
