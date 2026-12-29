// LA PÁGINA DE CAPTACIÓN DE CADA CUENTA. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (147, 2026-12-21)
//
// Cada cuenta guarda el enlace de su página pública de captación (formulario y calendario), y el panel la muestra en
// Conexiones e integraciones:
//
//   · la base sólo acepta `https://` sin espacios y hasta 500 caracteres — mutación: quitar el `check`;
//   · la ruta normaliza (sin esquema le pone `https://`) y rechaza `http://`, `javascript:` y lo que no es un enlace —
//     mutación: `leerEnlace` devolviendo lo que llega;
//   · el cliente final ve la de SU cuenta y no edita; la empresa ve todas y edita — mutación: las cuentas de la
//     organización en vez de las de la sesión, o `puedeEditar` fijo;
//   · guardar exige `cuentas.editar`: el cliente final recibe 403 aunque use el panel — mutación: pedir
//     `['mcp.usar', 'cuentas.editar']` (el portero pide ALGUNA);
//   · una cuenta de otra empresa es «no encontrada» y no cambia — mutación: el `update` sin la organización;
//   · la cuenta de un comprador (145) no sale ni se edita: no tiene página — mutación: no filtrar `esDeComprador`;
//   · guardar queda auditado como `cuenta_editada`, y `null` la borra.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { GET, PATCH } from '../../app/api/panel-mcp/captacion/route.ts';
import { guardarCaptacion, leerEnlace } from '../../lib/panelMcp/captacion.ts';
import { conIdentidad } from '../../lib/datos/capa.ts';

const SLUG = 'gamma-531';
const SLUG_OTRA = 'delta-531';

let admin: Client;
let org: string;
let otraOrg: string;
let cuentaA: string;
let cuentaB: string;
let cuentaComprador: string;
let cuentaOtra: string;
let empresa: string;
let tokenCliente: string;
let tokenEmpresa: string;
let tokenUsuario: string;

interface Pagina {
  cuentaId: string;
  nombre: string;
  esPorOmision: boolean;
  enlace: string | null;
}

async function limpiar(): Promise<void> {
  for (const slug of [SLUG, SLUG_OTRA]) {
    const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
    if (!o) continue;
    await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
    // El comprador se va con el contacto.
    await admin.query(`delete from negocio.contactos where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}

async function persona(nombre: string, rol: string, cuentas: string[], secciones: string[]): Promise<string> {
  const u = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, $2, $3) returning id`,
    [org, nombre, cuentas.length > 0],
  );
  assert.ok(u);
  await admin.query(
    `insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`,
    [u.id, rol],
  );
  for (const s of secciones) {
    await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, $2)`, [u.id, s]);
  }
  for (const c of cuentas) {
    await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [org, u.id, c]);
  }
  return u.id;
}

async function enlaceDe(cuenta: string): Promise<string | null> {
  const f = await unaFila<{ pagina_de_captacion: string | null }>(admin, `select pagina_de_captacion from identidad.cuentas where id = $1`, [cuenta]);
  assert.ok(f);
  return f.pagina_de_captacion;
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Gamma 531', $1, 'America/Lima') returning id`,
    [SLUG],
  );
  const d = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Delta 531', $1, 'America/Lima') returning id`,
    [SLUG_OTRA],
  );
  assert.ok(o && d);
  org = o.id;
  otraOrg = d.id;
  const a = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]);
  const b = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug, zona_horaria) values ($1, 'B 531', 'b-531', 'America/Lima') returning id`,
    [org],
  );
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug, zona_horaria) values ($1, 'Comprador 531', 'comprador-531', 'America/Lima') returning id`,
    [org],
  );
  const x = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [otraOrg]);
  assert.ok(a && b && c && x);
  cuentaA = a.id;
  cuentaB = b.id;
  cuentaComprador = c.id;
  cuentaOtra = x.id;
  // El comprador: su cuenta de nivel 3, vendida desde la cuenta A.
  const lead = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, 'ghl531comprador', 'Comprador 531', 'comprador-531@ejemplo.test') returning id`,
    [org, cuentaA],
  );
  assert.ok(lead);
  await admin.query(
    `insert into identidad.compradores (org_id, cuenta_id, cuenta_vendedora_id, contacto_id) values ($1, $2, $3, $4)`,
    [org, cuentaComprador, cuentaA, lead.id],
  );
  const cliente = await persona('Cliente final 531', 'usuario', [cuentaB], ['contacts', 'mcp']);
  empresa = await persona('Empresa 531', 'administrador', [], []);
  // Una persona de la empresa que usa el panel sin `cuentas.editar` y sin estar limitada a cuentas.
  const usuario = await persona('Usuario 531', 'usuario', [], ['mcp']);
  tokenUsuario = await sesionDe(usuario);
  tokenCliente = await sesionDe(cliente);
  tokenEmpresa = await sesionDe(empresa);
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('leerEnlace: sin esquema le pone https, y rechaza http, javascript, espacios y lo que no es un enlace', () => {
  assert.deepEqual(leerEnlace('pagina.ejemplo.com/agenda'), { enlace: 'https://pagina.ejemplo.com/agenda' });
  assert.deepEqual(leerEnlace('  https://pagina.ejemplo.com  '), { enlace: 'https://pagina.ejemplo.com/' });
  assert.deepEqual(leerEnlace(''), { enlace: null });
  assert.deepEqual(leerEnlace(null), { enlace: null });
  for (const malo of ['http://pagina.ejemplo.com', 'javascript:alert(1)', 'https://pagina ejemplo.com', 'pagina', 'https://u:p@pagina.ejemplo.com', 7]) {
    assert.ok('error' in leerEnlace(malo), `aceptó ${String(malo)}`);
  }
  assert.ok('error' in leerEnlace(`https://pagina.ejemplo.com/${'a'.repeat(500)}`), 'aceptó un enlace de más de 500');
});

test('la base sólo acepta https sin espacios y hasta 500 caracteres', async () => {
  for (const malo of ['http://pagina.ejemplo.com', 'javascript:alert(1)', 'https://pagina ejemplo.com', `https://${'a'.repeat(500)}.com`]) {
    await assert.rejects(
      admin.query(`update identidad.cuentas set pagina_de_captacion = $1 where id = $2`, [malo, cuentaB]),
      /cuentas_pagina_de_captacion_https/,
      `la base aceptó ${malo.slice(0, 40)}`,
    );
  }
  await admin.query(`update identidad.cuentas set pagina_de_captacion = 'https://pagina.ejemplo.com/b' where id = $1`, [cuentaB]);
  assert.equal(await enlaceDe(cuentaB), 'https://pagina.ejemplo.com/b');
});

test('el cliente final ve y edita la de su cuenta; la empresa ve las suyas sin la del comprador, y edita', async () => {
  const c = await leerRespuesta<{ paginas: Pagina[]; puedeEditar: boolean }>(await GET(pedirComo('/api/panel-mcp/captacion', tokenCliente)));
  assert.equal(c.estado, 200, JSON.stringify(c.cuerpo));
  assert.equal(c.cuerpo.puedeEditar, true, 'el cliente final carga la de su cuenta (2026-12-23)');
  assert.deepEqual(
    c.cuerpo.paginas.map((p) => [p.cuentaId, p.enlace]),
    [[cuentaB, 'https://pagina.ejemplo.com/b']],
  );

  const e = await leerRespuesta<{ paginas: Pagina[]; puedeEditar: boolean }>(await GET(pedirComo('/api/panel-mcp/captacion', tokenEmpresa)));
  assert.equal(e.estado, 200, JSON.stringify(e.cuerpo));
  assert.equal(e.cuerpo.puedeEditar, true);
  assert.deepEqual(
    e.cuerpo.paginas.map((p) => [p.cuentaId, p.esPorOmision]),
    [
      [cuentaA, true],
      [cuentaB, false],
    ],
    'la lista no es la de las cuentas de la empresa (o salió la del comprador)',
  );
});

test('la empresa guarda (normalizado y auditado) y borra con null', async () => {
  const r = await leerRespuesta<{ enlace: string | null }>(
    await PATCH(pedirComo('/api/panel-mcp/captacion', tokenEmpresa, { metodo: 'PATCH', cuerpo: { cuentaId: cuentaA, enlace: 'landing.ejemplo.com/prueba' } })),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.enlace, 'https://landing.ejemplo.com/prueba');
  assert.equal(await enlaceDe(cuentaA), 'https://landing.ejemplo.com/prueba');
  const a = await unaFila<{ n: number }>(
    admin,
    `select count(*)::int as n from identidad.auditoria_accesos where accion = 'cuenta_editada' and usuario_id = $1 and detalle->>'objetivo' = $2`,
    [empresa, cuentaA],
  );
  assert.equal(a?.n, 1, 'no quedó auditado');

  const malo = await PATCH(pedirComo('/api/panel-mcp/captacion', tokenEmpresa, { metodo: 'PATCH', cuerpo: { cuentaId: cuentaA, enlace: 'http://landing.ejemplo.com' } }));
  assert.equal(malo.status, 400);
  assert.equal(await enlaceDe(cuentaA), 'https://landing.ejemplo.com/prueba', 'un enlace rechazado cambió el guardado');

  const borrar = await PATCH(pedirComo('/api/panel-mcp/captacion', tokenEmpresa, { metodo: 'PATCH', cuerpo: { cuentaId: cuentaA, enlace: null } }));
  assert.equal(borrar.status, 200);
  assert.equal(await enlaceDe(cuentaA), null);
});

test('el cliente final guarda sólo la suya, y nadie toca la cuenta de otra empresa ni la de un comprador', async () => {
  const cliente = await PATCH(pedirComo('/api/panel-mcp/captacion', tokenCliente, { metodo: 'PATCH', cuerpo: { cuentaId: cuentaB, enlace: 'https://otra.ejemplo.com' } }));
  assert.equal(cliente.status, 200, 'el cliente final no pudo guardar la suya');
  assert.equal(await enlaceDe(cuentaB), 'https://otra.ejemplo.com/');
  await admin.query(`update identidad.cuentas set pagina_de_captacion = 'https://pagina.ejemplo.com/b' where id = $1`, [cuentaB]);
  const laDeLaEmpresa = await PATCH(pedirComo('/api/panel-mcp/captacion', tokenCliente, { metodo: 'PATCH', cuerpo: { cuentaId: cuentaA, enlace: 'https://otra.ejemplo.com' } }));
  assert.equal(laDeLaEmpresa.status, 404, 'el cliente final tocó la cuenta de la empresa');
  assert.equal(await enlaceDe(cuentaA), null);

  // Sin `cuentas.editar`, aunque vea todas las cuentas: el portero pide ALGUNA de su lista, así que con
  // `['mcp.usar', 'cuentas.editar']` este pasaría.
  const usuario = await PATCH(pedirComo('/api/panel-mcp/captacion', tokenUsuario, { metodo: 'PATCH', cuerpo: { cuentaId: cuentaB, enlace: 'https://otra.ejemplo.com' } }));
  assert.equal(usuario.status, 403, 'guardó alguien sin cuentas.editar');
  assert.equal(await enlaceDe(cuentaB), 'https://pagina.ejemplo.com/b');

  const otra = await PATCH(pedirComo('/api/panel-mcp/captacion', tokenEmpresa, { metodo: 'PATCH', cuerpo: { cuentaId: cuentaOtra, enlace: 'https://otra.ejemplo.com' } }));
  assert.equal(otra.status, 404);
  assert.equal(await enlaceDe(cuentaOtra), null, 'cambió la cuenta de otra empresa');

  const comprador = await PATCH(
    pedirComo('/api/panel-mcp/captacion', tokenEmpresa, { metodo: 'PATCH', cuerpo: { cuentaId: cuentaComprador, enlace: 'https://otra.ejemplo.com' } }),
  );
  assert.equal(comprador.status, 404);
  assert.equal(await enlaceDe(cuentaComprador), null, 'cambió la cuenta de un comprador');
});

test('el calendario del Welcome: se guarda aparte de la página, y sólo en la cuenta de la empresa', async () => {
  const cambiar = async (cuentaId: string, cuerpo: Record<string, unknown>, token = tokenEmpresa) =>
    PATCH(pedirComo('/api/panel-mcp/captacion', token, { metodo: 'PATCH', cuerpo: { cuentaId, ...cuerpo } }));
  const calendarioDe = async (id: string) => (await unaFila<{ c: string | null }>(admin, `select calendario_del_welcome as c from identidad.cuentas where id = $1`, [id]))!.c;
  const pagina = await enlaceDe(cuentaA);
  assert.equal((await cambiar(cuentaA, { calendario: 'agenda.ejemplo.com/inicio' })).status, 200);
  assert.equal(await calendarioDe(cuentaA), 'https://agenda.ejemplo.com/inicio');
  assert.equal(await enlaceDe(cuentaA), pagina, 'guardar el calendario tocó la página');
  assert.equal((await cambiar(cuentaA, { calendario: 'javascript:alert(1)' })).status, 400);
  assert.equal((await cambiar(cuentaA, { calendario: 'https://a.test', enlace: 'https://b.test' })).status, 400, 'los dos a la vez');
  // La cuenta de un cliente es la final: no le da un Welcome a nadie.
  assert.equal((await cambiar(cuentaB, { calendario: 'https://agenda.ejemplo.com/b' })).status, 404);
  assert.equal(await calendarioDe(cuentaB), null);
  assert.equal((await cambiar(cuentaA, { calendario: 'https://otra.ejemplo.com' }, tokenCliente)).status, 404);
  const l = await leerRespuesta<{ paginas: { cuentaId: string; conCalendario: boolean; calendario: string | null }[] }>(await GET(pedirComo('/api/panel-mcp/captacion', tokenEmpresa)));
  assert.deepEqual(l.cuerpo.paginas.map((p) => [p.conCalendario, p.calendario]).filter(([con]) => con), [[true, 'https://agenda.ejemplo.com/inicio']]);
  assert.equal((await cambiar(cuentaA, { calendario: '' })).status, 200);
  assert.equal(await calendarioDe(cuentaA), null);
});

test('guardarCaptacion no toca una cuenta de otra organización aunque le pasen su id', async () => {
  const tocada = await conIdentidad((db) => guardarCaptacion(db, org, cuentaOtra, 'enlace', 'https://otra.ejemplo.com'));
  assert.equal(tocada, false);
  assert.equal(await enlaceDe(cuentaOtra), null, 'el update no filtra por la organización');
});
