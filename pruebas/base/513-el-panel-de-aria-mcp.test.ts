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
//
// 2026-12-15:
//   · el estado de un agente sale de su ÚLTIMA llamada en CADA subcuenta: «activo» si todas salieron bien, «con
//     errores» si alguna falló (antes contaba cualquier llamada y un agente sin instrucciones se veía activo) —
//     mutación: volver al `exists` sin mirar `ok`, ordenar la última llamada al revés, o tomar una sola última de toda
//     la empresa;
//   · las llamadas de hace más de 30 días y las de una conexión revocada no cuentan — mutación: quitar cualquiera de
//     las dos condiciones;
//   · los cascarones del panel (`lib/mcp/cascaron.ts`) son los mismos agentes del catálogo, en el mismo orden —
//     mutación: agregar un agente al catálogo sin su cascarón.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila, filas } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { RAIZ } from '../apoyo/fuente.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { GET as integracion } from '../../app/api/panel-mcp/integracion/route.ts';
import { GET as agentes } from '../../app/api/panel-mcp/agentes/route.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';

const SLUG = 'gamma-513';
const CLIENTE_OAUTH = 'cliente-513-panel';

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
  await admin.query(`delete from identidad.clientes_de_oauth where client_id = $1`, [CLIENTE_OAUTH]);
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

test('el cliente final ve la integración de su cuenta, sin la vista previa del token, y la puede cargar', async () => {
  const r = await leerRespuesta<{ integraciones: Integracion[]; puedeEditar: boolean }>(
    await integracion(pedirComo('/api/panel-mcp/integracion', tokenCliente)),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  // Desde el 2026-12-23 (decisión del usuario) carga la de SU cuenta; la prueba 535 mira qué puede y qué no.
  assert.equal(r.cuerpo.puedeEditar, true);
  assert.deepEqual(
    r.cuerpo.integraciones.map((i) => i.cuentaId),
    [cuentaB],
    'el cliente final ve la integración de una cuenta que no es suya',
  );
  const [b] = r.cuerpo.integraciones;
  assert.deepEqual(Object.keys(b!).sort(), ['avisoDelCrm', 'cuentaId', 'esPorOmision', 'estado', 'nombre', 'puedeEditar', 'subcuenta', 'texto']);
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

test('el estado de un agente sale de su última llamada: activo si salió bien, con errores si falló', async () => {
  await admin.query(
    `insert into identidad.clientes_de_oauth (client_id, nombre, redirect_uris, origen) values ($1, 'Prueba 513', array['https://app.gohighlevel.com/x'], 'manual')`,
    [CLIENTE_OAUTH],
  );
  const deLaEmpresaElUsuario = (await unaFila<{ id: string }>(admin, `select id from identidad.usuarios where org_id = $1 and nombre = 'Empresa 513'`, [org]))!.id;
  const conexion = async (revocada: boolean, cuenta = cuentaB): Promise<string> => {
    const c = await unaFila<{ id: string }>(
      admin,
      `insert into identidad.conexiones_del_mcp (org_id, cuenta_id, usuario_id, client_id, revocada_el)
       values ($1, $2, $3, $4, case when $5 then now() end) returning id`,
      // La de la cuenta A la aprobó alguien con acceso a ella: el cliente final sólo tiene la B, y saldría cortada.
      [org, cuenta, cuenta === cuentaA ? deLaEmpresaElUsuario : cliente, CLIENTE_OAUTH, revocada],
    );
    assert.ok(c);
    // Viva de verdad: con su token. Sin él, la conexión está vencida y el agente, desconectado.
    if (!revocada) {
      await admin.query(
        `insert into identidad.tokens_del_mcp (hash, conexion_id, tipo, familia, vence_el) values ($1, $2, 'refresco', gen_random_uuid(), now() + interval '20 days')`,
        [randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''), c.id],
      );
    }
    return c.id;
  };
  await admin.query(`update identidad.cuentas set crm = 'ghl', crm_cuenta_id = 'loc-513-a' where id = $1 and crm_cuenta_id is null`, [cuentaA]);
  const viva = await conexion(false);
  const revocada = await conexion(true);
  const llamada = (con: string, agente: string, ok: boolean, haceMinutos: number) =>
    admin.query(
      `insert into identidad.llamadas_del_mcp (conexion_id, herramienta, agente, ok, ms, bytes, ocurrio_el)
       values ($1, 'leer_instrucciones', $2, $3, 5, 10, now() - make_interval(mins => $4))`,
      [con, agente, ok, haceMinutos],
    );
  await llamada(viva, 'sales_assistant', true, 60); // bien y después mal: con errores
  await llamada(viva, 'sales_assistant', false, 5);
  await llamada(viva, 'brief', false, 60); // mal y después bien: activo
  await llamada(viva, 'brief', true, 5);
  await llamada(viva, 'sales_coach', true, 5); // sólo bien: activo
  await llamada(viva, 'research', false, 60 * 24 * 40); // mal, pero hace 40 días: no cuenta
  await llamada(revocada, 'estratega', true, 5); // bien, pero por una conexión revocada: no cuenta

  const r = await leerRespuesta<{ agentes: { clave: string; estado: string }[] }>(
    await agentes(pedirComo('/api/panel-mcp/agentes', tokenCliente)),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  const estado = Object.fromEntries(r.cuerpo.agentes.map((a) => [a.clave, a.estado]));
  assert.deepEqual(
    {
      sales_assistant: estado.sales_assistant,
      brief: estado.brief,
      sales_coach: estado.sales_coach,
      research: estado.research,
      estratega: estado.estratega,
    },
    { sales_assistant: 'con_errores', brief: 'activo', sales_coach: 'activo', research: 'sin_actividad', estratega: 'sin_actividad' },
  );

  // Es POR SUBCUENTA. La empresa ve también la cuenta A: ahí la última del Sales Coach falló, aunque en B haya una
  // buena más reciente. Con una sola «última» de toda la empresa, B taparía a A.
  const enA = await conexion(false, cuentaA);
  await llamada(enA, 'sales_coach', false, 30);
  await llamada(viva, 'sales_coach', true, 1);
  const deLaEmpresa = await leerRespuesta<{ agentes: { clave: string; estado: string }[] }>(
    await agentes(pedirComo('/api/panel-mcp/agentes', tokenEmpresa)),
  );
  const delCliente = await leerRespuesta<{ agentes: { clave: string; estado: string }[] }>(
    await agentes(pedirComo('/api/panel-mcp/agentes', tokenCliente)),
  );
  const coach = (r: typeof deLaEmpresa) => r.cuerpo.agentes.find((a) => a.clave === 'sales_coach')?.estado;
  assert.equal(coach(deLaEmpresa), 'con_errores', 'la subcuenta que llamó último tapó a la que falla');
  assert.equal(coach(delCliente), 'activo', 'el cliente final, que sólo ve la cuenta B, vio el error de la A');

  // Cortada o vencida es desconectado, aunque su última llamada anotada haya salido bien — mutación: mirar sólo `revocada_el`.
  const delCoach = async () =>
    coach(await leerRespuesta<{ agentes: { clave: string; estado: string }[] }>(await agentes(pedirComo('/api/panel-mcp/agentes', tokenCliente))));
  await admin.query(`update identidad.tokens_del_mcp set vence_el = now() - interval '1 minute' where conexion_id = $1`, [viva]);
  assert.equal(await delCoach(), 'falta_conectar', 'una conexión vencida sale activa');
  await admin.query(`update identidad.tokens_del_mcp set vence_el = now() + interval '1 day' where conexion_id = $1`, [viva]);
  assert.equal(await delCoach(), 'activo');
  await admin.query(`update identidad.cuentas set estado = 'pausada' where id = $1`, [cuentaB]);
  try {
    assert.equal(await delCoach(), 'falta_conectar', 'una conexión cortada sale activa');
  } finally {
    await admin.query(`update identidad.cuentas set estado = 'activa' where id = $1`, [cuentaB]);
  }
});

test('los cascarones del panel son los agentes del catálogo con salida, en el mismo orden', async () => {
  const esperados = await filas<{ clave: string }>(
    admin,
    `select a.clave from catalogo.agentes a
      where a.vigente and exists (select 1 from catalogo.salidas_de_los_agentes s where s.agente = a.clave and s.vigente)
      order by a.orden, a.clave`,
  );
  assert.deepEqual(
    AGENTES_DEL_CASCARON.map((a) => a.clave),
    esperados.map((x) => x.clave),
    'un agente del catálogo no tiene cascarón en lib/mcp/cascaron.ts, o sobra uno',
  );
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
