// EL WELCOME CON SESIÓN (tanda G del nivel 2, G2 y G3). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-18)
//
// El Welcome del comprador pasa de la página pública con token de F1 a `app.ariaia.com/welcome`, con sesión. De quién es
// lo dice SÓLO el vínculo de la sesión (`identidad.compradores`, que deja la activación), nunca el navegador.
//
//   · sin vínculo no hay Welcome: la administración de la empresa y un cliente final sin vínculo reciben 404, y la
//     sesión dice `tieneWelcome: false` — mutación: tomar el vínculo de cualquier cuenta visible (la empresa ve todas);
//   · nadie ve ni escribe el Welcome ajeno: dos empresas y dos leads; un id en el cuerpo no se lee — mutación: leer el
//     contacto del cuerpo;
//   · el comprador ve su Welcome y el panel de su cuenta, y no los onboardings de la empresa (403), con `tieneWelcome: true`;
//   · el prerrelleno sale de la ficha 1 del Brief y del contacto; el borrador manda, y un paso confirmado no se vuelve a
//     ofrecer — mutación: devolver el prerrelleno entero;
//   · enviado, queda en solo lectura (guardar y enviar dan 409); «Reabrir» del panel lo vuelve editable, sólo para la
//     empresa que lo ve, y el reenvío lo vuelve a cerrar — mutación: no mirar la marca en el upsert;
//   · reabierto, el borrador del comprador va APARTE (`en_ghl.borrador_reabierto`) y no pisa lo enviado: si nunca
//     reenvía, `respuestas` sigue siendo lo que dicen la ficha 2 y GHL, y «Reintentar» escribe eso — mutación: guardar
//     el borrador reabierto en `respuestas`;
//   · el prerrelleno ofrece una condicional cuya condición no consta en la ficha 1 (el nicho sin «¿Ya sabes…?») —
//     mutación: `limpiar()` sobre el conjunto;
//   · «Ver ficha» de la ficha 2 trae la ficha del onboarding enviado, sólo de una cuenta que la sesión ve.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { COOKIE_SESION } from '../../lib/autorizacion/cookie.ts';
import { tokenDelOnboarding } from '../../lib/onboarding/token.ts';
import { pasosDe } from '../../lib/onboarding/plantillas.ts';
import { POST as activarRuta } from '../../app/api/welcome/activar/[token]/route.ts';
import { GET as abrirWelcome, POST as enviarWelcome, PUT as guardarWelcome } from '../../app/api/welcome/route.ts';
import { GET as sesionRuta } from '../../app/api/auth/sesion/route.ts';
import { GET as onboardingsRuta } from '../../app/api/panel-mcp/onboardings/route.ts';
import { POST as reabrirRuta } from '../../app/api/panel-mcp/onboardings/reabrir/route.ts';
import { POST as reintentarRuta } from '../../app/api/panel-mcp/onboardings/reintentar/route.ts';
import { GET as fichaRuta } from '../../app/api/panel-mcp/onboardings/ficha/route.ts';
import { GET as agentesRuta } from '../../app/api/panel-mcp/agentes/route.ts';

const SLUGS = ['xi-530a', 'xi-530b'] as const;
const CLAVE = 'una-clave-del-comprador-530';
const fetchOriginal = globalThis.fetch;

let admin: Client;
const empresas: Record<'a' | 'b', { org: string; cuenta: string }> = { a: { org: '', cuenta: '' }, b: { org: '', cuenta: '' } };
const leads: Record<'a1' | 'a2' | 'b1', string> = { a1: '', a2: '', b1: '' };
const sesiones: Record<'a1' | 'a2' | 'b1' | 'empresaA' | 'clienteSinVinculo' | 'clienteSoloPanel', string> = {
  a1: '',
  a2: '',
  b1: '',
  empresaA: '',
  clienteSinVinculo: '',
  clienteSoloPanel: '',
};

/** La ficha 1 del Brief de A1: dos filas marcadas (G5), una del paso 2 (deducida) y otra del paso 3 (dicha). */
const FICHA_1 =
  '<table>' +
  '<tr data-clave="brief_rubro" data-valor="Educación" data-origen="deducido"><th>Rubro</th><td>Educación</td></tr>' +
  '<tr data-clave="brief_moneda" data-valor="USD"><th>Moneda</th><td>USD</td></tr>' +
  '</table>';

async function limpiar(): Promise<void> {
  for (const slug of SLUGS) {
    const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
    if (!o) continue;
    for (const t of ['onboardings', 'respuestas_de_los_agentes', 'contactos']) {
      await admin.query(`delete from negocio.${t} where org_id = $1`, [o.id]);
    }
    await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    for (const tabla of ['usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) {
      await admin.query(`delete from identidad.${tabla} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    }
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}

async function empresa(slug: string): Promise<{ org: string; cuenta: string }> {
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`,
    [slug],
  );
  assert.ok(o);
  const c = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [o.id]);
  assert.ok(c);
  return { org: o.id, cuenta: c.id };
}

async function unLead(e: { org: string; cuenta: string }, nombre: string): Promise<string> {
  const l = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email, telefono) values ($1, $2, $3, $4, $5, '+51 999 530 530') returning id`,
    [e.org, e.cuenta, `ghl530${randomUUID().replace(/-/g, '').slice(0, 12)}`, nombre, `${nombre.toLowerCase().replace(/\s+/g, '-')}-${randomUUID().slice(0, 6)}@ejemplo.test`],
  );
  assert.ok(l);
  return l.id;
}

/** Una persona de la empresa, sin pasar por la activación, con su rol, sus pestañas y sus cuentas. */
async function persona(orgId: string, rol: string, secciones: string[], cuentas: string[]): Promise<string> {
  const u = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, $2, $3) returning id`,
    [orgId, `Persona 530 ${rol}`, cuentas.length > 0],
  );
  assert.ok(u);
  await admin.query(
    `insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`,
    [u.id, rol],
  );
  for (const s of secciones) await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, $2)`, [u.id, s]);
  for (const c of cuentas) {
    await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [orgId, u.id, c]);
  }
  return u.id;
}

/** Activa el Welcome de un lead con su enlace y devuelve el token de la sesión que abrió. */
async function activar(e: { org: string; cuenta: string }, contactoId: string): Promise<string> {
  const token = tokenDelOnboarding({ orgId: e.org, cuentaId: e.cuenta, contactoId });
  const r = await activarRuta(
    new Request(`https://${DOMINIO}/api/welcome/activar/x`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: `https://${DOMINIO}`, 'user-agent': 'prueba-530' },
      body: JSON.stringify({ contrasena: CLAVE, repetida: CLAVE }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(r.status, 200, await r.clone().text());
  const cookie = r.headers.get('set-cookie') ?? '';
  assert.ok(cookie.startsWith(`${COOKIE_SESION}=`), cookie);
  return cookie.slice(COOKIE_SESION.length + 1).split(';')[0]!;
}

const welcome = (token: string, metodo = 'GET', cuerpo?: unknown) => pedirComo('/api/welcome', token, { metodo, cuerpo });

/** Las respuestas mínimas para pasar las obligatorias de los 5 pasos. */
function completas(empresaDelLead: string): Record<string, unknown> {
  return {
    nombre: 'Comprador 530',
    empresa: empresaDelLead,
    email: 'comprador530@ejemplo.test',
    telefono: '+51 999 000 530',
    pais_ciudad: 'Lima, Perú',
    brief_rubro: 'Educación',
    brief_que_vendes: 'Cursos de inglés para empresas.',
    brief_como_compra: 'Después de una cita, llamada o visita',
    brief_moneda: 'USD',
    brief_facturacion_actual: '4000',
    brief_leads_mes: '10',
    brief_clientes_nuevos_mes: '2',
    brief_meta_facturacion: '10000',
    nicho_detalle: 'Academias de idiomas corporativas',
    mercado_pais: 'Perú',
    mercado_ciudad: 'Lima',
    sitio_web: '@negocio.de.prueba', brief_tipo_cliente: 'A empresas', brief_servicio_estrella: 'Cursos para empresas',
  };
}

interface FilaDelOnboarding {
  org_id: string;
  respuestas: Record<string, unknown>;
  en_ghl: Record<string, any>;
  enviado_el: Date | null;
}

async function filaDe(contactoId: string): Promise<FilaDelOnboarding | null> {
  return (await unaFila<FilaDelOnboarding>(admin, `select org_id, respuestas, en_ghl, enviado_el from negocio.onboardings where contacto_id = $1`, [contactoId])) ?? null;
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  // Ninguna de las dos empresas tiene acceso a GHL: enviar no sale a la red (queda «sin acceso»).
  globalThis.fetch = (async (url: string | URL | Request) => {
    throw new Error(`fetch inesperado: ${String(url)}`);
  }) as typeof fetch;

  empresas.a = await empresa(SLUGS[0]);
  empresas.b = await empresa(SLUGS[1]);
  leads.a1 = await unLead(empresas.a, 'Comprador A1');
  leads.a2 = await unLead(empresas.a, 'Comprador A2');
  leads.b1 = await unLead(empresas.b, 'Comprador B1');
  await admin.query(
    `insert into negocio.respuestas_de_los_agentes (org_id, cuenta_id, contacto_id, brief_ficha_de_cliente_1) values ($1, $2, $3, $4)`,
    [empresas.a.org, empresas.a.cuenta, leads.a1, FICHA_1],
  );

  sesiones.a1 = await activar(empresas.a, leads.a1);
  sesiones.a2 = await activar(empresas.a, leads.a2);
  sesiones.b1 = await activar(empresas.b, leads.b1);
  sesiones.empresaA = await sesionDe(await persona(empresas.a.org, 'administrador', [], []));
  // Un cliente final de la empresa SIN vínculo (lo dio de alta Personas), con la pestaña del Welcome o sin ella.
  sesiones.clienteSinVinculo = await sesionDe(await persona(empresas.a.org, 'usuario', ['mcp', 'welcome'], [empresas.a.cuenta]));
  sesiones.clienteSoloPanel = await sesionDe(await persona(empresas.a.org, 'usuario', ['mcp'], [empresas.a.cuenta]));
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

test('sin vínculo no hay Welcome: ni la empresa ni un cliente final sin vínculo, y la sesión lo dice', async () => {
  // La administración ve TODAS las cuentas, también las de sus compradores: eso no la vuelve compradora.
  assert.equal((await abrirWelcome(welcome(sesiones.empresaA))).status, 404);
  assert.equal((await abrirWelcome(welcome(sesiones.clienteSinVinculo))).status, 404);
  assert.equal((await guardarWelcome(welcome(sesiones.clienteSinVinculo, 'PUT', { respuestas: { brief_rubro: 'Bienestar' } }))).status, 404);
  assert.equal((await enviarWelcome(welcome(sesiones.clienteSinVinculo, 'POST', { respuestas: completas('X') }))).status, 404);
  // Sin la pestaña, el portero corta antes.
  const r = await leerRespuesta(await abrirWelcome(welcome(sesiones.clienteSoloPanel)));
  assert.deepEqual([r.estado, r.cuerpo.codigo], [403, 'seccion_no_concedida']);
  for (const t of [sesiones.empresaA, sesiones.clienteSinVinculo]) {
    const s = await leerRespuesta(await sesionRuta(pedirComo('/api/auth/sesion', t)));
    assert.equal(s.cuerpo.tieneWelcome, false);
  }
  // Y ninguna escribió nada.
  const filas = await unaFila<{ n: number }>(admin, `select count(*)::int as n from negocio.onboardings where org_id = $1`, [empresas.a.org]);
  assert.equal(filas?.n, 0);
});

test('la empresa ve las cuentas de sus compradores marcadas: «¿Está todo listo?» no las revisa', async () => {
  const s = await leerRespuesta<Record<string, any>>(await sesionRuta(pedirComo('/api/auth/sesion', sesiones.empresaA)));
  const marcas = new Map((s.cuerpo.cuentas.visibles as { id: string; esDeComprador: boolean }[]).map((c) => [c.id, c.esDeComprador]));
  assert.equal(marcas.get(empresas.a.cuenta), false, 'la cuenta propia de la empresa salió marcada como de comprador');
  const deCompradores = (s.cuerpo.cuentas.visibles as { esDeComprador: boolean }[]).filter((c) => c.esDeComprador).length;
  assert.equal(deCompradores, 2, 'la empresa A activó dos compradores (a1 y a2) y no salen marcados');
});

test('el comprador ve su Welcome y, recién al enviarlo, el panel de su cuenta; los onboardings de la empresa, no', async () => {
  const s = await leerRespuesta<Record<string, any>>(await sesionRuta(pedirComo('/api/auth/sesion', sesiones.a1)));
  assert.equal(s.cuerpo.tieneWelcome, true);
  assert.deepEqual((s.cuerpo.secciones as { clave: string }[]).map((x) => x.clave).sort(), ['mcp', 'welcome'], 'el comprador ve más que su panel y su Welcome');
  assert.equal(s.cuerpo.cuentas.limitado, true);
  // Desde el 2026-12-23 tiene el panel de una empresa sobre su cuenta (la 535); los onboardings son de quien le vendió.
  assert.equal((await onboardingsRuta(pedirComo('/api/panel-mcp/onboardings', sesiones.a1))).status, 403);
  // Y desde el 2026-12-31 se le abre al terminar el Welcome (159; el recorrido entero, en la 544).
  assert.equal((await agentesRuta(pedirComo('/api/panel-mcp/agentes', sesiones.a1))).status, 403);
  await admin.query(`update identidad.compradores set panel_cerrado = false where org_id = $1`, [empresas.a.org]);
  assert.equal((await agentesRuta(pedirComo('/api/panel-mcp/agentes', sesiones.a1))).status, 200);
  assert.equal((await onboardingsRuta(pedirComo('/api/panel-mcp/onboardings', sesiones.a1))).status, 403);
});

test('nadie ve ni escribe el Welcome ajeno: el destino sale del vínculo, no del cuerpo', async () => {
  const a1 = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a1)));
  const a2 = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a2)));
  const b1 = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.b1)));
  assert.equal(a1.cuerpo.nombreDelLead, 'Comprador A1');
  assert.equal(a2.cuerpo.nombreDelLead, 'Comprador A2');
  assert.equal(b1.cuerpo.nombreDelLead, 'Comprador B1');
  // La ficha 1 es de A1: los demás no la ven.
  assert.equal(a2.cuerpo.prerelleno.brief_rubro, undefined, 'A2 recibió lo de la llamada de A1');

  // A2 manda el contacto de A1 (y el de B1) en el cuerpo: no se lee. Guarda en SU fila, en SU empresa.
  const r = await guardarWelcome(
    welcome(sesiones.a2, 'PUT', { contactoId: leads.a1, contacto_id: leads.b1, respuestas: { brief_rubro: 'Bienestar' } }),
  );
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(await filaDe(leads.a1), null, 'A2 escribió en el Welcome de A1');
  assert.equal(await filaDe(leads.b1), null, 'A2 escribió en el Welcome de otra empresa');
  const suya = await filaDe(leads.a2);
  assert.equal(suya?.org_id, empresas.a.org);
  assert.equal(suya?.respuestas.brief_rubro, 'Bienestar');
  // B1 escribe en la suya, en la otra empresa, y A2 no la ve.
  assert.equal((await guardarWelcome(welcome(sesiones.b1, 'PUT', { respuestas: { brief_rubro: 'Inmobiliario' } }))).status, 200);
  assert.equal((await filaDe(leads.b1))?.org_id, empresas.b.org);
  const a2Otra = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a2)));
  assert.equal(a2Otra.cuerpo.respuestas.brief_rubro, 'Bienestar');
});

test('el prerrelleno sale de la ficha 1 y del contacto; el borrador manda y un paso confirmado no vuelve', async () => {
  const pasoDe = (clave: string) => pasosDe('negocios').findIndex((p) => p.preguntas.some((q) => q.clave === clave));
  const antes = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a1)));
  assert.equal(antes.estado, 200);
  assert.equal(antes.cuerpo.prerelleno.brief_rubro, 'Educación', 'no se ofreció la fila marcada de la ficha 1');
  assert.equal(antes.cuerpo.prerelleno.brief_moneda, 'USD');
  assert.deepEqual(antes.cuerpo.deducidas, ['brief_rubro'], 'no dice cuál dedujo el Brief');
  assert.match(String(antes.cuerpo.prerelleno.email), /^comprador-a1-.+@ejemplo\.test$/, 'no se ofreció el correo del contacto');
  assert.equal(antes.cuerpo.prerelleno.telefono, '+51 999 530 530');
  assert.deepEqual(antes.cuerpo.respuestas, {}, 'lo de la llamada pasó por respuesta sin confirmar');
  assert.deepEqual(antes.cuerpo.confirmados, []);
  assert.equal(antes.cuerpo.soloLectura, false);

  // Confirma el paso del rubro (con su valor) y el de la moneda (borrando el dato: fue a propósito).
  const r = await guardarWelcome(
    welcome(sesiones.a1, 'PUT', { respuestas: { brief_rubro: 'Educación' }, confirmados: [pasoDe('brief_rubro'), pasoDe('brief_moneda'), 99, 'x'] }),
  );
  assert.equal(r.status, 200);
  const despues = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a1)));
  assert.deepEqual(despues.cuerpo.respuestas, { brief_rubro: 'Educación' }, 'los pasos confirmados se colaron como respuesta');
  assert.deepEqual(despues.cuerpo.confirmados, [pasoDe('brief_rubro'), pasoDe('brief_moneda')].sort((x, y) => x - y));
  assert.equal(despues.cuerpo.prerelleno.brief_rubro, undefined, 'el borrador no mandó sobre el prerrelleno');
  assert.deepEqual(despues.cuerpo.deducidas, [], 'sigue marcando como deducido lo que ya respondió');
  assert.equal(despues.cuerpo.prerelleno.brief_moneda, undefined, 'un paso confirmado volvió a ofrecer lo que se borró');
  assert.ok(despues.cuerpo.prerelleno.email, 'el paso del correo no se confirmó y dejó de ofrecerse');
});

test('una ficha 1 de antes, con las preguntas de ARIA: su nicho se ofrece como cliente ideal, y lo que ya no se pregunta no', async () => {
  await admin.query(
    `insert into negocio.respuestas_de_los_agentes (org_id, cuenta_id, contacto_id, brief_ficha_de_cliente_1) values ($1, $2, $3, $4)`,
    [
      empresas.a.org,
      empresas.a.cuenta,
      leads.a2,
      '<table>' +
        '<tr data-clave="nicho_modo"><th>¿Ya sabes a qué nicho quieres venderle?</th><td class="falta">Por responder</td></tr>' +
        '<tr data-clave="nicho_detalle" data-valor="Clínicas dentales con 2 sedes en Lima"><th>¿Cuál es tu nicho?</th><td>Clínicas dentales con 2 sedes en Lima</td></tr>' +
        '<tr data-clave="nicho_candidatos"><th>Ideas de nicho</th><td>Gimnasios boutique; spas</td></tr>' +
        '</table>',
    ],
  );
  try {
    const r = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a2)));
    assert.equal(r.estado, 200);
    assert.equal(r.cuerpo.prerelleno.nicho_detalle, 'Clínicas dentales con 2 sedes en Lima', 'el nicho de la llamada se perdió en silencio');
    assert.equal(r.cuerpo.prerelleno.nicho_candidatos, undefined, 'se ofreció una pregunta que su formulario no tiene');
    assert.equal(r.cuerpo.prerelleno.nicho_modo, undefined, 'se ofreció una respuesta que la ficha no tenía');
  } finally {
    await admin.query(`delete from negocio.respuestas_de_los_agentes where contacto_id = $1`, [leads.a2]);
  }
});

test('enviado queda en solo lectura; «Reabrir» lo vuelve editable sólo para su empresa, y el reenvío lo cierra', async () => {
  const enviado = await leerRespuesta(await enviarWelcome(welcome(sesiones.a1, 'POST', { respuestas: completas('Negocio A1 530') })));
  assert.deepEqual(enviado.cuerpo, { enviado: true });
  const leido = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a1)));
  assert.equal(leido.cuerpo.soloLectura, true);
  assert.equal(leido.cuerpo.enviado, true);
  assert.deepEqual(leido.cuerpo.prerelleno, {}, 'después de enviar se sigue ofreciendo el prerrelleno');
  assert.equal(leido.cuerpo.respuestas.empresa, 'Negocio A1 530');
  const guardar = await leerRespuesta(await guardarWelcome(welcome(sesiones.a1, 'PUT', { respuestas: { brief_rubro: 'Bienestar' } })));
  assert.deepEqual([guardar.estado, guardar.cuerpo.codigo], [409, 'solo_lectura']);
  const reenvio = await leerRespuesta(await enviarWelcome(welcome(sesiones.a1, 'POST', { respuestas: completas('Otro nombre') })));
  assert.deepEqual([reenvio.estado, reenvio.cuerpo.codigo], [409, 'solo_lectura']);
  assert.equal((await filaDe(leads.a1))?.respuestas.empresa, 'Negocio A1 530', 'la solo lectura dejó cambiar lo enviado');

  // El panel de la empresa lo ve, con su ficha 2. El comprador no puede reabrirse solo.
  const lista = await leerRespuesta<{ onboardings: Record<string, any>[] }>(await onboardingsRuta(pedirComo('/api/panel-mcp/onboardings', sesiones.empresaA)));
  const suyo = lista.cuerpo.onboardings.find((o) => o.contactoId === leads.a1);
  assert.equal(suyo?.reabierto, false);
  const ficha = await leerRespuesta<{ html: string }>(await fichaRuta(pedirComo(`/api/panel-mcp/onboardings/ficha?contactoId=${leads.a1}`, sesiones.empresaA)));
  assert.equal(ficha.estado, 200);
  assert.match(ficha.cuerpo.html, /Negocio A1 530/);
  assert.equal((await fichaRuta(pedirComo(`/api/panel-mcp/onboardings/ficha?contactoId=${leads.a2}`, sesiones.empresaA))).status, 404, 'una ficha sin enviar');
  assert.equal((await fichaRuta(pedirComo(`/api/panel-mcp/onboardings/ficha?contactoId=${leads.a1}`, sesiones.a1))).status, 403);
  assert.equal((await reabrirRuta(pedirComo('/api/panel-mcp/onboardings/reabrir', sesiones.a1, { metodo: 'POST', cuerpo: { contactoId: leads.a1 } }))).status, 403);

  // Otra empresa no lo alcanza: ni su ficha ni «Reabrir». B1 envía el suyo, y la empresa A no lo reabre.
  assert.equal((await leerRespuesta(await enviarWelcome(welcome(sesiones.b1, 'POST', { respuestas: completas('Negocio B1 530') })))).estado, 200);
  assert.equal((await fichaRuta(pedirComo(`/api/panel-mcp/onboardings/ficha?contactoId=${leads.b1}`, sesiones.empresaA))).status, 404);
  const ajena = await leerRespuesta(await reabrirRuta(pedirComo('/api/panel-mcp/onboardings/reabrir', sesiones.empresaA, { metodo: 'POST', cuerpo: { contactoId: leads.b1 } })));
  assert.equal(ajena.cuerpo.reabierto, false);
  assert.equal((await filaDe(leads.b1))?.en_ghl.reabierto_el, undefined, 'una empresa reabrió el Welcome de otra');

  // La empresa A lo reabre (una vez).
  const reabrir = () => reabrirRuta(pedirComo('/api/panel-mcp/onboardings/reabrir', sesiones.empresaA, { metodo: 'POST', cuerpo: { contactoId: leads.a1 } }));
  assert.deepEqual((await leerRespuesta(await reabrir())).cuerpo, { reabierto: true });
  assert.equal((await leerRespuesta(await reabrir())).cuerpo.reabierto, false);
  const reabierto = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a1)));
  assert.equal(reabierto.cuerpo.soloLectura, false);
  assert.equal(reabierto.cuerpo.enviado, true);
  const enLaLista = await leerRespuesta<{ onboardings: Record<string, any>[] }>(await onboardingsRuta(pedirComo('/api/panel-mcp/onboardings', sesiones.empresaA)));
  assert.equal(enLaLista.cuerpo.onboardings.find((o) => o.contactoId === leads.a1)?.reabierto, true);
  // El comprador corrige A MEDIAS y cierra la pestaña: su borrador va aparte, y lo enviado (lo que dicen la ficha 2 y
  // GHL) no se pisa. Él lo ve al volver.
  assert.equal((await guardarWelcome(welcome(sesiones.a1, 'PUT', { respuestas: { empresa: 'Negocio A1 a medias' } }))).status, 200);
  const aMedias = await filaDe(leads.a1);
  assert.equal(aMedias?.respuestas.empresa, 'Negocio A1 530', 'el borrador de la reapertura pisó lo enviado');
  assert.equal(aMedias?.respuestas.brief_rubro, 'Educación', 'el borrador de la reapertura pisó lo enviado');
  assert.deepEqual(aMedias?.en_ghl.borrador_reabierto, { empresa: 'Negocio A1 a medias' });
  const suBorrador = await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a1)));
  assert.deepEqual(suBorrador.cuerpo.respuestas, { empresa: 'Negocio A1 a medias' }, 'el comprador no ve su borrador de la reapertura');
  // Mientras está reabierto, «Reintentar» corre (quedó «sin acceso», o sea reintentable) con lo ENVIADO, y la marca y el
  // borrador se conservan.
  await admin.query(`update negocio.onboardings set en_ghl_el = now() - interval '5 minutes' where contacto_id = $1`, [leads.a1]);
  const reintento = await leerRespuesta(await reintentarRuta(pedirComo('/api/panel-mcp/onboardings/reintentar', sesiones.empresaA, { metodo: 'POST', cuerpo: { contactoId: leads.a1 } })));
  assert.equal(reintento.cuerpo.reintentado, true, 'un Welcome reabierto quedó sin poder reintentarse');
  const reintentada = await filaDe(leads.a1);
  assert.equal(reintentada?.respuestas.empresa, 'Negocio A1 530');
  assert.ok(reintentada?.en_ghl.reabierto_el, 'el reintento cerró la reapertura');
  assert.deepEqual(reintentada?.en_ghl.borrador_reabierto, { empresa: 'Negocio A1 a medias' }, 'el reintento borró el borrador del comprador');
  // El comprador termina de corregir: su borrador sigue aparte, y la ficha 2 sigue ahí para el Research.
  assert.equal((await guardarWelcome(welcome(sesiones.a1, 'PUT', { respuestas: { ...completas('Negocio A1 corregido') } }))).status, 200);
  assert.equal((await filaDe(leads.a1))?.respuestas.empresa, 'Negocio A1 530');
  assert.equal((await filaDe(leads.a1))?.en_ghl.borrador_reabierto?.empresa, 'Negocio A1 corregido');
  assert.equal((await fichaRuta(pedirComo(`/api/panel-mcp/onboardings/ficha?contactoId=${leads.a1}`, sesiones.empresaA))).status, 200, 'reabrir borró la ficha 2');
  // Y lo reenvía (un minuto después del reintento: la toma del envío es la misma): vuelve a solo lectura.
  await admin.query(`update negocio.onboardings set en_ghl_el = now() - interval '5 minutes' where contacto_id = $1`, [leads.a1]);
  const otraVez = await leerRespuesta(await enviarWelcome(welcome(sesiones.a1, 'POST', { respuestas: completas('Negocio A1 corregido') })));
  assert.deepEqual(otraVez.cuerpo, { enviado: true });
  const fila = await filaDe(leads.a1);
  assert.equal(fila?.en_ghl.reabierto_el, undefined, 'el reenvío no volvió a solo lectura');
  assert.equal(fila?.en_ghl.borrador_reabierto, undefined, 'el reenvío dejó el borrador de la reapertura');
  assert.equal(fila?.respuestas.empresa, 'Negocio A1 corregido');
  assert.equal((await leerRespuesta<Record<string, any>>(await abrirWelcome(welcome(sesiones.a1)))).cuerpo.soloLectura, true);
});
