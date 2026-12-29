// EL EDITOR DE LAS PREGUNTAS DEL WELCOME, DE PUNTA A PUNTA. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (149, 2026-12-22)
//
//   · guardar es de la empresa (`cuentas.editar`), no del cliente final ni de quien sólo usa el panel; cada empresa la suya,
//     y la principal no tiene — mutación: pedir `['mcp.usar', 'cuentas.editar']`, o el `where` sin `es_principal`;
//   · guardar queda auditado, y un ajuste que no sirve no cambia lo guardado;
//   · el comprador recibe los pasos ya ajustados, sin el prerrelleno ni el borrador de una oculta;
//   · se envía sin una obligatoria oculta, y lo que mande igual no se guarda — mutación: `enviar` sin `ocultas`;
//   · si ya la había respondido, el reenvío la conserva — mutación: no juntar las `conservadas`;
//   · la solo lectura sigue mostrando lo que envió;
//   · el Brief de ESA empresa recibe los cambios; los demás agentes no.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes, conIdentidad } from '../../lib/datos/capa.ts';
import { GET, PUT } from '../../app/api/panel-mcp/preguntas/route.ts';
import { abrirElOnboarding, enviarElOnboarding, guardarElBorrador, reabrirElOnboarding } from '../../lib/onboarding/enviar.ts';
import { conOrganizacion, datos } from '../../lib/datos/contexto.ts';
import { ambitoDeUnCliente } from '../../lib/negocio/ambitoDelCliente.ts';
import { reglasDeLasPreguntas } from '../../lib/mcp/preguntasDelBrief.ts';

const SLUGS = ['rho-534', 'sigma-534'] as const;
let admin: Client;
const org: Record<'a' | 'b', string> = { a: '', b: '' };
let cuenta: string;
let lead: string;
let empresa: string;
const t: Record<string, string> = {};

async function limpiarTodo(): Promise<void> {
  for (const slug of SLUGS) {
    const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
    if (!o) continue;
    for (const tabla of ['onboardings', 'respuestas_de_los_agentes', 'contactos']) await admin.query(`delete from negocio.${tabla} where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}

async function persona(orgId: string, rol: string, cuentas: string[], secciones: string[]): Promise<string> {
  const u = await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, $2, $3) returning id`, [orgId, `Persona 534 ${rol}`, cuentas.length > 0]);
  assert.ok(u);
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`, [u.id, rol]);
  for (const s of secciones) await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, $2)`, [u.id, s]);
  for (const c of cuentas) await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [orgId, u.id, c]);
  return u.id;
}

const guardar = (token: string, ajustes: unknown) => PUT(pedirComo('/api/panel-mcp/preguntas', token, { metodo: 'PUT', cuerpo: { ajustes } }));
async function enLaBase(orgId: string): Promise<unknown> {
  return (await unaFila<{ p: unknown }>(admin, `select preguntas_del_welcome as p from identidad.organizaciones where id = $1`, [orgId]))?.p;
}
const destino = () => ({ orgId: org.a, cuentaId: cuenta, contactoId: lead });

function completas(): Record<string, unknown> {
  return {
    nombre: 'Comprador 534', empresa: 'Negocio 534', email: 'comprador534@ejemplo.test', telefono: '+51 999 000 534', pais_ciudad: 'Lima, Perú',
    brief_rubro: 'Educación', brief_que_vendes: 'Cursos de inglés para empresas.', brief_como_compra: 'Después de una cita, llamada o visita',
    brief_moneda: 'USD', brief_facturacion_actual: '4000', brief_leads_mes: '10', brief_clientes_nuevos_mes: '2', brief_meta_facturacion: '10000',
    brief_tamano_equipo: '4', nicho_detalle: 'Academias de idiomas corporativas', mercado_pais: 'Perú', mercado_ciudad: 'Lima',
    sitio_web: '@negocio534', brief_tipo_cliente: 'A empresas', brief_servicio_estrella: 'Inglés para ventas',
  };
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiarTodo();
  for (const [k, slug] of [['a', SLUGS[0]], ['b', SLUGS[1]]] as const) {
    const o = await unaFila<{ id: string }>(admin, `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`, [slug]);
    assert.ok(o);
    org[k] = o.id;
  }
  cuenta = (await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org.a]))!.id;
  lead = (await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, 'ghl534lead', 'Comprador 534', 'comprador534@ejemplo.test') returning id`,
    [org.a, cuenta],
  ))!.id;
  await admin.query(`insert into negocio.respuestas_de_los_agentes (org_id, cuenta_id, contacto_id, brief_ficha_de_cliente_1) values ($1, $2, $3, $4)`, [
    org.a, cuenta, lead,
    '<table><tr data-clave="brief_valor_cliente" data-valor="900"><th>LTV</th><td>900</td></tr><tr data-clave="brief_moneda" data-valor="USD"><th>Moneda</th><td>USD</td></tr></table>',
  ]);
  empresa = await persona(org.a, 'administrador', [], []);
  t.empresa = await sesionDe(empresa);
  t.cliente = await sesionDe(await persona(org.a, 'usuario', [cuenta], ['mcp']));
  t.usuario = await sesionDe(await persona(org.a, 'usuario', [], ['mcp']));
  t.otra = await sesionDe(await persona(org.b, 'administrador', [], []));
});

after(async () => {
  try {
    await limpiarTodo();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('guarda la empresa, sólo lo suyo, y queda auditado; el cliente final y quien no edita, no', async () => {
  const ajustes = { brief_valor_cliente: { oculta: true }, brief_leads_mes: { oculta: true }, brief_tamano_equipo: { etiqueta: '¿Cuántos trabajadores tienes?' } };
  assert.equal((await guardar(t.cliente!, ajustes)).status, 403);
  assert.equal((await guardar(t.usuario!, ajustes)).status, 403, 'guardó alguien sin cuentas.editar');
  assert.equal((await GET(pedirComo('/api/panel-mcp/preguntas', t.cliente!))).status, 403);
  assert.deepEqual(await enLaBase(org.a), {});

  const r = await leerRespuesta<Record<string, unknown>>(await guardar(t.empresa!, ajustes));
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.deepEqual(await enLaBase(org.a), ajustes);
  assert.deepEqual(await enLaBase(org.b), {}, 'cambió las preguntas de otra empresa');
  const a = await unaFila<{ n: number }>(admin, `select count(*)::int as n from identidad.auditoria_accesos where accion = 'organizacion_editada' and usuario_id = $1`, [empresa]);
  assert.equal(a?.n, 1, 'no quedó auditado');

  const mal = await leerRespuesta<Record<string, string>>(await guardar(t.empresa!, { email: { oculta: true } }));
  assert.equal(mal.estado, 400);
  assert.deepEqual(await enLaBase(org.a), ajustes, 'un ajuste rechazado cambió lo guardado');

  const lee = await leerRespuesta<Record<string, unknown>>(await GET(pedirComo('/api/panel-mcp/preguntas', t.usuario!)));
  assert.deepEqual(lee.cuerpo, { ajustes, puedeEditar: false });
  assert.deepEqual((await leerRespuesta<Record<string, unknown>>(await GET(pedirComo('/api/panel-mcp/preguntas', t.otra!)))).cuerpo, { ajustes: {}, puedeEditar: true });
});

test('la principal no tiene preguntas que ajustar: su Welcome es otro', async () => {
  await admin.query('begin');
  try {
    const p = await unaFila<{ id: string; p: unknown }>(admin, `select id, preguntas_del_welcome as p from identidad.organizaciones where es_principal`);
    if (!p) return;
    const { guardarPreguntas, preguntasDeLaOrganizacion } = await import('../../lib/panelMcp/preguntas.ts');
    assert.equal(await conIdentidad((db) => preguntasDeLaOrganizacion(db, p.id)), null);
    assert.equal(await conIdentidad((db) => guardarPreguntas(db, p.id, { brief_crm: { oculta: true } })), false);
    assert.deepEqual(await enLaBase(p.id), p.p);
  } finally {
    await admin.query('rollback');
  }
});

test('la base sólo guarda un objeto de tamaño razonable', async () => {
  for (const malo of ['[]', '"x"', JSON.stringify({ x: 'a'.repeat(40_001) })]) {
    await assert.rejects(admin.query(`update identidad.organizaciones set preguntas_del_welcome = $1::jsonb where id = $2`, [malo, org.a]), /organizaciones_preguntas_del_welcome_objeto/);
  }
});

test('el comprador ve los pasos ajustados, sin ofrecerle ni devolverle una oculta', async () => {
  await guardarElBorrador(destino(), { brief_leads_mes: '10', brief_crm: 'GoHighLevel' });
  await admin.query(`update negocio.onboardings set respuestas = respuestas || '{"brief_leads_mes": "10"}' where contacto_id = $1`, [lead]);
  const o = await abrirElOnboarding(destino());
  assert.ok(o);
  const preguntas = o.pasos.flatMap((p) => p.preguntas);
  assert.equal(preguntas.length, 48);
  assert.equal(preguntas.find((p) => p.clave === 'brief_tamano_equipo')?.etiqueta, '¿Cuántos trabajadores tienes?');
  assert.equal(o.prerelleno.brief_moneda, 'USD', 'la prueba necesita que el prerrelleno llegue');
  assert.equal(o.prerelleno.brief_valor_cliente, undefined, 'se ofreció una oculta');
  assert.deepEqual(o.respuestas, { brief_crm: 'GoHighLevel' });
});

test('se envía sin la obligatoria oculta; ocultar una ya respondida no la borra al reenviar', async () => {
  const respuestas = completas();
  const { brief_leads_mes: _, ...sinLeads } = respuestas;
  assert.equal((await enviarElOnboarding(destino(), sinLeads)).tipo, 'enviado');
  const fila = () => unaFila<{ respuestas: Record<string, unknown>; ficha_html: string }>(admin, `select respuestas, ficha_html from negocio.onboardings where contacto_id = $1`, [lead]);
  assert.equal((await fila())?.respuestas.brief_leads_mes, undefined);
  assert.doesNotMatch((await fila())!.ficha_html, /Volumen de leads/);
  assert.match((await fila())!.ficha_html, /¿Cuántas personas trabajan contigo\?/, 'la ficha del equipo rotula con la original');

  // Ahora la empresa oculta también el equipo, que ya estaba respondido, y reabre.
  assert.equal((await guardar(t.empresa!, { brief_leads_mes: { oculta: true }, brief_tamano_equipo: { oculta: true } })).status, 200);
  const leido = await abrirElOnboarding(destino());
  assert.equal(leido?.soloLectura, true);
  assert.equal(leido?.respuestas.brief_tamano_equipo, '4');
  assert.ok(leido?.pasos.some((p) => p.preguntas.some((q) => q.clave === 'brief_tamano_equipo')), 'la solo lectura escondió algo que envió');

  await conOrganizacion(ambitoDeUnCliente(org.a, cuenta), () => reabrirElOnboarding(lead));
  await admin.query(`update negocio.onboardings set en_ghl_el = now() - interval '5 minutes' where contacto_id = $1`, [lead]);
  const reabierto = await abrirElOnboarding(destino());
  assert.equal(reabierto?.respuestas.brief_tamano_equipo, undefined);
  // Manda una distinta y la oculta obligatoria: ninguna entra.
  assert.equal((await enviarElOnboarding(destino(), { ...respuestas, empresa: 'Corregida 534', brief_tamano_equipo: '99' })).tipo, 'enviado');
  const despues = await fila();
  assert.equal(despues?.respuestas.empresa, 'Corregida 534');
  assert.equal(despues?.respuestas.brief_tamano_equipo, '4', 'el reenvío perdió (o pisó) lo que ya había respondido');
  assert.equal(despues?.respuestas.brief_leads_mes, undefined);
  assert.match(despues!.ficha_html, /Equipo de 4 personas/);
});

test('un Welcome de antes sigue con sus preguntas: se lee, se reabre y se reenvía con las de ARIA', async () => {
  const viejo = (await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, 'ghl534viejo', 'Vieja 534', 'vieja534@ejemplo.test') returning id`,
    [org.a, cuenta],
  ))!.id;
  const { sitio_web: _w, brief_tipo_cliente: _t, brief_servicio_estrella: _s, ...comunes } = completas();
  const respuestas = { ...comunes, nicho_modo: 'Sí, tengo uno', oferta_tipo: 'Otro servicio' };
  // Como quedaron las filas anteriores a la 157: sin decir la plantilla.
  await admin.query(
    `insert into negocio.onboardings (org_id, cuenta_id, contacto_id, respuestas, ficha_html, enviado_el, en_ghl) values ($1, $2, $3, $4, '<p>vieja</p>', now() - interval '3 days', '{}')`,
    [org.a, cuenta, viejo, JSON.stringify(respuestas)],
  );
  const d = { ...destino(), contactoId: viejo };
  const claves = async () => (await abrirElOnboarding(d))!.pasos.flatMap((p) => p.preguntas.map((q) => q.clave));
  assert.ok((await claves()).includes('oferta_tipo'), 'lo que envió dejó de verse');
  assert.ok(!(await claves()).includes('brief_servicio_estrella'));
  await conOrganizacion(ambitoDeUnCliente(org.a, cuenta), () => reabrirElOnboarding(viejo));
  assert.equal(await guardarElBorrador(d, { ...respuestas, brief_competidores: 'x' }), 'guardado');
  assert.equal((await abrirElOnboarding(d))!.respuestas.nicho_modo, 'Sí, tengo uno', 'el borrador perdió una pregunta suya');
  assert.equal((await enviarElOnboarding(d, { ...respuestas, empresa: 'Vieja corregida' })).tipo, 'enviado');
  const f = await unaFila<{ plantilla: string; respuestas: Record<string, unknown>; ficha_html: string }>(admin, `select plantilla, respuestas, ficha_html from negocio.onboardings where contacto_id = $1`, [viejo]);
  assert.deepEqual([f!.plantilla, f!.respuestas.oferta_tipo, f!.respuestas.empresa], ['original', 'Otro servicio', 'Vieja corregida']);
  assert.match(f!.ficha_html, /Nicho y segmento/);
  assert.equal((await unaFila<{ plantilla: string }>(admin, `select plantilla from negocio.onboardings where contacto_id = $1`, [lead]))?.plantilla, 'negocios');
  // La fila no cambia de plantilla, tampoco a mano desde la aplicación.
  await assert.rejects(
    conOrganizacion(ambitoDeUnCliente(org.a, cuenta), () => datos().updateTable('onboardings').set({ plantilla: 'negocios' } as never).where('contacto_id', '=', viejo).execute()),
    /permission denied/,
  );
});

test('sólo el Brief de esa empresa recibe los cambios', async () => {
  // La cuenta de la empresa: la de un cliente no tiene Welcome y recibe otra regla (535).
  const reglas = (agente: string, orgId: string, esDeLaPrincipal = false) =>
    conIdentidad(async (db) => {
      const c = await db.selectFrom('cuentas').select('id').where('org_id', '=', orgId).where('es_por_omision', '=', true).executeTakeFirstOrThrow();
      return reglasDeLasPreguntas(db, agente, { orgId, cuentaId: c.id, esDeLaPrincipal });
    });
  assert.match(await reglas('brief', org.a), /NO hace estas preguntas.*brief_leads_mes/);
  assert.equal(await reglas('brief', org.b), '');
  assert.equal(await reglas('research', org.a), '');
  assert.equal(await reglas('brief', org.a, true), '');
});
