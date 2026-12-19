// LA FICHA DE CLIENTE 2 POR REGLAS, SIN IA. Tipo: Código (función pura, sin base).
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (tanda G del nivel 2, pieza G4, 2026-12-18)
//
// `lib/onboarding/fichaDeCliente2.ts` arma la ficha de cliente 2 con el patrón de la de n8n: 18 puntos fijos en 5 fases,
// cada uno Definido, Parcial o Sin definir por reglas, y la fase sugerida. Las reglas salen de comparar las fichas reales
// de n8n con sus respuestas crudas (la tabla está en docs/3-agentes/nivel-2/PLAN-TANDA-G.md, «Reglas de la ficha 2»).
// Aquí, con datos INVENTADOS:
//   · cada estado de cada punto y cada fase sugerida (Systems nunca: lo instala el programa);
//   · el relleno (un mismo número en 5 respuestas, el nombre escrito en las preguntas libres) no cuenta como dato;
//   · todo el texto del comprador va escapado y el documento cumple las reglas del HTML de la 118;
//   · sin respuestas no se rompe; la moneda se formatea; la marca es la de la vendedora, no ARIA;
//   · el bloque de la IA va oculto y vacío, y las respuestas literales van plegadas al final.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dinero,
  evaluarFicha2,
  fichaDeCliente2PorReglas,
  PUNTOS_DE_LA_FICHA,
  type EstadoDelPunto,
  type FaseDeLaFicha,
} from '../../lib/onboarding/fichaDeCliente2.ts';
import { todasLasPreguntas } from '../../lib/onboarding/formulario.ts';
import type { Respuestas } from '../../lib/onboarding/respuestas.ts';

const FECHA = new Date('2026-12-19T03:30:00Z'); // 18 de diciembre en Lima

/** Un comprador inventado con todo definido. */
const COMPLETO: Respuestas = {
  nombre: 'Lucía Paredes Soto',
  empresa: 'Estudio Faro',
  email: 'lucia@estudiofaro.test',
  telefono: '+51 900 000 111',
  pais_ciudad: 'Arequipa, Perú',
  sitio_web: 'https://estudiofaro.test',
  brief_rubro: 'Servicios profesionales',
  brief_que_vendes: 'Ayudamos a estudios contables a conseguir clientes nuevos con campañas y seguimiento.',
  brief_servicios: 'Campañas – 900 – Mensual – 5 clientes\nSeguimiento – 300 – Mensual – 3 clientes',
  brief_como_compra: 'Después de una cita, llamada o visita',
  brief_antiguedad: 'Más de 3 años',
  brief_donde_clientes: ['Mi país'],
  brief_moneda: 'USD',
  brief_facturacion_actual: '12000',
  brief_modelo_cobro: 'Pago inicial + mensualidad',
  brief_ticket_entrada: '900',
  brief_valor_cliente: '5400',
  brief_horas_semana: '40',
  brief_tamano_equipo: '4',
  brief_canales: ['Boca a boca o referidos', 'Publicidad pagada', 'Contenido orgánico'],
  brief_quien_responde: 'Alguien de mi equipo',
  brief_tiempo_respuesta: 'Dentro de la hora',
  brief_inversion_ads: '800',
  brief_leads_mes: '70',
  brief_citas_mes: '20',
  brief_asisten_mes: '15',
  brief_clientes_nuevos_mes: '6',
  brief_presupuesto_ads: '800',
  brief_base_clientes: '140',
  brief_crm: 'GoHighLevel',
  brief_agentes_ia: 'Sí, funcionando con clientes',
  brief_meta_bm: 'Sí',
  brief_meta_facturacion: '25000',
  brief_meta_clientes: '9',
  brief_capacidad: '11',
  brief_obstaculo: 'No tenemos tiempo para hacer seguimiento a todos los interesados.',
  brief_autoriza_caso: 'Sí, con mi nombre y mi marca',
  nicho_modo: 'Sí, tengo uno',
  nicho_detalle: 'Estudios contables con más de cinco empleados en el sur del país',
  nicho_descartes: 'Restaurantes',
  mercado_pais: 'Perú',
  mercado_ciudad: 'Arequipa, Cusco',
  oferta_tipo: 'Otro servicio',
  ltv_minimo: '3000',
};

const punto = (r: Respuestas, nombre: string) => {
  const p = evaluarFicha2(r).puntos.find((x) => x.nombre === nombre);
  assert.ok(p, `no existe el punto «${nombre}»`);
  return p;
};

test('los 18 puntos fijos: 5 Foundations, 3 Systems, 3 Grow, 3 Sales, 4 Scale, y sólo usan preguntas del formulario', () => {
  const cuantos = (f: FaseDeLaFicha) => PUNTOS_DE_LA_FICHA.filter((p) => p.fase === f).length;
  assert.equal(PUNTOS_DE_LA_FICHA.length, 18);
  assert.deepEqual([cuantos('Foundations'), cuantos('Systems'), cuantos('Grow'), cuantos('Sales'), cuantos('Scale')], [5, 3, 3, 3, 4]);
  const claves = new Set(todasLasPreguntas().map((p) => p.clave));
  for (const p of PUNTOS_DE_LA_FICHA) for (const c of p.claves) assert.ok(claves.has(c), `«${p.nombre}» usa «${c}», que no es una pregunta`);
  assert.equal(new Set(PUNTOS_DE_LA_FICHA.map((p) => p.nombre)).size, 18, 'hay dos puntos con el mismo nombre');
});

test('el comprador completo tiene los 18 definidos y arranca en Scale', () => {
  const ev = evaluarFicha2(COMPLETO);
  assert.deepEqual(ev.puntos.filter((p) => p.estado !== 'definido').map((p) => p.nombre), []);
  assert.equal(ev.definidos, 18);
  assert.equal(ev.faseSugerida, 'Scale');
});

// Cada punto, cada estado: [punto, cambios sobre el comprador completo, estado esperado]. `undefined` borra la respuesta.
type Cambios = Record<string, string | string[] | undefined>;
const CASOS: [string, Cambios, EstadoDelPunto][] = [
  ['Nicho y segmento', {}, 'definido'],
  ['Nicho y segmento', { nicho_detalle: undefined }, 'parcial'],
  ['Nicho y segmento', { nicho_detalle: 'Lucía Paredes Soto' }, 'parcial'], // el nombre del comprador no es un nicho
  ['Nicho y segmento', { nicho_modo: 'Tengo varias ideas y no sé cuál elegir' }, 'parcial'],
  ['Nicho y segmento', { nicho_modo: 'No tengo nicho todavía', nicho_categorias_interes: ['Educación'] }, 'parcial'],
  ['Nicho y segmento', { nicho_modo: 'No tengo nicho todavía' }, 'pendiente'],
  ['Nicho y segmento', { nicho_modo: undefined }, 'pendiente'],
  ['Cliente ideal (ICP)', {}, 'definido'],
  ['Cliente ideal (ICP)', { nicho_detalle: 'Estudios contables grandes' }, 'parcial'],
  ['Cliente ideal (ICP)', { nicho_detalle: 'Contadores' }, 'pendiente'],
  ['Cliente ideal (ICP)', { nicho_modo: 'Tengo varias ideas y no sé cuál elegir' }, 'pendiente'],
  ['Oferta', {}, 'definido'],
  ['Oferta', { oferta_tipo: 'Un sistema de captación, respuesta y agendamiento con IA con tu marca', brief_que_vendes: undefined, brief_servicios: undefined }, 'definido'],
  ['Oferta', { brief_que_vendes: undefined, brief_servicios: undefined }, 'parcial'], // «Otro servicio» sin describir
  ['Oferta', { oferta_tipo: undefined }, 'parcial'],
  ['Oferta', { oferta_tipo: undefined, brief_que_vendes: undefined, brief_servicios: undefined }, 'pendiente'],
  ['Precio y modelo de cobro', {}, 'definido'],
  ['Precio y modelo de cobro', { brief_ticket_entrada: undefined }, 'parcial'],
  ['Precio y modelo de cobro', { brief_modelo_cobro: undefined }, 'parcial'],
  ['Precio y modelo de cobro', { brief_modelo_cobro: undefined, brief_ticket_entrada: undefined }, 'pendiente'],
  ['Casos de éxito', {}, 'definido'],
  ['Casos de éxito', { brief_autoriza_caso: 'Sí, pero sin nombre ni marca' }, 'parcial'],
  ['Casos de éxito', { brief_autoriza_caso: 'Prefiero decidirlo más adelante' }, 'pendiente'],
  ['Casos de éxito', { brief_autoriza_caso: undefined }, 'pendiente'],
  ['CRM', {}, 'definido'],
  ['CRM', { brief_crm: 'Otro CRM' }, 'parcial'],
  ['CRM', { brief_crm: 'Excel o Google Sheets' }, 'parcial'],
  ['CRM', { brief_crm: 'WhatsApp o libreta' }, 'pendiente'],
  ['CRM', { brief_crm: 'En ningún lado' }, 'pendiente'],
  ['Agentes de IA', {}, 'definido'],
  ['Agentes de IA', { brief_agentes_ia: 'Solo pruebas' }, 'parcial'],
  ['Agentes de IA', { brief_agentes_ia: 'No' }, 'pendiente'],
  ['Atención a leads y clientes', {}, 'definido'],
  ['Atención a leads y clientes', { brief_quien_responde: 'Yo', brief_tiempo_respuesta: 'Menos de 5 minutos' }, 'definido'],
  ['Atención a leads y clientes', { brief_tiempo_respuesta: 'El mismo día' }, 'parcial'],
  ['Atención a leads y clientes', { brief_tiempo_respuesta: undefined }, 'parcial'],
  ['Atención a leads y clientes', { brief_quien_responde: 'Nadie en particular', brief_tiempo_respuesta: undefined }, 'pendiente'],
  ['Canales de adquisición', {}, 'definido'],
  ['Canales de adquisición', { brief_canales: ['Publicidad pagada', 'Boca a boca o referidos'] }, 'parcial'],
  ['Canales de adquisición', { brief_canales: ['Todavía no tengo un sistema'] }, 'pendiente'],
  ['Canales de adquisición', { brief_canales: undefined }, 'pendiente'],
  ['Publicidad pagada', {}, 'definido'],
  ['Publicidad pagada', { brief_presupuesto_ads: '2000' }, 'parcial'], // quiere invertir más de lo que invierte
  ['Publicidad pagada', { brief_meta_bm: 'No sé' }, 'parcial'],
  ['Publicidad pagada', { brief_inversion_ads: '0' }, 'pendiente'],
  ['Publicidad pagada', { brief_inversion_ads: undefined }, 'pendiente'],
  ['Volumen de leads', {}, 'definido'],
  ['Volumen de leads', { brief_leads_mes: '0' }, 'pendiente'],
  ['Volumen de leads', { brief_leads_mes: undefined }, 'pendiente'],
  ['Citas y asistencia', {}, 'definido'],
  ['Citas y asistencia', { brief_asisten_mes: undefined }, 'parcial'],
  ['Citas y asistencia', { brief_asisten_mes: '25' }, 'parcial'], // asisten más de las que agenda
  ['Citas y asistencia', { brief_citas_mes: undefined, brief_asisten_mes: undefined }, 'pendiente'],
  ['Citas y asistencia', { brief_como_compra: 'Directo, sin hablar con nadie (tienda o web)' }, 'pendiente'],
  ['Cierres por mes', {}, 'definido'],
  ['Cierres por mes', { brief_clientes_nuevos_mes: '1' }, 'parcial'],
  ['Cierres por mes', { brief_clientes_nuevos_mes: '70' }, 'parcial'], // cierra tantos como leads recibe
  ['Cierres por mes', { brief_clientes_nuevos_mes: '0' }, 'pendiente'],
  ['Cierres por mes', { brief_clientes_nuevos_mes: undefined }, 'pendiente'],
  ['Ticket y valor por cliente', {}, 'definido'],
  ['Ticket y valor por cliente', { brief_valor_cliente: '500' }, 'parcial'], // vale menos que la primera compra
  ['Ticket y valor por cliente', { brief_ticket_entrada: undefined, brief_valor_cliente: undefined }, 'parcial'], // sólo el LTV del mercado
  ['Ticket y valor por cliente', { brief_ticket_entrada: undefined, brief_valor_cliente: undefined, ltv_minimo: undefined }, 'pendiente'],
  ['Equipo', {}, 'definido'],
  ['Equipo', { brief_tamano_equipo: '0' }, 'pendiente'],
  ['Equipo', { brief_tamano_equipo: undefined }, 'pendiente'],
  ['Clientes y capacidad', {}, 'definido'],
  ['Clientes y capacidad', { brief_meta_clientes: '15' }, 'parcial'], // la meta pasa su capacidad
  ['Clientes y capacidad', { brief_capacidad: undefined }, 'parcial'],
  ['Clientes y capacidad', { brief_base_clientes: undefined }, 'parcial'],
  ['Clientes y capacidad', { brief_capacidad: undefined, brief_base_clientes: undefined }, 'pendiente'],
  ['Obstáculo principal', {}, 'definido'],
  ['Obstáculo principal', { brief_obstaculo: 'Falta de tiempo' }, 'parcial'],
  ['Obstáculo principal', { brief_obstaculo: '1234' }, 'pendiente'], // sin letras no es un obstáculo
  ['Obstáculo principal', { brief_obstaculo: undefined }, 'pendiente'],
  ['Tiempo para el programa', {}, 'definido'],
  ['Tiempo para el programa', { brief_horas_semana: '140' }, 'parcial'],
  ['Tiempo para el programa', { brief_horas_semana: '0' }, 'pendiente'],
  ['Tiempo para el programa', { brief_horas_semana: undefined }, 'pendiente'],
];

const con = (cambios: Cambios): Respuestas => {
  const r: Record<string, unknown> = { ...COMPLETO };
  for (const [k, v] of Object.entries(cambios)) {
    if (v === undefined) delete r[k];
    else r[k] = v;
  }
  return r as Respuestas;
};

test('cada estado de cada punto sale de su regla', () => {
  const malos: string[] = [];
  for (const [nombre, cambios, esperado] of CASOS) {
    const p = punto(con(cambios), nombre);
    if (p.estado !== esperado) malos.push(`${nombre} con ${JSON.stringify(cambios)}: ${p.estado}, se esperaba ${esperado}`);
  }
  assert.deepEqual(malos, []);
  // Y la tabla cubre los tres estados de cada punto (salvo Volumen, Equipo y Tiempo, que no tienen término medio razonable
  // salvo Tiempo con más de 100 horas: ver los casos).
  for (const p of PUNTOS_DE_LA_FICHA) {
    const vistos = new Set(CASOS.filter(([n]) => n === p.nombre).map(([, , e]) => e));
    const sinParcial = ['Agentes de IA', 'Volumen de leads', 'Equipo'].includes(p.nombre) ? [] : ['parcial'];
    for (const e of ['definido', 'pendiente', ...sinParcial]) assert.ok(vistos.has(e as EstadoDelPunto), `«${p.nombre}» no prueba el estado ${e}`);
  }
});

test('la fase sugerida: la primera de Foundations, Grow, Sales y Scale sin el 80 % definido; Systems no decide', () => {
  assert.equal(evaluarFicha2({}).faseSugerida, 'Foundations');
  // Foundations con 4 de 5 está cubierta; con 3 de 5, no.
  assert.equal(evaluarFicha2(con({ brief_autoriza_caso: 'Sí, pero sin nombre ni marca' })).faseSugerida, 'Scale');
  assert.equal(evaluarFicha2(con({ brief_autoriza_caso: undefined, brief_ticket_entrada: undefined })).faseSugerida, 'Foundations');
  // Grow necesita sus 3 de 3.
  assert.equal(evaluarFicha2(con({ brief_canales: ['Publicidad pagada'] })).faseSugerida, 'Grow');
  // Sales.
  assert.equal(evaluarFicha2(con({ brief_clientes_nuevos_mes: '1' })).faseSugerida, 'Sales');
  // Scale: 3 de 4 no alcanza (el 80 % de 4 son 4), pero todo lo demás está cubierto: igual dice Scale.
  assert.equal(evaluarFicha2(con({ brief_tamano_equipo: '0' })).faseSugerida, 'Scale');
  // Systems en cero no la mueve: la instala el programa.
  const sinSistemas = con({ brief_crm: 'En ningún lado', brief_agentes_ia: 'No', brief_quien_responde: 'Nadie en particular', brief_tiempo_respuesta: undefined });
  const ev = evaluarFicha2(sinSistemas);
  assert.equal(ev.puntos.filter((p) => p.fase === 'Systems' && p.estado === 'definido').length, 0);
  assert.equal(ev.faseSugerida, 'Scale');
});

test('el relleno no cuenta: un mismo número en 5 respuestas o el nombre escrito en las preguntas libres', () => {
  const relleno = con({
    brief_leads_mes: '1222',
    brief_clientes_nuevos_mes: '1222',
    brief_tamano_equipo: '1222',
    brief_horas_semana: '1222',
    brief_capacidad: '1222',
    brief_obstaculo: 'Lucía Paredes Soto',
  });
  const ev = evaluarFicha2(relleno);
  assert.deepEqual(ev.numerosDeRelleno, ['1,222']);
  for (const n of ['Volumen de leads', 'Cierres por mes', 'Equipo', 'Tiempo para el programa', 'Obstáculo principal']) {
    assert.equal(ev.puntos.find((p) => p.nombre === n)!.estado, 'pendiente', `«${n}» tomó el relleno como dato`);
  }
  assert.match(ev.puntos.find((p) => p.nombre === 'Volumen de leads')!.detalle ?? '', /Dato dudoso: «1222»/);
  // Los números chicos se repiten de verdad: 3 en cinco respuestas no es relleno.
  const chicos = con({ brief_tamano_equipo: '3', brief_clientes_nuevos_mes: '3', brief_meta_clientes: '3', brief_capacidad: '3', brief_asisten_mes: '3' });
  assert.deepEqual(evaluarFicha2(chicos).numerosDeRelleno, []);
  assert.equal(punto(chicos, 'Equipo').estado, 'definido');
  // Cuatro repeticiones tampoco.
  assert.deepEqual(evaluarFicha2(con({ brief_leads_mes: '45', brief_citas_mes: '45', brief_capacidad: '45', brief_base_clientes: '45' })).numerosDeRelleno, []);
  // El mismo texto en 3 respuestas largas es relleno, aunque no sea el nombre.
  const eco = con({ brief_que_vendes: 'pendiente', brief_obstaculo: 'pendiente', experiencia_previa: 'pendiente' });
  assert.equal(punto(eco, 'Obstáculo principal').estado, 'pendiente');
});

// ── El HTML ──

/** Las reglas del HTML de las fichas (`agentes._reglas_del_html`, migración 118), llevadas a JS. */
function reglasDelHtml(html: string): string[] {
  const err: string[] = [];
  if (Buffer.byteLength(html, 'utf8') > 1048576) err.push('pesa más de 1 MB');
  if (/<\s*(script|iframe|object|embed|form|frame|frameset|base|meta|link|applet|svg|math)([\s>/]|$)/i.test(html)) err.push('etiqueta prohibida');
  if (/<[^>]*[\s/"']on[a-z]+\s*=/i.test(html)) err.push('atributo de evento');
  if (/[\s/"'](href|src|srcset|action|formaction|xlink:href|poster|background)\s*=(?!\s*["']?\s*(https?:\/\/|mailto:|tel:|#))/i.test(html)) err.push('enlace con esquema no permitido');
  return err;
}

const ficha = (r: Respuestas, vendedora = 'Consultora Norte') => fichaDeCliente2PorReglas({ respuestas: r, empresaVendedora: vendedora, fecha: FECHA });

test('la ficha completa: cabecera, cifras, pestañas, su negocio, avance, contacto y las 5 fases', () => {
  const html = ficha(COMPLETO);
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<span class="ini">LP<\/span>/);
  assert.match(html, /<h1>Lucía Paredes Soto<\/h1>/);
  assert.match(html, /<p>Fundador de Estudio Faro<\/p>/);
  assert.match(html, /Arranca en Scale/);
  assert.match(html, /<b>\$12,000<\/b><span>al mes hoy<\/span>/);
  assert.match(html, /<b>\$25,000<\/b><span>meta a 6 meses<\/span>/);
  assert.match(html, /<b>18\/18<\/b><span>puntos definidos<\/span>/);
  for (const f of ['Foundations', 'Systems', 'Grow', 'Sales', 'Scale']) {
    assert.match(html, new RegExp(`href="#fase-${f.toLowerCase()}">${f}<small>`), `falta la pestaña ${f}`);
    assert.match(html, new RegExp(`<section class="caja fase[^"]*" id="fase-${f.toLowerCase()}">`), `falta la caja ${f}`);
  }
  for (const rotulo of ['Le vende a', 'Modelo', 'Promete', 'Ticket', 'Mercado', 'Operando']) assert.match(html, new RegExp(`<li>${rotulo}: `));
  assert.equal((html.match(/<li class="fila"/g) ?? []).length, 18);
  assert.equal((html.match(/data-estado="definido"/g) ?? []).length, 18);
  assert.match(html, /<a href="mailto:lucia@estudiofaro\.test">/);
  assert.match(html, /<a href="tel:\+51900000111">/);
  assert.match(html, /<a href="https:\/\/estudiofaro\.test">/);
  assert.match(html, /18 dic 2026/, 'la fecha no está en la hora de Lima');
  assert.deepEqual(reglasDelHtml(html), []);
});

test('la marca es la de la empresa vendedora, no ARIA', () => {
  const html = ficha(COMPLETO, 'Consultora Norte');
  assert.match(html, /<div class="marca">Consultora Norte<small>/);
  assert.match(html, /<title>Ficha de cliente 2 · Lucía Paredes Soto · Consultora Norte<\/title>/);
  assert.doesNotMatch(html, /ARIA|Accelerator/);
  assert.doesNotMatch(html, /Agentes de IA · /);
  // Una vendedora sin nombre no deja la marca vacía.
  assert.match(ficha(COMPLETO, '   '), /<div class="marca">Tu equipo<small>/);
});

test('todo el texto del comprador (y el nombre de la vendedora) va escapado', () => {
  const malo = con({
    nombre: '<script>alert(1)</script> Ana',
    empresa: 'Ana "y" O\'Neil & Cía',
    brief_que_vendes: '<img src=x onerror=alert(1)> vendemos con src=algo',
    brief_obstaculo: '</li></ul><iframe src="https://malo.test"></iframe> no llegan clientes nuevos',
    nicho_detalle: 'Clínicas <b>dentales</b> con más de dos sedes y anuncios activos',
    sitio_web: 'javascript:alert(1)',
    email: 'no-es-correo" onmouseover="x',
    telefono: '<svg onload=alert(1)>',
  });
  const html = ficha(malo, '<b>Norte</b>');
  assert.doesNotMatch(html, /<script|<img|<iframe|<svg|<b>Norte|<b>dentales/i);
  assert.match(html, /Clínicas &lt;b&gt;dentales&lt;\/b&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; Ana/);
  assert.match(html, /Ana &quot;y&quot; O&#39;Neil &amp; Cía/);
  assert.match(html, /&lt;b&gt;Norte&lt;\/b&gt;/);
  assert.doesNotMatch(html, /href="javascript/i);
  assert.deepEqual(reglasDelHtml(html), []);
});

test('sin respuestas no se rompe: todo sin definir, cifras en raya y arranca en Foundations', () => {
  for (const vacio of [{}, null as unknown as Respuestas, { brief_canales: [], nombre: '   ' }]) {
    const html = fichaDeCliente2PorReglas({ respuestas: vacio, empresaVendedora: 'Consultora Norte', fecha: FECHA });
    assert.match(html, /<b>—<\/b><span>al mes hoy<\/span>/);
    assert.match(html, /<b>—<\/b><span>meta a 6 meses<\/span>/);
    assert.match(html, /<b>0\/18<\/b>/);
    assert.match(html, /Arranca en Foundations/);
    assert.equal((html.match(/data-estado="pendiente"/g) ?? []).length, 18);
    assert.match(html, /<h1>Sin nombre<\/h1>/);
    assert.match(html, /Sin dato en el formulario/);
    assert.deepEqual(reglasDelHtml(html), []);
  }
});

test('la moneda: $ para USD, S/ para PEN, € para EUR y el código para las demás; con separadores de miles', () => {
  assert.equal(dinero(12000, 'USD'), '$12,000');
  assert.equal(dinero(2000, 'PEN'), 'S/ 2,000');
  assert.equal(dinero(1500.5, 'EUR'), '€1,500.5');
  assert.equal(dinero(1234567, 'MXN'), 'MXN 1,234,567');
  assert.equal(dinero(900, ''), '900');
  assert.match(ficha(con({ brief_moneda: 'PEN', brief_facturacion_actual: '2.000' })), /<b>S\/ 2,000<\/b><span>al mes hoy/);
  assert.match(ficha(con({ brief_moneda: 'ARS', brief_facturacion_actual: '1500000' })), /<b>ARS 1,500,000<\/b>/);
  assert.match(ficha(con({ brief_moneda: 'Otra: cop', brief_ticket_entrada: '90000' })), /entrada COP 90,000/);
});

test('el bloque de la IA está preparado, oculto y vacío', () => {
  const html = ficha(COMPLETO);
  const m = /<div class="lectura" id="lectura-del-equipo" data-pendiente="prompt" hidden>([\s\S]*?)<\/div>\n/.exec(html);
  assert.ok(m, 'no está el bloque de la IA, oculto');
  const bloque = m[1]!;
  for (const t of ['Síntesis del cliente', 'Puntos de atención', 'Preguntas para la Kickoff']) assert.ok(bloque.includes(t), `falta «${t}»`);
  assert.match(bloque, /<div class="contenido"><\/div>/);
  assert.match(bloque, /<ul class="aviso"><\/ul>/);
  assert.match(bloque, /<ol class="num"><\/ol>/);
  assert.match(html, /\[hidden\] \{ display: none !important; \}/);
});

test('las respuestas tal cual, plegadas al final, con sus preguntas y sin las ocultas por su condición', () => {
  const html = ficha(con({ brief_servicios: 'Uno\nDos' }));
  const i = html.indexOf('<details class="caja literal"');
  assert.ok(i > html.indexOf('class="playbook"'), 'las respuestas literales no van al final');
  const literal = html.slice(i, html.indexOf('</details>', i));
  assert.match(literal, /<summary>/);
  assert.match(literal, /<dt>Facturación mensual promedio de los últimos 3 meses \(en USD\)<\/dt><dd>12000<\/dd>/);
  assert.match(literal, /<dd>Uno<br>Dos<\/dd>/);
  assert.match(literal, /<dd>Boca a boca o referidos, Publicidad pagada, Contenido orgánico<\/dd>/);
  // nicho_candidatos sólo se pregunta con «varias ideas»: con «Sí, tengo uno» no aparece; experiencia_previa, vacía, sí.
  assert.doesNotMatch(literal, /Si tienes varias ideas/);
  assert.match(literal, /Cuál es tu trasfondo profesional[^<]*<\/dt><dd class="falta">Sin respuesta<\/dd>/);
  for (const paso of ['Contacto', 'Tu negocio', 'Números', 'Ventas y metas', 'Tu mercado']) assert.match(literal, new RegExp(`<h3>${paso}</h3>`));
  // Imprimible: el plegado se abre al imprimir.
  assert.match(html, /@media print \{[\s\S]*details::details-content \{ content-visibility: visible/);
});

test('es pura y cabe en el tope aun con todas las respuestas al máximo', () => {
  assert.equal(ficha(COMPLETO), ficha(COMPLETO));
  const largo: Record<string, string | string[]> = {};
  for (const p of todasLasPreguntas()) {
    largo[p.clave] = p.tipo === 'multiple' ? [...(p.opciones ?? [])] : p.tipo === 'numero' ? '123456' : p.opciones ? p.opciones[0]! : '<&>"\''.repeat(800);
  }
  const html = ficha(largo);
  assert.ok(Buffer.byteLength(html, 'utf8') < 1048576, `pesa ${Buffer.byteLength(html, 'utf8')} bytes`);
  assert.deepEqual(reglasDelHtml(html), []);
});
