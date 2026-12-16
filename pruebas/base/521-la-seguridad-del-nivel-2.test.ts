// LA SEGURIDAD DEL NIVEL 2 (tanda C del panel ARIA MCP). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-16)
//
// Tres huecos del análisis del nivel 2:
//
//   · una sesión ya entrada podía borrar su segundo factor confirmado llamando a «configurar», sin el código vigente, y
//     con eso aprobar conexiones del ARIA MCP sin segundo factor — mutación: quitar el `select` previo y el `where` del
//     `on conflict`. Rehacer un alta SIN confirmar sigue permitido — mutación: rechazar también la no confirmada;
//   · la contraseña temporal no vencía (138): el disparador la sella al emitirla y la limpia al cambiarla, y el login
//     rechaza una de más de 7 días con `temporal_vencida`; una sin fecha (de antes de la 138) no vence — mutación:
//     quitar la comprobación del login, o tratar el nulo como vencido;
//   · el panel decía «Conectada» sin preguntarle a GoHighLevel: la ruta de probar dice si el token abre la subcuenta,
//     si lo rechazó, o si falta algo, y no prueba cuentas que la sesión no ve — mutación: no mirar `visibles`.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { hashear } from '../../lib/datos/hash.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { POST as configurar } from '../../app/api/auth/2fo/configurar/route.ts';
import { POST as login, DIAS_DE_LA_TEMPORAL } from '../../app/api/auth/login/route.ts';
import { POST as probar } from '../../app/api/panel-mcp/integracion/probar/route.ts';

const SLUG = 'zeta-521';
const SLUG_OTRA = 'eta-521';
const CLAVE = 'una-clave-larga-de-prueba-521';
const LOCATION = 'loc521AbCdEfGhIjKlMn';

let admin: Client;
let org: string;
let cuentaOtra: string;
let persona: string;
let token: string;
const fetchOriginal = globalThis.fetch;

async function limpiar(): Promise<void> {
  for (const slug of [SLUG, SLUG_OTRA]) {
    const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
    if (!o) continue;
    await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    for (const tabla of ['usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas', 'usuarios_segundo_factor']) {
      await admin.query(`delete from identidad.${tabla} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    }
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}

async function empresa(nombre: string, slug: string): Promise<string> {
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $2, 'America/Lima') returning id`,
    [nombre, slug],
  );
  assert.ok(o);
  return o.id;
}

async function personaCon(email: string, opciones: { temporal: boolean }): Promise<string> {
  const u = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, email, password_hash, debe_cambiar_password) values ($1, $2, $3, $4, $5) returning id`,
    [org, email, email, hashear(CLAVE), opciones.temporal],
  );
  assert.ok(u);
  await admin.query(
    `insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = 'administrador' and org_id is null`,
    [u.id],
  );
  return u.id;
}

function entrar(email: string): Request {
  return new Request(`https://${DOMINIO}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `https://${DOMINIO}`, 'x-real-ip': `prueba-521-${email}` },
    body: JSON.stringify({ email, password: CLAVE }),
  });
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  org = await empresa('Zeta 521', SLUG);
  const otra = await empresa('Eta 521', SLUG_OTRA);
  const c = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [otra]);
  assert.ok(c);
  cuentaOtra = c.id;
  persona = await personaCon('persona-521@zeta.ejemplo', { temporal: false });
  token = await sesionDe(persona);
});

after(async () => {
  globalThis.fetch = fetchOriginal;
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

// ── 1 · El segundo factor ────────────────────────────────────────────────────

test('sin factor, o con uno sin confirmar, configurar funciona; con uno confirmado, se rechaza y no se toca', async () => {
  const primero = await configurar(pedirComo('/api/auth/2fo/configurar', token, { metodo: 'POST' }));
  assert.equal(primero.status, 200, await primero.clone().text());
  const rehecho = await configurar(pedirComo('/api/auth/2fo/configurar', token, { metodo: 'POST' }));
  assert.equal(rehecho.status, 200, 'rehacer un alta sin confirmar dejó de estar permitido');

  await admin.query(`update identidad.usuarios_segundo_factor set confirmado_el = now() where usuario_id = $1`, [persona]);
  const antes = await unaFila<{ secreto_cifrado: string }>(admin, `select secreto_cifrado from identidad.usuarios_segundo_factor where usuario_id = $1`, [persona]);

  const r = await leerRespuesta<{ codigo: string }>(await configurar(pedirComo('/api/auth/2fo/configurar', token, { metodo: 'POST' })));
  assert.equal(r.estado, 409);
  assert.equal(r.cuerpo.codigo, 'segundo_factor_ya_configurado');
  const despues = await unaFila<{ secreto_cifrado: string; confirmado_el: Date | null }>(
    admin,
    `select secreto_cifrado, confirmado_el from identidad.usuarios_segundo_factor where usuario_id = $1`,
    [persona],
  );
  assert.ok(despues?.confirmado_el, 'el segundo factor confirmado quedó borrado');
  assert.equal(despues?.secreto_cifrado, antes?.secreto_cifrado, 'el secreto confirmado se reemplazó');
});

// ── 2 · La contraseña temporal ───────────────────────────────────────────────

test('el disparador sella la temporal al emitirla, la vuelve a sellar con un hash nuevo y la limpia al cambiarla', async () => {
  const id = await personaCon('sello-521@zeta.ejemplo', { temporal: true });
  const fecha = async () =>
    (await unaFila<{ t: Date | null }>(admin, `select temporal_emitida_el t from identidad.usuarios where id = $1`, [id]))?.t ?? null;
  const alta = await fecha();
  assert.ok(alta, 'el alta con temporal no quedó sellada');

  await admin.query(`update identidad.usuarios set temporal_emitida_el = now() - interval '3 days' where id = $1`, [id]);
  await admin.query(`update identidad.usuarios set password_hash = $2 where id = $1`, [id, hashear('otra-temporal-521')]);
  const nueva = await fecha();
  assert.ok(nueva && Date.now() - new Date(nueva).getTime() < 60_000, 'restablecer (un hash nuevo) no volvió a sellar');

  await admin.query(`update identidad.usuarios set debe_cambiar_password = false where id = $1`, [id]);
  assert.equal(await fecha(), null, 'cambiar la contraseña no limpió el sello');
});

test('el login rechaza una temporal vencida, deja pasar una vigente y no vence la que no tiene fecha', async () => {
  const vencida = await personaCon('vencida-521@zeta.ejemplo', { temporal: true });
  await admin.query(
    `update identidad.usuarios set temporal_emitida_el = now() - make_interval(days => $2) - interval '1 hour' where id = $1`,
    [vencida, DIAS_DE_LA_TEMPORAL],
  );
  const r = await leerRespuesta<{ codigo: string }>(await login(entrar('vencida-521@zeta.ejemplo')));
  assert.equal(r.estado, 403, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.codigo, 'temporal_vencida');
  const sesiones = await unaFila<{ n: string }>(admin, `select count(*)::text n from identidad.sesiones where usuario_id = $1`, [vencida]);
  assert.equal(sesiones?.n, '0', 'una temporal vencida abrió sesión');

  await personaCon('vigente-521@zeta.ejemplo', { temporal: true });
  const vigente = await login(entrar('vigente-521@zeta.ejemplo'));
  assert.equal(vigente.status, 200, await vigente.clone().text());

  const vieja = await personaCon('vieja-521@zeta.ejemplo', { temporal: true });
  await admin.query(`update identidad.usuarios set temporal_emitida_el = null where id = $1`, [vieja]);
  const sinFecha = await login(entrar('vieja-521@zeta.ejemplo'));
  assert.equal(sinFecha.status, 200, 'una temporal de antes de la 138 (sin fecha) quedó vencida: encierra a la gente con la subida');
});

// ── 3 · Probar la integración ────────────────────────────────────────────────

test('probar dice si GoHighLevel abre la subcuenta, si rechaza el token, o si falta algo', async () => {
  const cuenta = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]);
  assert.ok(cuenta);
  const pedir = () => probar(pedirComo('/api/panel-mcp/integracion/probar', token, { metodo: 'POST', cuerpo: { cuentaId: cuenta.id } }));

  // Sin token: falta.
  let r = await leerRespuesta<{ resultado: string; texto: string }>(await pedir());
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.resultado, 'falta');

  await admin.query(
    `insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id) values ($1, $2, 'activa', $3)`,
    [org, cifrar('pit-de-prueba-521'), LOCATION],
  );
  await admin.query(`update identidad.cuentas set crm_cuenta_id = $2 where id = $1`, [cuenta.id, LOCATION]);

  const pedidas: string[] = [];
  let respuesta = { estado: 200, cuerpo: { location: { name: 'Zeta Sur' } } as unknown };
  globalThis.fetch = (async (entrada: RequestInfo | URL, opciones?: RequestInit) => {
    pedidas.push(`${String(entrada)} ${new Headers(opciones?.headers).get('authorization')}`);
    return new Response(JSON.stringify(respuesta.cuerpo), { status: respuesta.estado, headers: { 'content-type': 'application/json' } });
  }) as typeof globalThis.fetch;
  try {
    r = await leerRespuesta(await pedir());
    assert.equal(r.cuerpo.resultado, 'ok', JSON.stringify(r.cuerpo));
    assert.match(r.cuerpo.texto, /Zeta Sur/);
    assert.ok(pedidas[0]?.includes(`/locations/${LOCATION}`) && pedidas[0]?.endsWith('Bearer pit-de-prueba-521'), pedidas.join(' | '));

    respuesta = { estado: 401, cuerpo: { message: 'no' } };
    r = await leerRespuesta(await pedir());
    assert.equal(r.cuerpo.resultado, 'rechazado', JSON.stringify(r.cuerpo));
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test('no prueba una cuenta que la sesión no ve', async () => {
  const r = await probar(pedirComo('/api/panel-mcp/integracion/probar', token, { metodo: 'POST', cuerpo: { cuentaId: cuentaOtra } }));
  assert.equal(r.status, 404);
});
