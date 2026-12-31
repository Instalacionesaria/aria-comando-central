// La historia de un lead (rediseño, V7, 2026-12-31): qué pasó con él, en orden, y lo que respondió. Con los mismos permisos que
// la lista. Uno ajeno, uno que no existe y un id mal escrito son el mismo 404.

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { ambitoDe } from '../../../../../lib/autorizacion/ambito.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../../lib/datos/contexto.ts';
import { cuentasDeSusCompradores, veLaActividad } from '../../../../../lib/panelMcp/alcance.ts';
import { historiaDelLead } from '../../../../../lib/panelMcp/leads.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(peticion: Request, ctx: RouteContext<'/api/panel-mcp/leads/[id]'>): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (!veLaActividad(contexto)) return rechazo('sin_permiso', 'Los leads los ven ARIA y la administración de la empresa.');
  const { id } = await ctx.params;
  if (!UUID.test(id)) return rechazo('no_encontrado');
  const h = await conOrganizacion(ambitoDe(contexto, PANTALLA), () => historiaDelLead(id, cuentasDeSusCompradores(contexto)));
  return h ? ok(h) : rechazo('no_encontrado');
}
