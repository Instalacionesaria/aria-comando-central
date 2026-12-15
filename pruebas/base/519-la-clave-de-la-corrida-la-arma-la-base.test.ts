// LA CLAVE DE LA CORRIDA LA ARMA LA BASE (la migración 137). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (prueba de los agentes del ARIA MCP, 2026-12-15)
//
// El disparo «Appointment booked» de GHL no trae el id de la cita, y el Sales Assistant del ARIA MCP se detenía porque
// su clave lo pedía. Desde la 137 la clave es opcional en agentes.abrir_corrida y, si no viene, la arma la base:
//
//   1 · el Sales Assistant en un disparo: una por cita, con la fecha de la cita de los inputs; el mismo disparo otra
//       vez es «reutilizada»; si la cita cambia de fecha, corrida nueva — mutación: armarla sin la fecha de la cita;
//   2 · sin cita en los inputs todavía, la del día de Lima;
//   3 · los demás agentes en un disparo: la del día, igual a la que ya mandaban el Research y el Estratega;
//   4 · en el chat, una nueva cada vez — mutación: armar la del chat con el día;
//   5 · la clave que manda el agente se usa tal cual (los agentes de hoy no cambian), y por nombre (como llama el MCP)
//       se puede omitir;
//   6 · sin clave ni contacto, rechazo.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';

let admin: Client;
let aria: { org: string; cuenta: string };
const LOC = 'loc-519';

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

async function comoAdmin<T>(hacer: () => Promise<T>): Promise<T> {
  await admin.query('reset role');
  try {
    return await hacer();
  } finally {
    await admin.query('set local role mcp_simulado');
  }
}

/** Abre sin clave, por nombre, como llama el ARIA MCP. */
const abrirSinClave = (agente: string, ghl: string, identificadoPor = 'workflow') =>
  j(`select agentes.abrir_corrida(p_agente => $1, p_location_id => $2, p_ghl_contact_id => $3,
       p_disparador => $4, p_identificado_por => $5) as r`,
    [agente, LOC, ghl, identificadoPor === 'workflow' ? 'workflow' : 'chat', identificadoPor]);

const unLead = (marca: string): Promise<{ ghl: string; id: string }> => comoAdmin(async () => {
  const ghl = `ghl-519-${marca}-${randomUUID().slice(0, 8)}`;
  const c = await unaFila<{ id: string }>(admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, fuente) values ($1, $2, $3, $4, 'meta') returning id`,
    [aria.org, aria.cuenta, ghl, `Lead ${marca}`]);
  return { ghl, id: c!.id };
});

/** La cita del lead en los inputs, como la deja el webhook de la cita (con algo del setter para que haya ficha). */
const conCita = (contacto: string, citaEl: string) => comoAdmin(() => admin.query(
  `insert into negocio.inputs_de_los_agentes (org_id, cuenta_id, contacto_id, setter_tipo_de_negocio, cita_el)
   values ($1, $2, $3, 'Agencia (prueba)', $4)
   on conflict (org_id, cuenta_id, contacto_id) do update set cita_el = excluded.cita_el`,
  [aria.org, aria.cuenta, contacto, citaEl]));

const hoyEnLima = async () =>
  (await unaFila<{ d: string }>(admin, `select to_char(now() at time zone 'America/Lima', 'YYYY-MM-DD') as d`))!.d;

const clave = (corrida: string) => comoAdmin(async () =>
  (await unaFila<{ c: string }>(admin, `select clave_de_idempotencia as c from negocio.corridas_de_agente where id = $1`, [corrida]))!.c);

test('1 · el Sales Assistant en un disparo: una por cita, con la fecha de la cita; la misma cita es «reutilizada»', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('a');
    await conCita(a.id, '2026-12-17T19:00:00Z');
    const r1 = await abrirSinClave('sales_assistant', a.ghl);
    assert.equal(r1.ok, true, JSON.stringify(r1));
    assert.equal(r1.reutilizada, false);
    const esperada = `sales_assistant:${a.ghl}:cita:2026-12-17T19:00Z`;
    assert.equal(r1.clave_de_idempotencia, esperada);
    assert.equal(await clave(r1.corrida_id), esperada, 'la corrida no guardó la clave que armó la base');

    // GHL dispara otra vez la misma cita: la misma corrida.
    const r2 = await abrirSinClave('sales_assistant', a.ghl);
    assert.deepEqual([r2.reutilizada, r2.corrida_id, r2.clave_de_idempotencia], [true, r1.corrida_id, esperada]);

    // La cita se reagenda: la fecha cambia y sale corrida nueva.
    await conCita(a.id, '2026-12-18T15:30:00Z');
    const r3 = await abrirSinClave('sales_assistant', a.ghl);
    assert.equal(r3.reutilizada, false);
    assert.notEqual(r3.corrida_id, r1.corrida_id);
    assert.equal(r3.clave_de_idempotencia, `sales_assistant:${a.ghl}:cita:2026-12-18T15:30Z`);
  });
});

test('2 · el Sales Assistant sin cita en los inputs todavía: la del día de Lima', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('b');
    const r = await abrirSinClave('sales_assistant', a.ghl);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.clave_de_idempotencia, `sales_assistant:${a.ghl}:${await hoyEnLima()}`);
  });
});

test('3 · los demás agentes en un disparo: la del día, igual a la que ya mandaban', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('c');
    await conCita(a.id, '2026-12-17T19:00:00Z');
    const hoy = await hoyEnLima();
    for (const agente of ['research', 'estratega', 'brief', 'sales_coach']) {
      const r = await abrirSinClave(agente, a.ghl);
      assert.equal(r.ok, true, `${agente}: ${JSON.stringify(r)}`);
      assert.equal(r.clave_de_idempotencia, `${agente}:${a.ghl}:${hoy}`, `${agente} no usó la del día`);
    }
    // La misma que mandaba el Research a mano: el mismo disparo es «reutilizada» venga o no la clave.
    const conLaSuya = await j(`select agentes.abrir_corrida('research', $1, $2, $3) as r`,
      [LOC, a.ghl, `research:${a.ghl}:${hoy}`]);
    assert.equal(conLaSuya.reutilizada, true, 'la clave del día no es la que mandaba el Research');
  });
});

test('4 · en el chat, una corrida nueva cada vez', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('d');
    await conCita(a.id, '2026-12-17T19:00:00Z');
    const r1 = await abrirSinClave('sales_assistant', a.ghl, 'correo');
    const r2 = await abrirSinClave('sales_assistant', a.ghl, 'persona');
    for (const r of [r1, r2]) {
      assert.equal(r.reutilizada, false, JSON.stringify(r));
      assert.match(r.clave_de_idempotencia, new RegExp(`^sales_assistant:${a.ghl}:chat:\\d{4}-\\d{2}-\\d{2}T`));
    }
    assert.notEqual(r1.corrida_id, r2.corrida_id, 'el chat reutilizó la corrida anterior');
  });
});

test('5 · la clave que manda el agente se usa tal cual', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('e');
    await conCita(a.id, '2026-12-17T19:00:00Z');
    const suya = `sales_assistant:${a.ghl}:id-de-la-cita-de-ghl`;
    const r = await j(`select agentes.abrir_corrida('sales_assistant', $1, $2, $3) as r`, [LOC, a.ghl, suya]);
    assert.equal(r.clave_de_idempotencia, suya);
    assert.equal(await clave(r.corrida_id), suya);
    // Una clave en blanco cuenta como si no viniera.
    const b = await j(`select agentes.abrir_corrida('sales_assistant', $1, $2, '  ') as r`, [LOC, a.ghl]);
    assert.equal(b.clave_de_idempotencia, `sales_assistant:${a.ghl}:cita:2026-12-17T19:00Z`);
  });
});

test('6 · sin clave ni contacto, rechazo', async () => {
  await enUnEnsayo(async () => {
    await admin.query('savepoint s');
    try {
      await admin.query(`select agentes.abrir_corrida(p_agente => 'sales_assistant', p_location_id => $1, p_ghl_contact_id => null)`, [LOC]);
      assert.fail('debió rechazar');
    } catch (e) {
      const err = e as { code?: string; message?: string };
      assert.equal(err.code, '22023', err.message);
      assert.match(err.message ?? '', /falta la clave de idempotencia o el contacto/);
    } finally {
      await admin.query('rollback to savepoint s');
    }
  });
});
