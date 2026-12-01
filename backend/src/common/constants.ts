export type UserRole = 'admin' | 'tienda' | 'inventario' | 'cliente';

export const USER_ROLES: UserRole[] = [
  'admin',
  'tienda',
  'inventario',
  'cliente',
];

export const METODOS_PAGO = [
  'efectivo',
  'transferencia',
  'qr',
  'credito',
] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];

export const ESTADOS_SOLICITUD = [
  'Pendiente',
  'En preparación',
  'Enviado',
  'Recibido',
  'Cancelado',
] as const;
export type EstadoSolicitud = (typeof ESTADOS_SOLICITUD)[number];

export const PORCENTAJES = [20, 30, 40, 50, 60, 70, 80] as const;

export const TIPOS_ASISTENCIA = ['entrada', 'salida'] as const;
export type TipoAsistencia = (typeof TIPOS_ASISTENCIA)[number];

/** 'automatico' si POST /attendance/check superó el umbral; 'manual' si un admin confirmó el nombre. */
export const METODOS_ASISTENCIA = ['automatico', 'manual'] as const;
export type MetodoAsistencia = (typeof METODOS_ASISTENCIA)[number];

/**
 * Umbral de similitud (coseno sobre embeddings ArcFace normalizados, 0-1) para
 * dar por válido un marcaje automático.
 *
 * Historia de la calibración:
 * - 0.55 venía del scoring de InsightFace y con coseno ArcFace daba falsos
 *   negativos (el rango típico de "misma persona" medido era 0.28-0.45).
 * - 0.35 dejaba pasar desconocidos: una cara que **no está registrada** podía
 *   igualar con la galería y marcaba "confianza alta", registrando al empleado
 *   equivocado.
 * - 0.8 (exigido por el negocio): cualquier marcaje por debajo de esa confianza
 *   se responde como "usuario desconocido" y la app pide registrarse primero.
 *   Es deliberadamente exigente: un rostro **bien alineado** del mismo usuario
 *   suele superarlo; si un empleado registrado empieza a salir "desconocido",
 *   hay que bajar el valor (se configura con `UMBRAL_CONFIANZA_FACIAL` en el
 *   entorno, sin redeploy) y no volver a subirlo por debajo de lo que separa
 *   genuinos de impostores en la tabla de scores de R5.
 */
const umbralConfianza = Number(process.env.UMBRAL_CONFIANZA_FACIAL);
export const UMBRAL_CONFIANZA_FACIAL =
  Number.isFinite(umbralConfianza) &&
  umbralConfianza > 0 &&
  umbralConfianza <= 1
    ? umbralConfianza
    : 0.8;

/**
 * Diferencia mínima de similitud entre el primer y el segundo candidato para dar
 * por válido un marcaje automático.
 *
 * Sin margen, un impostor que empata por ruido con dos registrados (0.81 y 0.80)
 * pasa igual. Con margen, el reconocimiento exige que el mejor sea **claramente**
 * mejor que el siguiente. `0` lo desactiva. Se configura con `MARGEN_MINIMO_FACIAL`.
 */
const margenMinimo = Number(process.env.MARGEN_MINIMO_FACIAL);
export const MARGEN_MINIMO_FACIAL =
  Number.isFinite(margenMinimo) && margenMinimo >= 0 && margenMinimo <= 1
    ? margenMinimo
    : 0.05;

/**
 * Score mínimo de detección de SCRFD para aceptar una caja de rostro (0-1).
 * Configurable con `DETECCION_CONFIANZA_FACIAL`.
 */
const deteccionConfianza = Number(process.env.DETECCION_CONFIANZA_FACIAL);
export const DETECCION_CONFIANZA_FACIAL =
  Number.isFinite(deteccionConfianza) &&
  deteccionConfianza > 0 &&
  deteccionConfianza <= 1
    ? deteccionConfianza
    : 0.5;

/** Registro facial: cuántas fotos del rostro se aceptan y cuántas se recomiendan. */
export const FOTOS_MINIMO_REGISTRO = 1;
export const FOTOS_MAXIMO_REGISTRO = 10;
export const FOTOS_RECOMENDADAS_REGISTRO = 5;

/**
 * Versión vigente del consentimiento informado para biometría facial
 * (Ley 26935). Se persiste junto con la fecha en `users.faceConsentVersion` y
 * `users.faceConsentAt` para poder demostrar el consentimiento (B-AUD-04).
 */
export const CONSENTIMIENTO_VERSION = 'v1-2026-11';

/**
 * Precio server-side (B-AUD-07 / AUD3-SEG-031/032):
 * - nunca por debajo del costo + margen mínimo (15%);
 * - un usuario no admin solo puede apartarse del catálogo ±15%.
 */
export const MARGEN_MINIMO_VENTA = 1.15;
export const TOLERANCIA_PRECIO_CLIENTE = 0.15;

/**
 * Calibración FAR/FRR (referencia B-AUD-04 / AUD3-SEG-050).
 *
 * El umbral `UMBRAL_CONFIANZA_FACIAL` (0.8 por defecto) debe justificarse con
 * mediciones propias de Falsos Aceptados (FAR) y Falsos Rechazados (FRR) sobre
 * rostros reales del personal, tanto en registro como en condiciones de luz del
 * kiosco. Mientras no exista esa tabla, el valor es una exigencia del negocio y
 * no una garantía criptográfica. Ver `backend/scripts/face-metrics.mjs`.
 */
export const FAR_FRR_REFERENCIA = 'pendiente-medicion-con-rostros-reales';
