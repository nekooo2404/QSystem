import { Inject, Injectable, Optional } from '@nestjs/common';
import type { NotifChannel } from '@prisma/client';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type {
  NotificationProvider,
  NotificationSendInput,
} from './notification-provider.interface';

export interface SmtpEmailConfig {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  fromName: string;
  requireTls: boolean;
}

export type SmtpTransportFactory = (config: SmtpEmailConfig) => Pick<Transporter, 'sendMail' | 'verify'>;

function parseOptionalBoolean(raw?: string): boolean | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  return undefined;
}

/**
 * Resolves production SMTP configuration from environment variables.
 * Returns `null` when `SMTP_HOST` is unset so local/dev and test environments
 * stay cleanly on `LocalEmailProvider` with zero outbound network calls.
 */
export function resolveSmtpConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): SmtpEmailConfig | null {
  const host = env.SMTP_HOST?.trim();
  if (!host) return null;

  const parsedPort = Number.parseInt(env.SMTP_PORT?.trim() || '587', 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
  const secure = parseOptionalBoolean(env.SMTP_SECURE) ?? port === 465;
  const user = env.SMTP_USER?.trim() || undefined;
  const pass = (env.SMTP_PASS ?? env.SMTP_PASSWORD)?.trim() || undefined;
  const from = env.SMTP_FROM?.trim() || user || 'no-reply@qtsgroup.vn';
  const fromName = env.SMTP_FROM_NAME?.trim() || 'QSystem';
  const requireTls = parseOptionalBoolean(env.SMTP_REQUIRE_TLS) ?? (!secure && port === 587);

  return {
    host,
    port,
    secure,
    user,
    pass,
    from,
    fromName,
    requireTls,
  };
}

function defaultTransportFactory(config: SmtpEmailConfig): Transporter {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.requireTls,
    auth:
      config.user && config.pass
        ? { user: config.user, pass: config.pass }
        : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildEmailMessage(input: NotificationSendInput): {
  subject: string;
  text: string;
  html: string;
} {
  const payload = input.payload ?? {};
  const rawSubject =
    (typeof payload.subject === 'string' && payload.subject.trim()) ||
    (typeof payload.title === 'string' && payload.title.trim()) ||
    'Thông báo từ QSystem';
  const subject = sanitizeHeader(rawSubject);

  const rawText =
    (typeof payload.text === 'string' && payload.text.trim()) ||
    (typeof payload.body === 'string' && payload.body.trim()) ||
    (typeof payload.message === 'string' && payload.message.trim()) ||
    (typeof payload.otp === 'string' && `Mã xác thực OTP của bạn là: ${payload.otp}`) ||
    (typeof payload.code === 'string' && `Mã xác thực của bạn là: ${payload.code}`) ||
    'Bạn có một thông báo mới từ hệ thống QSystem.';

  const rawHtml = typeof payload.html === 'string' && payload.html.trim() ? payload.html.trim() : null;
  const html =
    rawHtml ??
    `<div style="font-family: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif; color: #111111; background: #F7F6F3; padding: 24px;">
      <div style="max-width: 560px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E5E3DD; border-radius: 10px; padding: 24px;">
        <h2 style="margin: 0 0 12px; font-size: 18px; font-weight: 600;">${escapeHtml(subject)}</h2>
        <p style="margin: 0; font-size: 14px; line-height: 1.6; white-space: pre-line;">${escapeHtml(rawText)}</p>
        <hr style="border: 0; border-top: 1px solid #E5E3DD; margin: 20px 0 12px;" />
        <p style="margin: 0; font-size: 12px; color: #666560;">Email tự động từ nền tảng QSystem · QTS Group</p>
      </div>
    </div>`;

  return { subject, text: rawText, html };
}

@Injectable()
export class SmtpEmailProvider implements NotificationProvider {
  readonly channel: NotifChannel = 'EMAIL';

  private readonly config: SmtpEmailConfig | null;
  private readonly createTransport: SmtpTransportFactory;
  private transport: Pick<Transporter, 'sendMail' | 'verify'> | null = null;

  constructor(
    @Inject('NOTIFY_LOGGER') private readonly log: (message: string) => void,
    @Optional() @Inject('SMTP_CONFIG') configOverride?: SmtpEmailConfig | null,
    @Optional() @Inject('SMTP_TRANSPORT_FACTORY') transportFactory?: SmtpTransportFactory,
  ) {
    this.config = configOverride !== undefined ? configOverride : resolveSmtpConfigFromEnv();
    this.createTransport = transportFactory ?? defaultTransportFactory;
  }

  isConfigured(): boolean {
    return this.config !== null;
  }

  getConfigSummary(): Omit<SmtpEmailConfig, 'pass'> | null {
    if (!this.config) return null;
    const { pass: _redacted, ...summary } = this.config;
    return summary;
  }

  private getTransport(): Pick<Transporter, 'sendMail' | 'verify'> {
    if (!this.config) {
      throw new Error('SMTP_NOT_CONFIGURED: SMTP_HOST is not set.');
    }
    if (!this.transport) {
      this.transport = this.createTransport(this.config);
    }
    return this.transport;
  }

  async verifyConnection(): Promise<boolean> {
    if (!this.config) return false;
    await this.getTransport().verify();
    return true;
  }

  async send(input: NotificationSendInput): Promise<void> {
    if (!this.config) {
      throw new Error('SMTP_NOT_CONFIGURED: SMTP_HOST is not set.');
    }
    const to = sanitizeHeader(input.recipient ?? '');
    if (!to || !to.includes('@')) {
      throw new Error(`SMTP_INVALID_RECIPIENT: "${to}"`);
    }

    const { subject, text, html } = buildEmailMessage(input);
    const fromHeader = `"${sanitizeHeader(this.config.fromName)}" <${sanitizeHeader(this.config.from)}>`;

    const result = await this.getTransport().sendMail({
      from: fromHeader,
      to,
      subject,
      text,
      html,
    });

    this.log(
      `[notify:smtp] delivered${input.id ? ` id=${input.id}` : ''} to=${to} host=${this.config.host}:${this.config.port} messageId=${result?.messageId ?? 'ok'}`,
    );
  }
}
