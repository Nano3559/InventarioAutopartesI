import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { DataSource } from 'typeorm';
import { User } from '../entities/user.entity';
import { TerminalSession } from '../entities/terminal-session.entity';
import { secretoJwt } from '../common/env';

export interface JwtPayload {
  sub: number;
  email: string;
  rol: string;
  tiendaId: number | null;
  /** Versión de sesión del usuario; si no coincide con la BD, el token se revoca. */
  tokenVersion?: number;
  /** `terminal` para tokens de kiosco con alcance limitado. */
  scope?: 'user' | 'terminal';
  terminalSessionId?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(@InjectDataSource() private dataSource: DataSource) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secretoJwt(),
    });
  }

  /**
   * Revalida el token contra la base (AUD3-SEG-007 / B-AUD-05-lite):
   * - rechaza usuarios eliminados o dados de baja (`activo = false`),
   * - rechaza tokens emitidos antes de un cambio de contraseña/rol
   *   (`tokenVersion`),
   * - rechaza sesiones de terminal revocadas, y fija su sede.
   */
  async validate(payload: JwtPayload) {
    if (payload.scope === 'terminal') {
      if (!payload.terminalSessionId) {
        throw new UnauthorizedException('Token de terminal inválido');
      }
      const session = await this.dataSource
        .getRepository(TerminalSession)
        .findOne({ where: { id: payload.terminalSessionId } });
      if (!session || !session.activo) {
        throw new UnauthorizedException('Sesión de terminal revocada');
      }
      return {
        id: payload.sub,
        email: payload.email,
        rol: 'terminal',
        // La sede sale de la sesión persistida, nunca del token original.
        tiendaId: session.locationId,
        scope: 'terminal' as const,
        terminalSessionId: session.id,
      };
    }

    const user = await this.dataSource
      .getRepository(User)
      .createQueryBuilder('u')
      .select([
        'u.id',
        'u.email',
        'u.rol',
        'u.tiendaId',
        'u.activo',
        'u.tokenVersion',
      ])
      .where('u.id = :id', { id: payload.sub })
      .getOne();


    if (!user || !user.activo) {
      throw new UnauthorizedException('Sesión inválida o usuario dado de baja');
    }
    if (
      payload.tokenVersion !== undefined &&
      user.tokenVersion !== payload.tokenVersion
    ) {
      throw new UnauthorizedException(
        'Sesión expirada; volvé a iniciar sesión',
      );
    }

    return {
      id: user.id,
      email: user.email,
      rol: user.rol,
      tiendaId: user.tiendaId,
      scope: 'user' as const,
    };
  }
}
