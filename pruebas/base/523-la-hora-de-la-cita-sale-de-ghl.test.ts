// LA HORA DE LA CITA SALE DEL CALENDARIO DE GHL (140). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (tanda E del nivel 2, 2026-12-16)
//
// Decisión del usuario: la hora de la cita es la que marca el calendario de GoHighLevel, y la ficha la muestra en la
// zona de la subcuenta (y la del lead al lado, si eligió otra). Antes salía del texto del workflow, leído siempre en
// hora de Lima.
//
//   · con una cita de GHL, `cita_el` es la suya y no la del texto — mutación: el texto primero;
//   · sin cita de GHL, el texto se lee en la zona de la CUENTA (México: las 14:00 son las 20:00 UTC), no en Lima —
//     mutación: volver a fijar Lima;
//   · `cita_zona` es la de la cuenta y `cita_zona_del_lead` la que eligió el lead;
//   · la cita que llega DESPUÉS de los inputs los actualiza (el disparador), y una cancelada no cuenta;
//   · el aviso: `citaDelAviso` lee `calendar.appointmentId` y una zona con forma IANA; `guardarLaCitaDelAviso` guarda la
//     cita leída en GHL con su zona del lead, y no cuelga en un lead la cita de otro contacto;
//   · antes de abrir una corrida, el MCP trae de GHL al lead que todavía no está en la base (`asegurarElContacto`), y
//     no llama a GHL si ya está — mutación: no mirar si ya estaba.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, filas, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { ambitoDeUnCliente } from '../../lib/negocio/ambitoDelCliente.ts';
import { citaDelAviso, guardarLaCitaDelAviso } from '../../lib/negocio/citas.ts';
import type { CitaDeGhl } from '../../lib/ghl/calendarios.ts';
import { asegurarElContacto } from '../../lib/mcp/asegurarElContacto.ts';
import { datos } from '../../lib/datos/contexto.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';

type Lugar = { org: string; cuenta: string };

const SLUG = 'iota-523';
let admin: Client;
let lugar: Lugar;
let CATALOGO = new Map<string, string>();

const iso = (d: Date | string | null | undefined) => (d === null || d === undefined ? null : new Date(d).toISOString());

async function limpiar(): Promise<void> {
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  for (const tabla of ['citas', 'inputs_de_los_agentes', 'contactos', 'campos_del_crm', 'carpetas_del_crm']) {
    await admin.query(`delete from negocio.${tabla} where org_id = $1`, [o.id]);
  }
  await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

before(async () => {
  admin = await conectar('admin');
  await limpiar();
  const cat = await filas<{ columna: string; clave_del_crm: string }>(admin, `select columna, clave_del_crm from catalogo.campos_de_los_inputs`);
  CATALOGO = new Map(cat.map((c) => [c.columna, c.clave_del_crm]));
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Iota 523', $1, 'America/Mexico_City') returning id`,
    [SLUG],
  );
  assert.ok(o);
  const c = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [o.id]);
  assert.ok(c);
  await admin.query(`update identidad.cuentas set zona_horaria = 'America/Mexico_City', crm = 'ghl', crm_cuenta_id = 'loc523AbCdEfGhIjKl' where id = $1`, [c.id]);
  lugar = { org: o.id, cuenta: c.id };
  await admin.query(
    `insert into negocio.carpetas_del_crm (org_id, cuenta_id, carpeta_id, nombre) values ($1, $2, 'carpeta-523', 'Prueba 523') on conflict do nothing`,
    [lugar.org, lugar.cuenta],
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

/** El id de GHL del campo de una columna de los inputs, creado en la cuenta. */
async function campoDe(columna: string): Promise<string> {
  const clave = CATALOGO.get(columna);
  assert.ok(clave, columna);
  const id = `campo-523-${randomUUID().slice(0, 8)}`;
  await admin.query(
    `insert into negocio.campos_del_crm (org_id, cuenta_id, campo_id, nombre, carpeta_id, tipo, posicion, clave)
     values ($1, $2, $3, $4, 'carpeta-523', 'TEXT', 1, $5)`,
    [lugar.org, lugar.cuenta, id, `Campo ${clave}`, `contact.${clave}`],
  );
  return id;
}

async function unLead(campos: Record<string, string>): Promise<{ id: string; ghl: string }> {
  const ghl = `ghl-523-${randomUUID().slice(0, 8)}`;
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, campos_del_crm, cuadrante)
     values ($1, $2, $3, 'Lead 523', $4::jsonb, 'prioriza') returning id`,
    [lugar.org, lugar.cuenta, ghl, JSON.stringify(campos)],
  );
  assert.ok(c);
  return { id: c.id, ghl };
}

async function unaCita(contacto: string, inicio: string, opciones: { estado?: string; reservada?: string; zona?: string | null } = {}): Promise<string> {
  const id = `cita-523-${randomUUID().slice(0, 8)}`;
  await admin.query(
    `insert into negocio.citas (org_id, cuenta_id, ghl_evento_id, contacto_id, inicio_el, estado_ghl, reservada_el, zona_del_lead)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [lugar.org, lugar.cuenta, id, contacto, inicio, opciones.estado ?? 'confirmed', opciones.reservada ?? new Date().toISOString(), opciones.zona ?? null],
  );
  return id;
}

const inputs = (contacto: string) =>
  unaFila<{ cita_el: Date | null; cita_zona: string | null; cita_zona_del_lead: string | null }>(
    admin,
    `select cita_el, cita_zona, cita_zona_del_lead from negocio.inputs_de_los_agentes where contacto_id = $1`,
    [contacto],
  );

test('sin cita de GHL, el texto se lee en la zona de la cuenta y no en la de Lima', async () => {
  const fecha = await campoDe('cita_fecha_de_reunion');
  const lead = await unLead({ [fecha]: 'jueves, 17 de diciembre de 2026 14:00' });
  const f = await inputs(lead.id);
  assert.equal(f?.cita_zona, 'America/Mexico_City');
  assert.equal(iso(f?.cita_el), '2026-12-17T20:00:00.000Z', 'las 14:00 de México son las 20:00 UTC (en Lima serían las 19:00)');
});

test('con una cita de GHL manda ella; la que llega después actualiza los inputs; una cancelada no cuenta', async () => {
  const fecha = await campoDe('cita_fecha_de_reunion');
  const lead = await unLead({ [fecha]: 'jueves, 17 de diciembre de 2026 14:00' });
  // La cita llega DESPUÉS de los inputs: el disparador de negocio.citas la pasa.
  await unaCita(lead.id, '2026-12-17T19:30:00Z', { zona: 'America/Bogota', reservada: '2026-12-15T17:00:00Z' });
  let f = await inputs(lead.id);
  assert.equal(iso(f?.cita_el), '2026-12-17T19:30:00.000Z', 'la hora de GHL no pisó a la del texto');
  assert.equal(f?.cita_zona_del_lead, 'America/Bogota');

  // Una más nueva pero cancelada no cuenta.
  await unaCita(lead.id, '2026-12-20T15:00:00Z', { estado: 'cancelled', reservada: '2026-12-16T10:00:00Z' });
  f = await inputs(lead.id);
  assert.equal(iso(f?.cita_el), '2026-12-17T19:30:00.000Z', 'una cita cancelada pisó la hora');

  // Reagendada en GHL: la misma cita con otra hora.
  await admin.query(`update negocio.citas set inicio_el = '2026-12-18T16:00:00Z' where contacto_id = $1 and estado_ghl = 'confirmed'`, [lead.id]);
  f = await inputs(lead.id);
  assert.equal(iso(f?.cita_el), '2026-12-18T16:00:00.000Z', 'la cita reagendada no llegó a los inputs');

  // Un cambio del contacto (otro campo) no vuelve al texto: la de GHL sigue mandando.
  await admin.query(`update negocio.contactos set campos_del_crm = $2::jsonb where id = $1`, [
    lead.id,
    JSON.stringify({ [fecha]: 'jueves, 17 de diciembre de 2026 14:00', otro: 'x' }),
  ]);
  f = await inputs(lead.id);
  assert.equal(iso(f?.cita_el), '2026-12-18T16:00:00.000Z', 'un cambio del contacto volvió a la hora del texto');
});

test('los inputs que llegan después de la cita la toman al escribirse', async () => {
  const ghl = `ghl-523-${randomUUID().slice(0, 8)}`;
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre) values ($1, $2, $3, 'Lead 523 tarde') returning id`,
    [lugar.org, lugar.cuenta, ghl],
  );
  assert.ok(c);
  await unaCita(c.id, '2026-12-19T21:00:00Z', { zona: 'Europe/Madrid' });
  assert.equal(await inputs(c.id), undefined, 'la cita sola creó una fila de inputs (la cita no es un input)');
  await admin.query(`update negocio.contactos set cuadrante = 'prioriza' where id = $1`, [c.id]);
  const f = await inputs(c.id);
  assert.equal(iso(f?.cita_el), '2026-12-19T21:00:00.000Z');
  assert.equal(f?.cita_zona_del_lead, 'Europe/Madrid');
});

test('el aviso: lee el id de la cita y una zona con forma de zona', () => {
  assert.deepEqual(citaDelAviso({ calendar: { appointmentId: 'HGUPO66rSzELPRAvPz0A', selectedTimezone: 'America/Bogota' } }), {
    appointmentId: 'HGUPO66rSzELPRAvPz0A',
    zonaDelLead: 'America/Bogota',
  });
  assert.deepEqual(citaDelAviso({ calendar: { appointmentId: 'HGUPO66rSzELPRAvPz0A', selectedTimezone: 'no es zona; drop' } }), {
    appointmentId: 'HGUPO66rSzELPRAvPz0A',
    zonaDelLead: null,
  });
  assert.equal(citaDelAviso({ calendar: { startTime: '2026-12-17T14:00:00' } }), null);
  assert.equal(citaDelAviso({}), null);
});

test('el aviso: guarda la cita leída en GHL con la zona del lead, y no la de otro contacto', async () => {
  const lead = await unLead({});
  await admin.query(`update negocio.contactos set cuadrante = 'prioriza' where id = $1`, [lead.id]);
  const ambito = ambitoDeUnCliente(lugar.org, lugar.cuenta);
  const acceso = { token: 'pit-523', locationId: 'loc523AbCdEfGhIjKl' };
  const cita = (contactId: string): CitaDeGhl => ({
    id: 'appt523AbCdEfGh',
    calendarioId: 'cal-523',
    contactId,
    titulo: 'Lead 523 - Cliente',
    inicioEl: new Date('2026-12-17T20:00:00Z'),
    finEl: new Date('2026-12-17T20:45:00Z'),
    estado: 'confirmed',
    sala: 'https://meet.google.com/abc-523',
    usuarioAsignadoId: null,
    borrada: false,
    reagendadaEl: null,
    reservadaEl: new Date('2026-12-16T15:00:00Z'),
  });

  const deOtro = await guardarLaCitaDelAviso(ambito, acceso, lead.id, lead.ghl, { appointmentId: 'appt523AbCdEfGh', zonaDelLead: null }, async () => ({
    tipo: 'datos',
    datos: cita('otro-contacto'),
  }));
  assert.equal(deOtro, 'de_otro_contacto');

  const r = await guardarLaCitaDelAviso(ambito, acceso, lead.id, lead.ghl, { appointmentId: 'appt523AbCdEfGh', zonaDelLead: 'America/Bogota' }, async () => ({
    tipo: 'datos',
    datos: cita(lead.ghl),
  }));
  assert.equal(r, 'guardada');
  const guardada = await unaFila<{ inicio_el: Date; zona_del_lead: string }>(
    admin,
    `select inicio_el, zona_del_lead from negocio.citas where ghl_evento_id = 'appt523AbCdEfGh'`,
  );
  assert.equal(iso(guardada?.inicio_el), '2026-12-17T20:00:00.000Z');
  assert.equal(guardada?.zona_del_lead, 'America/Bogota');
  const f = await inputs(lead.id);
  assert.equal(iso(f?.cita_el), '2026-12-17T20:00:00.000Z', 'la cita del aviso no llegó a los inputs');
  assert.equal(f?.cita_zona, 'America/Mexico_City');
});

test('antes de abrir la corrida, el MCP trae de GHL al lead que todavía no está, y no llama si ya está', async () => {
  await admin.query(
    `insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id) values ($1, $2, 'activa', 'loc523AbCdEfGhIjKl')
     on conflict (org_id) do update set crm_token_cifrado = excluded.crm_token_cifrado, crm_estado = 'activa', crm_cuenta_id = excluded.crm_cuenta_id`,
    [lugar.org, cifrar('pit-523')],
  );
  const nuevo = `ghl523Nuevo${randomUUID().replace(/-/g, '').slice(0, 10)}`;
  const llamadas: string[] = [];
  const leer = async (acceso: { token: string; locationId: string }, id: string) => {
    llamadas.push(`${acceso.token}:${acceso.locationId}:${id}`);
    await datos().insertInto('contactos').values({ ghl_contact_id: id, nombre: 'Lead traído 523' } as never).execute();
    return { tipo: 'listo', territorio: null } as const;
  };
  const inquilino = { orgId: lugar.org, cuentaId: lugar.cuenta };

  assert.equal(await asegurarElContacto(inquilino, nuevo, leer), 'traido');
  assert.deepEqual(llamadas, [`pit-523:loc523AbCdEfGhIjKl:${nuevo}`]);
  const fila = await unaFila<{ cuenta_id: string }>(admin, `select cuenta_id from negocio.contactos where ghl_contact_id = $1`, [nuevo]);
  assert.equal(fila?.cuenta_id, lugar.cuenta, 'el lead traído quedó en otra cuenta');

  assert.equal(await asegurarElContacto(inquilino, nuevo, leer), 'ya_estaba');
  assert.equal(llamadas.length, 1, 'llamó a GHL por un lead que ya estaba en la base');
  assert.equal(await asegurarElContacto(inquilino, 'no es un id; drop', leer), 'fallo');
  assert.equal(llamadas.length, 1);
});
