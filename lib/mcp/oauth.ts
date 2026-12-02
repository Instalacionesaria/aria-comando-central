// Las piezas puras del servidor de autorización del ARIA MCP (Paso 1): direcciones, metadatos, PKCE y huellas.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ IMPLEMENTA
//
// El ARIA MCP es su propio servidor de autorización (OAuth 2.1), porque las personas viven en `identidad.usuarios` y
// no en Supabase Auth. Lo que pide la especificación de autorización de MCP:
//
//   · metadatos del recurso protegido (RFC 9728) en `/.well-known/oauth-protected-resource/api/mcp`, y el 401 de
//     `/api/mcp` que los anuncia en `WWW-Authenticate`;
//   · metadatos del servidor (RFC 8414) en `/.well-known/oauth-authorization-server`;
//   · registro dinámico de clientes (RFC 7591), porque GoHighLevel se registra solo cuando el formulario no trae
//     client id (a confirmar en el Paso 0);
//   · código de autorización con PKCE S256 obligatorio, y el `resource` (RFC 8707) atado a `/api/mcp`.
//
// Lo que NO hace: CIMD, scopes finos, ni clientes confidenciales obligatorios. GHL sólo usa herramientas.
// ═══════════════════════════════════════════════════════════════════════════════

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * El origen público del servidor, del mismo `DOMINIO_ESPERADO` que verifica el portero: NUNCA de la cabecera `Host`
 * de la petición, que cualquiera manda. En local (`localhost:…`) va con http.
 */
export function origenPublico(): string {
  const dominio = process.env.DOMINIO_ESPERADO;
  if (!dominio) throw new Error('ARIA MCP: falta DOMINIO_ESPERADO para armar el origen público');
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(dominio);
  return `${local ? 'http' : 'https'}://${dominio}`;
}

/** El recurso protegido: el endpoint del MCP. Los tokens se emiten para él y sólo valen ahí. */
export function recurso(): string {
  return `${origenPublico()}/api/mcp`;
}

/** Dónde están los metadatos del recurso, como lo anuncia el 401 de `/api/mcp`. */
export function urlDeLosMetadatosDelRecurso(): string {
  return `${origenPublico()}/.well-known/oauth-protected-resource/api/mcp`;
}

/** RFC 9728 · los metadatos del recurso protegido. */
export function metadatosDelRecurso(): Record<string, unknown> {
  return {
    resource: recurso(),
    authorization_servers: [origenPublico()],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mcp'],
    resource_name: 'ARIA MCP',
  };
}

/** RFC 8414 · los metadatos del servidor de autorización. */
export function metadatosDelServidor(): Record<string, unknown> {
  const o = origenPublico();
  return {
    issuer: o,
    authorization_endpoint: `${o}/api/oauth/autorizar`,
    token_endpoint: `${o}/api/oauth/token`,
    registration_endpoint: `${o}/api/oauth/registrar`,
    revocation_endpoint: `${o}/api/oauth/revocar`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['mcp'],
    authorization_response_iss_parameter_supported: true,
  };
}

/**
 * Los anfitriones a los que el login puede devolver el código. GoHighLevel y sus dominios propios; el Paso 0 mide los
 * exactos. `MCP_RETORNOS_EXTRA` (anfitriones separados por coma) suma más sin redesplegar código, para una agencia de
 * marca blanca. Fuera de producción también el propio equipo (`localhost`), para probar con un cliente MCP local.
 */
const DOMINIOS_DE_GHL = ['gohighlevel.com', 'leadconnectorhq.com', 'msgsndr.com'];

function anfitrionesExtra(): string[] {
  const crudo = process.env.MCP_RETORNOS_EXTRA;
  if (!crudo) return [];
  return crudo.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
}

/** Si una dirección de retorno es aceptable: https a GoHighLevel (o a un extra), o localhost fuera de producción. */
export function retornoPermitido(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.username || u.password || u.hash) return false;
  const host = u.hostname.toLowerCase();
  if (u.protocol === 'http:') {
    return process.env.VERCEL_ENV !== 'production' && (host === 'localhost' || host === '127.0.0.1');
  }
  if (u.protocol !== 'https:') return false;
  if (DOMINIOS_DE_GHL.some((d) => host === d || host.endsWith(`.${d}`))) return true;
  return anfitrionesExtra().some((d) => host === d || host.endsWith(`.${d}`));
}

/** La huella de un secreto (token, código, client secret): SHA-256 en hex. Son 32 bytes al azar: sin hash lento. */
export function huella(secreto: string): string {
  return createHash('sha256').update(secreto, 'utf8').digest('hex');
}

/** Un secreto nuevo con su prefijo (`aria_at_`, `aria_rt_`, `aria_cd_`…): 32 bytes al azar en base64url. */
export function secretoNuevo(prefijo: string): string {
  return `${prefijo}${randomBytes(32).toString('base64url')}`;
}

/** RFC 7636 · el verificador de PKCE contra el desafío S256, comparado en tiempo constante. */
export function pkceValido(verificador: string, desafio: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verificador)) return false;
  const calculado = Buffer.from(createHash('sha256').update(verificador, 'ascii').digest('base64url'));
  const esperado = Buffer.from(desafio);
  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

/** Si dos huellas son iguales, en tiempo constante. */
export function mismaHuella(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Cuánto vive cada cosa. */
export const VIDA = {
  pedidoMinutos: 10,
  codigoSegundos: 60,
  accesoSegundos: 3600,
  refrescoDias: 30,
  /** La gracia para dos refrescos casi simultáneos del mismo token: fuera de ella, reusarlo revoca la familia. */
  graciaDelRefrescoSegundos: 60,
} as const;
