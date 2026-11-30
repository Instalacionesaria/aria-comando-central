// EL AGENDAMIENTO DEL LEAD (la migración 127). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (pedido del usuario del 2026-11-30)
//
// Antes de la ficha 1, el Sales Assistant revisa la cita del lead en el calendario de GHL y la registra con
// agentes.registrar_agendamiento: el estado (agendado, reagendado, cancelado o sin_cita) y la fecha, en dos columnas de
// respuestas_de_los_agentes antes de la ficha. Con cancelado o sin cita no hay ficha.
//
//   1 · el catálogo y la tabla: las dos columnas van entre el cuadrante y la ficha 1 (catálogo, vista), el MCP y el
//       inquilino las actualizan, y el estado sólo admite los cuatro valores;
//   2 · agendado: escribe el estado y la fecha con su procedencia (la cita y el calendario de GHL), la corrida sigue
//       abierta y la ficha se guarda en la misma corrida — mutación: guardar_respuesta sin pedir la cita;
//   3 · la ficha sin cita, o con la cita de OTRA corrida, se rechaza — mutación: aceptar la cita de cualquier corrida;
//   4 · cancelado y sin_cita cierran la corrida sin ficha (sin_cita, sin fecha) — mutación: no cerrar;
//   5 · reagendado: «agendado» con otra fecha que la que había pasa a reagendado, con la fecha anterior; la misma fecha
//       sigue agendado — mutación: sin la regla del reagendado;
//   6 · lo que no se puede registrar: estado inválido, agendado sin fecha, sin_cita con fecha, otro agente; y el
//       «siguiente» del Sales Assistant empieza por la cita.
//   7 · cada columna deja su evento: estado, fecha y ficha 1 en la misma corrida — mutación: el evento sin la columna
//       como sufijo (sólo quedaba el primero);
//   8 · un reintento en la misma corrida conserva el reagendado y la fecha anterior; cancelado sin fecha conserva la
//       de la cita cancelada (y la nueva cita con otra fecha es reagendado) — mutaciones: comparar contra la columna en
//       el reintento, y borrar la fecha con un cancelado sin fecha;
//   9 · la fecha va con su zona; los ids de hasta 200; una corrida reemplazada no registra; sin lead en la base, no.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, filas, unaFila } from '../apoyo/conexiones.ts';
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

const abrir = (agente: string, ghl: string) =>
  j(`select agentes.abrir_corrida($1, $2, $3, $4) as r`, [agente, LOC, ghl, `${agente}:${ghl}:${randomUUID()}`]);
const cita = (corrida: string, estado: string, fecha: string | null, citaId: string | null = 'cita-511', cal: string | null = 'pZqT3g9LSvGmLxcGSCMs') =>
  j(`select agentes.registrar_agendamiento($1, $2, $3, $4, $5) as r`, [corrida, estado, fecha, citaId, cal]);
const guardar = (corrida: string, html: string) => j(`select agentes.guardar_respuesta($1, $2) as r`, [corrida, html]);

async function unLead(marca: string): Promise<{ ghl: string; id: string }> {
  const ghl = `ghl-511-${marca}-${randomUUID().slice(0, 8)}`;
  await admin.query('reset role');
  const c = await unaFila<{ id: string }>(admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, fuente) values ($1, $2, $3, $4, 'meta') returning id`,
    [aria.org, aria.cuenta, ghl, `Lead ${marca}`]);
  await admin.query('set local role mcp_simulado');
  return { ghl, id: c!.id };
}

async function fila(contacto: string): Promise<Record<string, any> | undefined> {
  await admin.query('reset role');
  const f = await unaFila<Record<string, any>>(admin, `select * from negocio.respuestas_de_los_agentes where contacto_id = $1`, [contacto]);
  await admin.query('set local role mcp_simulado');
  return f;
}

async function estado(corrida: string): Promise<string> {
  await admin.query('reset role');
  const f = await unaFila<{ estado: string }>(admin, `select estado from negocio.corridas_de_agente where id = $1`, [corrida]);
  await admin.query('set local role mcp_simulado');
  return f!.estado;
}

const iso = (d: Date | string) => new Date(d).toISOString();

test('1 · las dos columnas van entre el cuadrante y la ficha 1, se actualizan y el estado sólo tiene cuatro valores', async () => {
  const cat = await filas<{ clave: string; orden: number; tipo: string }>(admin,
    `select clave, orden, tipo from catalogo.salidas_de_los_agentes order by orden`);
  assert.deepEqual(cat.slice(0, 4).map((c) => [c.clave, c.orden, c.tipo]), [
    ['triage_cuadrante_de_clasificacion', 1, 'cuadrante'],
    ['sales_assistant_estado_del_agendamiento', 2, 'dato'],
    ['sales_assistant_fecha_del_agendamiento', 3, 'dato'],
    ['sales_assistant_ficha_de_lead_1', 4, 'html'],
  ]);
  const vista = (await filas<{ c: string }>(admin, `select column_name as c from information_schema.columns
    where table_schema = 'negocio' and table_name = 'respuestas_por_lead' order by ordinal_position`)).map((x) => x.c);
  const i = vista.indexOf('triage_cuadrante_de_clasificacion');
  assert.deepEqual(vista.slice(i, i + 4), ['triage_cuadrante_de_clasificacion', 'sales_assistant_estado_del_agendamiento',
    'sales_assistant_fecha_del_agendamiento', 'sales_assistant_ficha_de_lead_1'], 'la vista no las pone antes de la ficha');
  for (const rol of ['agente_mcp', 'app_inquilino']) {
    for (const col of ['sales_assistant_estado_del_agendamiento', 'sales_assistant_fecha_del_agendamiento']) {
      const p = await unaFila<{ p: boolean }>(admin, `select has_column_privilege($1, 'negocio.respuestas_de_los_agentes', $2, 'UPDATE') as p`, [rol, col]);
      assert.equal(p!.p, true, `${rol} no actualiza ${col}`);
    }
  }
  await enUnEnsayo(async () => {
    const a = await unLead('check');
    const c = await abrir('sales_assistant', a.ghl);
    assert.equal((await cita(c.corrida_id, 'agendado', '2026-12-03T15:30:00-05:00')).ok, true);
    await admin.query('reset role');
    assert.match(await fallaCon('23514', `update negocio.respuestas_de_los_agentes set sales_assistant_estado_del_agendamiento = 'confirmada'
      where contacto_id = $1`, [a.id]), /respuestas_el_estado_del_agendamiento/);
    await admin.query('set local role mcp_simulado');
  });
});

test('2 · agendado: el estado y la fecha con su procedencia, la corrida sigue y la ficha se guarda', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('a');
    const c = await abrir('sales_assistant', a.ghl);
    const r = await cita(c.corrida_id, 'Agendado', '2026-12-03T15:30:00-05:00', 'cita-a', 'wh97tJkszqbhW9aTy6IL');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual([r.estado, r.sigue, iso(r.fecha)], ['agendado', true, '2026-12-03T20:30:00.000Z']);
    assert.match(r.siguiente, /guardar_respuesta/);
    assert.equal(await estado(c.corrida_id), 'abierta', 'agendado cerró la corrida');
    let f = await fila(a.id);
    assert.equal(f!.sales_assistant_estado_del_agendamiento, 'agendado');
    assert.equal(iso(f!.sales_assistant_fecha_del_agendamiento), '2026-12-03T20:30:00.000Z');
    const p = f!.procedencia.sales_assistant_estado_del_agendamiento;
    assert.deepEqual([p.corrida_id, p.ghl_cita_id, p.ghl_calendario_id, p.version], [c.corrida_id, 'cita-a', 'wh97tJkszqbhW9aTy6IL', 1]);
    assert.equal(f!.procedencia.sales_assistant_fecha_del_agendamiento.corrida_id, c.corrida_id);
    const g = await guardar(c.corrida_id, '<p>la ficha</p>');
    assert.equal(g.ok, true, JSON.stringify(g));
    f = await fila(a.id);
    assert.match(f!.sales_assistant_ficha_de_lead_1, /la ficha/);
    assert.equal(await estado(c.corrida_id), 'lista');
  });
});

test('3 · la ficha sin cita, o con la cita de otra corrida, se rechaza', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('b');
    const sin = await abrir('sales_assistant', a.ghl);
    const r = await guardar(sin.corrida_id, '<p>sin cita</p>');
    assert.equal(r.ok, false);
    assert.match(JSON.stringify(r.errores), /antes de la ficha, registra la cita del lead en esta misma corrida/);
    assert.equal((await fila(a.id)), undefined, 'un rechazo dejó una fila');
    // La cita de una corrida anterior no sirve para la nueva (otra revisión del calendario).
    const c1 = await abrir('sales_assistant', a.ghl);
    assert.equal((await cita(c1.corrida_id, 'agendado', '2026-12-03T15:30:00Z')).ok, true);
    assert.equal((await guardar(c1.corrida_id, '<p>v1</p>')).ok, true);
    const c2 = await abrir('sales_assistant', a.ghl);
    const r2 = await guardar(c2.corrida_id, '<p>v2 sin revisar la cita</p>');
    assert.equal(r2.ok, false, 'aceptó la cita de otra corrida');
    assert.doesNotMatch((await fila(a.id))!.sales_assistant_ficha_de_lead_1, /v2/);
  });
});

test('4 · cancelado y sin_cita cierran la corrida sin ficha', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('c');
    const c = await abrir('sales_assistant', a.ghl);
    const r = await cita(c.corrida_id, 'cancelado', '2026-11-30T15:30:00-05:00');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual([r.estado, r.sigue], ['cancelado', false]);
    assert.match(r.siguiente, /no hay ficha/);
    assert.equal(await estado(c.corrida_id), 'lista', 'cancelado no cerró la corrida');
    const f = await fila(a.id);
    assert.equal(f!.sales_assistant_estado_del_agendamiento, 'cancelado');
    assert.equal(iso(f!.sales_assistant_fecha_del_agendamiento), '2026-11-30T20:30:00.000Z', 'cancelado no guardó la fecha de la cita');
    assert.equal(f!.sales_assistant_ficha_de_lead_1, null);
    assert.match(await fallaCon('55000', `select agentes.guardar_respuesta($1, '<p>x</p>')`, [c.corrida_id]), /ya no recibe salidas/);

    const b = await unLead('d');
    const s = await abrir('sales_assistant', b.ghl);
    const rs = await cita(s.corrida_id, 'sin cita', null, null, null);
    assert.equal(rs.ok, true, JSON.stringify(rs));
    assert.deepEqual([rs.estado, rs.sigue, rs.fecha], ['sin_cita', false, null]);
    const fb = await fila(b.id);
    assert.deepEqual([fb!.sales_assistant_estado_del_agendamiento, fb!.sales_assistant_fecha_del_agendamiento], ['sin_cita', null]);
    assert.equal(await estado(s.corrida_id), 'lista');
  });
});

test('5 · reagendado: la fecha cambió; con la misma fecha sigue agendado', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('e');
    const c1 = await abrir('sales_assistant', a.ghl);
    assert.equal((await cita(c1.corrida_id, 'agendado', '2026-12-03T15:30:00Z')).estado, 'agendado');
    assert.equal((await guardar(c1.corrida_id, '<p>v1</p>')).ok, true);
    // La misma fecha: agendado.
    const c2 = await abrir('sales_assistant', a.ghl);
    assert.equal((await cita(c2.corrida_id, 'agendado', '2026-12-03T15:30:00Z')).estado, 'agendado');
    assert.equal((await guardar(c2.corrida_id, '<p>v2</p>')).ok, true);
    // Otra fecha: reagendado, con la anterior en la procedencia; y la ficha se guarda.
    const c3 = await abrir('sales_assistant', a.ghl);
    const r = await cita(c3.corrida_id, 'agendado', '2026-12-05T10:00:00Z');
    assert.deepEqual([r.estado, r.sigue], ['reagendado', true]);
    const f = await fila(a.id);
    assert.equal(f!.sales_assistant_estado_del_agendamiento, 'reagendado');
    assert.equal(iso(f!.procedencia.sales_assistant_estado_del_agendamiento.fecha_anterior), '2026-12-03T15:30:00.000Z');
    assert.equal(f!.procedencia.sales_assistant_estado_del_agendamiento.version, 3);
    assert.equal((await guardar(c3.corrida_id, '<p>v3 con la nueva fecha</p>')).ok, true);
  });
});

test('6 · lo que no se registra, y el «siguiente» del Sales Assistant empieza por la cita', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('f');
    const malos: [string, string | null, RegExp][] = [
      ['confirmada', '2026-12-03T15:30:00Z', /no es agendado, reagendado, cancelado ni sin_cita/],
      ['agendado', null, /con una cita agendada va su fecha y hora/],
      ['sin_cita', '2026-12-03T15:30:00Z', /sin cita no lleva fecha/],
    ];
    for (const [e, fch, error] of malos) {
      const c = await abrir('sales_assistant', a.ghl);
      const r = await cita(c.corrida_id, e, fch);
      assert.equal(r.ok, false, `debió rechazar ${e}`);
      assert.match(JSON.stringify(r.errores), error);
    }
    assert.equal(await fila(a.id), undefined, 'un rechazo dejó una fila');
    const t = await abrir('triage', a.ghl);
    const rt = await cita(t.corrida_id, 'agendado', '2026-12-03T15:30:00Z');
    assert.equal(rt.ok, false);
    assert.match(JSON.stringify(rt.errores), /sólo el Sales Assistant/);

    const s = await abrir('sales_assistant', a.ghl);
    assert.match(s.siguiente, new RegExp(`^busca la cita del lead en el calendario de GHL y regístrala con agentes\\.registrar_agendamiento\\('${s.corrida_id}'`));
    assert.match(s.siguiente, /guardar_respuesta/);
  });
});

test('7 · cada columna deja su evento: el estado, la fecha y la ficha 1 de la misma corrida', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('ev');
    const c = await abrir('sales_assistant', a.ghl);
    assert.equal((await cita(c.corrida_id, 'agendado', '2026-12-03T15:30:00-05:00')).ok, true);
    assert.equal((await guardar(c.corrida_id, '<p>la ficha</p>')).ok, true);
    const ev = await filas<{ columna: string }>(admin,
      `select datos ->> 'columna' as columna from negocio.eventos
        where contacto_id = $1 and tipo = 'respuesta_de_agente_guardada' and datos ->> 'corrida_id' = $2 order by 1`,
      [a.id, c.corrida_id]);
    assert.deepEqual(ev.map((e) => e.columna), ['sales_assistant_estado_del_agendamiento', 'sales_assistant_fecha_del_agendamiento',
      'sales_assistant_ficha_de_lead_1'], 'se perdió el evento de alguna columna');
  });
});

test('8 · el reintento conserva el reagendado; cancelado sin fecha conserva la de la cita cancelada', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('re');
    const c1 = await abrir('sales_assistant', a.ghl);
    assert.equal((await cita(c1.corrida_id, 'agendado', '2026-12-03T15:30:00Z')).ok, true);
    assert.equal((await guardar(c1.corrida_id, '<p>v1</p>')).ok, true);
    // Corrida nueva con otra fecha, dos veces (un reintento del MCP): las dos son reagendado, con la fecha de antes.
    const c2 = await abrir('sales_assistant', a.ghl);
    assert.equal((await cita(c2.corrida_id, 'agendado', '2026-12-05T10:00:00Z')).estado, 'reagendado');
    const otra = await cita(c2.corrida_id, 'agendado', '2026-12-05T10:00:00Z');
    assert.equal(otra.estado, 'reagendado', 'el reintento volvió a agendado');
    let f = await fila(a.id);
    assert.equal(iso(f!.procedencia.sales_assistant_estado_del_agendamiento.fecha_anterior), '2026-12-03T15:30:00.000Z',
      'el reintento perdió la fecha anterior');

    // Cancelado sin fecha: la fecha de la cita cancelada queda.
    const b = await unLead('ca');
    const k1 = await abrir('sales_assistant', b.ghl);
    assert.equal((await cita(k1.corrida_id, 'agendado', '2026-12-03T15:30:00Z')).ok, true);
    assert.equal((await guardar(k1.corrida_id, '<p>v1</p>')).ok, true);
    const k2 = await abrir('sales_assistant', b.ghl);
    assert.equal((await cita(k2.corrida_id, 'cancelado', null)).estado, 'cancelado');
    f = await fila(b.id);
    assert.equal(iso(f!.sales_assistant_fecha_del_agendamiento), '2026-12-03T15:30:00.000Z', 'cancelado sin fecha borró la fecha');
    // Vuelve a agendar con otra fecha: reagendado.
    const k3 = await abrir('sales_assistant', b.ghl);
    assert.equal((await cita(k3.corrida_id, 'agendado', '2026-12-09T15:00:00Z')).estado, 'reagendado');
  });
});

test('9 · la fecha con su zona, los ids de hasta 200, la corrida reemplazada y el lead que no está', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('z');
    const malos: [string, string, string, RegExp][] = [
      ['2026-12-03T15:30:00', 'cita-511', 'cal', /va con su zona/],
      ['mañana a las 3', 'cita-511', 'cal', /va con su zona/],
      ['2026-13-45T15:30:00Z', 'cita-511', 'cal', /no es una fecha y hora/],
      ['2026-12-03T15:30:00Z', 'x'.repeat(201), 'cal', /hasta 200 caracteres/],
      ['2026-12-03T15:30:00Z', 'cita-511', 'x'.repeat(201), /hasta 200 caracteres/],
    ];
    for (const [fch, cid, cal, error] of malos) {
      const c = await abrir('sales_assistant', a.ghl);
      const r = await cita(c.corrida_id, 'agendado', fch, cid, cal);
      assert.equal(r.ok, false, `debió rechazar ${fch} / ${cid.slice(0, 10)} / ${cal.slice(0, 10)}`);
      assert.match(JSON.stringify(r.errores), error);
    }
    assert.equal(await fila(a.id), undefined, 'un rechazo dejó una fila');

    // Una corrida reemplazada ya no registra, y no toca la cita de la nueva.
    const c1 = await abrir('sales_assistant', a.ghl);
    const c2 = await abrir('sales_assistant', a.ghl);
    assert.equal(await estado(c1.corrida_id), 'reemplazada');
    assert.equal((await cita(c2.corrida_id, 'agendado', '2026-12-03T15:30:00Z')).ok, true);
    assert.match(await fallaCon('55000', `select agentes.registrar_agendamiento($1, 'agendado', '2026-12-09T10:00:00Z')`, [c1.corrida_id]),
      /ya no recibe salidas/);
    const f = await fila(a.id);
    assert.equal(iso(f!.sales_assistant_fecha_del_agendamiento), '2026-12-03T15:30:00.000Z');
    assert.equal(f!.procedencia.sales_assistant_estado_del_agendamiento.corrida_id, c2.corrida_id);

    // Sin lead en la base: rechazo, sin fila.
    const ghl = `ghl-511-nuevo-${randomUUID().slice(0, 8)}`;
    const s0 = await abrir('sales_assistant', ghl);
    const r0 = await cita(s0.corrida_id, 'agendado', '2026-12-03T15:30:00Z');
    assert.equal(r0.ok, false);
    assert.match(JSON.stringify(r0.errores), /todavía no está en la base/);
  });
});
