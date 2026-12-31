// Los documentos hechos para la cuenta que se mira (rediseño, V4 y V5, 2026-12-31): los del propio comprador, o los del cliente al
// que entraron ARIA o la empresa. Sólo lectura, y sin lo interno.
//
//   GET                → en qué está cada uno, y si la cuenta nació de una compra (sin una, no hay documentos: no es un error);
//   GET ?agente=research → ese documento, en pestañas.
//
// El único parámetro es el agente, contra una lista cerrada de cuatro. De quién son sale de la sesión: no se acepta ningún id. Por
// eso no abre el ámbito acá, sino en `lib/panelMcp/documentosDeLaCuenta.ts`, con la cuenta que le vendió.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { destinoDeLosDocumentos, documentoDeLaCuenta, estadosDeLosDocumentos } from '../../../../lib/panelMcp/documentosDeLaCuenta.ts';
import { conPestanas } from '../../../../lib/panelMcp/pestanas.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const agente = new URL(peticion.url).searchParams.get('agente');
  if (agente !== null && !conPestanas(agente)) return rechazo('no_encontrado');
  const destino = await destinoDeLosDocumentos(contexto);
  if (agente === null) return ok({ naceDeUnaCompra: destino !== null, documentos: destino ? await estadosDeLosDocumentos(destino) : [] });
  const documento = destino ? await documentoDeLaCuenta(destino, agente) : null;
  return documento ? ok(documento) : rechazo('no_encontrado');
}
