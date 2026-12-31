// El avance de cada cliente en Escala › Clientes (rediseño, V9, 2026-12-31). Tipo: Base.
//
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que un Research de research.ariaia.com cuente como el de un comprador: va en la misma columna, con otro sujeto —
//     mutación: no mirar el sujeto;
//   · que una corrida cortada diga «trabajando» para siempre, o que un Research normal de 40 minutos diga que falló;
//   · que alguien de ARIA sin el rol de plataforma, o una agencia, reciba la lista de TODAS las empresas — mutación: mirar sólo
//     que la sesión sea de la principal.

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo } from '../apoyo/closer.ts';
import { sembrador, type EmpresaDePrueba } from '../apoyo/panelNuevo.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { minutosDe } from '../../lib/panelMcp/embudo.ts';
import type { ClienteDelPanel, EmpresaDelPanel } from '../../lib/panelMcp/clientes.ts';
import { GET as clientes } from '../../app/api/panel-mcp/clientes/route.ts';

let admin: Client;
const s = sembrador(() => admin, randomUUID().slice(0, 8));
let aria: EmpresaDePrueba;
let agencia: EmpresaDePrueba;
let aMano: EmpresaDePrueba;
const t = { agencia: '', cliente: '', plataforma: '', deAria: '' };
const c = { juan: '', sinCompra: '' };
let leadDeJuan = '';

type Cuerpo = { clientes: ClienteDelPanel[]; empresas?: EmpresaDelPanel[] };
const pedir = async (token: string, camino = '/api/panel-mcp/clientes') => leerRespuesta<Cuerpo>(await clientes(pedirComo(camino, token)));
const linea = (a: { clave: string; estado: string }[] | null | undefined) => a?.map((p) => `${p.clave} ${p.estado}`).join(', ') ?? null;

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  aria = await s.principal();
  agencia = await s.empresa('phi-541');
  aMano = await s.empresa('chi-541');
  leadDeJuan = await s.lead(agencia, 'Juan 541');
  c.juan = await s.cliente(agencia, 'Juan 541', leadDeJuan);
  c.sinCompra = await s.cliente(agencia, 'Agregado a mano 541', null);
  await admin.query(`insert into negocio.onboardings (org_id, cuenta_id, contacto_id, respuestas, ficha_html, enviado_el) values ($1, $2, $3, '{}', '<p>x</p>', now())`, [agencia.org, agencia.cuenta, leadDeJuan]);
  await s.corrida(agencia, leadDeJuan, 'research', { columna: 'research_market_research' });
  await s.corrida(agencia, leadDeJuan, 'estratega', { estado: 'fallida' });
  // La agencia le compró a ARIA.
  const suLead = await s.lead(aria, 'Dueño 541');
  await admin.query(`insert into identidad.empresas_compradoras (org_id, org_vendedora_id, cuenta_vendedora_id, contacto_id) values ($1, $2, $3, $4)`, [agencia.org, aria.org, aria.cuenta, suLead]);
  await s.corrida(aria, suLead, 'research', { sujeto: 'paso:research_2', columna: 'research_market_research' });
  t.agencia = await s.persona(agencia.org, 'administrador');
  t.cliente = await s.persona(agencia.org, 'usuario', [c.juan]);
  t.plataforma = await s.persona(aria.org, 'superadministrador');
  t.deAria = await s.persona(aria.org, 'administrador');
});

after(async () => {
  try {
    await s.limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('la agencia ve qué tiene listo cada cliente, y uno agregado a mano no tiene avance', async () => {
  const r = await pedir(t.agencia);
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  const de = (id: string) => r.cuerpo.clientes.find((x) => x.id === id)!;
  assert.equal(linea(de(c.juan).avance), 'welcome listo, research listo, estrategia fallo, embudo falta, anuncios falta');
  assert.equal(de(c.sinCompra).avance, null);
  assert.doesNotMatch(JSON.stringify(r.cuerpo), /<p>/, 'viaja un documento');
});

test('un Research tarda: a los 40 minutos trabaja, a los 91 se dio por perdido', async () => {
  assert.deepEqual(['research', 'estratega', 'funnel_builder', 'copywriter', 'otro', 'constructor'].map(minutosDe), [90, 45, 30, 30, 30, 30]);
  const lead = await s.lead(agencia, 'Lenta 541');
  const cuenta = await s.cliente(agencia, 'Lenta 541', lead);
  const id = await s.corrida(agencia, lead, 'research', { estado: 'abierta', hace: '40 minutes' });
  const suyo = async () => (await pedir(t.agencia)).cuerpo.clientes.find((x) => x.id === cuenta)!.avance!.find((p) => p.clave === 'research')!.estado;
  assert.equal(await suyo(), 'trabajando');
  await admin.query(`update negocio.corridas_de_agente set abierta_el = now() - interval '91 minutes' where id = $1`, [id]);
  assert.equal(await suyo(), 'fallo');
});

test('si el agente terminó, está listo aunque su documento ya no sea el vigente', async () => {
  const lead = await s.lead(agencia, 'Repetida 541');
  const cuenta = await s.cliente(agencia, 'Repetida 541', lead);
  await s.corrida(agencia, lead, 'research');
  assert.match(linea((await pedir(t.agencia)).cuerpo.clientes.find((x) => x.id === cuenta)!.avance)!, /research listo/);
});

test('ARIA ve sus empresas, con el avance de cada una y el de sus clientes', async () => {
  const r = await pedir(t.plataforma, '/api/panel-mcp/clientes?avance=empresas');
  const de = (org: string) => r.cuerpo.empresas!.find((e) => e.orgId === org)!;
  // Su único Research es el de research.ariaia.com: no cuenta.
  assert.equal(linea(de(agencia.org).avance), 'welcome falta, research falta, estrategia falta, embudo falta, anuncios falta');
  assert.match(linea(de(agencia.org).clientes.find((x) => x.cuentaId === c.juan)!.avance)!, /research listo/);
  assert.equal(de(aMano.org).avance, null, 'la que ARIA creó a mano también está');
  assert.ok(!r.cuerpo.empresas!.some((e) => e.orgId === aria.org), 'ARIA no es su propio cliente');
});

test('nadie más recibe la lista de empresas, y el cliente final no recibe nada', async () => {
  for (const token of [t.agencia, t.deAria]) assert.equal((await pedir(token, '/api/panel-mcp/clientes?avance=empresas')).cuerpo.empresas, undefined);
  assert.equal((await pedir(t.cliente)).estado, 403);
});
