// EL PANEL DE UN CLIENTE (NIVEL 3), IGUAL AL DE UNA EMPRESA. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (decisiones del usuario del 2026-12-23)
//
// La cuenta del comprador existía y no aparecía en ninguna lista: ni ARIA ni la empresa que le vendió podían entrar. Y el
// cliente sólo tenía su Welcome. Desde ahora tiene el panel de una empresa sobre SU cuenta:
//
//   · ARIA ve a los clientes debajo de cada empresa, y la empresa ve a los suyos con el estado de su Welcome; el cliente
//     final no ve esa lista — mutación: quitar la barrera de `limitado`;
//   · entrar enfoca la sesión: el panel pasa a mostrar SÓLO ese cliente, con su Welcome para mirar y sin poder tocarlo
//     (guardar y enviar son 404) — mutación: usar el Welcome que se mira también en el PUT;
//   · el cliente carga su token, su subcuenta y su Fathom, y nada de la empresa ni de otro cliente — mutación: mirar sólo
//     `mcp.usar`;
//   · la subcuenta se guarda sólo si el token la abre en GoHighLevel, ahora; si no, no se guarda NADA — mutación: guardar
//     antes de probar. Una que ya es de otro es 409;
//   · ve las corridas de su cuenta, no las de la empresa, aunque hablen de él — mutación: abrir el ámbito de la empresa;
//   · no crea personas, cuentas ni empresas (403);
//   · su Fathom entra por su propia dirección y todo queda en su cuenta: un lead de la empresa con el mismo correo no la
//     recibe, y el Fathom de la empresa ya no busca en la cuenta de su comprador — mutaciones: el ámbito de la empresa
//     entera; no excluir a los compradores;
//   · es la cuenta final: no hay Welcome para SUS compradores — mutación: quitar la condición de `vigente`.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { conIdentidad, cerrarClientes } from '../../lib/datos/capa.ts';
import { cifrar, descifrar } from '../../lib/credenciales/cifrado.ts';
import { COOKIE_SESION } from '../../lib/autorizacion/cookie.ts';
import { firmarComoFathom } from '../../lib/analizadores/nucleo/fathom.ts';
import { direccionDelWebhookDeFathom, direccionDelWebhookDelCliente, fathomDeLaEmpresa, fathomDelCliente } from '../../lib/fathom/deLaEmpresa.ts';
import { fathomDeLaEmpresa30 } from '../../lib/panelMcp/actividad.ts';
import { enlaceDelOnboardingDeLaCorrida } from '../../lib/onboarding/enlaceDelExpediente.ts';
import { reglasDeLasPreguntas } from '../../lib/mcp/preguntasDelBrief.ts';
import type { InquilinoDelMcp } from '../../lib/mcp/inquilino.ts';
import { tokenDelOnboarding } from '../../lib/onboarding/token.ts';
import { vigente } from '../../lib/onboarding/enviar.ts';
import { POST as activarRuta } from '../../app/api/welcome/activar/[token]/route.ts';
import { GET as abrirWelcome, POST as enviarWelcome, PUT as guardarWelcome } from '../../app/api/welcome/route.ts';
import { GET as sesionRuta } from '../../app/api/auth/sesion/route.ts';
import { PATCH as entrar } from '../../app/api/auth/cliente/route.ts';
import { GET as empresasRuta, POST as crearEmpresa } from '../../app/api/admin/organizaciones/route.ts';
import { POST as revisarEmpresa } from '../../app/api/admin/organizaciones/[id]/revisar/route.ts';
import { POST as crearUsuario } from '../../app/api/admin/usuarios/route.ts';
import { POST as crearCuenta } from '../../app/api/admin/cuentas/route.ts';
import { GET as clientesRuta } from '../../app/api/panel-mcp/clientes/route.ts';
import { GET as integracionRuta, PUT as cargar } from '../../app/api/panel-mcp/integracion/route.ts';
import { GET as captacionRuta } from '../../app/api/panel-mcp/captacion/route.ts';
import { GET as corridasRuta } from '../../app/api/panel-mcp/corridas/route.ts';
import { GET as fichaRuta } from '../../app/api/panel-mcp/corridas/[id]/ficha/route.ts';
import { GET as documentosRuta } from '../../app/api/panel-mcp/documentos/route.ts';
import { POST as requisitosRuta } from '../../app/api/panel-mcp/requisitos/route.ts';
import { GET as preguntasRuta } from '../../app/api/panel-mcp/preguntas/route.ts';
import { POST as recibirFathom } from '../../app/api/fathom/webhook/route.ts';

const SLUGS = ['pi-535a', 'pi-535b'] as const;
const GHL = 'https://services.leadconnectorhq.com';
const SECRETO = `whsec_${Buffer.from('secreto-del-cliente-535').toString('base64')}`;
const SUBCUENTA = 'loc535DelClienteAbCd';
const fetchOriginal = globalThis.fetch;

let admin: Client;
const a = { org: '', cuenta: '' };
const b = { org: '', cuenta: '' };
let comprador = '';
let lead = '';
let tokens = { cliente: '', empresa: '', aria: '', deLaCuentaDeLaEmpresa: '' };
let usuarioDeAria = '';
/** Qué subcuenta abre cada token en el GoHighLevel simulado. */
let abre: Record<string, string> = {};
let sinRespuesta = false;
let pruebas = 0;

async function limpiar(): Promise<void> {
  if (usuarioDeAria) {
    for (const t of ['sesiones', 'usuarios_roles']) await admin.query(`delete from identidad.${t} where usuario_id = $1`, [usuarioDeAria]);
    await admin.query(`delete from identidad.usuarios where id = $1`, [usuarioDeAria]);
  }
  for (const slug of SLUGS) {
    const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
    if (!o) continue;
    for (const t of ['transcripciones', 'llamadas', 'recepciones_de_fathom', 'corridas_de_agente', 'onboardings', 'contactos']) {
      await admin.query(`delete from negocio.${t} where org_id = $1`, [o.id]);
    }
    for (const t of ['sesiones', 'usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) {
      await admin.query(`delete from identidad.${t} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    }
    for (const t of ['cuentas_credenciales', 'organizaciones_credenciales', 'usuarios']) await admin.query(`delete from identidad.${t} where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}

async function empresa(slug: string): Promise<{ org: string; cuenta: string }> {
  const o = await unaFila<{ id: string }>(admin, `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`, [slug]);
  const c = await unaFila<{ id: string }>(admin, `update identidad.cuentas set zona_horaria = 'America/Lima' where org_id = $1 and es_por_omision returning id`, [o!.id]);
  return { org: o!.id, cuenta: c!.id };
}

async function persona(orgId: string, rol: string, cuentas: string[]): Promise<string> {
  const u = await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, $2, $3) returning id`, [orgId, `Persona 535 ${rol}`, cuentas.length > 0]);
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`, [u!.id, rol]);
  if (cuentas.length > 0) await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, 'mcp')`, [u!.id]);
  for (const c of cuentas) await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [orgId, u!.id, c]);
  return u!.id;
}

async function unLead(orgId: string, cuentaId: string, nombre: string, email: string): Promise<string> {
  const l = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email, alta_en_el_crm) values ($1, $2, $3, $4, $5, now() - interval '1 day') returning id`,
    [orgId, cuentaId, `ghl535${randomUUID().replace(/-/g, '').slice(0, 12)}`, nombre, email],
  );
  return l!.id;
}

async function unaCorrida(cuentaId: string, contactoId: string, html: string): Promise<string> {
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.corridas_de_agente (org_id, cuenta_id, agente, sujeto_clave, clave_de_idempotencia, entrada_huella, contacto_id, estado, terminada_el, salida)
     values ($1, $2, 'sales_assistant', 'lead', $3, 'h', $4, 'lista', now(), jsonb_build_object('html', $5::text)) returning id`,
    [a.org, cuentaId, `535:${randomUUID()}`, contactoId, html],
  );
  return c!.id;
}

const put = (token: string, cuerpo: unknown) => cargar(pedirComo('/api/panel-mcp/integracion', token, { metodo: 'PUT', cuerpo }));
const enfocar = async (token: string, cuentaId: string | null) =>
  assert.equal((await entrar(pedirComo('/api/auth/cliente', token, { metodo: 'PATCH', cuerpo: { cuentaId } }))).status, 200);
const credencial = () =>
  unaFila<{ crm_token_cifrado: string | null; crm_estado: string; fathom_secreto_cifrado: string | null; fathom_sufijo: string | null; crm_cuenta_id: string | null }>(
    admin,
    `select cc.crm_token_cifrado, cc.crm_estado, cc.fathom_secreto_cifrado, cc.fathom_sufijo, c.crm_cuenta_id
       from identidad.cuentas c left join identidad.cuentas_credenciales cc on cc.cuenta_id = c.id where c.id = $1`,
    [comprador],
  );

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith(GHL)) throw new Error(`fetch inesperado: ${u}`);
    const json = (estado: number, c: unknown) => new Response(JSON.stringify(c), { status: estado, headers: { 'content-type': 'application/json' } });
    const token = (new Headers(init?.headers).get('authorization') ?? '').replace(/^Bearer /, '');
    const loc = u.slice(GHL.length).match(/^\/locations\/([^/?]+)$/);
    if (loc) {
      pruebas += 1;
      if (sinRespuesta) return json(503, { message: 'caído' });
      return abre[token] === decodeURIComponent(loc[1]!) ? json(200, { location: { name: 'Subcuenta 535' } }) : json(403, { message: 'no autorizado' });
    }
    return json(200, { contacts: [], tags: [] });
  }) as typeof fetch;

  Object.assign(a, await empresa(SLUGS[0]));
  Object.assign(b, await empresa(SLUGS[1]));
  await admin.query(`update identidad.cuentas set crm = 'ghl', crm_cuenta_id = 'loc535DeOtraEmpresa' where id = $1`, [b.cuenta]);
  lead = await unLead(a.org, a.cuenta, 'Compradora 535', `compradora-535-${randomUUID().slice(0, 6)}@ejemplo.test`);

  const r = await activarRuta(
    new Request(`https://${DOMINIO}/api/welcome/activar/x`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: `https://${DOMINIO}`, 'user-agent': 'prueba-535' },
      body: JSON.stringify({ contrasena: 'una-clave-de-la-535', repetida: 'una-clave-de-la-535' }),
    }),
    { params: Promise.resolve({ token: tokenDelOnboarding({ orgId: a.org, cuentaId: a.cuenta, contactoId: lead }) }) },
  );
  assert.equal(r.status, 200, await r.clone().text());
  tokens.cliente = (r.headers.get('set-cookie') ?? '').slice(COOKIE_SESION.length + 1).split(';')[0]!;
  comprador = (await unaFila<{ cuenta_id: string }>(admin, `select cuenta_id from identidad.compradores where contacto_id = $1`, [lead]))!.cuenta_id;

  // Ya envió su Welcome: acá se prueba su panel abierto. Que nazca cerrado es de la 544.
  await admin.query(`update identidad.compradores set panel_cerrado = false where contacto_id = $1`, [lead]);

  tokens.empresa = await sesionDe(await persona(a.org, 'administrador', []));
  tokens.deLaCuentaDeLaEmpresa = await sesionDe(await persona(a.org, 'usuario', [a.cuenta]));
  const principal = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where es_principal`);
  usuarioDeAria = await persona(principal!.id, 'superadministrador', []);
  tokens.aria = await sesionDe(usuarioDeAria);
});

beforeEach(() => {
  abre = { 'pit-535': SUBCUENTA };
  sinRespuesta = false;
  pruebas = 0;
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

test('la activación le da el panel además del Welcome, y la zona horaria de quien le vendió', async () => {
  const s = await leerRespuesta<{ secciones: { clave: string }[]; tieneWelcome: boolean; puedeCrearPersonas: boolean; puedeCrearClientes: boolean; puedeCrearEmpresas: boolean }>(
    await sesionRuta(pedirComo('/api/auth/sesion', tokens.cliente)),
  );
  assert.deepEqual(s.cuerpo.secciones.map((x) => x.clave).sort(), ['mcp', 'welcome']);
  assert.equal(s.cuerpo.tieneWelcome, true);
  assert.deepEqual([s.cuerpo.puedeCrearPersonas, s.cuerpo.puedeCrearClientes, s.cuerpo.puedeCrearEmpresas], [false, false, false]);
  const c = await unaFila<{ zona_horaria: string }>(admin, `select zona_horaria from identidad.cuentas where id = $1`, [comprador]);
  assert.equal(c?.zona_horaria, 'America/Lima');
});

test('ARIA ve al cliente debajo de su empresa; la empresa lo ve en Clientes; el cliente final no ve la lista', async () => {
  const e = await leerRespuesta<{ organizaciones: { id: string; clientes: { id: string; nombre: string }[] }[] }>(await empresasRuta(pedirComo('/api/admin/organizaciones', tokens.aria)));
  assert.equal(e.estado, 200, JSON.stringify(e.cuerpo));
  assert.deepEqual(e.cuerpo.organizaciones.find((o) => o.id === a.org)?.clientes, [{ id: comprador, nombre: 'Compradora 535' }]);
  assert.deepEqual(e.cuerpo.organizaciones.find((o) => o.id === b.org)?.clientes, []);
  assert.equal((await empresasRuta(pedirComo('/api/admin/organizaciones', tokens.empresa))).status, 403);

  const lista = async () => (await leerRespuesta<{ clientes: { id: string; welcome: string }[] }>(await clientesRuta(pedirComo('/api/panel-mcp/clientes', tokens.empresa)))).cuerpo.clientes;
  assert.deepEqual((await lista()).map((c) => [c.id, c.welcome]), [[comprador, 'sin_empezar']]);
  await guardarWelcome(pedirComo('/api/welcome', tokens.cliente, { metodo: 'PUT', cuerpo: { respuestas: { empresa: 'Marea 535' }, confirmados: [] } }));
  assert.equal((await lista())[0]?.welcome, 'en_curso');
  assert.equal((await clientesRuta(pedirComo('/api/panel-mcp/clientes', tokens.cliente))).status, 403);
});

test('entrar a un cliente muestra sólo el suyo, con su Welcome para mirar; al salir vuelve la empresa', async () => {
  const cuentas = async () => (await leerRespuesta<{ integraciones: { cuentaId: string }[] }>(await integracionRuta(pedirComo('/api/panel-mcp/integracion', tokens.empresa)))).cuerpo.integraciones.map((i) => i.cuentaId);
  const paginas = async () => (await leerRespuesta<{ paginas: { cuentaId: string }[] }>(await captacionRuta(pedirComo('/api/panel-mcp/captacion', tokens.empresa)))).cuerpo.paginas.map((i) => i.cuentaId);
  assert.deepEqual([await cuentas(), await paginas()], [[a.cuenta], [a.cuenta]], 'el panel de la empresa mezcla la cuenta de su comprador');
  assert.equal((await abrirWelcome(pedirComo('/api/welcome', tokens.empresa))).status, 404, 'la empresa tiene un Welcome sin haber entrado a nadie');

  await enfocar(tokens.empresa, comprador);
  assert.deepEqual([await cuentas(), await paginas()], [[comprador], [comprador]]);
  const w = await leerRespuesta<{ mirando?: boolean; respuestas: Record<string, unknown> }>(await abrirWelcome(pedirComo('/api/welcome', tokens.empresa)));
  assert.deepEqual([w.estado, w.cuerpo.mirando, w.cuerpo.respuestas.empresa], [200, true, 'Marea 535']);
  assert.equal((await guardarWelcome(pedirComo('/api/welcome', tokens.empresa, { metodo: 'PUT', cuerpo: { respuestas: { empresa: 'Pisada' }, confirmados: [] } }))).status, 404);
  assert.equal((await enviarWelcome(pedirComo('/api/welcome', tokens.empresa, { metodo: 'POST', cuerpo: { respuestas: {} } }))).status, 404);
  const suyo = await leerRespuesta<{ mirando?: boolean; respuestas: Record<string, unknown> }>(await abrirWelcome(pedirComo('/api/welcome', tokens.cliente)));
  assert.deepEqual([suyo.cuerpo.mirando, suyo.cuerpo.respuestas.empresa], [undefined, 'Marea 535'], 'quien miraba cambió el Welcome del cliente');

  await enfocar(tokens.empresa, null);
  assert.deepEqual(await cuentas(), [a.cuenta]);
  // Y una empresa no entra al cliente de otra.
  const otra = await sesionDe(await persona(b.org, 'administrador', []));
  assert.equal((await entrar(pedirComo('/api/auth/cliente', otra, { metodo: 'PATCH', cuerpo: { cuentaId: comprador } }))).status, 404);
});

test('la subcuenta se guarda sólo si el token la abre: si no, no se guarda nada', async () => {
  // Sin token, no hay con qué probar.
  assert.equal((await put(tokens.cliente, { cuentaId: comprador, crmCuentaId: SUBCUENTA })).status, 400);
  assert.equal(pruebas, 0);
  // Un token de otra subcuenta: GoHighLevel lo rechaza.
  const r = await leerRespuesta(await put(tokens.cliente, { cuentaId: comprador, crmToken: 'pit-ajeno', crmCuentaId: SUBCUENTA }));
  assert.equal(r.estado, 400);
  assert.match(String(r.cuerpo.detalle), /rechazó ese token/);
  // GoHighLevel caído: tampoco.
  sinRespuesta = true;
  assert.equal((await put(tokens.cliente, { cuentaId: comprador, crmToken: 'pit-535', crmCuentaId: SUBCUENTA })).status, 400);
  sinRespuesta = false;
  // La de otra empresa, aunque el token la abriera: 409.
  abre = { 'pit-535': 'loc535DeOtraEmpresa' };
  assert.equal((await put(tokens.cliente, { cuentaId: comprador, crmToken: 'pit-535', crmCuentaId: 'loc535DeOtraEmpresa' })).status, 409);
  const nada = await credencial();
  assert.deepEqual([nada?.crm_cuenta_id, nada?.crm_token_cifrado], [null, null], 'un rechazo dejó algo guardado');
});

test('el cliente carga lo suyo y nada más: ni lo de la empresa ni lo de otra', async () => {
  const r = await put(tokens.cliente, { cuentaId: comprador, crmToken: ' pit-535 ', crmCuentaId: SUBCUENTA });
  assert.equal(r.status, 200, await r.clone().text());
  const c = await credencial();
  assert.deepEqual([descifrar(c!.crm_token_cifrado!), c?.crm_estado, c?.crm_cuenta_id], ['pit-535', 'activa', SUBCUENTA]);
  // La misma subcuenta no se vuelve a probar, y un token nuevo solo no necesita la prueba.
  pruebas = 0;
  assert.equal((await put(tokens.cliente, { cuentaId: comprador, crmToken: 'pit-535', crmCuentaId: SUBCUENTA })).status, 200);
  assert.equal(pruebas, 0);

  for (const cuentaId of [a.cuenta, b.cuenta, randomUUID(), 7]) {
    assert.equal((await put(tokens.cliente, { cuentaId, crmToken: 'pit-x' })).status, 404, `cargó ${String(cuentaId)}`);
  }
  // Alguien limitado a la cuenta DE LA EMPRESA la ve, y no la carga.
  assert.equal((await put(tokens.deLaCuentaDeLaEmpresa, { cuentaId: a.cuenta, crmToken: 'pit-x' })).status, 403);
  // La empresa, sin entrar al cliente, tampoco lo toca desde su panel; entrando, sí. Y la suya no va por acá.
  assert.equal((await put(tokens.empresa, { cuentaId: comprador, crmToken: 'pit-x' })).status, 404);
  assert.equal((await put(tokens.empresa, { cuentaId: a.cuenta, crmToken: 'pit-x' })).status, 409);
  await enfocar(tokens.empresa, comprador);
  assert.equal((await put(tokens.empresa, { cuentaId: comprador, crmToken: 'pit-535' })).status, 200);
  await enfocar(tokens.empresa, null);
  assert.equal(await unaFila(admin, `select 1 from identidad.organizaciones_credenciales where org_id = $1`, [a.org]) ?? null, null, 'se escribió en las credenciales de la empresa');
  // Lo vacío no borra, y un cuerpo sin campos no dice que guardó.
  assert.equal((await put(tokens.cliente, { cuentaId: comprador, crmToken: '' })).status, 400);
  assert.equal((await put(tokens.cliente, { cuentaId: comprador })).status, 400);

  // Nada de esto le abre personas, cuentas ni empresas.
  for (const [ruta, manejador] of [
    ['/api/admin/usuarios', crearUsuario],
    ['/api/admin/cuentas', crearCuenta],
    ['/api/admin/organizaciones', crearEmpresa],
  ] as const) {
    assert.equal((await manejador(pedirComo(ruta, tokens.cliente, { metodo: 'POST', cuerpo: { nombre: 'X', slug: 'x-535' } }))).status, 403, ruta);
  }
  assert.equal((await preguntasRuta(pedirComo('/api/panel-mcp/preguntas', tokens.cliente))).status, 403);
});

test('ve las corridas de su cuenta, no las de la empresa aunque hablen de él', async () => {
  const leadSuyo = await unLead(a.org, comprador, 'Lead del cliente 535', 'lead-535@ejemplo.test');
  const suya = await unaCorrida(comprador, leadSuyo, '<p>La suya</p>');
  const sobreEl = await unaCorrida(a.cuenta, lead, '<p>Lo que la empresa sabe de él</p>');
  const r = await leerRespuesta<{ corridas: { id: string }[] }>(await corridasRuta(pedirComo('/api/panel-mcp/corridas', tokens.cliente)));
  assert.deepEqual([r.estado, r.cuerpo.corridas.map((c) => c.id)], [200, [suya]]);
  const ficha = (id: string) => fichaRuta(pedirComo(`/api/panel-mcp/corridas/${id}/ficha`, tokens.cliente), { params: Promise.resolve({ id }) } as never);
  assert.equal((await ficha(suya)).status, 200);
  assert.equal((await ficha(sobreEl)).status, 404, 'leyó la ficha que la empresa tiene de él');
  // Desde el 2026-12-31 sí ve los cuatro documentos hechos PARA él, por su propia ruta (`543`). Lo que quien vende anota de él, no.
  for (const agente of ['sales_assistant', 'sales_coach']) {
    assert.equal((await documentosRuta(pedirComo(`/api/panel-mcp/documentos?agente=${agente}`, tokens.cliente))).status, 404, agente);
  }

  // La empresa ve las suyas y no las de su comprador, que tiene su propio panel; entrando a él, sólo las de él.
  const deLaEmpresa = async () => (await leerRespuesta<{ corridas: { id: string }[] }>(await corridasRuta(pedirComo('/api/panel-mcp/corridas', tokens.empresa)))).cuerpo.corridas.map((c) => c.id);
  assert.deepEqual(await deLaEmpresa(), [sobreEl]);
  await enfocar(tokens.empresa, comprador);
  assert.deepEqual(await deLaEmpresa(), [suya]);
  await enfocar(tokens.empresa, null);

  // Con dos cuentas y una enfocada, el panel muestra las dos: las corridas de las dos también.
  const segunda = (await unaFila<{ id: string }>(admin, `insert into identidad.cuentas (org_id, nombre, slug) values ($1, 'Segunda 535', 'segunda-535') returning id`, [a.org]))!.id;
  const deDos = await sesionDe(await persona(a.org, 'usuario', [comprador, segunda]));
  await enfocar(deDos, segunda);
  const dos = await leerRespuesta<{ corridas: { id: string }[] }>(await corridasRuta(pedirComo('/api/panel-mcp/corridas', deDos)));
  assert.deepEqual(dos.cuerpo.corridas.map((c) => c.id), [suya], 'el foco escondió las corridas de su otra cuenta');

  const revisar = (cuentaId: string) => requisitosRuta(pedirComo('/api/panel-mcp/requisitos', tokens.cliente, { metodo: 'POST', cuerpo: { cuentaId } }));
  const q = await leerRespuesta<{ requisitos: { clave: string; ok: boolean }[] }>(await revisar(comprador));
  assert.equal(q.estado, 200, JSON.stringify(q.cuerpo));
  assert.deepEqual(q.cuerpo.requisitos.map((x) => x.clave), ['campos', 'formulario', 'cuadrante', 'token', 'mcp', 'fathom', 'research', 'apps']);
  assert.equal(q.cuerpo.requisitos.find((x) => x.clave === 'token')?.ok, true);
  assert.equal((await revisar(a.cuenta)).status, 404);
});

test('ARIA revisa una empresa o a su cliente sin entrar; nadie más, y sólo cuentas de esa empresa', async () => {
  type R = { cuentaId: string; requisitos: { clave: string }[] };
  const revisar = (token: string, org: string, cuerpo: unknown) =>
    revisarEmpresa(pedirComo(`/api/admin/organizaciones/${org}/revisar`, token, { metodo: 'POST', cuerpo }), { params: Promise.resolve({ id: org }) } as never);
  const deLaEmpresa = await leerRespuesta<R>(await revisar(tokens.aria, a.org, {}));
  assert.deepEqual([deLaEmpresa.estado, deLaEmpresa.cuerpo.cuentaId], [200, a.cuenta], JSON.stringify(deLaEmpresa.cuerpo));
  assert.ok(deLaEmpresa.cuerpo.requisitos.some((x) => x.clave === 'onboarding'));
  const delCliente = await leerRespuesta<R>(await revisar(tokens.aria, a.org, { cuentaId: comprador }));
  assert.deepEqual([delCliente.estado, delCliente.cuerpo.cuentaId], [200, comprador]);
  assert.ok(delCliente.cuerpo.requisitos.some((x) => x.clave === 'research') && !delCliente.cuerpo.requisitos.some((x) => x.clave === 'onboarding'));
  assert.ok(!JSON.stringify([deLaEmpresa.cuerpo, delCliente.cuerpo]).includes('pit-'), 'viajó un token');
  // La sesión de ARIA sigue donde estaba: revisar no es entrar.
  const s = await leerRespuesta<{ mirandoOtraOrganizacion: boolean }>(await sesionRuta(pedirComo('/api/auth/sesion', tokens.aria)));
  assert.equal(s.cuerpo.mirandoOtraOrganizacion, false);

  assert.equal((await revisar(tokens.aria, b.org, { cuentaId: comprador })).status, 404, 'revisó por una empresa la cuenta de otra');
  assert.equal((await revisar(tokens.aria, 'x', {})).status, 404);
  for (const t of [tokens.empresa, tokens.cliente]) assert.equal((await revisar(t, a.org, {})).status, 403);
});

test('su Fathom entra por su dirección y queda en su cuenta; el de la empresa no busca ahí', async () => {
  assert.equal((await put(tokens.cliente, { cuentaId: comprador, fathomSecreto: 'sin-prefijo' })).status, 400);
  assert.equal((await put(tokens.cliente, { cuentaId: comprador, fathomSecreto: SECRETO, fathomSufijo: 'Marea' })).status, 200);
  const i = await leerRespuesta<{ fathom: unknown; fathomDeClientes: { cuentaId: string; estado: string; direccion: string }[] }>(await integracionRuta(pedirComo('/api/panel-mcp/integracion', tokens.cliente)));
  assert.equal(i.cuerpo.fathom, null, 'al cliente le llegó el Fathom de la empresa');
  assert.deepEqual(i.cuerpo.fathomDeClientes.map((f) => [f.cuentaId, f.estado]), [[comprador, 'activa']]);
  assert.ok(!JSON.stringify(i.cuerpo).includes('whsec_'), 'viajó el secreto');

  // El mismo correo es lead de la empresa y del cliente: la grabación es del cliente.
  const correo = `repetido-535-${randomUUID().slice(0, 6)}@ejemplo.test`;
  await unLead(a.org, a.cuenta, 'Repetido 535', correo);
  const suyo = await unLead(a.org, comprador, 'Repetido 535', correo);
  const enviar = async (direccion: string, id = 535_000_000 + Math.floor(Math.random() * 1_000_000)) => {
    const fin = new Date(Date.now() - 3600_000);
    const texto = JSON.stringify({
      title: 'Repetido 535 - Marea', meeting_title: 'Repetido 535 - Marea', recording_id: id, share_url: 'https://fathom.video/share/535',
      created_at: fin.toISOString(), recording_start_time: new Date(fin.getTime() - 1_800_000).toISOString(), recording_end_time: fin.toISOString(),
      recorded_by: { name: 'Dueña', email: 'duena@marea535.test', email_domain: 'marea535.test' },
      calendar_invitees: [{ name: 'Repetido', email: correo, is_external: true }],
      transcript: [{ speaker: { display_name: 'Repetido' }, text: 'Hola', timestamp: '00:00:03' }],
    });
    const msg = `msg_${randomUUID()}`;
    const ts = String(Math.floor(Date.now() / 1000));
    const r = await recibirFathom(new Request(direccion, { method: 'POST', headers: { 'webhook-id': msg, 'webhook-timestamp': ts, 'webhook-signature': firmarComoFathom(SECRETO, msg, ts, texto) }, body: texto }));
    return { id, estado: r.status, cuerpo: (await r.json()) as Record<string, unknown> };
  };
  const buena = direccionDelWebhookDelCliente(comprador, 'https://app.ejemplo.test');
  const r = await enviar(buena);
  assert.deepEqual([r.estado, r.cuerpo.estado], [200, 'guardada'], JSON.stringify(r.cuerpo));
  const rec = await unaFila<{ cuenta_id: string; contacto_id: string }>(admin, `select cuenta_id, contacto_id from negocio.recepciones_de_fathom where recording_id = $1`, [r.id]);
  assert.deepEqual([rec?.cuenta_id, rec?.contacto_id], [comprador, suyo]);

  // La clave de una cuenta no sirve para otra, ni como la de una empresa, ni con las dos a la vez.
  const u = new URL(buena);
  const clave = u.searchParams.get('clave')!;
  for (const q of [`cuenta=${a.cuenta}&clave=${clave}`, `empresa=${comprador}&clave=${clave}`, `cuenta=${comprador}&empresa=${a.org}&clave=${clave}`, `cuenta=${comprador}`]) {
    assert.equal((await enviar(`https://app.ejemplo.test/api/fathom/webhook?${q}`)).estado, 403, q);
  }
  assert.equal(await conIdentidad((db) => fathomDelCliente(db, a.cuenta)), null, 'la cuenta de la empresa entró como cliente');

  await admin.query(`insert into identidad.organizaciones_credenciales (org_id, fathom_secreto_cifrado) values ($1, $2)`, [a.org, cifrar(SECRETO)]);
  const deLaEmpresa = await conIdentidad((db) => fathomDeLaEmpresa(db, a.org));
  const busca = deLaEmpresa?.cuentas.map((c) => c.id) ?? [];
  assert.ok(busca.includes(a.cuenta) && !busca.includes(comprador), 'el Fathom de la empresa busca en la cuenta de su comprador');

  // La MISMA grabación por el Fathom de la empresa: la del cliente no la tapa, y cada una queda con el lead de su lado.
  await admin.query(`update identidad.organizaciones_credenciales set fathom_sufijo = 'Marea' where org_id = $1`, [a.org]);
  const misma = await enviar(direccionDelWebhookDeFathom(a.org, 'https://app.ejemplo.test'), r.id);
  assert.deepEqual([misma.cuerpo.estado, misma.cuerpo.ya_estaba], ['guardada', false], 'la grabación del cliente tapó la de la empresa');
  const llamadas = await unaFila<{ cuentas: string[] }>(admin, `select array_agg(cuenta_id::text) cuentas from negocio.llamadas where org_id = $1`, [a.org]);
  assert.deepEqual([...(llamadas?.cuentas ?? [])].sort(), [a.cuenta, comprador].sort());
  // Y un reintento del mismo Fathom sigue siendo uno solo.
  assert.equal((await enviar(buena, r.id)).cuerpo.ya_estaba, true);
  // «Fathom de la empresa» cuenta las suyas, no las del cliente.
  assert.deepEqual(await fathomDeLaEmpresa30(a.org), { llegaron: 1, guardadas: 1 });
});

test('es la cuenta final: no hay Welcome para sus compradores', async () => {
  const suLead = await unLead(a.org, comprador, 'Cliente del cliente 535', `nivel4-${randomUUID().slice(0, 6)}@ejemplo.test`);
  const d = { orgId: a.org, cuentaId: comprador, contactoId: suLead };
  assert.equal(await vigente(d), null);
  assert.ok(await vigente({ ...d, cuentaId: a.cuenta, contactoId: lead }), 'la empresa se quedó sin Welcome');
  // Tampoco la de un cliente que creó la empresa con «Agregar cuenta», que no nació de una compra.
  const aMano = (await unaFila<{ id: string }>(admin, `insert into identidad.cuentas (org_id, nombre, slug) values ($1, 'A mano 535', 'a-mano-535') returning id`, [a.org]))!.id;
  assert.equal(await vigente({ ...d, cuentaId: aMano }), null);
  // Su Brief no recibe enlace y sabe que no hay formulario; el de la empresa, como siempre.
  const inquilino = (cuentaId: string) => ({ orgId: a.org, cuentaId, esDeLaPrincipal: false, limitado: false }) as unknown as InquilinoDelMcp;
  const corrida = async (cuentaId: string, contactoId: string) => enlaceDelOnboardingDeLaCorrida(inquilino(cuentaId), await unaCorrida(cuentaId, contactoId, '<p>x</p>'));
  assert.equal(await corrida(comprador, suLead), null);
  assert.match((await corrida(a.cuenta, lead)) ?? '', /\/welcome\/activar\//);
  const reglas = (agente: string, cuentaId: string) => conIdentidad((db) => reglasDeLasPreguntas(db, agente, inquilino(cuentaId)));
  assert.match(await reglas('brief', comprador), /NO TIENE FORMULARIO DEL BRIEF/);
  assert.equal(await reglas('brief', a.cuenta), '');
  assert.equal(await reglas('research', comprador), '');
  const r = await activarRuta(
    new Request(`https://${DOMINIO}/api/welcome/activar/x`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: `https://${DOMINIO}` },
      body: JSON.stringify({ contrasena: 'una-clave-de-la-535', repetida: 'una-clave-de-la-535' }),
    }),
    { params: Promise.resolve({ token: tokenDelOnboarding(d) }) },
  );
  assert.notEqual(r.status, 200);
  assert.equal((await unaFila<{ n: number }>(admin, `select count(*)::int n from identidad.compradores where org_id = $1`, [a.org]))?.n, 1);
});
