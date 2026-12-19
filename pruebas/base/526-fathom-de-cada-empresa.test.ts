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
//   · ARIA no cambia: sin `?empresa=` lo cubren la 437 y la 439, y el panel no le muestra el bloque;
//   · un COMPRADOR que activó su Welcome (tanda G: es usuario de la empresa, con el correo del lead) no es del equipo:
//     si no, la próxima llamada de venta con él quedaba sin lead — mutación: no excluir a los compradores.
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
import { direccionDelWebhookDeFathom, fathomDeLaEmpresa } from '../../lib/fathom/deLaEmpresa.ts';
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
let cuentaDos: string;
/** Lo que el GHL de cada subcuenta (por su token) tiene: correo → contacto. */
let enGhl: Record<string, Record<string, { id: string; email: string; firstName: string; lastName: string }>> = {};
/** Los tokens que GHL rechaza (revocados allá, sin que la base lo sepa). */
let rechazados = new Set<string>();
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
  for (const tabla of ['usuarios_roles', 'usuarios_cuentas']) {
    await admin.query(`delete from identidad.${tabla} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  }
  await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.cuentas_credenciales where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.cuentas where org_id = $1 and not es_por_omision`, [o.id]);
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

  // Una segunda cuenta de la empresa (otro cliente suyo), con su propia subcuenta y su propio token.
  const dos = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug, crm, crm_cuenta_id) values ($1, 'Segunda 526', 'segunda-526', 'ghl', 'loc526DosAbCdEfGhIj') returning id`,
    [org],
  );
  assert.ok(dos);
  cuentaDos = dos.id;
  await admin.query(
    `insert into identidad.cuentas_credenciales (org_id, cuenta_id, crm_token_cifrado, crm_estado) values ($1, $2, $3, 'activa')`,
    [org, cuentaDos, cifrar('pit-526-dos')],
  );

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith(GHL)) throw new Error(`fetch inesperado: ${u}`);
    const headers = new Headers(init?.headers);
    const metodo = init?.method ?? 'GET';
    const ruta = u.slice(GHL.length);
    const autorizacion = headers.get('authorization');
    pedidos.push({ metodo, ruta, autorizacion });
    const json = (estado: number, c: unknown) => new Response(JSON.stringify(c), { status: estado, headers: { 'content-type': 'application/json' } });
    const token = (autorizacion ?? '').replace(/^Bearer /, '');
    if (rechazados.has(token)) return json(401, { message: 'token revocado' });
    const delToken = enGhl[token] ?? {};
    if (metodo === 'POST' && ruta === '/contacts/search') {
      const correo = (JSON.parse(String(init?.body)) as { filters: { value: string }[] }).filters[0]!.value;
      return json(200, { contacts: delToken[correo] ? [delToken[correo]] : [] });
    }
    const uno = ruta.match(/^\/contacts\/([^/?]+)$/);
    if (metodo === 'GET' && uno) {
      const c = Object.values(delToken).find((x) => x.id === decodeURIComponent(uno[1]!));
      return c ? json(200, { contact: { ...c, tags: [] } }) : json(404, { message: 'no existe' });
    }
    return json(200, { tags: ['asistio'] });
  }) as typeof fetch;
});

afterEach(() => {
  pedidos = [];
  enGhl = {};
  rechazados = new Set();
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

async function lead(email: string, nombre: string, enLaCuenta = cuenta): Promise<string> {
  const f = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email, alta_en_el_crm)
     values ($1, $2, $3, $4, $5, now() - interval '1 day') returning id`,
    [org, enLaCuenta, `ghl526-${randomUUID().slice(0, 8)}`, nombre, email],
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

test('una empresa con varios clientes: la llamada va a la cuenta de SU lead, y «asistio» a SU subcuenta', async () => {
  const correo = `lead-526f-${randomUUID().slice(0, 6)}@cliente.test`;
  const contactoId = await lead(correo, 'Fede Seis', cuentaDos);
  const g = grabacion(correo, 'Fede Seis - Quantum');
  const r = await enviar(g, direccionDelWebhookDeFathom(org, 'https://app.ejemplo.test'));
  assert.equal(r.cuerpo.estado, 'guardada', JSON.stringify(r.cuerpo));
  const rec = await unaFila<{ cuenta_id: string; contacto_id: string; llamada_id: string }>(
    admin,
    `select cuenta_id, contacto_id, llamada_id from negocio.recepciones_de_fathom where recording_id = $1`,
    [g.recording_id],
  );
  assert.equal(rec?.contacto_id, contactoId);
  assert.equal(rec?.cuenta_id, cuentaDos, 'la recepción no quedó en la cuenta del lead');
  const llamada = await unaFila<{ cuenta_id: string }>(admin, `select cuenta_id from negocio.llamadas where id = $1`, [rec?.llamada_id]);
  assert.equal(llamada?.cuenta_id, cuentaDos, 'la llamada no quedó en la cuenta del lead');
  const etiquetas = pedidos.filter((p) => p.metodo === 'POST' && p.ruta.endsWith('/tags'));
  assert.equal(etiquetas.length, 1);
  assert.equal(etiquetas[0]?.autorizacion, 'Bearer pit-526-dos', '«asistio» no fue a la subcuenta del lead');
});

test('un lead que sólo está en el GHL de otro cliente de la empresa se trae a ESA cuenta', async () => {
  const correo = `lead-526g-${randomUUID().slice(0, 6)}@cliente.test`;
  const ghlId = `ghl526g-${randomUUID().slice(0, 8)}`;
  enGhl = { 'pit-526-dos': { [correo]: { id: ghlId, email: correo, firstName: 'Gabi', lastName: 'Siete' } } };
  const g = grabacion(correo, 'Gabi Siete - Quantum');
  const r = await enviar(g, direccionDelWebhookDeFathom(org, 'https://app.ejemplo.test'));
  assert.equal(r.cuerpo.estado, 'guardada', JSON.stringify(r.cuerpo));
  const traido = await unaFila<{ id: string; cuenta_id: string }>(admin, `select id, cuenta_id from negocio.contactos where ghl_contact_id = $1`, [ghlId]);
  assert.equal(traido?.cuenta_id, cuentaDos, 'el lead se trajo a otra cuenta');
  const rec = await unaFila<{ contacto_id: string; cuenta_id: string }>(
    admin,
    `select contacto_id, cuenta_id from negocio.recepciones_de_fathom where recording_id = $1`,
    [g.recording_id],
  );
  assert.equal(rec?.contacto_id, traido?.id);
  assert.equal(rec?.cuenta_id, cuentaDos);
  // Se buscó primero en la cuenta por omisión (no estaba) y después en la segunda.
  const busquedas = pedidos.filter((p) => p.ruta === '/contacts/search').map((p) => p.autorizacion);
  assert.deepEqual(busquedas, ['Bearer pit-526', 'Bearer pit-526-dos']);
});

test('si el GHL de la cuenta por omisión falla, se sigue buscando en los demás clientes y queda anotado', async () => {
  const correo = `lead-526h-${randomUUID().slice(0, 6)}@cliente.test`;
  const ghlId = `ghl526h-${randomUUID().slice(0, 8)}`;
  rechazados = new Set(['pit-526']);
  enGhl = { 'pit-526-dos': { [correo]: { id: ghlId, email: correo, firstName: 'Hugo', lastName: 'Ocho' } } };
  const g = grabacion(correo, 'Hugo Ocho - Quantum');
  const r = await enviar(g, direccionDelWebhookDeFathom(org, 'https://app.ejemplo.test'));
  assert.equal(r.cuerpo.estado, 'guardada', 'un token roto de la cuenta por omisión dejó sin buscar a los demás clientes');
  const rec = await unaFila<{ cuenta_id: string; resultado_en_ghl: string }>(
    admin,
    `select cuenta_id, resultado_en_ghl from negocio.recepciones_de_fathom where recording_id = $1`,
    [g.recording_id],
  );
  assert.equal(rec?.cuenta_id, cuentaDos);
  assert.match(rec?.resultado_en_ghl ?? '', /busqueda_fallo/, 'el fallo de la cuenta por omisión no quedó anotado');
  assert.match(rec?.resultado_en_ghl ?? '', /traido_de_ghl/);
});

test('un comprador que activó su Welcome no es del equipo de la empresa (la próxima llamada con él tiene lead)', async () => {
  // Lo que deja la activación (`lib/welcome/activar.ts`): su cuenta de nivel 3, su usuario limitado con el correo del
  // lead y el vínculo. Armado a mano: acá importa el equipo, no la activación (la prueban la 529 y la 530).
  const correo = `comprador-526-${randomUUID().slice(0, 6)}@cliente526.test`;
  const lead = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, $3, 'Comprador 526', $4) returning id`,
    [org, cuenta, `ghl526comprador${randomUUID().slice(0, 6)}`, correo],
  );
  assert.ok(lead);
  const suya = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug) values ($1, 'Comprador 526', 'comprador-526') returning id`,
    [org],
  );
  assert.ok(suya);
  const u = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, email, password_hash, limitado_a_cuentas) values ($1, 'Comprador 526', $2, $3, true) returning id`,
    [org, correo, hashear('una-clave-del-comprador-526')],
  );
  assert.ok(u);
  await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [org, u.id, suya.id]);

  const equipo = async () => ((await conIdentidad((db) => fathomDeLaEmpresa(db, org)))?.equipo ?? []).map((m) => m.email);
  // Sin el vínculo es un cliente final más: hoy cuenta como usuario de la empresa (no se cambia acá).
  assert.ok((await equipo()).includes(correo));
  await admin.query(
    `insert into identidad.compradores (org_id, cuenta_id, cuenta_vendedora_id, contacto_id) values ($1, $2, $3, $4)`,
    [org, suya.id, cuenta, lead.id],
  );
  const conVinculo = await equipo();
  assert.ok(!conVinculo.includes(correo), 'el comprador cuenta como equipo: su próxima llamada de venta queda «sin_lead»');
  assert.ok(conVinculo.includes(closer), 'el closer dejó de ser del equipo');
});
