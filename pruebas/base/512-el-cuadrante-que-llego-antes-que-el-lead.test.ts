// EL CUADRANTE QUE LLEGÓ ANTES QUE EL LEAD (la migración 128; desde la 132, sin el Triage). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (pedido del usuario del 2026-12-01; reunión del 2026-12-03)
//
// La 128 copiaba a la columna del Triage el cuadrante que el agente había escrito en el CRM antes de que el lead llegara
// a la base. Desde la 132 el Triage está retirado: el cuadrante lo pone un workflow de GHL en el contacto y llega CON el
// lead (contactos.cuadrante → negocio.inputs_de_los_agentes). La recuperación (agentes._recuperar_el_cuadrante) se borró;
// el disparador que vincula lo del agente sigue colgando corridas, evidencia y acciones del lead que llega.
//
//   1 · el lead que llega después: su corrida pendiente, su evidencia y su acción quedan vinculadas; la corrida no
//       cambia de estado y no aparece la columna del Triage — mutación: el disparador sin vincular;
//   2 · una corrida vieja del Triage, fallida con el cuadrante en el CRM: se vincula, pero ya no se recupera (la columna
//       sigue vacía y la corrida, fallida);
//   3 · sólo lo de ese lead y lo pendiente: la corrida de otro lead no se toca;
//   4 · el Triage está retirado: no se abre, la recuperación no existe y el disparador no la nombra;
//   5 · el cuadrante llega con el lead: va a los inputs, no a la columna del Triage;
//   6 · por el camino de la app (app_inquilino con su cuenta), igual.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';

let admin: Client;
let aria: { org: string; cuenta: string };
const LOC = 'loc-512';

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

async function enUnEnsayo(fn: () => Promise<void>): Promise<void> {
  await admin.query('begin');
  try {
    await admin.query(`do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'mcp_simulado') then
        create role mcp_simulado nologin nosuperuser bypassrls;
      end if; end $$`);
    await admin.query('grant agente_mcp, pg_read_all_data to mcp_simulado');
    await admin.query(`update identidad.cuentas set crm_cuenta_id = $2 where id = $1`, [aria.cuenta, LOC]);
    await admin.query('set local role mcp_simulado');
    await fn();
  } finally {
    await admin.query('rollback');
  }
}

async function j(sql: string, params: unknown[] = []): Promise<Record<string, any>> {
  const r = await admin.query<{ r: Record<string, any> }>(sql, params);
  return r.rows[0]!.r;
}

/** Una corrida del Sales Assistant abierta cuando el lead todavía no está: deja evidencia, escribe el cuadrante en el
 *  CRM y (si se pide) falla. Con `comoTriage`, la corrida se vuelve una del Triage de antes de la 132 (ya no se abren). */
async function sinLead(ghl: string, cerrar: 'fallar' | 'abierta' = 'fallar', comoTriage = false): Promise<string> {
  const a = await j(`select agentes.abrir_corrida('sales_assistant', $1, $2, $3) as r`, [LOC, ghl, `sales_assistant:${ghl}:${randomUUID()}`]);
  assert.equal(a.contacto_id, null);
  assert.deepEqual(a.faltantes, ['contacto_en_la_base']);
  const c = a.corrida_id as string;
  await j(`select agentes.registrar_fuente_publica($1, 'web', $2) as r`, [c, `Su web (${ghl})`]);
  await j(`select agentes.registrar_accion_externa($1, 'campo_del_crm', 'contact.cuadrante_de_clasificacion', '{"valor":"Descarta","razon":"no califica"}'::jsonb) as r`, [c]);
  if (comoTriage) {
    await admin.query('reset role');
    await admin.query(`update negocio.corridas_de_agente set agente = 'triage' where id = $1`, [c]);
    await admin.query('set local role mcp_simulado');
  }
  if (cerrar === 'fallar') {
    await j(`select agentes.fallar_corrida($1, 'contacto_no_encontrado: el campo del CRM se escribió; el lead todavía no llegó a la base') as r`, [c]);
  }
  return c;
}

/** El lead llega a la base (como la sincronización), con el rol de pruebas. */
async function llega(ghl: string, cuadrante: string | null = null): Promise<string> {
  await admin.query('reset role');
  const c = await unaFila<{ id: string }>(admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, fuente, cuadrante)
     values ($1, $2, $3, 'Lead 512', 'meta', $4) returning id`,
    [aria.org, aria.cuenta, ghl, cuadrante]);
  await admin.query('set local role mcp_simulado');
  return c!.id;
}

/** A quién quedó colgada la corrida, su evidencia y su acción. */
async function vinculos(corrida: string): Promise<{ corrida: string | null; fuente: string | null; accion: string | null }> {
  await admin.query('reset role');
  const f = await unaFila<{ corrida: string | null; fuente: string | null; accion: string | null }>(admin,
    `select (select contacto_id from negocio.corridas_de_agente where id = $1)::text as corrida,
            (select contacto_id from negocio.fuentes_publicas where corrida_id = $1)::text as fuente,
            (select contacto_id from negocio.acciones_externas where corrida_id = $1)::text as accion`, [corrida]);
  await admin.query('set local role mcp_simulado');
  return f!;
}

/** La columna histórica del Triage y el cuadrante de los inputs del lead. */
async function cuadrantes(contacto: string): Promise<{ triage: string | null; fila: boolean; inputs: string | null }> {
  await admin.query('reset role');
  const f = await unaFila<{ triage: string | null; fila: boolean; inputs: string | null }>(admin,
    `select (select triage_cuadrante_de_clasificacion from negocio.respuestas_de_los_agentes where contacto_id = $1) as triage,
            exists (select 1 from negocio.respuestas_de_los_agentes where contacto_id = $1) as fila,
            (select cuadrante_de_clasificacion from negocio.inputs_de_los_agentes where contacto_id = $1) as inputs`, [contacto]);
  await admin.query('set local role mcp_simulado');
  return f!;
}

async function corrida(id: string): Promise<{ estado: string; salida: Record<string, any> | null }> {
  await admin.query('reset role');
  const f = await unaFila<{ estado: string; salida: Record<string, any> | null }>(admin,
    `select estado, salida from negocio.corridas_de_agente where id = $1`, [id]);
  await admin.query('set local role mcp_simulado');
  return f!;
}

const ghl = (m: string) => `ghl-512-${m}-${randomUUID().slice(0, 8)}`;

test('1 · el lead que llega después: su corrida, su evidencia y su acción quedan vinculadas, sin tocar el estado ni la columna del Triage', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('uno');
    const fallida = await sinLead(g);
    const abierta = await sinLead(g, 'abierta');
    assert.deepEqual(await vinculos(fallida), { corrida: null, fuente: null, accion: null });
    const k = await llega(g);
    assert.deepEqual(await vinculos(fallida), { corrida: k, fuente: k, accion: k }, 'no vinculó lo de la corrida fallida');
    assert.deepEqual(await vinculos(abierta), { corrida: k, fuente: k, accion: k }, 'no vinculó lo de la corrida abierta');
    assert.equal((await corrida(fallida)).estado, 'fallida');
    assert.equal((await corrida(abierta)).estado, 'abierta');
    const q = await cuadrantes(k);
    assert.equal(q.fila, false, 'al llegar el lead apareció una fila en respuestas_de_los_agentes');
    assert.equal(q.triage, null);
  });
});

test('2 · una corrida vieja del Triage, fallida con el cuadrante en el CRM: se vincula, pero ya no se recupera', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('triage');
    const c = await sinLead(g, 'fallar', true);
    const k = await llega(g);
    assert.deepEqual(await vinculos(c), { corrida: k, fuente: k, accion: k });
    const q = await cuadrantes(k);
    assert.equal(q.triage, null, 'la columna del Triage se escribió al llegar el lead');
    assert.equal(q.inputs, null, 'el cuadrante de la acción del agente no es el del CRM');
    const v = await corrida(c);
    assert.equal(v.estado, 'fallida');
    assert.equal(v.salida?.recuperado_al_llegar_el_lead, undefined);
  });
});

test('3 · sólo lo de ese lead: la corrida de otro lead no se vincula', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('mio');
    const otro = ghl('otro');
    const mia = await sinLead(g);
    const ajena = await sinLead(otro);
    const k = await llega(g);
    assert.deepEqual(await vinculos(mia), { corrida: k, fuente: k, accion: k });
    assert.deepEqual(await vinculos(ajena), { corrida: null, fuente: null, accion: null }, 'se vinculó lo de otro lead');
  });
});

test('4 · el Triage está retirado: no se abre, la recuperación no existe y el disparador no la nombra', async () => {
  await enUnEnsayo(async () => {
    await admin.query('savepoint triage');
    await assert.rejects(
      admin.query(`select agentes.abrir_corrida('triage', $1, $2, $3)`, [LOC, ghl('retirado'), `triage:${randomUUID()}`]),
      (e: { code?: string }) => e.code === '22023');
    await admin.query('rollback to savepoint triage');
    const f = await unaFila<{ recuperar: string | null; fuente: string }>(admin,
      `select to_regprocedure('agentes._recuperar_el_cuadrante(uuid, uuid, uuid)')::text as recuperar,
              pg_get_functiondef('negocio.vincular_lo_del_agente()'::regprocedure) as fuente`);
    assert.equal(f!.recuperar, null, 'agentes._recuperar_el_cuadrante sigue en la base');
    assert.doesNotMatch(f!.fuente, /_recuperar_el_cuadrante/);
    assert.match(f!.fuente, /fuentes_publicas/);
    assert.match(f!.fuente, /acciones_externas/);
  });
});

test('5 · el cuadrante llega con el lead: va a los inputs, no a la columna del Triage', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('conlead');
    const c = await sinLead(g);
    const k = await llega(g, 'financia');
    const q = await cuadrantes(k);
    assert.equal(q.inputs, 'financia', 'el cuadrante del lead no llegó a los inputs');
    assert.equal(q.triage, null);
    assert.equal(q.fila, false);
    assert.deepEqual(await vinculos(c), { corrida: k, fuente: k, accion: k });
    assert.equal((await corrida(c)).estado, 'fallida');
  });
});

test('6 · por el camino de la app: el lead que inserta app_inquilino con su cuenta también vincula y llena los inputs', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('inquilino');
    const c = await sinLead(g);
    await admin.query('reset role');
    await admin.query('set local role app_inquilino');
    await admin.query(`select set_config('app.org_id', $1, true), set_config('app.cuentas', $2, true),
                              set_config('app.toda_la_organizacion', 'si', true)`, [aria.org, aria.cuenta]);
    const k = await unaFila<{ id: string }>(admin,
      `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, fuente, cuadrante)
       values ($1, $2, $3, 'Lead 512', 'meta', 'valida') returning id`,
      [aria.org, aria.cuenta, g]);
    await admin.query(`select set_config('app.org_id', '', true), set_config('app.cuentas', '', true),
                              set_config('app.toda_la_organizacion', '', true)`);
    await admin.query('reset role');
    await admin.query('set local role mcp_simulado');
    assert.deepEqual(await vinculos(c), { corrida: k!.id, fuente: k!.id, accion: k!.id }, 'por el camino del inquilino no vinculó');
    const q = await cuadrantes(k!.id);
    assert.equal(q.inputs, 'valida');
    assert.equal(q.triage, null);
  });
});
