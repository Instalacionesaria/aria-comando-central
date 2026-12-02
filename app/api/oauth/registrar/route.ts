// RFC 7591 · el registro dinámico de clientes del ARIA MCP (Paso 1). Público: GoHighLevel se registra solo antes de
// pedir la aprobación. Lo que acota el daño de que sea público: sólo acepta direcciones de retorno de GoHighLevel (o
// las que se sumen con `MCP_RETORNOS_EXTRA`), así que un cliente registrado no puede llevarse un código a otro sitio;
// y hay un tope de registros por hora para que no se llene la tabla.

import { respuestaDelProtocolo, sinCuerpoDelProtocolo } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { registrarCliente, registrosDeLaUltimaHora } from '../../../../lib/mcp/autorizacion.ts';

/** Cuántos clientes nuevos por hora, en toda la plataforma. Cada subcuenta que conecta registra uno. */
const TOPE_POR_HORA = 200;

export async function OPTIONS(): Promise<Response> {
  return sinCuerpoDelProtocolo();
}

export async function POST(peticion: Request): Promise<Response> {
  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return respuestaDelProtocolo({ error: 'invalid_client_metadata', error_description: 'El cuerpo no es JSON.' }, 400);
  }
  const r = await conIdentidad(async (db) => {
    if ((await registrosDeLaUltimaHora(db)) >= TOPE_POR_HORA) return null;
    return registrarCliente(db, cuerpo);
  });
  if (r === null) {
    return respuestaDelProtocolo({ error: 'temporarily_unavailable', error_description: 'Demasiados registros. Reintenta en un rato.' }, 429);
  }
  if ('error' in r) return respuestaDelProtocolo(r, 400);
  return respuestaDelProtocolo(r, 201);
}
