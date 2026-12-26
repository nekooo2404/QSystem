import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request as ExpressRequest } from 'express';
import type { RequestViewer } from './iam.service';
import { PUBLIC_KEY } from './jwt-auth.guard';
import { SsoEntitlementService } from './sso-entitlement.service';

@Injectable()
export class SsoEntitlementGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SsoEntitlementService) private readonly entitlementService: SsoEntitlementService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<ExpressRequest & { user?: RequestViewer }>();
    const path = req.path || req.url || '';
    this.entitlementService.assertRequestAllowed(path, req.user, req.method || 'GET');
    return true;
  }
}
