import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Observable, tap } from 'rxjs';
import { AuthUser } from '../common/auth-user';
import { AuditService } from './audit.service';

const METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{
      method?: string;
      originalUrl?: string;
      url?: string;
      user?: AuthUser;
    }>();
    const method = request.method ?? 'GET';
    if (!METHODS.has(method)) return next.handle();
    const path = (request.originalUrl || request.url || '').split('?')[0];
    if (path === '/api/activity') return next.handle();

    return next.handle().pipe(
      tap((body) => {
        const actor = actorFrom(request.user, path, body);
        void this.audit
          .record({
            actorId: actor?.id ?? null,
            actorName: actor?.name ?? 'Unknown',
            actorRole: actor?.role ?? null,
            method,
            path,
            action: describeAction(method, path),
          })
          .catch(() => undefined);
      }),
    );
  }
}

function actorFrom(user: AuthUser | undefined, path: string, body: unknown) {
  if (user) return { id: user.id, name: user.fullName, role: user.role };
  if (path === '/api/auth/login' && body && typeof body === 'object' && 'user' in body) {
    const signedIn = (body as { user?: { id?: string; fullName?: string; role?: Role } }).user;
    if (signedIn?.id && signedIn.fullName) {
      return { id: signedIn.id, name: signedIn.fullName, role: signedIn.role ?? null };
    }
  }
  return null;
}

function describeAction(method: string, path: string) {
  const pattern = `${method} ${path.replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')}`;
  const labels: Record<string, string> = {
    'POST /api/auth/login': 'Signed in',
    'PATCH /api/auth/password': 'Changed their password',
    'PATCH /api/auth/profile': 'Updated their profile',
    'POST /api/sales': 'Recorded a sale',
    'POST /api/sales/:id/void': 'Voided a sale',
    'POST /api/returns': 'Recorded a return',
    'POST /api/damages': 'Recorded damage',
    'POST /api/products': 'Added a product',
    'PATCH /api/products/:id': 'Updated a product',
    'DELETE /api/products/:id': 'Removed a product',
    'POST /api/products/:id/images': 'Added product photos',
    'DELETE /api/products/:id/images/:id': 'Removed a product photo',
    'POST /api/stock/intakes': 'Received stock',
    'POST /api/stock/adjustments': 'Adjusted stock',
    'POST /api/stock/transfers': 'Moved packs from wholesale to retail',
    'POST /api/users': 'Created an account',
    'PATCH /api/users/:id': 'Updated an account',
    'POST /api/categories': 'Added a category',
    'PATCH /api/categories/:id': 'Updated a category',
    'DELETE /api/categories/:id': 'Deleted a category',
    'POST /api/suppliers': 'Added a supplier',
    'PATCH /api/suppliers/:id': 'Updated a supplier',
    'POST /api/customers': 'Added a customer',
    'PATCH /api/customers/:id': 'Updated a customer',
    'POST /api/customers/:id/payments': 'Recorded a customer payment',
    'PATCH /api/settings': 'Updated the store profile',
    'PATCH /api/notifications/:id/read': 'Read an alert',
    'PATCH /api/notifications/read-all': 'Marked alerts as read',
  };
  return labels[pattern] ?? pattern;
}
