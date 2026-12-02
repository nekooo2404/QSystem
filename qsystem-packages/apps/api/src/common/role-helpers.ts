import type { ScopeRole } from '../prisma/prisma-scope.extension';

export const MANAGEMENT_ROLES: readonly ScopeRole[] = ['DIRECTOR', 'MANAGER'];
export const HR_MANAGEMENT_ROLES: readonly ScopeRole[] = ['DIRECTOR', 'MANAGER', 'HR'];
export const PAYROLL_READ_ROLES: readonly ScopeRole[] = ['DIRECTOR', 'MANAGER', 'ACCOUNTANT'];
export const CRM_SPECIALIST_ROLES: readonly ScopeRole[] = ['DIRECTOR', 'MANAGER', 'MARKETER'];
export const SUPPLY_INVENTORY_ROLES: readonly ScopeRole[] = ['DIRECTOR', 'MANAGER', 'WAREHOUSE', 'ACCOUNTANT'];
export const SUPPLY_PROCUREMENT_ROLES: readonly ScopeRole[] = ['DIRECTOR', 'MANAGER', 'BUYER', 'ACCOUNTANT'];
export const ASSET_MANAGEMENT_ROLES: readonly ScopeRole[] = ['DIRECTOR', 'MANAGER', 'ASSET_MANAGER'];
export const FINANCE_ROLES: readonly ScopeRole[] = ['DIRECTOR', 'ACCOUNTANT'];

export function isManagementRole(role: ScopeRole): boolean {
  return role === 'DIRECTOR' || role === 'MANAGER';
}

export function isHrManagerRole(role: ScopeRole): boolean {
  return role === 'DIRECTOR' || role === 'MANAGER' || role === 'HR';
}

export function isPayrollReadRole(role: ScopeRole): boolean {
  return role === 'DIRECTOR' || role === 'MANAGER' || role === 'ACCOUNTANT';
}

export function isEmployeeEquivalentRole(role: ScopeRole): boolean {
  return !isManagementRole(role);
}
