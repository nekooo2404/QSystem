import { describe, expect, it, vi } from 'vitest';
import {
  CreateBackgroundJobSchema,
  CreateCrmContactSchema,
  CreateCrmDealSchema,
  QSystemApiError,
  UpdateCrmDealSchema,
  buildOpenApiSpec,
  createQSystemClient,
  decodeCursor,
  encodeCursor,
} from '../src/index';

describe('@qsystem/contracts v1 architecture extensions', () => {
  it('encodes and decodes opaque keyset pagination cursors safely', () => {
    const token = encodeCursor({ id: 'task-123', ts: '2026-11-28T10:00:00.000Z' });
    expect(decodeCursor(token)).toEqual({ id: 'task-123', ts: '2026-11-28T10:00:00.000Z' });
    expect(decodeCursor('not-valid-base64-json!!!')).toBeNull();
    expect(decodeCursor(undefined)).toBeNull();
  });

  it('builds an OpenAPI 3.1 spec covering v1 Tasks, CRM Deals/Contacts, Reports, Jobs, and headers', () => {
    const spec = buildOpenApiSpec({ serverUrl: 'https://api.qsystem.local', version: '1.0.0' });
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/api/v1/tasks']).toBeDefined();
    expect(spec.paths['/api/v1/crm/customers']).toBeDefined();
    expect(spec.paths['/api/v1/crm/deals']).toBeDefined();
    expect(spec.paths['/api/v1/crm/contacts']).toBeDefined();
    expect(spec.paths['/api/v1/reports/tasks/overview']).toBeDefined();
    expect(spec.paths['/api/v1/reports/crm/summary']).toBeDefined();
    expect(spec.paths['/api/v1/reports/hrm/overview']).toBeDefined();
    expect(spec.paths['/api/v1/jobs']).toBeDefined();
    expect(spec.paths['/api/v1/jobs/{id}']).toBeDefined();
    expect(spec.components.parameters.IdempotencyKey.name).toBe('Idempotency-Key');
    expect(spec.components.parameters.Traceparent.name).toBe('traceparent');
  });

  it('validates CRM Deal, Contact, and Background Job schemas including optimistic locking version', () => {
    const deal = CreateCrmDealSchema.parse({
      name: 'Enterprise License',
      customerId: 'cust-1',
      amountVnd: 250_000_000,
      stage: 'Báo giá',
    });
    expect(deal.stage).toBe('Báo giá');

    const updateDeal = UpdateCrmDealSchema.parse({ stage: 'Đàm phán', version: 2 });
    expect(updateDeal.version).toBe(2);

    const contact = CreateCrmContactSchema.parse({
      fullName: 'Nguyễn Văn A',
      jobTitle: 'CTO',
      customerId: 'cust-1',
      phone: '0901234567',
      email: 'a@corp.vn',
      contactRole: 'Đầu mối chính',
      channel: 'Email',
    });
    expect(contact.contactRole).toBe('Đầu mối chính');

    const job = CreateBackgroundJobSchema.parse({
      type: 'REPORT_EXPORT',
      payload: { reportType: 'tasks' },
    });
    expect(job.type).toBe('REPORT_EXPORT');
  });

  it('typed API client sends Auth, Idempotency-Key, X-Request-Id, traceparent and wraps coded errors', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, job: { id: 'job-1', status: 'QUEUED' } }), {
        status: 202,
        headers: { 'content-type': 'application/json', 'x-request-id': 'req-42' },
      }),
    );

    const client = createQSystemClient({
      baseUrl: 'http://localhost:3001/',
      getToken: () => 'jwt-token',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await client.jobs.enqueue(
      { type: 'REPORT_EXPORT', payload: { reportType: 'crm' } },
      {
        idempotencyKey: 'idem-001',
        requestId: 'req-42',
        traceparent: '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
      },
    );

    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit & { headers: Record<string, string> },
    ];
    expect(calledUrl).toBe('http://localhost:3001/api/v1/jobs');
    expect(calledInit.headers.Authorization).toBe('Bearer jwt-token');
    expect(calledInit.headers['Idempotency-Key']).toBe('idem-001');
    expect(calledInit.headers['X-Request-Id']).toBe('req-42');
    expect(calledInit.headers.traceparent).toBe(
      '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
    );

    const errFetch = vi.fn(async () =>
      new Response(JSON.stringify({ code: 'VERSION_CONFLICT', message: 'Stale version' }), {
        status: 409,
        headers: { 'content-type': 'application/json', 'x-request-id': 'req-99' },
      }),
    );
    const errClient = createQSystemClient({
      baseUrl: 'http://localhost:3001',
      fetchImpl: errFetch as unknown as typeof fetch,
    });

    await expect(errClient.crm.updateDeal('d-1', { version: 1 })).rejects.toMatchObject({
      name: 'QSystemApiError',
      status: 409,
      code: 'VERSION_CONFLICT',
      requestId: 'req-99',
    });
    expect(new QSystemApiError(409, 'VERSION_CONFLICT', 'Stale')).toBeInstanceOf(Error);
  });
});
