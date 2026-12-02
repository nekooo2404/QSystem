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

describe('Phase 4: QAsset (Straight-line Depreciation, Assignment) & QFinance (Cashbook, Cross-Module Links) (Real DB + RLS)', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL ?? process.env.DATABASE_URL;
  if (!ownerUrl) throw new Error('DATABASE_URL or RLS_OWNER_URL must be set');

  const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
  const password = 'QPhase4Pass!2026';

  let app: NestExpressApplication;
  let appPrisma: PrismaService;

  let directorId = '';
  let assetMgrId = '';
  let accountantId = '';
  let employeeId = '';

  let directorToken = '';
  let assetMgrToken = '';
  let accountantToken = '';
  let employeeToken = '';

  let assetId = '';
  let cashAccountId = '';
  let customerId = '';
  let invoiceId = '';
  const createdVoucherIds: string[] = [];

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', `qasset-qfinance-${runId}-${email}`)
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
    const [dir, am, acc, emp] = await Promise.all([
      owner.user.create({
        data: { email: `dir-${runId}@qphase4.test`, name: `Dir ${runId}`, role: 'DIRECTOR', passwordHash, tenantId: 'qsystem-default' },
      }),
      owner.user.create({
        data: { email: `asset-${runId}@qphase4.test`, name: `AssetMgr ${runId}`, role: 'ASSET_MANAGER', passwordHash, tenantId: 'qsystem-default' },
      }),
      owner.user.create({
        data: { email: `acc-${runId}@qphase4.test`, name: `Accountant ${runId}`, role: 'ACCOUNTANT', passwordHash, tenantId: 'qsystem-default' },
      }),
      owner.user.create({
        data: { email: `emp-${runId}@qphase4.test`, name: `Emp ${runId}`, role: 'EMPLOYEE', passwordHash, tenantId: 'qsystem-default' },
      }),
    ]);

    directorId = dir.id;
    assetMgrId = am.id;
    accountantId = acc.id;
    employeeId = emp.id;

    [directorToken, assetMgrToken, accountantToken, employeeToken] = await Promise.all([
      loginAs(dir.email),
      loginAs(am.email),
      loginAs(acc.email),
      loginAs(emp.email),
    ]);
  });

  afterAll(async () => {
    if (createdVoucherIds.length > 0) {
      await owner.cashVoucher.deleteMany({ where: { id: { in: createdVoucherIds } } });
    }
    if (cashAccountId) {
      await owner.cashVoucher.deleteMany({ where: { accountId: cashAccountId } });
      await owner.cashAccount.deleteMany({ where: { id: cashAccountId } });
    }
    if (invoiceId) {
      await owner.salesInvoice.deleteMany({ where: { id: invoiceId } });
    }
    if (customerId) {
      await owner.crmCustomer.deleteMany({ where: { id: customerId } });
    }
    if (assetId) {
      await owner.asset.deleteMany({ where: { id: assetId } });
    }
    await owner.user.deleteMany({
      where: { id: { in: [directorId, assetMgrId, accountantId, employeeId].filter(Boolean) } },
    });
    await app?.close();
    await appPrisma?.$disconnect();
    await owner.$disconnect();
  });

  it('QAsset: enforces RBAC, employee own-asset RLS, assignment/return, maintenance, and idempotent straight-line monthly depreciation', async () => {
    // 1. EMPLOYEE blocked from creating an asset
    const empCreate = await request(app.getHttpServer())
      .post('/api/v1/assets')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        name: 'Unauthorized Laptop',
        purchaseDate: '2026-12-01',
        purchaseCostVnd: 10_000_000,
      });
    expect(empCreate.status).toBe(403);

    // 2. ASSET_MANAGER creates asset: 36,000,000 VND / 36 months = 1,000,000 VND / month
    const createdRes = await request(app.getHttpServer())
      .post('/api/v1/assets')
      .set('Authorization', `Bearer ${assetMgrToken}`)
      .send({
        code: `TS-${runId.toUpperCase()}`,
        name: `MacBook Pro ${runId}`,
        category: 'Thiết bị CNTT',
        purchaseDate: '2026-12-01',
        purchaseCostVnd: 36_000_000,
        salvageValueVnd: 0,
        usefulLifeMonths: 36,
      });
    expect(createdRes.status).toBe(201);
    assetId = createdRes.body.asset.id;
    expect(createdRes.body.asset.monthlyDepreciationVnd).toBe(1_000_000);
    expect(createdRes.body.asset.netBookValueVnd).toBe(36_000_000);

    // 3. Before assignment, EMPLOYEE cannot see unassigned asset under RLS
    const empBefore = await request(app.getHttpServer())
      .get('/api/v1/assets')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(empBefore.status).toBe(200);
    expect(empBefore.body.items.some((a: { id: string }) => a.id === assetId)).toBe(false);

    // 4. ASSET_MANAGER assigns asset to EMPLOYEE -> EMPLOYEE can now see their assigned asset
    const assignRes = await request(app.getHttpServer())
      .post(`/api/v1/assets/${assetId}/assign`)
      .set('Authorization', `Bearer ${assetMgrToken}`)
      .send({
        assigneeUserId: employeeId,
        assigneeName: `Emp ${runId}`,
        departmentName: 'Kỹ thuật',
      });
    expect([200, 201]).toContain(assignRes.status);
    expect(assignRes.body.asset.status).toBe('ASSIGNED');

    const empAfter = await request(app.getHttpServer())
      .get('/api/v1/assets')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(empAfter.status).toBe(200);
    expect(empAfter.body.items.some((a: { id: string }) => a.id === assetId)).toBe(true);

    // 5. Log maintenance
    const maintRes = await request(app.getHttpServer())
      .post(`/api/v1/assets/${assetId}/maintenance`)
      .set('Authorization', `Bearer ${assetMgrToken}`)
      .send({
        title: 'Bảo dưỡng định kỳ',
        costVnd: 500_000,
        maintenanceDate: '2026-12-02',
        status: 'COMPLETED',
      });
    expect([200, 201]).toContain(maintRes.status);
    expect(maintRes.body.asset.maintenanceLogs.length).toBe(1);

    // 6. ACCOUNTANT runs monthly depreciation for a unique test month
    const testMonth = `2099-0${(parseInt(runId.slice(0, 2), 16) % 9) + 1}`;
    const depRes = await request(app.getHttpServer())
      .post('/api/v1/assets/depreciation/run')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ month: testMonth });
    expect([200, 201]).toContain(depRes.status);
    expect(depRes.body.processedCount).toBeGreaterThanOrEqual(1);

    // Re-running same month is idempotent for our asset
    const listAfterDep = await request(app.getHttpServer())
      .get('/api/v1/assets')
      .set('Authorization', `Bearer ${assetMgrToken}`);
    const ourAsset = listAfterDep.body.items.find((a: { id: string }) => a.id === assetId);
    expect(ourAsset.accumulatedDepreciationVnd).toBe(1_000_000);
    expect(ourAsset.netBookValueVnd).toBe(35_000_000);

    const depRes2 = await request(app.getHttpServer())
      .post('/api/v1/assets/depreciation/run')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ month: testMonth });
    expect([200, 201]).toContain(depRes2.status);
    expect(depRes2.body.processedCount).toBe(0);

    // 7. Return asset -> AVAILABLE
    const retRes = await request(app.getHttpServer())
      .post(`/api/v1/assets/${assetId}/return`)
      .set('Authorization', `Bearer ${assetMgrToken}`)
      .send({ conditionNote: 'Tốt' });
    expect([200, 201]).toContain(retRes.status);
    expect(retRes.body.asset.status).toBe('AVAILABLE');
  });

  it('QFinance: enforces RBAC, atomic cashbook posting, negative cash guard, and 1-click QCRM Invoice -> Receipt Voucher link', async () => {
    // 1. EMPLOYEE blocked from finance
    const empAcc = await request(app.getHttpServer())
      .get('/api/v1/finance/accounts')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(empAcc.status).toBe(403);

    // 2. ACCOUNTANT creates a Cash account with 10,000,000 VND opening balance
    const accRes = await request(app.getHttpServer())
      .post('/api/v1/finance/accounts')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        code: `TM-${runId.toUpperCase()}`,
        name: `Quỹ tiền mặt test ${runId}`,
        type: 'CASH',
        openingBalanceVnd: 10_000_000,
      });
    expect(accRes.status).toBe(201);
    cashAccountId = accRes.body.account.id;
    expect(accRes.body.account.currentBalanceVnd).toBe(10_000_000);

    // 3. Create Receipt Voucher (+5,000,000) -> Approve -> Post -> balance becomes 15,000,000
    const vRes = await request(app.getHttpServer())
      .post('/api/v1/finance/vouchers')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        type: 'RECEIPT',
        accountId: cashAccountId,
        amountVnd: 5_000_000,
        category: 'Thu khác',
        description: `Thu tạm ứng hoàn ${runId}`,
      });
    expect(vRes.status).toBe(201);
    const vId = vRes.body.voucher.id as string;
    createdVoucherIds.push(vId);

    const approveRes = await request(app.getHttpServer())
      .post(`/api/v1/finance/vouchers/${vId}/approve`)
      .set('Authorization', `Bearer ${accountantToken}`);
    expect([200, 201]).toContain(approveRes.status);
    expect(approveRes.body.voucher.status).toBe('APPROVED');

    const postRes = await request(app.getHttpServer())
      .post(`/api/v1/finance/vouchers/${vId}/post`)
      .set('Authorization', `Bearer ${accountantToken}`);
    expect([200, 201]).toContain(postRes.status);
    expect(postRes.body.voucher.status).toBe('POSTED');
    expect(postRes.body.voucher.balanceAfterVnd).toBe(15_000_000);

    // 4. Negative cash balance guard: Payment of 20,000,000 on 15,000,000 cash account must fail (400)
    const overPay = await request(app.getHttpServer())
      .post('/api/v1/finance/vouchers')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        type: 'PAYMENT',
        accountId: cashAccountId,
        amountVnd: 20_000_000,
        description: `Chi vượt quỹ ${runId}`,
        autoPost: true,
      });
    expect(overPay.status).toBe(400);
    expect(overPay.body.code).toBe('INSUFFICIENT_FUNDS');

    // 5. Cross-module 1-click link: Create CRM Customer + Sales Invoice (8,000,000) via API -> Link Receipt Voucher autoPost
    const custRes = await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ name: `Khách hàng Finance ${runId}`, email: `cust-${runId}@qphase4.test`, segment: 'enterprise', stage: 'Mới' });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.customer.id as string;

    const invRes = await request(app.getHttpServer())
      .post('/api/v1/crm/invoices')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        customerId,
        title: `Hóa đơn dịch vụ ${runId}`,
        totalVnd: 8_000_000,
      });
    expect(invRes.status).toBe(201);
    invoiceId = invRes.body.invoice.id as string;

    const linkRes = await request(app.getHttpServer())
      .post(`/api/v1/finance/links/sales-invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ accountId: cashAccountId, autoPost: true });
    expect([200, 201]).toContain(linkRes.status);
    createdVoucherIds.push(linkRes.body.voucher.id);
    expect(linkRes.body.voucher.status).toBe('POSTED');
    expect(linkRes.body.voucher.balanceAfterVnd).toBe(23_000_000);
    expect(linkRes.body.voucher.referenceType).toBe('SALES_INVOICE');

    // Verify invoice automatically marked PAID
    const invUpdated = await owner.salesInvoice.findUnique({ where: { id: invoiceId } });
    expect(invUpdated?.status).toBe('PAID');
    expect(Number(invUpdated?.paidVnd)).toBe(8_000_000);
  });
});
