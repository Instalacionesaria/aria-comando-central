// Las corridas de los agentes en el panel de ARIA MCP (tanda E del nivel 2, 2026-12-16): las últimas de las cuentas
// que ve la sesión, con su estado y, si falló, por qué. Las ven ARIA y la administración de la empresa; el cliente
// final no (decisión del usuario): recibe 403.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { esElPanelDeUnCliente } from '../../../../lib/foco.ts';
import { veLaActividad } from '../../../../lib/panelMcp/alcance.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../lib/datos/contexto.ts';
import { ambitoDe } from '../../../../lib/autorizacion/ambito.ts';
import { corridasDelPanel, pedidosSinTerminar, totalesDeLasCorridas } from '../../../../lib/panelMcp/actividad.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (!veLaActividad(contexto)) return rechazo('sin_permiso', 'Las corridas de los agentes las ven ARIA y la administración de la empresa.');
  // El ámbito de la sesión en el panel: la empresa con sus cuentas ; el cliente final, con las suyas.
  // Las de los compradores de la empresa están en el panel de cada uno; con uno abierto, el ámbito ya es sólo el suyo.
  const deCompradores = esElPanelDeUnCliente(contexto.cuentas) ? [] : contexto.cuentas.visibles.filter((c) => c.esDeComprador).map((c) => c.id);
  const r = await conOrganizacion(ambitoDe(contexto, PANTALLA), async () => ({
    corridas: await corridasDelPanel(deCompradores),
    // Las de siempre, no sólo las que se listan.
    totales: await totalesDeLasCorridas(deCompradores),
    pedidos: await pedidosSinTerminar(deCompradores),
  }));
  return ok(r);
}
