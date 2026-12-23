// La ficha que guardó una corrida (su HTML), para verla en el panel de ARIA MCP (tanda E del nivel 2, 2026-12-16).
// Sólo de una cuenta que la sesión ve, y no para el cliente final, como la lista de corridas.

import { exigir } from '../../../../../../lib/autorizacion/portero.ts';
import { veLaActividad } from '../../../../../../lib/panelMcp/alcance.ts';
import { ok, rechazo } from '../../../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../../../lib/datos/contexto.ts';
import { ambitoDe } from '../../../../../../lib/autorizacion/ambito.ts';
import { fichaDeLaCorrida } from '../../../../../../lib/panelMcp/actividad.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(peticion: Request, ctx: RouteContext<'/api/panel-mcp/corridas/[id]/ficha'>): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (!veLaActividad(contexto)) return rechazo('sin_permiso', 'Las fichas las ven ARIA y la administración de la empresa.');
  const { id } = await ctx.params;
  if (!UUID.test(id)) return rechazo('no_encontrado');
  const html = await conOrganizacion(ambitoDe(contexto, PANTALLA), () => fichaDeLaCorrida(id));
  if (html === null) return rechazo('no_encontrado');
  return ok({ html });
}
