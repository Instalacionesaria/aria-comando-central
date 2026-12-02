// Los agentes del panel de ARIA MCP (F0, 2026-12-01): los managed agents que guardan algo en la base y su estado.
//
// Sin instrucciones ni corridas: el panel sólo dice cuáles son y si están listos. Lo ve también el cliente final.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok } from '../../../../lib/autorizacion/respuesta.ts';
import { ambitoDe } from '../../../../lib/autorizacion/ambito.ts';
import { conOrganizacion } from '../../../../lib/datos/contexto.ts';
import { agentesDelPanel } from '../../../../lib/panelMcp/agentes.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const agentes = await conOrganizacion(ambitoDe(contexto, PANTALLA), agentesDelPanel);
  return ok({ agentes });
}
