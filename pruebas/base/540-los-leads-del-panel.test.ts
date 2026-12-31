// La lista de leads del panel y la historia de cada uno (rediseño, V7, 2026-12-31). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que una empresa vea los leads de sus compradores (están en el panel de cada uno) o los de otra empresa — mutación:
//     quitar `sinLasCuentas`; de otra empresa los corta la RLS;
//   · que una cita CANCELADA siga saliendo: `inputs.cita_el` conserva la hora vieja — mutación: usarla siempre;
//   · que la página siguiente repita o saltee a alguien cuando dos llegaron a la misma hora — mutación: cursor sin id;
//   · que «Todos» esconda a los que no tienen calificación sin que haya cómo encontrarlos (detalle 8);
//   · que un `%` escrito en el buscador traiga a todos.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { LEADS_POR_PAGINA, type HistoriaDelLead, type PaginaDeLeads } from '../../lib/panelMcp/leads.ts';
import { POST as lista } from '../../app/api/panel-mcp/leads/route.ts';
import { GET as historia } from '../../app/api/panel-mcp/leads/[id]/route.ts';

const M = randomUUID().slice(0, 8);
let admin: Client;
const orgs: string[] = [];
const a = { org: '', cuenta: '', cliente: '' };
const b = { org: '', cuenta: '' };
const t = { empresa: '', cliente: '', recortada: '', otra: '' };
const l: Record<string, string> = {};

const uno = async <T extends object>(q: string, v: unknown[] = []): Promise<T> => (await unaFila<T>(admin, q, v))!;
async function empresa(slug: string): Promise<{ org: string; cuenta: string }> {
  const org = (await uno<{ id: string }>(`insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`, [`${slug}-${M}`])).id;
  orgs.push(org);
  return { org, cuenta: (await uno<{ id: string }>(`update identidad.cuentas set zona_horaria = 'America/Lima' where org_id = $1 and es_por_omision returning id`, [org])).id };
}
async function persona(org: string, cuentas: string[]): Promise<string> {
  const u = await uno<{ id: string }>(`insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, 'Persona 540', $2) returning id`, [org, cuentas.length > 0]);
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`, [u.id, cuentas.length ? 'usuario' : 'administrador']);
  if (cuentas.length) await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, 'mcp')`, [u.id]);
  for (const c of cuentas) await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [org, u.id, c]);
  return sesionDe(u.id);
}
async function lead(clave: string, nombre: string, o: { cuadrante?: string; hace?: string; org?: string; cuenta?: string; email?: string; telefono?: string } = {}): Promise<string> {
  const f = await uno<{ id: string }>(
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email, telefono, cuadrante, alta_en_el_crm)
     values ($1, $2, $3, $4, $5, $6, $7, now() - $8::interval) returning id`,
    [o.org ?? a.org, o.cuenta ?? a.cuenta, `540${clave}${M}`, nombre, o.email ?? null, o.telefono ?? null, o.cuadrante ?? null, o.hace ?? '3 days'],
  );
  return (l[clave] = f.id);
}
const cita = (contacto: string, en: string, o: { estado?: string; reservada?: string; cuenta?: string } = {}) =>
  admin.query(
    `insert into negocio.citas (org_id, cuenta_id, ghl_evento_id, contacto_id, inicio_el, estado_ghl, reservada_el) values ($1, $2, $3, $4, now() + $5::interval, $6, now() - $7::interval)`,
    [a.org, o.cuenta ?? a.cuenta, `ev540${randomUUID()}`, contacto, en, o.estado ?? 'confirmed', o.reservada ?? '1 day'],
  );
const corrida = async (contacto: string, agente: string, estado: string, hace = '1 hour', error: string | null = null): Promise<string> =>
  (await uno<{ id: string }>(
    `insert into negocio.corridas_de_agente (org_id, cuenta_id, agente, sujeto_clave, clave_de_idempotencia, entrada_huella, contacto_id, estado, abierta_el, terminada_el, ultimo_error, salida)
     values ($1, $2, $3, 'contacto:' || $4::text, $5, 'h', $4::text::uuid, $6::text, now() - $7::interval, case when $6::text = 'abierta' then null else now() end, $8, case when $6::text = 'lista' then '{"html":"<p>f</p>"}'::jsonb end) returning id`,
    [a.org, a.cuenta, agente, contacto, `540:${randomUUID()}`, estado, hace, error],
  )).id;

async function pedir(token: string, cuerpo: Record<string, unknown> = {}): Promise<PaginaDeLeads> {
  const r = await leerRespuesta<PaginaDeLeads>(await lista(pedirComo('/api/panel-mcp/leads', token, { metodo: 'POST', cuerpo })));
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
}
const nombres = (p: PaginaDeLeads) => p.leads.map((x) => x.nombre);
const verHistoria = (token: string, id: string) => historia(pedirComo(`/api/panel-mcp/leads/${id}`, token), { params: Promise.resolve({ id }) } as never);

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  Object.assign(a, await empresa('tau-540'));
  Object.assign(b, await empresa('ups-540'));
  a.cliente = (await uno<{ id: string }>(`insert into identidad.cuentas (org_id, nombre, slug, zona_horaria) values ($1, 'Cliente 540', $2, 'America/Lima') returning id`, [a.org, `c540-${M}`])).id;
  await lead('ana', 'Ana Quispe Núñez', { cuadrante: 'prioriza', email: 'ana@x.test', telefono: '+51 912 345 678' });
  await lead('beto', 'Beto 100% Real', { cuadrante: 'valida' });
  await lead('caro', 'Caro Cancelada', { cuadrante: 'financia' });
  await lead('dino', 'Dino Descarta', { cuadrante: 'descarta' });
  await lead('eva', 'Eva Sin Nada');
  await lead('fito', 'Fito Trabajado');
  // El vínculo: la cuenta `a.cliente` es de un comprador (Beto), así que sus leads no son de la empresa.
  await admin.query(`insert into identidad.compradores (org_id, cuenta_id, cuenta_vendedora_id, contacto_id) values ($1, $2, $3, $4)`, [a.org, a.cliente, a.cuenta, l.beto]);
  await lead('hijo', 'Lead Del Cliente', { cuadrante: 'prioriza', cuenta: a.cliente });
  await lead('ajeno', 'Lead De Otra Empresa', { cuadrante: 'prioriza', org: b.org, cuenta: b.cuenta });
  await cita(l.ana!, '2 days');
  await cita(l.beto!, '-3 days');
  await cita(l.caro!, '1 day', { estado: 'cancelled' });
  // La hora vieja sigue en los inputs aunque la cita se cancele (el disparador no la toca).
  await admin.query(`insert into negocio.inputs_de_los_agentes (org_id, cuenta_id, contacto_id, cita_el) values ($1, $2, $3, now() + interval '1 day') on conflict (org_id, cuenta_id, contacto_id) do update set cita_el = excluded.cita_el`, [a.org, a.cuenta, l.caro]);
  await corrida(l.ana!, 'sales_assistant', 'lista', '5 hours');
  await corrida(l.beto!, 'sales_assistant', 'lista', '4 days');
  await corrida(l.beto!, 'sales_coach', 'lista', '2 days');
  await corrida(l.fito!, 'sales_assistant', 'fallida', '1 hour', 'No encontró la cita.');
  t.empresa = await persona(a.org, []);
  t.cliente = await persona(a.org, [a.cliente]);
  t.recortada = await persona(a.org, [a.cuenta]);
  t.otra = await persona(b.org, []);
});

after(async () => {
  try {
    for (const org of orgs) {
      for (const x of ['corridas_de_agente', 'citas', 'formularios_de_cliente', 'onboardings', 'contactos']) await admin.query(`delete from negocio.${x} where org_id = $1`, [org]);
      for (const x of ['sesiones', 'usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) await admin.query(`delete from identidad.${x} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [org]);
      await admin.query(`delete from identidad.usuarios where org_id = $1`, [org]);
      await admin.query(`delete from identidad.organizaciones where id = $1`, [org]);
    }
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('cada lead trae su calificación, su cita y sus documentos', async () => {
  const p = await pedir(t.empresa, { cita: 'todos' });
  const de = (n: string) => p.leads.find((x) => x.nombre === n)!;
  assert.equal(de('Ana Quispe Núñez').calificacion, 'prioriza');
  assert.ok(de('Ana Quispe Núñez').cita);
  assert.equal(de('Ana Quispe Núñez').ficha?.estado, 'lista');
  assert.equal(de('Ana Quispe Núñez').analisis, null);
  assert.equal(de('Beto 100% Real').analisis?.estado, 'lista');
  assert.equal(de('Fito Trabajado').ficha?.estado, 'fallida');
  assert.equal(p.hayLeads, true);
  assert.doesNotMatch(JSON.stringify(p), /ana@x\.test|912/, 'el correo o el teléfono viajan en la lista');
});

test('una cita cancelada no sale como cita, aunque los inputs guarden su hora', async () => {
  assert.deepEqual(nombres(await pedir(t.empresa, { cita: 'con_cita' })), ['Ana Quispe Núñez', 'Beto 100% Real'], 'primero la que viene, después la que ya fue');
  assert.deepEqual(nombres(await pedir(t.empresa, { cita: 'sin_cita' })), ['Caro Cancelada'], 'calificados sin cita, sin Descarta');
});

test('sin ninguna cita en GoHighLevel vale la hora que dejó el flujo', async () => {
  await admin.query(`insert into negocio.inputs_de_los_agentes (org_id, cuenta_id, contacto_id, cita_el) values ($1, $2, $3, now() + interval '9 days') on conflict (org_id, cuenta_id, contacto_id) do update set cita_el = excluded.cita_el`, [a.org, a.cuenta, l.fito]);
  assert.ok(nombres(await pedir(t.empresa, { cita: 'con_cita' })).includes('Fito Trabajado'));
  await admin.query(`update negocio.inputs_de_los_agentes set cita_el = null where contacto_id = $1`, [l.fito]);
});

test('«Todos» trae a los que tienen algo, y nadie queda escondido', async () => {
  const todos = await pedir(t.empresa, { cita: 'todos' });
  assert.deepEqual(nombres(todos).sort(), ['Ana Quispe Núñez', 'Beto 100% Real', 'Caro Cancelada', 'Dino Descarta', 'Fito Trabajado']);
  assert.deepEqual(nombres(await pedir(t.empresa, { cita: 'todos', calificacion: 'sin_clasificar' })).sort(), ['Eva Sin Nada', 'Fito Trabajado']);
  assert.deepEqual(todos.conteos, { todas: 5, prioriza: 1, valida: 1, financia: 1, descarta: 1, sin_clasificar: 2 });
  assert.deepEqual(nombres(await pedir(t.empresa, { cita: 'llamada_hecha' })), ['Beto 100% Real']);
});

test('busca en toda la lista, sin tildes ni mayúsculas, y un % es un %', async () => {
  const buscar = async (texto: string) => nombres(await pedir(t.empresa, { cita: 'todos', texto }));
  assert.deepEqual(await buscar('nuñez'), ['Ana Quispe Núñez']);
  assert.deepEqual(await buscar('ANA@X'), ['Ana Quispe Núñez']);
  assert.deepEqual(await buscar('912 345'), ['Ana Quispe Núñez']);
  assert.deepEqual(await buscar('eva'), ['Eva Sin Nada'], 'quien no tiene calificación también se encuentra');
  assert.deepEqual(await buscar('%'), ['Beto 100% Real']);
  assert.deepEqual(await buscar("' or 1=1"), []);
});

test('«Cita hoy» usa el día de la cuenta', async () => {
  // Dentro del día de Lima, sea la hora que sea.
  await admin.query(`update negocio.citas set inicio_el = ((now() at time zone 'America/Lima')::date + time '12:00') at time zone 'America/Lima' where contacto_id = $1`, [l.ana]);
  assert.deepEqual(nombres(await pedir(t.empresa, { cita: 'cita_hoy' })), ['Ana Quispe Núñez']);
  await admin.query(`update negocio.citas set inicio_el = now() + interval '2 days' where contacto_id = $1`, [l.ana]);
  assert.deepEqual(nombres(await pedir(t.empresa, { cita: 'cita_hoy' })), []);
});

test('la página siguiente no repite ni saltea, aunque lleguen todos a la misma hora', async () => {
  const cuantos = LEADS_POR_PAGINA * 2 + 7;
  await admin.query(
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, cuadrante, alta_en_el_crm)
     select $1, $2, 'masa540' || $3 || n, 'Masa ' || n, 'valida', timestamptz '2026-12-01 10:00Z' from generate_series(1, $4) n`,
    [b.org, b.cuenta, M, cuantos],
  );
  const vistos: string[] = [];
  let cursor: string | null = null;
  let paginas = 0;
  do {
    const p: PaginaDeLeads = await pedir(t.otra, { cita: 'todos', calificacion: 'valida', ...(cursor ? { cursor } : {}) });
    if (cursor) assert.equal(p.conteos, null, 'los conteos se repiten en cada página');
    vistos.push(...p.leads.map((x) => x.id));
    cursor = p.siguiente;
    paginas += 1;
  } while (cursor && paginas < 9);
  assert.equal(paginas, 3);
  assert.equal(vistos.length, cuantos);
  assert.equal(new Set(vistos).size, cuantos);
});

test('cada quien ve los suyos: la empresa no ve los de sus compradores, ni nadie los de otra', async () => {
  const de = async (token: string) => nombres(await pedir(token, { cita: 'todos', texto: 'lead de' }));
  assert.deepEqual(await de(t.empresa), []);
  assert.deepEqual(await de(t.cliente), ['Lead Del Cliente']);
  assert.deepEqual(await de(t.otra), ['Lead De Otra Empresa']);
  const r = await lista(pedirComo('/api/panel-mcp/leads', t.recortada, { metodo: 'POST', cuerpo: {} }));
  assert.equal(r.status, 403);
});

test('un pedido mal hecho se rechaza y no se adivina', async () => {
  for (const cuerpo of [{ calificacion: 'otra' }, { cita: 'ayer' }, { cursor: 'x' }, { cursor: "1|2|' or 1=1" }, { texto: 5 }, { texto: 'x'.repeat(200) }]) {
    assert.equal((await lista(pedirComo('/api/panel-mcp/leads', t.empresa, { metodo: 'POST', cuerpo }))).status, 400, JSON.stringify(cuerpo));
  }
});

test('la historia va en orden, con el motivo de lo que falló y lo que respondió', async () => {
  await admin.query(`update negocio.inputs_de_los_agentes set formulario_tipo_de_negocio = 'Agencia de viajes' where contacto_id = $1`, [l.fito]);
  const f = await leerRespuesta<HistoriaDelLead>(await verHistoria(t.empresa, l.fito!));
  assert.equal(f.estado, 200, JSON.stringify(f.cuerpo));
  assert.deepEqual(f.cuerpo.pasos.map((p) => p.tipo), ['llego', 'corrida']);
  const paso = f.cuerpo.pasos[1]!;
  assert.ok(paso.tipo === 'corrida' && paso.error === 'No encontró la cita.' && paso.conFicha === false);
  assert.deepEqual(f.cuerpo.respuestas, [{ pregunta: '¿Qué tipo de negocio tienes?', valor: 'Agencia de viajes' }]);

  await admin.query(`insert into negocio.formularios_de_cliente (org_id, cuenta_id, contacto_id, modo, respuestas, compro_el, enviado_el) values ($1, $2, $3, 'original', '{}', now(), now()), ($1, $2, $3, 'test', '{}', now(), now())`, [a.org, a.cuenta, l.beto]);
  const beto = (await leerRespuesta<HistoriaDelLead>(await verHistoria(t.empresa, l.beto!))).cuerpo;
  const fechas = beto.pasos.map((p) => new Date(p.el).getTime());
  assert.deepEqual(fechas, [...fechas].sort((x, y) => x - y));
  assert.equal(beto.pasos.filter((p) => p.tipo === 'pago').length, 1, 'una demostración no es un pago');
  assert.ok(beto.pasos.some((p) => p.tipo === 'cita') && beto.pasos.some((p) => p.tipo === 'calificacion'));
});

test('el lead de otra empresa, el de un comprador y uno que no existe son el mismo 404', async () => {
  for (const id of [l.ajeno!, l.hijo!, randomUUID(), 'no-es-un-id']) assert.equal((await verHistoria(t.empresa, id)).status, 404, id);
  assert.equal((await verHistoria(t.cliente, l.hijo!)).status, 200);
  assert.equal((await verHistoria(t.cliente, l.ana!)).status, 404);
  assert.equal((await verHistoria(t.recortada, l.ana!)).status, 403);
});

// Al final: suman leads, y las de arriba los cuentan.
test('un reintento que falló o se cortó no tapa el documento que hay', async () => {
  const caro = await lead('reagenda', 'Caro Reagenda', { cuadrante: 'valida' });
  const ficha = await corrida(caro, 'sales_assistant', 'lista', '2 days');
  await corrida(caro, 'sales_assistant', 'fallida', '1 hour', 'x');
  // Sin documento: abierta desde hace dos horas. Nadie la va a cerrar.
  await corrida(caro, 'sales_coach', 'abierta', '2 hours');
  const x = (await pedir(t.empresa, { cita: 'todos', texto: 'caro reagenda' })).leads[0]!;
  assert.deepEqual([x.ficha?.corridaId, x.ficha?.conFicha, x.analisis?.estado], [ficha, true, 'fallida']);
});

test('desde la historia se sabe a qué documento se le puede pedir otra versión', async () => {
  const dani = await lead('version', 'Dani Compró');
  for (const [agente, columna, sujeto] of [['research', 'research_market_research', `contacto:${dani}`], ['estratega', 'estratega_oferta', `contacto:${dani}:estratega_2`]] as const) {
    const id = await corrida(dani, agente, 'lista');
    await admin.query(`update negocio.corridas_de_agente set sujeto_clave = $2, salida = jsonb_build_object('html', '<p>f</p>', 'columna', $3::text) where id = $1`, [id, sujeto, columna]);
    await admin.query(
      `insert into negocio.respuestas_de_los_agentes (org_id, cuenta_id, contacto_id, ${columna}, procedencia) values ($1, $2, $3, '<p>f</p>', jsonb_build_object($4::text, jsonb_build_object('corrida_id', $5::text)))
       on conflict (org_id, cuenta_id, contacto_id) do update set ${columna} = excluded.${columna}, procedencia = negocio.respuestas_de_los_agentes.procedencia || excluded.procedencia`,
      [a.org, a.cuenta, dani, columna, id],
    );
  }
  const h = (await leerRespuesta<HistoriaDelLead>(await verHistoria(t.empresa, dani))).cuerpo;
  const de = Object.fromEntries(h.pasos.flatMap((p) => (p.tipo === 'corrida' ? [[p.agente, [p.vigente, p.admiteVersion]]] : [])));
  assert.deepEqual(de, { research: [true, true], estratega: [true, false] });
});
