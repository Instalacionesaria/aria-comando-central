// Pedir otra versión del Research y de la Estrategia (rediseño, V6, 160, 2026-12-31). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// Entra por la ruta del MCP con lo que los agentes mandan HOY (la clave por día de sus instrucciones), y por la de los pedidos,
// con una GoHighLevel de mentira. QUÉ PUEDE FALLAR EN SILENCIO:
//
//   · que la versión pedida se quede en la corrida de la mañana, porque la clave es una por día — mutación: no cambiarla;
//   · que otra versión del Research rehaga la Estrategia, aunque el agente ponga la etiqueta — mutación: sacar el freno;
//   · que ese freno, o un pedido ya cumplido, corte la cadena de un cliente que paga después — mutación: no mirar los envíos;
//   · que la nueva tape a la vigente antes de terminar, o que una que falló la borre;
//   · que se rehagan los dos a la vez — mutación: un candado por agente;
//   · que el comprador pida sobre lo que le hicieron a él, u otra empresa sobre un lead ajeno;
//   · que un Research de 40 minutos salga como caído;
//   · que el Welcome de quien paga después no arranque nada, porque la etiqueta quedó puesta de la versión — mutación: no quitarla;
//   · que descartar un pedido que ya disparó lo deje correr sin la nota.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, filas, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo } from '../apoyo/closer.ts';
import { sembrador, type EmpresaDePrueba } from '../apoyo/panelNuevo.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { ambitoDeUnCliente } from '../../lib/negocio/ambitoDelCliente.ts';
import { enviarElOnboarding } from '../../lib/onboarding/enviar.ts';
import { preguntasDe } from '../../lib/onboarding/plantillas.ts';
import { pedir as pedirAlAgente } from '../../lib/mcp/pedidos.ts';
import { POST as mcp } from '../../app/api/mcp/route.ts';
import { POST as pedidosRuta } from '../../app/api/panel-mcp/pedidos/route.ts';
import { GET as corridasRuta } from '../../app/api/panel-mcp/corridas/route.ts';
import { GET as documentosRuta } from '../../app/api/panel-mcp/documentos/route.ts';

const GHL = 'https://services.leadconnectorhq.com';
const M = randomUUID().slice(0, 8);
const CLIENTE = `cliente-545-${M}`;
const fetchOriginal = globalThis.fetch;
let admin: Client;
const s = sembrador(() => admin, M);
let suya: EmpresaDePrueba & { token: string; sesion: string };
let otra: string;
let usuarioId = '';

let hechas: string[] = [];
let caida = false;
/** Sólo falla al quitar una etiqueta. */
let noQuita = false;
/** Las que tiene cada contacto: GoHighLevel sólo dispara cuando se AGREGA una. */
const puestas = new Map<string, Set<string>>();
let disparadas: string[] = [];
async function ghlFalsa(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const u = String(url);
  if (!u.startsWith(GHL)) throw new Error(`fetch inesperado: ${u}`);
  const json = (c: unknown, e = 200) => new Response(JSON.stringify(c), { status: e, headers: { 'content-type': 'application/json' } });
  if (!u.endsWith('/tags')) return init?.method === 'PUT' ? json({ contact: {} }) : json({ message: 'no existe' }, 404);
  if (caida || (noQuita && init!.method === 'DELETE')) return json({ message: 'caída' }, 500);
  const { tags } = JSON.parse(String(init!.body)) as { tags: string[] };
  hechas.push(`${init!.method === 'DELETE' ? '-' : '+'}${tags.join(',')}`);
  const quien = u.split('/').at(-2)!;
  const tiene = puestas.get(quien) ?? new Set();
  for (const t of tags) {
    if (init!.method === 'DELETE') tiene.delete(t);
    else if (!tiene.has(t)) disparadas.push(t);
    if (init!.method !== 'DELETE') tiene.add(t);
  }
  puestas.set(quien, tiene);
  return json({ tags });
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await admin.query(`insert into identidad.clientes_de_oauth (client_id, nombre, redirect_uris, origen) values ($1, 'GHL 545', array['https://app.gohighlevel.com/cb'], 'dcr')`, [CLIENTE]);
  const e = await s.empresa('tau-545');
  const location = `loc545${randomUUID().replace(/-/g, '').slice(0, 14)}`;
  await admin.query(`update identidad.cuentas set crm = 'ghl', crm_cuenta_id = $2 where id = $1`, [e.cuenta, location]);
  await admin.query(`insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id) values ($1, $2, 'activa', $3)`, [e.org, cifrar(`pit-${location}`), location]);
  const sesion = await s.persona(e.org, 'administrador');
  usuarioId = (await s.uno<{ id: string }>(`select id from identidad.usuarios where org_id = $1`, [e.org])).id;
  const conexion = await s.uno<{ id: string }>(`insert into identidad.conexiones_del_mcp (org_id, cuenta_id, usuario_id, client_id) values ($1, $2, $3, $4) returning id`, [e.org, e.cuenta, usuarioId, CLIENTE]);
  const token = `aria_at_${randomBytes(32).toString('base64url')}`;
  await admin.query(`insert into identidad.tokens_del_mcp (hash, conexion_id, tipo, familia, vence_el) values ($1, $2, 'acceso', $3, now() + interval '1 hour')`, [createHash('sha256').update(token).digest('hex'), conexion.id, randomUUID()]);
  suya = { ...e, token, sesion };
  otra = await s.persona((await s.empresa('ypsilon-545')).org, 'administrador');
  globalThis.fetch = ghlFalsa as typeof fetch;
});
after(async () => {
  globalThis.fetch = fetchOriginal;
  try {
    await admin.query(`delete from identidad.clientes_de_oauth where client_id = $1`, [CLIENTE]);
    await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [suya.org]);
    for (const t of ['pedidos_a_los_agentes', 'fuentes_publicas', 'eventos']) await admin.query(`delete from negocio.${t} where org_id = $1`, [suya.org]);
    await s.limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

// ── Lo que hacen el agente y la persona ─────────────────────────────────────────
type Agente = 'research' | 'estratega' | 'funnel_builder' | 'copywriter';
interface Lead {
  id: string;
  ghl: string;
}
async function llamar(name: string, args: Record<string, unknown>): Promise<{ error: boolean; texto: string; valor: Record<string, any> }> {
  const r = await mcp(
    new Request(`https://${DOMINIO}/api/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${suya.token}`, 'content-type': 'application/json', accept: 'application/json' },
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
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const delDia = (agente: Agente, l: Lead) => `${agente}:${l.ghl}:${HOY}`;
/** Un disparo por la etiqueta, tal como lo mandan sus instrucciones publicadas. */
const disparo = (agente: Agente, l: Lead, extra: Record<string, unknown> = {}) =>
  bien('abrir_corrida', { agente, ghl_contact_id: l.ghl, clave_de_idempotencia: delDia(agente, l), entrada: { fuentes: {} }, disparador: 'workflow', modo: 'activo', identificado_por: 'workflow', ...extra });
const SECCIONES: Record<'research' | 'estratega', string[]> = {
  research: ['resumen', 'a_quien', 'dolores', 'quien_lo_resuelve', 'precio', 'segmentos', 'conclusiones', 'fuentes'],
  estratega: ['inicio', 'clienta_ideal', 'dolores', 'big_idea', 'mecanismo', 'formula', 'valor', 'precio', 'garantia', 'auditoria', 'process_map', 'decisiones'],
};
async function terminar(agente: 'research' | 'estratega', corrida: string, v: string): Promise<void> {
  const args = { corrida_id: corrida, secciones: SECCIONES[agente].map((id) => ({ id, html: `<p>${id} ${v}</p>` })) };
  // A una empresa que no es ARIA se le piden una vez los mínimos de evidencia (533).
  if (agente === 'research') await llamar('guardar_secciones', args);
  assert.equal((await bien('guardar_secciones', args)).terminado, true);
}
const COLUMNA = { research: 'research_market_research', estratega: 'estratega_oferta' } as const;
const vigente = async (l: Lead, agente: 'research' | 'estratega') =>
  /resumen (v\d)|inicio (v\d)/.exec((await unaFila<{ v: string | null }>(admin, `select ${COLUMNA[agente]} as v from negocio.respuestas_de_los_agentes where contacto_id = $1`, [l.id]))?.v ?? '')?.slice(1).find(Boolean);
async function unLead(): Promise<Lead> {
  const id = await s.lead(suya, 'Lead 545');
  return { id, ghl: (await s.uno<{ g: string }>(`select ghl_contact_id as g from negocio.contactos where id = $1`, [id])).g };
}
/** Todo lo de este lead, hace tanto: como si hubiera sido otro día. */
const hace = (l: Lead, cuanto: string) =>
  Promise.all([
    admin.query(`update negocio.corridas_de_agente set abierta_el = abierta_el - $2::interval, terminada_el = terminada_el - $2::interval, clave_de_idempotencia = clave_de_idempotencia || ':' || $3 where contacto_id = $1`, [l.id, cuanto, randomUUID().slice(0, 6)]),
    admin.query(`update negocio.pedidos_a_los_agentes set pedido_el = pedido_el - $2::interval, etiqueta_el = etiqueta_el - $2::interval where contacto_id = $1`, [l.id, cuanto]),
  ]);
/** Un cliente con su Research y su Estrategia hechos hoy. */
async function conLosDos(): Promise<Lead> {
  const l = await unLead();
  await terminar('research', (await disparo('research', l)).corrida_id, 'v1');
  await terminar('estratega', (await disparo('estratega', l)).corrida_id, 'v1');
  hechas = [];
  return l;
}
const pedir = async (cuerpo: Record<string, unknown>, sesion = suya.sesion) => leerRespuesta<any>(await pedidosRuta(pedirComo('/api/panel-mcp/pedidos', sesion, { metodo: 'POST', cuerpo })));
const version = (l: Lead, agente: Agente, nota: string | null = 'Enfócate en clínicas', sesion = suya.sesion) => pedir({ contactoId: l.id, agente, tipo: 'version', nota }, sesion);
const PEDIDO = { pedido: true, etiqueta: true };
const lista = async () => (await leerRespuesta<any>(await corridasRuta(pedirComo('/api/panel-mcp/corridas', suya.sesion)))).cuerpo;
/** Sin el arranque del embudo, que acá no corre nunca. */
const pendientes = async (l: Lead) => ((await lista()).pedidos as any[]).filter((p) => p.contactoId === l.id && p.agente !== 'funnel_builder').map((p) => [p.agente, p.tipo, p.estado]);
const envio = (l: Lead, modo: 'test' | 'original') =>
  admin.query(`insert into negocio.formularios_de_cliente (org_id, cuenta_id, contacto_id, modo, respuestas, enviado_el) values ($1, $2, $3, $4, '{}', now())`, [suya.org, suya.cuenta, l.id, modo]);
const welcome = (l: Lead) =>
  admin.query(`insert into negocio.onboardings (org_id, cuenta_id, contacto_id, plantilla, respuestas, ficha_html, enviado_el) values ($1, $2, $3, 'negocios', '{}', '<p>f</p>', now())`, [suya.org, suya.cuenta, l.id]);

test('el mismo día: una corrida nueva con la nota, y la vigente no cambia hasta que termina', async () => {
  for (const agente of ['research', 'estratega'] as const) {
    const l = await conLosDos();
    assert.deepEqual((await version(l, agente, ' Enfócate en clínicas ')).cuerpo, PEDIDO);
    const etiqueta = agente === 'research' ? 'research-iniciar' : 'estratega-iniciar';
    assert.deepEqual(hechas, [`-${etiqueta}`, `+${etiqueta}`], 'puesta de antes, no dispara nada');
    assert.deepEqual(await pendientes(l), [[agente, 'version', 'esperando']]);

    const c = await disparo(agente, l);
    assert.equal(c.reutilizada, false, 'se quedó en la corrida de la mañana');
    assert.deepEqual([c.pedido.tipo, c.pedido.nota], ['version', 'Enfócate en clínicas']);
    assert.match(c.pedido.que_hacer, agente === 'research' ? /NO pongas la etiqueta estratega-iniciar/ : /doce pestañas/);
    // GoHighLevel la dispara dos veces: la misma, sin el pedido, y el agente termina.
    const doble = await disparo(agente, l);
    assert.deepEqual([doble.corrida_id, doble.reutilizada, doble.pedido], [c.corrida_id, true, undefined]);
    assert.deepEqual(await pendientes(l), []);

    await bien('guardar_secciones', { corrida_id: c.corrida_id, secciones: [{ id: 'precio', html: '<p>precio v2</p>' }], terminar: false });
    assert.equal(await vigente(l, agente), 'v1', 'la nueva tapó a la vigente antes de terminar');
    await terminar(agente, c.corrida_id, 'v2');
    assert.equal(await vigente(l, agente), 'v2');
    const tarde = await disparo(agente, l);
    assert.deepEqual([tarde.corrida_id, tarde.reutilizada], [c.corrida_id, true], 'una etiqueta tardía la volvió a correr');
  }
});

test('la etiqueta doble leída a la vez: una trabaja y la otra termina', async () => {
  const l = await conLosDos();
  await version(l, 'research');
  const c = await disparo('research', l);
  // Como la lee la segunda si llega entre que la primera abrió y anotó su corrida.
  await admin.query(`update negocio.pedidos_a_los_agentes set corrida_id = null where contacto_id = $1 and tipo = 'version'`, [l.id]);
  const doble = await disparo('research', l);
  assert.deepEqual([doble.corrida_id, doble.reutilizada, doble.pedido], [c.corrida_id, true, undefined], 'a la segunda también le dijeron que trabaje');
});

test('otra versión del Research no rehace la Estrategia, aunque el agente ponga la etiqueta', async () => {
  const l = await conLosDos();
  await hace(l, '3 days');
  const suEstrategia = (await s.uno<{ id: string }>(`select id from negocio.corridas_de_agente where contacto_id = $1 and agente = 'estratega'`, [l.id])).id;
  await version(l, 'research');
  await terminar('research', (await disparo('research', l)).corrida_id, 'v2');
  const e = await disparo('estratega', l);
  assert.deepEqual([e.corrida_id, e.reutilizada, e.estado], [suEstrategia, true, 'lista']);
  // Sin clave, lo mismo: la arma la base.
  assert.equal((await disparo('estratega', l, { clave_de_idempotencia: undefined })).corrida_id, suEstrategia);
  // Pero si después la pide una persona, sí.
  assert.deepEqual((await version(l, 'estratega')).cuerpo, PEDIDO);
  const pedida = await disparo('estratega', l);
  assert.deepEqual([pedida.reutilizada, pedida.pedido?.tipo], [false, 'version']);
});

test('el freno tiene límite: a los 30 minutos, o después de un Research que nadie pidió, el Estratega abre como siempre', async () => {
  const l = await conLosDos();
  await hace(l, '3 days');
  await version(l, 'research');
  await terminar('research', (await disparo('research', l)).corrida_id, 'v2');
  await admin.query(`update negocio.corridas_de_agente set terminada_el = now() - interval '31 minutes' where contacto_id = $1 and agente = 'research' and terminada_el > now() - interval '1 day'`, [l.id]);
  assert.equal((await disparo('estratega', l)).reutilizada, false);

  const n = await conLosDos();
  await hace(n, '3 days');
  await terminar('research', (await disparo('research', n)).corrida_id, 'v2');
  assert.equal((await disparo('estratega', n)).reutilizada, false);
});

test('si la Estrategia todavía no existe, el Research pedido sí la arranca', async () => {
  const l = await unLead();
  await terminar('research', (await disparo('research', l)).corrida_id, 'v1');
  await version(l, 'research');
  const c = await disparo('research', l);
  assert.match(c.pedido.que_hacer, /pon la etiqueta estratega-iniciar, como siempre/);
  await terminar('research', c.corrida_id, 'v2');
  assert.equal((await disparo('estratega', l)).reutilizada, false);
});

test('otra versión de la Estrategia no rehace el embudo que ya está', async () => {
  const l = await conLosDos();
  await s.corrida(suya, l.id, 'funnel_builder', { columna: 'funnel_builder_embudo', hace: '1 minute' });
  await version(l, 'estratega');
  hechas = [];
  await terminar('estratega', (await disparo('estratega', l)).corrida_id, 'v2');
  assert.deepEqual(hechas, []);
});

test('si falla, sigue la anterior; se reintenta con la misma nota, o se descarta', async () => {
  const l = await conLosDos();
  await version(l, 'estratega', 'Más corta');
  await bien('fallar_corrida', { corrida_id: (await disparo('estratega', l)).corrida_id, error: 'se cortó' });
  assert.equal(await vigente(l, 'estratega'), 'v1');
  assert.deepEqual(await pendientes(l), [['estratega', 'version', 'fallo']]);
  // La etiqueta puesta a mano en GoHighLevel: también con la nota.
  const aMano = await disparo('estratega', l);
  assert.deepEqual([aMano.reutilizada, aMano.pedido?.nota], [false, 'Más corta']);
  await bien('fallar_corrida', { corrida_id: aMano.corrida_id, error: 'otra vez' });

  assert.deepEqual((await pedir({ contactoId: l.id, agente: 'estratega', tipo: 'reintentar' })).cuerpo, PEDIDO);
  assert.deepEqual(await pendientes(l), [['estratega', 'version', 'esperando']]);
  const c = await disparo('estratega', l);
  assert.deepEqual([c.reutilizada, c.pedido?.nota], [false, 'Más corta']);
  await bien('fallar_corrida', { corrida_id: c.corrida_id, error: 'y otra' });
  assert.equal((await pedir({ contactoId: l.id, agente: 'estratega', tipo: 'descartar' })).cuerpo.descartado, true);
  assert.deepEqual(await pendientes(l), [], 'volvió a la lista el que se había reintentado');
  assert.match((await pedir({ contactoId: l.id, agente: 'estratega', tipo: 'reintentar' })).cuerpo.detalle, /No hay nada que reintentar/);
});

test('GoHighLevel caída: el pedido queda a la vista y se reintenta', async () => {
  const l = await conLosDos();
  caida = true;
  try {
    assert.deepEqual(await pedirAlAgente(ambitoDeUnCliente(suya.org, suya.cuenta), { contactoId: l.id, agente: 'research', tipo: 'version', secciones: [], nota: 'Más corta', usuarioId }, undefined, [1]), { tipo: 'pedido', etiqueta: false });
  } finally {
    caida = false;
  }
  assert.deepEqual(await pendientes(l), [['research', 'version', 'sin_etiqueta']]);
  assert.deepEqual((await pedir({ contactoId: l.id, agente: 'research', tipo: 'reintentar' })).cuerpo, PEDIDO);
  assert.equal((await disparo('research', l)).pedido.nota, 'Más corta');
});

test('de a uno por cliente, entre los dos agentes', async () => {
  const l = await conLosDos();
  // Una carrera de verdad: `Promise.all` solo no cruza las transacciones. Se toma el candado del cliente, los dos se quedan
  // esperándolo, y recién ahí se suelta.
  const traba = await conectar('admin');
  const clave = `hashtextextended('pedido:' || $1 || ':versiones', 0)`;
  await traba.query(`select pg_advisory_lock(${clave})`, [l.id]);
  const los = Promise.all([version(l, 'research'), version(l, 'estratega')]);
  try {
    let esperan = 0;
    for (let i = 0; i < 100 && esperan < 2; i += 1) {
      await new Promise((r) => setTimeout(r, 50));
      esperan = (await s.uno<{ n: number }>(`select count(*)::int as n from pg_locks k where k.locktype = 'advisory' and not k.granted and k.database = (select oid from pg_database where datname = current_database())
                                               and ((k.classid::bigint << 32) | k.objid::bigint) = ${clave}`, [l.id])).n;
    }
    assert.equal(esperan, 2, 'no comparten el candado: se rehacen los dos a la vez');
  } finally {
    await traba.query(`select pg_advisory_unlock(${clave})`, [l.id]);
  }
  const dos = await los;
  assert.equal(dos.filter((r) => r.cuerpo.pedido).length, 1, JSON.stringify(dos.map((r) => r.cuerpo)));
  const cual = dos[1].cuerpo.pedido ? 'estratega' : 'research';
  const elOtro = cual === 'research' ? 'estratega' : 'research';
  await disparo(cual, l);
  assert.match((await version(l, elOtro)).cuerpo.texto, /los dos no se rehacen a la vez/);
  assert.match((await version(l, cual)).cuerpo.texto, /Espera a que termine/);
});

test('un pedido ya cumplido no frena la cadena del cliente que paga después', async () => {
  for (const enviar of [welcome, (l: Lead) => envio(l, 'original')]) {
    const l = await unLead();
    await envio(l, 'test');
    await admin.query(`update negocio.formularios_de_cliente set enviado_el = now() - interval '4 days' where contacto_id = $1`, [l.id]);
    await terminar('research', (await disparo('research', l)).corrida_id, 'v1');
    await terminar('estratega', (await disparo('estratega', l)).corrida_id, 'v1');
    await hace(l, '3 days');
    await version(l, 'research');
    await terminar('research', (await disparo('research', l)).corrida_id, 'v2');
    await enviar(l);
    const r = await disparo('research', l);
    assert.deepEqual([r.reutilizada, r.pedido], [false, undefined], 'el Research del cliente se quedó en la versión pedida antes');
    await terminar('research', r.corrida_id, 'v3');
    hechas = [];
    const e = await disparo('estratega', l);
    assert.equal(e.reutilizada, false);
    await terminar('estratega', e.corrida_id, 'v3');
    assert.deepEqual(hechas, ['-funnel-iniciar', '+funnel-iniciar']);
  }
});

test('lo de la demostración no cuenta como su estrategia: pagó, y el Estratega corre', async () => {
  const l = await conLosDos();
  await admin.query(`update negocio.corridas_de_agente set abierta_el = abierta_el - interval '2 hours' where contacto_id = $1`, [l.id]);
  await envio(l, 'test');
  await admin.query(`update negocio.formularios_de_cliente set enviado_el = now() - interval '3 hours' where contacto_id = $1`, [l.id]);
  await envio(l, 'original');
  await version(l, 'research');
  const c = await disparo('research', l);
  assert.match(c.pedido.que_hacer, /como siempre/);
  await terminar('research', c.corrida_id, 'v2');
  assert.equal((await disparo('estratega', l, { clave_de_idempotencia: `estratega:${l.ghl}:2020-01-01` })).reutilizada, false);
});

const respuestasDelWelcome = () =>
  Object.fromEntries(
    preguntasDe('negocios').filter((p) => p.obligatoria).map((p) => [p.clave, p.opciones ? (p.tipo === 'multiple' ? [p.opciones[0]] : p.opciones[0]) : p.tipo === 'numero' ? '10' : p.tipo === 'email' ? 'x@ejemplo.test' : p.tipo === 'telefono' ? '+51999888777' : 'Una respuesta']),
  );

test('si se pidió otra versión antes de que llenara su Welcome, enviarlo igual arranca su Research', async () => {
  const l = await conLosDos();
  await version(l, 'research');
  await terminar('research', (await disparo('research', l)).corrida_id, 'v2');
  disparadas = [];
  const respuestas = respuestasDelWelcome();
  const destino = { orgId: suya.org, cuentaId: suya.cuenta, contactoId: l.id };
  assert.equal((await enviarElOnboarding(destino, respuestas)).tipo, 'enviado');
  assert.deepEqual(disparadas, ['research-iniciar'], 'la etiqueta ya estaba puesta y no disparó nada');

  // Un reenvío del Welcome reabierto no dispara, así que tampoco anula lo que se pidió antes.
  await admin.query(`update negocio.corridas_de_agente set estado = 'cancelada', terminada_el = now() where contacto_id = $1 and estado = 'abierta'`, [l.id]);
  await version(l, 'research', 'Con lo corregido');
  await admin.query(`update negocio.onboardings set en_ghl_el = now() - interval '1 hour', en_ghl = en_ghl || '{"reabierto_el":"2026-01-01"}' where contacto_id = $1`, [l.id]);
  disparadas = [];
  assert.equal((await enviarElOnboarding(destino, respuestas)).tipo, 'enviado');
  assert.deepEqual(disparadas, []);
  assert.equal((await disparo('research', l)).pedido?.nota, 'Con lo corregido');

  // Los Welcome enviados antes de la 160 no guardaron cuándo se puso.
  await admin.query(`update negocio.corridas_de_agente set estado = 'cancelada', terminada_el = now() where contacto_id = $1 and estado = 'abierta'`, [l.id]);
  await version(l, 'research', 'De los de antes');
  await admin.query(`update negocio.onboardings set en_ghl = '{"resultado":"escrito","etiqueta":"puesta"}', enviado_el = now() where contacto_id = $1`, [l.id]);
  assert.equal((await disparo('research', l)).pedido?.nota, 'De los de antes');
});

test('si GoHighLevel no deja quitar la etiqueta, el primer Welcome la pone igual: su Research arranca', async () => {
  const l = await unLead();
  disparadas = [];
  noQuita = true;
  try {
    assert.equal((await enviarElOnboarding({ orgId: suya.org, cuentaId: suya.cuenta, contactoId: l.id }, respuestasDelWelcome())).tipo, 'enviado');
  } finally {
    noQuita = false;
  }
  assert.deepEqual(disparadas, ['research-iniciar']);
});

test('no se descarta uno que ya disparó: el agente correría igual, y sin la nota', async () => {
  const l = await conLosDos();
  await hace(l, '3 days');
  await version(l, 'research');
  const r = await pedir({ contactoId: l.id, agente: 'research', tipo: 'descartar' });
  assert.equal(r.cuerpo.descartado, undefined);
  assert.match(r.cuerpo.texto, /no se puede frenar/);
  assert.equal((await disparo('research', l)).pedido?.nota, 'Enfócate en clínicas');
  // Uno que nadie tomó, sí.
  const n = await conLosDos();
  await version(n, 'research');
  await admin.query(`update negocio.pedidos_a_los_agentes set etiqueta_el = now() - interval '6 minutes', pedido_el = now() - interval '6 minutes' where contacto_id = $1 and tipo = 'version'`, [n.id]);
  assert.equal((await pedir({ contactoId: n.id, agente: 'research', tipo: 'descartar' })).cuerpo.descartado, true);
});

test('la Estrategia falló a la mañana y se rehízo el Research: el Estratega corre, y la etiqueta doble es la misma', async () => {
  const l = await unLead();
  await terminar('research', (await disparo('research', l)).corrida_id, 'v1');
  await bien('fallar_corrida', { corrida_id: (await disparo('estratega', l)).corrida_id, error: 'se cortó' });
  await version(l, 'research');
  await terminar('research', (await disparo('research', l)).corrida_id, 'v2');
  const e = await disparo('estratega', l);
  assert.equal(e.reutilizada, false, 'cayó en la que falló a la mañana y terminó sin hacer nada');
  assert.deepEqual([(await disparo('estratega', l)).corrida_id, (await disparo('estratega', l)).reutilizada], [e.corrida_id, true]);
});

test('una nota que ya se resolvió por el chat no vuelve a aplicarse', async () => {
  const l = await conLosDos();
  await version(l, 'estratega', 'Una nota vieja');
  await disparo('estratega', l);
  const chat = await disparo('estratega', l, { identificado_por: 'correo', disparador: 'chat', clave_de_idempotencia: `estratega:${l.ghl}:chat:1` });
  await terminar('estratega', chat.corrida_id, 'v2');
  assert.deepEqual(await pendientes(l), []);
  await hace(l, '3 days');
  const e = await disparo('estratega', l);
  assert.deepEqual([e.reutilizada, e.pedido], [false, undefined]);
});

test('reintentar uno no se cruza con el otro, que está por arrancar', async () => {
  const l = await conLosDos();
  await version(l, 'research');
  await bien('fallar_corrida', { corrida_id: (await disparo('research', l)).corrida_id, error: 'x' });
  assert.deepEqual((await version(l, 'estratega')).cuerpo, PEDIDO);
  assert.equal((await pedir({ contactoId: l.id, agente: 'research', tipo: 'reintentar' })).cuerpo.pedido, false);
});

test('un pedido que no arrancó y es anterior al Welcome no mete su nota; reintentado después, sí', async () => {
  const l = await conLosDos();
  await version(l, 'research', 'Una nota vieja');
  await welcome(l);
  assert.equal((await disparo('research', l, { clave_de_idempotencia: `research:${l.ghl}:2020-01-01` })).pedido, undefined);
  await admin.query(`update negocio.corridas_de_agente set estado = 'cancelada', terminada_el = now() where contacto_id = $1 and estado = 'abierta'`, [l.id]);
  assert.deepEqual((await pedir({ contactoId: l.id, agente: 'research', tipo: 'reintentar' })).cuerpo, PEDIDO);
  assert.equal((await disparo('research', l)).pedido?.nota, 'Una nota vieja');
});

test('lo que no es un disparo de siempre no toma el pedido ni cambia', async () => {
  const l = await conLosDos();
  await version(l, 'research');
  const chat = await disparo('research', l, { identificado_por: 'correo', disparador: 'chat', clave_de_idempotencia: `research:${l.ghl}:chat:1` });
  assert.deepEqual([chat.reutilizada, chat.pedido], [false, undefined]);
  await bien('fallar_corrida', { corrida_id: chat.corrida_id, error: 'x' });
  const dos = await disparo('research', l, { sujeto: { paso: 'research_2' }, clave_de_idempotencia: `research2:${l.ghl}` });
  assert.equal(dos.pedido, undefined, 'lo tomó el de research.ariaia.com');
  const c = await disparo('research', l);
  assert.equal(c.pedido?.tipo, 'version');
  await terminar('research', c.corrida_id, 'v2');
  // La demostración pide OTRA corrida a propósito (`delTest.ts`).
  assert.equal((await disparo('research', l, { clave_de_idempotencia: `${delDia('research', l)}:demo:1` })).reutilizada, false);
});

test('sin pedidos, los disparos responden como antes', async () => {
  const l = await conLosDos();
  for (const agente of ['research', 'estratega'] as const) {
    const r = await disparo(agente, l);
    assert.deepEqual([r.reutilizada, r.clave_de_idempotencia, r.pedido], [true, delDia(agente, l), undefined]);
  }
  await hace(l, '3 days');
  for (const agente of ['research', 'estratega'] as const) {
    const r = await disparo(agente, l);
    assert.deepEqual([r.reutilizada, r.clave_de_idempotencia], [false, delDia(agente, l)]);
  }
});

test('un Research de 40 minutos sigue trabajando; a los 91 salió mal', async () => {
  const l = await conLosDos();
  await version(l, 'research');
  const c = await disparo('research', l);
  const abierta = (m: number) => admin.query(`update negocio.corridas_de_agente set abierta_el = now() - make_interval(mins => $2) where id = $1`, [c.corrida_id, m]);
  await abierta(40);
  assert.deepEqual(await pendientes(l), []);
  assert.equal((await version(l, 'research')).cuerpo.pedido, false);
  assert.equal((await disparo('research', l)).corrida_id, c.corrida_id);
  await abierta(91);
  assert.deepEqual(await pendientes(l), [['research', 'version', 'fallo']]);
  assert.deepEqual((await pedir({ contactoId: l.id, agente: 'research', tipo: 'reintentar' })).cuerpo, PEDIDO);
  assert.notEqual((await disparo('research', l)).corrida_id, c.corrida_id);
});

test('qué no se puede pedir, y quién no puede', async () => {
  const l = await unLead();
  assert.match((await version(l, 'research')).cuerpo.detalle, /todavía no entregó/);
  await s.corrida(suya, l.id, 'research', { columna: 'research_market_research', sujeto: `contacto:${l.id}:research_2` });
  assert.match((await version(l, 'research')).cuerpo.detalle, /research\.ariaia\.com/);
  assert.equal(((await lista()).corridas as any[]).find((c) => c.contactoId === l.id).admiteVersion, false);

  const d = await conLosDos();
  assert.deepEqual(((await lista()).corridas as any[]).filter((c) => c.contactoId === d.id).map((c) => [c.agente, c.admiteVersion]).sort(), [['estratega', true], ['research', true]]);
  assert.equal((await version(d, 'research', ' ')).estado, 400);
  assert.equal((await version(d, 'research', 'x'.repeat(2001))).estado, 400);
  assert.equal((await version(d, 'funnel_builder')).estado, 404);
  for (const tipo of ['cambios', 'anuncios_nuevos']) assert.equal((await pedir({ contactoId: d.id, agente: 'research', tipo, secciones: ['precio'], nota: 'x' })).estado, 404);
  assert.equal((await version(d, 'research', 'x', otra)).estado, 404, 'otra empresa pidió sobre un lead ajeno');
  const limitada = await s.persona(suya.org, 'usuario', [suya.cuenta]);
  assert.equal((await version(d, 'research', 'x', limitada)).estado, 403);
  // El comprador: ve sus documentos, y no los puede pedir de nuevo.
  const comprador = await s.persona(suya.org, 'usuario', [await s.cliente(suya, 'Comprador 545', d.id)]);
  assert.equal((await version(d, 'research', 'x', comprador)).estado, 404);
  assert.deepEqual(hechas, []);
  assert.equal((await filas(admin, `select 1 from negocio.pedidos_a_los_agentes where contacto_id = any($1::uuid[]) and tipo = 'version'`, [[d.id, l.id]])).length, 0);
});

test('el comprador ve que se hace otra versión, y la anterior mientras tanto; una descartada no le deja un aviso', async () => {
  const l = await conLosDos();
  const comprador = await s.persona(suya.org, 'usuario', [await s.cliente(suya, 'Mira 545', l.id)]);
  const estado = async () => ((await leerRespuesta<any>(await documentosRuta(pedirComo('/api/panel-mcp/documentos', comprador)))).cuerpo.documentos as any[]).filter((d) => d.agente === 'research').map((d) => [d.estado, d.otraVersion])[0];
  assert.deepEqual(await estado(), ['listo', null]);
  await version(l, 'research');
  const c = await disparo('research', l);
  assert.deepEqual(await estado(), ['listo', 'trabajando']);
  await bien('fallar_corrida', { corrida_id: c.corrida_id, error: 'x' });
  assert.deepEqual(await estado(), ['listo', 'fallo']);
  await pedir({ contactoId: l.id, agente: 'research', tipo: 'descartar' });
  assert.deepEqual(await estado(), ['listo', null]);
  // Y una que se cortó sin avisar: queda «abierta» para siempre.
  await version(l, 'research');
  const cortada = await disparo('research', l);
  await admin.query(`update negocio.corridas_de_agente set abierta_el = now() - interval '91 minutes' where id = $1`, [cortada.corrida_id]);
  await admin.query(`update negocio.corridas_de_agente set abierta_el = abierta_el - interval '3 hours' where contacto_id = $1 and id <> $2`, [l.id, cortada.corrida_id]);
  assert.deepEqual(await estado(), ['listo', 'fallo']);
  await pedir({ contactoId: l.id, agente: 'research', tipo: 'descartar' });
  assert.deepEqual(await estado(), ['listo', null]);
});
