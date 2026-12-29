import { describe, expect, it } from 'vitest';
import {
  buildMobileTabSlots,
  isRouteActive,
  type NavRouteItem,
} from '../src/domain/navigation';

describe('domain/navigation', () => {
  const routes: NavRouteItem[] = [
    { key: 'task', href: '/', label: 'Công việc' },
    { key: 'hrm', href: '/org', label: 'Nhân sự' },
    { key: 'crm', href: '/crm', label: 'Khách hàng' },
    { key: 'flow', href: '/flow', label: 'Quy trình' },
    { key: 'finance', href: '/finance', label: 'Tài chính' },
    { key: 'supply', href: '/supply', label: 'Kho vận' },
  ];

  it('caps mobile primary tabs to 4 slots plus overflow when routes exceed 5', () => {
    const result = buildMobileTabSlots(routes, 5);
    expect(result.primary).toHaveLength(4);
    expect(result.overflow).toHaveLength(2);
    expect(result.hasOverflow).toBe(true);
    expect(result.overflow.map((r) => r.key)).toEqual(['finance', 'supply']);
  });

  it('returns all routes as primary when count is within maxSlots', () => {
    const small = routes.slice(0, 4);
    const result = buildMobileTabSlots(small, 5);
    expect(result.primary).toHaveLength(4);
    expect(result.overflow).toHaveLength(0);
    expect(result.hasOverflow).toBe(false);
  });

  it('matches exact root route and prefix sub-routes accurately', () => {
    expect(isRouteActive('/', '/')).toBe(true);
    expect(isRouteActive('/org', '/')).toBe(false);
    expect(isRouteActive('/org/attendance', '/org')).toBe(true);
    expect(isRouteActive('/organization', '/org')).toBe(false);
  });
});
