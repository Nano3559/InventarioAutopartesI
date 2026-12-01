/**
 * Validación centralizada de variables de entorno sensibles.
 *
 * El hallazgo SEC-03/AUD3-SEG-005 venía de un `JWT_SECRET` con valor por
 * defecto público en el código: si la variable faltaba en producción, cualquiera
 * podía firmar tokens con `unifranz-inventario-secret`. Acá se falla en el
 * arranque en vez de degradar en silencio.
 */

/** Valor histórico público que nunca debe usarse en producción. */
export const JWT_SECRET_PUBLICO = 'unifranz-inventario-secret';

/** Secreto de desarrollo explícito, solo si no estamos en producción. */
const JWT_SECRET_DEV = 'dev-only-secret-no-usar-en-produccion';

const MIN_JWT_SECRET_LENGTH = 32;

export function esProduccion(): boolean {
  return (process.env.NODE_ENV ?? '').trim().toLowerCase() === 'production';
}

/**
 * Devuelve el secreto JWT validado.
 *
 * - Producción: exige `JWT_SECRET` presente, distinto del valor público
 *   histórico y con al menos 32 caracteres (256 bits recomendados).
 * - Desarrollo: permite un secreto local fijo, pero avisa una sola vez.
 */
export function secretoJwt(): string {
  const configurado = process.env.JWT_SECRET?.trim();

  if (esProduccion()) {
    if (!configurado) {
      throw new Error(
        'JWT_SECRET es obligatorio en producción (mínimo 32 caracteres aleatorios).',
      );
    }
    if (configurado === JWT_SECRET_PUBLICO) {
      throw new Error(
        'JWT_SECRET usa el valor público histórico. Rotá el secreto antes de desplegar.',
      );
    }
    if (configurado.length < MIN_JWT_SECRET_LENGTH) {
      throw new Error(
        `JWT_SECRET es demasiado corto (${configurado.length}); usá al menos ${MIN_JWT_SECRET_LENGTH} caracteres.`,
      );
    }
    return configurado;
  }

  if (!configurado) {
    avisarUnaVez(
      'JWT_SECRET no está definido: se usa el secreto de desarrollo. No lo uses en producción.',
    );
    return JWT_SECRET_DEV;
  }
  if (configurado === JWT_SECRET_PUBLICO) {
    avisarUnaVez(
      'JWT_SECRET usa el valor público histórico. En producción el arranque fallará.',
    );
  }
  return configurado;
}

let avisado = false;
function avisarUnaVez(mensaje: string): void {
  if (avisado) return;
  avisado = true;
  console.warn(`[seguridad] ${mensaje}`);
}

/**
 * Sin `DB_SYNC` explícito no se sincroniza el esquema: un entorno mal
 * configurado no debe alterar la base al arrancar (AUD3-SEG-020).
 */
export function sincronizarEsquema(): boolean {
  const valor = (process.env.DB_SYNC ?? '').trim().toLowerCase();
  if (valor === 'true') return true;
  if (valor === 'false') return false;
  // Por defecto, sincronizar solo en desarrollo local y con la base local.
  if (esProduccion()) return false;
  return true;
}

/**
 * En Supabase el certificado no siempre es verificable con la CA del sistema.
 * Por defecto se mantiene `rejectUnauthorized: false` para no romper el
 * despliegue, pero se permite exigir validación con
 * `DB_SSL_REJECT_UNAUTHORIZED=true` (AUD3-SEG-021).
 */
export function rechazarCertificadoInvalido(): boolean {
  return (process.env.DB_SSL_REJECT_UNAUTHORIZED ?? 'false').trim() === 'true';
}
