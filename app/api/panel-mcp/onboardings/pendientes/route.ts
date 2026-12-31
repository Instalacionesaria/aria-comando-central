// Quién compró y todavía no llenó su Welcome (rediseño, V10, 2026-12-31). Lo ven ARIA y la administración de la empresa. Sin el
// enlace: ése se pide para uno solo (`../enlace/route.ts`).

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { ambitoDe } from '../../../../../lib/autorizacion/ambito.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../../lib/datos/contexto.ts';
import { esElPanelDeUnCliente } from '../../../../../lib/foco.ts';
import { compradoresActivados, pendientesDelWelcome } from '../../../../../lib/panelMcp/pendientesDelWelcome.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (contexto.cuentas.limitado) return rechazo('sin_permiso', 'Esto lo ven ARIA y la administración de la empresa.');
  const cuentaId = contexto.cuentas.visibles.find((c) => c.esPorOmision)?.id;
  // Dentro de un cliente no hay compradores: es la cuenta final.
  if (!cuentaId || esElPanelDeUnCliente(contexto.cuentas)) return ok({ pendientes: [] });
  const activados = await compradoresActivados(contexto.orgEfectiva);
  return ok({
    pendientes: await conOrganizacion(ambitoDe(contexto, PANTALLA), () => pendientesDelWelcome({ cuentaId, esAria: contexto.organizacion.esPrincipal, activados })),
  });
}
