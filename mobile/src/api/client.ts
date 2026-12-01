import { config } from '../config';

interface ErrorPayload {
  message?: string | string[];
}

/**
 * Recorte cuadrado del rostro en píxeles de la foto (tal como se ve, con la
 * orientación EXIF ya aplicada). Lo calcula `FaceCamera` a partir del óvalo de
 * la guía y viaja en el multipart como `cropX`/`cropY`/`cropTamano`: sin eso el
 * backend encoge la escena completa y ArcFace no puede distinguir a las personas.
 */
export interface RecorteCara {
  x: number;
  y: number;
  tamano: number;
}

/** Archivo local listo para `FormData.append`. */
export interface ArchivoLocal {
  uri: string;
  name: string;
  type?: string;
  /** Zona del rostro dentro de la foto (opcional: las fotos de la galería no lo traen). */
  recorte?: RecorteCara;
}

/** Datos mínimos de un usuario para las listas de elección de la pantalla. */
export interface ResumenUsuario {
  id: number;
  nombreCompleto: string;
  email: string;
  rol: string;
  tieneRostro: boolean;
  activo: boolean;
}

/**
 * Cuerpo extra de un error del backend, además del `message`.
 *
 * `users.controller.ts` responde 409 con `{ message, candidatos[] }` cuando hay
 * homónimos, y el `request()` se quedó solo con el texto. Sin esto la pantalla de
 * registro facial no podría mostrarle al operador a cuál de los varios "Marcos" se
 * está asociando el rostro. El 404 trae `sugerencias[]` por el mismo motivo.
 */
export interface ApiErrorExtras {
  candidatos?: ResumenUsuario[];
  sugerencias?: ResumenUsuario[];
  [clave: string]: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly extras: ApiErrorExtras;

  constructor(message: string, status: number, extras: ApiErrorExtras = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.extras = extras;
  }
}

/** Arma el `ApiError` con el `message` del backend y todo lo demás como `extras`. */
function apiErrorDesde(
  status: number,
  payload?: ErrorPayload & ApiErrorExtras,
): ApiError {
  if (!payload) return new ApiError(`Error ${status}`, status);
  const { message, ...extras } = payload;
  const texto = Array.isArray(message)
    ? message.join(', ')
    : (message ?? `Error ${status}`);
  return new ApiError(texto, status, extras);
}

/**
 * Mensaje único para toda falla de red (status 0).
 *
 * En Render el plan free se apaga a los 15 min y el primer request tarda ~52.7 s
 * (ver `docs/despliegue.md` §1.1), así que "no conecta" casi nunca es la internet del
 * operador: es el servidor despertando. Decirlo ahorra que el vendedor reinicie la app.
 */
export const SIN_CONEXION =
  'No se pudo conectar con el servidor. Revisá tu conexión: si es el primer uso del día, ' +
  'el servidor puede estar despertando y tardar hasta un minuto. Intentá de nuevo.';

const TIEMPO_AGOTADO =
  'El servidor tardó demasiado en responder. Revisá tu conexión e intentá de nuevo.';

const DEFAULT_TIMEOUT_MS = 15_000;

let onUnauthorizedHandler: (() => void) | null = null;

/** Registra el callback global para cerrar sesión cuando una petición autenticada recibe 401. */
export function setOnUnauthorized(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

function notificarNoAutorizado(status: number, token?: string | null): void {
  if (status === 401 && token && onUnauthorizedHandler) {
    onUnauthorizedHandler();
  }
}

async function fetchConTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const callerSignal = options.signal;
  const onCallerAbort = () => controller.abort();

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

/**
 * Despierta al backend si está dormido, sin esperar respuesta.
 *
 * Se dispara al arrancar la app para que la espera del cold start (52.7 s) ocurra
 * detrás del splash y no dentro del login o del primer escaneo. Si la petición falla
 * por timeout no pasa nada: el objetivo es abrir la conexión, no leer datos.
 */
export function despertarServidor(): void {
  fetchConTimeout(config.apiUrl, {}, 10_000).catch(() => undefined);
}

/**
 * Espera a que el backend conteste antes de una petición real.
 *
 * Render (plan free) duerme a los 15 min y el primer request tarda ~52.7 s. El
 * timeout de red del teléfono (10 s en Android) corta antes y la petición real
 * moriría con `SIN_CONEXION` aunque el servidor esté por responder. Este polling
 * con `GET /api` repite hasta que llegue una respuesta no-5xx (aun 404 cuenta como
 * "está vivo") o hasta `maxEsperaMs`. Es una GET idempotente: reintentar no
 * duplica nada, a diferencia de un `POST` de marcaje.
 */
export async function esperarServidorVivo(maxEsperaMs = 90_000): Promise<boolean> {
  const inicio = Date.now();
  for (;;) {
    try {
      const res = await fetchConTimeout(config.apiUrl, {}, 10_000);
      if (res.status >= 200 && res.status < 500) return true;
    } catch {
      // sigue dormido o arrancando: se reintenta.
    }
    if (Date.now() - inicio >= maxEsperaMs) return false;
    await new Promise((r) => setTimeout(r, 8_000));
  }
}

export async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string> | undefined) || {}),
  };
  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetchConTimeout(`${config.apiUrl}${path}`, { ...options, headers }, timeoutMs);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(TIEMPO_AGOTADO, 0);
    }
    throw new ApiError(SIN_CONEXION, 0);
  }

  if (!response.ok) {
    notificarNoAutorizado(response.status, token);
    let payload: (ErrorPayload & ApiErrorExtras) | undefined;
    try {
      payload = (await response.json()) as ErrorPayload & ApiErrorExtras;
    } catch {
      // respuesta sin cuerpo JSON
    }
    throw apiErrorDesde(response.status, payload);
  }

  return (await response.json()) as T;
}

/**
 * Agrega un archivo local a un `FormData`.
 *
 * React Native no acepta un `File`: hay que pasar el objeto plano
 * `{ uri, name, type }`. El cast es obligatorio porque las definiciones de
 * `lib.dom` no conocen ese overload de `FormData.append`.
 */
export function appendFile(
  form: FormData,
  campo: string,
  archivo: ArchivoLocal,
): void {
  form.append(campo, {
    uri: archivo.uri,
    name: archivo.name,
    type: archivo.type ?? 'application/octet-stream',
  } as unknown as Blob);
}

/**
 * `POST` multipart. Se usa `XMLHttpRequest` para garantizar compatibilidad con
 * el módulo nativo de red de React Native en Android al subir archivos locales.
 */
export function requestForm<T>(
  path: string,
  form: FormData,
  token?: string | null,
  timeoutMs = 60_000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${config.apiUrl}${path}`);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.onload = () => {
      let payload: (ErrorPayload & ApiErrorExtras) | undefined;
      try {
        payload = JSON.parse(xhr.responseText) as ErrorPayload & ApiErrorExtras;
      } catch {
        payload = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload as T);
        return;
      }
      notificarNoAutorizado(xhr.status, token);
      reject(apiErrorDesde(xhr.status, payload));
    };

    xhr.onerror = () => {
      reject(new ApiError(SIN_CONEXION, 0));
    };

    xhr.timeout = timeoutMs;
    xhr.ontimeout = () => {
      reject(
        new ApiError(
          'El servidor tardó demasiado en responder. Revisá tu conexión e intentá de nuevo.',
          0,
        ),
      );
    };

    xhr.send(form);
  });
}

export interface ProgresoSubida {
  /** Bytes enviados sobre el total del cuerpo multipart, de 0 a 1. */
  fraccion: number;
  /** Foto estimada en curso, contando desde 1. */
  foto: number;
  totalFotos: number;
}

export type AlSubir = (progreso: ProgresoSubida) => void;

/**
 * `POST` multipart con progreso de subida real, vía `XMLHttpRequest`.
 *
 * `fetch` no expone el progreso de subida. En el registro facial eso importa: son
 * varios MB de fotos y, sin señal, el operador asume que la app se colgó y vuelve
 * a apretar el botón.
 *
 * `foto` es una aproximación. Los bytes del cuerpo incluyen los campos de texto y
 * los `boundary` del multipart, así que no caen justo en el corte entre una foto y
 * la siguiente; `fraccion` sí es la fracción real de bytes enviados.
 */
export function requestFormConProgreso<T>(
  path: string,
  form: FormData,
  archivos: ArchivoLocal[],
  alSubir: AlSubir,
  token?: string | null,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${config.apiUrl}${path}`);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (evento: ProgressEvent) => {
      if (!evento.lengthComputable || !evento.total) return;
      const fraccion = Math.min(evento.loaded / evento.total, 1);
      const foto = archivos.length
        ? Math.min(Math.max(Math.ceil(fraccion * archivos.length), 1), archivos.length)
        : 0;
      alSubir({ fraccion, foto, totalFotos: archivos.length });
    };

    xhr.onload = () => {
      let payload: (ErrorPayload & ApiErrorExtras) | undefined;
      try {
        payload = JSON.parse(xhr.responseText) as ErrorPayload &
          ApiErrorExtras;
      } catch {
        payload = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload as T);
        return;
      }
      notificarNoAutorizado(xhr.status, token);
      reject(apiErrorDesde(xhr.status, payload));
    };

    xhr.onerror = () => {
      reject(new ApiError(SIN_CONEXION, 0));
    };

    // Sin `timeout`, una red que cuelga o un Render durmiendo dejan el promise
    // colgado y la pantalla se queda en "procesando…" sin éxito ni error.
    xhr.timeout = 120_000;
    xhr.ontimeout = () => {
      reject(
        new ApiError(
          'El servidor tardó demasiado en responder (más de 2 minutos). ' +
            'Revisá la conexión e intentá de nuevo.',
          0,
        ),
      );
    };
    xhr.onabort = () => {
      reject(new ApiError('La subida se canceló. Intentá de nuevo.', 0));
    };

    xhr.send(form);
  });
}
