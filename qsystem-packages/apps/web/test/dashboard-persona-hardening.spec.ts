import { describe, expect, it } from 'vitest';
import { resolvePersona } from '../src/features/task/types/dashboard-persona';

describe('dashboard persona resolution', () => {
  it('uses explicit department type or permission, never department name', () => {
    expect(
      resolvePersona({
        role: 'EMPLOYEE',
        departmentName: 'HR',
        departmentType: 'GENERAL',
        permissions: [],
      }),
    ).toBe('employee');

    expect(
      resolvePersona({
        role: 'EMPLOYEE',
        departmentName: 'People Operations',
        departmentType: 'HR',
        permissions: [],
      }),
    ).toBe('hr');

    expect(
      resolvePersona({
        role: 'EMPLOYEE',
        departmentName: 'Commercial',
        departmentType: 'GENERAL',
        permissions: ['crm.write'],
      }),
    ).toBe('sales');
  });
});
