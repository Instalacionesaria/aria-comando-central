// EL FATHOM DE CADA EMPRESA (143, tanda F2 del nivel 2). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-17)
//
// Decisión del usuario: cada empresa de nivel 2 tiene su propio Fathom. Su webhook es
// `/api/fathom/webhook?empresa=[org]&clave=[firma de la dirección]`, y con él:
//
//   · una dirección con la clave cambiada o una empresa inventada es 403 — mutación: no comparar la clave;
//   · la firma se comprueba con el secreto de ESA empresa, no con el de ARIA — mutación: usar el de Vercel;
//   · una empresa inactiva no recibe — mutación: no mirar `activa`;
//   · la llamada se guarda en la cuenta de ESA empresa, su equipo son SUS usuarios (el closer no es el lead) y
//     «asistio» se pone en SU subcuenta con SU token;
//   · el título de venta termina en SU sufijo: «- ARIA» no es venta para una empresa con otro — mutación: ignorar el
//     sufijo;
//   · ARIA no cambia: sin `?empresa=` lo cubren la 437 y la 439, y el panel no le muestra el bloque.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes, conIdentidad } from '../../lib/datos/capa.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { hashear } from '../../lib/datos/hash.ts';
import { firmarComoFathom, type FathomMeeting } from '../../lib/analizadores/nucleo/fathom.ts';
import { direccionDelWebhookDeFathom } from '../../lib/fathom/deLaEmpresa.ts';
import { fathomDelPanel } from '../../lib/panelMcp/integracion.ts';
import { POST as recibir } from '../../app/api/fathom/webhook/route.ts';

const SLUG = 'mu-526';
const SECRETO = `whsec_${randomBytes(24).toString('base64')}`;
const SECRETO_DE_ARIA = `whsec_${randomBytes(24).toString('base64')}`;
const LOCATION = 'loc526AbCdEfGhIjKlMn';
const BASE_DE_IDS = 526_000_000_000 + Math.floor(Math.random() * 1_000_000) * 1000;
const GHL = 'https://services.leadconnectorhq.com';

let admin: Client;
let org: string;
let cuenta: string;
let closer: string;
let siguienteId = BASE_DE_IDS;
let secretoPrevio: string | undefined;
let pedidos: { metodo: string; ruta: string; autorizacion: string | null }[] = [];
const fetchOriginal = globalThis.fetch;

async function limpiar(): Promise<void> {
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  for (const tabla of ['transcripciones', 'llamadas', 'recepciones_de_fathom', 'contactos']) {
    await admin.query(`delete from negocio.${tabla} where org_id = $1`, [o.id]);
  }
  await admin.query(`delete from identidad.usuarios_roles where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

before(async () => {
  admin = await conectar('admin');
  secretoPrevio = process.env.FATHOM_SECRETO_WEBHOOK;
  process.env.FATHOM_SECRETO_WEBHOOK = SECRETO_DE_ARIA;
  await limpiar();
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Mu 526', $1, 'America/Lima') returning id`,
    [SLUG],
  );
  assert.ok(o);
  org = o.id;
  const c = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]);
  assert.ok(c);
  cuenta = c.id;
  await admin.query(`update identidad.cuentas set crm = 'ghl', crm_cuenta_id = $2 where id = $1`, [cuenta, LOCATION]);
  await admin.query(
    `insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id, fathom_secreto_cifrado, fathom_sufijo)
     values ($1, $2, 'activa', $3, $4, 'Quantum')`,
    [org, cifrar('pit-526'), LOCATION, cifrar(SECRETO)],
  );
  closer = `closer-526-${randomUUID().slice(0, 6)}@mu526.test`;
  await admin.query(`insert into identidad.usuarios (org_id, nombre, email, password_hash) values ($1, 'Closer 526', $2, $3)`, [
    org,
    closer,
    hashear('una-clave-de-prueba-526'),
  ]);

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith(GHL)) throw new Error(`fetch inesperado: ${u}`);
    const headers = new Headers(init?.headers);
    pedidos.push({ metodo: init?.method ?? 'GET', ruta: u.slice(GHL.length), autorizacion: headers.get('authorization') });
    return new Response(JSON.stringify({ tags: ['asistio'] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
});

afterEach(() => {
  pedidos = [];
});

after(async () => {
  try {
    globalThis.fetch = fetchOriginal;
    await limpiar();
  } finally {
    if (secretoPrevio === undefined) delete process.env.FATHOM_SECRETO_WEBHOOK;
    else process.env.FATHOM_SECRETO_WEBHOOK = secretoPrevio;
    await cerrarTodo();
    await cerrarClientes();
  }
});

async function lead(email: string, nombre: string): Promise<string> {
  const f = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email, alta_en_el_crm)
     values ($1, $2, $3, $4, $5, now() - interval '1 day') returning id`,
    [org, cuenta, `ghl526-${randomUUID().slice(0, 8)}`, nombre, email],
  );
  assert.ok(f);
  return f.id;
}

function grabacion(correo: string, titulo: string): FathomMeeting {
  const inicio = new Date(Date.now() - 2 * 3600 * 1000);
  const fin = new Date(inicio.getTime() + 30 * 60 * 1000);
  return {
    title: titulo,
    meeting_title: titulo,
    recording_id: siguienteId++,
    share_url: 'https://fathom.video/share/526',
    created_at: fin.toISOString(),
    recording_start_time: inicio.toISOString(),
    recording_end_time: fin.toISOString(),
    recorded_by: { name: 'Closer', email: closer, email_domain: 'mu526.test' },
    calendar_invitees: [
      { name: 'Closer', email: closer, is_external: false },
      { name: 'Lead', email: correo, is_external: true },
    ],
    transcript: [{ speaker: { display_name: 'Lead', matched_calendar_invitee_email: correo }, text: 'Quiero crecer', timestamp: '00:00:03' }],
  };
}

async function enviar(cuerpo: unknown, direccion: string, secreto = SECRETO): Promise<{ estado: number; cuerpo: Record<string, unknown> }> {
  const texto = JSON.stringify(cuerpo);
  const id = `msg_${randomUUID()}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const r = await recibir(
    new Request(direccion, {
      method: 'POST',
      headers: { 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': firmarComoFathom(secreto, id, ts, texto) },
      body: texto,
    }),
  );
  return { estado: r.status, cuerpo: (await r.json()) as Record<string, unknown> };
}

const recepcion = (recordingId: number) =>
  unaFila<{ org_id: string; estado: string; contacto_id: string | null; llamada_id: string | null; resultado_en_ghl: string | null }>(
    admin,
    `select org_id, estado, contacto_id, llamada_id, resultado_en_ghl from negocio.recepciones_de_fathom where recording_id = $1`,
    [recordingId],
  );

test('la dirección de la empresa: con la clave cambiada o la empresa inventada, 403', async () => {
  const buena = direccionDelWebhookDeFathom(org, 'https://app.ejemplo.test');
  assert.match(buena, new RegExp(`/api/fathom/webhook\\?empresa=${org}&clave=[A-Za-z0-9_-]+$`));
  const correo = `lead-526a-${randomUUID().slice(0, 6)}@cliente.test`;
  await lead(correo, 'Ana Uno');
  const g = grabacion(correo, 'Ana Uno - Quantum');

  const cambiada = buena.replace(/clave=([A-Za-z0-9_-])/, (_m, c: string) => `clave=${c === 'A' ? 'B' : 'A'}`);
  assert.equal((await enviar(g, cambiada)).estado, 403, 'una clave cambiada pasó');
  const otraEmpresa = buena.replace(org, randomUUID());
  assert.equal((await enviar(g, otraEmpresa)).estado, 403, 'la clave de una empresa abrió la de otra');
  assert.equal((await enviar(g, `https://app.ejemplo.test/api/fathom/webhook?empresa=${org}`)).estado, 403, 'sin clave pasó');
  assert.ok(!(await recepcion(g.recording_id as number)), 'algo se guardó');
});

test('la firma es la del secreto de ESA empresa: el de ARIA no sirve', async () => {
  const correo = `lead-526b-${randomUUID().slice(0, 6)}@cliente.test`;
  await lead(correo, 'Beto Dos');
  const g = grabacion(correo, 'Beto Dos - Quantum');
  const r = await enviar(g, direccionDelWebhookDeFathom(org, 'https://app.ejemplo.test'), SECRETO_DE_ARIA);
  assert.equal(r.estado, 403, 'el secreto de ARIA abrió el webhook de una empresa');
});

test('una venta de la empresa se guarda en SU cuenta, con SU equipo, y «asistio» va a SU subcuenta', async () => {
  const correo = `lead-526c-${randomUUID().slice(0, 6)}@cliente.test`;
  const contactoId = await lead(correo, 'Carla Tres');
  const g = grabacion(correo, 'Carla Tres - Quantum');
  const r = await enviar(g, direccionDelWebhookDeFathom(org, 'https://app.ejemplo.test'));
  assert.equal(r.estado, 200);
  assert.equal(r.cuerpo.estado, 'guardada', JSON.stringify(r.cuerpo));
  const rec = await recepcion(g.recording_id as number);
  assert.equal(rec?.org_id, org, 'la llamada no quedó en la empresa');
  assert.equal(rec?.contacto_id, contactoId, 'la llamada no quedó en el lead (¿el closer se tomó por el lead?)');
  assert.ok(rec?.llamada_id);
  // El que grabó es del equipo de ESA empresa: la llamada queda a su nombre.
  const llamada = await unaFila<{ persona: string | null }>(
    admin,
    `select u.email as persona from negocio.llamadas l left join identidad.usuarios u on u.id = l.persona_id where l.id = $1`,
    [rec?.llamada_id],
  );
  assert.equal(llamada?.persona, closer, 'la llamada no quedó a nombre del closer de la empresa');
  const etiquetas = pedidos.filter((p) => p.metodo === 'POST' && p.ruta.endsWith('/tags'));
  assert.equal(etiquetas.length, 1, 'no se puso «asistio»');
  assert.equal(etiquetas[0]?.autorizacion, 'Bearer pit-526', '«asistio» no fue con el token de la empresa');
});

test('el título de venta termina en SU sufijo: «- ARIA» no es venta para la empresa', async () => {
  const correo = `lead-526d-${randomUUID().slice(0, 6)}@cliente.test`;
  await lead(correo, 'Dani Cuatro');
  const g = grabacion(correo, 'Dani Cuatro - ARIA');
  const r = await enviar(g, direccionDelWebhookDeFathom(org, 'https://app.ejemplo.test'));
  assert.equal(r.cuerpo.estado, 'no_es_venta');
  const rec = await unaFila<{ motivo: string }>(admin, `select motivo from negocio.recepciones_de_fathom where recording_id = $1`, [g.recording_id]);
  assert.match(rec?.motivo ?? '', /- Quantum/);
});

test('una empresa inactiva no recibe', async () => {
  const correo = `lead-526e-${randomUUID().slice(0, 6)}@cliente.test`;
  await lead(correo, 'Eva Cinco');
  await admin.query(`update identidad.organizaciones set activa = false where id = $1`, [org]);
  try {
    const r = await enviar(grabacion(correo, 'Eva Cinco - Quantum'), direccionDelWebhookDeFathom(org, 'https://app.ejemplo.test'));
    assert.equal(r.estado, 403);
  } finally {
    await admin.query(`update identidad.organizaciones set activa = true where id = $1`, [org]);
  }
});

test('el panel: la empresa ve su Fathom (la dirección, sólo quien edita); ARIA no ve el bloque', async () => {
  const conEditar = await conIdentidad((db) => fathomDelPanel(db, org, true));
  assert.equal(conEditar?.estado, 'activa');
  assert.equal(conEditar?.sufijo, 'Quantum');
  assert.match(conEditar?.direccion ?? '', /empresa=.*&clave=/);
  const sinEditar = await conIdentidad((db) => fathomDelPanel(db, org, false));
  assert.equal(sinEditar?.direccion, null, 'el cliente final ve la dirección con su clave');
  const principal = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where es_principal`);
  assert.ok(principal);
  assert.equal(await conIdentidad((db) => fathomDelPanel(db, principal.id, true)), null);
});
