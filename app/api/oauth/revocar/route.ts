// RFC 7009 · la revocación de un token del ARIA MCP (Paso 1). No pide sesión: tener el token es la autorización para
// tirarlo. Revocar el de refresco se lleva toda su familia. Responde lo mismo exista o no el token, para no confirmar
// cuáles existen. Las conexiones se cortan desde el panel `/mcp` (con sesión), no desde acá.

import { respuestaDelProtocolo, sinCuerpoDelProtocolo } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { revocarToken } from '../../../../lib/mcp/autorizacion.ts';

export async function OPTIONS(): Promise<Response> {
  return sinCuerpoDelProtocolo();
}

export async function POST(peticion: Request): Promise<Response> {
  let token: string | null = null;
  try {
    const datos = new URLSearchParams(await peticion.text());
    token = datos.get('token');
  } catch {
    token = null;
  }
  await conIdentidad((db) => revocarToken(db, token));
  return respuestaDelProtocolo({});
}
