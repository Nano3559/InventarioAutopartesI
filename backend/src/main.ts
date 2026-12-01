import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { esProduccion } from './common/env';

/**
 * Orígenes permitidos para el navegador. Se configura con `CORS_ORIGINS`
 * (lista separada por comas). En producción es obligatorio: no se acepta
 * `origin: *` con credenciales (AUD3-SEG-008).
 */
function origenesCors(): string[] {
  const desdeEnv = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (desdeEnv.length > 0) return desdeEnv;
  if (esProduccion()) {
    throw new Error(
      'CORS_ORIGINS es obligatorio en producción (lista separada por comas).',
    );
  }
  return [
    'http://localhost:5173',
    'http://localhost:4173',
    'http://localhost:8081',
    'http://localhost:19006',
  ];
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('api');

  app.use(helmet());
  const permitidos = origenesCors();
  app.enableCors({
    origin: (origin, callback) => {
      // Sin Origin (apps móviles, curl, health checks) se permite: la
      // autenticación es por Bearer, no por cookies de navegador.
      if (!origin || permitidos.includes(origin)) return callback(null, true);
      callback(new Error(`Origen no permitido por CORS: ${origin}`));
    },
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: false,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  const port = parseInt(process.env.PORT ?? '3000', 10);

  const listen = async (p: number): Promise<void> => {
    try {
      await app.listen(p);
    } catch (err) {
      const e = err as NodeJS.ErrnoException;
      if (e.code === 'EADDRINUSE') {
        // En producción un puerto ocupado es un fallo de arranque: no debe
        // esconderse saltando a otro puerto (AUD3-SEG-048).
        if (esProduccion()) {
          throw new Error(
            `El puerto ${p} está en uso. El arranque en producción falla para no ocultar el problema.`,
          );
        }
        console.warn(`Puerto ${p} en uso, intentando ${p + 1}...`);
        return listen(p + 1);
      }
      throw err;
    }
  };

  void listen(port);
}
void bootstrap();
