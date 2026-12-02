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

describe('Phase 3: QSupply Inventory (Weighted Average Cost), Procurement PO & Sales Order Link (Real DB + RLS)', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL ?? process.env.DATABASE_URL;
  if (!ownerUrl) throw new Error('DATABASE_URL or RLS_OWNER_URL must be set');

  const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
  const password = 'QSupplyPass!2026';

  let app: NestExpressApplication;
  let appPrisma: PrismaService;

  let directorId = '';
  let warehouseUserId = '';
  let buyerUserId = '';
  let employeeId = '';

  let directorToken = '';
  let warehouseToken = '';
  let buyerToken = '';
  let employeeToken = '';

  let warehouseId = '';
  let productId = '';
  let supplierId = '';
  let poId = '';
  let customerId = '';
  let salesOrderId = '';

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', `qsupply-${runId}-${email}`)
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
    const [dir, wh, buy, emp] = await Promise.all([
      owner.user.create({
        data: { email: `dir-${runId}@qsupply.test`, name: `Dir ${runId}`, role: 'DIRECTOR', passwordHash, tenantId: 'qsystem-default' },
      }),
      owner.user.create({
        data: { email: `wh-${runId}@qsupply.test`, name: `WH ${runId}`, role: 'WAREHOUSE', passwordHash, tenantId: 'qsystem-default' },
      }),
      owner.user.create({
        data: { email: `buy-${runId}@qsupply.test`, name: `Buyer ${runId}`, role: 'BUYER', passwordHash, tenantId: 'qsystem-default' },
      }),
      owner.user.create({
        data: { email: `emp-${runId}@qsupply.test`, name: `Emp ${runId}`, role: 'EMPLOYEE', passwordHash, tenantId: 'qsystem-default' },
      }),
    ]);

    directorId = dir.id;
    warehouseUserId = wh.id;
    buyerUserId = buy.id;
    employeeId = emp.id;

    directorToken = await loginAs(dir.email);
    warehouseToken = await loginAs(wh.email);
    buyerToken = await loginAs(buy.email);
    employeeToken = await loginAs(emp.email);
  });

  afterAll(async () => {
    if (salesOrderId) await owner.salesOrder.deleteMany({ where: { id: salesOrderId } });
    if (customerId) await owner.crmCustomer.deleteMany({ where: { id: customerId } });
    if (poId) await owner.purchaseOrder.deleteMany({ where: { id: poId } });
    if (supplierId) await owner.supplier.deleteMany({ where: { id: supplierId } });
    if (productId) {
      await owner.stockMovement.deleteMany({ where: { productId } });
      await owner.inventoryBalance.deleteMany({ where: { productId } });
      await owner.productCatalogItem.deleteMany({ where: { id: productId } });
    }

    const userIds = [directorId, warehouseUserId, buyerUserId, employeeId].filter(Boolean);
    if (userIds.length > 0) {
      await owner.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await owner.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
      await owner.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await owner.$disconnect();
    await appPrisma?.onModuleDestroy();
    await app?.close();
  });

  it('enforces RBAC, calculates Weighted Average Cost across Receipt + PO Receive, and blocks negative stock', async () => {
    // EMPLOYEE cannot access inventory
    const blocked = await request(app.getHttpServer())
      .get('/api/v1/supply/products')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(blocked.status).toBe(403);

    // Bootstrap default warehouse
    const whRes = await request(app.getHttpServer())
      .get('/api/v1/supply/warehouses')
      .set('Authorization', `Bearer ${warehouseToken}`);
    expect(whRes.status).toBe(200);
    expect(whRes.body.items.length).toBeGreaterThanOrEqual(1);
    warehouseId = whRes.body.items[0].id as string;

    // WAREHOUSE creates SKU
    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/supply/products')
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({
        sku: `SKU-${runId.toUpperCase()}`,
        name: `Màn hình 4K ${runId}`,
        unit: 'Cái',
        salePriceVnd: 2_000_000,
        minStockQty: 5,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.product.id as string;

    // Receipt #1: 10 units @ 1,000,000 VND -> avg = 1,000,000
    const r1 = await request(app.getHttpServer())
      .post('/api/v1/supply/movements')
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({
        type: 'RECEIPT',
        warehouseId,
        productId,
        quantity: 10,
        unitCostVnd: 1_000_000,
      });
    expect(r1.status).toBe(201);
    expect(r1.body.movement.balanceAfter).toBe(10);
    expect(r1.body.movement.avgCostAfter).toBe(1_000_000);

    // BUYER creates Supplier & PO for 10 units @ 1,400,000 VND
    const supRes = await request(app.getHttpServer())
      .post('/api/v1/supply/suppliers')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ name: `NCC Tech ${runId}`, taxCode: '0109999999' });
    expect(supRes.status).toBe(201);
    supplierId = supRes.body.supplier.id as string;

    const poRes = await request(app.getHttpServer())
      .post('/api/v1/supply/purchase-orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        supplierId,
        warehouseId,
        title: `Nhập lô màn hình ${runId}`,
        items: [{ productId, name: `Màn hình 4K ${runId}`, quantity: 10, unitCostVnd: 1_400_000 }],
      });
    expect(poRes.status).toBe(201);
    poId = poRes.body.purchaseOrder.id as string;

    // 1-click PO Receive -> 10@1M + 10@1.4M = 20 units @ avg 1,200,000 VND
    const recvRes = await request(app.getHttpServer())
      .post(`/api/v1/supply/purchase-orders/${poId}/receive`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({ warehouseId });
    expect(recvRes.status).toBe(201);
    expect(recvRes.body.purchaseOrder.status).toBe('RECEIVED');
    expect(recvRes.body.movements[0].balanceAfter).toBe(20);
    expect(recvRes.body.movements[0].avgCostAfter).toBe(1_200_000);

    // Issue 5 units -> balanceAfter = 15, unitCost = 1,200,000, total = 6,000,000
    const iss1 = await request(app.getHttpServer())
      .post('/api/v1/supply/movements')
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({ type: 'ISSUE', warehouseId, productId, quantity: 5 });
    expect(iss1.status).toBe(201);
    expect(iss1.body.movement.balanceAfter).toBe(15);
    expect(iss1.body.movement.unitCostVnd).toBe(1_200_000);
    expect(iss1.body.movement.totalCostVnd).toBe(6_000_000);

    // Over-issue blocked (50 > 15)
    const overIssue = await request(app.getHttpServer())
      .post('/api/v1/supply/movements')
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({ type: 'ISSUE', warehouseId, productId, quantity: 50 });
    expect(overIssue.status).toBe(400);
    expect(overIssue.body.code).toBe('INSUFFICIENT_STOCK');
  });

  it('links Sales Order (QCRM) -> 1-click Stock Issue (QSupply) and updates order status to DELIVERED', async () => {
    const cust = await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ name: `KH Kho ${runId}`, email: `kh-kho-${runId}@test.vn`, segment: 'enterprise', stage: 'Mới' });
    expect(cust.status).toBe(201);
    customerId = cust.body.customer.id as string;

    const ord = await request(app.getHttpServer())
      .post('/api/v1/crm/orders')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        customerId,
        title: `Đơn giao màn hình ${runId}`,
        status: 'CONFIRMED',
        items: [{ name: `Màn hình 4K ${runId}`, quantity: 3, unitPriceVnd: 2_000_000, discountVnd: 0 }],
        taxRatePercent: 10,
      });
    expect(ord.status).toBe(201);
    salesOrderId = ord.body.order.id as string;

    const issueRes = await request(app.getHttpServer())
      .post(`/api/v1/supply/sales-orders/${salesOrderId}/issue`)
      .set('Authorization', `Bearer ${warehouseToken}`)
      .send({
        warehouseId,
        items: [{ productId, quantity: 3 }],
      });
    expect(issueRes.status).toBe(201);
    expect(issueRes.body.movements[0].balanceAfter).toBe(12);
    expect(issueRes.body.movements[0].referenceType).toBe('SALES_ORDER');

    const refreshedOrder = await owner.salesOrder.findUniqueOrThrow({ where: { id: salesOrderId } });
    expect(refreshedOrder.status).toBe('DELIVERED');
  });
});
