import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request as ExpressRequest } from 'express';
import { assertCookieWriteCsrf } from './csrf.util';
import { ACCESS_COOKIE, codedUnauthorized, IamService, type RequestViewer } from './iam.service';

export const PUBLIC_KEY = 'qsystem:isPublic';

/** Marks a route public (login/refresh). Logout is public-idempotent. */
export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata(PUBLIC_KEY, true);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(IamService) private readonly iam: IamService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    const req = context.switchToHttp().getRequest<
      ExpressRequest & {
        user?: RequestViewer;
      }
    >();
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ') && header.length > 'Bearer '.length) {
      req.user = await this.iam.verifyAccessAsync(header.slice('Bearer '.length).trim());
      return true;
    }

    const cookieToken = (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
    if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
      assertCookieWriteCsrf(req);
      req.user = await this.iam.verifyAccessAsync(cookieToken.trim());
      return true;
    }

    // Coded 401 per brief minimum {code,message} — never Nest's default
    // uncoded {statusCode,message} shape.
    throw codedUnauthorized('UNAUTHORIZED', 'Missing or invalid access token');
  }
}
