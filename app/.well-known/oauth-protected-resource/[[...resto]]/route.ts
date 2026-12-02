// RFC 9728 · los metadatos del recurso protegido del ARIA MCP (Paso 1). Públicos: GoHighLevel los lee antes de
// conectar, para saber qué servidor de autorización emite los tokens. Sirve en `/.well-known/oauth-protected-resource`
// y en `/.well-known/oauth-protected-resource/api/mcp` (la forma con el camino del recurso, la que anuncia el 401).
// No toca la base: es un documento fijo armado con `metadatosDelRecurso`.

import { respuestaDelProtocolo, sinCuerpoDelProtocolo } from '../../../../lib/autorizacion/respuesta.ts';
import { metadatosDelRecurso } from '../../../../lib/mcp/oauth.ts';

export async function OPTIONS(): Promise<Response> {
  return sinCuerpoDelProtocolo();
}

export async function GET(): Promise<Response> {
  return respuestaDelProtocolo(metadatosDelRecurso());
}
