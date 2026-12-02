import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { applyHttpHardening } from '../src/common/http-hardening';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Phase 2: QCRM Sales (Quote -> Order -> Invoice -> Payment) & Marketing ROI (Real DB + RLS)', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL ?? process.env.DATABASE_URL;
  if (!ownerUrl) throw new Error('DATABASE_URL or RLS_OWNER_URL must be set');

  const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
  const password = 'QcrmPhase2!2026';

  let app: NestExpressApplication;
  let appPrisma: PrismaService;

  let deptId = '';
  let directorId = '';
  let marketerId = '';
  let accountantId = '';
  let employeeId = '';

  let directorToken = '';
  let marketerToken = '';
  let accountantToken = '';
  let employeeToken = '';

  let campaignId = '';
  let customerId = '';
  let dealId = '';
  let quoteId = '';
  let orderId = '';
  let invoiceId = '';

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', `qcrm-sales-${runId}-${email}`)
      .send({ email, password });
    expect([200, 201]).toContain(res.status);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modRef.createNestApplication<NestExpressApplication>();
    app.use(cookieParser());
    applyHttpHardening(app);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    appPrisma = app.get(PrismaService);

    const passwordHash = await argon2.hash(password);
    const dept = await owner.department.create({
      data: { name: `Sales Dept ${runId}`, type: 'SALES', tenantId: 'qsystem-default' },
    });
    deptId = dept.id;

    const [dir, mkt, acc, emp] = await Promise.all([
      owner.user.create({
        data: {
          email: `dir-${runId}@qcrm2.test`,
          name: `Director ${runId}`,
          role: 'DIRECTOR',
          passwordHash,
          departmentId: deptId,
          tenantId: 'qsystem-default',
        },
      }),
      owner.user.create({
        data: {
          email: `mkt-${runId}@qcrm2.test`,
          name: `Marketer ${runId}`,
          role: 'MARKETER',
          passwordHash,
          departmentId: deptId,
          tenantId: 'qsystem-default',
        },
      }),
      owner.user.create({
        data: {
          email: `acc-${runId}@qcrm2.test`,
          name: `Accountant ${runId}`,
          role: 'ACCOUNTANT',
          passwordHash,
          departmentId: deptId,
          tenantId: 'qsystem-default',
        },
      }),
      owner.user.create({
        data: {
          email: `emp-${runId}@qcrm2.test`,
          name: `Employee ${runId}`,
          role: 'EMPLOYEE',
          passwordHash,
          departmentId: deptId,
          tenantId: 'qsystem-default',
        },
      }),
    ]);

    directorId = dir.id;
    marketerId = mkt.id;
    accountantId = acc.id;
    employeeId = emp.id;

    directorToken = await loginAs(dir.email);
    marketerToken = await loginAs(mkt.email);
    accountantToken = await loginAs(acc.email);
    employeeToken = await loginAs(emp.email);
  });

  afterAll(async () => {
    if (invoiceId) await owner.salesInvoice.deleteMany({ where: { id: invoiceId } });
    if (orderId) await owner.salesOrder.deleteMany({ where: { id: orderId } });
    if (quoteId) await owner.salesQuote.deleteMany({ where: { id: quoteId } });
    if (dealId) await owner.crmDeal.deleteMany({ where: { id: dealId } });
    if (customerId) await owner.crmCustomer.deleteMany({ where: { id: customerId } });
    if (campaignId) await owner.marketingCampaign.deleteMany({ where: { id: campaignId } });

    const userIds = [directorId, marketerId, accountantId, employeeId].filter(Boolean);
    if (userIds.length > 0) {
      await owner.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await owner.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
      await owner.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (deptId) await owner.department.deleteMany({ where: { id: deptId } });
    await owner.$disconnect();
    await appPrisma?.onModuleDestroy();
    await app?.close();
  });

  it('allows MARKETER to run campaigns, blocks EMPLOYEE, and calculates live Lead & ROI from won deals', async () => {
    const blocked = await request(app.getHttpServer())
      .post('/api/v1/crm/campaigns')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ name: 'Unauthorized campaign', budgetVnd: 1_000_000 });
    expect(blocked.status).toBe(403);

    const created = await request(app.getHttpServer())
      .post('/api/v1/crm/campaigns')
      .set('Authorization', `Bearer ${marketerToken}`)
      .send({
        name: `Chiến dịch Q4 ${runId}`,
        channel: 'PAID_ADS',
        status: 'ACTIVE',
        budgetVnd: 20_000_000,
        spentVnd: 10_000_000,
        utmCampaign: `q4_${runId}`,
      });
    expect(created.status).toBe(201);
    campaignId = created.body.campaign.id as string;

    // Create customer & won deal attributed to the campaign
    const cust = await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        name: `Khách hàng MKT ${runId}`,
        email: `cust-${runId}@client.vn`,
        segment: 'enterprise',
        stage: 'Đang chăm sóc',
        campaignId,
      });
    expect(cust.status).toBe(201);
    customerId = cust.body.customer.id as string;

    const deal = await request(app.getHttpServer())
      .post('/api/v1/crm/deals')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        name: `Hợp đồng ERP ${runId}`,
        customerId,
        amountVnd: 50_000_000,
        stage: 'Chốt thành công',
      });
    expect(deal.status).toBe(201);
    dealId = deal.body.opportunity.id as string;

    // Marketer reads live ROI = (50M - 10M) / 10M = 400%
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/crm/campaigns')
      .set('Authorization', `Bearer ${marketerToken}`);
    expect(listRes.status).toBe(200);
    const row = (listRes.body.items as Array<Record<string, unknown>>).find((c) => c.id === campaignId);
    expect(row).toBeDefined();
    expect(row?.leadsCount).toBe(1);
    expect(row?.dealsCount).toBe(1);
    expect(row?.wonDealsCount).toBe(1);
    expect(row?.wonRevenueVnd).toBe(50_000_000);
    expect(row?.roiPercent).toBe(400);
  });

  it('executes Quote -> Order -> Invoice -> Partial & Full Payment with outbox events and overpayment guard', async () => {
    const qRes = await request(app.getHttpServer())
      .post('/api/v1/crm/quotes')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        customerId,
        dealId,
        title: `Báo giá triển khai ${runId}`,
        taxRatePercent: 10,
        items: [{ name: 'Bản quyền QSystem', quantity: 1, unitPriceVnd: 25_000_000, discountVnd: 0 }],
      });
    expect(qRes.status).toBe(201);
    expect(qRes.body.quote.totalVnd).toBe(27_500_000);
    quoteId = qRes.body.quote.id as string;

    const oRes = await request(app.getHttpServer())
      .post(`/api/v1/crm/quotes/${quoteId}/convert-to-order`)
      .set('Authorization', `Bearer ${directorToken}`);
    expect(oRes.status).toBe(201);
    expect(oRes.body.order.status).toBe('CONFIRMED');
    expect(oRes.body.order.totalVnd).toBe(27_500_000);
    orderId = oRes.body.order.id as string;

    const invRes = await request(app.getHttpServer())
      .post(`/api/v1/crm/orders/${orderId}/create-invoice`)
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(invRes.status).toBe(201);
    expect(invRes.body.invoice.status).toBe('UNPAID');
    expect(invRes.body.invoice.remainingVnd).toBe(27_500_000);
    invoiceId = invRes.body.invoice.id as string;

    // ACCOUNTANT records partial payment (10M)
    const pay1 = await request(app.getHttpServer())
      .post(`/api/v1/crm/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ amountVnd: 10_000_000, notes: 'Đặt cọc đợt 1' });
    expect(pay1.status).toBe(201);
    expect(pay1.body.invoice.status).toBe('PARTIAL');
    expect(pay1.body.invoice.remainingVnd).toBe(17_500_000);

    // Overpayment rejected
    const overpay = await request(app.getHttpServer())
      .post(`/api/v1/crm/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ amountVnd: 20_000_000 });
    expect(overpay.status).toBe(400);

    // Final payment (17.5M -> PAID)
    const pay2 = await request(app.getHttpServer())
      .post(`/api/v1/crm/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ amountVnd: 17_500_000, notes: 'Tất toán đợt 2' });
    expect(pay2.status).toBe(201);
    expect(pay2.body.invoice.status).toBe('PAID');
    expect(pay2.body.invoice.remainingVnd).toBe(0);

    const events = await owner.domainEvent.findMany({
      where: { aggregateId: { in: [orderId, invoiceId] } },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => e.eventType)).toEqual([
      'SalesOrderConfirmed.v1',
      'SalesInvoicePaid.v1',
      'SalesInvoicePaid.v1',
    ]);
  });
});
