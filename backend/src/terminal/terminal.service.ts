import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TerminalSession } from '../entities/terminal-session.entity';
import { Location } from '../entities/location.entity';
import type { AuthUser } from '../auth/current-user.decorator';

const HORAS_POR_DEFECTO = 12;
const HORAS_MAXIMO = 72;

@Injectable()
export class TerminalService {
  constructor(
    @InjectDataSource() private dataSource: DataSource,
    private jwtService: JwtService,
  ) {}

  private repo() {
    return this.dataSource.getRepository(TerminalSession);
  }

  async findAll() {
    return this.repo().find({
      relations: { location: true },
      order: { id: 'DESC' },
    });
  }

  /**
   * Emite un token de terminal de mínimo privilegio.
   *
   * El token resultante **no** sirve para la administración: `JwtStrategy` lo
   * marca como `scope: 'terminal'` y `RolesGuard` solo lo acepta en las rutas de
   * marcaje que declaran explícitamente el rol `terminal`.
   */
  async crear(
    body: { locationId: number; horas?: number; etiqueta?: string },
    admin: AuthUser,
  ) {
    const locationId = Number(body.locationId);
    if (!Number.isInteger(locationId) || locationId <= 0) {
      throw new BadRequestException('locationId inválido');
    }
    const location = await this.dataSource
      .getRepository(Location)
      .findOne({ where: { id: locationId } });
    if (!location) throw new NotFoundException('Ubicación no encontrada');

    const horas = Number(body.horas ?? HORAS_POR_DEFECTO);
    if (!Number.isFinite(horas) || horas <= 0 || horas > HORAS_MAXIMO) {
      throw new BadRequestException(
        `horas debe estar entre 1 y ${HORAS_MAXIMO}`,
      );
    }

    const sesion = await this.repo().save(
      this.repo().create({
        locationId,
        creadoPorId: admin.id,
        activo: true,
        etiqueta: body.etiqueta?.trim() || null,
      }),
    );

    const token = this.jwtService.sign(
      {
        sub: admin.id,
        email: admin.email,
        rol: 'terminal',
        tiendaId: locationId,
        scope: 'terminal',
        terminalSessionId: sesion.id,
      },
      { expiresIn: `${horas}h` },
    );

    return {
      id: sesion.id,
      token,
      locationId,
      locationNombre: location.nombre,
      expiraEnHoras: horas,
    };
  }

  async revocar(id: number) {
    const sesion = await this.repo().findOne({ where: { id } });
    if (!sesion)
      throw new NotFoundException('Sesión de terminal no encontrada');
    sesion.activo = false;
    sesion.revokedAt = new Date();
    await this.repo().save(sesion);
    return { ok: true, id, activo: false };
  }
}
