// El enlace del onboarding de un comprador (tanda F del nivel 2, 2026-12-17): `app.ariaia.com/onboarding/[token]`.
//
// El token lleva la empresa, la cuenta, el contacto y el día en que se emitió, y una firma HMAC con una clave derivada de
// la clave maestra. Así:
//   · no hay que guardarlo: el servidor lo arma cada vez que el Brief abre su corrida;
//   · nadie lo puede inventar ni cambiar: sin la clave, una firma que no casa es un 404;
//   · vence a los `DIAS_DE_VIGENCIA`: un enlace que quedó en un correo viejo deja de abrir;
//   · el comprador no escribe su correo ni elige nada: el token ya dice de quién es, y no se mezcla con otro lead.
//
// Es un enlace con capacidad (como un enlace de Google Docs para quien lo tenga): quien lo recibe puede llenar ESE
// onboarding y nada más. No da sesión. Muestra lo que el lead ya respondió (para que lo corrija) y su nombre y correo.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { claveMaestra } from '../credenciales/cifrado.ts';
import { origenPublico } from '../mcp/oauth.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cuántos días abre un enlace desde que se emitió. */
export const DIAS_DE_VIGENCIA = 120;
const DIA_MS = 86_400_000;

export interface DestinoDelOnboarding {
  orgId: string;
  cuentaId: string;
  contactoId: string;
}

/** La clave de las firmas: derivada de la maestra con su propio propósito, para no reusar la del cifrado. */
function claveDeFirma(): Buffer {
  return createHmac('sha256', claveMaestra()).update('aria:onboarding:v1').digest();
}

function hexAB64(uuid: string): string {
  return Buffer.from(uuid.replace(/-/g, ''), 'hex').toString('base64url');
}

function b64AUuid(texto: string): string | null {
  const b = Buffer.from(texto, 'base64url');
  if (b.length !== 16) return null;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function firma(cuerpo: string): string {
  return createHmac('sha256', claveDeFirma()).update(cuerpo).digest().subarray(0, 18).toString('base64url');
}

/** El token de un comprador, emitido hoy (o el día de `ahora`). */
export function tokenDelOnboarding(d: DestinoDelOnboarding, ahora: Date = new Date()): string {
  for (const id of [d.orgId, d.cuentaId, d.contactoId]) {
    if (!UUID.test(id)) throw new Error('tokenDelOnboarding: los tres ids van como uuid');
  }
  const dia = Math.floor(ahora.getTime() / DIA_MS).toString(36);
  const cuerpo = `${hexAB64(d.orgId)}.${hexAB64(d.cuentaId)}.${hexAB64(d.contactoId)}.${dia}`;
  return `${cuerpo}.${firma(cuerpo)}`;
}

/** Las partes de un token con forma: el cuerpo firmado (4 partes) y la firma. */
function partesDe(token: string): string[] | null {
  if (typeof token !== 'string' || token.length > 200) return null;
  const partes = token.split('.');
  if (partes.length !== 5 || partes.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return null;
  return partes;
}

/**
 * Las dos firmas de un token, para que la ruta pública las compare ella misma con `timingSafeEqual` (la prueba 30 exige
 * que toda ruta con secreto propio LLAME a la comparación). `null` si el token no tiene forma.
 */
export function firmasDelToken(token: string): { esperada: Buffer; dada: Buffer } | null {
  const partes = partesDe(token);
  if (!partes) return null;
  return { esperada: Buffer.from(firma(partes.slice(0, 4).join('.'))), dada: Buffer.from(partes[4]!) };
}

/** De quién es un token, o `null` si no tiene forma, la firma no casa o venció. */
export function leerElToken(token: string, ahora: Date = new Date()): DestinoDelOnboarding | null {
  const partes = partesDe(token);
  if (!partes) return null;
  const esperada = Buffer.from(firma(partes.slice(0, 4).join('.')));
  const dada = Buffer.from(partes[4]!);
  if (esperada.length !== dada.length || !timingSafeEqual(esperada, dada)) return null;
  const dia = parseInt(partes[3]!, 36);
  const hoy = Math.floor(ahora.getTime() / DIA_MS);
  // Vencido, o «emitido» en el futuro (sólo con la clave se arma uno así): no abre.
  if (!Number.isSafeInteger(dia) || dia > hoy + 1 || hoy - dia > DIAS_DE_VIGENCIA) return null;
  const [orgId, cuentaId, contactoId] = partes.slice(0, 3).map(b64AUuid);
  if (!orgId || !cuentaId || !contactoId) return null;
  return { orgId, cuentaId, contactoId };
}

/** La dirección pública del onboarding, con el origen público de la aplicación (`DOMINIO_ESPERADO`, como el del MCP). */
export function enlaceDelOnboarding(d: DestinoDelOnboarding, origen = origenPublico()): string {
  return `${origen.replace(/\/$/, '')}/onboarding/${tokenDelOnboarding(d)}`;
}
