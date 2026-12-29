// LAS PREGUNTAS DEL WELCOME QUE AJUSTA CADA EMPRESA. Tipo: Código (funciones puras).
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (149, 2026-12-22)
//
//   · sin ajustes, los pasos son EXACTAMENTE los 52 de siempre — mutación: renumerar siempre;
//   · una oculta no sale, no se exige y no viaja aunque alguien la mande — mutación: no pasar `ocultas` a `limpiar` o a
//     `validar`;
//   · las que no se ocultan no se ocultan: ni por la ruta ni con un ajuste escrito a mano en la base — mutación: quitar
//     una de las dos comprobaciones;
//   · cambiar el texto no cambia la clave, el tipo, las opciones ni la condición, y la moneda sigue saliendo;
//   · en un paso queda siempre una pregunta;
//   · la ficha 2: un punto que la empresa no pregunta no cuenta como «Sin definir» ni baja la fase; si falta sólo una de
//     las dos que usa, alcanza con la otra; con respuesta de antes, cuenta igual — mutación: `noSePregunta` sin mirar la
//     respuesta. Los rótulos son los originales;
//   · un reenvío no vacía en GHL el campo de una oculta;
//   · el Brief recibe qué filas sacar y con qué palabras, con su data-clave; sin ajustes, nada.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { PASOS_DEL_ONBOARDING, todasLasPreguntas } from '../../lib/onboarding/formulario.ts';
import { leerAjustes, ocultasDe, pasosDeLaEmpresa, SIEMPRE_VISIBLES, validarAjustes, type AjustesDelWelcome } from '../../lib/onboarding/preguntasDeLaEmpresa.ts';
import { camposParaGhl, limpiar, validar } from '../../lib/onboarding/respuestas.ts';
import { evaluarFicha2, fichaDeCliente2PorReglas, FASES_DE_LA_FICHA, PUNTOS_DE_LA_FICHA } from '../../lib/onboarding/fichaDeCliente2.ts';
import { reglasDelBriefPara } from '../../lib/mcp/preguntasDelBrief.ts';

const buenos = (crudos: unknown): AjustesDelWelcome => {
  const r = validarAjustes(crudos);
  assert.ok('ajustes' in r, 'error' in r ? r.error : '');
  return r.ajustes;
};
const malo = (crudos: unknown): string => {
  const r = validarAjustes(crudos);
  assert.ok('error' in r, `aceptó ${JSON.stringify(crudos)}`);
  return r.error;
};
const claves = (a: AjustesDelWelcome, r = {}) => pasosDeLaEmpresa(a, r).flatMap((p) => p.preguntas.map((q) => q.clave));

test('sin ajustes son las 51, tal cual, numeradas corrido del 1 al 51', () => {
  assert.equal(todasLasPreguntas().length, 51);
  assert.deepEqual(todasLasPreguntas().map((p) => p.numero), Array.from({ length: 51 }, (_, i) => String(i + 1)));
  // Quitada en los tres niveles (2026-12-28).
  assert.ok(!todasLasPreguntas().some((p) => p.clave === 'brief_autoriza_caso'));
  assert.deepEqual(pasosDeLaEmpresa({}), PASOS_DEL_ONBOARDING);
  for (const c of SIEMPRE_VISIBLES) assert.ok(todasLasPreguntas().some((p) => p.clave === c), `${c} no es una pregunta`);
});

test('una oculta no sale ni deja un hueco en los números; lo ya enviado se sigue mostrando', () => {
  const a = buenos({ brief_valor_cliente: { oculta: true }, brief_leads_mes: { oculta: true } });
  assert.deepEqual(ocultasDe(a).sort(), ['brief_leads_mes', 'brief_valor_cliente']);
  assert.equal(claves(a).length, 49);
  assert.ok(!claves(a).includes('brief_valor_cliente'));
  const pasos = pasosDeLaEmpresa(a);
  assert.equal(pasos.length, PASOS_DEL_ONBOARDING.length, 'los pasos confirmados se guardan por índice');
  assert.deepEqual(pasos.flatMap((p) => p.preguntas.map((q) => q.numero)), Array.from({ length: 49 }, (_, i) => String(i + 1)));
  assert.ok(claves(a, { brief_valor_cliente: '900' }).includes('brief_valor_cliente'));
});

test('cambiar el texto sólo cambia el texto; la moneda sigue saliendo', () => {
  const a = buenos({ brief_tamano_equipo: { etiqueta: '  ¿Cuántos   trabajadores tienes? ' }, brief_facturacion_actual: { etiqueta: '¿Cuánto vendes al mes?' } });
  const de = (pasos: readonly { preguntas: { clave: string }[] }[], c: string) => pasos.flatMap((p) => p.preguntas).find((q) => q.clave === c) as Record<string, unknown>;
  const nueva = de(pasosDeLaEmpresa(a), 'brief_tamano_equipo');
  const { etiqueta, ...resto } = nueva;
  const { etiqueta: _, ...original } = de(PASOS_DEL_ONBOARDING, 'brief_tamano_equipo');
  assert.equal(etiqueta, '¿Cuántos trabajadores tienes?');
  assert.deepEqual(resto, original);
  assert.equal(de(pasosDeLaEmpresa(a), 'brief_facturacion_actual').etiqueta, '¿Cuánto vendes al mes? (en {moneda})');
  // Volver a escribir la original no es un ajuste.
  assert.deepEqual(buenos({ brief_tamano_equipo: { etiqueta: 'Personas en tu equipo (0 si trabajas solo)', oculta: false } }), {});
});

test('lo que no se puede: ocultar una necesaria, vaciar un paso, textos raros y preguntas que no existen', () => {
  for (const c of SIEMPRE_VISIBLES) assert.match(malo({ [c]: { oculta: true } }), /no se puede ocultar/);
  assert.match(malo({ inventada: { oculta: true } }), /no es del Welcome/);
  assert.match(malo({ constructor: { oculta: true } }), /no es del Welcome/);
  assert.match(malo({ brief_crm: { opciones: ['A'] } }), /sólo se puede cambiar/);
  for (const t of ['', '¿Eh', '<b>Hola mundo</b>', 'Cuánto en {moneda}', 'a'.repeat(201)]) malo({ brief_crm: { etiqueta: t } });
  for (const x of [null, 'x', []]) malo(x);
  const ventas = Object.fromEntries(PASOS_DEL_ONBOARDING[3]!.preguntas.map((p) => [p.clave, { oculta: true }]));
  assert.match(malo(ventas), /al menos una pregunta en «Ventas y metas»/);
  // Lo mismo, escrito a mano en la base: se ignora y no rompe.
  assert.deepEqual(leerAjustes({ email: { oculta: true }, inventada: { oculta: true }, brief_crm: { etiqueta: '<x>' }, nombre: 7 }), {});
  for (const x of [null, undefined, 'x', []]) assert.deepEqual(leerAjustes(x), {});
});

test('una oculta no se exige ni viaja, aunque sea obligatoria y alguien la mande', () => {
  const crudas = { brief_leads_mes: '10', brief_crm: 'GoHighLevel' };
  assert.equal(limpiar(crudas, ['brief_leads_mes']).brief_leads_mes, undefined);
  assert.equal(limpiar(crudas, ['brief_leads_mes']).brief_crm, 'GoHighLevel');
  assert.ok(validar({}, {}).brief_leads_mes, 'la prueba necesita una obligatoria');
  assert.equal(validar({}, {}, ['brief_leads_mes']).brief_leads_mes, undefined);
  assert.equal(validar({}, { brief_leads_mes: 'muchos' }, ['brief_leads_mes']).brief_leads_mes, undefined);
});

const estado = (r: Record<string, string | string[]>, ocultas: string[], nombre: string) => evaluarFicha2(r, ocultas).puntos.find((p) => p.nombre === nombre)?.estado;

test('la ficha 2 no cuenta como faltante lo que la empresa no pregunta', () => {
  assert.equal(evaluarFicha2({}).puntos.length, 17);
  for (const p of PUNTOS_DE_LA_FICHA) {
    const base = [...(p.base ?? p.claves)];
    for (const c of base) assert.ok(p.claves.includes(c), `${p.nombre}: ${c}`);
    assert.equal(estado({}, base, p.nombre), undefined, `${p.nombre} se contó sin preguntarse`);
  }
  // El caso del pedido: sin el LTV, con el ticket alcanza.
  assert.equal(estado({ brief_ticket_entrada: '500' }, [], 'Ticket y valor por cliente'), 'parcial');
  assert.equal(estado({ brief_ticket_entrada: '500' }, ['brief_valor_cliente'], 'Ticket y valor por cliente'), 'definido');
  assert.equal(estado({}, ['brief_valor_cliente'], 'Ticket y valor por cliente'), 'pendiente', 'preguntada y sin responder sí falta');
  assert.equal(estado({ brief_modelo_cobro: 'Por proyecto' }, ['brief_ticket_entrada'], 'Precio y modelo de cobro'), 'definido');
  assert.equal(estado({ brief_ticket_entrada: '500' }, ['brief_modelo_cobro'], 'Precio y modelo de cobro'), 'definido');
  assert.equal(estado({ brief_quien_responde: 'Yo' }, ['brief_tiempo_respuesta'], 'Atención a leads y clientes'), 'definido');
  assert.equal(estado({ brief_quien_responde: 'Nadie en particular' }, ['brief_tiempo_respuesta'], 'Atención a leads y clientes'), 'pendiente');
  assert.equal(estado({ brief_inversion_ads: '300' }, ['brief_meta_bm'], 'Publicidad pagada'), 'definido');
  assert.equal(estado({ brief_citas_mes: '9' }, ['brief_asisten_mes'], 'Citas y asistencia'), 'definido');
  assert.equal(estado({ brief_asisten_mes: '9' }, ['brief_citas_mes'], 'Citas y asistencia'), 'definido');
  assert.equal(estado({ brief_base_clientes: '90' }, ['brief_capacidad'], 'Clientes y capacidad'), 'definido');
  assert.equal(estado({ brief_capacidad: '9' }, ['brief_base_clientes'], 'Clientes y capacidad'), 'definido');
  assert.equal(estado({ brief_capacidad: '2', brief_meta_clientes: '9' }, ['brief_base_clientes'], 'Clientes y capacidad'), 'parcial');
  // Respondida antes de ocultarla: cuenta como siempre.
  assert.equal(estado({ brief_tamano_equipo: '4' }, ['brief_tamano_equipo'], 'Equipo'), 'definido');
});

test('la fase sugerida no se frena por lo que no se pregunta, y la ficha no lo dibuja', () => {
  const grow = ['brief_canales', 'brief_inversion_ads', 'brief_leads_mes'];
  const r = {
    nombre: 'Ana', brief_moneda: 'USD', nicho_modo: 'Sí, tengo uno', nicho_detalle: 'Clínicas dentales de implantes en Lima norte',
    oferta_tipo: 'Otro servicio', brief_que_vendes: 'Implantes para clínicas', brief_modelo_cobro: 'Por proyecto', brief_ticket_entrada: '500',
  };
  assert.equal(evaluarFicha2(r).faseSugerida, 'Grow');
  assert.equal(evaluarFicha2(r, grow).faseSugerida, 'Sales');
  const html = fichaDeCliente2PorReglas({ respuestas: r, empresaVendedora: 'Vende', fecha: new Date(0), ocultas: [...grow, 'brief_antiguedad', 'brief_horas_semana'] });
  assert.doesNotMatch(html, /id="fase-grow"|href="#fase-grow"/);
  assert.match(html, /Fase 4<\/p><h2>Sales/, 'el número de la fase se corrió');
  assert.match(html, /<b>\d+\/13<\/b><span>puntos definidos/);
  assert.doesNotMatch(html, /Operando: |¿Cómo consigues clientes hoy\?/);
  assert.match(html, /Ticket: /);
  const sin = fichaDeCliente2PorReglas({ respuestas: r, empresaVendedora: 'Vende', fecha: new Date(0) });
  for (const f of FASES_DE_LA_FICHA) assert.ok(sin.includes(`id="fase-${f.toLowerCase()}"`));
  assert.equal(sin, fichaDeCliente2PorReglas({ respuestas: r, empresaVendedora: 'Vende', fecha: new Date(0), ocultas: [] }));
});

test('un reenvío no vacía en GHL el campo de una oculta', () => {
  const campos = new Map(['brief_crm', 'brief_obstaculo'].map((c) => [c, { campoId: `id-${c}`, tipo: 'TEXT' }]));
  const fijos = { locationId: 'l', orgId: 'o', ahora: new Date(0) };
  assert.deepEqual(camposParaGhl({}, campos, fijos, true).campos.map((c) => c.clave).sort(), ['brief_crm', 'brief_obstaculo']);
  assert.deepEqual(camposParaGhl({}, campos, fijos, true, ['brief_crm']).campos.map((c) => c.clave), ['brief_obstaculo']);
});

test('el Brief sabe qué filas sacar y con qué palabras; sin ajustes no recibe nada', () => {
  assert.equal(reglasDelBriefPara({}), '');
  const t = reglasDelBriefPara(buenos({ brief_valor_cliente: { oculta: true }, brief_tamano_equipo: { etiqueta: '¿Cuántos trabajadores tienes?' }, brief_crm: { oculta: true, etiqueta: '¿Dónde anotas?' } }));
  assert.match(t, /NO hace estas preguntas.*brief_valor_cliente \(«[^»]+»\)/);
  assert.match(t, /Quedan 48 preguntas/);
  assert.match(t, /brief_tamano_equipo \(«¿Cuántas personas trabajan contigo\?»\) → «¿Cuántos trabajadores tienes\?»/);
  assert.doesNotMatch(t, /¿Dónde anotas/, 'una oculta no necesita su texto');
  assert.doesNotMatch(t, /[<>]/);
});
