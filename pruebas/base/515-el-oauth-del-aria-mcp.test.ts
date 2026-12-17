// EL OAUTH DEL ARIA MCP, DE PUNTA A PUNTA. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (Paso 1, 2026-12-02)
//
// GoHighLevel se conecta al ARIA MCP con OAuth 2.1: se registra, manda a la persona a aprobar, canjea el código con
// su verificador de PKCE, llama a `/api/mcp` con el token y lo refresca cada hora. Esto lo recorre entrando por las
// rutas de verdad, como GoHighLevel y como la persona:
//
//   · un cliente no se registra con un retorno ajeno — mutación: `retornoPermitido` que acepte cualquier https;
//   · un pedido con el retorno mal NUNCA vuelve al retorno — mutación: redirigir al retorno pedido;
//   · el código es de un solo uso y sólo sirve con su verificador — mutación: no marcar `usado_el`;
//   · sin token, el 401 anuncia los metadatos; con token, las herramientas corren en SU cuenta;
//   · el refresco rota, tolera dos refrescos casi a la vez y, reusado fuera de la gracia, borra la familia;
//   · desconectar en el panel corta al agente; desactivar a la persona también — mutación: validar el token sin
//     mirar la conexión o la persona;
//   · la persona con segundo factor lo escribe para aprobar.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { codigoActual, secretoNuevo } from '../../lib/autenticacion/totp.ts';
import { POST as registrar } from '../../app/api/oauth/registrar/route.ts';
import { GET as autorizar } from '../../app/api/oauth/autorizar/route.ts';
import { GET as pedidoGet } from '../../app/api/oauth/pedido/[id]/route.ts';
import { POST as aprobar } from '../../app/api/oauth/aprobar/route.ts';
import { POST as token } from '../../app/api/oauth/token/route.ts';
import { POST as mcp } from '../../app/api/mcp/route.ts';
import { GET as conexiones } from '../../app/api/panel-mcp/conexiones/route.ts';
import { DELETE as desconectar } from '../../app/api/panel-mcp/conexiones/[id]/route.ts';

const SLUG = 'gamma-515';
const RETORNO = 'https://app.gohighlevel.com/oauth/callback';
const BASE = `https://${DOMINIO}`;

let admin: Client;
let org: string;
let cuenta: string;
let cuentaAjena: string;
let persona: string;
let sesion: string;
let clientId: string;

async function limpiar(): Promise<void> {
  await admin.query(`delete from identidad.clientes_de_oauth where nombre = 'GHL 515'`);
  for (const slug of [SLUG, `${SLUG}-ajena`]) {
    const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
    if (!o) continue;
    for (const t of ['respuestas_de_los_agentes', 'eventos', 'corridas_de_agente', 'contactos']) {
      await admin.query(`delete from negocio.${t} where org_id = $1`, [o.id]);
    }
    await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}

async function organizacion(slug: string, location: string): Promise<{ org: string; cuenta: string }> {
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`,
    [slug],
  );
  assert.ok(o);
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug, zona_horaria, crm, crm_cuenta_id)
     values ($1, 'Cliente 515', $2, 'America/Lima', 'ghl', $3) returning id`,
    [o.id, `${slug}-c`, location],
  );
  assert.ok(c);
  return { org: o.id, cuenta: c.id };
}

const verificador = () => randomBytes(32).toString('base64url');
const desafio = (v: string) => createHash('sha256').update(v).digest('base64url');

function formulario(camino: string, datos: Record<string, string>): Request {
  return new Request(`${BASE}${camino}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(datos).toString(),
  });
}

function aMcp(cuerpo: unknown, bearer?: string): Request {
  return new Request(`${BASE}/api/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(cuerpo),
  });
}

/** El recorrido de GoHighLevel hasta tener tokens: pedido, aprobación de la persona y canje. */
async function conectarHastaLosTokens(v = verificador()): Promise<{ access_token: string; refresh_token: string }> {
  const a = await autorizar(
    new Request(
      `${BASE}/api/oauth/autorizar?${new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: RETORNO,
        code_challenge: desafio(v),
        code_challenge_method: 'S256',
        state: 'estado-515',
        resource: `${BASE}/api/mcp`,
      })}`,
    ),
  );
  assert.equal(a.status, 302);
  const pedido = /^\/conectar\/([0-9a-f-]{36})$/.exec(a.headers.get('location') ?? '')?.[1];
  assert.ok(pedido, `el pedido no llevó a /conectar: ${a.headers.get('location')}`);
  const ap = await leerRespuesta<{ url: string }>(await aprobar(pedirComo('/api/oauth/aprobar', sesion, { metodo: 'POST', cuerpo: { pedido, cuentaId: cuenta } })));
  assert.equal(ap.estado, 200, JSON.stringify(ap.cuerpo));
  const vuelta = new URL(ap.cuerpo.url);
  assert.equal(`${vuelta.origin}${vuelta.pathname}`, RETORNO);
  assert.equal(vuelta.searchParams.get('state'), 'estado-515');
  assert.equal(vuelta.searchParams.get('iss'), BASE);
  const t = await leerRespuesta<{ access_token: string; refresh_token: string }>(
    await token(formulario('/api/oauth/token', { grant_type: 'authorization_code', code: vuelta.searchParams.get('code')!, code_verifier: v, client_id: clientId, redirect_uri: RETORNO })),
  );
  assert.equal(t.estado, 200, JSON.stringify(t.cuerpo));
  return t.cuerpo;
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  ({ org, cuenta } = await organizacion(SLUG, 'loc-515'));
  ({ cuenta: cuentaAjena } = await organizacion(`${SLUG}-ajena`, 'loc-515-ajena'));
  const u = await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre) values ($1, 'Admin 515') returning id`, [org]);
  assert.ok(u);
  persona = u.id;
  await admin.query(
    `insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = 'administrador' and org_id is null`,
    [persona],
  );
  await admin.query(
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, alta_en_el_crm) values ($1, $2, 'lead-515', 'Lead', now())`,
    [org, cuenta],
  );
  sesion = await sesionDe(persona);
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('un cliente no se registra con un retorno ajeno; con el de GoHighLevel, sí', async () => {
  const malo = await registrar(
    new Request(`${BASE}/api/oauth/registrar`, { method: 'POST', body: JSON.stringify({ client_name: 'GHL 515', redirect_uris: ['https://evil.example/cb'] }) }),
  );
  assert.equal(malo.status, 400);
  const r = await leerRespuesta<{ client_id: string; client_secret?: string }>(
    await registrar(new Request(`${BASE}/api/oauth/registrar`, { method: 'POST', body: JSON.stringify({ client_name: 'GHL 515', redirect_uris: [RETORNO] }) })),
  );
  assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
  assert.match(r.cuerpo.client_id, /^aria_cli_/);
  assert.equal(r.cuerpo.client_secret, undefined, 'un cliente público recibió secreto');
  clientId = r.cuerpo.client_id;
});

test('un pedido con el retorno mal no vuelve al retorno; sin PKCE vuelve con el error', async () => {
  const otro = await autorizar(
    new Request(`${BASE}/api/oauth/autorizar?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: 'https://app.gohighlevel.com/otro', code_challenge: desafio(verificador()), code_challenge_method: 'S256' })}`),
  );
  assert.equal(otro.headers.get('location'), '/conectar/no-valido');
  const sinPkce = await autorizar(
    new Request(`${BASE}/api/oauth/autorizar?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: RETORNO, state: 's' })}`),
  );
  const l = new URL(sinPkce.headers.get('location') ?? 'x:');
  assert.equal(`${l.origin}${l.pathname}`, RETORNO);
  assert.equal(l.searchParams.get('error'), 'invalid_request');
  assert.equal(l.searchParams.get('state'), 's');
});

test('la pantalla ofrece sólo las cuentas de la persona, y aprobar una ajena es 404', async () => {
  const a = await autorizar(
    new Request(`${BASE}/api/oauth/autorizar?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: RETORNO, code_challenge: desafio(verificador()), code_challenge_method: 'S256' })}`),
  );
  const pedido = (a.headers.get('location') ?? '').split('/').pop()!;
  const v = await leerRespuesta<{ cuentas: { id: string }[]; pideCodigo: boolean; cliente: string }>(
    await pedidoGet(pedirComo(`/api/oauth/pedido/${pedido}`, sesion), { params: Promise.resolve({ id: pedido }) } as never),
  );
  assert.equal(v.estado, 200, JSON.stringify(v.cuerpo));
  assert.deepEqual(v.cuerpo.cuentas.map((c) => c.id), [cuenta]);
  assert.equal(v.cuerpo.pideCodigo, false);
  assert.equal(v.cuerpo.cliente, 'GHL 515');
  const ajena = await aprobar(pedirComo('/api/oauth/aprobar', sesion, { metodo: 'POST', cuerpo: { pedido, cuentaId: cuentaAjena } }));
  assert.equal(ajena.status, 404);
});

test('el código es de un solo uso y sólo sirve con su verificador', async () => {
  const v = verificador();
  const a = await autorizar(
    new Request(`${BASE}/api/oauth/autorizar?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: RETORNO, code_challenge: desafio(v), code_challenge_method: 'S256' })}`),
  );
  const pedido = (a.headers.get('location') ?? '').split('/').pop()!;
  const ap = await leerRespuesta<{ url: string }>(await aprobar(pedirComo('/api/oauth/aprobar', sesion, { metodo: 'POST', cuerpo: { pedido, cuentaId: cuenta } })));
  const code = new URL(ap.cuerpo.url).searchParams.get('code')!;
  const malo = await leerRespuesta<{ error: string }>(
    await token(formulario('/api/oauth/token', { grant_type: 'authorization_code', code, code_verifier: verificador(), client_id: clientId })),
  );
  assert.equal(malo.cuerpo.error, 'invalid_grant');
  const otraVez = await leerRespuesta<{ error: string }>(
    await token(formulario('/api/oauth/token', { grant_type: 'authorization_code', code, code_verifier: v, client_id: clientId })),
  );
  assert.equal(otraVez.cuerpo.error, 'invalid_grant', 'el código sirvió dos veces');
});

test('sin token el MCP anuncia los metadatos; con token corre las herramientas en su cuenta', async () => {
  const sin = await mcp(aMcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
  assert.equal(sin.status, 401);
  assert.match(sin.headers.get('www-authenticate') ?? '', /resource_metadata="https:\/\/ejemplo\.test\/\.well-known\/oauth-protected-resource\/api\/mcp"/);

  const t = await conectarHastaLosTokens();
  const ini = await leerRespuesta<{ result: { protocolVersion: string; serverInfo: { name: string } } }>(
    await mcp(aMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, t.access_token)),
  );
  assert.equal(ini.cuerpo.result.protocolVersion, '2025-06-18');
  const lista = await leerRespuesta<{ result: { tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[] } }>(
    await mcp(aMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, t.access_token)),
  );
  const nombres = lista.cuerpo.result.tools.map((x) => x.name);
  assert.ok(nombres.includes('abrir_corrida'));
  // 142 (tanda F): la ficha de cliente 2 la ve toda empresa (lee su propio onboarding); antes era sólo de ARIA.
  assert.ok(nombres.includes('leer_ficha_de_cliente_2'), 'una empresa no ve la ficha de cliente 2 de su onboarding');
  for (const h of lista.cuerpo.result.tools) assert.ok(!('location_id' in h.inputSchema.properties), `${h.name} pide la location`);

  const abierta = await leerRespuesta<{ result: { content: { text: string }[]; isError: boolean } }>(
    await mcp(aMcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'abrir_corrida', arguments: { agente: 'sales_assistant', ghl_contact_id: 'lead-515', clave_de_idempotencia: 'sales_assistant:515' } } }, t.access_token)),
  );
  assert.equal(abierta.cuerpo.result.isError, false, abierta.cuerpo.result.content[0]!.text);
  const corrida = JSON.parse(abierta.cuerpo.result.content[0]!.text) as { cuenta_id: string };
  assert.equal(corrida.cuenta_id, cuenta);
  const anotada = await unaFila<{ n: string }>(
    admin,
    `select count(*) n from identidad.llamadas_del_mcp l join identidad.conexiones_del_mcp c on c.id = l.conexion_id
      where c.org_id = $1 and l.herramienta = 'abrir_corrida' and l.agente = 'sales_assistant' and l.ok`,
    [org],
  );
  assert.equal(Number(anotada?.n), 1);
});

test('el refresco rota, tolera dos a la vez y, reusado fuera de la gracia, borra la familia', async () => {
  const t = await conectarHastaLosTokens();
  const pedirRefresco = async (rt: string) =>
    leerRespuesta<{ access_token?: string; refresh_token?: string; error?: string }>(
      await token(formulario('/api/oauth/token', { grant_type: 'refresh_token', refresh_token: rt, client_id: clientId })),
    );
  const uno = await pedirRefresco(t.refresh_token);
  assert.equal(uno.estado, 200, JSON.stringify(uno.cuerpo));
  assert.notEqual(uno.cuerpo.refresh_token, t.refresh_token);
  const casiALaVez = await pedirRefresco(t.refresh_token);
  assert.equal(casiALaVez.estado, 200, 'dos refrescos casi simultáneos no se toleraron');
  await admin.query(`update identidad.tokens_del_mcp set reemplazado_el = now() - interval '5 minutes' where reemplazado_el is not null`);
  const robado = await pedirRefresco(t.refresh_token);
  assert.equal(robado.cuerpo.error, 'invalid_grant');
  const conElNuevo = await mcp(aMcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, uno.cuerpo.access_token));
  assert.equal(conElNuevo.status, 401, 'reusar un refresco robado no borró la familia');
});

test('desconectar en el panel corta al agente', async () => {
  const t = await conectarHastaLosTokens();
  const antes = await mcp(aMcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, t.access_token));
  assert.equal(antes.status, 200);
  const l = await leerRespuesta<{ conexiones: { id: string; persona: string }[] }>(await conexiones(pedirComo('/api/panel-mcp/conexiones', sesion)));
  assert.ok(l.cuerpo.conexiones.length >= 1);
  const id = l.cuerpo.conexiones[0]!.id;
  const d = await desconectar(pedirComo(`/api/panel-mcp/conexiones/${id}`, sesion, { metodo: 'DELETE' }), { params: Promise.resolve({ id }) } as never);
  assert.equal(d.status, 200);
  const despues = await mcp(aMcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, t.access_token));
  assert.equal(despues.status, 401);
});

test('desactivar a la persona corta al agente en la llamada siguiente', async () => {
  const t = await conectarHastaLosTokens();
  await admin.query(`update identidad.usuarios set activo = false where id = $1`, [persona]);
  try {
    const r = await mcp(aMcp({ jsonrpc: '2.0', id: 1, method: 'ping' }, t.access_token));
    assert.equal(r.status, 401, 'una persona desactivada siguió usando el MCP');
  } finally {
    await admin.query(`update identidad.usuarios set activo = true where id = $1`, [persona]);
  }
});

test('con segundo factor, aprobar pide el código', async () => {
  const secreto = secretoNuevo();
  await admin.query(
    `insert into identidad.usuarios_segundo_factor (usuario_id, secreto_cifrado, confirmado_el) values ($1, $2, now())`,
    [persona, cifrar(secreto)],
  );
  try {
    const a = await autorizar(
      new Request(`${BASE}/api/oauth/autorizar?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: RETORNO, code_challenge: desafio(verificador()), code_challenge_method: 'S256' })}`),
    );
    const pedido = (a.headers.get('location') ?? '').split('/').pop()!;
    const sinCodigo = await aprobar(pedirComo('/api/oauth/aprobar', sesion, { metodo: 'POST', cuerpo: { pedido, cuentaId: cuenta } }));
    assert.equal(sinCodigo.status, 401);
    const conCodigo = await aprobar(pedirComo('/api/oauth/aprobar', sesion, { metodo: 'POST', cuerpo: { pedido, cuentaId: cuenta, codigo: codigoActual(secreto) } }));
    assert.equal(conCodigo.status, 200, await conCodigo.clone().text());
  } finally {
    await admin.query(`delete from identidad.usuarios_segundo_factor where usuario_id = $1`, [persona]);
  }
});

test('las tablas se limpian solas en el camino: pedidos vencidos, clientes huérfanos y llamadas viejas', async () => {
  // Un cliente huérfano de hace 40 días, un pedido vencido hace dos días y una llamada de hace 40 días.
  await admin.query(
    `insert into identidad.clientes_de_oauth (client_id, nombre, redirect_uris, origen, creado_el)
     values ('aria_cli_huerfano515', 'GHL 515', array[$1], 'dcr', now() - interval '40 days')`,
    [RETORNO],
  );
  await admin.query(
    `insert into identidad.pedidos_de_autorizacion (client_id, redirect_uri, code_challenge, vence_el)
     values ($1, $2, $3, now() - interval '2 days')`,
    [clientId, RETORNO, desafio(verificador())],
  );
  const t = await conectarHastaLosTokens();
  const conexion = await unaFila<{ id: string }>(admin, `select id from identidad.conexiones_del_mcp where org_id = $1 order by creada_el desc limit 1`, [org]);
  await admin.query(
    `insert into identidad.llamadas_del_mcp (conexion_id, herramienta, ok, ms, bytes, ocurrio_el) values ($1, 'ping', true, 1, 1, now() - interval '40 days')`,
    [conexion!.id],
  );
  // Una llamada nueva se lleva la vieja; un registro nuevo, el huérfano; un pedido nuevo, el vencido.
  await mcp(aMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'consultar_cuadrante', arguments: { ghl_contact_id: 'x' } } }, t.access_token));
  await registrar(new Request(`${BASE}/api/oauth/registrar`, { method: 'POST', body: JSON.stringify({ client_name: 'GHL 515', redirect_uris: [RETORNO] }) }));
  const n = async (q: string, p: unknown[] = []) => Number((await unaFila<{ n: string }>(admin, q, p))?.n);
  assert.equal(await n(`select count(*) n from identidad.llamadas_del_mcp where conexion_id = $1 and ocurrio_el < now() - interval '30 days'`, [conexion!.id]), 0);
  assert.equal(await n(`select count(*) n from identidad.clientes_de_oauth where client_id = 'aria_cli_huerfano515'`), 0);
  assert.equal(await n(`select count(*) n from identidad.pedidos_de_autorizacion where vence_el < now() - interval '1 day'`), 0);
});
