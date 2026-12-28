// EL FUNNEL BUILDER Y EL COPYWRITER (155). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-28)
//
// Corren seguidos después del Estratega, sin aprobación, y desde Comando Central se les piden cambios y anuncios nuevos.
// Entra por la ruta del MCP y por la de los pedidos, con una GoHighLevel de mentira.
//
//   · al guardar el Estratega la plataforma pone `funnel-iniciar`, y al guardar el Funnel Builder, `copywriter-iniciar`;
//     quitándola antes, porque puesta de antes no dispara nada — mutación: no quitarla;
//   · una vez por cliente: rehacer la estrategia no vuelve a correr el embudo — mutación: no mirar si ya entregó;
//   · el Estratega 2 (research.ariaia.com) guarda en la misma columna y no arranca nada: ese lead no compró;
//   · una etiqueta repetida es la misma corrida, y dos pedidos el mismo día son dos — mutación: la clave por día;
//   · en un pedido de cambios el agente manda una sección y las demás no se pierden — mutación: no dejarlas puestas;
//   · no se cierra un pedido sin cumplirlo, ni un Copywriter sin guion o sin anuncios;
//   · una ronda nueva se suma a las anteriores;
//   · el código de la landing se guarda aunque traiga etiquetas y `src=`, y se copia igual — mutación: no escaparlo;
//   · si GoHighLevel falla, el pedido queda y se puede reintentar; si la corrida falló, se cortó o la reemplazó otra, también;
//   · un pedido que todavía no arrancó no se pisa con otro sin avisar;
//   · quien fue una demostración y después paga recibe lo suyo, no lo de la demostración — mutación: mirar sólo el test;
//   · otra empresa no ve ni pide nada de ésta; quien no ve la actividad, tampoco.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, filas, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { ambitoDeUnCliente } from '../../lib/negocio/ambitoDelCliente.ts';
import { pedir as pedirAlAgente } from '../../lib/mcp/pedidos.ts';
import { POST as mcp } from '../../app/api/mcp/route.ts';
import { POST as pedidosRuta } from '../../app/api/panel-mcp/pedidos/route.ts';
import { GET as corridasRuta } from '../../app/api/panel-mcp/corridas/route.ts';
import { GET as fichaRuta } from '../../app/api/panel-mcp/corridas/[id]/ficha/route.ts';

const GHL = 'https://services.leadconnectorhq.com';
const CLIENTE = 'cliente-539';
const fetchOriginal = globalThis.fetch;
let admin: Client;
interface Empresa {
  org: string;
  cuenta: string;
  usuario: string;
  sesion: string;
  token: string;
}
let suya: Empresa;
let otra: Empresa;
let sinPanel = '';

// ── GoHighLevel ─────────────────────────────────────────────────────────────────
const etiquetas = new Map<string, string[]>();
let hechas: string[] = [];
let caida = false;
async function ghlFalsa(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const u = String(url);
  const m = /\/contacts\/([A-Za-z0-9]+)(\/tags)?$/.exec(u);
  if (!u.startsWith(GHL) || !m) throw new Error(`fetch inesperado: ${u}`);
  const json = (c: unknown, e = 200) => new Response(JSON.stringify(c), { status: e, headers: { 'content-type': 'application/json' } });
  if (!m[2]) return json({ message: 'no existe' }, 404);
  if (caida) return json({ message: 'caída' }, 500);
  const { tags } = JSON.parse(String(init!.body)) as { tags: string[] };
  const tenia = etiquetas.get(m[1]!) ?? [];
  hechas.push(`${init!.method === 'DELETE' ? '-' : '+'}${tags.join(',')}`);
  etiquetas.set(m[1]!, init!.method === 'DELETE' ? tenia.filter((t) => !tags.includes(t)) : [...new Set([...tenia, ...tags])]);
  return json({ tags: etiquetas.get(m[1]!) });
}

// ── La siembra ──────────────────────────────────────────────────────────────────
async function empresa(slug: string): Promise<Empresa> {
  const org = (await unaFila<{ id: string }>(admin, `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`, [slug]))!.id;
  const location = `loc539${randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const cuenta = (await unaFila<{ id: string }>(admin, `update identidad.cuentas set crm = 'ghl', crm_cuenta_id = $2 where org_id = $1 and es_por_omision returning id`, [org, location]))!.id;
  await admin.query(`insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id) values ($1, $2, 'activa', $3)`, [org, cifrar(`pit-${location}`), location]);
  const usuario = (await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre) values ($1, 'Admin 539') returning id`, [org]))!.id;
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = 'administrador' and org_id is null`, [usuario]);
  const conexion = (await unaFila<{ id: string }>(admin, `insert into identidad.conexiones_del_mcp (org_id, cuenta_id, usuario_id, client_id) values ($1, $2, $3, $4) returning id`, [org, cuenta, usuario, CLIENTE]))!.id;
  const token = `aria_at_${randomBytes(32).toString('base64url')}`;
  await admin.query(`insert into identidad.tokens_del_mcp (hash, conexion_id, tipo, familia, vence_el) values ($1, $2, 'acceso', $3, now() + interval '1 hour')`, [createHash('sha256').update(token).digest('hex'), conexion, randomUUID()]);
  return { org, cuenta, usuario, token, sesion: await sesionDe(usuario) };
}
async function limpiar(): Promise<void> {
  await admin.query(`delete from identidad.clientes_de_oauth where client_id = $1`, [CLIENTE]);
  for (const o of await filas<{ id: string }>(admin, `select id from identidad.organizaciones where slug in ('rho-539', 'sigma-539')`)) {
    for (const t of ['formularios_de_cliente', 'pedidos_a_los_agentes', 'respuestas_de_los_agentes', 'fuentes_publicas', 'eventos', 'corridas_de_agente', 'contactos']) await admin.query(`delete from negocio.${t} where org_id = $1`, [o.id]);
    for (const t of ['sesiones', 'usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) await admin.query(`delete from identidad.${t} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}
before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  await admin.query(`insert into identidad.clientes_de_oauth (client_id, nombre, redirect_uris, origen) values ($1, 'GHL 539', array['https://app.gohighlevel.com/cb'], 'dcr')`, [CLIENTE]);
  suya = await empresa('rho-539');
  otra = await empresa('sigma-539');
  // Limitada a la cuenta de la empresa: mira, y no toca (`veLaActividad`).
  const u = (await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, 'Limitada 539', true) returning id`, [suya.org]))!.id;
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = 'usuario' and org_id is null`, [u]);
  await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, 'mcp')`, [u]);
  await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [suya.org, u, suya.cuenta]);
  sinPanel = await sesionDe(u);
  globalThis.fetch = ghlFalsa as typeof fetch;
});
after(async () => {
  globalThis.fetch = fetchOriginal;
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

// ── Lo que hacen el agente y la persona ─────────────────────────────────────────
async function llamar(name: string, args: Record<string, unknown>, e = suya): Promise<{ error: boolean; texto: string; valor: Record<string, any> }> {
  const r = await mcp(
    new Request(`https://${DOMINIO}/api/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${e.token}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }),
  );
  const c = (await r.json()) as { result: { isError?: boolean; content: { text: string }[] } };
  const texto = c.result.content[0]!.text;
  return { error: c.result.isError === true, texto, valor: c.result.isError ? {} : JSON.parse(texto) };
}
async function bien(name: string, args: Record<string, unknown>): Promise<Record<string, any>> {
  const r = await llamar(name, args);
  assert.equal(r.error, false, `${name}: ${r.texto}`);
  assert.notEqual(r.valor.ok, false, r.texto);
  return r.valor;
}
async function unLead(): Promise<{ id: string; ghl: string }> {
  const ghl = `ghl539${randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const id = (await unaFila<{ id: string }>(admin, `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, cuadrante) values ($1, $2, $3, 'Lead 539', 'valida') returning id`, [suya.org, suya.cuenta, ghl]))!.id;
  return { id, ghl };
}
const abrir = (agente: string, ghl: string, extra: Record<string, unknown> = {}) => bien('abrir_corrida', { agente, ghl_contact_id: ghl, ...extra });
const DE_LA_ESTRATEGIA = ['inicio', 'clienta_ideal', 'dolores', 'big_idea', 'mecanismo', 'formula', 'valor', 'precio', 'garantia', 'auditoria', 'process_map', 'decisiones'];
async function estratega(ghl: string, extra: Record<string, unknown> = {}): Promise<void> {
  const c = await abrir('estratega', ghl, { clave_de_idempotencia: `estratega:${randomUUID()}`, ...extra });
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: DE_LA_ESTRATEGIA.map((id) => ({ id, html: `<p>${id}</p>` })) });
}
const CODIGO = '<script src="./orb.js" onload="iniciar()"></script>\n<style>.a > b { color: red }</style> & listo';
const PIEZAS = (v = 'v1') => [
  { id: 'resumen', html: `<p>Resumen ${v}</p>` },
  { id: 'formulario', html: `<p>Formulario ${v}</p>` },
  { id: 'agente_chat', html: `<pre class="copiar" data-copiar="Prompt del agente de chat">Chat ${v}</pre>` },
  { id: 'agente_voz', html: `<pre class="copiar" data-copiar="Prompt del agente de voz">Voz ${v}</pre>` },
  { id: 'landing', html: `<pre class="copiar" data-copiar="Prompt de la landing">Landing ${v}\n${CODIGO}</pre>` },
];
async function funnel(ghl: string): Promise<string> {
  const c = await abrir('funnel_builder', ghl);
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: PIEZAS().slice(0, 3), terminar: false });
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: PIEZAS().slice(3) });
  return c.corrida_id as string;
}
const anuncio = (n: number, angulo: string) => ({ id: `anuncios_${n}`, html: `<pre class="copiar" data-copiar="Anuncio · ${angulo}">${angulo}</pre>` });
async function copy(ghl: string): Promise<string> {
  const c = await abrir('copywriter', ghl);
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: [{ id: 'guion_vsl', html: '<p>Guion v1</p>' }, anuncio(1, 'sin esperas')] });
  return c.corrida_id as string;
}
const pedir = async (cuerpo: Record<string, unknown>, sesion = suya.sesion) =>
  leerRespuesta<any>(await pedidosRuta(pedirComo('/api/panel-mcp/pedidos', sesion, { metodo: 'POST', cuerpo })));
const columna = async (id: string, c: string) => (await unaFila<{ v: string | null }>(admin, `select ${c} as v from negocio.respuestas_de_los_agentes where contacto_id = $1`, [id]))?.v ?? '';

test('el Estratega arranca al Funnel Builder, y él al Copywriter: cada uno una vez', async () => {
  const l = await unLead();
  etiquetas.set(l.ghl, ['funnel-iniciar']); // quedó de antes: ponerla sin quitarla no dispararía nada
  hechas = [];
  await estratega(l.ghl);
  assert.deepEqual(hechas, ['-funnel-iniciar', '+funnel-iniciar']);

  const c = await abrir('funnel_builder', l.ghl, { disparador: 'workflow', sujeto: { pieza: 'formulario' } });
  assert.deepEqual([c.reutilizada, c.pedido.tipo], [false, 'siguiente']);
  assert.match(c.siguiente, /leer_secciones con la columna estratega_oferta/);
  assert.doesNotMatch(c.siguiente, /agentes\./, 'le llegó el «siguiente» en SQL');
  // GoHighLevel la dispara dos veces: la misma corrida.
  const doble = await abrir('funnel_builder', l.ghl);
  assert.deepEqual([doble.corrida_id, doble.reutilizada], [c.corrida_id, true]);

  // Sin una obligatoria no cierra, y no pasa al siguiente.
  hechas = [];
  const corta = await llamar('guardar_secciones', { corrida_id: c.corrida_id, secciones: PIEZAS().slice(0, 4) });
  assert.match(corta.texto, /falta la sección obligatoria «landing»/);
  assert.deepEqual(hechas, []);
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: PIEZAS() });
  assert.deepEqual(hechas, ['-copywriter-iniciar', '+copywriter-iniciar']);
  const tarde = await abrir('funnel_builder', l.ghl);
  assert.deepEqual([tarde.corrida_id, tarde.reutilizada, tarde.estado], [c.corrida_id, true, 'lista'], 'una etiqueta tardía volvió a correrlo');

  hechas = [];
  await copy(l.ghl);
  assert.deepEqual(hechas, [], 'después del Copywriter no va nadie');
  // Rehacer la estrategia no vuelve a correr el embudo.
  await estratega(l.ghl);
  assert.deepEqual(hechas, []);
});

test('el código de la landing se guarda y se copia tal cual', async () => {
  const l = await unLead();
  await estratega(l.ghl);
  const id = await funnel(l.ghl);
  const doc = await columna(l.id, 'funnel_builder_embudo');
  assert.ok(!doc.includes('<script'), 'quedó una etiqueta viva');
  const pre = /data-copiar="Prompt de la landing">([\s\S]*?)<\/pre>/.exec(doc)![1]!;
  const leido = pre.replace(/&#61;/g, '=').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  assert.equal(leido, `Landing v1\n${CODIGO}`);
  // Por la ficha llegan el HTML y sus secciones, y la lista dice que es la vigente.
  const f = await leerRespuesta<any>(await fichaRuta(pedirComo(`/api/panel-mcp/corridas/${id}/ficha`, suya.sesion), { params: Promise.resolve({ id }) } as never));
  assert.deepEqual(f.cuerpo.secciones, ['resumen', 'formulario', 'agente_chat', 'agente_voz', 'landing']);
  const lista = await leerRespuesta<any>(await corridasRuta(pedirComo('/api/panel-mcp/corridas', suya.sesion)));
  const c = lista.cuerpo.corridas.find((x: any) => x.id === id);
  assert.deepEqual([c.vigente, c.contactoId], [true, l.id]);
});

test('el Estratega 2 no arranca nada: ese lead no compró', async () => {
  const l = await unLead();
  hechas = [];
  await estratega(l.ghl, { sujeto: { paso: 'research_2' } });
  assert.deepEqual(hechas, []);
  assert.equal((await filas(admin, `select 1 from negocio.pedidos_a_los_agentes where contacto_id = $1`, [l.id])).length, 0);
});

test('pedir cambios: el agente manda una pieza y las demás quedan', async () => {
  const l = await unLead();
  await estratega(l.ghl);
  await funnel(l.ghl);
  hechas = [];
  const r = await pedir({ contactoId: l.id, agente: 'funnel_builder', tipo: 'cambios', secciones: ['agente_chat'], nota: ' Trátalo de usted. ' });
  assert.deepEqual(r.cuerpo, { pedido: true, etiqueta: true }, JSON.stringify(r.cuerpo));
  assert.deepEqual(hechas, ['-funnel-iniciar', '+funnel-iniciar']);

  const c = await abrir('funnel_builder', l.ghl);
  assert.equal(c.reutilizada, false, 'el pedido del mismo día se quedó en la corrida anterior');
  assert.deepEqual([c.pedido.tipo, c.pedido.secciones, c.pedido.nota], ['cambios', ['agente_chat'], 'Trátalo de usted.']);
  assert.match(c.pedido.que_hacer, /YA están puestas/);
  // Mientras trabaja no se le pide otra cosa.
  assert.equal((await pedir({ contactoId: l.id, agente: 'funnel_builder', tipo: 'cambios', secciones: ['landing'], nota: 'x' })).cuerpo.pedido, false);

  // Cerrar sin cambiar nada: se le devuelve una vez.
  const nada = await llamar('guardar_secciones', { corrida_id: c.corrida_id, secciones: [] });
  assert.match(nada.texto, /el pedido era cambiar agente_chat y quedó igual/);
  hechas = [];
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: [PIEZAS('v2')[2]] });
  const doc = await columna(l.id, 'funnel_builder_embudo');
  assert.match(doc, /Chat v2/);
  for (const queda of ['Resumen v1', 'Formulario v1', 'Voz v1', 'Landing v1']) assert.ok(doc.includes(queda), `se perdió ${queda}`);
  assert.doesNotMatch(doc, /Chat v1/);
  // Un cambio en el embudo no arranca otra vez al Copywriter si ya entregó; si no, sí: acá todavía no corrió.
  assert.deepEqual(hechas, ['-copywriter-iniciar', '+copywriter-iniciar']);
});

test('rehacer una landing de dos partes: si ahora cabe en una, no queda pegada la segunda', async () => {
  const l = await unLead();
  await estratega(l.ghl);
  const c = await abrir('funnel_builder', l.ghl);
  const segunda = { id: 'landing_2', html: '<pre class="copiar" data-copiar="Prompt de la landing">Segunda parte</pre>' };
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: [...PIEZAS(), segunda] });
  assert.match(await columna(l.id, 'funnel_builder_embudo'), /Segunda parte/);
  await pedir({ contactoId: l.id, agente: 'funnel_builder', tipo: 'cambios', secciones: ['landing'], nota: 'Más corta' });
  const d = await abrir('funnel_builder', l.ghl);
  await bien('guardar_secciones', { corrida_id: d.corrida_id, secciones: [PIEZAS('v2')[4]] });
  const doc = await columna(l.id, 'funnel_builder_embudo');
  assert.match(doc, /Landing v2/);
  assert.doesNotMatch(doc, /Segunda parte/);
  assert.match(doc, /Chat v1/);
});

test('anuncios nuevos: se suman a los que había, y el Copywriter no cierra incompleto', async () => {
  const l = await unLead();
  await estratega(l.ghl);
  await funnel(l.ghl);
  const primera = await abrir('copywriter', l.ghl);
  const sinAnuncios = { corrida_id: primera.corrida_id, secciones: [{ id: 'guion_vsl', html: '<p>Guion v1</p>' }] };
  for (let i = 0; i < 2; i += 1) assert.match((await llamar('guardar_secciones', sinAnuncios)).texto, /falta anuncios_1/, 'cerró sin anuncios');
  await bien('guardar_secciones', { ...sinAnuncios, secciones: [...sinAnuncios.secciones, anuncio(1, 'sin esperas')] });

  assert.equal((await pedir({ contactoId: l.id, agente: 'copywriter', tipo: 'anuncios_nuevos', nota: '' })).cuerpo.pedido, true);
  const c = await abrir('copywriter', l.ghl);
  assert.deepEqual([c.pedido.tipo, c.pedido.ronda, c.pedido.nota], ['anuncios_nuevos', 2, null]);
  assert.match((await llamar('guardar_secciones', { corrida_id: c.corrida_id, secciones: [anuncio(1, 'otra cosa')] })).texto, /una sección nueva, anuncios_2/);
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: [anuncio(2, 'domingo libre')] });
  const doc = await columna(l.id, 'copywriter_guion_y_anuncios');
  for (const queda of ['Guion v1', '>sin esperas<', '>domingo libre<']) assert.ok(doc.includes(queda), `se perdió ${queda}`);
  // Una tercera el mismo día es otra corrida, y otra ronda.
  await pedir({ contactoId: l.id, agente: 'copywriter', tipo: 'anuncios_nuevos' });
  const t = await abrir('copywriter', l.ghl);
  assert.deepEqual([t.reutilizada, t.pedido.ronda], [false, 3]);
});

test('si GoHighLevel o el agente fallan, el pedido queda a la vista y se reintenta', async () => {
  const l = await unLead();
  await estratega(l.ghl);
  await funnel(l.ghl);
  const ambito = ambitoDeUnCliente(suya.org, suya.cuenta);
  caida = true;
  try {
    assert.deepEqual(await pedirAlAgente(ambito, { contactoId: l.id, agente: 'funnel_builder', tipo: 'cambios', secciones: ['landing'], nota: 'Más corta', usuarioId: suya.usuario }, undefined, [1]), { tipo: 'pedido', etiqueta: false });
  } finally {
    caida = false;
  }
  const pendientes = async () => ((await leerRespuesta<any>(await corridasRuta(pedirComo('/api/panel-mcp/corridas', suya.sesion)))).cuerpo.pedidos as any[]).filter((p) => p.contactoId === l.id && p.agente === 'funnel_builder');
  assert.deepEqual((await pendientes()).map((p) => [p.tipo, p.estado]), [['cambios', 'sin_etiqueta']]);
  assert.deepEqual((await pedir({ contactoId: l.id, agente: 'funnel_builder', tipo: 'reintentar' })).cuerpo, { pedido: true, etiqueta: true });
  assert.deepEqual((await pendientes()).map((p) => p.estado), ['esperando']);

  const c = await abrir('funnel_builder', l.ghl);
  assert.equal(c.pedido.nota, 'Más corta', 'el reintento perdió lo pedido');
  await bien('fallar_corrida', { corrida_id: c.corrida_id, error: 'se cortó' });
  assert.deepEqual((await pendientes()).map((p) => p.estado), ['fallo']);
  await pedir({ contactoId: l.id, agente: 'funnel_builder', tipo: 'reintentar' });
  const d = await abrir('funnel_builder', l.ghl);
  assert.deepEqual([d.reutilizada, d.pedido.nota], [false, 'Más corta'], 'el reintento se quedó en la corrida fallida');
  await bien('guardar_secciones', { corrida_id: d.corrida_id, secciones: [PIEZAS('v2')[4]] });
  assert.deepEqual(await pendientes(), []);
  assert.match((await pedir({ contactoId: l.id, agente: 'funnel_builder', tipo: 'reintentar' })).cuerpo.detalle, /ya terminó/);
});

const pendientesDe = async (id: string) =>
  ((await leerRespuesta<any>(await corridasRuta(pedirComo('/api/panel-mcp/corridas', suya.sesion)))).cuerpo.pedidos as any[]).filter((p) => p.contactoId === id).map((p) => [p.agente, p.estado]);

test('una corrida que se cortó o que reemplazó el chat sigue a la vista, y se puede descartar', async () => {
  const l = await unLead();
  await estratega(l.ghl);
  const c = await abrir('funnel_builder', l.ghl);
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: PIEZAS().slice(0, 2), terminar: false });
  assert.deepEqual(await pendientesDe(l.id), [], 'está trabajando');
  await admin.query(`update negocio.corridas_de_agente set abierta_el = now() - interval '31 minutes' where id = $1`, [c.corrida_id]);
  assert.deepEqual(await pendientesDe(l.id), [['funnel_builder', 'fallo']]);
  await pedir({ contactoId: l.id, agente: 'funnel_builder', tipo: 'reintentar' });
  const d = await abrir('funnel_builder', l.ghl);
  assert.equal(d.reutilizada, false);
  // El chat abre otra encima, y no termina.
  const chat = await abrir('funnel_builder', l.ghl, { identificado_por: 'correo' });
  assert.deepEqual(await pendientesDe(l.id), [], 'la que la reemplazó está en curso');
  await bien('fallar_corrida', { corrida_id: chat.corrida_id, error: 'x' });
  assert.deepEqual(await pendientesDe(l.id), [['funnel_builder', 'fallo']]);
  assert.equal((await pedir({ contactoId: l.id, agente: 'funnel_builder', tipo: 'descartar' })).cuerpo.descartado, true);
  assert.deepEqual(await pendientesDe(l.id), []);
});

test('un pedido que todavía no arrancó no se pisa; uno viejo que nadie tomó, sí', async () => {
  const l = await unLead();
  await estratega(l.ghl);
  await funnel(l.ghl);
  const uno = { contactoId: l.id, agente: 'funnel_builder', tipo: 'cambios', secciones: ['agente_chat'], nota: 'De usted' };
  assert.equal((await pedir(uno)).cuerpo.pedido, true);
  const dos = await pedir({ ...uno, secciones: ['landing'], nota: 'Más corta' });
  assert.equal(dos.cuerpo.pedido, false);
  assert.match(dos.cuerpo.texto, /Ya hay un pedido esperando/);
  await admin.query(`update negocio.pedidos_a_los_agentes set etiqueta_el = now() - interval '6 minutes' where contacto_id = $1 and tipo = 'cambios'`, [l.id]);
  assert.equal((await pedir({ ...uno, secciones: ['landing'], nota: 'Más corta' })).cuerpo.pedido, true);
  assert.deepEqual((await abrir('funnel_builder', l.ghl)).pedido.secciones, ['landing']);
});

test('dos piezas pedidas y el agente se olvida de una: lo que mandó no se pierde', async () => {
  const l = await unLead();
  await estratega(l.ghl);
  await funnel(l.ghl);
  await pedir({ contactoId: l.id, agente: 'funnel_builder', tipo: 'cambios', secciones: ['agente_chat', 'landing'], nota: 'De usted' });
  const c = await abrir('funnel_builder', l.ghl);
  const r = await llamar('guardar_secciones', { corrida_id: c.corrida_id, secciones: [PIEZAS('v2')[2]] });
  assert.match(r.texto, /cambiar landing .*ya quedó guardado/);
  await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: [PIEZAS('v2')[4]] });
  const doc = await columna(l.id, 'funnel_builder_embudo');
  assert.match(doc, /Chat v2[^]*Landing v2/);
});

test('quien fue una demostración y después paga recibe su propio embudo', async () => {
  const l = await unLead();
  const formulario = (modo: string, hace: string) =>
    admin.query(`insert into negocio.formularios_de_cliente (org_id, cuenta_id, contacto_id, modo, respuestas, enviado_el) values ($1, $2, $3, $4, '{}', now() - $5::interval)`, [suya.org, suya.cuenta, l.id, modo, hace]);
  await formulario('test', '2 hours');
  await estratega(l.ghl);
  const demo = await funnel(l.ghl);
  await copy(l.ghl);
  await admin.query(`update negocio.corridas_de_agente set abierta_el = now() - interval '1 hour' where contacto_id = $1`, [l.id]);
  hechas = [];
  await estratega(l.ghl);
  assert.deepEqual(hechas, [], 'la misma demostración lo corrió dos veces');
  await formulario('original', '1 minute');
  await estratega(l.ghl);
  assert.deepEqual(hechas, ['-funnel-iniciar', '+funnel-iniciar'], 'se quedó con el embudo de la demostración');
  assert.notEqual(await funnel(l.ghl), demo);
  hechas = [];
  await estratega(l.ghl);
  assert.deepEqual(hechas, []);
});

test('lo que no se puede pedir, y quién no puede', async () => {
  const l = await unLead();
  const base = { contactoId: l.id, agente: 'funnel_builder' };
  assert.match((await pedir({ ...base, tipo: 'cambios', secciones: ['landing'], nota: 'x' })).cuerpo.detalle, /todavía no entregó/);
  await estratega(l.ghl);
  await funnel(l.ghl);
  for (const malo of [
    { ...base, tipo: 'cambios', secciones: [], nota: 'x' },
    { ...base, tipo: 'cambios', secciones: ['landing'], nota: ' ' },
    { ...base, tipo: 'cambios', secciones: ['resumen'], nota: 'x' },
    { ...base, tipo: 'anuncios_nuevos' },
    { ...base, tipo: 'siguiente' },
    { ...base, tipo: 'cambios', secciones: ['landing'], nota: 'x'.repeat(2001) },
  ]) assert.equal((await pedir(malo)).estado, 400, JSON.stringify(malo).slice(0, 90));
  const bueno = { ...base, tipo: 'cambios', secciones: ['landing'], nota: 'x' };
  assert.equal((await pedir({ ...bueno, agente: 'research' })).estado, 404);
  assert.equal((await pedir(bueno, otra.sesion)).estado, 404, 'otra empresa pidió sobre un lead ajeno');
  assert.equal((await pedir(bueno, sinPanel)).estado, 403);
  const deLaOtra = await leerRespuesta<any>(await corridasRuta(pedirComo('/api/panel-mcp/corridas', otra.sesion)));
  assert.deepEqual([deLaOtra.cuerpo.corridas, deLaOtra.cuerpo.pedidos], [[], []]);
});
