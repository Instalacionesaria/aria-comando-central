// El servidor de autorización del ARIA MCP contra la base (Paso 1): clientes, pedidos, conexiones y tokens.
//
// Todo recibe la `Trx` de IDENTIDAD (`conIdentidad` la abre la ruta): las cinco tablas de la `130` sólo las ve
// `app_identidad`. Nada guarda un secreto en claro: tokens, códigos y secretos de cliente, por su huella.
//
// ── El orden de una conexión ─────────────────────────────────────────────────
//   1 · GoHighLevel se registra (`registrarCliente`) o usa un client id cargado a mano;
//   2 · manda a la persona a `/api/oauth/autorizar` → `abrirPedido` guarda el pedido y la lleva a `/conectar/<id>`;
//   3 · la persona entra, elige la subcuenta y aprueba → `aprobarPedido` da un código de un solo uso de 60 segundos;
//   4 · GoHighLevel lo canjea con su verificador de PKCE → `canjearCodigo` crea la conexión y los tokens;
//   5 · cada llamada a `/api/mcp` → `validarTokenDelMcp` devuelve el inquilino, o nada;
//   6 · cada hora GoHighLevel refresca → `refrescar` rota el token de refresco.

import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { Trx } from '../datos/capa.ts';
import type { InquilinoDelMcp } from './inquilino.ts';
import { VIDA, huella, mismaHuella, origenPublico, pkceValido, recurso, retornoPermitido, secretoNuevo } from './oauth.ts';

/** Un error del protocolo OAuth: su código estándar y una descripción. */
export interface ErrorOAuth {
  error: string;
  error_description: string;
}

const error = (codigo: string, descripcion: string): ErrorOAuth => ({ error: codigo, error_description: descripcion });

/** El cuerpo de los tokens, como lo pide OAuth. */
export interface Tokens {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: 'mcp';
}

// ─── 1 · El registro dinámico (RFC 7591) ──────────────────────────────────────────

/** Registra un cliente. Sólo con direcciones de retorno permitidas: un cliente no puede pedir códigos para otro sitio. */
export async function registrarCliente(db: Trx, cuerpo: unknown): Promise<Record<string, unknown> | ErrorOAuth> {
  if (typeof cuerpo !== 'object' || cuerpo === null || Array.isArray(cuerpo)) {
    return error('invalid_client_metadata', 'El cuerpo tiene que ser un objeto JSON.');
  }
  const c = cuerpo as Record<string, unknown>;
  const retornos = c.redirect_uris;
  if (!Array.isArray(retornos) || retornos.length < 1 || retornos.length > 10 || retornos.some((u) => typeof u !== 'string')) {
    return error('invalid_redirect_uri', 'Falta redirect_uris (entre 1 y 10).');
  }
  const noPermitidas = (retornos as string[]).filter((u) => !retornoPermitido(u));
  if (noPermitidas.length > 0) return error('invalid_redirect_uri', 'Una dirección de retorno no está permitida.');
  const metodo = typeof c.token_endpoint_auth_method === 'string' ? c.token_endpoint_auth_method : 'none';
  if (!['none', 'client_secret_post', 'client_secret_basic'].includes(metodo)) {
    return error('invalid_client_metadata', 'token_endpoint_auth_method no soportado.');
  }
  const nombre = typeof c.client_name === 'string' && c.client_name.trim() ? c.client_name.trim().slice(0, 200) : 'Cliente MCP';
  // La limpieza va en el camino y no en el cron: cada registro se lleva los clientes de más de 30 días que nunca
  // conectaron nada (GoHighLevel registra uno por cada intento de conexión, y la mayoría queda huérfano).
  await sql`delete from identidad.clientes_de_oauth k
             where k.creado_el < now() - interval '30 days'
               and coalesce(k.ultimo_uso_el, k.creado_el) < now() - interval '30 days'
               and not exists (select 1 from identidad.conexiones_del_mcp c where c.client_id = k.client_id)`.execute(db);
  const clientId = `aria_cli_${randomBytes(18).toString('base64url')}`;
  const secreto = metodo === 'none' ? null : secretoNuevo('aria_cs_');
  await db
    .insertInto('clientes_de_oauth')
    .values({
      client_id: clientId,
      nombre,
      redirect_uris: retornos as string[],
      origen: 'dcr',
      secreto_hash: secreto ? huella(secreto) : null,
    })
    .execute();
  return {
    client_id: clientId,
    ...(secreto ? { client_secret: secreto, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: nombre,
    redirect_uris: retornos,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: metodo,
  };
}

/** Cuántos clientes se registraron en la última hora: el tope del registro, que es público. */
export async function registrosDeLaUltimaHora(db: Trx): Promise<number> {
  const f = await db
    .selectFrom('clientes_de_oauth')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('creado_el', '>', new Date(Date.now() - 3_600_000))
    .executeTakeFirst();
  return Number(f?.n ?? 0);
}

/** Autentica al cliente en el canje: los públicos sin secreto (con PKCE), los confidenciales con el suyo. */
async function clienteAutenticado(db: Trx, clientId: string, secreto: string | null) {
  const cliente = await db
    .selectFrom('clientes_de_oauth')
    .select(['client_id', 'redirect_uris', 'secreto_hash'])
    .where('client_id', '=', clientId)
    .executeTakeFirst();
  if (!cliente) return null;
  if (cliente.secreto_hash !== null) {
    if (secreto === null || !mismaHuella(huella(secreto), cliente.secreto_hash)) return null;
  }
  await db.updateTable('clientes_de_oauth').set({ ultimo_uso_el: new Date() }).where('client_id', '=', clientId).execute();
  return cliente;
}

// ─── 2 · El pedido de autorización ────────────────────────────────────────────────

/** Qué hace `/api/oauth/autorizar` con el pedido. */
export type ResultadoDelPedido =
  | { tipo: 'pantalla'; id: string }
  /** Un error que NO se puede devolver al retorno (cliente o retorno inválidos): se muestra en pantalla. */
  | { tipo: 'error_en_pantalla'; mensaje: string }
  /** Un error que sí vuelve al retorno, con su `state`. */
  | { tipo: 'error_al_retorno'; url: string };

function urlDeRetorno(base: string, datos: Record<string, string | null>): string {
  const u = new URL(base);
  for (const [k, v] of Object.entries(datos)) if (v !== null) u.searchParams.set(k, v);
  return u.toString();
}

/** Valida el pedido que trae GoHighLevel y lo guarda. El retorno se valida ANTES de devolver nada a él. */
export async function abrirPedido(db: Trx, p: URLSearchParams): Promise<ResultadoDelPedido> {
  const clientId = p.get('client_id') ?? '';
  const cliente = await db
    .selectFrom('clientes_de_oauth')
    .select(['client_id', 'redirect_uris'])
    .where('client_id', '=', clientId)
    .executeTakeFirst();
  if (!cliente) return { tipo: 'error_en_pantalla', mensaje: 'El cliente que pide la conexión no está registrado.' };
  const pedido = p.get('redirect_uri');
  const retorno = pedido ?? (cliente.redirect_uris.length === 1 ? cliente.redirect_uris[0]! : null);
  if (retorno === null || !cliente.redirect_uris.includes(retorno) || !retornoPermitido(retorno)) {
    return { tipo: 'error_en_pantalla', mensaje: 'La dirección de retorno no coincide con la registrada.' };
  }
  const state = p.get('state');
  const alRetorno = (codigo: string, descripcion: string): ResultadoDelPedido => ({
    tipo: 'error_al_retorno',
    url: urlDeRetorno(retorno, { error: codigo, error_description: descripcion, state, iss: origenPublico() }),
  });
  if (p.get('response_type') !== 'code') return alRetorno('unsupported_response_type', 'Sólo response_type=code.');
  const desafio = p.get('code_challenge') ?? '';
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(desafio) || p.get('code_challenge_method') !== 'S256') {
    return alRetorno('invalid_request', 'PKCE con S256 es obligatorio.');
  }
  const pedidoDeRecurso = p.get('resource');
  if (pedidoDeRecurso !== null && pedidoDeRecurso.replace(/\/$/, '') !== recurso()) {
    return alRetorno('invalid_target', 'El recurso pedido no es este servidor.');
  }
  if (state !== null && state.length > 2000) return alRetorno('invalid_request', 'El state es demasiado largo.');
  // Cada pedido nuevo se lleva los vencidos hace más de un día: no sirven para nada (el código vive 60 segundos).
  await db.deleteFrom('pedidos_de_autorizacion').where('vence_el', '<', new Date(Date.now() - 86_400_000)).execute();
  const fila = await db
    .insertInto('pedidos_de_autorizacion')
    .values({
      client_id: cliente.client_id,
      redirect_uri: retorno,
      state,
      code_challenge: desafio,
      resource: pedidoDeRecurso,
      scope: (p.get('scope') ?? '').slice(0, 500) || null,
      vence_el: new Date(Date.now() + VIDA.pedidoMinutos * 60_000),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { tipo: 'pantalla', id: fila.id };
}

/** Lo que muestra la pantalla `/conectar`: quién pide y a dónde vuelve. `null` si no existe, venció o ya se usó. */
export async function leerPedido(db: Trx, id: string): Promise<{ cliente: string; retorno: string } | null> {
  const fila = await db
    .selectFrom('pedidos_de_autorizacion as p')
    .innerJoin('clientes_de_oauth as c', 'c.client_id', 'p.client_id')
    .select(['c.nombre', 'p.redirect_uri'])
    .where('p.id', '=', id)
    .where('p.vence_el', '>', new Date())
    .where('p.codigo_hash', 'is', null)
    .executeTakeFirst();
  if (!fila) return null;
  return { cliente: fila.nombre, retorno: new URL(fila.redirect_uri).host };
}

/** La persona aprobó: el pedido recibe la persona, la cuenta y un código de un solo uso. Devuelve a dónde ir. */
export async function aprobarPedido(
  db: Trx,
  a: { pedidoId: string; usuarioId: string; orgId: string; cuentaId: string },
): Promise<{ url: string } | null> {
  const codigo = secretoNuevo('aria_cd_');
  const fila = await db
    .updateTable('pedidos_de_autorizacion')
    .set({
      usuario_id: a.usuarioId,
      org_id: a.orgId,
      cuenta_id: a.cuentaId,
      codigo_hash: huella(codigo),
      codigo_vence_el: new Date(Date.now() + VIDA.codigoSegundos * 1000),
    })
    .where('id', '=', a.pedidoId)
    .where('vence_el', '>', new Date())
    .where('codigo_hash', 'is', null)
    .returning(['redirect_uri', 'state'])
    .executeTakeFirst();
  if (!fila) return null;
  return { url: urlDeRetorno(fila.redirect_uri, { code: codigo, state: fila.state, iss: origenPublico() }) };
}

/** Las cuentas que la persona puede conectar: las que ve, activas y con su subcuenta de GoHighLevel vinculada. */
export async function cuentasConectables(
  db: Trx,
  orgId: string,
  visibles: readonly { id: string; nombre: string }[],
): Promise<{ id: string; nombre: string; subcuenta: string }[]> {
  if (visibles.length === 0) return [];
  const filas = await db
    .selectFrom('cuentas')
    .select(['id', 'crm_cuenta_id'])
    .where('org_id', '=', orgId)
    .where('estado', '=', 'activa')
    .where('crm_cuenta_id', 'is not', null)
    .where(
      'id',
      'in',
      visibles.map((c) => c.id),
    )
    .execute();
  const conSubcuenta = new Map(filas.map((f) => [f.id, f.crm_cuenta_id!]));
  return visibles.filter((c) => conSubcuenta.has(c.id)).map((c) => ({ id: c.id, nombre: c.nombre, subcuenta: conSubcuenta.get(c.id)! }));
}

/** Si la persona tiene el segundo factor confirmado: entonces aprobar una conexión le pide el código. */
export async function secretoDelSegundoFactor(db: Trx, usuarioId: string): Promise<string | null> {
  const f = await db
    .selectFrom('usuarios_segundo_factor')
    .select('secreto_cifrado')
    .where('usuario_id', '=', usuarioId)
    .where('confirmado_el', 'is not', null)
    .executeTakeFirst();
  return f?.secreto_cifrado ?? null;
}

// ─── 3 · Los tokens ───────────────────────────────────────────────────────────────

async function emitirTokens(db: Trx, conexionId: string, familia: string): Promise<Tokens> {
  // Cada emisión se lleva los tokens vencidos de su conexión: uno de acceso por hora se acumularía para siempre. Los de
  // refresco reemplazados se quedan hasta vencer, porque reusarlos fuera de la gracia es la señal de un robo.
  await db.deleteFrom('tokens_del_mcp').where('conexion_id', '=', conexionId).where('vence_el', '<', new Date()).execute();
  const acceso = secretoNuevo('aria_at_');
  const refresco = secretoNuevo('aria_rt_');
  await db
    .insertInto('tokens_del_mcp')
    .values([
      {
        hash: huella(acceso),
        conexion_id: conexionId,
        tipo: 'acceso',
        familia,
        vence_el: new Date(Date.now() + VIDA.accesoSegundos * 1000),
      },
      {
        hash: huella(refresco),
        conexion_id: conexionId,
        tipo: 'refresco',
        familia,
        vence_el: new Date(Date.now() + VIDA.refrescoDias * 86_400_000),
      },
    ])
    .execute();
  return { access_token: acceso, token_type: 'Bearer', expires_in: VIDA.accesoSegundos, refresh_token: refresco, scope: 'mcp' };
}

/** Lo que manda GoHighLevel al token (`application/x-www-form-urlencoded`), ya leído. */
export interface PedidoDeToken {
  grant_type: string | null;
  code: string | null;
  code_verifier: string | null;
  redirect_uri: string | null;
  refresh_token: string | null;
  resource: string | null;
  client_id: string | null;
  client_secret: string | null;
}

/** Canjea el código por la conexión y sus tokens. El código sirve UNA vez, y sólo con su verificador. */
export async function canjearCodigo(db: Trx, p: PedidoDeToken): Promise<Tokens | ErrorOAuth> {
  if (!p.code || !p.code_verifier || !p.client_id) return error('invalid_request', 'Faltan code, code_verifier o client_id.');
  const cliente = await clienteAutenticado(db, p.client_id, p.client_secret);
  if (!cliente) return error('invalid_client', 'El cliente no se pudo autenticar.');
  // Se marca usado en el MISMO paso en que se lee: dos canjes simultáneos del mismo código no ganan los dos.
  const pedido = await db
    .updateTable('pedidos_de_autorizacion')
    .set({ usado_el: new Date() })
    .where('codigo_hash', '=', huella(p.code))
    .where('usado_el', 'is', null)
    .returning(['client_id', 'redirect_uri', 'code_challenge', 'resource', 'usuario_id', 'org_id', 'cuenta_id', 'codigo_vence_el'])
    .executeTakeFirst();
  if (!pedido || !pedido.codigo_vence_el || pedido.codigo_vence_el <= new Date()) {
    return error('invalid_grant', 'El código no existe, venció o ya se usó.');
  }
  if (pedido.client_id !== cliente.client_id) return error('invalid_grant', 'El código es de otro cliente.');
  if (p.redirect_uri !== null && p.redirect_uri !== pedido.redirect_uri) return error('invalid_grant', 'La dirección de retorno no coincide.');
  if (!pkceValido(p.code_verifier, pedido.code_challenge)) return error('invalid_grant', 'El verificador de PKCE no coincide.');
  if (p.resource !== null && p.resource.replace(/\/$/, '') !== recurso()) return error('invalid_target', 'El recurso no es este servidor.');
  if (!pedido.usuario_id || !pedido.org_id || !pedido.cuenta_id) return error('invalid_grant', 'El pedido no fue aprobado.');

  const persona = await db.selectFrom('usuarios').select('org_id').where('id', '=', pedido.usuario_id).executeTakeFirst();
  if (!persona) return error('invalid_grant', 'La persona ya no existe.');
  const conexion = await db
    .insertInto('conexiones_del_mcp')
    .values({
      org_id: pedido.org_id,
      cuenta_id: pedido.cuenta_id,
      usuario_id: pedido.usuario_id,
      client_id: cliente.client_id,
      por_la_plataforma: persona.org_id !== pedido.org_id,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return emitirTokens(db, conexion.id, randomUUID());
}

/**
 * Rota el token de refresco. Reusar uno ya rotado dentro de la gracia (dos refrescos casi a la vez) da otro par; fuera
 * de ella es la señal de un token robado: se borra toda la familia y GoHighLevel tiene que volver a conectar.
 */
export async function refrescar(db: Trx, p: PedidoDeToken): Promise<Tokens | ErrorOAuth> {
  if (!p.refresh_token || !p.client_id) return error('invalid_request', 'Faltan refresh_token o client_id.');
  const cliente = await clienteAutenticado(db, p.client_id, p.client_secret);
  if (!cliente) return error('invalid_client', 'El cliente no se pudo autenticar.');
  const token = await db
    .selectFrom('tokens_del_mcp as t')
    .innerJoin('conexiones_del_mcp as c', 'c.id', 't.conexion_id')
    .select(['t.hash', 't.familia', 't.vence_el', 't.reemplazado_el', 'c.id as conexion_id', 'c.client_id', 'c.revocada_el'])
    .where('t.hash', '=', huella(p.refresh_token))
    .where('t.tipo', '=', 'refresco')
    .forUpdate()
    .executeTakeFirst();
  if (!token || token.client_id !== cliente.client_id || token.revocada_el !== null || token.vence_el <= new Date()) {
    return error('invalid_grant', 'El token de refresco no es válido.');
  }
  if (token.reemplazado_el !== null) {
    const pasaron = (Date.now() - token.reemplazado_el.getTime()) / 1000;
    if (pasaron > VIDA.graciaDelRefrescoSegundos) {
      await db.deleteFrom('tokens_del_mcp').where('familia', '=', token.familia).execute();
      return error('invalid_grant', 'El token de refresco ya se usó. Vuelve a conectar.');
    }
  } else {
    await db.updateTable('tokens_del_mcp').set({ reemplazado_el: new Date() }).where('hash', '=', token.hash).execute();
  }
  if ((await inquilinoDeLaConexion(db, token.conexion_id)) === null) {
    return error('invalid_grant', 'La conexión ya no es válida: la persona, la empresa o la cuenta cambiaron.');
  }
  return emitirTokens(db, token.conexion_id, token.familia);
}

/** RFC 7009 · revoca un token: el de refresco se lleva toda su familia. Responde lo mismo exista o no. */
export async function revocarToken(db: Trx, token: string | null): Promise<void> {
  if (!token) return;
  const fila = await db
    .selectFrom('tokens_del_mcp')
    .select(['hash', 'tipo', 'familia'])
    .where('hash', '=', huella(token))
    .executeTakeFirst();
  if (!fila) return;
  if (fila.tipo === 'refresco') await db.deleteFrom('tokens_del_mcp').where('familia', '=', fila.familia).execute();
  else await db.deleteFrom('tokens_del_mcp').where('hash', '=', fila.hash).execute();
}

// ─── 4 · Cada llamada ────────────────────────────────────────────────────────────

interface FilaDelInquilino {
  conexion_id: string;
  usuario_id: string;
  org_id: string;
  cuenta_id: string;
  location_id: string;
  limitado: boolean;
  es_principal: boolean;
  vende_como_aria: boolean;
}

/**
 * La condición de una conexión viva, en UNA consulta: la conexión sin revocar; la persona activa, con `mcp.usar`, y con
 * acceso a ESA cuenta (de la misma organización, o de ARIA si conectó a nombre del cliente; y si es un cliente final,
 * la cuenta entre las suyas); la organización activa; la cuenta activa y con su subcuenta de GoHighLevel.
 */
function consultaDelInquilino() {
  return sql`
    select c.id as conexion_id, c.usuario_id, c.org_id, c.cuenta_id, cu.crm_cuenta_id as location_id,
           u.limitado_a_cuentas as limitado, o.es_principal, o.vende_como_aria
      from identidad.conexiones_del_mcp c
      join identidad.usuarios u on u.id = c.usuario_id
      join identidad.organizaciones o on o.id = c.org_id
      join identidad.cuentas cu on cu.org_id = c.org_id and cu.id = c.cuenta_id
     where c.revocada_el is null
       and u.activo and o.activa and cu.estado = 'activa' and cu.crm_cuenta_id is not null
       and exists (select 1 from identidad.usuarios_permisos p where p.usuario_id = u.id and p.permiso = 'mcp.usar')
       and case when c.por_la_plataforma
                then exists (select 1 from identidad.usuarios_roles ur join identidad.roles r on r.id = ur.rol_id
                              where ur.usuario_id = u.id and r.solo_principal)
                else u.org_id = c.org_id end
       and (not u.limitado_a_cuentas
            or exists (select 1 from identidad.usuarios_cuentas x where x.usuario_id = u.id and x.cuenta_id = c.cuenta_id))`;
}

function inquilinoDe(f: FilaDelInquilino): InquilinoDelMcp {
  return {
    conexionId: f.conexion_id,
    usuarioId: f.usuario_id,
    orgId: f.org_id,
    cuentaId: f.cuenta_id,
    locationId: f.location_id,
    limitado: f.limitado,
    esDeLaPrincipal: f.es_principal,
    vendeComoAria: f.vende_como_aria,
  };
}

async function inquilinoDeLaConexion(db: Trx, conexionId: string): Promise<InquilinoDelMcp | null> {
  const { rows } = await sql<FilaDelInquilino>`${consultaDelInquilino()} and c.id = ${conexionId}::uuid`.execute(db);
  return rows[0] ? inquilinoDe(rows[0]) : null;
}

/**
 * El inquilino de un token de acceso, o `null`. Se comprueba en CADA llamada: desactivar a la persona, quitarle la
 * cuenta, apagar la organización o revocar la conexión corta al agente en la llamada siguiente.
 */
export async function validarTokenDelMcp(db: Trx, bearer: string | null): Promise<InquilinoDelMcp | null> {
  if (!bearer || !/^aria_at_[A-Za-z0-9_-]{43}$/.test(bearer)) return null;
  const { rows } = await sql<FilaDelInquilino>`
    ${consultaDelInquilino()}
       and exists (select 1 from identidad.tokens_del_mcp t
                    where t.conexion_id = c.id and t.hash = ${huella(bearer)} and t.tipo = 'acceso' and t.vence_el > now())`.execute(db);
  return rows[0] ? inquilinoDe(rows[0]) : null;
}

/** Anota una llamada (sin argumentos ni respuesta) y el último uso de la conexión. Mejor esfuerzo. */
export async function anotarLlamada(
  db: Trx,
  l: { conexionId: string; herramienta: string; agente: string | null; ok: boolean; codigo: string | null; ms: number; bytes: number; corridaId: string | null },
): Promise<void> {
  await db
    .insertInto('llamadas_del_mcp')
    .values({
      conexion_id: l.conexionId,
      herramienta: l.herramienta.slice(0, 100),
      agente: l.agente ? l.agente.slice(0, 60) : null,
      ok: l.ok,
      codigo: l.codigo ? l.codigo.slice(0, 10) : null,
      ms: Math.max(0, Math.round(l.ms)),
      bytes: Math.max(0, l.bytes),
      corrida_id: l.corridaId,
    })
    .execute();
  await db.updateTable('conexiones_del_mcp').set({ ultimo_uso_el: new Date() }).where('id', '=', l.conexionId).execute();
  // El registro guarda 30 días: cada llamada anotada se lleva las de su conexión más viejas que eso.
  await db
    .deleteFrom('llamadas_del_mcp')
    .where('conexion_id', '=', l.conexionId)
    .where('ocurrio_el', '<', new Date(Date.now() - 30 * 86_400_000))
    .execute();
}

// ─── 5 · Las conexiones, en el panel ─────────────────────────────────────────────

/** Una conexión como la ve el panel `/mcp`: sin tokens. */
export interface ConexionDelPanel {
  id: string;
  cuentaId: string;
  cuenta: string;
  /** La location de GoHighLevel de la cuenta: con varias subcuentas, es lo que dice cuál es cuál. */
  subcuenta: string | null;
  persona: string;
  porLaPlataforma: boolean;
  cliente: string;
  creadaEl: Date;
  ultimoUsoEl: Date | null;
  /**
   * Viva o no, con la MISMA regla que el MCP aplica en cada llamada (`consultaDelInquilino`) más los tokens (tanda D,
   * 2026-12-16). Antes el panel decía «en uso» si alguna vez se usó, aunque la persona que la aprobó estuviera
   * desactivada o la cuenta pausada: el agente recibía 401 y el panel no lo explicaba.
   */
  estado: 'viva' | 'cortada' | 'vencida';
  /** Por qué no está viva, en palabras del panel. Nulo si está viva. */
  motivo: string | null;
  /** Los agentes que la usaron en 30 días. En GoHighLevel UNA conexión sirve a todos los agentes de la subcuenta. */
  agentes: string[];
  /** La última llamada, si falló: la herramienta y su código. Nulo si salió bien o no hubo ninguna. */
  ultimoError: { herramienta: string; codigo: string | null; el: Date } | null;
  /** Hay una conexión más nueva en la misma cuenta y ésta no se usó desde entonces: se puede desconectar. */
  reemplazada: boolean;
}

interface FilaDeConexion {
  id: string;
  cuenta_id: string;
  cuenta: string;
  subcuenta: string | null;
  persona: string;
  por_la_plataforma: boolean;
  cliente: string;
  creada_el: Date;
  ultimo_uso_el: Date | null;
  persona_activa: boolean;
  con_permiso: boolean;
  con_acceso: boolean;
  empresa_activa: boolean;
  cuenta_activa: boolean;
  tokens_vivos: boolean;
  agentes: string[] | null;
  ultima_ok: boolean | null;
  ultima_herramienta: string | null;
  ultimo_codigo: string | null;
  ultima_el: Date | null;
  reemplazada: boolean;
}

/** Por qué una conexión no está viva. El orden es el de lo primero que hay que arreglar. */
function motivoDeLaConexion(f: FilaDeConexion): { estado: ConexionDelPanel['estado']; motivo: string | null } {
  const quien = f.por_la_plataforma ? 'la persona de ARIA que la aprobó' : `${f.persona}, que la aprobó,`;
  if (!f.persona_activa) return { estado: 'cortada', motivo: `${quien} está desactivada. Vuelve a conectar con otra persona.` };
  if (!f.con_permiso || !f.con_acceso) return { estado: 'cortada', motivo: `${quien} ya no tiene acceso a esta cuenta. Vuelve a conectar con otra persona.` };
  if (!f.empresa_activa) return { estado: 'cortada', motivo: 'La empresa está desactivada.' };
  if (!f.cuenta_activa) return { estado: 'cortada', motivo: 'La cuenta está pausada o de baja.' };
  if (!f.subcuenta) return { estado: 'cortada', motivo: 'La cuenta no tiene su subcuenta de GoHighLevel vinculada.' };
  if (!f.tokens_vivos) return { estado: 'vencida', motivo: 'Sus tokens vencieron sin uso. Vuelve a conectar el ARIA MCP desde GoHighLevel.' };
  return { estado: 'viva', motivo: null };
}

/** Las conexiones activas de esas cuentas de la organización, la más reciente primero, con su estado real. */
export async function conexionesDe(db: Trx, orgId: string, cuentaIds: readonly string[]): Promise<ConexionDelPanel[]> {
  if (cuentaIds.length === 0) return [];
  const cuentas = [...cuentaIds];
  const { rows } = await sql<FilaDeConexion>`
    select c.id, c.cuenta_id, cu.nombre as cuenta, cu.crm_cuenta_id as subcuenta, u.nombre as persona, c.por_la_plataforma,
           k.nombre as cliente, c.creada_el, c.ultimo_uso_el,
           u.activo as persona_activa,
           exists (select 1 from identidad.usuarios_permisos p where p.usuario_id = u.id and p.permiso = 'mcp.usar') as con_permiso,
           (case when c.por_la_plataforma
                 then exists (select 1 from identidad.usuarios_roles ur join identidad.roles r on r.id = ur.rol_id
                               where ur.usuario_id = u.id and r.solo_principal)
                 else u.org_id = c.org_id end
            and (not u.limitado_a_cuentas
                 or exists (select 1 from identidad.usuarios_cuentas x where x.usuario_id = u.id and x.cuenta_id = c.cuenta_id))) as con_acceso,
           o.activa as empresa_activa,
           cu.estado = 'activa' as cuenta_activa,
           exists (select 1 from identidad.tokens_del_mcp t
                    where t.conexion_id = c.id and t.vence_el > now() and t.reemplazado_el is null) as tokens_vivos,
           (select array_agg(distinct l.agente order by l.agente) from identidad.llamadas_del_mcp l
             where l.conexion_id = c.id and l.agente is not null and l.ocurrio_el > now() - interval '30 days') as agentes,
           ul.ok as ultima_ok, ul.herramienta as ultima_herramienta, ul.codigo as ultimo_codigo, ul.ocurrio_el as ultima_el,
           exists (select 1 from identidad.conexiones_del_mcp n
                    where n.org_id = c.org_id and n.cuenta_id = c.cuenta_id and n.revocada_el is null and n.id <> c.id
                      and n.creada_el > c.creada_el and (c.ultimo_uso_el is null or c.ultimo_uso_el < n.creada_el)) as reemplazada
      from identidad.conexiones_del_mcp c
      join identidad.cuentas cu on cu.org_id = c.org_id and cu.id = c.cuenta_id
      join identidad.usuarios u on u.id = c.usuario_id
      join identidad.organizaciones o on o.id = c.org_id
      join identidad.clientes_de_oauth k on k.client_id = c.client_id
      left join lateral (select l.ok, l.herramienta, l.codigo, l.ocurrio_el from identidad.llamadas_del_mcp l
                          where l.conexion_id = c.id order by l.ocurrio_el desc, l.id desc limit 1) ul on true
     where c.org_id = ${orgId}::uuid and c.cuenta_id = any(${cuentas}::uuid[]) and c.revocada_el is null
     order by c.creada_el desc, c.id`.execute(db);
  return rows.map((f) => {
    const { estado, motivo } = motivoDeLaConexion(f);
    return {
      id: f.id,
      cuentaId: f.cuenta_id,
      cuenta: f.cuenta,
      subcuenta: f.subcuenta,
      // A nombre del cliente lo hizo alguien de ARIA: el cliente no ve su nombre, ve «ARIA».
      persona: f.por_la_plataforma ? 'ARIA' : f.persona,
      porLaPlataforma: f.por_la_plataforma,
      cliente: f.cliente,
      creadaEl: f.creada_el,
      ultimoUsoEl: f.ultimo_uso_el,
      estado,
      motivo,
      agentes: f.agentes ?? [],
      ultimoError:
        f.ultima_ok === false && f.ultima_herramienta && f.ultima_el
          ? { herramienta: f.ultima_herramienta, codigo: f.ultimo_codigo, el: f.ultima_el }
          : null,
      reemplazada: f.reemplazada,
    };
  });
}

/** Corta una conexión de esas cuentas: queda revocada y sus tokens se borran. `false` si no es de ellas. */
export async function revocarConexion(
  db: Trx,
  c: { orgId: string; cuentaIds: readonly string[]; conexionId: string; revocadaPor: string | null },
): Promise<boolean> {
  if (c.cuentaIds.length === 0) return false;
  const fila = await db
    .updateTable('conexiones_del_mcp')
    .set({ revocada_el: new Date(), revocada_por: c.revocadaPor, motivo: 'desconectada desde el panel' })
    .where('id', '=', c.conexionId)
    .where('org_id', '=', c.orgId)
    .where('cuenta_id', 'in', [...c.cuentaIds])
    .where('revocada_el', 'is', null)
    .returning('id')
    .executeTakeFirst();
  if (!fila) return false;
  await db.deleteFrom('tokens_del_mcp').where('conexion_id', '=', fila.id).execute();
  return true;
}

