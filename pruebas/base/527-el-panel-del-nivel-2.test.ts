// EL PANEL DEL NIVEL 2 (tanda F4, 2026-12-17). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO
//
//   · «Reintentar» un onboarding que no quedó escrito en GHL: vuelve a escribir los campos con las respuestas
//     guardadas y pone la etiqueta del Research SÓLO si no se había puesto — mutación: etiquetar siempre;
//   · lo que ya quedó escrito, o se intentó hace menos de un minuto, no se reintenta — mutación: sin la toma;
//   · una empresa inactiva no reintenta;
//   · la lista del panel trae el lead, el resultado en GHL y si el Research se disparó, nunca las respuestas;
//   · «¿Está todo listo?» cuenta las grabaciones de Fathom y los onboardings de la cuenta.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { conOrganizacion } from '../../lib/datos/contexto.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { ambitoDeUnCliente } from '../../lib/negocio/ambitoDelCliente.ts';
import { reintentarElOnboarding, ETIQUETA_DEL_RESEARCH } from '../../lib/onboarding/enviar.ts';
import { fathomDeLaEmpresa30, loDeLaCuenta, onboardingsDelPanel } from '../../lib/panelMcp/actividad.ts';

const SLUG = 'mu-527';
const LOCATION = 'loc527AbCdEfGhIjKlMn';
let admin: Client;
let org: string;
let cuenta: string;

async function limpiar(): Promise<void> {
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  for (const tabla of ['onboardings', 'recepciones_de_fathom', 'contactos', 'campos_del_crm', 'carpetas_del_crm']) {
    await admin.query(`delete from negocio.${tabla} where org_id = $1`, [o.id]);
  }
  await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

before(async () => {
  admin = await conectar('admin');
  await limpiar();
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Mu 527', $1, 'America/Lima') returning id`,
    [SLUG],
  );
  assert.ok(o);
  org = o.id;
  const c = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]);
  assert.ok(c);
  cuenta = c.id;
  await admin.query(`update identidad.cuentas set crm = 'ghl', crm_cuenta_id = $2 where id = $1`, [cuenta, LOCATION]);
  await admin.query(
    `insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id) values ($1, $2, 'activa', $3)`,
    [org, cifrar('pit-527'), LOCATION],
  );
  await admin.query(`insert into negocio.carpetas_del_crm (org_id, cuenta_id, carpeta_id, nombre) values ($1, $2, 'carpeta-527', 'P 527')`, [org, cuenta]);
  await admin.query(
    `insert into negocio.campos_del_crm (org_id, cuenta_id, campo_id, nombre, carpeta_id, tipo, posicion, clave)
     values ($1, $2, 'c527rubro', 'brief_rubro', 'carpeta-527', 'SINGLE_OPTIONS', 1, 'contact.brief_rubro')`,
    [org, cuenta],
  );
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

/** Un lead con su onboarding enviado, con lo que pasó en GHL. */
async function onboardingEnviado(nombre: string, enGhl: Record<string, unknown>, hace = '10 minutes'): Promise<string> {
  const l = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre) values ($1, $2, $3, $4) returning id`,
    [org, cuenta, `ghl527-${randomUUID().slice(0, 8)}`, nombre],
  );
  assert.ok(l);
  await admin.query(
    `insert into negocio.onboardings (org_id, cuenta_id, contacto_id, respuestas, ficha_html, enviado_el, en_ghl, en_ghl_el)
     values ($1, $2, $3, $4, '<p>ficha</p>', now() - $6::interval, $5, now() - $6::interval)`,
    [org, cuenta, l.id, JSON.stringify({ brief_rubro: 'Salud y clínicas', empresa: 'Negocio 527' }), JSON.stringify(enGhl), hace],
  );
  return l.id;
}

function escritores(orden: string[]) {
  return {
    escribir: async (_a: unknown, _c: string, cs: { id: string }[]) => {
      orden.push(`campos:${cs.map((c) => c.id).join(',')}`);
      return { tipo: 'datos' as const, datos: { escritos: cs.length } };
    },
    etiquetar: async (_a: unknown, _c: string, e: string[]) => {
      orden.push(`etiqueta:${e.join(',')}`);
      return { tipo: 'datos' as const, datos: { puestas: e.length } };
    },
  };
}

test('reintentar un onboarding sin acceso: escribe los campos y dispara el Research una vez', async () => {
  const vecino = await onboardingEnviado('Vecino 527', { resultado: 'fallo' });
  const lead = await onboardingEnviado('Sin Acceso 527', { resultado: 'sin_acceso', motivo: 'sin_token' });
  const orden: string[] = [];
  const r = await reintentarElOnboarding(org, cuenta, lead, escritores(orden) as never);
  assert.deepEqual(r, { tipo: 'reintentado', ghl: 'escrito' });
  assert.deepEqual(orden, ['campos:c527rubro', `etiqueta:${ETIQUETA_DEL_RESEARCH}`]);
  // Sólo ESE onboarding: el de otro lead de la misma cuenta no se tocó (la toma no se escapa por un `or`).
  const delVecino = await unaFila<{ reciente: boolean }>(
    admin,
    `select en_ghl_el > now() - interval '1 minute' as reciente from negocio.onboardings where contacto_id = $1`,
    [vecino],
  );
  assert.equal(delVecino?.reciente, false, 'reintentar un lead tomó también el onboarding de otro');

  // Ya escrito, y además recién intentado: no hay nada que reintentar.
  const otra: string[] = [];
  assert.deepEqual(await reintentarElOnboarding(org, cuenta, lead, escritores(otra) as never), { tipo: 'nada_que_reintentar' });
  assert.deepEqual(otra, []);
});

test('reintentar lo que falló cuando el Research ya se disparó: sólo los campos', async () => {
  const lead = await onboardingEnviado('Ya Disparado 527', { resultado: 'fallo', etiqueta: 'puesta', campos_fallo: { estado: 422 } });
  const orden: string[] = [];
  const r = await reintentarElOnboarding(org, cuenta, lead, escritores(orden) as never);
  assert.equal(r.tipo === 'reintentado' ? r.ghl : r.tipo, 'escrito');
  assert.deepEqual(orden, ['campos:c527rubro'], 'el reintento volvió a disparar el Research');
});

test('si mientras fallaba alguien puso la etiqueta a mano, el reintento no rehace el Research', async () => {
  const corrida = (lead: string, estado: string, hace: string) =>
    admin.query(
      `insert into negocio.corridas_de_agente (org_id, cuenta_id, agente, sujeto_clave, clave_de_idempotencia, entrada_huella, contacto_id, estado, abierta_el, terminada_el, salida)
       values ($1, $2, 'research', 'contacto:' || $3::text, $4, 'h', $3::uuid, $5::text, now() - $6::interval, case when $5::text = 'abierta' then null else now() end, case when $5::text = 'lista' then '{"html":"<p>r</p>"}'::jsonb end)`,
      [org, cuenta, lead, `527:${randomUUID()}`, estado, hace],
    );
  const alReintentar = async (nombre: string, estado: string, hace: string) => {
    const lead = await onboardingEnviado(nombre, { resultado: 'fallo', etiqueta: 'fallo' }, '3 days');
    await corrida(lead, estado, hace);
    const orden: string[] = [];
    assert.equal((await reintentarElOnboarding(org, cuenta, lead, escritores(orden) as never)).tipo, 'reintentado');
    return orden.some((x) => x.startsWith('etiqueta'));
  };
  assert.equal(await alReintentar('Hecho a mano 527', 'lista', '2 days'), false, 'se rehízo el Research y la Estrategia');
  assert.equal(await alReintentar('En curso 527', 'abierta', '10 minutes'), false);
  // El de antes de este envío no cuenta, ni uno que falló: a ése le falta su Research.
  assert.equal(await alReintentar('De antes 527', 'lista', '5 days'), true);
  assert.equal(await alReintentar('Falló 527', 'fallida', '2 days'), true);
});

test('si lo que falló fue un reenvío, el reintento también vacía lo borrado', async () => {
  const lead = await onboardingEnviado('Reenvio 527', { resultado: 'fallo', etiqueta: 'puesta', vaciar_pendiente: true });
  await admin.query(
    `insert into negocio.campos_del_crm (org_id, cuenta_id, campo_id, nombre, carpeta_id, tipo, posicion, clave)
     values ($1, $2, 'c527obst', 'brief_obstaculo', 'carpeta-527', 'LARGE_TEXT', 2, 'contact.brief_obstaculo')
     on conflict do nothing`,
    [org, cuenta],
  );
  let escritos: { id: string; valor: unknown }[] = [];
  const r = await reintentarElOnboarding(org, cuenta, lead, {
    escribir: async (_a: unknown, _c: string, cs: { id: string; valor: unknown }[]) => {
      escritos = cs;
      return { tipo: 'datos' as const, datos: { escritos: cs.length } };
    },
    etiquetar: async () => assert.fail('volvió a disparar el Research'),
  } as never);
  assert.equal(r.tipo === 'reintentado' ? r.ghl : r.tipo, 'escrito');
  assert.equal(escritos.find((c) => c.id === 'c527obst')?.valor, '', 'el reintento de un reenvío no vació lo borrado');
});

test('lo intentado hace menos de un minuto no se reintenta (un doble clic no son dos escrituras)', async () => {
  const lead = await onboardingEnviado('Recien 527', { resultado: 'fallo' }, '5 seconds');
  const orden: string[] = [];
  assert.deepEqual(await reintentarElOnboarding(org, cuenta, lead, escritores(orden) as never), { tipo: 'nada_que_reintentar' });
  assert.deepEqual(orden, []);
});

test('lo que ya quedó escrito no se reintenta, aunque haya pasado el minuto', async () => {
  const lead = await onboardingEnviado('Escrito 527', { resultado: 'escrito', etiqueta: 'puesta' });
  const orden: string[] = [];
  assert.deepEqual(await reintentarElOnboarding(org, cuenta, lead, escritores(orden) as never), { tipo: 'nada_que_reintentar' });
  assert.deepEqual(orden, []);
});

test('una empresa inactiva no reintenta', async () => {
  const lead = await onboardingEnviado('Inactiva 527', { resultado: 'fallo' });
  await admin.query(`update identidad.organizaciones set activa = false where id = $1`, [org]);
  try {
    const orden: string[] = [];
    assert.deepEqual(await reintentarElOnboarding(org, cuenta, lead, escritores(orden) as never), { tipo: 'no_existe' });
    assert.deepEqual(orden, []);
  } finally {
    await admin.query(`update identidad.organizaciones set activa = true where id = $1`, [org]);
  }
});

test('la lista del panel y los conteos de «¿Está todo listo?»', async () => {
  const lead = await onboardingEnviado('Para La Lista 527', { resultado: 'sin_acceso', motivo: 'sin_token' });
  await admin.query(
    `insert into negocio.recepciones_de_fathom (org_id, cuenta_id, recording_id, estado, recibido_el)
     values ($1, $2, $3, 'guardada', now() - interval '2 days'), ($1, $2, $4, 'no_es_venta', now() - interval '1 day')`,
    [org, cuenta, 527_000_000_001 + Math.floor(Math.random() * 1000) * 10, 527_000_000_002 + Math.floor(Math.random() * 1000) * 10],
  );
  const ambito = ambitoDeUnCliente(org, cuenta);
  const lista = await conOrganizacion(ambito, onboardingsDelPanel);
  const fila = lista.find((o) => o.contactoId === lead);
  assert.ok(fila, 'el onboarding no está en la lista');
  assert.equal(fila.lead, 'Para La Lista 527');
  assert.equal(fila.resultado, 'sin_acceso');
  assert.equal(fila.motivo, 'sin_token');
  assert.equal(fila.researchDisparado, false);
  assert.ok(!('respuestas' in fila), 'la lista lleva las respuestas del comprador');

  const lo = await conOrganizacion(ambito, () => loDeLaCuenta(cuenta));
  assert.equal(lo.fathom30, 2);
  assert.equal(lo.fathomGuardadas30, 1);
  // El Fathom es de la empresa: también se cuenta entero, con la organización a la vista (sus llamadas quedan en la
  // cuenta de cada lead; el foco en un cliente lo recortaría).
  const deLaEmpresa = await fathomDeLaEmpresa30(org);
  assert.equal(deLaEmpresa.llegaron, 2);
  assert.equal(deLaEmpresa.guardadas, 1);
  assert.ok(lo.onboardingsEnviados >= 1);
  assert.ok(lo.onboardingsSinGhl >= 1);
});
