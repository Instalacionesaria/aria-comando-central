// RFC 8414 · los metadatos del servidor de autorización del ARIA MCP (Paso 1). Públicos: dicen dónde registrarse,
// dónde mandar a la persona a aprobar y dónde canjear el código. No toca la base: es un documento fijo armado con
// `metadatosDelServidor`.

import { respuestaDelProtocolo, sinCuerpoDelProtocolo } from '../../../lib/autorizacion/respuesta.ts';
import { metadatosDelServidor } from '../../../lib/mcp/oauth.ts';

export async function OPTIONS(): Promise<Response> {
  return sinCuerpoDelProtocolo();
}

export async function GET(): Promise<Response> {
  return respuestaDelProtocolo(metadatosDelServidor());
}
