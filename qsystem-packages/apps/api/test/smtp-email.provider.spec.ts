import { describe, expect, it, vi } from 'vitest';
import {
  SmtpEmailProvider,
  resolveSmtpConfigFromEnv,
  type SmtpEmailConfig,
} from '../src/notify/providers/smtp-email.provider';

describe('SmtpEmailProvider', () => {
  describe('resolveSmtpConfigFromEnv', () => {
    it('returns null when SMTP_HOST is missing or blank', () => {
      expect(resolveSmtpConfigFromEnv({})).toBeNull();
      expect(resolveSmtpConfigFromEnv({ SMTP_HOST: '   ' })).toBeNull();
    });

    it('parses Gmail STARTTLS config on port 587 and supports SMTP_PASSWORD alias', () => {
      const cfg = resolveSmtpConfigFromEnv({
        SMTP_HOST: 'smtp.gmail.com',
        SMTP_PORT: '587',
        SMTP_USER: 'no-reply@qtsgroup.vn',
        SMTP_PASSWORD: 'abcd efgh ijkl mnop',
        SMTP_FROM: 'no-reply@qtsgroup.vn',
        SMTP_FROM_NAME: 'QTS QSystem',
      });

      expect(cfg).toEqual({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        user: 'no-reply@qtsgroup.vn',
        pass: 'abcd efgh ijkl mnop',
        from: 'no-reply@qtsgroup.vn',
        fromName: 'QTS QSystem',
        requireTls: true,
      });
    });

    it('auto-enables SSL on port 465 and respects explicit SMTP_SECURE override', () => {
      const ssl465 = resolveSmtpConfigFromEnv({
        SMTP_HOST: 'smtp.gmail.com',
        SMTP_PORT: '465',
        SMTP_USER: 'bot@qtsgroup.vn',
        SMTP_PASS: 'secret',
      });
      expect(ssl465?.secure).toBe(true);
      expect(ssl465?.requireTls).toBe(false);

      const explicitSecure = resolveSmtpConfigFromEnv({
        SMTP_HOST: 'smtp.example.com',
        SMTP_PORT: '587',
        SMTP_SECURE: 'true',
      });
      expect(explicitSecure?.secure).toBe(true);
    });
  });

  describe('send & verifyConnection', () => {
    const baseConfig: SmtpEmailConfig = {
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      user: 'no-reply@qtsgroup.vn',
      pass: 'super-secret-app-password',
      from: 'no-reply@qtsgroup.vn',
      fromName: 'QSystem',
      requireTls: true,
    };

    it('delivers email via transport, sanitizes CRLF headers, escapes HTML, and redacts password in summary', async () => {
      const sendMail = vi.fn().mockResolvedValue({ messageId: '<msg-123@gmail.com>' });
      const verify = vi.fn().mockResolvedValue(true);
      const logs: string[] = [];

      const provider = new SmtpEmailProvider(
        (msg) => logs.push(msg),
        baseConfig,
        () => ({ sendMail, verify } as never),
      );

      expect(provider.isConfigured()).toBe(true);
      expect(provider.getConfigSummary()).not.toHaveProperty('pass');
      expect(await provider.verifyConnection()).toBe(true);
      expect(verify).toHaveBeenCalledTimes(1);

      await provider.send({
        id: 'notif-42',
        recipient: 'user@qtsgroup.vn',
        payload: {
          subject: 'Mã OTP khôi phục\r\nBcc: attacker@evil.test',
          otp: '839201',
        },
      });

      expect(sendMail).toHaveBeenCalledTimes(1);
      const mailArg = sendMail.mock.calls[0][0];
      expect(mailArg.from).toBe('"QSystem" <no-reply@qtsgroup.vn>');
      expect(mailArg.to).toBe('user@qtsgroup.vn');
      expect(mailArg.subject).not.toContain('\r');
      expect(mailArg.subject).not.toContain('\n');
      expect(mailArg.text).toContain('839201');
      expect(mailArg.html).toContain('839201');
      expect(logs[0]).toContain('[notify:smtp] delivered id=notif-42');
      expect(logs[0]).not.toContain('super-secret-app-password');
      expect(logs[0]).not.toContain('839201');
    });

    it('throws when unconfigured or given an invalid recipient', async () => {
      const unconfigured = new SmtpEmailProvider(() => {}, null);
      expect(unconfigured.isConfigured()).toBe(false);
      expect(await unconfigured.verifyConnection()).toBe(false);
      await expect(
        unconfigured.send({ recipient: 'user@qtsgroup.vn' }),
      ).rejects.toThrow('SMTP_NOT_CONFIGURED');

      const configured = new SmtpEmailProvider(
        () => {},
        baseConfig,
        () => ({ sendMail: vi.fn(), verify: vi.fn() } as never),
      );
      await expect(
        configured.send({ recipient: 'not-an-email' }),
      ).rejects.toThrow('SMTP_INVALID_RECIPIENT');
    });
  });
});
