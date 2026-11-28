import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes, randomUUID } from 'node:crypto';

export interface TraceContext {
  requestId: string;
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  sampled: boolean;
}

const traceStorage = new AsyncLocalStorage<TraceContext>();

const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE = '00000000000000000000000000000000';
const ZERO_SPAN = '0000000000000000';

export function generateTraceId(): string {
  return randomBytes(16).toString('hex');
}

export function generateSpanId(): string {
  return randomBytes(8).toString('hex');
}

export function parseTraceparent(header: string | undefined | null): {
  traceId: string;
  parentSpanId: string;
  sampled: boolean;
} | null {
  if (!header || typeof header !== 'string') return null;
  const match = TRACEPARENT_RE.exec(header.trim().toLowerCase());
  if (!match) return null;
  const [, traceId, parentSpanId, flagsHex] = match;
  if (traceId === ZERO_TRACE || parentSpanId === ZERO_SPAN) return null;
  const flags = parseInt(flagsHex, 16);
  return {
    traceId,
    parentSpanId,
    sampled: (flags & 0x01) === 0x01,
  };
}

export function formatTraceparent(ctx: Pick<TraceContext, 'traceId' | 'spanId' | 'sampled'>): string {
  return `00-${ctx.traceId}-${ctx.spanId}-${ctx.sampled ? '01' : '00'}`;
}

export function createTraceContext(input?: {
  requestId?: string;
  traceparent?: string | null;
}): TraceContext {
  const parsed = parseTraceparent(input?.traceparent);
  return {
    requestId: input?.requestId ?? randomUUID(),
    traceId: parsed?.traceId ?? generateTraceId(),
    spanId: generateSpanId(),
    parentSpanId: parsed?.parentSpanId ?? null,
    sampled: parsed?.sampled ?? true,
  };
}

export function getTraceContext(): TraceContext | undefined {
  return traceStorage.getStore();
}

export function runWithTraceContext<T>(ctx: TraceContext, fn: () => T): T {
  return traceStorage.run(ctx, fn);
}

export function runWithChildSpan<T>(fn: (span: TraceContext) => T): T {
  const parent = traceStorage.getStore();
  const child: TraceContext = parent
    ? {
        requestId: parent.requestId,
        traceId: parent.traceId,
        spanId: generateSpanId(),
        parentSpanId: parent.spanId,
        sampled: parent.sampled,
      }
    : createTraceContext();
  return traceStorage.run(child, () => fn(child));
}
