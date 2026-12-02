// LAS HERRAMIENTAS DEL ARIA MCP, COMO INQUILINO. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (Paso 1, 2026-12-02)
//
// El ARIA MCP corre cada herramienta como `app_inquilino` con el ámbito de la cuenta de la conexión (`lib/mcp/`). Hasta
// acá sólo estaba probado el camino del Supabase MCP (`postgres` saltando la RLS) y, como inquilino, guardar y leer
// (la 504, caso 4b). Esto cierra el resto, entrando por `ejecutarHerramienta`, que es lo que llama el servidor:
//
//   · la empresa abre una corrida, guarda el cuadrante y lo consulta — mutación: el ámbito sin la cuenta;
//   · el cliente final hace lo mismo con el ámbito estrecho (sin la organización entera) — mutación: `limitado` que
//     abra con `todaLaOrganizacion: true`;
//   · otra organización no lee ni abre nada de ésta, aunque tenga el id de la corrida o del contacto — mutación: el
//     ámbito con la organización del token equivocada;
//   · la location la pone el servidor: un agente que la manda es rechazado — mutación: aceptar argumentos extra;
//   · una herramienta que no está en la lista no existe, y la de la principal no la ve otra organización.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { ejecutarHerramienta } from '../../lib/mcp/ejecutar.ts';
import { herramientasDe } from '../../lib/mcp/herramientas.ts';
import type { InquilinoDelMcp } from '../../lib/mcp/inquilino.ts';
import { unResearchCompleto } from '../apoyo/research.ts';

const SLUGS = ['gamma-514', 'delta-514'];
const GHL = 'contacto-514';

let admin: Client;
let empresa: InquilinoDelMcp;
let clienteFinal: InquilinoDelMcp;
let otra: InquilinoDelMcp;

async function limpiar(): Promise<void> {
  for (const slug of SLUGS) {
    const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
    if (!o) continue;
    for (const t of ['respuestas_de_los_agentes', 'eventos', 'acciones_externas', 'fuentes_publicas', 'corridas_de_agente', 'contactos']) {
      await admin.query(`delete from negocio.${t} where org_id = $1`, [o.id]);
    }
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}

/** Una organización con una cuenta conectada a una subcuenta de GoHighLevel, un lead y una persona. */
async function montar(slug: string, location: string, limitado: boolean): Promise<InquilinoDelMcp & { personaLimitada: string }> {
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`,
    [slug],
  );
  assert.ok(o);
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug, zona_horaria, crm, crm_cuenta_id)
     values ($1, 'Cliente', $2, 'America/Lima', 'ghl', $3) returning id`,
    [o.id, `${slug}-c`, location],
  );
  assert.ok(c);
  await admin.query(
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email, alta_en_el_crm)
     values ($1, $2, $3, 'Lead 514', 'lead-514@ejemplo.test', now() - interval '1 day')`,
    [o.id, c.id, GHL],
  );
  const u = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, 'Persona 514', $2) returning id`,
    [o.id, limitado],
  );
  assert.ok(u);
  return {
    conexionId: '00000000-0000-4000-8000-000000000514',
    usuarioId: u.id,
    orgId: o.id,
    cuentaId: c.id,
    locationId: location,
    limitado,
    esDeLaPrincipal: false,
    personaLimitada: u.id,
  };
}

before(async () => {
  admin = await conectar('admin');
  await limpiar();
  empresa = await montar('gamma-514', 'loc-514-gamma', false);
  clienteFinal = { ...empresa, limitado: true };
  otra = await montar('delta-514', 'loc-514-delta', false);
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

const valor = (r: Awaited<ReturnType<typeof ejecutarHerramienta>>): Record<string, any> => {
  assert.ok(r.ok, `la herramienta falló: ${r.ok ? '' : `${r.codigo} ${r.error}`}`);
  return r.valor as Record<string, any>;
};

test('la empresa abre una corrida del Triage, guarda el cuadrante y lo consulta', async () => {
  const abierta = valor(
    await ejecutarHerramienta('abrir_corrida', { agente: 'triage', ghl_contact_id: GHL, clave_de_idempotencia: 'triage:514:empresa' }, empresa),
  );
  assert.ok(abierta.corrida_id, JSON.stringify(abierta));
  assert.equal(abierta.cuenta_id, empresa.cuentaId);
  const guardado = valor(
    await ejecutarHerramienta('registrar_cuadrante', { corrida_id: abierta.corrida_id, cuadrante: 'valida', razon: 'prueba 514' }, empresa),
  );
  assert.equal(guardado.ok, true, JSON.stringify(guardado));
  const consulta = valor(await ejecutarHerramienta('consultar_cuadrante', { ghl_contact_id: GHL }, empresa));
  assert.equal(consulta.cuadrante, 'valida');
  assert.equal(consulta.razon, 'prueba 514');
  const leida = valor(
    await ejecutarHerramienta('leer_respuesta', { corrida_id: abierta.corrida_id, columna: 'triage_cuadrante_de_clasificacion' }, empresa),
  );
  assert.equal(leida.valor, 'valida');
});

test('el cliente final hace lo mismo con el ámbito estrecho', async () => {
  const abierta = valor(
    await ejecutarHerramienta('abrir_corrida', { agente: 'triage', ghl_contact_id: GHL, clave_de_idempotencia: 'triage:514:cliente' }, clienteFinal),
  );
  assert.ok(abierta.corrida_id, JSON.stringify(abierta));
  const guardado = valor(
    await ejecutarHerramienta('registrar_cuadrante', { corrida_id: abierta.corrida_id, cuadrante: 'prioriza', razon: 'cliente final' }, clienteFinal),
  );
  assert.equal(guardado.ok, true, JSON.stringify(guardado));
  const expediente = valor(await ejecutarHerramienta('expediente', { corrida_id: abierta.corrida_id, secciones: ['identidad'] }, clienteFinal));
  assert.ok(expediente, 'el cliente final no leyó el expediente de su lead');
  const busqueda = valor(await ejecutarHerramienta('buscar_contacto', { correo: 'lead-514@ejemplo.test' }, clienteFinal));
  assert.equal(busqueda.coincidencias, 1, JSON.stringify(busqueda));
});

test('otra organización no lee ni escribe una corrida ajena, ni consulta su lead', async () => {
  const abierta = valor(
    await ejecutarHerramienta('abrir_corrida', { agente: 'triage', ghl_contact_id: GHL, clave_de_idempotencia: 'triage:514:ajena' }, empresa),
  );
  const leer = await ejecutarHerramienta('leer_respuesta', { corrida_id: abierta.corrida_id, columna: 'triage_cuadrante_de_clasificacion' }, otra);
  assert.equal(leer.ok, false, 'otra organización leyó una corrida ajena');
  const escribir = await ejecutarHerramienta('registrar_cuadrante', { corrida_id: abierta.corrida_id, cuadrante: 'descarta', razon: 'ajena' }, otra);
  assert.equal(escribir.ok, false, 'otra organización escribió en una corrida ajena');
  const fallar = await ejecutarHerramienta('fallar_corrida', { corrida_id: abierta.corrida_id, error: 'ajena' }, otra);
  assert.equal(fallar.ok, false, 'otra organización cerró una corrida ajena');
  // Su propio lead con el mismo id de GoHighLevel no tiene cuadrante: no ve el de gamma.
  const consulta = valor(await ejecutarHerramienta('consultar_cuadrante', { ghl_contact_id: GHL }, otra));
  assert.equal(consulta.cuadrante, null, 'otra organización vio el cuadrante de un lead ajeno');
  const estado = await unaFila<{ estado: string }>(admin, `select estado from negocio.corridas_de_agente where id = $1`, [abierta.corrida_id]);
  assert.equal(estado?.estado, 'abierta');
});

test('la location la pone el servidor: un agente que la manda es rechazado', async () => {
  const r = await ejecutarHerramienta(
    'abrir_corrida',
    { agente: 'triage', ghl_contact_id: GHL, clave_de_idempotencia: 'triage:514:loc', location_id: 'loc-514-delta' },
    empresa,
  );
  assert.equal(r.ok, false);
  assert.match(r.ok ? '' : r.error, /no recibe: location_id/);
  const b = await ejecutarHerramienta('buscar_contacto', { correo: 'x@ejemplo.test', p_location_id: 'otra' }, empresa);
  assert.equal(b.ok, false);
});

test('fuera de la lista no hay herramientas, y la de la principal no la ve otra organización', async () => {
  for (const nombre of ['registrar_llamada', 'ver_corrida', 'cancelar_corrida', '_escribir_respuesta', 'pg_sleep']) {
    const r = await ejecutarHerramienta(nombre, {}, empresa);
    assert.equal(r.ok, false, `${nombre} se pudo llamar`);
  }
  assert.ok(!herramientasDe(empresa).some((h) => h.nombre === 'leer_ficha_de_cliente_2'));
  assert.ok(herramientasDe({ esDeLaPrincipal: true }).some((h) => h.nombre === 'leer_ficha_de_cliente_2'));
  const r = await ejecutarHerramienta('leer_ficha_de_cliente_2', { corrida_id: '00000000-0000-4000-8000-000000000000' }, empresa);
  assert.equal(r.ok, false);
});

test('un argumento mal formado vuelve como error de la herramienta, sin tocar la base', async () => {
  const r = await ejecutarHerramienta('leer_respuesta', { corrida_id: "'; drop table x; --", columna: 'x' }, empresa);
  assert.equal(r.ok, false);
  assert.match(r.ok ? '' : r.error, /uuid/);
});

test('el Research guarda en tandas por la herramienta, con la lista de secciones que espera la base', async () => {
  // La forma de `secciones` es una LISTA de {id, html}: con un objeto la base lo rechazaba, y por el ARIA MCP el
  // Research y el Estratega no podían guardar nada.
  const abierta = valor(
    await ejecutarHerramienta('abrir_corrida', { agente: 'research', ghl_contact_id: GHL, clave_de_idempotencia: 'research:514' }, empresa),
  );
  const todas = unResearchCompleto('<p>RESUMEN-514</p>');
  const tanda1 = valor(
    await ejecutarHerramienta('guardar_secciones', { corrida_id: abierta.corrida_id, secciones: todas.slice(0, 4), terminar: false }, empresa),
  );
  assert.equal(tanda1.ok, true, JSON.stringify(tanda1));
  assert.equal(tanda1.terminado, false);
  const final = valor(
    await ejecutarHerramienta('guardar_secciones', { corrida_id: abierta.corrida_id, secciones: todas.slice(4), terminar: true }, empresa),
  );
  assert.equal(final.ok, true, JSON.stringify(final));
  assert.equal(final.terminado, true);
  const leidas = valor(await ejecutarHerramienta('leer_secciones', { corrida_id: abierta.corrida_id, columna: 'research_market_research' }, empresa));
  assert.ok(JSON.stringify(leidas).includes('RESUMEN-514'), JSON.stringify(leidas).slice(0, 300));
  // Un objeto en lugar de la lista no llega a la base: lo rechaza la herramienta con el porqué.
  const mal = await ejecutarHerramienta('guardar_secciones', { corrida_id: abierta.corrida_id, secciones: { resumen: '<p>x</p>' } }, empresa);
  assert.equal(mal.ok, false);
  assert.match(mal.ok ? '' : mal.error, /lista de objetos/);
});

