import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../auth-user';

@Injectable()
export class InvestorGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      user?: AuthUser;
      method?: string;
      originalUrl?: string;
      url?: string;
    }>();
    if (request.user?.role !== Role.INVESTOR) return true;

    const method = request.method ?? 'GET';
    const path = (request.originalUrl || request.url || '').split('?')[0];
    if (method === 'GET' && investorCanRead(path)) return true;
    if (method === 'PATCH' && (path === '/api/auth/password' || path === '/api/auth/profile')) return true;
    throw new ForbiddenException('An investor can view the reports and update their own profile');
  }
}

function investorCanRead(path: string) {
  if (path === '/api/auth/me' || path === '/api/settings' || path === '/api/activity') return true;
  if (path === '/api/reports/analytics' || path === '/api/reports/overview') return true;
  if (path === '/api/sales' || path.startsWith('/api/sales/')) return true;
  if (path === '/api/products' || /^\/api\/products\/[^/]+$/.test(path)) return true;
  return false;
}
