// EL FORMULARIO DE CLIENTE (153). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-28)
//
// El equipo lo llena cuando un lead paga; la plataforma le pone `compro` en GoHighLevel y arranca el Brief.
//
//   · con contactos de ese correo no elige sola, y pone primero al que tuvo la llamada — mutación: tomar el primero;
//   · el elegido tiene que ser de ESE correo — mutación: no comparar el correo;
//   · sin contacto, lo crea una vez, lo trae a la base y pone la etiqueta en la subcuenta de la empresa;
//   · si ya tenía `compro`, pregunta; con el visto bueno la quita y la vuelve a poner, porque ponerla dos veces no dispara
//     nada — mutación: no quitarla;
//   · un campo del pago que la subcuenta no tiene se guarda en la base, se avisa y no detiene la etiqueta;
//   · dos envíos seguidos no son dos compras, pero uno cuya etiqueta falló se puede repetir en el acto;
//   · el test es sólo de ARIA; el Brief, el Research y el Estratega reciben sus datos, sin el correo ni el teléfono, y al
//     guardar su ficha el Brief sale `research-iniciar` una sola vez — mutación: no tomar `research_el`;
//   · un formulario original no le agrega nada al Brief ni dispara al Research;
//   · si GoHighLevel no deja quitar `compro`, no se dice que el Brief arrancó — mutación: ignorar ese fallo;
//   · si la empresa cambió en otra pestaña, no se envía nada — mutación: no comparar `orgId`;
//   · una segunda demostración el mismo día no se queda en la corrida de la primera; un disparo doble sí;
//   · quien paga de verdad después de un test pierde `test` y `research-iniciar`: si no, su Welcome no lo dispararía;
//   · el cliente final y quien entró a mirarlo no lo envían, y otra empresa no ve los envíos.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { conOrganizacion, datos } from '../../lib/datos/contexto.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { ambitoDeUnCliente } from '../../lib/negocio/ambitoDelCliente.ts';
import { ejecutarHerramienta } from '../../lib/mcp/ejecutar.ts';
import type { InquilinoDelMcp } from '../../lib/mcp/inquilino.ts';
import { datosDelTest, pasarAlResearch } from '../../lib/formCliente/delTest.ts';
import { POST as enviarRuta } from '../../app/api/panel-mcp/form-cliente/route.ts';

const GHL = 'https://services.leadconnectorhq.com';
const fetchOriginal = globalThis.fetch;
const MARCA = randomUUID().slice(0, 6);

let admin: Client;
interface Empresa {
  org: string;
  cuenta: string;
  location: string;
  sesion: string;
  usuario: string;
}
let suya: Empresa;
let otra: Empresa;
let aria: Empresa;
let clienteFinal = '';
let credencialesDeAria: Record<string, unknown> | null = null;
let locationDeAria: { crm: string | null; crm_cuenta_id: string | null } = { crm: null, crm_cuenta_id: null };

// ── Una GoHighLevel de mentira, con memoria ─────────────────────────────────────
interface Contacto {
  id: string;
  locationId: string;
  firstName: string;
  lastName?: string;
  email: string;
  phone?: string;
  tags: string[];
  customFields: { id: string; value: unknown }[];
  dateAdded: string;
}
const contactos = new Map<string, Contacto>();
let pedidos: { metodo: string; ruta: string; token: string | null; cuerpo: any }[] = [];
let fallaLaEtiqueta: string | null = null;
let fallaAlQuitar: string | null = null;

const nuevoId = () => `g537${randomUUID().replace(/-/g, '').slice(0, 16)}`;
const json = (cuerpo: unknown, estado = 200) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'content-type': 'application/json' } });

function enGhl(location: string, correo: string, extra: Partial<Contacto> = {}): Contacto {
  const c: Contacto = { id: nuevoId(), locationId: location, firstName: 'Lead', lastName: '537', email: correo, phone: '+51999000537', tags: [], customFields: [], dateAdded: new Date().toISOString(), ...extra };
  contactos.set(c.id, c);
  return c;
}

async function ghlFalsa(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const u = String(url);
  if (!u.startsWith(GHL)) throw new Error(`fetch inesperado: ${u}`);
  const ruta = u.slice(GHL.length);
  const metodo = init?.method ?? 'GET';
  const cuerpo = init?.body ? JSON.parse(String(init.body)) : null;
  pedidos.push({ metodo, ruta, token: new Headers(init?.headers).get('authorization'), cuerpo });
  if (ruta === '/contacts/search') {
    const correo = cuerpo.filters[0].value;
    return json({ contacts: [...contactos.values()].filter((c) => c.locationId === cuerpo.locationId && c.email === correo).sort((a, b) => b.dateAdded.localeCompare(a.dateAdded)) });
  }
  if (ruta === '/contacts/' && metodo === 'POST') {
    if ([...contactos.values()].some((c) => c.locationId === cuerpo.locationId && c.phone === cuerpo.phone)) {
      return json({ statusCode: 400, message: 'This location does not allow duplicated contacts.' }, 400);
    }
    const c = enGhl(cuerpo.locationId, cuerpo.email, { firstName: cuerpo.firstName, lastName: cuerpo.lastName, phone: cuerpo.phone });
    return json({ contact: c }, 201);
  }
  const m = /^\/contacts\/([A-Za-z0-9]+)(\/tags)?$/.exec(ruta);
  const c = m ? contactos.get(m[1]!) : undefined;
  if (!m || !c) return json({ message: 'no existe' }, 404);
  if (m[2]) {
    if (metodo === 'DELETE' && fallaAlQuitar !== null && cuerpo.tags.includes(fallaAlQuitar)) return json({ message: 'caída' }, 500);
    if (metodo === 'POST' && fallaLaEtiqueta !== null && cuerpo.tags.includes(fallaLaEtiqueta)) return json({ message: 'caída' }, 500);
    c.tags = metodo === 'DELETE' ? c.tags.filter((t) => !cuerpo.tags.includes(t)) : [...new Set([...c.tags, ...cuerpo.tags])];
    return json({ tags: c.tags });
  }
  if (metodo === 'PUT') c.customFields = cuerpo.customFields.map((f: { id: string; field_value: unknown }) => ({ id: f.id, value: f.field_value }));
  return json({ contact: c });
}

const etiquetas = (id: string) => pedidos.filter((p) => p.ruta === `/contacts/${id}/tags`).map((p) => `${p.metodo === 'DELETE' ? '-' : '+'}${p.cuerpo.tags.join(',')}`);

// ── La siembra ──────────────────────────────────────────────────────────────────
async function persona(orgId: string, rol: string, cuentas: string[] = [], secciones: string[] = []): Promise<string> {
  const u = (await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, $2, $3) returning id`, [orgId, `Persona 537 ${MARCA}`, cuentas.length > 0]))!;
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`, [u.id, rol]);
  for (const s of secciones) await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, $2)`, [u.id, s]);
  for (const c of cuentas) await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [orgId, u.id, c]);
  return u.id;
}

async function empresa(nombre: string): Promise<Empresa> {
  const org = (await unaFila<{ id: string }>(admin, `insert into identidad.organizaciones (nombre, slug) values ($1, $2) returning id`, [nombre, `omicron-537-${randomUUID().slice(0, 8)}`]))!.id;
  const cuenta = (await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]))!.id;
  const location = `loc537${randomUUID().replace(/-/g, '').slice(0, 14)}`;
  await admin.query(`update identidad.cuentas set crm = 'ghl', crm_cuenta_id = $2 where id = $1`, [cuenta, location]);
  await admin.query(`insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id) values ($1, $2, 'activa', $3)`, [org, cifrar(`pit-${location}`), location]);
  const usuario = await persona(org, 'administrador');
  return { org, cuenta, location, usuario, sesion: await sesionDe(usuario) };
}

const ORIGINAL = (correo: string, extra: Record<string, unknown> = {}) => ({
  nombre: 'Rosa Paga 537', correo, telefono: '+51 988 777 537', metodo_de_pago: 'Stripe', tiempo_del_programa: '06 meses', politica_de_pagos: 'Dos cuotas', ...extra,
});
const TEST = (correo: string, telefono: string) => ({
  nombre: 'Demo 537', correo, telefono, negocio: 'Clínica Demo 537', instagram_o_web: '@clinicademo537', que_vende: 'Implantes', a_quien: 'Adultos mayores', pais_y_ciudad: 'Perú, Lima', ticket: 'USD 900',
});
async function enviar(e: { sesion: string; org: string }, cuerpo: Record<string, unknown>): Promise<{ estado: number; cuerpo: any }> {
  return leerRespuesta(await enviarRuta(pedirComo('/api/panel-mcp/form-cliente', e.sesion, { metodo: 'POST', cuerpo: { orgId: e.org, ...cuerpo } })));
}
const correoNuevo = () => `c537-${randomUUID().slice(0, 8)}@ejemplo.test`;
const guardados = async (ghlId: string) =>
  (await admin.query(`select f.* from negocio.formularios_de_cliente f join negocio.contactos k on k.id = f.contacto_id where k.ghl_contact_id = $1 order by f.enviado_el`, [ghlId])).rows;
const inquilinoDe = (e: Empresa, esDeLaPrincipal: boolean): InquilinoDelMcp => ({
  conexionId: '00000000-0000-4000-8000-000000000537', usuarioId: e.usuario, orgId: e.org, cuentaId: e.cuenta, locationId: e.location, limitado: false, esDeLaPrincipal,
});
async function herramienta(i: InquilinoDelMcp, nombre: string, args: Record<string, unknown>): Promise<any> {
  const r = await ejecutarHerramienta(nombre, args, i);
  assert.ok(r.ok, `${nombre}: ${r.ok ? '' : r.error}`);
  return r.valor;
}

async function limpiar(): Promise<void> {
  const ids = [...contactos.keys()];
  const leads = (await admin.query(`select id from negocio.contactos where ghl_contact_id = any($1::text[])`, [ids])).rows.map((f) => f.id);
  for (const t of ['formularios_de_cliente', 'corridas_de_agente', 'respuestas_de_los_agentes']) await admin.query(`delete from negocio.${t} where contacto_id = any($1::uuid[])`, [leads]);
  await admin.query(`delete from negocio.contactos where id = any($1::uuid[])`, [leads]);
  for (const o of [suya?.org, otra?.org].filter(Boolean)) {
    for (const t of ['campos_del_crm', 'carpetas_del_crm']) await admin.query(`delete from negocio.${t} where org_id = $1`, [o]);
    for (const t of ['sesiones', 'usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) await admin.query(`delete from identidad.${t} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o]);
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o]);
    await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [o]);
    await admin.query(`delete from identidad.organizaciones where id = $1 and not es_principal`, [o]);
  }
  if (aria) {
    for (const t of ['sesiones', 'usuarios_roles']) await admin.query(`delete from identidad.${t} where usuario_id = $1`, [aria.usuario]);
    await admin.query(`delete from identidad.usuarios where id = $1`, [aria.usuario]);
    // La subcuenta y la credencial de la principal, como estaban.
    await admin.query(`update identidad.cuentas set crm = $2, crm_cuenta_id = $3 where id = $1`, [aria.cuenta, locationDeAria.crm, locationDeAria.crm_cuenta_id]);
    if (credencialesDeAria) {
      await admin.query(`update identidad.organizaciones_credenciales set crm_token_cifrado = $2, crm_estado = $3, crm_cuenta_id = $4 where org_id = $1`, [aria.org, credencialesDeAria.crm_token_cifrado, credencialesDeAria.crm_estado, credencialesDeAria.crm_cuenta_id]);
    } else await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [aria.org]);
  }
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  suya = await empresa('Ómicron 537');
  otra = await empresa('Pi 537');
  await admin.query(`insert into negocio.carpetas_del_crm (org_id, cuenta_id, carpeta_id, nombre) values ($1, $2, 'carpeta-537', 'Pago')`, [suya.org, suya.cuenta]);
  await admin.query(
    `insert into negocio.campos_del_crm (org_id, cuenta_id, campo_id, nombre, carpeta_id, tipo, posicion, clave)
     values ($1, $2, 'c537metodo', 'Método de pago', 'carpeta-537', 'SINGLE_OPTIONS', 1, 'contact.mtodo_de_pago'), ($1, $2, 'c537politica', 'POLITICA DE PAGOS', 'carpeta-537', 'LARGE_TEXT', 2, null)`,
    [suya.org, suya.cuenta],
  );
  const cuentaDelCliente = (await unaFila<{ id: string }>(admin, `insert into identidad.cuentas (org_id, nombre, slug) values ($1, 'Cliente final 537', $2) returning id`, [suya.org, `cf-537-${MARCA}`]))!.id;
  clienteFinal = await sesionDe(await persona(suya.org, 'usuario', [cuentaDelCliente], ['mcp']));

  const p = (await unaFila<{ org: string; cuenta: string; crm: string | null; crm_cuenta_id: string | null }>(
    admin, `select o.id as org, c.id as cuenta, c.crm, c.crm_cuenta_id from identidad.organizaciones o join identidad.cuentas c on c.org_id = o.id and c.es_por_omision where o.es_principal`))!;
  locationDeAria = { crm: p.crm, crm_cuenta_id: p.crm_cuenta_id };
  credencialesDeAria = (await unaFila<Record<string, unknown>>(admin, `select crm_token_cifrado, crm_estado, crm_cuenta_id from identidad.organizaciones_credenciales where org_id = $1`, [p.org])) ?? null;
  const usuario = await persona(p.org, 'superadministrador');
  aria = { org: p.org, cuenta: p.cuenta, location: `loc537aria${MARCA}`, usuario, sesion: await sesionDe(usuario) };
  await admin.query(`update identidad.cuentas set crm = 'ghl', crm_cuenta_id = $2 where id = $1`, [aria.cuenta, aria.location]);
  await admin.query(
    `insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id) values ($1, $2, 'activa', $3)
     on conflict (org_id) do update set crm_token_cifrado = excluded.crm_token_cifrado, crm_estado = excluded.crm_estado, crm_cuenta_id = excluded.crm_cuenta_id`,
    [aria.org, cifrar('pit-aria-537'), aria.location],
  );
  globalThis.fetch = ghlFalsa as typeof fetch;
});

after(async () => {
  try {
    globalThis.fetch = fetchOriginal;
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('un cliente que no está en GoHighLevel se crea, llega a la base y recibe compro en la subcuenta de la empresa', async () => {
  const correo = correoNuevo();
  pedidos = [];
  const r = await enviar(suya, { modo: 'original', respuestas: ORIGINAL(`  ${correo.toUpperCase()} `, { telefono: '988 777 537' }) });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.deepEqual(r.cuerpo, { estado: 'enviado', nombre: 'Rosa Paga 537', compro: true, sinCampo: ['Tiempo del programa'], camposFallaron: false });
  const c = [...contactos.values()].find((x) => x.email === correo)!;
  assert.equal(c.phone, '+51988777537');
  assert.deepEqual(c.tags, ['compro']);
  assert.ok(pedidos.every((p) => p.token === `Bearer pit-${suya.location}`), 'habló con otra subcuenta');
  assert.deepEqual(c.customFields, [{ id: 'c537metodo', value: 'Stripe' }, { id: 'c537politica', value: 'Dos cuotas' }]);
  const [f] = await guardados(c.id);
  assert.equal(f.org_id, suya.org);
  assert.equal(f.respuestas.tiempo_del_programa, '06 meses', 'el campo que falta en GHL se perdió');
  assert.equal(f.enviado_por, suya.usuario);
  assert.ok(f.compro_el);
  assert.equal(f.modo, 'original');
});

test('con contactos de ese correo pregunta cuál es, primero el de la llamada, y no toca ninguno hasta que se elija', async () => {
  const correo = correoNuevo();
  const viejo = enGhl(suya.location, correo, { dateAdded: '2026-10-01T00:00:00.000Z', phone: '+51900000001' });
  const nuevo = enGhl(suya.location, correo, { dateAdded: '2026-12-01T00:00:00.000Z', phone: '+51900000002' });
  const l = (await unaFila<{ id: string }>(admin, `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, $3, 'Lead 537', $4) returning id`, [suya.org, suya.cuenta, viejo.id, correo]))!;
  await admin.query(`insert into negocio.respuestas_de_los_agentes (org_id, cuenta_id, contacto_id, sales_coach_ficha_de_lead_2) values ($1, $2, $3, '<p>x</p>')`, [suya.org, suya.cuenta, l.id]);
  const r = await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo) });
  assert.equal(r.cuerpo.estado, 'elegir');
  assert.deepEqual(r.cuerpo.candidatos.map((x: any) => [x.id, x.conLlamada]), [[viejo.id, true], [nuevo.id, false]]);
  assert.deepEqual([viejo.tags, nuevo.tags], [[], []]);
  assert.equal([...contactos.values()].filter((x) => x.email === correo).length, 2, 'creó otro contacto');

  const elegido = await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo), contacto: viejo.id });
  assert.equal(elegido.cuerpo.estado, 'enviado');
  assert.deepEqual([viejo.tags, nuevo.tags], [['compro'], []]);
});

test('el contacto elegido tiene que ser de ese correo y de esa subcuenta', async () => {
  const ajeno = enGhl(suya.location, correoNuevo(), { phone: '+51900000003' });
  assert.equal((await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correoNuevo()), contacto: ajeno.id })).estado, 400);
  const correo = correoNuevo();
  const deOtra = enGhl(otra.location, correo, { phone: '+51900000004' });
  assert.equal((await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo), contacto: deOtra.id })).estado, 400);
  assert.deepEqual([ajeno.tags, deOtra.tags], [[], []]);
});

test('un teléfono que ya es de otro lead no crea nada, y lo dice', async () => {
  enGhl(suya.location, correoNuevo(), { phone: '+51911222333' });
  const correo = correoNuevo();
  const r = await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo, { telefono: '+51911222333' }) });
  assert.equal(r.estado, 400);
  assert.match(r.cuerpo.detalle, /ya es de otro lead/);
  assert.ok(![...contactos.values()].some((c) => c.email === correo));
});

test('si ya tenía compro pregunta; con el visto bueno la quita y la pone, para que vuelva a disparar', async () => {
  const correo = correoNuevo();
  const c = enGhl(suya.location, correo, { tags: ['compro', 'otra'], phone: '+51900000005' });
  const r = await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo), contacto: c.id });
  assert.deepEqual(r.cuerpo, { estado: 'ya_compro', nombre: 'Lead 537' });
  assert.equal((await guardados(c.id)).length, 0);
  pedidos = [];
  assert.equal((await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo), contacto: c.id, repetir: true })).cuerpo.estado, 'enviado');
  assert.deepEqual(etiquetas(c.id), ['-compro', '+compro']);
  assert.ok(c.tags.includes('otra'));
  // Enseguida otra vez: no son dos compras.
  const doble = await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo), contacto: c.id, repetir: true });
  assert.equal(doble.estado, 400);
  assert.match(doble.cuerpo.detalle, /menos de un minuto/);
  assert.equal((await guardados(c.id)).length, 1);
});

test('si no se pudo quitar compro no dice que el Brief arrancó, y se puede reenviar', async () => {
  const correo = correoNuevo();
  const c = enGhl(suya.location, correo, { tags: ['compro'], phone: '+51900000010' });
  const cuerpo = { modo: 'original', respuestas: ORIGINAL(correo), contacto: c.id, repetir: true };
  fallaAlQuitar = 'compro';
  pedidos = [];
  try {
    assert.equal((await enviar(suya, cuerpo)).cuerpo.compro, false);
  } finally {
    fallaAlQuitar = null;
  }
  assert.ok(!etiquetas(c.id).includes('+compro'));
  assert.equal((await enviar(suya, cuerpo)).cuerpo.compro, true);
});

test('un contacto sin nombre en GoHighLevel lo dice, en vez de culpar a GoHighLevel', async () => {
  const correo = correoNuevo();
  const c = enGhl(suya.location, correo, { firstName: '', lastName: '', phone: '+51900000011' });
  const r = await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo), contacto: c.id });
  assert.equal(r.estado, 400);
  assert.match(r.cuerpo.detalle, /no tiene nombre/);
  assert.deepEqual(c.tags, []);
});

test('si la empresa cambió en otra pestaña no se envía nada', async () => {
  pedidos = [];
  const r = await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correoNuevo()), orgId: otra.org });
  assert.equal(r.estado, 400);
  assert.match(r.cuerpo.detalle, /cambió en otra pestaña/);
  assert.equal((await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correoNuevo()), orgId: undefined })).estado, 400);
  assert.equal(pedidos.length, 0);
});

test('dos envíos a la vez: pasa uno', async () => {
  const correo = correoNuevo();
  const c = enGhl(suya.location, correo, { phone: '+51900000006' });
  const r = await Promise.all([1, 2].map(() => enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo), contacto: c.id })));
  assert.equal((await guardados(c.id)).length, 1, JSON.stringify(r.map((x) => x.cuerpo)));
});

test('si GoHighLevel no acepta la etiqueta lo dice, y se puede reenviar en el acto', async () => {
  const correo = correoNuevo();
  const c = enGhl(suya.location, correo, { phone: '+51900000007' });
  fallaLaEtiqueta = 'compro';
  try {
    const r = await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo), contacto: c.id });
    assert.equal(r.cuerpo.compro, false);
  } finally {
    fallaLaEtiqueta = null;
  }
  assert.equal((await guardados(c.id))[0].compro_el, null);
  assert.equal((await enviar(suya, { modo: 'original', respuestas: ORIGINAL(correo), contacto: c.id })).cuerpo.compro, true);
});

test('lo que falta o está mal no llega a GoHighLevel', async () => {
  pedidos = [];
  const r = await enviar(suya, { modo: 'original', respuestas: { nombre: ' ', correo: 'no-es', telefono: '12', metodo_de_pago: 'Efectivo' } });
  assert.deepEqual(Object.keys(r.cuerpo.errores).sort(), ['correo', 'metodo_de_pago', 'nombre', 'telefono']);
  assert.equal((await enviar(suya, { modo: 'cualquiera', respuestas: {} })).estado, 400);
  assert.equal(pedidos.length, 0);
});

test('el cliente final no lo envía, quien entró a mirarlo tampoco, y el test es sólo de ARIA', async () => {
  const cuerpo = { modo: 'original', respuestas: ORIGINAL(correoNuevo()) };
  pedidos = [];
  assert.equal((await enviar({ sesion: clienteFinal, org: suya.org }, cuerpo)).estado, 403);
  const cuentaDelCliente = (await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and not es_por_omision`, [suya.org]))!.id;
  await admin.query(`update identidad.sesiones set cuenta_activa = $2 where usuario_id = $1`, [suya.usuario, cuentaDelCliente]);
  try {
    assert.equal((await enviar(suya, cuerpo)).estado, 403);
  } finally {
    await admin.query(`update identidad.sesiones set cuenta_activa = null where usuario_id = $1`, [suya.usuario]);
  }
  assert.equal((await enviar(suya, { modo: 'test', respuestas: TEST(correoNuevo(), '+51900000008') })).estado, 403);
  assert.equal(pedidos.length, 0);
});

test('otra empresa no ve los envíos', async () => {
  const ver = (e: Empresa) => conOrganizacion(ambitoDeUnCliente(e.org, e.cuenta), () => datos().selectFrom('formularios_de_cliente').select('org_id').execute());
  assert.ok((await ver(suya)).length > 0);
  assert.deepEqual(await ver(otra), []);
});

test('el test de ARIA: los agentes reciben sus datos y el Research arranca solo, una vez, al terminar el Brief', async () => {
  const correo = correoNuevo();
  const r = await enviar(aria, { modo: 'test', respuestas: TEST(correo, '+51900000009') });
  assert.equal(r.cuerpo.estado, 'enviado', JSON.stringify(r.cuerpo));
  const c = [...contactos.values()].find((x) => x.email === correo)!;
  assert.deepEqual(etiquetas(c.id), ['+test', '+compro'], 'la marca del test tiene que ir antes');
  assert.ok(!pedidos.some((p) => p.metodo === 'PUT' && p.ruta === `/contacts/${c.id}`), 'el test escribió datos de pago');

  const i = inquilinoDe(aria, true);
  const abrir = async (agente: string) => (await herramienta(i, 'abrir_corrida', { agente, ghl_contact_id: c.id, clave_de_idempotencia: `${agente}:537:${randomUUID()}` })).corrida_id as string;
  const brief = await abrir('brief');
  const d = (await datosDelTest(i, brief, 'brief'))!;
  assert.equal(d.respuestas['A quién le vende'], 'Adultos mayores');
  assert.match(d.que_hacer, /no falles la corrida/);
  assert.ok(!JSON.stringify(d).includes(correo) && !JSON.stringify(d).includes('900000009'), 'le llegó el correo o el teléfono');
  assert.equal(await datosDelTest(i, brief, 'sales_coach'), null);

  // Antes de guardar su ficha no pasa nada.
  assert.equal(await pasarAlResearch(i, brief), 'no_toca');
  assert.equal((await herramienta(i, 'guardar_respuesta', { corrida_id: brief, html: '<div class="hoja" id="ficha-de-cliente"><p>FICHA 537</p></div>' })).ok, true);
  c.tags.push('research-iniciar'); // quedó de otra demostración: ponerla sin quitarla no dispararía nada
  pedidos = [];
  fallaLaEtiqueta = 'research-iniciar';
  try {
    assert.equal(await pasarAlResearch(i, brief, undefined, [1]), 'fallo');
    assert.equal(etiquetas(c.id).filter((e) => e === '+research-iniciar').length, 2, 'no insistió');
  } finally {
    fallaLaEtiqueta = null;
  }
  pedidos = [];
  assert.equal(await pasarAlResearch(i, brief), 'disparado', 'un fallo de GHL lo dejó tomado para siempre');
  assert.deepEqual(etiquetas(c.id), ['-research-iniciar', '+research-iniciar']);
  assert.equal(await pasarAlResearch(i, brief), 'no_toca', 'lo disparó dos veces');

  const corridaDelResearch = await abrir('research');
  const research = (await datosDelTest(i, corridaDelResearch, 'research'))!;
  assert.doesNotMatch(research.que_hacer, /ESTA CORRIDA ES DE ANTES/);
  assert.equal(research.respuestas['País y ciudad donde vende'], 'Perú, Lima');
  assert.match(research.que_hacer, /MODO PERSONAS/);
  assert.ok(await datosDelTest(i, await abrir('estratega'), 'estratega'));
  // El mismo día: un disparo doble de esta demostración termina, uno que falló o el de una demostración nueva se reabre.
  const deAntes = async () => /ESTA CORRIDA ES DE ANTES/.test((await datosDelTest(i, corridaDelResearch, 'research'))!.que_hacer);
  const dejar = (estado: string) => admin.query(`update negocio.corridas_de_agente set estado = $2, terminada_el = now() where id = $1`, [corridaDelResearch, estado]);
  await dejar('lista');
  assert.equal(await deAntes(), false);
  await dejar('fallida');
  assert.equal(await deAntes(), true);
  await dejar('lista');
  await admin.query(`update negocio.corridas_de_agente set abierta_el = abierta_el - interval '1 hour' where id = $1`, [corridaDelResearch]);
  assert.equal(await deAntes(), true);

  // Si después paga de verdad, sus agentes trabajan como siempre.
  await admin.query(`update negocio.formularios_de_cliente set enviado_el = enviado_el - interval '1 hour' where org_id = $1 and respuestas ->> 'correo' = $2`, [aria.org, correo]);
  assert.deepEqual([...c.tags].sort(), ['compro', 'research-iniciar', 'test']);
  assert.equal((await enviar(aria, { modo: 'original', respuestas: ORIGINAL(correo), contacto: c.id, repetir: true })).cuerpo.estado, 'enviado');
  assert.deepEqual(c.tags, ['compro'], 'su Welcome no volvería a disparar al Research');
  const real = await abrir('brief');
  assert.equal(await datosDelTest(i, real, 'brief'), null);
  assert.equal((await herramienta(i, 'guardar_respuesta', { corrida_id: real, html: '<div class="hoja" id="ficha-de-cliente"><p>FICHA 537 b</p></div>' })).ok, true);
  assert.equal(await pasarAlResearch(i, real), 'no_toca', 'un cliente real pasó al Research sin llenar su Welcome');
});
