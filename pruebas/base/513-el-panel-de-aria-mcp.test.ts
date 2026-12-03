// EL PANEL DE ARIA MCP, POR SUS RUTAS. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (F0, 2026-12-01)
//
// El panel `/mcp` es el único frente de la aplicación. Lo leen la empresa y el cliente final, entrando por las rutas
// con su sesión:
//
//   · el cliente final ve la integración de GoHighLevel de SU cuenta y de ninguna otra — mutación: la ruta con todas
//     las cuentas de la organización en vez de las de la sesión;
//   · nunca viaja la vista previa del token, ni para la empresa — mutación: devolver `crm` entero;
//   · el cliente final no edita; la empresa sí — mutación: `puedeEditar: true` fijo;
//   · los agentes son los del catálogo con salida, en el orden del flujo — mutación: sin el `exists` a las salidas;
//   · sin la pestaña concedida, el cliente final no entra al panel: el alcance falla CERRADO — mutación: conceder
//     `mcp` siempre en la sesión;
//   · la fase `conceder-mcp` se la da a quien ya tenía pestañas, no a quien tiene cero, y es idempotente — mutación:
//     el `select` sin la tabla de pestañas.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila, filas } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { RAIZ } from '../apoyo/fuente.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { GET as integracion } from '../../app/api/panel-mcp/integracion/route.ts';
import { GET as agentes } from '../../app/api/panel-mcp/agentes/route.ts';

const SLUG = 'gamma-513';

let admin: Client;
let org: string;
let cuentaA: string;
let cuentaB: string;
let cliente: string;
let sinPanel: string;
let sinPestanas: string;
let tokenCliente: string;
let tokenSinPanel: string;
let tokenEmpresa: string;

async function limpiar(): Promise<void> {
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

/** Una persona de gamma con un rol de sistema; si se le pasan cuentas, es un cliente final. */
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

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Gamma 513', $1, 'America/Lima') returning id`,
    [SLUG],
  );
  assert.ok(o);
  org = o.id;
  const a = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]);
  const b = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug, zona_horaria, crm, crm_cuenta_id)
     values ($1, 'B 513', 'b-513', 'America/Lima', 'ghl', 'loc-513-b') returning id`,
    [org],
  );
  assert.ok(a && b);
  cuentaA = a.id;
  cuentaB = b.id;
  cliente = await persona('Cliente final 513', 'usuario', [cuentaB], ['contacts', 'mcp']);
  sinPanel = await persona('Cliente sin panel 513', 'usuario', [cuentaB], ['contacts']);
  sinPestanas = await persona('Sin pestañas 513', 'usuario', [], []);
  const empresa = await persona('Empresa 513', 'administrador', [], []);
  tokenCliente = await sesionDe(cliente);
  tokenSinPanel = await sesionDe(sinPanel);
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

interface Integracion {
  cuentaId: string;
  nombre: string;
  esPorOmision: boolean;
  estado: string;
  texto: string | null;
  subcuenta: string | null;
  avisoDelCrm: boolean;
}

test('el cliente final ve la integración de su cuenta, sin la vista previa del token, y no edita', async () => {
  const r = await leerRespuesta<{ integraciones: Integracion[]; puedeEditar: boolean }>(
    await integracion(pedirComo('/api/panel-mcp/integracion', tokenCliente)),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.puedeEditar, false);
  assert.deepEqual(
    r.cuerpo.integraciones.map((i) => i.cuentaId),
    [cuentaB],
    'el cliente final ve la integración de una cuenta que no es suya',
  );
  const [b] = r.cuerpo.integraciones;
  assert.deepEqual(Object.keys(b!).sort(), ['avisoDelCrm', 'cuentaId', 'esPorOmision', 'estado', 'nombre', 'subcuenta', 'texto']);
  assert.equal(b!.estado, 'ausente');
  assert.equal(b!.subcuenta, 'loc-513-b');
});

test('la empresa ve las dos cuentas, la suya primero, y puede editar; tampoco recibe la vista previa', async () => {
  const r = await leerRespuesta<{ integraciones: Integracion[]; puedeEditar: boolean }>(
    await integracion(pedirComo('/api/panel-mcp/integracion', tokenEmpresa)),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.puedeEditar, true);
  assert.deepEqual(
    r.cuerpo.integraciones.map((i) => [i.cuentaId, i.esPorOmision]),
    [
      [cuentaA, true],
      [cuentaB, false],
    ],
  );
  assert.ok(!JSON.stringify(r.cuerpo).includes('vistaPrevia'), 'viajó la vista previa de un token');
});

test('los agentes del panel son los del catálogo con salida, en el orden del flujo', async () => {
  const r = await leerRespuesta<{ agentes: { clave: string; estado: string }[] }>(
    await agentes(pedirComo('/api/panel-mcp/agentes', tokenCliente)),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  const esperados = await filas<{ clave: string }>(
    admin,
    `select a.clave from catalogo.agentes a
      where a.vigente and exists (select 1 from catalogo.salidas_de_los_agentes s where s.agente = a.clave and s.vigente)
      order by a.orden, a.clave`,
  );
  // 132: el Triage se retiró (no vigente): quedan cinco, del Sales Assistant al Estratega.
  assert.ok(esperados.length >= 5, 'el catálogo no tiene los agentes con salida');
  assert.deepEqual(
    r.cuerpo.agentes.map((x) => x.clave),
    esperados.map((x) => x.clave),
  );
  assert.ok(!r.cuerpo.agentes.some((x) => x.clave === 'funnel_builder'), 'apareció un agente sin salida');
  assert.ok(!r.cuerpo.agentes.some((x) => x.clave === 'triage'), 'apareció el Triage, retirado en la 132');
  assert.ok(r.cuerpo.agentes.every((x) => x.estado === 'falta_conectar'));
});

test('sin la pestaña concedida, el cliente final no entra al panel: el alcance falla cerrado', async () => {
  for (const r of [
    await agentes(pedirComo('/api/panel-mcp/agentes', tokenSinPanel)),
    await integracion(pedirComo('/api/panel-mcp/integracion', tokenSinPanel)),
  ]) {
    const { estado, cuerpo } = await leerRespuesta<{ codigo: string }>(r);
    assert.deepEqual({ estado, codigo: cuerpo.codigo }, { estado: 403, codigo: 'seccion_no_concedida' });
  }
});

test('la fase conceder-mcp da la pestaña a quien ya tenía pestañas, no a quien tiene cero, y es idempotente', async () => {
  const fase = readFileSync(join(RAIZ, 'db/arranque/012_la_pestana_de_aria_mcp.sql'), 'utf8');
  const identidad = await conectar('identidad');
  try {
    await identidad.query(fase);
    await identidad.query(fase);
  } finally {
    await identidad.end();
  }
  const pestanas = async (u: string) =>
    (await filas<{ seccion: string }>(admin, `select seccion from identidad.usuarios_secciones where usuario_id = $1 order by seccion`, [u])).map(
      (f) => f.seccion,
    );
  assert.deepEqual(await pestanas(sinPanel), ['contacts', 'mcp']);
  assert.deepEqual(await pestanas(cliente), ['contacts', 'mcp']);
  assert.deepEqual(await pestanas(sinPestanas), [], 'quien tenía cero pestañas recibió una: el alcance dejó de fallar cerrado');
  const r = await agentes(pedirComo('/api/panel-mcp/agentes', tokenSinPanel));
  assert.equal(r.status, 200, await r.clone().text());
});
