/**
 * OpenAPI 3.1.0 specification and reusable component schemas for QSystem API v1.
 * Keeps `openApiComponents` backward compatible while adding full v1 paths,
 * cursor pagination, idempotency, optimistic locking, CRM, Reporting, and Jobs.
 */
export const openApiComponents = {
  schemas: {
    LoginInput: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email' },
        password: { type: 'string', minLength: 1 },
      },
    },
    ChangePasswordInput: {
      type: 'object',
      required: ['oldPassword', 'newPassword'],
      properties: {
        oldPassword: { type: 'string', minLength: 1 },
        newPassword: { type: 'string', minLength: 8 },
      },
    },
    MeResponse: {
      type: 'object',
      required: ['id', 'email', 'name', 'role', 'departmentId', 'managedDepartmentIds'],
      properties: {
        id: { type: 'string' },
        email: { type: 'string', format: 'email' },
        name: { type: 'string' },
        role: {
          type: 'string',
          enum: [
            'DIRECTOR',
            'MANAGER',
            'EMPLOYEE',
            'HR',
            'ACCOUNTANT',
            'WAREHOUSE',
            'BUYER',
            'ASSET_MANAGER',
            'MARKETER',
          ],
        },
        departmentId: { type: ['string', 'null'] },
        managedDepartmentIds: { type: 'array', items: { type: 'string' } },
      },
    },
    ApiError: {
      type: 'object',
      required: ['code', 'message'],
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        details: {},
      },
    },
    CursorPageInfo: {
      type: 'object',
      required: ['nextCursor', 'hasMore', 'limit'],
      properties: {
        nextCursor: { type: ['string', 'null'] },
        hasMore: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
    MoneyVnd: {
      type: 'integer',
      minimum: 0,
      description: 'Canonical integer amount in Vietnamese Dong (VND), zero decimal places.',
    },
    IsoDateUtc: {
      type: 'string',
      format: 'date-time',
      description: 'Canonical ISO-8601 UTC timestamp (YYYY-MM-DDTHH:mm:ss.sssZ).',
    },
    PayrollPeriodStatus: {
      type: 'string',
      enum: ['DRAFT', 'FINALIZED', 'PAID'],
      description: 'One-way payroll lifecycle: DRAFT -> FINALIZED -> PAID.',
    },
    PayrollTotalsScope: {
      type: 'string',
      enum: ['COMPANY', 'DEPARTMENT', 'SELF'],
      description: 'Field-level authorization scope applied to returned payroll totals.',
    },
    WorkflowDecision: {
      type: 'string',
      enum: ['APPROVE', 'REJECT', 'CANCEL'],
    },
    CreateDepartmentInput: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1 },
        managerId: { type: 'string' },
        parentId: { type: 'string' },
      },
    },
    UpdateDepartmentInput: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1 },
        managerId: { type: 'string' },
        parentId: { type: 'string' },
      },
    },
    UpdateUserInput: {
      type: 'object',
      properties: {
        role: {
          type: 'string',
          enum: [
            'DIRECTOR',
            'MANAGER',
            'EMPLOYEE',
            'HR',
            'ACCOUNTANT',
            'WAREHOUSE',
            'BUYER',
            'ASSET_MANAGER',
            'MARKETER',
          ],
        },
        departmentId: { type: ['string', 'null'] },
        reportsToId: { type: 'string' },
      },
    },
    TaskPayload4W: {
      type: 'object',
      required: ['what', 'who', 'when', 'where'],
      properties: {
        what: { type: 'string', minLength: 1 },
        who: { type: 'string', minLength: 1 },
        when: { type: 'string', minLength: 1 },
        where: { type: 'string', minLength: 1 },
        flow: { type: 'string' },
        action: { type: 'string' },
        version: { type: 'integer', minimum: 1 },
      },
    },
    CrmCustomerInput: {
      type: 'object',
      required: ['name', 'email'],
      properties: {
        name: { type: 'string' },
        email: { type: 'string', format: 'email' },
        industry: { type: 'string' },
        segment: { type: 'string', enum: ['enterprise', 'individual'] },
        stage: { type: 'string', enum: ['Mới', 'Tiềm năng', 'Đàm phán', 'Đang chăm sóc'] },
        version: { type: 'integer', minimum: 1 },
      },
    },
    CrmDealInput: {
      type: 'object',
      required: ['name', 'customerId', 'amountVnd', 'stage'],
      properties: {
        name: { type: 'string' },
        customerId: { type: 'string' },
        amountVnd: { type: 'number', minimum: 0 },
        stage: {
          type: 'string',
          enum: ['Tiếp cận', 'Khảo sát', 'Báo giá', 'Đàm phán', 'Chốt thành công', 'Thất bại'],
        },
        probability: { type: 'integer', minimum: 0, maximum: 100 },
        expectedCloseIso: { type: ['string', 'null'] },
        notes: { type: 'string' },
        version: { type: 'integer', minimum: 1 },
      },
    },
    CrmContactInput: {
      type: 'object',
      required: ['fullName', 'jobTitle', 'customerId', 'phone', 'email', 'contactRole', 'channel'],
      properties: {
        fullName: { type: 'string' },
        jobTitle: { type: 'string' },
        customerId: { type: 'string' },
        phone: { type: 'string' },
        email: { type: 'string', format: 'email' },
        contactRole: {
          type: 'string',
          enum: ['Đầu mối chính', 'Đầu mối kỹ thuật', 'Đầu mối thanh toán', 'Liên hệ phụ'],
        },
        channel: { type: 'string', enum: ['Điện thoại', 'Email', 'Zalo', 'Gặp trực tiếp'] },
        version: { type: 'integer', minimum: 1 },
      },
    },
    BackgroundJob: {
      type: 'object',
      required: ['id', 'type', 'status', 'actorId', 'attempts', 'maxAttempts', 'createdAt'],
      properties: {
        id: { type: 'string' },
        type: {
          type: 'string',
          enum: ['REPORT_EXPORT', 'RECURRING_TASKS_SWEEP', 'SEARCH_REINDEX', 'PAYROLL_CALCULATE'],
        },
        status: { type: 'string', enum: ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'DEAD'] },
        actorId: { type: 'string' },
        payload: { type: ['object', 'null'] },
        result: { type: ['object', 'null'] },
        error: { type: ['string', 'null'] },
        attempts: { type: 'integer' },
        maxAttempts: { type: 'integer' },
        traceId: { type: ['string', 'null'] },
        createdAt: { type: 'string', format: 'date-time' },
      },
    },
    NotifyPayload: {
      type: 'object',
      required: ['channel', 'recipient'],
      properties: {
        channel: { type: 'string', enum: ['EMAIL', 'VIBER', 'SOCKET'] },
        recipient: { type: 'string', minLength: 1 },
        recipientId: { type: 'string' },
        payload: { type: 'object' },
        tenantId: { type: ['string', 'null'] },
      },
    },
    SearchQuery: {
      type: 'object',
      required: ['q'],
      properties: {
        q: { type: 'string', minLength: 1 },
        limit: { type: 'integer', default: 20 },
        offset: { type: 'integer', default: 0 },
        filters: { type: 'object' },
      },
    },
    SearchResult: {
      type: 'object',
      required: ['hits', 'total', 'limit', 'offset'],
      properties: {
        hits: { type: 'array', items: { type: 'object' } },
        total: { type: 'integer' },
        limit: { type: 'integer' },
        offset: { type: 'integer' },
      },
    },
  },
  parameters: {
    IdempotencyKey: {
      name: 'Idempotency-Key',
      in: 'header',
      required: false,
      description: 'Unique key to make mutating requests safe to retry without duplicate creation.',
      schema: { type: 'string', maxLength: 128 },
    },
    RequestId: {
      name: 'X-Request-Id',
      in: 'header',
      required: false,
      description: 'Correlation identifier propagated across API logs, outbox events, and workers.',
      schema: { type: 'string', maxLength: 128 },
    },
    Traceparent: {
      name: 'traceparent',
      in: 'header',
      required: false,
      description: 'W3C Trace Context header for distributed tracing.',
      schema: { type: 'string' },
    },
    Cursor: {
      name: 'cursor',
      in: 'query',
      required: false,
      description: 'Opaque base64url pagination cursor returned by pageInfo.nextCursor.',
      schema: { type: 'string' },
    },
    Limit: {
      name: 'limit',
      in: 'query',
      required: false,
      description: 'Maximum items per page (1..100).',
      schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
    },
  },
  securitySchemes: {
    bearerAuth: {
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    },
  },
} as const;

export function buildOpenApiSpec(options?: { serverUrl?: string; version?: string }) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'QSystem Enterprise API',
      version: options?.version ?? '1.0.0',
      description:
        'Domain-Driven Modular Monolith API for QSystem (IAM, Organization, QTask, QHRM, QCRM, QSocial, Workflow, Reporting, Async Jobs). Legacy /org/* endpoints remain active during transition.',
    },
    servers: [{ url: options?.serverUrl ?? '/' }],
    security: [{ bearerAuth: [] }],
    components: openApiComponents,
    paths: {
      '/api/v1/openapi.json': {
        get: { summary: 'OpenAPI 3.1 document', tags: ['Meta'], responses: { '200': { description: 'OpenAPI JSON' } } },
      },
      '/api/v1/tasks': {
        get: {
          summary: 'List scoped tasks (cursor or page pagination)',
          tags: ['QTask'],
          parameters: [
            { $ref: '#/components/parameters/Cursor' },
            { $ref: '#/components/parameters/Limit' },
          ],
          responses: { '200': { description: 'Paginated task list' } },
        },
        post: {
          summary: 'Create task (4W validated, idempotent, emits TaskCreated.v1/TaskAssigned.v1)',
          tags: ['QTask'],
          parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/TaskPayload4W' } } },
          },
          responses: { '201': { description: 'Task created' }, '422': { description: 'TASK_4W_INCOMPLETE' } },
        },
      },
      '/api/v1/tasks/{id}': {
        patch: {
          summary: 'Update task with optimistic locking (version)',
          tags: ['QTask'],
          parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
          responses: { '200': { description: 'Task updated' }, '409': { description: 'VERSION_CONFLICT' } },
        },
      },
      '/api/v1/crm/customers': {
        get: {
          summary: 'List CRM customers (cursor paginated)',
          tags: ['QCRM'],
          parameters: [
            { $ref: '#/components/parameters/Cursor' },
            { $ref: '#/components/parameters/Limit' },
          ],
          responses: { '200': { description: 'Customer list' } },
        },
        post: {
          summary: 'Create CRM customer',
          tags: ['QCRM'],
          parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/CrmCustomerInput' } } },
          },
          responses: { '201': { description: 'Customer created' } },
        },
      },
      '/api/v1/crm/deals': {
        get: {
          summary: 'List CRM deals / opportunities (cursor paginated)',
          tags: ['QCRM'],
          parameters: [
            { $ref: '#/components/parameters/Cursor' },
            { $ref: '#/components/parameters/Limit' },
          ],
          responses: { '200': { description: 'Deal list' } },
        },
        post: {
          summary: 'Create CRM deal',
          tags: ['QCRM'],
          parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/CrmDealInput' } } },
          },
          responses: { '201': { description: 'Deal created' } },
        },
      },
      '/api/v1/crm/deals/{id}': {
        patch: {
          summary: 'Update CRM deal with optimistic locking (version)',
          tags: ['QCRM'],
          responses: { '200': { description: 'Deal updated' }, '409': { description: 'VERSION_CONFLICT' } },
        },
        delete: {
          summary: 'Delete CRM deal',
          tags: ['QCRM'],
          responses: { '200': { description: 'Deal deleted' } },
        },
      },
      '/api/v1/crm/contacts': {
        get: {
          summary: 'List CRM contacts (cursor paginated)',
          tags: ['QCRM'],
          parameters: [
            { $ref: '#/components/parameters/Cursor' },
            { $ref: '#/components/parameters/Limit' },
          ],
          responses: { '200': { description: 'Contact list' } },
        },
        post: {
          summary: 'Create CRM contact',
          tags: ['QCRM'],
          parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/CrmContactInput' } } },
          },
          responses: { '201': { description: 'Contact created' } },
        },
      },
      '/api/v1/hrm/leaves': {
        get: { summary: 'List leave requests', tags: ['QHRM'], responses: { '200': { description: 'Leave requests' } } },
        post: {
          summary: 'Submit leave request',
          tags: ['QHRM'],
          parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
          responses: { '201': { description: 'Leave created' } },
        },
      },
      '/api/v1/hrm/attendance': {
        get: { summary: 'List attendance records', tags: ['QHRM'], responses: { '200': { description: 'Attendance list' } } },
      },
      '/api/v1/reports/tasks/overview': {
        get: { summary: 'QTask analytics overview', tags: ['Reporting'], responses: { '200': { description: 'Task analytics' } } },
      },
      '/api/v1/reports/crm/summary': {
        get: { summary: 'QCRM pipeline & won revenue summary', tags: ['Reporting'], responses: { '200': { description: 'CRM summary' } } },
      },
      '/api/v1/reports/hrm/overview': {
        get: { summary: 'QHRM analytics overview', tags: ['Reporting'], responses: { '200': { description: 'HRM analytics' } } },
      },
      '/api/v1/jobs': {
        get: {
          summary: 'List async background jobs',
          tags: ['Jobs'],
          parameters: [
            { $ref: '#/components/parameters/Cursor' },
            { $ref: '#/components/parameters/Limit' },
          ],
          responses: { '200': { description: 'Background jobs list' } },
        },
        post: {
          summary: 'Enqueue long-running background job (202 Accepted)',
          tags: ['Jobs'],
          parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
          responses: { '202': { description: 'Job queued' } },
        },
      },
      '/api/v1/jobs/{id}': {
        get: {
          summary: 'Inspect async background job status and result',
          tags: ['Jobs'],
          responses: {
            '200': {
              description: 'Background job record',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/BackgroundJob' } } },
            },
            '404': { description: 'Job not found' },
          },
        },
      },
      '/api/v1/jobs/queue/metrics': {
        get: {
          summary: 'Outbox, notification, and job queue observability metrics (DIRECTOR only)',
          tags: ['Jobs'],
          responses: { '200': { description: 'Queue depth and dead-letter counts' } },
        },
      },
      '/api/v1/jobs/dead-letter': {
        get: {
          summary: 'Inspect dead-letter background jobs and outbox domain events (DIRECTOR only)',
          tags: ['Jobs'],
          responses: { '200': { description: 'Dead-letter jobs and domain events' }, '403': { description: 'Forbidden' } },
        },
      },
      '/api/v1/jobs/dead-letter/{id}/retry': {
        post: {
          summary: 'Retry a DEAD background job (DIRECTOR only)',
          tags: ['Jobs'],
          parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
          responses: { '201': { description: 'Job requeued' }, '403': { description: 'Forbidden' } },
        },
      },
      '/api/v1/jobs/outbox/dead-letter/{id}/retry': {
        post: {
          summary: 'Retry a DEAD outbox domain event (DIRECTOR only)',
          tags: ['Jobs'],
          parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
          responses: { '201': { description: 'Event requeued' }, '403': { description: 'Forbidden' } },
        },
      },
      '/api/v1/hrm/payroll': {
        get: {
          summary: 'Get payroll period scoped by caller authority (COMPANY / DEPARTMENT / SELF)',
          tags: ['QHRM'],
          responses: { '200': { description: 'Scoped payroll period and payslips' } },
        },
      },
      '/api/v1/hrm/payroll/payslips/{id}': {
        patch: {
          summary: 'Update payslip within scope; recalculates company totals via SECURITY DEFINER',
          tags: ['QHRM'],
          responses: { '200': { description: 'Payslip updated' } },
        },
      },
      '/api/v1/hrm/payroll/{month}/status': {
        patch: {
          summary: 'Advance payroll status one-way DRAFT -> FINALIZED -> PAID (DIRECTOR only)',
          tags: ['QHRM'],
          responses: { '200': { description: 'Status transitioned' }, '403': { description: 'Forbidden' } },
        },
      },
      '/api/v1/workflow/templates': {
        get: {
          summary: 'List declarative multi-step approval workflow templates',
          tags: ['Workflow'],
          responses: { '200': { description: 'Workflow templates catalog' } },
        },
      },
      '/api/v1/workflow/delegations': {
        get: {
          summary: 'List approval delegations within caller scope',
          tags: ['Workflow'],
          responses: { '200': { description: 'Approval delegations' } },
        },
        post: {
          summary: 'Create approval delegation (MANAGER / DIRECTOR)',
          tags: ['Workflow'],
          responses: { '201': { description: 'Delegation created' } },
        },
      },
      '/api/v1/auth/sso/providers': {
        get: {
          summary: 'Discover enabled enterprise OIDC/SAML SSO providers and MFA policy',
          tags: ['Auth'],
          security: [],
          responses: { '200': { description: 'Enabled enterprise SSO providers' } },
        },
      },
      '/api/v1/observability/metrics': {
        get: {
          summary: 'Structured JSON observability snapshot (DIRECTOR only)',
          tags: ['Observability'],
          responses: { '200': { description: 'Runtime, HTTP p95/p99, SQL, and queue metrics' }, '403': { description: 'Forbidden' } },
        },
      },
    },
  } as const;
}
