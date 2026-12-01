/**
 * Utilidades de fecha con zona horaria fija de Bolivia (UTC-4, sin horario de
 * verano). Evita depender de la zona del proceso: en Render el servidor corre
 * en UTC y, sin esto, el turno noche (20:00–23:59) caía en el día siguiente
 * (AUD3-SEG-045 / B-AUD-04).
 */
export const TZ_BOLIVIA = 'America/La_Paz';

/** Bolivia es UTC-4 todo el año; no hay cambio de horario. */
const OFFSET_BOLIVIA_MS = 4 * 60 * 60 * 1000;
const UN_DIA_MS = 24 * 60 * 60 * 1000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Instante actual expresado como "hora de pared" de Bolivia (solo para leer Y/M/D). */
function ahoraEnBolivia(): Date {
  return new Date(Date.now() - OFFSET_BOLIVIA_MS);
}

/**
 * Rango [inicio, fin] de un día calendario de Bolivia como instantes absolutos.
 * `fecha` es `YYYY-MM-DD`; sin valor usa el día actual de Bolivia.
 */
export function rangoDiaBolivia(fecha?: string): {
  inicio: Date;
  fin: Date;
  etiqueta: string;
} {
  const iso = fecha?.trim();
  let anio: number;
  let mes: number;
  let dia: number;

  if (!iso) {
    const ahora = ahoraEnBolivia();
    anio = ahora.getUTCFullYear();
    mes = ahora.getUTCMonth() + 1;
    dia = ahora.getUTCDate();
  } else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      throw new Error(`fecha inválida: "${iso}". Se espera YYYY-MM-DD`);
    }
    const [a, m, d] = iso.split('-').map(Number);
    anio = a;
    mes = m;
    dia = d;
    // Rechaza 2026-02-31, 2026-13-01, etc. (JS las normaliza en silencio).
    const prueba = new Date(Date.UTC(anio, mes - 1, dia, 4, 0, 0, 0));
    if (prueba.getUTCFullYear() !== anio || prueba.getUTCMonth() !== mes - 1) {
      throw new Error(`fecha inválida: ${iso}`);
    }
  }

  // 00:00 de Bolivia == 04:00 UTC del mismo día.
  const inicio = new Date(Date.UTC(anio, mes - 1, dia, 4, 0, 0, 0));
  const fin = new Date(inicio.getTime() + UN_DIA_MS - 1);
  return { inicio, fin, etiqueta: `${anio}-${pad(mes)}-${pad(dia)}` };
}

/** Inicio del día de Bolivia que contiene el instante dado. */
export function inicioDiaBolivia(instante: Date): Date {
  const pared = new Date(instante.getTime() - OFFSET_BOLIVIA_MS);
  return new Date(
    Date.UTC(
      pared.getUTCFullYear(),
      pared.getUTCMonth(),
      pared.getUTCDate(),
      4,
      0,
      0,
      0,
    ),
  );
}

/** Fin (23:59:59.999) del día de Bolivia que contiene el instante dado. */
export function finDiaBolivia(instante: Date): Date {
  return new Date(inicioDiaBolivia(instante).getTime() + UN_DIA_MS - 1);
}
