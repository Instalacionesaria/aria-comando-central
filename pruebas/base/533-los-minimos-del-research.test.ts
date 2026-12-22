// LOS MÍNIMOS DE EVIDENCIA DEL RESEARCH. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-22)
//
// Por la ruta del MCP, con el token de una empresa que no es ARIA:
//   · los dolores con pocas fuentes no se guardan la primera vez, y la respuesta dice cuántas hay y qué falta — mutación:
//     no contar, o contar fichas y competidores como quejas;
//   · se pide UNA vez por corrida: la segunda se guarda aunque siga corto — mutación: no mirar lo ya pedido;
//   · con los mínimos se guarda a la primera, y otra sección nunca se frena;
//   · no gasta los rechazos de la base — mutación: pasarlo por `_rechazar`;
//   · si marca un dolor como confirmado, se le devuelve una vez el texto de SUS fuentes para que compruebe que lo dicen, sin
//     competidores ni fichas; sin nada confirmado no se frena — mutación: no mirar la clase, o devolver todas las fuentes;
//   · las dos paradas son independientes: corta y con un confirmado, pasa por las dos y a la tercera guarda — mutación:
//     anotar las dos con el mismo código.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { citasPorComprobar, loQueFalta, paradasDelResearch } from '../../lib/mcp/minimosDelResearch.ts';
import { POST as mcp } from '../../app/api/mcp/route.ts';

const SLUG = 'xi-533';
const CLIENTE = 'cliente-533';
let admin: Client;
let org: string;
let cuenta: string;
let usuario: string;
let conexion: string;
const token = `aria_at_${randomBytes(32).toString('base64url')}`;

async function limpiar(): Promise<void> {
  await admin.query(`delete from identidad.clientes_de_oauth where client_id = $1`, [CLIENTE]);
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  for (const t of ['respuestas_de_los_agentes', 'fuentes_publicas', 'eventos', 'corridas_de_agente', 'contactos']) {
    await admin.query(`delete from negocio.${t} where org_id = $1`, [o.id]);
  }
  for (const t of ['usuarios_roles', 'usuarios_secciones']) {
    await admin.query(`delete from identidad.${t} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  }
  await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  org = (await unaFila<{ id: string }>(admin, `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Xi 533', $1, 'America/Lima') returning id`, [SLUG]))!.id;
  cuenta = (await unaFila<{ id: string }>(admin, `update identidad.cuentas set crm = 'ghl', crm_cuenta_id = 'loc533AbCdEfGh' where org_id = $1 and es_por_omision returning id`, [org]))!.id;
  usuario = (await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre) values ($1, 'Admin 533') returning id`, [org]))!.id;
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = 'administrador' and org_id is null`, [usuario]);
  await admin.query(`insert into identidad.clientes_de_oauth (client_id, nombre, redirect_uris, origen) values ($1, 'GHL 533', array['https://app.gohighlevel.com/cb'], 'dcr')`, [CLIENTE]);
  conexion = (await unaFila<{ id: string }>(admin, `insert into identidad.conexiones_del_mcp (org_id, cuenta_id, usuario_id, client_id) values ($1, $2, $3, $4) returning id`, [org, cuenta, usuario, CLIENTE]))!.id;
  await admin.query(
    `insert into identidad.tokens_del_mcp (hash, conexion_id, tipo, familia, vence_el) values ($1, $2, 'acceso', $3, now() + interval '1 hour')`,
    [createHash('sha256').update(token).digest('hex'), conexion, randomUUID()],
  );
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

async function llamar(name: string, args: Record<string, unknown>): Promise<{ error: boolean; texto: string; valor: Record<string, any> }> {
  const r = await mcp(
    new Request(`https://${DOMINIO}/api/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }),
  );
  assert.equal(r.status, 200, await r.clone().text());
  const c = (await r.json()) as { result: { isError?: boolean; content: { text: string }[] } };
  const texto = c.result.content[0]!.text;
  return { error: c.result.isError === true, texto, valor: c.result.isError ? {} : JSON.parse(texto) };
}

async function unResearch(): Promise<string> {
  const ghl = `ghl533${randomUUID().slice(0, 8)}`;
  await admin.query(`insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, cuadrante) values ($1, $2, $3, 'Lead 533', 'valida')`, [org, cuenta, ghl]);
  const a = await llamar('abrir_corrida', { agente: 'research', ghl_contact_id: ghl, clave_de_idempotencia: `research:${ghl}`, disparador: 'workflow' });
  assert.equal(a.error, false, a.texto);
  return a.valor.corrida_id as string;
}
const registrar = async (corrida: string, tipo: string, n = 1) => {
  for (let i = 0; i < n; i += 1) {
    const r = await llamar('registrar_fuente_publica', { corrida_id: corrida, tipo, extracto: `Hallazgo ${tipo} ${i} ${randomUUID()}`, url: `https://ejemplo.test/${tipo}/${i}` });
    assert.equal(r.error, false, r.texto);
  }
};
const DOLORES = [{ id: 'a_quien', html: '<p>Propietarios.</p>' }, { id: 'dolores', html: '<p>Hipótesis.</p>' }];

test('los dolores con pocas fuentes se devuelven una vez, diciendo qué falta, y la segunda se guardan', async () => {
  const corrida = await unResearch();
  // Las fichas y los competidores no son gente hablando de su problema.
  await registrar(corrida, 'google_maps', 3);
  await registrar(corrida, 'competidor', 4);
  await registrar(corrida, 'google_resena', 2);
  const uno = await llamar('guardar_secciones', { corrida_id: corrida, secciones: DOLORES, terminar: false });
  assert.equal(uno.error, true, 'guardó los dolores sin las fuentes');
  assert.match(uno.texto, /registraste 2 fuente\(s\).* de 1 lugar/);
  assert.match(uno.texto, /Sin usar: facebook, instagram, tiktok, youtube, foro/);
  assert.match(uno.texto, /No falles la corrida/);
  const c = await unaFila<{ estado: string; intentos: number }>(admin, `select estado, intentos from negocio.corridas_de_agente where id = $1`, [corrida]);
  assert.equal(c?.estado, 'abierta');

  const dos = await llamar('guardar_secciones', { corrida_id: corrida, secciones: DOLORES, terminar: false });
  assert.equal(dos.error, false, dos.texto);
  assert.equal(dos.valor.ok, true, dos.texto);
  const d = await unaFila<{ intentos: number }>(admin, `select intentos from negocio.corridas_de_agente where id = $1`, [corrida]);
  assert.equal(d?.intentos, c?.intentos, 'gastó un rechazo de la base');
});

test('lo pedido en una corrida no vale para otra, y con los mínimos se guarda a la primera', async () => {
  const corta = await unResearch();
  assert.equal((await llamar('guardar_secciones', { corrida_id: corta, secciones: DOLORES, terminar: false })).error, true, 'lo pedido en otra corrida la dejó pasar');

  const completa = await unResearch();
  await registrar(completa, 'google_resena', 3);
  await registrar(completa, 'facebook', 2);
  await registrar(completa, 'foro', 1);
  const r = await llamar('guardar_secciones', { corrida_id: completa, secciones: DOLORES, terminar: false });
  assert.equal(r.error, false, r.texto);
});

test('otra sección no se frena, y ARIA nunca', async () => {
  const corrida = await unResearch();
  const r = await llamar('guardar_secciones', { corrida_id: corrida, secciones: [{ id: 'precio', html: '<p>10% a 25%.</p>' }], terminar: false });
  assert.equal(r.error, false, r.texto);
  const base = { conexionId: conexion, usuarioId: usuario, orgId: org, cuentaId: cuenta, locationId: 'loc533AbCdEfGh', limitado: false };
  const args = { corrida_id: corrida, secciones: DOLORES };
  assert.deepEqual((await paradasDelResearch({ ...base, esDeLaPrincipal: false }, args)).map((p) => p.codigo), ['minimos']);
  assert.deepEqual(await paradasDelResearch({ ...base, esDeLaPrincipal: true }, args), []);
});

const CONFIRMADO = [{ id: 'dolores', html: '<table><tr><td>No atienden la llegada</td><td><span class="confirmado">confirmado</span></td></tr></table>' }];

test('un dolor confirmado vuelve una vez con el texto de sus fuentes, y después se guarda', async () => {
  const corrida = await unResearch();
  await registrar(corrida, 'google_resena', 4);
  await registrar(corrida, 'facebook', 2);
  await registrar(corrida, 'competidor', 1);
  const aire = await llamar('registrar_fuente_publica', { corrida_id: corrida, tipo: 'foro', extracto: 'No había aire acondicionado', url: 'https://ejemplo.test/aire' });
  assert.equal(aire.error, false, aire.texto);
  const uno = await llamar('guardar_secciones', { corrida_id: corrida, secciones: CONFIRMADO, terminar: false });
  assert.equal(uno.error, true, 'guardó un confirmado sin releer sus citas');
  assert.match(uno.texto, /SU TEXTO describe ESE dolor/);
  assert.match(uno.texto, /publica:[0-9a-f-]{36} \(foro\): No había aire acondicionado/);
  assert.equal(uno.texto.match(/publica:/g)?.length, 7, 'no devolvió sus 7 fuentes de quejas');
  assert.doesNotMatch(uno.texto, /\(competidor\)/);
  const dos = await llamar('guardar_secciones', { corrida_id: corrida, secciones: CONFIRMADO, terminar: false });
  assert.equal(dos.error, false, dos.texto);
});

test('corta y con un confirmado: pasa por las dos paradas, y a la tercera guarda', async () => {
  const corrida = await unResearch();
  await registrar(corrida, 'google_resena', 1);
  const intento = () => llamar('guardar_secciones', { corrida_id: corrida, secciones: CONFIRMADO, terminar: false });
  assert.match((await intento()).texto, /Todavía no guardes los dolores/);
  assert.match((await intento()).texto, /comprueba cada dolor que marcaste como confirmado/);
  assert.equal((await intento()).error, false);
});

test('sin un dolor confirmado no hay nada que releer; el texto largo se corta', () => {
  const f = [{ id: 'a', tipo: 'foro', extracto: 'x'.repeat(2000) }];
  assert.equal(citasPorComprobar('<span class="hip">hipótesis viva</span> ninguno confirmado', f), null);
  const t = citasPorComprobar("<span class='x confirmado'>confirmado</span>", f);
  assert.ok(t !== null && t.length < 1800, 'devolvió la fuente entera');
  const muchas = Array.from({ length: 60 }, (_, i) => ({ id: String(i), tipo: 'foro', extracto: 'y'.repeat(900) }));
  assert.ok(citasPorComprobar('<span class="confirmado">', muchas)!.length < 12_000);
});

test('la cuenta: 6 fuentes de 3 lugares donde habla la gente', () => {
  assert.equal(loQueFalta(['google_resena', 'google_resena', 'google_resena', 'facebook', 'facebook', 'foro']), null);
  assert.notEqual(loQueFalta(['google_resena', 'google_resena', 'google_resena', 'google_resena', 'facebook', 'facebook']), null, '6 de 2 lugares alcanzó');
  assert.notEqual(loQueFalta(['google_resena', 'facebook', 'foro', 'instagram', 'youtube', 'competidor']), null, 'contó un competidor');
  assert.notEqual(loQueFalta([]), null);
});
