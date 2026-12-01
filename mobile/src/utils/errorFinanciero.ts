import { ApiError } from '../api/client';

/**
 * Traduce errores de operaciones financieras (`POST /sales`, `/sales/wholesale/import`,
 * `/devoluciones`) en mensajes claros para el operador sin reintentar `POST`
 * automáticamente (`R-AUD-07`).
 */
export function mensajeErrorFinanciero(
  err: unknown,
  operacion: 'venta' | 'devolución',
): string {
  if (err instanceof ApiError) {
    if (err.status === 0) {
      return (
        `No se recibió confirmación del servidor (red o tiempo agotado). ` +
        `Revisá el historial antes de reintentar para no duplicar la ${operacion}.`
      );
    }
    if (err.status === 409) {
      return err.message
        ? `Conflicto de concurrencia: ${err.message}. Actualizá los datos antes de reintentar.`
        : `Conflicto al procesar la ${operacion}. Actualizá los datos antes de reintentar.`;
    }
    if (err.status === 403) {
      return (
        err.message ||
        `No tenés permiso para registrar esta ${operacion} con el precio o método indicado.`
      );
    }
    return err.message || `No se pudo procesar la ${operacion}.`;
  }

  if (err instanceof Error && err.message) {
    return err.message;
  }
  return `No se pudo procesar la ${operacion}.`;
}
