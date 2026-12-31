// Quién compró y no llenó su Welcome, y su enlace (rediseño, V10, 2026-12-31). Tipo: Base.
//
// El enlace de activación es una LLAVE: quien lo abre primero elige la contraseña, y en ARIA hace nacer una empresa.
//
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que se arme para un lead que no compró nada — mutación: no comprobar en el POST que está pendiente;
//   · que en ARIA salgan los compradores de antes del Form cliente, o una demostración;
//   · que a quien ya activó se le mande una llave nueva, o que en una agencia falte quien compró por la etiqueta a mano.

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo } from '../apoyo/closer.ts';
import { sembrador, type EmpresaDePrueba } from '../apoyo/panelNuevo.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { leerElToken } from '../../lib/onboarding/token.ts';
import type { PendienteDelWelcome } from '../../lib/panelMcp/pendientesDelWelcome.ts';
import { GET as pendientes } from '../../app/api/panel-mcp/onboardings/pendientes/route.ts';
import { POST as enlace } from '../../app/api/panel-mcp/onboardings/enlace/route.ts';

let admin: Client;
const M = randomUUID().slice(0, 8);
const s = sembrador(() => admin, M);
let aria: EmpresaDePrueba;
let agencia: EmpresaDePrueba;
const t = { agencia: '', cliente: '', aria: '', recortada: '' };
const l: Record<string, string> = {};

const pago = (e: EmpresaDePrueba, contacto: string, modo = 'original', compro = true) =>
  admin.query(`insert into negocio.formularios_de_cliente (org_id, cuenta_id, contacto_id, modo, respuestas, compro_el) values ($1, $2, $3, $4, '{}', case when $5 then now() end)`, [e.org, e.cuenta, contacto, modo, compro]);
const welcome = (contacto: string, enviado: boolean, enGhl = '{}') =>
  admin.query(`insert into negocio.onboardings (org_id, cuenta_id, contacto_id, respuestas, ficha_html, enviado_el, en_ghl) values ($1, $2, $3, '{}', case when $4 then '<p>x</p>' end, case when $4 then now() end, $5::jsonb)`, [agencia.org, agencia.cuenta, contacto, enviado, enGhl]);
const lista = async (token: string) => {
  const r = await leerRespuesta<{ pendientes: PendienteDelWelcome[] }>(await pendientes(pedirComo('/api/panel-mcp/onboardings/pendientes', token)));
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo.pendientes;
};
const pedirEnlace = async (token: string, contactoId: string) =>
  leerRespuesta<{ enlace: string; venceEl: string | null; activado: boolean }>(await enlace(pedirComo('/api/panel-mcp/onboardings/enlace', token, { metodo: 'POST', cuerpo: { contactoId } })));

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  aria = await s.principal();
  agencia = await s.empresa('psi-542');
  for (const n of ['pago', 'brief', 'nada', 'demo', 'fallido', 'activo', 'medias', 'enviado', 'reabierto']) l[n] = await s.lead(agencia, `${n} 542`);
  await pago(agencia, l.pago!);
  await s.corrida(agencia, l.brief!, 'brief');
  await pago(agencia, l.demo!, 'test');
  await s.corrida(agencia, l.demo!, 'brief');
  await pago(agencia, l.fallido!, 'original', false);
  for (const n of ['activo', 'medias', 'enviado', 'reabierto']) await s.cliente(agencia, n, l[n]!);
  await welcome(l.medias!, false);
  await welcome(l.enviado!, true);
  await welcome(l.reabierto!, true, '{"reabierto_el":"2026-12-30T00:00:00Z"}');
  l.ariaPago = await s.lead(aria, `Pagó 542 ${M}`);
  l.ariaBrief = await s.lead(aria, `Brief viejo 542 ${M}`);
  await pago(aria, l.ariaPago);
  await s.corrida(aria, l.ariaBrief, 'brief');
  t.agencia = await s.persona(agencia.org, 'administrador');
  t.aria = await s.persona(aria.org, 'superadministrador');
  t.cliente = await s.persona(agencia.org, 'usuario', [await s.cliente(agencia, 'otro', null)]);
  t.recortada = await s.persona(agencia.org, 'usuario', [agencia.cuenta]);
});

after(async () => {
  try {
    await s.limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('salen los que compraron y no lo enviaron, con en qué quedaron, y sin el enlace', async () => {
  const p = await lista(t.agencia);
  assert.deepEqual(Object.fromEntries(p.map((x) => [x.lead!.replace(' 542', ''), x.estado])), { pago: 'sin_activar', brief: 'sin_activar', activo: 'sin_empezar', medias: 'en_curso', reabierto: 'reabierto' });
  assert.doesNotMatch(JSON.stringify(p), /welcome\/activar|https?:/);
});

test('en ARIA cuenta el Form cliente, no un Brief viejo', async () => {
  const suyos = (await lista(t.aria)).filter((x) => x.lead?.endsWith(M)).map((x) => x.contactoId);
  assert.deepEqual(suyos, [l.ariaPago]);
  assert.equal((await pedirEnlace(t.aria, l.ariaBrief!)).estado, 404);
  assert.equal((await pedirEnlace(t.aria, l.ariaPago!)).estado, 200);
});

test('el enlace de quien no activó abre el Welcome de ESE lead y vence', async () => {
  const r = await pedirEnlace(t.agencia, l.pago!);
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.match(r.cuerpo.enlace, new RegExp(`^https://${DOMINIO.replace(/\./g, '\\.')}/welcome/activar/`));
  assert.deepEqual(leerElToken(r.cuerpo.enlace.split('/').at(-1)!), { orgId: agencia.org, cuentaId: agencia.cuenta, contactoId: l.pago });
  assert.equal(r.cuerpo.activado, false);
  assert.ok(new Date(r.cuerpo.venceEl!).getTime() > Date.now());
});

test('quien ya activó recibe la dirección de su Welcome, no una llave', async () => {
  for (const n of ['activo', 'medias', 'reabierto']) assert.deepEqual((await pedirEnlace(t.agencia, l[n]!)).cuerpo, { enlace: `https://${DOMINIO}/welcome`, venceEl: null, activado: true });
});

test('nadie más recibe un enlace: ni quien no compró, ni una demostración, ni quien ya lo envió, ni uno de otra empresa', async () => {
  for (const n of ['nada', 'demo', 'fallido', 'enviado', 'ariaPago']) assert.equal((await pedirEnlace(t.agencia, l[n]!)).estado, 404, n);
  assert.equal((await pedirEnlace(t.agencia, randomUUID())).estado, 404);
  assert.equal((await pedirEnlace(t.agencia, "x' or 1=1")).estado, 400);
});

test('el cliente final y quien tiene el acceso recortado no lo ven ni lo piden', async () => {
  for (const token of [t.cliente, t.recortada]) {
    assert.equal((await pendientes(pedirComo('/api/panel-mcp/onboardings/pendientes', token))).status, 403);
    assert.equal((await pedirEnlace(token, l.pago!)).estado, 403);
  }
});
