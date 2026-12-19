// EL FLUJO DEL NIVEL 2, DE PUNTA A PUNTA (tanda F, 2026-12-17). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO
//
// El recorrido de una empresa de nivel 2, simulado: los «agentes» son las mismas llamadas a las herramientas del ARIA
// MCP que hacen los agentes de GHL (`ejecutarHerramienta`, como un inquilino de esa empresa), GHL es un `fetch` falso y
// Fathom manda su envío firmado a la dirección de la empresa.
//
//   1. llega el lead con su cuadrante → el Sales Assistant guarda la ficha 1;
//   2. la llamada de venta llega por el Fathom de la empresa → queda en SU lead, con «asistio» en SU subcuenta;
//   3. el Sales Coach lee esa llamada y guarda la ficha 2;
//   4. el Brief recibe el enlace del onboarding de la plataforma (no welcome) para ese lead;
//   5. el comprador activa su Welcome con ese enlace (tanda G: su cuenta de nivel 3 y su sesión), abre `/welcome` con
//      lo de su llamada prerrellenado y lo envía → los campos y «research-iniciar» en SU subcuenta, y queda en solo
//      lectura;
//   6. el Research y el Estratega leen la ficha de cliente 2 del onboarding;
//   7. el panel lo ve: la llamada, el onboarding escrito en GHL.
//
// Y los casos donde falta lo del anterior (decisión del usuario: ningún agente se detiene). La base no los frena; los
// `.md` de la tanda F3 dicen qué hacer con lo que falta:
//   · el Sales Coach sin grabación guarda su ficha;
//   · el Brief sin ficha del lead ni llamada guarda su ficha;
//   · el Research sin onboarding lee las fichas que hay (la ficha 2 vuelve vacía con su motivo, no con un error).
//
// Todo en una empresa, nunca en ARIA: cada fila nueva lleva el `org_id` de la empresa.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { conOrganizacion } from '../../lib/datos/contexto.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { hashear } from '../../lib/datos/hash.ts';
import { firmarComoFathom } from '../../lib/analizadores/nucleo/fathom.ts';
import { direccionDelWebhookDeFathom } from '../../lib/fathom/deLaEmpresa.ts';
import { ejecutarHerramienta } from '../../lib/mcp/ejecutar.ts';
import type { InquilinoDelMcp } from '../../lib/mcp/inquilino.ts';
import { ONBOARDING_DE_ARIA, enlaceDelOnboardingDeLaCorrida } from '../../lib/onboarding/enlaceDelExpediente.ts';
import { ambitoDeUnCliente } from '../../lib/negocio/ambitoDelCliente.ts';
import { fathomDeLaEmpresa30, loDeLaCuenta, onboardingsDelPanel } from '../../lib/panelMcp/actividad.ts';
import { POST as fathom } from '../../app/api/fathom/webhook/route.ts';
import { POST as activarWelcome } from '../../app/api/welcome/activar/[token]/route.ts';
import { GET as abrirWelcome, POST as enviarWelcome } from '../../app/api/welcome/route.ts';
import { COOKIE_SESION } from '../../lib/autorizacion/cookie.ts';
import { DOMINIO } from '../apoyo/closer.ts';

const SLUG = 'mu-528';
const LOCATION = 'loc528AbCdEfGhIjKlMn';
const SECRETO = `whsec_${randomBytes(24).toString('base64')}`;
const GHL = 'https://services.leadconnectorhq.com';
const fetchOriginal = globalThis.fetch;

let admin: Client;
let org: string;
let cuenta: string;
let closer: string;
let inquilino: InquilinoDelMcp;
let pedidos: { metodo: string; ruta: string; autorizacion: string | null; cuerpo: unknown }[] = [];

async function limpiar(): Promise<void> {
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  for (const t of [
    'onboardings',
    'respuestas_de_los_agentes',
    'acciones_externas',
    'fuentes_publicas',
    'eventos',
    'corridas_de_agente',
    'transcripciones',
    'llamadas',
    'recepciones_de_fathom',
    'contactos',
    'campos_del_crm',
    'carpetas_del_crm',
  ]) {
    await admin.query(`delete from negocio.${t} where org_id = $1`, [o.id]);
  }
  // El comprador que activó su Welcome (tanda G): su sesión, su rol, su pestaña y su cuenta. El vínculo se fue con el lead.
  await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  for (const tabla of ['usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) {
    await admin.query(`delete from identidad.${tabla} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  }
  await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

before(async () => {
  // El origen de la aplicación: la activación y `/api/welcome` lo verifican, como el login.
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Mu 528', $1, 'America/Lima') returning id`,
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
    [org, cifrar('pit-528'), LOCATION, cifrar(SECRETO)],
  );
  closer = `closer-528-${randomUUID().slice(0, 6)}@mu528.test`;
  const u = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, email, password_hash) values ($1, 'Closer 528', $2, $3) returning id`,
    [org, closer, hashear('una-clave-de-prueba-528')],
  );
  assert.ok(u);
  // Un par de campos del snapshot, para que el onboarding tenga dónde escribir.
  await admin.query(`insert into negocio.carpetas_del_crm (org_id, cuenta_id, carpeta_id, nombre) values ($1, $2, 'carpeta-528', 'Brief')`, [org, cuenta]);
  await admin.query(
    `insert into negocio.campos_del_crm (org_id, cuenta_id, campo_id, nombre, carpeta_id, tipo, posicion, clave)
     values ($1, $2, 'c528rubro', 'brief_rubro', 'carpeta-528', 'SINGLE_OPTIONS', 1, 'contact.brief_rubro'),
            ($1, $2, 'c528fact', 'brief_facturacion_actual', 'carpeta-528', 'NUMERICAL', 2, 'contact.brief_facturacion_actual')`,
    [org, cuenta],
  );
  inquilino = {
    conexionId: '00000000-0000-4000-8000-000000000528',
    usuarioId: u.id,
    orgId: org,
    cuentaId: cuenta,
    locationId: LOCATION,
    limitado: false,
    esDeLaPrincipal: false,
  };

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u2 = String(url);
    if (!u2.startsWith(GHL)) throw new Error(`fetch inesperado: ${u2}`);
    pedidos.push({
      metodo: init?.method ?? 'GET',
      ruta: u2.slice(GHL.length),
      autorizacion: new Headers(init?.headers).get('authorization'),
      cuerpo: init?.body ? JSON.parse(String(init.body)) : null,
    });
    return new Response(JSON.stringify({ ok: true, contact: {}, tags: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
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

/** Un lead que llegó desde GHL con su cuadrante (el calificador del snapshot): ya tiene inputs. */
async function lead(nombre: string, correo: string): Promise<{ id: string; ghl: string }> {
  const ghl = `ghl528-${randomUUID().slice(0, 8)}`;
  const f = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email, alta_en_el_crm, cuadrante)
     values ($1, $2, $3, $4, $5, now() - interval '2 days', 'valida') returning id`,
    [org, cuenta, ghl, nombre, correo],
  );
  assert.ok(f);
  return { id: f.id, ghl };
}

async function herramienta(nombre: string, args: Record<string, unknown>): Promise<Record<string, any>> {
  const r = await ejecutarHerramienta(nombre, args, inquilino);
  assert.ok(r.ok, `${nombre} falló: ${r.ok ? '' : `${r.codigo} ${r.error}`}`);
  return r.valor as Record<string, any>;
}

async function abrir(agente: string, ghl: string): Promise<string> {
  const v = await herramienta('abrir_corrida', { agente, ghl_contact_id: ghl, clave_de_idempotencia: `${agente}:528:${randomUUID()}` });
  assert.ok(v.corrida_id, JSON.stringify(v));
  return v.corrida_id as string;
}

async function guardar(corrida: string, html: string): Promise<void> {
  const v = await herramienta('guardar_respuesta', { corrida_id: corrida, html });
  assert.equal(v.ok, true, JSON.stringify(v));
}

test('el flujo feliz de una empresa: SA → Fathom → Coach → Brief → onboarding → Research y Estratega → panel', async () => {
  const correo = `lead-528-${randomUUID().slice(0, 6)}@cliente.test`;
  const l = await lead('Rosa Ocho', correo);

  // 1 · Sales Assistant.
  const sa = await abrir('sales_assistant', l.ghl);
  await guardar(sa, '<p>FICHA-1-528</p>');

  // 2 · La llamada de venta, por el Fathom de la empresa.
  const inicio = new Date(Date.now() - 3600 * 1000);
  const grabacion = {
    title: 'Rosa Ocho - Quantum',
    meeting_title: 'Rosa Ocho - Quantum',
    recording_id: 528_000_000_000 + Math.floor(Math.random() * 1_000_000),
    share_url: 'https://fathom.video/share/528',
    created_at: new Date(inicio.getTime() + 1800 * 1000).toISOString(),
    recording_start_time: inicio.toISOString(),
    recording_end_time: new Date(inicio.getTime() + 1800 * 1000).toISOString(),
    recorded_by: { name: 'Closer', email: closer, email_domain: 'mu528.test' },
    calendar_invitees: [
      { name: 'Closer', email: closer, is_external: false },
      { name: 'Rosa', email: correo, is_external: true },
    ],
    transcript: [{ speaker: { display_name: 'Rosa', matched_calendar_invitee_email: correo }, text: 'Quiero 30 pacientes más al mes', timestamp: '00:00:05' }],
  };
  const cuerpo = JSON.stringify(grabacion);
  const idMsg = `msg_${randomUUID()}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const rf = await fathom(
    new Request(direccionDelWebhookDeFathom(org, 'https://app.ejemplo.test'), {
      method: 'POST',
      headers: { 'webhook-id': idMsg, 'webhook-timestamp': ts, 'webhook-signature': firmarComoFathom(SECRETO, idMsg, ts, cuerpo) },
      body: cuerpo,
    }),
  );
  assert.deepEqual(await rf.json(), { recibido: true, estado: 'guardada', ya_estaba: false });
  const asistio = pedidos.find((p) => p.metodo === 'POST' && p.ruta === `/contacts/${l.ghl}/tags`);
  assert.deepEqual((asistio?.cuerpo as { tags: string[] } | null)?.tags, ['asistio']);
  assert.equal(asistio?.autorizacion, 'Bearer pit-528', '«asistio» no fue a la subcuenta de la empresa');

  // 3 · Sales Coach: lee la llamada y guarda la ficha 2.
  const coach = await abrir('sales_coach', l.ghl);
  const llamada = await herramienta('leer_llamada', { corrida_id: coach });
  assert.ok(llamada.llamada_id, `el Coach no encontró la llamada: ${JSON.stringify(llamada).slice(0, 300)}`);
  assert.match(JSON.stringify(llamada), /30 pacientes/);
  await guardar(coach, '<p>FICHA-2-528</p>');

  // 4 · Brief: el enlace del onboarding de la plataforma, de ESTE lead (no welcome). Desde la tanda G es el de la
  // activación del Welcome, con el mismo token.
  const brief = await abrir('brief', l.ghl);
  const enlace = await enlaceDelOnboardingDeLaCorrida(inquilino, brief);
  assert.ok(enlace && enlace !== ONBOARDING_DE_ARIA && /\/welcome\/activar\/[A-Za-z0-9_.-]+$/.test(enlace), String(enlace));
  // La ficha 1 marca sus filas con la clave de la pregunta (G5): el Welcome las ofrece prerrellenadas.
  await guardar(
    brief,
    `<p>FICHA-CLIENTE-1-528 <a href="${enlace}">Formulario del Brief</a></p>` +
      '<table><tr data-clave="brief_rubro" data-valor="Salud y clínicas"><th>Rubro</th><td>Salud y clínicas</td></tr></table>',
  );

  // 5 · El comprador activa su Welcome con el enlace (elige su contraseña), lo abre con su sesión y lo envía.
  const token = enlace!.split('/welcome/activar/')[1]!;
  const clave = 'una-clave-del-comprador-528';
  const ra = await activarWelcome(
    new Request(`https://${DOMINIO}/api/welcome/activar/x`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: `https://${DOMINIO}`, 'user-agent': 'prueba-528' },
      body: JSON.stringify({ contrasena: clave, repetida: clave }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(ra.status, 200, await ra.clone().text());
  const cookie = (ra.headers.get('set-cookie') ?? '').split(';')[0]!;
  assert.ok(cookie.startsWith(`${COOKIE_SESION}=`), 'la activación no abrió la sesión');
  const conSesion = (metodo: string, cuerpo?: unknown) =>
    new Request(`https://${DOMINIO}/api/welcome`, {
      method: metodo,
      headers: { origin: `https://${DOMINIO}`, cookie, ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }) },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
  const abierto = (await (await abrirWelcome(conSesion('GET'))).json()) as Record<string, any>;
  assert.equal(abierto.nombreDelLead, 'Rosa Ocho');
  assert.equal(abierto.prerelleno.brief_rubro, 'Salud y clínicas', 'el Welcome no ofreció lo de la ficha 1 del Brief');
  assert.equal(abierto.prerelleno.email, correo, 'el Welcome no ofreció el correo del lead');
  assert.equal(abierto.soloLectura, false);
  pedidos = [];
  const envio = {
    respuestas: {
      nombre: 'Rosa Ocho',
      empresa: 'Clínica Rosa',
      email: correo,
      telefono: '+51 999 528 528',
      pais_ciudad: 'Lima, Perú',
      brief_rubro: 'Salud y clínicas',
      brief_que_vendes: 'Implantes dentales.',
      brief_como_compra: 'Después de una cita, llamada o visita',
      brief_moneda: 'USD',
      brief_facturacion_actual: '12.000',
      brief_leads_mes: '40',
      brief_clientes_nuevos_mes: '6',
      brief_meta_facturacion: '30000',
      nicho_modo: 'Sí, tengo uno',
      nicho_detalle: 'Clínicas dentales de implantes',
      mercado_pais: 'Perú',
      mercado_ciudad: 'Lima',
      oferta_tipo: 'Un sistema de captación, respuesta y agendamiento con IA con tu marca',
    },
  };
  const ro = await enviarWelcome(conSesion('POST', envio));
  assert.deepEqual(await ro.json(), { enviado: true });
  // Enviado, queda en solo lectura: el comprador lo ve, y no lo puede volver a enviar.
  assert.equal(((await (await abrirWelcome(conSesion('GET'))).json()) as Record<string, any>).soloLectura, true);
  assert.equal((await enviarWelcome(conSesion('POST', envio))).status, 409);
  const campos = pedidos.find((p) => p.metodo === 'PUT' && p.ruta === `/contacts/${l.ghl}`);
  assert.ok(campos, 'no se escribieron los campos del contacto');
  assert.ok(!('tags' in (campos.cuerpo as object)), 'el PUT de los campos llevó etiquetas (las reemplazaría)');
  const research = pedidos.find((p) => p.metodo === 'POST' && p.ruta === `/contacts/${l.ghl}/tags`);
  assert.deepEqual((research?.cuerpo as { tags: string[] } | null)?.tags, ['research-iniciar']);
  assert.equal(research?.autorizacion, 'Bearer pit-528');

  // 6 · Research y Estratega: la ficha de cliente 2 del onboarding.
  const rs = await abrir('research', l.ghl);
  const ficha2 = await herramienta('leer_ficha_de_cliente_2', { corrida_id: rs });
  assert.match(String(ficha2.valor), /Clínica Rosa/);
  assert.match(String(ficha2.valor), /Clínicas dentales de implantes/);
  const lead2 = await herramienta('leer_respuesta', { corrida_id: rs, columna: 'sales_coach_ficha_de_lead_2' });
  assert.match(String(lead2.valor), /FICHA-2-528/);
  const es = await abrir('estratega', l.ghl);
  assert.match(String((await herramienta('leer_ficha_de_cliente_2', { corrida_id: es })).valor), /Clínica Rosa/);

  // 7 · El panel de la empresa.
  const ambito = ambitoDeUnCliente(org, cuenta);
  const lista = await conOrganizacion(ambito, onboardingsDelPanel);
  const suyo = lista.find((o) => o.contactoId === l.id);
  assert.equal(suyo?.resultado, 'escrito');
  assert.equal(suyo?.researchDisparado, true);
  const lo = await conOrganizacion(ambito, () => loDeLaCuenta(cuenta));
  assert.equal((await fathomDeLaEmpresa30(org)).guardadas, 1);
  assert.equal(lo.onboardingsEnviados, 1);
  assert.equal(lo.onboardingsSinGhl, 0);

  // Nada de esto quedó en ARIA: la grabación está en la empresa (su recepción y su llamada, en la cuenta del lead) y la
  // organización principal no tiene ni la recepción ni la llamada de esa grabación.
  const deLaGrabacion = await unaFila<{ rec_org: string; rec_cta: string; ll_org: string; ll_cta: string; en_aria: number }>(
    admin,
    `select r.org_id as rec_org, r.cuenta_id as rec_cta, l.org_id as ll_org, l.cuenta_id as ll_cta,
            (select count(*)::int from negocio.recepciones_de_fathom x join identidad.organizaciones o on o.id = x.org_id
              where o.es_principal and x.recording_id = $1)
          + (select count(*)::int from negocio.llamadas y join identidad.organizaciones o on o.id = y.org_id
              where o.es_principal and y.externa_id = 'fathom:' || $1) as en_aria
       from negocio.recepciones_de_fathom r join negocio.llamadas l on l.id = r.llamada_id
      where r.recording_id = $1 and r.org_id = $2`,
    [grabacion.recording_id, org],
  );
  assert.deepEqual(deLaGrabacion, { rec_org: org, rec_cta: cuenta, ll_org: org, ll_cta: cuenta, en_aria: 0 });
});

test('cuando falta lo del anterior, ningún agente se detiene', async () => {
  // El Sales Coach sin grabación: la llamada no llegó, y guarda su ficha igual (F3: «Sin grabación de la llamada»).
  const b = await lead('Beto Sin Llamada', `beto-528-${randomUUID().slice(0, 6)}@cliente.test`);
  const coach = await abrir('sales_coach', b.ghl);
  const llamada = await herramienta('leer_llamada', { corrida_id: coach });
  assert.equal(llamada.llamada_id ?? null, null);
  await guardar(coach, '<p>FICHA-2-528 · Sin grabación de la llamada</p>');

  // El Brief sin ficha del lead ni llamada: guarda su ficha (sale de lo público).
  const c = await lead('Carla Sin Nada', `carla-528-${randomUUID().slice(0, 6)}@cliente.test`);
  const brief = await abrir('brief', c.ghl);
  assert.equal((await herramienta('leer_respuesta', { corrida_id: brief, columna: 'sales_coach_ficha_de_lead_2' })).valor ?? null, null);
  assert.equal((await herramienta('leer_respuesta', { corrida_id: brief, columna: 'sales_assistant_ficha_de_lead_1' })).valor ?? null, null);
  await guardar(brief, '<p>FICHA-CLIENTE-1-528 · sólo lo público</p>');

  // El Research sin onboarding: la ficha 2 vuelve vacía con su motivo (no un error), y lee la ficha de cliente 1.
  const rs = await abrir('research', c.ghl);
  const ficha2 = await herramienta('leer_ficha_de_cliente_2', { corrida_id: rs });
  assert.equal(ficha2.valor ?? null, null);
  assert.ok(typeof ficha2.motivo === 'string' && ficha2.motivo.length > 0, JSON.stringify(ficha2));
  assert.match(String((await herramienta('leer_respuesta', { corrida_id: rs, columna: 'brief_ficha_de_cliente_1' })).valor), /sólo lo público/);
});
