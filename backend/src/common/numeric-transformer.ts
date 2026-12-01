/**
 * PostgreSQL `numeric` devuelve cadenas para no perder precisión. Convertimos
 * al límite del driver (número JS) en la frontera de la entidad (B-AUD-07).
 */
export const numericTransformer = {
  to(value: number | null | undefined): number | null | undefined {
    return value;
  },
  from(value: string | number | null | undefined): number | null {
    if (value === null || value === undefined) return null;
    return Number(value);
  },
};
