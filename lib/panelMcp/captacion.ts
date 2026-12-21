// La página de captación de cada cuenta, como la ve el panel de ARIA MCP (nivel 2, 2026-12-21; migración 147).
//
// El flujo principal empieza en una página pública: el formulario del lead y el calendario para agendar (la de ARIA es
// accelerator.ariaia.com). Cada cuenta guarda la suya para que la empresa y ARIA sepan cuál es. Nadie la lee para
// decidir nada.
//
// Por identidad, con la organización en el `where`: como el vínculo de la subcuenta (`lib/administracion/cuentas.ts`).

import type { Trx } from '../datos/capa.ts';

/** Lo más largo que se guarda; la base tiene el mismo tope (`cuentas_pagina_de_captacion_https`). */
export const LARGO_MAXIMO = 500;

/** Una cuenta que la sesión ve, lo justo para listarla. */
export interface CuentaParaLaCaptacion {
  id: string;
  nombre: string;
  esPorOmision: boolean;
}

export interface CaptacionDeLaCuenta {
  cuentaId: string;
  nombre: string;
  esPorOmision: boolean;
  /** `null` = todavía no la cargó. */
  enlace: string | null;
}

/**
 * Normaliza lo que escribió la persona. Devuelve el enlace (`https://…`), `null` para borrarlo (texto vacío), o un
 * texto que dice qué está mal. Sin esquema se le pone `https://`; `http://` y cualquier otro se rechazan: el enlace se
 * muestra para hacer clic, y un `javascript:` ahí sería un clic peligroso.
 */
export function leerEnlace(valor: unknown): { enlace: string | null } | { error: string } {
  if (valor === null) return { enlace: null };
  if (typeof valor !== 'string') return { error: 'El enlace tiene que ser texto.' };
  const limpio = valor.trim();
  if (limpio === '') return { enlace: null };
  if (/\s/.test(limpio)) return { error: 'El enlace no puede tener espacios.' };
  const conEsquema = /^[a-z][a-z0-9+.-]*:/i.test(limpio) ? limpio : `https://${limpio}`;
  let url: URL;
  try {
    url = new URL(conEsquema);
  } catch {
    return { error: 'Eso no parece un enlace. Pega la dirección completa de la página.' };
  }
  if (url.protocol !== 'https:') return { error: 'El enlace tiene que empezar con https://.' };
  if (!url.hostname.includes('.')) return { error: 'Eso no parece un enlace. Pega la dirección completa de la página.' };
  if (url.username || url.password) return { error: 'El enlace no puede llevar usuario ni contraseña.' };
  const enlace = url.toString();
  if (enlace.length > LARGO_MAXIMO) return { error: `El enlace es muy largo (más de ${LARGO_MAXIMO} caracteres).` };
  return { enlace };
}

/** La página de cada cuenta, en el orden en que llegan. Una cuenta que no es de la organización no aparece. */
export async function captacionDeLasCuentas(
  db: Trx,
  orgId: string,
  cuentas: readonly CuentaParaLaCaptacion[],
): Promise<CaptacionDeLaCuenta[]> {
  if (cuentas.length === 0) return [];
  const filas = await db
    .selectFrom('cuentas')
    .select(['id', 'pagina_de_captacion'])
    .where('org_id', '=', orgId)
    .where(
      'id',
      'in',
      cuentas.map((c) => c.id),
    )
    .execute();
  const porId = new Map(filas.map((f) => [f.id, f.pagina_de_captacion]));
  return cuentas
    .filter((c) => porId.has(c.id))
    .map((c) => ({ cuentaId: c.id, nombre: c.nombre, esPorOmision: c.esPorOmision, enlace: porId.get(c.id) ?? null }));
}

/** Guarda (o borra, con `null`) la página de una cuenta de la organización. Devuelve si la encontró. */
export async function guardarCaptacion(db: Trx, orgId: string, cuentaId: string, enlace: string | null): Promise<boolean> {
  const r = await db
    .updateTable('cuentas')
    .set({ pagina_de_captacion: enlace })
    .where('org_id', '=', orgId)
    .where('id', '=', cuentaId)
    .executeTakeFirst();
  return r.numUpdatedRows > 0n;
}
