import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { SsoPrismaService } from '../prisma/sso-prisma.service';
import { SsoKmsService } from '../crypto/kms.service';
import { assertSafeOutboundUrl } from '../security/url-guard';

/**
 * Signed Enterprise Webhook Dispatcher (Day 61–90 Integration Framework):
 * Dispatches HMAC-SHA256 signed event envelopes with full DNS/IP SSRF validation.
 */
@Injectable()
export class SsoWebhookService {
  constructor(
    @Inject(SsoPrismaService) private readonly prisma: SsoPrismaService,
    @Inject(SsoKmsService) private readonly kms: SsoKmsService,
  ) {}

  async dispatch(tenantId: string, event: string, data: Record<string, unknown>): Promise<number> {
    if (typeof this.prisma.ssoWebhookEndpoint?.findMany !== 'function') return 0;
    const endpoints = await this.prisma.ssoWebhookEndpoint.findMany({
      where: { tenantId, active: true },
    });
    const matching = endpoints.filter((e) => e.events.length === 0 || e.events.includes(event));
    if (matching.length === 0) return 0;

    const payload = JSON.stringify({
      event,
      tenantId,
      timestamp: new Date().toISOString(),
      data,
    });

    let delivered = 0;
    await Promise.all(
      matching.map(async (ep) => {
        try {
          await assertSafeOutboundUrl(ep.url, false);
          const secret = await this.kms.decrypt(ep.secretEnc, `webhook:${ep.id}`);
          const sig = createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3000);
          try {
            const resp = await fetch(ep.url, {
              method: 'POST',
              redirect: 'error',
              headers: {
                'Content-Type': 'application/json',
                'X-QSystem-SSO-Event': event,
                'X-QSystem-SSO-Signature': `sha256=${sig}`,
              },
              body: payload,
              signal: controller.signal,
            });
            if (resp.ok) delivered += 1;
          } finally {
            clearTimeout(timer);
          }
        } catch {
          // Non-blocking best-effort delivery
        }
      }),
    );
    return delivered;
  }
}
