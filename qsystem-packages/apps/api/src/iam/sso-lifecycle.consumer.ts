import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import amqplib, {
  type ChannelModel,
  type ConfirmChannel,
  type ConsumeMessage,
} from 'amqplib';
import { IamService, type SsoLifecycleEvent } from './iam.service';
import { SsoEntitlementService } from './sso-entitlement.service';
import { getSsoAppId, getSsoRabbitMqUrl, getSsoTenantSlug } from './sso-oidc';

export const SSO_LIFECYCLE_EXCHANGE = 'sso.lifecycle.exchange';
export const SSO_LIFECYCLE_DLX = 'sso.lifecycle.dlx';
export const SSO_QSYSTEM_QUEUE = 'sso.app.qsystem.events';

export function resolveQSystemQueueName(tenantSlug: string): string {
  const override = process.env.SSO_QSYSTEM_QUEUE?.trim();
  if (override) return override;
  const slug = (tenantSlug || '').trim();
  return slug ? `sso.app.qsystem.${slug}.events` : SSO_QSYSTEM_QUEUE;
}
export const SSO_ACK_QUEUE = 'sso.ack.queue';
const BASE_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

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
  private channel: ConfirmChannel | null = null;
  private destroyed = false;
  private connecting = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    @Inject(IamService) private readonly iam: IamService,
    @Optional() @Inject(SsoEntitlementService) private readonly entitlements?: SsoEntitlementService,
  ) {}

  async onModuleInit(): Promise<void> {
    const rabbitUrl = getSsoRabbitMqUrl();
    if (!rabbitUrl) {
      return;
    }
    this.destroyed = false;
    await this.connectAndConsume(rabbitUrl);
  }

  private async connectAndConsume(rabbitUrl: string): Promise<void> {
    if (this.destroyed || this.connecting) {
      return;
    }
    this.connecting = true;
    try {
      const tenantSlug = getSsoTenantSlug();
      const queueName = resolveQSystemQueueName(tenantSlug);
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
      conn.on('close', () => {
        if (this.connection === conn) {
          this.connection = null;
          this.channel = null;
        }
        this.scheduleReconnect(rabbitUrl);
      });
      this.connection = conn;

      const ch = await conn.createConfirmChannel();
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
      ch.on('close', () => {
        if (this.channel === ch) {
          this.channel = null;
        }
        if (!this.destroyed && this.connection === conn) {
          this.scheduleReconnect(rabbitUrl);
        }
      });
      this.channel = ch;

      await ch.assertExchange(SSO_LIFECYCLE_EXCHANGE, 'topic', { durable: true });
      await ch.assertExchange(SSO_LIFECYCLE_DLX, 'topic', { durable: true });
      await ch.assertQueue(queueName, {
        durable: true,
        arguments: {
          'x-dead-letter-exchange': SSO_LIFECYCLE_DLX,
        },
      });
      await ch.bindQueue(queueName, SSO_LIFECYCLE_EXCHANGE, bindingKey);
      // Do NOT re-declare `sso.ack.queue`: sso-worker owns its declaration & DLX arguments;
      // publish directly via sendToQueue(SSO_ACK_QUEUE, ...) to avoid 406 PRECONDITION_FAILED.
      await ch.prefetch(10);

      await ch.consume(
        queueName,
        (msg) => {
          void this.handleMessage(ch, msg);
        },
        { noAck: false },
      );

      this.reconnectAttempt = 0;
    } finally {
      this.connecting = false;
    }
  }

  private scheduleReconnect(rabbitUrl: string): void {
    if (this.destroyed || this.reconnectTimer || this.connecting) {
      return;
    }
    const delayMs = Math.min(
      MAX_RECONNECT_DELAY_MS,
      BASE_RECONNECT_DELAY_MS * 2 ** Math.min(this.reconnectAttempt, 5),
    );
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.destroyed) {
        return;
      }
      void this.connectAndConsume(rabbitUrl).catch((err: unknown) => {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'SSO_RABBITMQ_RECONNECT_FAILED',
            attempt: this.reconnectAttempt,
            error: err instanceof Error ? err.message : String(err),
            timestamp: new Date().toISOString(),
          }),
        );
        this.scheduleReconnect(rabbitUrl);
      });
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  private publishAckAndConfirm(
    channel: Pick<ConfirmChannel, 'sendToQueue'> & { waitForConfirms?: () => Promise<void> },
    ackMessage: Record<string, unknown>,
  ): Promise<void> {
    const payload = Buffer.from(JSON.stringify(ackMessage), 'utf8');
    const options = {
      persistent: true,
      contentType: 'application/json',
    };
    if (typeof channel.waitForConfirms === 'function') {
      return new Promise<void>((resolve, reject) => {
        channel.sendToQueue(SSO_ACK_QUEUE, payload, options, (err: unknown) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });
    }
    channel.sendToQueue(SSO_ACK_QUEUE, payload, options);
    return Promise.resolve();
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
    channel: Pick<ConfirmChannel, 'sendToQueue' | 'ack' | 'nack'> & {
      waitForConfirms?: () => Promise<void>;
    },
    msg: ConsumeMessage | null,
  ): Promise<void> {
    if (!msg) return;
    try {
      const event = this.parseLifecycleMessage(msg);
      if (event.eventType === 'TENANT_ENTITLEMENT_UPDATED' || event.eventType === 'APP_ADMIN_UPDATED' || event.eventType === 'USER_ACCESS_UPDATED') {
        await this.entitlements?.applySnapshot(event.payload ?? {});
      } else {
        await this.iam.applySsoLifecycleEvent(event);
      }

      const appId = getSsoAppId();
      if (!appId) {
        console.warn(
          JSON.stringify({
            level: 'warn',
            event: 'SSO_LIFECYCLE_ACK_SKIPPED_NO_APP_ID',
            eventId: event.eventId,
            timestamp: new Date().toISOString(),
          }),
        );
      } else {
        const ackMessage = {
          eventId: event.eventId,
          applicationId: appId,
          ackedAt: new Date().toISOString(),
          consumerAppCode: 'qsystem',
        };
        await this.publishAckAndConfirm(channel, ackMessage);
      }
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
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const ch = this.channel;
    this.channel = null;
    if (ch) {
      await ch.close().catch(() => undefined);
    }
    const conn = this.connection;
    this.connection = null;
    if (conn) {
      await conn.close().catch(() => undefined);
    }
  }
}
