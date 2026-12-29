// Las preguntas del Welcome de la empresa, como las lee y guarda el panel de ARIA MCP (nivel 2, 2026-12-22; la 149).
//
// Qué se puede cambiar y qué no lo decide `lib/onboarding/preguntasDeLaEmpresa.ts`. Por identidad, con la organización en
// el `where`. La principal no: las de ARIA son las 51, tal cual (decisión del usuario).

import type { Trx } from '../datos/capa.ts';
import { plantillaDe } from '../onboarding/plantillas.ts';
import { leerAjustes, type AjustesDelWelcome } from '../onboarding/preguntasDeLaEmpresa.ts';

/** Los ajustes de la empresa, o `null` si no existe o es la principal. */
export async function preguntasDeLaOrganizacion(db: Trx, orgId: string): Promise<AjustesDelWelcome | null> {
  const f = await db
    .selectFrom('organizaciones')
    .select('preguntas_del_welcome')
    .where('id', '=', orgId)
    .where('es_principal', '=', false)
    .executeTakeFirst();
  return f ? leerAjustes(f.preguntas_del_welcome, plantillaDe(false)) : null;
}

/** Guarda los ajustes ya validados (reemplaza los de antes). Devuelve si encontró la empresa. */
export async function guardarPreguntas(db: Trx, orgId: string, ajustes: AjustesDelWelcome): Promise<boolean> {
  const r = await db
    .updateTable('organizaciones')
    .set({ preguntas_del_welcome: JSON.stringify(ajustes) })
    .where('id', '=', orgId)
    .where('es_principal', '=', false)
    .executeTakeFirst();
  return r.numUpdatedRows > 0n;
}
