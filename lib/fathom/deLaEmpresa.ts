// EL FATHOM DE CADA EMPRESA (la 143, tanda F2 del nivel 2, 2026-12-17).
//
// ═══════════════════════════════════════════════════════════════════════════════
// LA DIRECCIÓN DEL WEBHOOK, Y POR QUÉ LLEVA UNA FIRMA
//
// Cada empresa crea en SU Fathom un webhook hacia:
//
//     https://app.ariaia.com/api/fathom/webhook?empresa=[org id]&clave=[firma de la dirección]
//
// El secreto con que Fathom firma cada envío está en la base (cifrado), así que para comprobar la firma de Fathom hay
// que leer la base. El webhook de ARIA tiene una regla: nada sin firma llega al agrupador de identidad (lo comparte el
// login de todos). La `clave` de la dirección la cumple: es un HMAC del id de la empresa con una clave derivada de la
// maestra, se compara en la ruta sin tocar la base, y sólo quien recibió la dirección del panel la tiene. Una petición
// con una empresa inventada o una clave que no casa es un 403 antes de leer nada.
//
// La `clave` NO es la autenticación del envío: ésa sigue siendo la firma de Fathom con el secreto de la empresa.
//
// ── EL FATHOM DE UN CLIENTE (la 150, 2026-12-23) ────────────────────────────
//
// Un cliente (nivel 3) conecta el suyo igual que una empresa, con `?cuenta=[cuenta id]&clave=[firma]`. La firma sale de
// otra clave derivada: la dirección de una cuenta no sirve como la de una empresa, ni al revés. Sus grabaciones se
// buscan y se guardan SÓLO en su cuenta, y su equipo son las personas limitadas a ella.
//
// ── EL ID Y NO EL SLUG ──────────────────────────────────────────────────────
//
// El plan decía `?empresa=[slug]`. Va el id: el slug se puede renombrar, y una dirección que deja de funcionar al
// renombrar la empresa cortaría su Fathom sin que nadie lo note.
// ═══════════════════════════════════════════════════════════════════════════════

import { createHmac } from 'node:crypto';
import { sql } from 'kysely';
import type { Trx } from '../datos/capa.ts';
import { claveMaestra, descifrar } from '../credenciales/cifrado.ts';
import { origenPublico } from '../mcp/oauth.ts';
import { SUFIJO_DE_ARIA } from './clasificar.ts';
import type { MiembroDelEquipo } from './guardar.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREFIJO = 'whsec_';

function claveDeLaDireccion(orgId: string): string {
  const clave = createHmac('sha256', claveMaestra()).update('aria:fathom-de-la-empresa:v1').digest();
  return createHmac('sha256', clave).update(orgId.toLowerCase()).digest().subarray(0, 18).toString('base64url');
}

/** La dirección del webhook de Fathom de una empresa, para pegar en su Fathom. */
export function direccionDelWebhookDeFathom(orgId: string, origen = origenPublico()): string {
  if (!UUID.test(orgId)) throw new Error('direccionDelWebhookDeFathom: el id de la empresa va como uuid');
  return `${origen.replace(/\/$/, '')}/api/fathom/webhook?empresa=${orgId.toLowerCase()}&clave=${claveDeLaDireccion(orgId)}`;
}

/**
 * Las dos claves de la dirección, para que la ruta las compare con su `timingSafeEqual` (la prueba 30 exige la llamada
 * literal en la ruta). `null` si la empresa no tiene forma de id o la clave no tiene forma.
 */
export function clavesDeLaDireccion(empresa: string, clave: string): { esperada: Buffer; dada: Buffer } | null {
  if (!UUID.test(empresa) || !/^[A-Za-z0-9_-]{1,64}$/.test(clave)) return null;
  return { esperada: Buffer.from(claveDeLaDireccion(empresa)), dada: Buffer.from(clave) };
}

function claveDeLaDireccionDelCliente(cuentaId: string): string {
  const clave = createHmac('sha256', claveMaestra()).update('aria:fathom-del-cliente:v1').digest();
  return createHmac('sha256', clave).update(cuentaId.toLowerCase()).digest().subarray(0, 18).toString('base64url');
}

/** La dirección del webhook de Fathom de un cliente, para pegar en su Fathom (la 150). */
export function direccionDelWebhookDelCliente(cuentaId: string, origen = origenPublico()): string {
  if (!UUID.test(cuentaId)) throw new Error('direccionDelWebhookDelCliente: el id de la cuenta va como uuid');
  return `${origen.replace(/\/$/, '')}/api/fathom/webhook?cuenta=${cuentaId.toLowerCase()}&clave=${claveDeLaDireccionDelCliente(cuentaId)}`;
}

/** Como `clavesDeLaDireccion`, para la dirección de un cliente. */
export function clavesDeLaDireccionDelCliente(cuenta: string, clave: string): { esperada: Buffer; dada: Buffer } | null {
  if (!UUID.test(cuenta) || !/^[A-Za-z0-9_-]{1,64}$/.test(clave)) return null;
  return { esperada: Buffer.from(claveDeLaDireccionDelCliente(cuenta)), dada: Buffer.from(clave) };
}

/** Los secretos válidos de un texto `whsec_…[,whsec_…]` (como `secretosDeFathom` con la variable de Vercel). */
export function secretosDelTexto(texto: string | null): string[] {
  if (!texto) return [];
  return texto
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.startsWith(PREFIJO) && s.length > PREFIJO.length);
}

export interface FathomDeLaEmpresa {
  orgId: string;
  secretos: string[];
  sufijo: string;
  equipo: MiembroDelEquipo[];
  /**
   * Sus cuentas activas, la por omisión primero y después las más nuevas: en la base se busca al lead en TODAS (es una
   * consulta); en GHL, en orden y con tope (`MAXIMO_DE_CUENTAS_EN_GHL`, y el tiempo de la ruta).
   */
  cuentas: { id: string; esPorOmision: boolean }[];
  /** Sólo en el Fathom de un CLIENTE (la 150): su cuenta. La recepción sin lead queda ahí, y nada sale de ella. */
  cuentaDelCliente?: string;
}

/** Cuántas cuentas de una empresa se buscan como mucho en GHL para una grabación (en la base, todas). */
export const MAXIMO_DE_CUENTAS_EN_GHL = 10;

/**
 * Lo que el webhook necesita de una empresa: sus secretos (descifrados), el sufijo de sus llamadas y su equipo (los
 * correos de sus usuarios, SIN sus compradores). `null` si la empresa no existe, está inactiva, es la principal (ARIA va por Vercel) o no
 * cargó un secreto que se pueda leer. Sólo lectura.
 */
export async function fathomDeLaEmpresa(db: Trx, orgId: string): Promise<FathomDeLaEmpresa | null> {
  const fila = await db
    .selectFrom('organizaciones as o')
    .leftJoin('organizaciones_credenciales as c', 'c.org_id', 'o.id')
    .select(['o.id', 'c.fathom_secreto_cifrado', 'c.fathom_sufijo'])
    .where('o.id', '=', orgId)
    .where('o.activa', '=', true)
    .where('o.es_principal', '=', false)
    .executeTakeFirst();
  if (!fila?.fathom_secreto_cifrado) return null;
  let secretos: string[];
  try {
    secretos = secretosDelTexto(descifrar(fila.fathom_secreto_cifrado));
  } catch {
    return null;
  }
  if (secretos.length === 0) return null;
  // El equipo, sin los COMPRADORES (tanda G del nivel 2): la activación del Welcome crea al comprador como usuario de
  // la empresa que le vendió, con el correo del lead. Contado como equipo, en la próxima llamada de venta con él (una
  // renovación) no quedaba ningún candidato a lead y la grabación terminaba «sin_lead». Comprador = un usuario con una
  // cuenta que tiene vínculo (`identidad.compradores`).
  const usuarios = await db
    .selectFrom('usuarios as u')
    .select(['u.id', 'u.email'])
    .where('u.org_id', '=', orgId)
    .where('u.email', 'is not', null)
    .where(
      sql<boolean>`not exists (select 1 from identidad.usuarios_cuentas uc
                                 join identidad.compradores co on co.org_id = uc.org_id and co.cuenta_id = uc.cuenta_id
                                where uc.usuario_id = u.id)`,
    )
    .execute();
  // Sin las cuentas de sus compradores: cada una es de otro negocio, con sus leads y su propio Fathom (la 150).
  const cuentas = await db
    .selectFrom('cuentas as c')
    .select(['c.id', 'c.es_por_omision'])
    .where('c.org_id', '=', orgId)
    .where('c.estado', '=', 'activa')
    .where((eb) =>
      eb.not(eb.exists(eb.selectFrom('compradores as co').select('co.cuenta_id').whereRef('co.org_id', '=', 'c.org_id').whereRef('co.cuenta_id', '=', 'c.id'))),
    )
    .orderBy('c.es_por_omision', 'desc')
    // Después de la por omisión, las más nuevas: son las que están arrancando con llamadas.
    .orderBy('c.creado_el', 'desc')
    .execute();
  if (!cuentas.some((c) => c.es_por_omision)) return null;
  return {
    orgId: fila.id,
    secretos,
    sufijo: fila.fathom_sufijo?.trim() || SUFIJO_DE_ARIA,
    equipo: usuarios.flatMap((u) => (u.email ? [{ id: u.id, email: u.email }] : [])),
    cuentas: cuentas.map((c) => ({ id: c.id, esPorOmision: c.es_por_omision })),
  };
}

/**
 * Lo que el webhook necesita del Fathom de un CLIENTE (la 150): lo mismo que `fathomDeLaEmpresa`, con su cuenta como
 * única cuenta. `null` si la cuenta no está activa, es la de la empresa (ésa va por la 143), su empresa no está activa o
 * es la principal, o no cargó un secreto que se pueda leer. Sólo lectura.
 */
export async function fathomDelCliente(db: Trx, cuentaId: string): Promise<FathomDeLaEmpresa | null> {
  const fila = await db
    .selectFrom('cuentas as c')
    .innerJoin('organizaciones as o', 'o.id', 'c.org_id')
    .innerJoin('cuentas_credenciales as cc', (j) => j.onRef('cc.cuenta_id', '=', 'c.id').onRef('cc.org_id', '=', 'c.org_id'))
    .select(['c.id', 'c.org_id', 'cc.fathom_secreto_cifrado', 'cc.fathom_sufijo'])
    .where('c.id', '=', cuentaId)
    .where('c.estado', '=', 'activa')
    .where('c.es_por_omision', '=', false)
    .where('o.activa', '=', true)
    .where('o.es_principal', '=', false)
    .executeTakeFirst();
  if (!fila?.fathom_secreto_cifrado) return null;
  let secretos: string[];
  try {
    secretos = secretosDelTexto(descifrar(fila.fathom_secreto_cifrado));
  } catch {
    return null;
  }
  if (secretos.length === 0) return null;
  const usuarios = await db
    .selectFrom('usuarios as u')
    .innerJoin('usuarios_cuentas as uc', 'uc.usuario_id', 'u.id')
    .select(['u.id', 'u.email'])
    .where('u.org_id', '=', fila.org_id)
    .where('u.limitado_a_cuentas', '=', true)
    .where('uc.cuenta_id', '=', fila.id)
    .where('u.email', 'is not', null)
    .execute();
  return {
    orgId: fila.org_id,
    secretos,
    sufijo: fila.fathom_sufijo?.trim() || SUFIJO_DE_ARIA,
    equipo: usuarios.flatMap((u) => (u.email ? [{ id: u.id, email: u.email }] : [])),
    cuentas: [{ id: fila.id, esPorOmision: false }],
    cuentaDelCliente: fila.id,
  };
}
