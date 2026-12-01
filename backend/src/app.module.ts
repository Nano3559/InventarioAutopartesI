import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ProductsModule } from './products/products.module';
import { LocationsModule } from './locations/locations.module';
import { SalesModule } from './sales/sales.module';
import { MovimientosModule } from './movimientos/movimientos.module';
import { SolicitudesModule } from './solicitudes/solicitudes.module';
import { ProveedoresModule } from './proveedores/proveedores.module';
import { CostosModule } from './costos/costos.module';
import { DevolucionesModule } from './devoluciones/devoluciones.module';
import { PreciosModule } from './precios/precios.module';
import { ReportesModule } from './reportes/reportes.module';
import { AttendanceModule } from './attendance/attendance.module';
import { FaceModule } from './face/face.module';
import { PartRecognitionModule } from './part-recognition/part-recognition.module';
import { TerminalModule } from './terminal/terminal.module';
import { rechazarCertificadoInvalido, sincronizarEsquema } from './common/env';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    // Límite global por IP para mitigar fuerza bruta y abuso (AUD3-SEG-008).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const dbHost = config.get<string>('DB_HOST', 'localhost');
        // Un PostgreSQL local rechaza el handshake TLS, pero Supabase lo exige.
        // Por defecto se usa SSL salvo que el host sea local; DB_SSL fuerza el valor.
        const dbSsl =
          config.get<string>('DB_SSL') ??
          (!/^(localhost|127\.0\.0\.1|0\.0\.0\.0|::1)$/.test(
            dbHost,
          )).toString();

        return {
          type: 'postgres',
          host: dbHost,
          port: parseInt(config.get<string>('DB_PORT', '5432'), 10),
          username: config.get<string>('DB_USER', 'postgres'),
          password: config.get<string>('DB_PASSWORD', 'postgres'),
          database: config.get<string>('DB_NAME', 'postgres'),
          ssl:
            dbSsl === 'true'
              ? { rejectUnauthorized: rechazarCertificadoInvalido() }
              : false,
          autoLoadEntities: true,
          // Por defecto NO sincroniza (AUD3-SEG-020): en producción se usan
          // migraciones; en desarrollo local se habilita con DB_SYNC=true.
          synchronize: sincronizarEsquema(),
        };
      },
    }),
    AuthModule,
    UsersModule,
    ProductsModule,
    LocationsModule,
    SalesModule,
    MovimientosModule,
    SolicitudesModule,
    ProveedoresModule,
    CostosModule,
    DevolucionesModule,
    PreciosModule,
    ReportesModule,
    AttendanceModule,
    FaceModule,
    PartRecognitionModule,
    TerminalModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
