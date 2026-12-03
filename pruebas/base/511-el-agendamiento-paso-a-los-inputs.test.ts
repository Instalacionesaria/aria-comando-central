// EL AGENDAMIENTO PASÓ A LOS INPUTS (la migración 132, que deshace la 127). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (reunión del 2026-12-03)
//
// La 127 hacía que el Sales Assistant registrara la cita con agentes.registrar_agendamiento antes de la ficha 1. Desde
// la 132 la cita la escribe el workflow de GHL en el contacto y llega sola a negocio.inputs_de_los_agentes (cita_*); el
// Sales Assistant sólo pide que el lead tenga algo del formulario, del setter o el cuadrante.
//
//   1 · el agendamiento se fue: la función, las dos columnas, su restricción, sus filas del catálogo y de la vista; la
//       ficha 1 va justo después del cuadrante histórico del Triage;
//   2 · con inputs, la ficha 1 se guarda sin registrar ninguna cita, y una corrida nueva también (nada es por corrida);
//       la sección inputs del expediente trae lo del lead y los campos de la cita en null — mutación: volver a pedir
//       la cita en guardar_respuesta;
//   3 · sin inputs, la corrida falla con sin_inputs, no deja fila y ya no recibe salidas; sólo la cita no cuenta —
//       mutaciones: rechazar en vez de fallar, y contar los campos cita_* como inputs;
//   4 · el cuadrante del CRM sí cuenta (por el disparador de contactos); abrir_corrida avisa inputs_del_lead en
//       faltantes y el «siguiente» lee el expediente con la sección inputs, sin registrar_agendamiento;
//   5 · sin lead en la base: rechazo (no fallida), como antes.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, filas, unaFila } from '../apoyo/conexiones.ts';
import { conInputs, INPUT_DE_PRUEBA } from '../apoyo/inputs.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';

let admin: Client;
let aria: { org: string; cuenta: string };
const LOC = 'loc-511';

before(async () => {
  admin = await conectar('admin');
  const a = await unaFila<{ org: string; cuenta: string }>(admin,
    `select o.id as org, c.id as cuenta from identidad.organizaciones o
       join identidad.cuentas c on c.org_id = o.id and c.es_por_omision where o.es_principal`);
  assert.ok(a, 'falta el sembrado');
  aria = a;
});

after(async () => {
  await cerrarTodo();
  await cerrarClientes();
});

async function enUnEnsayo(comoElMcp: () => Promise<void>): Promise<void> {
  await admin.query('begin');
  try {
    await admin.query(`do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'mcp_simulado') then
        create role mcp_simulado nologin nosuperuser bypassrls;
      end if; end $$`);
    await admin.query('grant agente_mcp, pg_read_all_data to mcp_simulado');
    await admin.query(`update identidad.cuentas set crm_cuenta_id = $2 where id = $1`, [aria.cuenta, LOC]);
    await admin.query('set local role mcp_simulado');
    await comoElMcp();
  } finally {
    await admin.query('rollback');
  }
}

async function j(sql: string, params: unknown[] = []): Promise<Record<string, any>> {
  const r = await admin.query<{ r: Record<string, any> }>(sql, params);
  return r.rows[0]!.r;
}

async function fallaCon(codigo: string, sql: string, params: unknown[] = []): Promise<string> {
  await admin.query('savepoint s');
  try {
    await admin.query(sql, params);
    assert.fail(`debió fallar con ${codigo}: ${sql}`);
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.message?.startsWith('debió fallar')) throw e;
    assert.equal(err.code, codigo, err.message);
    return err.message ?? '';
  } finally {
    await admin.query('rollback to savepoint s');
  }
}

/** Lo que el MCP no puede hacer (escribir contactos o inputs, leer como dueño): sin el rol del MCP, y vuelve a él. */
async function comoAdmin<T>(hacer: () => Promise<T>): Promise<T> {
  await admin.query('reset role');
  try {
    return await hacer();
  } finally {
    await admin.query('set local role mcp_simulado');
  }
}

const abrir = (agente: string, ghl: string) =>
  j(`select agentes.abrir_corrida($1, $2, $3, $4) as r`, [agente, LOC, ghl, `${agente}:${ghl}:${randomUUID()}`]);
const guardar = (corrida: string, html: string) => j(`select agentes.guardar_respuesta($1, $2) as r`, [corrida, html]);

const unLead = (marca: string): Promise<{ ghl: string; id: string }> => comoAdmin(async () => {
  const ghl = `ghl-511-${marca}-${randomUUID().slice(0, 8)}`;
  const c = await unaFila<{ id: string }>(admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, fuente) values ($1, $2, $3, $4, 'meta') returning id`,
    [aria.org, aria.cuenta, ghl, `Lead ${marca}`]);
  return { ghl, id: c!.id };
});

const fila = (contacto: string) => comoAdmin(() =>
  unaFila<Record<string, any>>(admin, `select * from negocio.respuestas_de_los_agentes where contacto_id = $1`, [contacto]));

const corrida = (id: string) => comoAdmin(async () =>
  (await unaFila<{ estado: string; ultimo_error: string | null }>(admin,
    `select estado, ultimo_error from negocio.corridas_de_agente where id = $1`, [id]))!);

const COLUMNAS_DE_LA_127 = ['sales_assistant_estado_del_agendamiento', 'sales_assistant_fecha_del_agendamiento'];

test('1 · el agendamiento se fue: la función, las columnas, su restricción, el catálogo y la vista', async () => {
  const fn = await filas<{ firma: string }>(admin,
    `select p.oid::regprocedure::text as firma from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'agentes' and p.proname = 'registrar_agendamiento'`);
  assert.deepEqual(fn, [], 'agentes.registrar_agendamiento sigue en la base');

  const cols = await filas<{ c: string }>(admin, `select column_name as c from information_schema.columns
    where table_schema = 'negocio' and table_name = 'respuestas_de_los_agentes' and column_name = any ($1)`, [COLUMNAS_DE_LA_127]);
  assert.deepEqual(cols, [], 'quedaron columnas del agendamiento en respuestas_de_los_agentes');
  const chk = await filas<{ conname: string }>(admin,
    `select conname from pg_constraint where conname = 'respuestas_el_estado_del_agendamiento'`);
  assert.deepEqual(chk, [], 'quedó la restricción del estado del agendamiento');

  const cat = await filas<{ clave: string }>(admin,
    `select clave from catalogo.salidas_de_los_agentes where clave = any ($1)`, [COLUMNAS_DE_LA_127]);
  assert.deepEqual(cat, [], 'quedaron las salidas del agendamiento en el catálogo');

  const vista = (await filas<{ c: string }>(admin, `select column_name as c from information_schema.columns
    where table_schema = 'negocio' and table_name = 'respuestas_por_lead' order by ordinal_position`)).map((x) => x.c);
  for (const col of COLUMNAS_DE_LA_127) assert.ok(!vista.includes(col), `la vista todavía tiene ${col}`);
  // 134: tampoco está la columna del Triage; la ficha 1 va justo después de quién es el lead.
  assert.ok(!vista.includes('triage_cuadrante_de_clasificacion'), 'la vista todavía tiene la columna del Triage');
  const i = vista.indexOf('email');
  assert.deepEqual(vista.slice(i, i + 2), ['email', 'sales_assistant_ficha_de_lead_1'],
    'la ficha 1 no va justo después de quién es el lead');
});

test('2 · con inputs, la ficha 1 se guarda sin registrar la cita, también en una corrida nueva', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('a');
    const c1 = await abrir('sales_assistant', a.ghl);
    await comoAdmin(() => conInputs(admin, c1.corrida_id));
    const g1 = await guardar(c1.corrida_id, '<p>la ficha v1</p>');
    assert.equal(g1.ok, true, JSON.stringify(g1));
    assert.equal(g1.columna, 'sales_assistant_ficha_de_lead_1');
    assert.equal((await corrida(c1.corrida_id)).estado, 'lista');
    assert.match((await fila(a.id))!.sales_assistant_ficha_de_lead_1, /la ficha v1/);

    // Nada es por corrida: los inputs son del lead, así que una corrida nueva guarda sin hacer nada antes.
    const c2 = await abrir('sales_assistant', a.ghl);
    assert.ok(!(c2.faltantes as string[]).includes('inputs_del_lead'), JSON.stringify(c2.faltantes));
    const g2 = await guardar(c2.corrida_id, '<p>la ficha v2</p>');
    assert.equal(g2.ok, true, JSON.stringify(g2));
    assert.equal(g2.version, 2);
    assert.match((await fila(a.id))!.sales_assistant_ficha_de_lead_1, /la ficha v2/);

    // Lo que lee el Sales Assistant: la sección inputs, con lo del lead y la cita en null (se ve qué falta).
    const ex = await j(`select agentes.expediente($1, '{inputs}') as r`, [c2.corrida_id]);
    assert.equal(ex.inputs.setter_tipo_de_negocio, INPUT_DE_PRUEBA);
    assert.ok('cita_fecha_de_reunion' in ex.inputs && ex.inputs.cita_fecha_de_reunion === null, JSON.stringify(ex.inputs));
    assert.ok('cita_el' in ex.inputs && ex.inputs.cita_el === null);
    for (const k of ['org_id', 'cuenta_id', 'contacto_id']) assert.ok(!(k in ex.inputs), `la sección inputs trae ${k}`);
  });
});

test('3 · sin inputs, la corrida falla con sin_inputs y no deja ficha; sólo la cita no cuenta', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('b');
    const c = await abrir('sales_assistant', a.ghl);
    const r = await guardar(c.corrida_id, '<p>sin inputs</p>');
    assert.deepEqual([r.ok, r.estado, r.corrida_id], [false, 'fallida', c.corrida_id], JSON.stringify(r));
    assert.match(JSON.stringify(r.errores), /sin_inputs: /);
    const k = await corrida(c.corrida_id);
    assert.equal(k.estado, 'fallida', 'sin inputs la corrida quedó abierta (un rechazo, no una falla)');
    assert.match(k.ultimo_error ?? '', /^sin_inputs: /);
    assert.equal(await fila(a.id), undefined, 'una corrida sin inputs dejó una fila');
    assert.match(await fallaCon('55000', `select agentes.guardar_respuesta($1, '<p>x</p>')`, [c.corrida_id]), /ya no recibe salidas/);

    // La cita sola (la escribe el workflow de la cita) no es un input para la ficha.
    const b = await unLead('c');
    await comoAdmin(() => admin.query(
      `insert into negocio.inputs_de_los_agentes (org_id, cuenta_id, contacto_id, cita_fecha_de_reunion, cita_el)
       values ($1, $2, $3, 'miércoles, 9 de septiembre de 2026 15:00', '2026-09-09T20:00:00Z')`, [aria.org, aria.cuenta, b.id]));
    const s = await abrir('sales_assistant', b.ghl);
    assert.ok((s.faltantes as string[]).includes('inputs_del_lead'), 'la cita sola contó como input al abrir');
    const rs = await guardar(s.corrida_id, '<p>sólo la cita</p>');
    assert.deepEqual([rs.ok, rs.estado], [false, 'fallida'], 'la cita sola contó como input al guardar');
    assert.equal(await fila(b.id), undefined);
  });
});

test('4 · el cuadrante del CRM cuenta; faltantes avisa inputs_del_lead y el «siguiente» lee la sección inputs', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('d');
    const s0 = await abrir('sales_assistant', a.ghl);
    assert.ok((s0.faltantes as string[]).includes('inputs_del_lead'), JSON.stringify(s0.faltantes));
    assert.match(s0.siguiente, new RegExp(`^select agentes\\.expediente\\('${s0.corrida_id}', '\\{identidad,inputs,formulario,atribucion,conversacion,llamadas,evidencia_publica\\}'\\)`));
    assert.match(s0.siguiente, /inputs_del_lead/);
    assert.match(s0.siguiente, /guardar_respuesta/);
    assert.doesNotMatch(s0.siguiente, /agendamiento/);

    // El workflow calificador pone el cuadrante en el contacto: el disparador lo pasa a los inputs y alcanza.
    await comoAdmin(() => admin.query(`update negocio.contactos set cuadrante = 'valida' where id = $1`, [a.id]));
    const i = await comoAdmin(() => unaFila<{ cuadrante_de_clasificacion: string | null }>(admin,
      `select cuadrante_de_clasificacion from negocio.inputs_de_los_agentes where contacto_id = $1`, [a.id]));
    assert.equal(i?.cuadrante_de_clasificacion, 'valida', 'el cuadrante del contacto no llegó a los inputs');
    const s1 = await abrir('sales_assistant', a.ghl);
    assert.ok(!(s1.faltantes as string[]).includes('inputs_del_lead'), JSON.stringify(s1.faltantes));
    const g = await guardar(s1.corrida_id, '<p>con el cuadrante</p>');
    assert.equal(g.ok, true, JSON.stringify(g));
  });
});

test('5 · sin lead en la base: rechazo, no falla, y sin fila', async () => {
  await enUnEnsayo(async () => {
    const ghl = `ghl-511-nuevo-${randomUUID().slice(0, 8)}`;
    const s = await abrir('sales_assistant', ghl);
    assert.ok((s.faltantes as string[]).includes('contacto_en_la_base'));
    assert.ok(!(s.faltantes as string[]).includes('inputs_del_lead'), 'sin lead no se puede saber si faltan inputs');
    const r = await guardar(s.corrida_id, '<p>x</p>');
    assert.equal(r.ok, false);
    assert.match(JSON.stringify(r.errores), /todavía no está en la base/);
    assert.equal((await corrida(s.corrida_id)).estado, 'abierta', 'sin lead la corrida se dio por fallida');
  });
});
