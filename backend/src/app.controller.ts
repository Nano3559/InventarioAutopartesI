import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  /** Liveness acotado (B-AUD-05): confirma que el proceso HTTP responde sin exponer entorno ni rutas. */
  @Get('health')
  health() {
    return {
      ok: true,
      status: 'up',
      timestamp: new Date().toISOString(),
    };
  }

  /** Readiness acotado (B-AUD-05): verifica conexión a base de datos sin filtrar host ni errores internos. */
  @Get('health/ready')
  async readiness() {
    try {
      await this.dataSource.query('SELECT 1');
      return {
        ok: true,
        status: 'ready',
        db: 'up',
      };
    } catch {
      throw new ServiceUnavailableException({
        ok: false,
        status: 'not_ready',
        db: 'down',
      });
    }
  }
}
