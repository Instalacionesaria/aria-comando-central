// El canje de tokens del ARIA MCP (Paso 1): GoHighLevel cambia el código de un solo uso por la conexión y sus tokens,
// y cada hora refresca el de acceso. No pide sesión: autentica con el código y el verificador de PKCE (comparado en
// tiempo constante, `pkceValido`), o con el token de refresco; los clientes con secreto, además, con el suyo.

import { timingSafeEqual } from 'node:crypto';
import { respuestaDelProtocolo, sinCuerpoDelProtocolo } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { canjearCodigo, refrescar, type PedidoDeToken } from '../../../../lib/mcp/autorizacion.ts';

export async function OPTIONS(): Promise<Response> {
  return sinCuerpoDelProtocolo();
}

/** `client_secret_basic`: el cliente y su secreto en la cabecera `Authorization: Basic`. */
function credencialesBasicas(peticion: Request): { id: string; secreto: string } | null {
  const h = peticion.headers.get('authorization');
  const m = h ? /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(h) : null;
  if (!m) return null;
  const texto = Buffer.from(m[1]!, 'base64').toString('utf8');
  const i = texto.indexOf(':');
  if (i < 0) return null;
  return { id: decodeURIComponent(texto.slice(0, i)), secreto: decodeURIComponent(texto.slice(i + 1)) };
}

async function leerPedido(peticion: Request): Promise<PedidoDeToken | null> {
  const tipo = peticion.headers.get('content-type') ?? '';
  let datos: Record<string, unknown>;
  try {
    if (tipo.includes('application/json')) {
      datos = (await peticion.json()) as Record<string, unknown>;
    } else {
      datos = Object.fromEntries(new URLSearchParams(await peticion.text()));
    }
  } catch {
    return null;
  }
  const texto = (k: string): string | null => (typeof datos[k] === 'string' && datos[k] !== '' ? (datos[k] as string) : null);
  const basicas = credencialesBasicas(peticion);
  const clientId = texto('client_id');
  // Si el cliente vino por las dos vías, tienen que decir lo mismo.
  if (basicas && clientId !== null) {
    const a = Buffer.from(basicas.id);
    const b = Buffer.from(clientId);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  }
  return {
    grant_type: texto('grant_type'),
    code: texto('code'),
    code_verifier: texto('code_verifier'),
    redirect_uri: texto('redirect_uri'),
    refresh_token: texto('refresh_token'),
    resource: texto('resource'),
    client_id: basicas?.id ?? clientId,
    client_secret: basicas?.secreto ?? texto('client_secret'),
  };
}

export async function POST(peticion: Request): Promise<Response> {
  const pedido = await leerPedido(peticion);
  if (!pedido) return respuestaDelProtocolo({ error: 'invalid_request', error_description: 'El pedido no se pudo leer.' }, 400);
  if (pedido.grant_type !== 'authorization_code' && pedido.grant_type !== 'refresh_token') {
    return respuestaDelProtocolo({ error: 'unsupported_grant_type', error_description: 'Sólo authorization_code y refresh_token.' }, 400);
  }
  const r = await conIdentidad((db) => (pedido.grant_type === 'authorization_code' ? canjearCodigo(db, pedido) : refrescar(db, pedido)));
  if ('error' in r) return respuestaDelProtocolo(r, r.error === 'invalid_client' ? 401 : 400);
  return respuestaDelProtocolo(r, 200, { pragma: 'no-cache' });
}
