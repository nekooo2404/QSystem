/**
 * Enterprise IAM — RBAC + ABAC Policy Engine (Section 5.3)
 *
 * 5-layer authorization model:
 *   1. Identity  -> Principal (userId, primaryRole, functionalRoles, departmentId, managedDepartmentIds, mfaVerified)
 *   2. Role      -> Primary org role (DIRECTOR/MANAGER/EMPLOYEE) + functional roles (HR_ADMIN, ACCOUNTANT, SALES_MANAGER, SYSTEM_ADMIN, AUDITOR)
 *   3. Permission-> Fine-grained action (payroll.read, payroll.approve, payroll.pay, task.assign, crm.write, dlq.manage, audit.read, ...)
 *   4. Scope     -> SELF | TEAM | DEPARTMENT | COMPANY
 *   5. Policy    -> Resource-level + field-level evaluation (replaces ad-hoc `if (viewer.role === ...)` checks)
 */

export type PrimaryRole = 'DIRECTOR' | 'MANAGER' | 'EMPLOYEE';

export type FunctionalRole =
  | 'HR_ADMIN'
  | 'ACCOUNTANT'
  | 'SALES_MANAGER'
  | 'SYSTEM_ADMIN'
  | 'AUDITOR';

export type AccessScope = 'SELF' | 'TEAM' | 'DEPARTMENT' | 'COMPANY';

export type Permission =
  | 'payroll.read'
  | 'payroll.generate'
  | 'payroll.approve'
  | 'payroll.pay'
  | 'hrm.profile.read'
  | 'hrm.profile.write'
  | 'task.read'
  | 'task.assign'
  | 'task.update'
  | 'crm.read'
  | 'crm.write'
  | 'audit.read'
  | 'dlq.manage'
  | 'metrics.read'
  | 'user.manage';

export interface PolicyPrincipal {
  id: string;
  role: PrimaryRole;
  functionalRoles?: readonly FunctionalRole[];
  departmentId?: string | null;
  managedDepartmentIds?: readonly string[];
  mfaVerified?: boolean;
}

export interface PolicyResource {
  ownerId?: string | null;
  departmentId?: string | null;
  sensitivity?: 'PUBLIC' | 'INTERNAL' | 'CONFIDENTIAL' | 'RESTRICTED';
}

export interface PolicyDecision {
  allowed: boolean;
  scope: AccessScope | null;
  reason: string;
}

const SCOPE_RANK: Record<AccessScope, number> = {
  SELF: 1,
  TEAM: 2,
  DEPARTMENT: 3,
  COMPANY: 4,
};

type PermissionGrants = Partial<Record<Permission, AccessScope>>;

const PRIMARY_ROLE_GRANTS: Record<PrimaryRole, PermissionGrants> = {
  DIRECTOR: {
    'payroll.read': 'COMPANY',
    'payroll.generate': 'COMPANY',
    'payroll.approve': 'COMPANY',
    'payroll.pay': 'COMPANY',
    'hrm.profile.read': 'COMPANY',
    'hrm.profile.write': 'COMPANY',
    'task.read': 'COMPANY',
    'task.assign': 'COMPANY',
    'task.update': 'COMPANY',
    'crm.read': 'COMPANY',
    'crm.write': 'COMPANY',
    'audit.read': 'COMPANY',
    'dlq.manage': 'COMPANY',
    'metrics.read': 'COMPANY',
    'user.manage': 'COMPANY',
  },
  MANAGER: {
    'payroll.read': 'DEPARTMENT',
    'payroll.generate': 'DEPARTMENT',
    'hrm.profile.read': 'DEPARTMENT',
    'hrm.profile.write': 'DEPARTMENT',
    'task.read': 'DEPARTMENT',
    'task.assign': 'DEPARTMENT',
    'task.update': 'DEPARTMENT',
    'crm.read': 'DEPARTMENT',
    'crm.write': 'DEPARTMENT',
  },
  EMPLOYEE: {
    'payroll.read': 'SELF',
    'hrm.profile.read': 'SELF',
    'hrm.profile.write': 'SELF',
    'task.read': 'SELF',
    'task.update': 'SELF',
    'crm.read': 'SELF',
    'crm.write': 'SELF',
  },
};

const FUNCTIONAL_ROLE_GRANTS: Record<FunctionalRole, PermissionGrants> = {
  HR_ADMIN: {
    'payroll.read': 'COMPANY',
    'payroll.generate': 'COMPANY',
    'hrm.profile.read': 'COMPANY',
    'hrm.profile.write': 'COMPANY',
    'user.manage': 'COMPANY',
  },
  ACCOUNTANT: {
    'payroll.read': 'COMPANY',
    'payroll.pay': 'COMPANY',
  },
  SALES_MANAGER: {
    'crm.read': 'COMPANY',
    'crm.write': 'COMPANY',
  },
  SYSTEM_ADMIN: {
    'dlq.manage': 'COMPANY',
    'metrics.read': 'COMPANY',
    'user.manage': 'COMPANY',
  },
  AUDITOR: {
    'audit.read': 'COMPANY',
    'payroll.read': 'COMPANY',
    'hrm.profile.read': 'COMPANY',
  },
};

export function resolvePermissionScope(
  principal: PolicyPrincipal,
  permission: Permission,
): AccessScope | null {
  let best: AccessScope | null = PRIMARY_ROLE_GRANTS[principal.role]?.[permission] ?? null;

  for (const fnRole of principal.functionalRoles ?? []) {
    const grant = FUNCTIONAL_ROLE_GRANTS[fnRole]?.[permission];
    if (grant && (!best || SCOPE_RANK[grant] > SCOPE_RANK[best])) {
      best = grant;
    }
  }
  return best;
}

/** Stable permission list exposed to the UI for capability-driven workspaces. */
export function listRolePermissions(role: PrimaryRole): Permission[] {
  return Object.keys(PRIMARY_ROLE_GRANTS[role] ?? {}) as Permission[];
}

export function evaluatePolicy(
  principal: PolicyPrincipal,
  permission: Permission,
  resource?: PolicyResource,
): PolicyDecision {
  const scope = resolvePermissionScope(principal, permission);
  if (!scope) {
    return { allowed: false, scope: null, reason: `DENY_MISSING_PERMISSION:${permission}` };
  }

  // ABAC condition: RESTRICTED sensitivity operations require MFA when enforced
  if (
    resource?.sensitivity === 'RESTRICTED' &&
    process.env.REQUIRE_MFA_FOR_RESTRICTED === 'true' &&
    !principal.mfaVerified
  ) {
    return { allowed: false, scope, reason: 'DENY_MFA_REQUIRED' };
  }

  if (!resource) {
    return { allowed: true, scope, reason: `ALLOW_${scope}` };
  }

  if (scope === 'COMPANY') {
    return { allowed: true, scope, reason: 'ALLOW_COMPANY' };
  }

  if (resource.ownerId && resource.ownerId === principal.id) {
    return { allowed: true, scope, reason: 'ALLOW_SELF' };
  }

  if (scope === 'DEPARTMENT' || scope === 'TEAM') {
    const managed = principal.managedDepartmentIds ?? [];
    if (
      resource.departmentId &&
      (managed.includes(resource.departmentId) || resource.departmentId === principal.departmentId)
    ) {
      return { allowed: true, scope, reason: `ALLOW_${scope}` };
    }
  }

  return { allowed: false, scope, reason: `DENY_OUT_OF_SCOPE:${scope}` };
}

/**
 * Field-level authorization helper (Section 3.2 & 5.3):
 * returns the allowed fields for sensitive resources based on principal scope.
 */
export function allowedPayrollPeriodFields(principal: PolicyPrincipal): {
  totalsScope: AccessScope;
  canSeeCompanyTotals: boolean;
  canEditSnapshot: boolean;
} {
  const readScope = resolvePermissionScope(principal, 'payroll.read') ?? 'SELF';
  const genScope = resolvePermissionScope(principal, 'payroll.generate');
  return {
    totalsScope: readScope,
    canSeeCompanyTotals: readScope === 'COMPANY',
    canEditSnapshot: genScope === 'COMPANY',
  };
}
