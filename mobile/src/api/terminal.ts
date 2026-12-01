import { request } from './client';

export interface TerminalSessionResponse {
  id: number;
  token: string;
  locationId: number;
  locationNombre: string;
  expiraEnHoras: number;
}

/**
 * Crea una sesión de terminal de mínimo privilegio para el modo kiosco (`B-AUD-03`).
 * Requiere token de administrador (`POST /api/terminal/sessions`).
 */
export function crearSesionTerminal(
  body: { locationId: number; horas?: number; etiqueta?: string },
  adminToken: string,
): Promise<TerminalSessionResponse> {
  return request<TerminalSessionResponse>(
    '/terminal/sessions',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    adminToken,
  );
}

/**
 * Revoca una sesión de terminal al salir del modo kiosco (`DELETE /api/terminal/sessions/:id`).
 */
export function revocarSesionTerminal(
  id: number,
  adminToken: string,
): Promise<{ ok: boolean; id: number; activo: boolean }> {
  return request<{ ok: boolean; id: number; activo: boolean }>(
    `/terminal/sessions/${id}`,
    {
      method: 'DELETE',
    },
    adminToken,
  );
}
