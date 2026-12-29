// LAS FICHAS SIN LA MARCA DE ARIA. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (148, 2026-12-22)
//
//   · el nombre y el título de ARIA salen de las fichas para todos, aunque el agente copie la plantilla vieja, y la ficha
//     1 que la 2 incluye también sale limpia — mutación: quitar `_sin_la_marca` de `guardar_respuesta`;
//   · el enlace del formulario del Brief queda escrito, para copiarlo desde el PDF — mutación: dejar el texto del enlace;
//   · una empresa que no es ARIA no puede guardar una ficha que nombre a ARIA ni su oferta, y el error dice qué palabra;
//     ARIA sí nombra la suya — mutación: no mirar `es_principal`;
//   · en el Research y el Estratega sólo cuenta la marca («Accelerator» puede ser un competidor), y el error dice en qué
//     sección — mutación: mirar al final, o con la lista entera;
//   · las envolturas y plantillas de la base no nombran a ARIA;
//   · el servidor le suma a las instrucciones y skills de una empresa las reglas que la separan de ARIA, y a ARIA le
//     entrega su texto igual — mutación: sumarlas siempre, o nunca;
//   · el Research y el Estratega de una empresa tienen un modo para el cliente que le vende a personas, sólo en las
//     instrucciones — mutación: ignorar el tipo de documento.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, filas, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { ejecutarHerramienta } from '../../lib/mcp/ejecutar.ts';
import type { InquilinoDelMcp } from '../../lib/mcp/inquilino.ts';
import { reglasDeLaEmpresa } from '../../lib/mcp/reglasDeLaEmpresa.ts';
import { prerellenoDeLaFicha1 } from '../../lib/onboarding/prerelleno.ts';

const SLUG = 'nu-532';
const LOCATION = 'loc532AbCdEfGhIjKlMn';
const MARCA = /ARIA IA|Comando Central|Accelerator/;
const ENLACE = 'https://app.ariaia.com/welcome/activar/abc.def-123_x';

let admin: Client;
let org: string;
let principal: string;
let inquilino: InquilinoDelMcp;

// Lo de arriba y el pie, como los copia el agente de la plantilla de su skill.
const FICHA_DEL_LEAD =
  '<div class="wrap"><div class="top">\n    <div class="brand"><span class="mini-orb"></span>Comando Central <small>· ARIA IA Accelerator</small></div>\n' +
  '<span class="fecha">22 dic 2026</span></div><h1>Lead 532</h1><p>UNICO-FICHA-1</p></div>';
const FICHA_DE_CLIENTE = (cuerpo = '') =>
  '<div class="hoja" id="ficha-de-cliente"><div class="top"><span class="marca">ARIA IA <small>· Accelerator</small></span><span class="fecha">22 dic 2026</span></div>' +
  `<p class="enlace">Formulario del Brief (entras con tu correo y eliges tu contraseña): <a href="${ENLACE}">abrir el formulario</a></p>` +
  '<table><tr data-clave="brief_que_vendes" data-valor="Administro casas de playa."><th>x</th><td>Administras casas de playa.</td></tr></table>' +
  `${cuerpo}<div class="pie">Preparado por ARIA IA para ti con tu formulario.</div></div>`;

async function limpiar(): Promise<void> {
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  for (const t of ['respuestas_de_los_agentes', 'acciones_externas', 'fuentes_publicas', 'eventos', 'corridas_de_agente', 'contactos']) {
    await admin.query(`delete from negocio.${t} where org_id = $1`, [o.id]);
  }
  await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

const herramienta = async (nombre: string, args: Record<string, unknown>) => {
  const r = await ejecutarHerramienta(nombre, args, inquilino);
  assert.ok(r.ok, r.ok ? '' : `${nombre}: ${r.error}`);
  return r.valor as Record<string, unknown>;
};
const abrir = async (agente: string, ghl: string) =>
  String((await herramienta('abrir_corrida', { agente, ghl_contact_id: ghl, clave_de_idempotencia: `${agente}:${ghl}:${randomUUID()}`, disparador: 'workflow' })).corrida_id);
const guardar = (corrida: string, html: string) => herramienta('guardar_respuesta', { corrida_id: corrida, html });
const leer = async (lead: string, columna: string) =>
  (await unaFila<{ html: string }>(admin, `select ${columna} as html from negocio.respuestas_de_los_agentes where contacto_id = $1`, [lead]))!.html;

async function unLead(): Promise<{ id: string; ghl: string }> {
  const ghl = `ghl532${randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const l = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, cuadrante) values ($1, $2, $3, 'Lead 532', 'valida') returning id`,
    [org, inquilino.cuentaId, ghl],
  );
  assert.ok(l);
  return { id: l.id, ghl };
}

before(async () => {
  admin = await conectar('admin');
  await limpiar();
  const o = await unaFila<{ id: string }>(admin, `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Nu 532', $1, 'America/Lima') returning id`, [SLUG]);
  const p = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where es_principal`);
  assert.ok(o && p);
  org = o.id;
  principal = p.id;
  const c = await unaFila<{ id: string }>(admin, `update identidad.cuentas set crm = 'ghl', crm_cuenta_id = $2 where org_id = $1 and es_por_omision returning id`, [org, LOCATION]);
  const u = await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre) values ($1, 'Admin 532') returning id`, [org]);
  assert.ok(c && u);
  inquilino = {
    conexionId: '00000000-0000-4000-8000-000000000532',
    usuarioId: u.id,
    orgId: org,
    cuentaId: c.id,
    locationId: LOCATION,
    limitado: false,
    esDeLaPrincipal: false,
  };
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('la ficha del lead y la de cliente se guardan sin la marca, con el enlace escrito y lo demás intacto', async () => {
  const l = await unLead();
  const sa = await guardar(await abrir('sales_assistant', l.ghl), FICHA_DEL_LEAD);
  assert.equal(sa.ok, true, JSON.stringify(sa));
  const uno = await leer(l.id, 'sales_assistant_ficha_de_lead_1');
  assert.ok(uno.includes('<div class="brand"><span class="mini-orb"></span></div>'), 'la marca de arriba no quedó vacía');
  assert.match(uno, /UNICO-FICHA-1/);

  // La 2 incluye la 1, y ésa no cuenta como lo que manda el Coach.
  const sc = await guardar(await abrir('sales_coach', l.ghl), '<p>Ficha 2: compró.</p>');
  assert.equal(sc.ok, true, JSON.stringify(sc));
  const dos = await leer(l.id, 'sales_coach_ficha_de_lead_2');
  assert.match(dos, /UNICO-FICHA-1/, 'la ficha 2 dejó de incluir la 1');
  assert.match(dos, /Ficha 2: compró/);

  const br = await guardar(await abrir('brief', l.ghl), FICHA_DE_CLIENTE());
  assert.equal(br.ok, true, JSON.stringify(br));
  const cliente = await leer(l.id, 'brief_ficha_de_cliente_1');
  assert.ok(cliente.includes(`<a href="${ENLACE}">${ENLACE}</a>`), 'el enlace no quedó escrito');
  assert.match(cliente, /Preparado para ti con tu formulario/);
  for (const [que, html] of [['1', uno], ['2', dos], ['cliente', cliente]] as const) {
    assert.doesNotMatch(html.replace(/\/\*[\s\S]*?\*\//g, ''), MARCA, `la ficha ${que} todavía nombra a ARIA`);
  }
  // Y lo que lee el Welcome es la respuesta en primera persona, no la celda.
  assert.deepEqual(prerellenoDeLaFicha1(cliente), { brief_que_vendes: 'Administro casas de playa.' });
});

test('una ficha 1 guardada antes de la 148 sale limpia dentro de la 2', async () => {
  const l = await unLead();
  await guardar(await abrir('sales_assistant', l.ghl), FICHA_DEL_LEAD);
  await admin.query(
    `update negocio.respuestas_de_los_agentes set sales_assistant_ficha_de_lead_1 = replace(sales_assistant_ficha_de_lead_1,
       '<div class="brand"><span class="mini-orb"></span></div>', '<div class="brand"><span class="mini-orb"></span>Comando Central <small>· ARIA IA Accelerator</small></div>')
      where contacto_id = $1`,
    [l.id],
  );
  assert.ok((await leer(l.id, 'sales_assistant_ficha_de_lead_1')).includes('Comando Central <small>'), 'la preparación no dejó la ficha vieja');
  await guardar(await abrir('sales_coach', l.ghl), '<p>Ficha 2.</p>');
  const dos = await leer(l.id, 'sales_coach_ficha_de_lead_2');
  assert.match(dos, /UNICO-FICHA-1/);
  assert.doesNotMatch(dos, /Comando Central <small>/);
});

test('una empresa que no es ARIA no guarda una ficha que nombre a ARIA o su oferta, y puede corregirla', async () => {
  const l = await unLead();
  const corrida = await abrir('sales_assistant', l.ghl);
  const malo = await guardar(corrida, `${FICHA_DEL_LEAD}<p>Ruta sugerida: <b>Accelerator</b> de ARIA&nbsp;IA</p>`);
  assert.equal(malo.ok, false);
  assert.match(JSON.stringify(malo.errores), /«Accelerator».*«la oferta»/);
  // Una clase, un enlace o un comentario no son texto.
  const bueno = await guardar(corrida, `${FICHA_DEL_LEAD}<!-- Accelerator --><p class="accelerator"><a href="https://x.pe/accelerator">Propuesta en la llamada</a></p>`);
  assert.equal(bueno.ok, true, JSON.stringify(bueno));
});

test('ARIA sí nombra su oferta; las demás no, y por secciones sólo cuenta la marca', async () => {
  const errores = async (o: string, texto: string, solo = false) =>
    (await unaFila<{ e: string[] }>(admin, `select agentes._nombra_a_aria($1, $2, $3) as e`, [o, texto, solo]))!.e.length;
  assert.equal(await errores(principal, 'Accelerator de ARIA IA'), 0, 'a ARIA se le prohibió su oferta');
  assert.equal(await errores(org, 'proponer accelerator'), 1);
  assert.equal(await errores(org, 'Comando Central'), 1);
  assert.equal(await errores(org, 'María Iaroslava, aria iamente'), 0, 'casó dentro de otra palabra');
  assert.equal(await errores(org, 'El Growth Accelerator de un competidor', true), 0);
  assert.equal(await errores(org, 'Hecho por ARIA IA', true), 1);

  const l = await unLead();
  const corrida = await abrir('research', l.ghl);
  const r = await herramienta('guardar_secciones', {
    corrida_id: corrida,
    secciones: [{ id: 'resumen', html: '<p>El Growth Accelerator de un competidor.</p>' }, { id: 'precio', html: '<p>Como en ARIA IA.</p>' }],
    terminar: false,
  });
  assert.equal(r.ok, false);
  const texto = JSON.stringify(r.errores);
  assert.match(texto, /precio/);
  assert.doesNotMatch(texto, /resumen/, 'rechazó una sección que sólo nombra a un competidor');
});

test('la empresa que vende como ARIA nombra a ARIA IA en sus fichas, y nada más; las demás siguen igual (158)', async () => {
  const errores = async (texto: string, solo = false) =>
    (await unaFila<{ e: string[] }>(admin, `select agentes._nombra_a_aria($1, $2, $3) as e`, [org, texto, solo]))!.e;
  assert.equal((await errores('Propuesta de ARIA IA')).length, 1, 'nació marcada');
  await admin.query(`update identidad.organizaciones set vende_como_aria = true where id = $1`, [org]);
  try {
    assert.deepEqual(await errores('Propuesta de ARIA IA'), []);
    assert.match((await errores('ARIA IA Accelerator'))[0]!, /«Accelerator».*programa para agencias/);
    assert.equal((await errores('Comando Central')).length, 1);
    // El Research, el Estratega y los dos del embudo escriben sobre el negocio del cliente.
    assert.equal((await errores('Hecho por ARIA IA', true)).length, 1);

    // Por el camino real: la herramienta, como el rol de la aplicación.
    const l = await unLead();
    const corrida = await abrir('sales_assistant', l.ghl);
    const malo = await guardar(corrida, `${FICHA_DEL_LEAD}<p>Proponer Accelerator</p>`);
    assert.equal(malo.ok, false);
    const bueno = await guardar(corrida, `${FICHA_DEL_LEAD}<p>Propuesta de ARIA IA en la llamada</p>`);
    assert.equal(bueno.ok, true, JSON.stringify(bueno));
  } finally {
    await admin.query(`update identidad.organizaciones set vende_como_aria = false where id = $1`, [org]);
  }

  const como = { esDeLaPrincipal: false, vendeComoAria: true };
  for (const agente of ['sales_assistant', 'sales_coach', 'brief']) {
    assert.match(reglasDeLaEmpresa(agente, como), /marca ARIA IA: puedes nombrarla/, agente);
    assert.doesNotMatch(reglasDeLaEmpresa(agente, como), /NO es ARIA/, agente);
  }
  for (const agente of ['research', 'estratega', 'funnel_builder', 'copywriter']) {
    assert.equal(reglasDeLaEmpresa(agente, como), reglasDeLaEmpresa(agente, { esDeLaPrincipal: false }), agente);
  }
  assert.equal(reglasDeLaEmpresa('sales_assistant', { esDeLaPrincipal: true, vendeComoAria: true }), '');
});

test('las envolturas y las plantillas de la base no nombran a ARIA', async () => {
  const sucias = await filas<{ clave: string }>(
    admin,
    `select clave from catalogo.salidas_de_los_agentes where vigente
        and regexp_replace(coalesce(envoltura, '') || coalesce(plantilla, ''), '/\\*.*?\\*/', '', 'g') ~* 'ARIA IA|Comando Central|Accelerator'`,
  );
  assert.deepEqual(sucias, []);
});

test('las reglas de la empresa van para todas menos ARIA (sólo cuánto prellena su Brief), y cada agente trae las suyas', () => {
  for (const agente of ['sales_assistant', 'sales_coach', 'brief', 'research', 'estratega', 'otro']) {
    const deAria = reglasDeLaEmpresa(agente, { esDeLaPrincipal: true });
    if (agente === 'brief') {
      // Desde el 2026-12-26 sus compradores llenan el mismo Welcome: el Brief prellena igual, y nada más cambia.
      assert.match(deAria, /^\n\nCUÁNTO PRELLENAS/);
      assert.doesNotMatch(deAria, /NO es ARIA|ningún nombre de empresa/);
    } else assert.equal(deAria, '', `el texto de ARIA cambió en ${agente}`);
    assert.match(reglasDeLaEmpresa(agente, { esDeLaPrincipal: false }), /NO es ARIA/);
  }
  assert.match(reglasDeLaEmpresa('sales_assistant', { esDeLaPrincipal: false }), /Ruta sugerida: .*«Propuesta en la llamada»/);
  assert.doesNotMatch(reglasDeLaEmpresa('constructor', { esDeLaPrincipal: false }), /function/);
});

test('el modo personas va en las instrucciones del Research y del Estratega, no en cada skill, y nunca a ARIA', () => {
  const empresa = { esDeLaPrincipal: false };
  for (const agente of ['research', 'estratega']) {
    const instrucciones = reglasDeLaEmpresa(agente, empresa, 'instrucciones');
    assert.match(instrucciones, /MODO PERSONAS \(/);
    assert.match(instrucciones, /REINTENTO: .*"fallida"/);
    const skill = reglasDeLaEmpresa(agente, empresa, 'skill');
    assert.doesNotMatch(skill, /MODO PERSONAS \(|REINTENTO/, 'la skill repite el modo entero');
    assert.match(skill, /vale el MODO PERSONAS de tus instrucciones/);
    assert.equal(reglasDeLaEmpresa(agente, { esDeLaPrincipal: true }, 'instrucciones'), '');
  }
  const research = reglasDeLaEmpresa('research', empresa);
  assert.match(research, /esa regla aquí NO vale/, 'no levanta la regla que detiene el research');
  assert.match(research, /no a otros negocios como el suyo/);
  assert.match(research, /PRIVACIDAD: nunca escribas el nombre/);
  assert.doesNotMatch(reglasDeLaEmpresa('sales_coach', empresa), /MODO PERSONAS/);
});
