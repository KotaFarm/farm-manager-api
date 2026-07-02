import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { jwtVerify } from 'jose';

export interface AuthUser {
  id: string;
  email?: string;
}

/**
 * Verifies the Supabase-issued (Google) JWT on every protected request.
 * This is the ONLY authentication boundary — the frontend is never trusted.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly secret = new TextEncoder().encode(
    process.env.SUPABASE_JWT_SECRET ?? '',
  );
  private readonly audience = process.env.SUPABASE_JWT_AUD ?? 'authenticated';

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header: string = req.headers?.['authorization'] ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new UnauthorizedException('Missing bearer token');

    try {
      const { payload } = await jwtVerify(token, this.secret, {
        audience: this.audience,
      });
      req.user = {
        id: payload.sub as string,
        email: (payload as { email?: string }).email,
      } satisfies AuthUser;
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }
}
