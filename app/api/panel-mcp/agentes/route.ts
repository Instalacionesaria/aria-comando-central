// Los agentes del panel de ARIA MCP (F0, Paso 1): los managed agents que guardan algo en la base y su estado en las
// cuentas que ve la persona (activo, sin actividad o falta conectar). Sin instrucciones ni corridas. Lo ve también el
// cliente final, con sus cuentas.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { cuentasDelPanel } from '../../../../lib/foco.ts';
import { ok } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { agentesDelPanel } from '../../../../lib/panelMcp/agentes.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const cuentas = cuentasDelPanel(contexto.cuentas).map((c) => c.id);
  const agentes = await conIdentidad((db) => agentesDelPanel(db, contexto.orgEfectiva, cuentas));
  return ok({ agentes });
}
