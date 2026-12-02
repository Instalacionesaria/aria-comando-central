// EL CUADRANTE QUE LLEGÓ ANTES QUE EL LEAD (la migración 128). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (pedido del usuario del 2026-12-01)
//
// El Triage califica en menos de un minuto; el lead llega a la base entre 1 y 10 minutos después. El Triage escribe el
// cuadrante en el CRM (y lo deja en acciones_externas), registrar_cuadrante lo rechaza y la corrida falla. Desde la 128,
// cuando el lead llega, el disparador que le vincula las corridas copia ese cuadrante a la columna del Triage.
//
//   1 · el lead que llega después: la columna toma el cuadrante del CRM, con la razón que mandó el agente y la marca
//       recuperado_al_llegar_el_lead; la corrida pasa a lista — mutación: el disparador sin la recuperación;
//   2 · sin razón en la acción, una razón por omisión;
//   3 · de varias corridas, la última FALLIDA: una abierta, una cancelada y la de otro agente no cuentan;
//   4 · un valor que no es un cuadrante no se copia y la corrida sigue fallida;
//   5 · nunca pisa un cuadrante ya guardado;
//   6 · los leads que ya estaban (el relleno): la función sola recupera una corrida fallida ya vinculada;
//   7 · por el camino de la app (app_inquilino con su cuenta), igual;
//   8 · si la recuperación falla, el lead entra igual (la sincronización no se rompe).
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

/** El orden de apertura de las corridas del ensayo: cada una, un segundo después de la anterior. */
let ordenDeApertura = 0;

/** Lo que hace el Triage cuando el lead todavía no está: abre, escribe el CRM, no puede guardar y falla. */
async function triageSinLead(ghl: string, contenido: Record<string, unknown> | null, cerrar: 'fallar' | 'cancelar' | 'abierta' = 'fallar',
  agente = 'triage'): Promise<string> {
  const a = await j(`select agentes.abrir_corrida($1, $2, $3, $4) as r`, [agente, LOC, ghl, `${agente}:${ghl}:${randomUUID()}`]);
  const c = a.corrida_id as string;
  /* Cada corrida con su propia hora de apertura. Todas se abren en la MISMA transacción del ensayo, donde `now()` es
     fijo: con horas iguales, «la última» dependía del orden físico de las filas, y la prueba pasaba o fallaba según la
     base (en la vida real cada corrida es su propia transacción y no empatan). */
  await admin.query('reset role');
  // Hacia atrás de `now()` (con la que se cierran), para no abrir después de terminar; la siguiente, un segundo más tarde.
  ordenDeApertura += 1;
  await admin.query(`update negocio.corridas_de_agente set abierta_el = now() - interval '1 hour' + make_interval(secs => $2) where id = $1`,
    [c, ordenDeApertura]);
  await admin.query('set local role mcp_simulado');
  if (contenido) {
    await j(`select agentes.registrar_accion_externa($1, 'campo_del_crm', 'contact.cuadrante_de_clasificacion', $2::jsonb) as r`,
      [c, JSON.stringify(contenido)]);
  }
  if (agente === 'triage') {
    const r = await j(`select agentes.registrar_cuadrante($1, 'descarta', 'razón') as r`, [c]);
    if (r.ok === false && !String(JSON.stringify(r.errores)).includes('todavía no está en la base')) {
      assert.fail(`registrar_cuadrante no rechazó por el lead: ${JSON.stringify(r)}`);
    }
  }
  if (cerrar === 'fallar') {
    await j(`select agentes.fallar_corrida($1, 'contacto_no_encontrado: el campo del CRM se escribió; el lead todavía no llegó a la base') as r`, [c]);
  } else if (cerrar === 'cancelar') {
    await j(`select agentes.cancelar_corrida($1, 'prueba') as r`, [c]);
  }
  return c;
}

/** El lead llega a la base (como la sincronización), con el rol de pruebas. */
async function llega(ghl: string): Promise<string> {
  await admin.query('reset role');
  const c = await unaFila<{ id: string }>(admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, fuente) values ($1, $2, $3, 'Lead 512', 'meta') returning id`,
    [aria.org, aria.cuenta, ghl]);
  await admin.query('set local role mcp_simulado');
  return c!.id;
}

async function columna(contacto: string): Promise<{ valor: string | null; proc: Record<string, any> | null }> {
  await admin.query('reset role');
  const f = await unaFila<{ valor: string | null; proc: Record<string, any> | null }>(admin,
    `select triage_cuadrante_de_clasificacion as valor, procedencia -> 'triage_cuadrante_de_clasificacion' as proc
       from negocio.respuestas_de_los_agentes where contacto_id = $1`, [contacto]);
  await admin.query('set local role mcp_simulado');
  return f ?? { valor: null, proc: null };
}

async function corrida(id: string): Promise<{ estado: string; salida: Record<string, any> | null }> {
  await admin.query('reset role');
  const f = await unaFila<{ estado: string; salida: Record<string, any> | null }>(admin,
    `select estado, salida from negocio.corridas_de_agente where id = $1`, [id]);
  await admin.query('set local role mcp_simulado');
  return f!;
}

const ghl = (m: string) => `ghl-512-${m}-${randomUUID().slice(0, 8)}`;

test('1 · el lead que llega después recibe el cuadrante que el Triage escribió en el CRM, y la corrida queda lista', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('uno');
    const c = await triageSinLead(g, { valor: 'Descarta', razon: 'Prioridad 7 · no califica' });
    assert.equal((await corrida(c)).estado, 'fallida');
    const k = await llega(g);
    const col = await columna(k);
    assert.equal(col.valor, 'descarta', 'no copió el cuadrante al llegar el lead');
    assert.equal(col.proc?.razon, 'Prioridad 7 · no califica');
    assert.equal(col.proc?.recuperado_al_llegar_el_lead, true);
    assert.equal(col.proc?.corrida_id, c);
    assert.equal(col.proc?.agente, 'triage');
    const v = await corrida(c);
    assert.equal(v.estado, 'lista');
    assert.equal(v.salida?.recuperado_al_llegar_el_lead, true);
    assert.equal(v.salida?.cuadrante, 'descarta');
    assert.match(String(v.salida?.error_original), /^contacto_no_encontrado/);
  });
});

test('2 · sin razón en la acción, queda una razón por omisión', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('sinrazon');
    await triageSinLead(g, { valor: 'Valida' });
    const col = await columna(await llega(g));
    assert.equal(col.valor, 'valida');
    assert.match(String(col.proc?.razon), /antes de que el lead llegara a la base/);
  });
});

test('3 · de varias corridas, la última fallida: una abierta, una cancelada y otro agente no cuentan', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('varias');
    await triageSinLead(g, { valor: 'Valida' });
    const ultimaFallida = await triageSinLead(g, { valor: 'Financia' });
    await triageSinLead(g, { valor: 'Prioriza' }, 'cancelar');
    await triageSinLead(g, { valor: 'Prioriza' }, 'fallar', 'sales_assistant');
    await triageSinLead(g, { valor: 'Prioriza' }, 'abierta');
    const col = await columna(await llega(g));
    assert.equal(col.valor, 'financia', 'no tomó la última corrida fallida del Triage');
    assert.equal(col.proc?.corrida_id, ultimaFallida);
  });
});

test('4 · un valor que no es un cuadrante no se copia y la corrida sigue fallida', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('invalido');
    const c = await triageSinLead(g, { valor: 'Sin calificar' });
    const col = await columna(await llega(g));
    assert.equal(col.valor, null);
    assert.equal((await corrida(c)).estado, 'fallida');
  });
});

test('5 · nunca pisa un cuadrante ya guardado', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('guardado');
    const k = await llega(g);
    const a = await j(`select agentes.abrir_corrida('triage', $1, $2, $3) as r`, [LOC, g, `triage:${g}:bien`]);
    const ok = await j(`select agentes.registrar_cuadrante($1, 'prioriza', 'la buena') as r`, [a.corrida_id]);
    assert.equal(ok.ok, true, JSON.stringify(ok));
    // Una corrida posterior que falló por otra razón, con otro valor en el CRM.
    const b = await j(`select agentes.abrir_corrida('triage', $1, $2, $3) as r`, [LOC, g, `triage:${g}:mala`]);
    await j(`select agentes.registrar_accion_externa($1, 'campo_del_crm', 'contact.cuadrante_de_clasificacion', '{"valor":"Descarta"}'::jsonb) as r`, [b.corrida_id]);
    await j(`select agentes.fallar_corrida($1, 'otra razón') as r`, [b.corrida_id]);
    const r = await j(`select agentes._recuperar_el_cuadrante($1, $2, $3) as r`, [aria.org, aria.cuenta, k]);
    assert.equal(r.recuperado, false);
    const col = await columna(k);
    assert.equal(col.valor, 'prioriza', 'pisó el cuadrante guardado');
    assert.equal((await corrida(b.corrida_id)).estado, 'fallida');
  });
});

test('6 · el relleno: una corrida fallida ya vinculada se recupera con la función sola', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('relleno');
    const k = await llega(g);
    const a = await j(`select agentes.abrir_corrida('triage', $1, $2, $3) as r`, [LOC, g, `triage:${g}:x`]);
    await j(`select agentes.registrar_accion_externa($1, 'campo_del_crm', 'contact.cuadrante_de_clasificacion', '{"valor":"Prioriza","razon":"vieja"}'::jsonb) as r`, [a.corrida_id]);
    await j(`select agentes.fallar_corrida($1, 'contacto_no_encontrado: el campo del CRM se escribió') as r`, [a.corrida_id]);
    assert.equal((await columna(k)).valor, null);
    const r = await j(`select agentes._recuperar_el_cuadrante($1, $2, $3) as r`, [aria.org, aria.cuenta, k]);
    assert.equal(r.recuperado, true, JSON.stringify(r));
    assert.equal((await columna(k)).valor, 'prioriza');
    assert.equal((await corrida(a.corrida_id)).estado, 'lista');
    // Una segunda llamada no hace nada.
    const otra = await j(`select agentes._recuperar_el_cuadrante($1, $2, $3) as r`, [aria.org, aria.cuenta, k]);
    assert.equal(otra.recuperado, false);
  });
});

test('7 · por el camino de la app: el lead que inserta app_inquilino con su cuenta también recupera el cuadrante', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('inquilino');
    await triageSinLead(g, { valor: 'Financia', razon: 'por la app' });
    await admin.query('reset role');
    await admin.query('set local role app_inquilino');
    await admin.query(`select set_config('app.org_id', $1, true), set_config('app.cuentas', $2, true),
                              set_config('app.toda_la_organizacion', 'si', true)`, [aria.org, aria.cuenta]);
    const k = await unaFila<{ id: string }>(admin,
      `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, fuente) values ($1, $2, $3, 'Lead 512', 'meta') returning id`,
      [aria.org, aria.cuenta, g]);
    await admin.query(`select set_config('app.org_id', '', true), set_config('app.cuentas', '', true),
                              set_config('app.toda_la_organizacion', '', true)`);
    await admin.query('reset role');
    await admin.query('set local role mcp_simulado');
    const col = await columna(k!.id);
    assert.equal(col.valor, 'financia', 'por el camino del inquilino no recuperó');
    assert.equal(col.proc?.razon, 'por la app');
  });
});

test('8 · si la recuperación falla, el lead entra igual', async () => {
  await enUnEnsayo(async () => {
    const g = ghl('fallo');
    const c = await triageSinLead(g, { valor: 'Valida' });
    await admin.query('reset role');
    // Rompe la escritura: el inquilino pierde el permiso de la función que escribe la columna.
    await admin.query('revoke execute on function agentes._escribir_respuesta(negocio.corridas_de_agente, text, text, jsonb) from app_inquilino');
    await admin.query('set local role app_inquilino');
    await admin.query(`select set_config('app.org_id', $1, true), set_config('app.cuentas', $2, true),
                              set_config('app.toda_la_organizacion', 'si', true)`, [aria.org, aria.cuenta]);
    const k = await unaFila<{ id: string }>(admin,
      `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, fuente) values ($1, $2, $3, 'Lead 512', 'meta') returning id`,
      [aria.org, aria.cuenta, g]);
    assert.ok(k?.id, 'el lead no entró');
    await admin.query(`select set_config('app.org_id', '', true), set_config('app.cuentas', '', true),
                              set_config('app.toda_la_organizacion', '', true)`);
    await admin.query('reset role');
    await admin.query('set local role mcp_simulado');
    assert.equal((await columna(k!.id)).valor, null);
    assert.equal((await corrida(c)).estado, 'fallida');
  });
});
