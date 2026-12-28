// Los onboardings que enviaron los compradores (panel de ARIA MCP, tanda F4 del nivel 2, 2026-12-17): el lead, cuándo y
// qué pasó en GoHighLevel (los campos y la etiqueta del Research). Nunca las respuestas: ésas están en la ficha de
// cliente 2, que lee el Research. Los ven ARIA y la administración de la empresa; el cliente final no: recibe 403.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../lib/datos/contexto.ts';
import { ambitoDe } from '../../../../lib/autorizacion/ambito.ts';
import { fichasDeN8n, onboardingsDelPanel } from '../../../../lib/panelMcp/actividad.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (contexto.cuentas.limitado) return rechazo('sin_permiso', 'Los onboardings los ven ARIA y la administración de la empresa.');
  const r = await conOrganizacion(ambitoDe(contexto, PANTALLA), async () => ({
    onboardings: await onboardingsDelPanel(),
    // Las que hizo n8n antes del 2026-12-26 (154). Sólo ARIA.
    deN8n: contexto.organizacion.esPrincipal ? await fichasDeN8n(contexto.orgEfectiva) : [],
  }));
  return ok(r);
}
