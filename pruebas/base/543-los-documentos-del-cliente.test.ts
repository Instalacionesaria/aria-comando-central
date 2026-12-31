// El cliente ve los documentos que se hicieron para él (rediseño, V4 y V5, 2026-12-31). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// Están en la cuenta de quien le VENDIÓ, y esta lectura abre esa cuenta ENTERA: la base no la recorta más. Lo único que separa a
// un comprador de otro es el `contacto_id` de cada consulta.
//
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que un cliente vea lo de otro de la misma empresa — mutación: quitar `c.contacto_id = …` (con dos compradores, no con uno);
//   · que le llegue lo interno del Research, el motivo técnico de un fallo o el HTML entero;
//   · que ARIA o la agencia lo vean sin entrar a la cuenta, o que mandar un id cambie de quién es;
//   · que lo de research.ariaia.com salga como suyo, o tape lo suyo;
//   · que un Research que tarda 40 minutos diga que falló, o que otra versión que falló tape la que ya tenía.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo } from '../apoyo/closer.ts';
import { sembrador, type EmpresaDePrueba } from '../apoyo/panelNuevo.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { AGENTES_CON_PESTANAS, COLUMNA_DE, type AgenteConPestanas } from '../../lib/panelMcp/pestanas.ts';
import type { DocumentoDeLaCuenta, EstadoDelDocumento } from '../../lib/panelMcp/documentosDeLaCuenta.ts';
import { GET as documentos } from '../../app/api/panel-mcp/documentos/route.ts';
import { PATCH as entrarAUno } from '../../app/api/auth/cliente/route.ts';
import { PATCH as cambiarDeEmpresa } from '../../app/api/auth/sesion/route.ts';

let admin: Client;
const s = sembrador(() => admin, randomUUID().slice(0, 8));
let aria: EmpresaDePrueba;
let agencia: EmpresaDePrueba;
const l = { juan: '', rosa: '', dueno: '' };
const c = { juan: '', rosa: '', sinCompra: '' };
const t = { juan: '', rosa: '', agencia: '', aria: '', sinCompra: '', recortada: '' };

const SECCIONES: Record<AgenteConPestanas, string[]> = {
  research: ['resumen', 'a_quien', 'dolores', 'quien_lo_resuelve', 'precio', 'segmentos', 'conclusiones', 'fuentes'],
  estratega: ['inicio', 'clienta_ideal', 'dolores', 'mecanismo', 'decisiones'],
  funnel_builder: ['resumen', 'formulario', 'agente_chat', 'agente_voz', 'landing'],
  copywriter: ['guion_vsl', 'anuncios_1'],
};
const salida = (agente: AgenteConPestanas, de: string) => ({
  columna: COLUMNA_DE[agente],
  html: `<!DOCTYPE html><html><head><style>.x{}</style></head><body><p>ENTERO de ${de}</p></body></html>`,
  secciones: SECCIONES[agente].map((id) => ({ id, html: `<p>${id === 'conclusiones' ? 'PREDIAGNÓSTICO' : id === 'fuentes' ? 'APIFY-RUN' : id} de ${de}</p>` })),
});
const hacer = (e: EmpresaDePrueba, contacto: string, agente: AgenteConPestanas, de: string, o: { hace?: string; sujeto?: string } = {}) =>
  s.corrida(e, contacto, agente, { columna: COLUMNA_DE[agente], salida: salida(agente, de), ...o });

type Lista = { naceDeUnaCompra: boolean; documentos: EstadoDelDocumento[] };
const lista = async (token: string) => leerRespuesta<Lista>(await documentos(pedirComo('/api/panel-mcp/documentos', token)));
const uno = async (token: string, agente: string, mas = '') => leerRespuesta<DocumentoDeLaCuenta>(await documentos(pedirComo(`/api/panel-mcp/documentos?agente=${agente}${mas}`, token)));
const estado = async (token: string, agente: string) => (await lista(token)).cuerpo.documentos.find((d) => d.agente === agente)!;
const enfocar = async (token: string, cuentaId: string | null) => assert.equal((await entrarAUno(pedirComo('/api/auth/cliente', token, { metodo: 'PATCH', cuerpo: { cuentaId } }))).status, 200);

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  aria = await s.principal();
  agencia = await s.empresa('omega-543');
  l.juan = await s.lead(agencia, 'Juan 543');
  l.rosa = await s.lead(agencia, 'Rosa 543');
  c.juan = await s.cliente(agencia, 'Juan 543', l.juan);
  c.rosa = await s.cliente(agencia, 'Rosa 543', l.rosa);
  c.sinCompra = await s.cliente(agencia, 'A mano 543', null);
  for (const a of AGENTES_CON_PESTANAS) {
    await hacer(agencia, l.juan, a, 'JUAN');
    await hacer(agencia, l.rosa, a, 'ROSA');
  }
  // La agencia le compró a ARIA: lo suyo está en la cuenta de ARIA.
  l.dueno = await s.lead(aria, 'Dueño 543');
  await admin.query(`insert into identidad.empresas_compradoras (org_id, org_vendedora_id, cuenta_vendedora_id, contacto_id) values ($1, $2, $3, $4)`, [agencia.org, aria.org, aria.cuenta, l.dueno]);
  await hacer(aria, l.dueno, 'research', 'DUEÑO');
  t.juan = await s.persona(agencia.org, 'usuario', [c.juan]);
  t.rosa = await s.persona(agencia.org, 'usuario', [c.rosa]);
  t.sinCompra = await s.persona(agencia.org, 'usuario', [c.sinCompra]);
  t.recortada = await s.persona(agencia.org, 'usuario', [agencia.cuenta]);
  t.agencia = await s.persona(agencia.org, 'administrador');
  t.aria = await s.persona(aria.org, 'superadministrador');
});

after(async () => {
  try {
    await s.limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('cada comprador ve los cuatro suyos, y ninguno el del otro', async () => {
  for (const [token, suyo, ajeno] of [[t.juan, 'JUAN', 'ROSA'], [t.rosa, 'ROSA', 'JUAN']] as const) {
    assert.deepEqual((await lista(token)).cuerpo.documentos.map((d) => [d.agente, d.estado, d.otraVersion]), AGENTES_CON_PESTANAS.map((a) => [a, 'listo', null]));
    for (const a of AGENTES_CON_PESTANAS) {
      const r = await uno(token, a);
      assert.equal(r.estado, 200, a);
      const todo = JSON.stringify(r.cuerpo);
      assert.match(todo, new RegExp(suyo), a);
      assert.doesNotMatch(todo, new RegExp(ajeno), a);
    }
  }
});

test('la empresa que le compró a ARIA ve lo suyo, que está en la cuenta de ARIA', async () => {
  const r = await uno(t.agencia, 'research');
  assert.match(JSON.stringify(r.cuerpo.pestanas), /DUEÑO/);
  assert.equal((await estado(t.agencia, 'estratega')).estado, 'sin_empezar');
  assert.equal((await uno(t.agencia, 'estratega')).estado, 404);
});

test('ni lo interno, ni el documento entero, ni un id', async () => {
  const r = await uno(t.juan, 'research');
  assert.deepEqual(r.cuerpo.pestanas.map((p) => p.nombre), ['Tu nicho', 'Competidores']);
  const todo = JSON.stringify([r.cuerpo, (await lista(t.juan)).cuerpo]);
  assert.doesNotMatch(todo, /PREDIAGNÓSTICO|APIFY|ENTERO|onclusiones|fuentes|corrida/i);
  assert.ok(!todo.includes(l.juan) && !todo.includes(agencia.cuenta));
});

test('la empresa y ARIA los ven al entrar a su cuenta, y al salir no', async () => {
  await enfocar(t.agencia, c.rosa);
  assert.match(JSON.stringify((await uno(t.agencia, 'estratega')).cuerpo), /ROSA/);
  await enfocar(t.agencia, null);
  assert.doesNotMatch(JSON.stringify((await uno(t.agencia, 'research')).cuerpo), /ROSA|JUAN/);

  assert.deepEqual((await lista(t.aria)).cuerpo, { naceDeUnaCompra: false, documentos: [] }, 'ARIA no le compró a nadie');
  assert.equal((await cambiarDeEmpresa(pedirComo('/api/auth/sesion', t.aria, { metodo: 'PATCH', cuerpo: { orgId: agencia.org } }))).status, 200);
  assert.match(JSON.stringify((await uno(t.aria, 'research')).cuerpo), /DUEÑO/, 'dentro de la agencia, lo de la agencia');
  await enfocar(t.aria, c.juan);
  assert.match(JSON.stringify((await uno(t.aria, 'research')).cuerpo), /JUAN/);
});

test('mandar un id no cambia de quién son, y lo que quien vende anota de él no se pide', async () => {
  const r = await uno(t.juan, 'research', `&contactoId=${l.rosa}&cuentaId=${c.rosa}&orgId=${aria.org}`);
  assert.doesNotMatch(JSON.stringify(r.cuerpo), /ROSA/);
  for (const a of ['sales_assistant', 'sales_coach', 'brief', 'otro', '']) assert.equal((await uno(t.juan, a)).estado, 404, a);
});

test('sin una compra no hay documentos, y no es un error', async () => {
  for (const token of [t.sinCompra, t.recortada]) {
    assert.deepEqual(await lista(token).then((r) => [r.estado, r.cuerpo]), [200, { naceDeUnaCompra: false, documentos: [] }]);
    assert.equal((await uno(token, 'research')).estado, 404);
  }
});

test('trabajando, falló, y otra versión sin perder la que tenía', async () => {
  const lead = await s.lead(agencia, 'Nueva 543');
  const token = await s.persona(agencia.org, 'usuario', [await s.cliente(agencia, 'Nueva 543', lead)]);
  assert.equal((await estado(token, 'research')).estado, 'sin_empezar');
  const abierta = await s.corrida(agencia, lead, 'research', { estado: 'abierta', hace: '40 minutes' });
  assert.equal((await estado(token, 'research')).estado, 'trabajando');
  await admin.query(`update negocio.corridas_de_agente set estado = 'fallida', terminada_el = now(), ultimo_error = 'TOKEN VENCIDO' where id = $1`, [abierta]);
  assert.equal((await estado(token, 'research')).estado, 'fallo');
  assert.doesNotMatch(JSON.stringify((await lista(token)).cuerpo), /TOKEN VENCIDO/, 'el motivo técnico no es para el cliente');

  await hacer(agencia, lead, 'research', 'PRIMERA', { hace: '30 minutes' });
  const otra = await s.corrida(agencia, lead, 'research', { estado: 'abierta', hace: '5 minutes' });
  assert.deepEqual([(await estado(token, 'research')).estado, (await estado(token, 'research')).otraVersion], ['listo', 'trabajando']);
  await admin.query(`update negocio.corridas_de_agente set estado = 'fallida', terminada_el = now() where id = $1`, [otra]);
  assert.deepEqual([(await estado(token, 'research')).estado, (await estado(token, 'research')).otraVersion], ['listo', 'fallo']);
  assert.match(JSON.stringify((await uno(token, 'research')).cuerpo), /PRIMERA/);
});

test('lo de research.ariaia.com no es suyo, y no tapa lo suyo', async () => {
  const lead = await s.lead(agencia, 'Curiosa 543');
  const token = await s.persona(agencia.org, 'usuario', [await s.cliente(agencia, 'Curiosa 543', lead)]);
  await hacer(agencia, lead, 'research', 'FORMULARIO', { sujeto: 'paso:research_2' });
  assert.equal((await estado(token, 'research')).estado, 'sin_empezar');
  assert.equal((await uno(token, 'research')).estado, 404);
  await hacer(agencia, lead, 'research', 'SUYO', { hace: '2 hours' });
  await hacer(agencia, lead, 'research', 'FORMULARIO', { sujeto: 'paso:research_2' });
  assert.match(JSON.stringify((await uno(token, 'research')).cuerpo), /SUYO/);
});

test('uno guardado antes de las secciones no se muestra entero', async () => {
  const lead = await s.lead(agencia, 'Vieja 543');
  const token = await s.persona(agencia.org, 'usuario', [await s.cliente(agencia, 'Vieja 543', lead)]);
  await s.corrida(agencia, lead, 'research', { columna: COLUMNA_DE.research, salida: { columna: COLUMNA_DE.research, html: '<html><body><p>ENTERO</p></body></html>' } });
  const r = await uno(token, 'research');
  assert.deepEqual([r.estado, r.cuerpo.pestanas], [200, []]);
  assert.doesNotMatch(JSON.stringify(r.cuerpo), /ENTERO/);
});
