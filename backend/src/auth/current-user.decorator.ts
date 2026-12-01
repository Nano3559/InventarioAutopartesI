import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Identidad que el `JwtStrategy` adjunta a cada request autenticado.
 *
 * `scope` distingue una sesión personal (`user`, la de siempre) de una
 * **sesión de terminal** (kiosco/Tiqueador) que tiene rol limitado, sede fija y
 * revocación independiente (AUD3-SEG-024 / B-AUD-03).
 */
export interface AuthUser {
  id: number;
  email: string;
  rol: string;
  tiendaId: number | null;
  scope?: 'user' | 'terminal';
  terminalSessionId?: number;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const req = ctx.switchToHttp().getRequest<{ user: AuthUser }>();
    return req.user;
  },
);
