import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import amqplib, { type Channel, type ChannelModel, type ConsumeMessage } from 'amqplib';
import { IamService, type SsoLifecycleEvent } from './iam.service';
import { getSsoAppId, getSsoRabbitMqUrl, getSsoTenantSlug } from './sso-oidc';

export const SSO_LIFECYCLE_EXCHANGE = 'sso.lifecycle.exchange';
export const SSO_LIFECYCLE_DLX = 'sso.lifecycle.dlx';
export const SSO_QSYSTEM_QUEUE = 'sso.app.qsystem.events';
export const SSO_ACK_QUEUE = 'sso.ack.queue';

function readStringValue(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Buffer.isBuffer(value)) {
    const trimmed = value.toString('utf8').trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);
  }
  return undefined;
}

function readVersionBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  if (Buffer.isBuffer(value)) {
    const s = value.toString('utf8').trim();
    if (/^-?\d+$/.test(s)) return BigInt(s);
  }
  return 0n;
}

/**
 * RabbitMQ consumer for Enterprise SSO lifecycle events (Proposal v2.3).
 * Connects only when `SSO_RABBITMQ_URL` is configured.
 * Publishes `DeliveryAckMessage` JSON to `sso.ack.queue` strictly AFTER local DB commit.
 */
@Injectable()
export class SsoLifecycleConsumer implements OnModuleInit, OnModuleDestroy {
  private connection: ChannelModel | null = null;
  private channel: Channel | null = null;

  constructor(@Inject(IamService) private readonly iam: IamService) {}

  async onModuleInit(): Promise<void> {
    const rabbitUrl = getSsoRabbitMqUrl();
    if (!rabbitUrl) {
      return;
    }

    const tenantSlug = getSsoTenantSlug();
    const bindingKey = `${tenantSlug}.#`;

    const conn = await amqplib.connect(rabbitUrl);
    conn.on('error', (err: unknown) => {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'SSO_RABBITMQ_CONNECTION_ERROR',
          error: err instanceof Error ? err.message : String(err),
          timestamp: new Date().toISOString(),
        }),
      );
    });
    this.connection = conn;

    const ch = await conn.createChannel();
    ch.on('error', (err: unknown) => {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'SSO_RABBITMQ_CHANNEL_ERROR',
          error: err instanceof Error ? err.message : String(err),
          timestamp: new Date().toISOString(),
        }),
      );
    });
    this.channel = ch;

    await ch.assertExchange(SSO_LIFECYCLE_EXCHANGE, 'topic', { durable: true });
    await ch.assertExchange(SSO_LIFECYCLE_DLX, 'topic', { durable: true });
    await ch.assertQueue(SSO_QSYSTEM_QUEUE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': SSO_LIFECYCLE_DLX,
      },
    });
    await ch.bindQueue(SSO_QSYSTEM_QUEUE, SSO_LIFECYCLE_EXCHANGE, bindingKey);
    // Do NOT re-declare `sso.ack.queue`: sso-worker owns its declaration & DLX arguments;
    // publish directly via sendToQueue(SSO_ACK_QUEUE, ...) to avoid 406 PRECONDITION_FAILED.
    await ch.prefetch(10);

    await ch.consume(
      SSO_QSYSTEM_QUEUE,
      (msg) => {
        void this.handleMessage(ch, msg);
      },
      { noAck: false },
    );
  }

  parseLifecycleMessage(msg: ConsumeMessage): SsoLifecycleEvent {
    const headers = (msg.properties?.headers ?? {}) as Record<string, unknown>;
    const rawBody = msg.content.toString('utf8').trim();
    let payload: Record<string, unknown> = {};
    if (rawBody.length > 0) {
      const parsed = JSON.parse(rawBody) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    }

    const eventId =
      readStringValue(headers.eventId) ??
      readStringValue(msg.properties?.messageId) ??
      readStringValue(payload.eventId);
    const eventType =
      readStringValue(headers.eventType) ?? readStringValue(payload.eventType);
    if (!eventId || !eventType) {
      throw new Error('Malformed SSO lifecycle AMQP message: missing eventId or eventType');
    }

    const tenantSlug =
      readStringValue(headers.tenantSlug) ??
      readStringValue(payload.tenantSlug) ??
      getSsoTenantSlug();
    const tenantId = readStringValue(headers.tenantId) ?? readStringValue(payload.tenantId);
    const issuer = readStringValue(headers.issuer) ?? readStringValue(payload.issuer);
    const subject = readStringValue(headers.subject) ?? readStringValue(payload.subject);
    const eventVersion = readVersionBigInt(headers.eventVersion ?? payload.eventVersion ?? 0);

    return {
      eventId,
      eventType,
      eventVersion,
      tenantId,
      tenantSlug,
      issuer,
      subject,
      payload,
    };
  }

  async handleMessage(
    channel: Pick<Channel, 'sendToQueue' | 'ack' | 'nack'>,
    msg: ConsumeMessage | null,
  ): Promise<void> {
    if (!msg) return;
    try {
      const event = this.parseLifecycleMessage(msg);
      await this.iam.applySsoLifecycleEvent(event);

      const ackMessage = {
        eventId: event.eventId,
        applicationId: getSsoAppId() ?? null,
        ackedAt: new Date().toISOString(),
        consumerAppCode: 'qsystem',
      };
      channel.sendToQueue(
        SSO_ACK_QUEUE,
        Buffer.from(JSON.stringify(ackMessage), 'utf8'),
        {
          persistent: true,
          contentType: 'application/json',
        },
      );
      channel.ack(msg);
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'SSO_LIFECYCLE_MESSAGE_FAILED',
          messageId: msg.properties?.messageId ?? null,
          error: err instanceof Error ? err.message : String(err),
          timestamp: new Date().toISOString(),
        }),
      );
      channel.nack(msg, false, false);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.channel) {
      await this.channel.close().catch(() => undefined);
      this.channel = null;
    }
    if (this.connection) {
      await this.connection.close().catch(() => undefined);
      this.connection = null;
    }
  }
}
