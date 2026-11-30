import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const DomainEventMetadataSchema = z.object({
  tenantId: z.string().min(1).default('qsystem-default'),
  actorId: z.string().nullable().optional(),
  traceId: z.string().nullable().optional(),
  spanId: z.string().nullable().optional(),
  requestId: z.string().nullable().optional(),
  idempotencyKey: z.string().nullable().optional(),
  source: z.string().default('qsystem-api'),
});
export type DomainEventMetadata = z.infer<typeof DomainEventMetadataSchema>;

export const DomainEventEnvelopeSchema = z.object({
  eventId: z.string().min(1),
  eventType: z.string().min(1),
  eventVersion: z.number().int().min(1).default(1),
  aggregateType: z.string().min(1),
  aggregateId: z.string().min(1),
  occurredAt: z.string().datetime(),
  metadata: DomainEventMetadataSchema,
  payload: z.record(z.string(), z.unknown()),
});

export interface DomainEventEnvelope<
  TType extends string = string,
  TPayload extends Record<string, unknown> = Record<string, unknown>,
> {
  eventId: string;
  eventType: TType;
  eventVersion: number;
  aggregateType: string;
  aggregateId: string;
  occurredAt: string;
  metadata: DomainEventMetadata;
  payload: TPayload;
}

export function createDomainEvent<
  TType extends string,
  TPayload extends Record<string, unknown>,
>(input: {
  eventType: TType;
  aggregateType: string;
  aggregateId: string;
  payload: TPayload;
  metadata?: Partial<DomainEventMetadata>;
  eventId?: string;
  occurredAt?: string;
}): DomainEventEnvelope<TType, TPayload> {
  const versionMatch = /\.v(\d+)$/.exec(input.eventType);
  const eventVersion = versionMatch ? Number(versionMatch[1]) : 1;
  return {
    eventId: input.eventId ?? randomUUID(),
    eventType: input.eventType,
    eventVersion,
    aggregateType: input.aggregateType,
    aggregateId: input.aggregateId,
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    metadata: {
      tenantId: input.metadata?.tenantId ?? 'qsystem-default',
      actorId: input.metadata?.actorId ?? null,
      traceId: input.metadata?.traceId ?? null,
      spanId: input.metadata?.spanId ?? null,
      requestId: input.metadata?.requestId ?? null,
      idempotencyKey: input.metadata?.idempotencyKey ?? null,
      source: input.metadata?.source ?? 'qsystem-api',
    },
    payload: input.payload,
  };
}
