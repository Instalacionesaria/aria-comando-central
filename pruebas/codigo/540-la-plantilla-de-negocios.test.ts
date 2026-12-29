// LAS DOS PLANTILLAS DEL WELCOME. Tipo: Código (funciones puras).
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (157, 2026-12-29)
//
//   · la original no cambia: son las 51 de ARIA; la de negocios es la de los compradores de una empresa;
//   · una pregunta que pide lo mismo conserva su clave, su tipo, sus opciones y su condición — mutación: cambiar una opción
//     en `plantillas.ts`: la ficha 2 dejaría de reconocerla sin fallar;
//   · lo que no es de la plantilla no viaja, y lo suyo sí — mutación: `limpiar` sin `plantilla`;
//   · la ficha 2 lee las respuestas de negocios: a quién le vende, contra quién compite, su servicio estrella;
//   · el prerrelleno lee una ficha del Brief con las claves nuevas, y también una vieja;
//   · las reglas de los agentes: el Brief recibe la lista de la plantilla, una vez; ARIA no recibe nada de esto.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { PASOS_DEL_ONBOARDING, todasLasPreguntas } from '../../lib/onboarding/formulario.ts';
import { pasosDe, plantillaDe, plantillaGuardada, preguntasDe } from '../../lib/onboarding/plantillas.ts';
import { camposParaGhl, limpiar, validar, type Respuestas } from '../../lib/onboarding/respuestas.ts';
import { leerAjustes, ocultasDe, pasosDeLaEmpresa, siempreVisibles, validarAjustes } from '../../lib/onboarding/preguntasDeLaEmpresa.ts';
import { evaluarFicha2, fichaDeCliente2PorReglas, preguntasDelPunto, puntosDe } from '../../lib/onboarding/fichaDeCliente2.ts';
import { CLAVE_DE_LA_SKILL, CLAVE_DE_LA_SKILL_DE_NEGOCIOS, leerLaFicha1, SE_PUEDEN_DEDUCIR_DE_NEGOCIOS } from '../../lib/onboarding/prerelleno.ts';
import { reglasDeLaEmpresa, SE_DEDUCEN_DE_NEGOCIOS } from '../../lib/mcp/reglasDeLaEmpresa.ts';
import { reglasDelBriefPara } from '../../lib/mcp/preguntasDelBrief.ts';

const N = preguntasDe('negocios');
const NUEVAS = ['brief_tipo_cliente', 'brief_diferencia', 'brief_competidores', 'brief_servicio_estrella', 'brief_precio_estrella', 'brief_promocion'];
const NO_VAN = ['nicho_modo', 'nicho_candidatos', 'nicho_categorias_interes', 'experiencia_industrias', 'experiencia_previa', 'oferta_tipo', 'ltv_minimo'];

const CLINICA: Respuestas = {
  nombre: 'Rosa Prueba',
  empresa: 'Clínica de Prueba',
  email: 'rosa@ejemplo.test',
  telefono: '+51 900 000 540',
  pais_ciudad: 'Lima, Perú',
  sitio_web: '@clinicadeprueba',
  brief_rubro: 'Salud y clínicas',
  brief_que_vendes: 'Ortodoncia invisible, implantes y estética dental para adultos en Lima.',
  brief_como_compra: 'Después de una cita, llamada o visita',
  brief_moneda: 'PEN',
  brief_facturacion_actual: '40000',
  brief_leads_mes: '80',
  brief_clientes_nuevos_mes: '6',
  brief_meta_facturacion: '90000',
  nicho_detalle: 'Adultos de 30 a 50 años de Miraflores que quieren alinear su sonrisa sin brackets.',
  brief_tipo_cliente: 'A personas',
  brief_diferencia: 'Atendemos el mismo día y damos garantía escrita.',
  brief_competidores: 'Sonrisa Norte, Dental Sur',
  mercado_pais: 'Perú',
  mercado_ciudad: 'Miraflores, Surco',
  brief_servicio_estrella: 'Ortodoncia invisible',
  brief_precio_estrella: '7500',
  brief_promocion: 'Evaluación gratis con radiografía',
};

test('ARIA usa la original, que no cambia; las empresas, la de negocios: 50, corridas, en 6 pasos', () => {
  assert.deepEqual([plantillaDe(true), plantillaDe(false)], ['original', 'negocios']);
  assert.equal(pasosDe('original'), PASOS_DEL_ONBOARDING);
  assert.equal(todasLasPreguntas().length, 51);
  assert.equal(N.length, 50);
  assert.deepEqual(pasosDe('negocios').map((p) => p.preguntas.length), [6, 7, 9, 13, 5, 10]);
  assert.deepEqual(N.map((p) => p.numero), Array.from({ length: 50 }, (_, i) => String(i + 1)));
  assert.equal(new Set(N.map((p) => p.clave)).size, 50);
  assert.deepEqual(['negocios', 'original', null, 'otra'].map((x) => plantillaGuardada(x, 'negocios')), ['negocios', 'original', 'negocios', 'negocios']);
  assert.doesNotMatch(JSON.stringify(pasosDe('negocios')), /ARIA|Accelerator|Comando Central|agencia de/);
});

test('lo que pide lo mismo conserva clave, tipo, opciones y condición; sólo 6 claves son nuevas', () => {
  const originales = new Map(todasLasPreguntas().map((p) => [p.clave, p]));
  assert.deepEqual(N.filter((p) => !originales.has(p.clave)).map((p) => p.clave), NUEVAS);
  assert.deepEqual(todasLasPreguntas().filter((p) => !N.some((q) => q.clave === p.clave)).map((p) => p.clave), NO_VAN);
  for (const p of N) {
    const o = originales.get(p.clave);
    if (!o) continue;
    if (p.clave === 'nicho_detalle') {
      assert.deepEqual([p.tipo, p.visibleSi, p.obligatoria], ['texto_largo', null, true]);
      continue;
    }
    assert.deepEqual([p.tipo, p.visibleSi], [o.tipo, o.visibleSi], p.clave);
    // El cobro suma «Otro», como en el diseño; las demás, iguales.
    assert.deepEqual(p.opciones?.slice(0, o.opciones?.length) ?? null, o.opciones, p.clave);
    if (p.clave !== 'brief_modelo_cobro') assert.equal(p.opciones?.length, o.opciones?.length, p.clave);
  }
  // La condición apunta a una pregunta de la misma plantilla.
  for (const p of N) if (p.visibleSi) assert.ok(N.some((q) => q.clave === p.visibleSi!.clave), p.clave);
});

test('se envía con lo suyo: lo de la otra plantilla no viaja y no se exige', () => {
  const r = limpiar({ ...CLINICA, nicho_modo: 'Sí, tengo uno', oferta_tipo: 'Otro servicio' }, [], 'negocios');
  assert.deepEqual(r, CLINICA);
  assert.deepEqual(validar(r, CLINICA, [], 'negocios'), {});
  assert.deepEqual(Object.keys(validar({}, {}, [], 'negocios')).sort(), N.filter((p) => p.obligatoria).map((p) => p.clave).sort());
  // Con la original, al revés.
  const o = limpiar(CLINICA);
  for (const c of NUEVAS) assert.equal(o[c], undefined, c);
  assert.equal(limpiar({ brief_modelo_cobro: 'Otro: anualidad' }, [], 'negocios').brief_modelo_cobro, 'Otro: anualidad');
});

test('GoHighLevel recibe a quién le vende tal como lo respondió; en ARIA sigue siendo fijo', () => {
  const campos = new Map([['brief_tipo_cliente', { campoId: 'T', tipo: 'TEXT' }]]);
  const fijos = { locationId: 'L', orgId: 'O', ahora: new Date('2026-12-29T00:00:00Z') };
  assert.equal(camposParaGhl(CLINICA, campos, fijos, false, [], 'negocios').campos[0]!.valor, 'A personas');
  assert.equal(camposParaGhl({}, campos, fijos).campos[0]!.valor, 'A negocios o empresas');
});

test('la ficha 2 de un negocio: 17 puntos, con su cliente, su competencia y su servicio', () => {
  assert.equal(puntosDe('negocios').length, 17);
  assert.equal(puntosDe('original').length, 17);
  for (const p of puntosDe('negocios')) assert.equal(preguntasDelPunto(p.nombre, 'negocios').length, p.claves.filter((c) => c !== 'ltv_minimo').length, p.nombre);
  const ev = evaluarFicha2(CLINICA, [], 'negocios');
  const punto = (n: string) => ev.puntos.find((p) => p.nombre === n)!;
  assert.equal(punto('Cliente ideal (ICP)').estado, 'definido');
  assert.match(punto('Cliente ideal (ICP)').detalle!, /Le vende a personas · Mercado: Miraflores, Surco · Perú/);
  assert.equal(punto('Ventaja y competencia').estado, 'definido');
  assert.deepEqual([punto('Servicio estrella').estado, punto('Servicio estrella').detalle], ['definido', 'Precio: S/ 7,500 · Para clientes nuevos: Evaluación gratis con radiografía']);
  assert.ok(!ev.puntos.some((p) => p.nombre === 'Nicho y segmento' || p.nombre === 'Oferta'));

  const vacia = evaluarFicha2({}, [], 'negocios');
  assert.deepEqual([vacia.puntos.length, vacia.definidos, vacia.faseSugerida], [17, 0, 'Foundations']);
  assert.equal(evaluarFicha2({ ...CLINICA, brief_precio_estrella: '' }, ['brief_precio_estrella'], 'negocios').puntos.find((p) => p.nombre === 'Servicio estrella')!.estado, 'definido');
  assert.equal(evaluarFicha2({ ...CLINICA, brief_precio_estrella: '' }, [], 'negocios').puntos.find((p) => p.nombre === 'Servicio estrella')!.estado, 'parcial');

  const html = fichaDeCliente2PorReglas({ respuestas: CLINICA, empresaVendedora: 'Empresa de Prueba', fecha: new Date('2026-12-29T12:00:00Z'), plantilla: 'negocios' });
  assert.match(html, /Le vende a: <b>Adultos de 30 a 50 años/);
  for (const p of N.filter((q) => CLINICA[q.clave] !== undefined)) assert.ok(html.includes(p.etiqueta.replace(' (en {moneda})', '')), `la ficha no trae «${p.etiqueta}»`);
  assert.doesNotMatch(html, /¿Ya sabes a qué nicho|¿Qué les vas a ofrecer/);
});

test('el editor: lo que los agentes necesitan no se oculta, y lo demás sí', () => {
  for (const c of siempreVisibles('negocios')) {
    assert.ok(N.some((p) => p.clave === c), `${c} no es una pregunta`);
    assert.ok('error' in validarAjustes({ [c]: { oculta: true } }, 'negocios'), c);
  }
  const r = validarAjustes({ brief_competidores: { oculta: true }, brief_servicio_estrella: { etiqueta: '¿Qué tratamiento quieres llenar?' } }, 'negocios');
  assert.ok('ajustes' in r);
  assert.deepEqual(ocultasDe(r.ajustes), ['brief_competidores']);
  const vistas = pasosDeLaEmpresa(r.ajustes, {}, 'negocios').flatMap((p) => p.preguntas);
  assert.equal(vistas.length, 49);
  assert.equal(vistas.find((p) => p.clave === 'brief_servicio_estrella')!.etiqueta, '¿Qué tratamiento quieres llenar?');
  assert.ok('error' in validarAjustes({ oferta_tipo: { oculta: true } }, 'negocios'), 'aceptó una pregunta de la otra plantilla');
  // Un texto escrito para la de negocios no pisa, en un Welcome de antes, una pregunta que pide otra cosa.
  const guardados = { nicho_detalle: { etiqueta: '¿Quién es tu paciente ideal?' }, brief_crm: { etiqueta: '¿Dónde los anotas?' } };
  assert.deepEqual(leerAjustes(guardados, 'negocios'), guardados);
  assert.deepEqual(leerAjustes(guardados, 'original'), { brief_crm: guardados.brief_crm });
  const reglas = reglasDelBriefPara(r.ajustes);
  assert.match(reglas, /Quedan 49 preguntas/);
  assert.match(reglas, /brief_servicio_estrella \(«¿Qué servicio quieres vender más\?»\) → «¿Qué tratamiento quieres llenar\?»/);
});

const fila = (clave: string, valor: string, extra = '') => `<tr data-clave="${clave}" data-valor="${valor}"${extra}><th>x</th><td>${valor}</td></tr>`;

test('el prerrelleno lee la ficha del Brief con las claves nuevas, largas o cortas, y también una vieja', () => {
  const { respuestas, deducidas } = leerLaFicha1(
    `<table>${[
      fila('nicho_detalle', 'Propietarios de casas de playa'),
      fila('tipo_cliente', 'A personas', ' data-origen="deducido"'),
      fila('brief_servicio_estrella', 'Administración completa', ' data-origen="deducido"'),
      fila('precio_estrella', '1200'),
      fila('nicho_modo', 'Sí, tengo uno'),
      fila('oferta_tipo', 'Otro servicio'),
    ].join('')}</table>`,
    'negocios',
  );
  assert.deepEqual(respuestas, { nicho_detalle: 'Propietarios de casas de playa', brief_tipo_cliente: 'A personas', brief_precio_estrella: '1200' });
  assert.deepEqual(deducidas, ['brief_tipo_cliente'], 'el servicio estrella no se deduce: lo elige él');
  // Por la etiqueta, sin data-clave.
  assert.deepEqual(leerLaFicha1('<table><tr><th>Describe a tu cliente ideal</th><td>Parejas que se casan</td></tr></table>', 'negocios').respuestas, { nicho_detalle: 'Parejas que se casan' });
  // Una ficha de antes, con «nicho_modo» que no es «Sí»: el cliente ideal igual se ofrece.
  assert.equal(leerLaFicha1(`<table>${fila('nicho_modo', 'No tengo nicho todavía')}${fila('nicho_detalle', 'Clínicas')}</table>`, 'negocios').respuestas.nicho_detalle, 'Clínicas');
  const cortas = { ...CLAVE_DE_LA_SKILL, ...CLAVE_DE_LA_SKILL_DE_NEGOCIOS };
  assert.deepEqual(SE_DEDUCEN_DE_NEGOCIOS.map((c) => cortas[c]).sort(), [...SE_PUEDEN_DEDUCIR_DE_NEGOCIOS].sort());
  assert.deepEqual(Object.values(CLAVE_DE_LA_SKILL_DE_NEGOCIOS).sort(), [...NUEVAS].sort());
  for (const c of SE_PUEDEN_DEDUCIR_DE_NEGOCIOS) assert.ok(N.some((p) => p.clave === c), c);
});

test('el Brief recibe la lista de su plantilla una sola vez; los demás, cómo leer la ficha 2; ARIA, nada', () => {
  const empresa = { esDeLaPrincipal: false };
  const skill = reglasDeLaEmpresa('brief', empresa, 'skill');
  for (const p of N) assert.ok(skill.includes(`  ${p.clave} → «`), `la lista no trae ${p.clave}`);
  for (const c of NO_VAN) assert.ok(!skill.includes(`  ${c} → `), c);
  assert.match(skill, /Las preguntas son 50/);
  const instrucciones = reglasDeLaEmpresa('brief', empresa);
  assert.match(instrucciones, /Las preguntas son 50/);
  assert.doesNotMatch(instrucciones, /brief_competidores → /);
  assert.ok(instrucciones.includes(SE_DEDUCEN_DE_NEGOCIOS.join(', ')));
  for (const a of ['research', 'estratega', 'funnel_builder', 'copywriter']) {
    assert.match(reglasDeLaEmpresa(a, empresa), /LAS PREGUNTAS DE LA FICHA DE CLIENTE 2 SON OTRAS/, a);
    assert.equal(reglasDeLaEmpresa(a, { esDeLaPrincipal: true }), '', a);
  }
  assert.match(reglasDeLaEmpresa('copywriter', empresa), /sin montos ni porcentajes.*la garantía siguen las reglas de siempre/);
  for (const tipo of ['instrucciones', 'skill'] as const) {
    const deAria = reglasDeLaEmpresa('brief', { esDeLaPrincipal: true }, tipo);
    assert.match(deAria, /Las preguntas son 51/);
    assert.doesNotMatch(deAria, /tipo_cliente|brief_servicio_estrella|LAS PREGUNTAS DE ESTE FORMULARIO/);
  }
});
