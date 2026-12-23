// Las conexiones del ARIA MCP en el panel (Paso 1): qué subcuentas están conectadas, con qué persona (o «ARIA», si
// la conectó el equipo a nombre del cliente) y cuándo se usaron por última vez. De las cuentas que ve la sesión: el
// cliente final, las suyas; la empresa, todas las de su organización. Sin tokens: nunca salen de la base.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { cuentasDelPanel } from '../../../../lib/foco.ts';
import { ok } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { conexionesDe } from '../../../../lib/mcp/autorizacion.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const cuentas = cuentasDelPanel(contexto.cuentas).map((c) => c.id);
  const conexiones = await conIdentidad((db) => conexionesDe(db, contexto.orgEfectiva, cuentas));
  return ok({ conexiones });
}
