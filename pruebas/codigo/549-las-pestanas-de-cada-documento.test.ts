// El reparto de cada documento en pestañas, y lo que el cliente no ve (rediseño, V4, 2026-12-31). Tipo: Código.
//
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que lo interno del Research (el prediagnóstico para el coach) le llegue al cliente — mutación: vaciar INTERNAS y mover
//     «conclusiones» a una pestaña;
//   · que una sección nueva de una plantilla no salga en ningún lado y nadie se entere — mutación: sacar una del reparto;
//   · que queden llamadas a una fuente que ya no está, o la clave de una evidencia.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from '../apoyo/fuente.ts';
import { AGENTES_CON_PESTANAS, COLUMNA_DE, cabezaDe, conPestanas, documentoDe, pestanasDe, seccionesRepartidas, type AgenteConPestanas } from '../../lib/panelMcp/pestanas.ts';

const migracion = (n: string): string => readFileSync(join(RAIZ, 'db/migraciones', readdirSync(join(RAIZ, 'db/migraciones')).find((f) => f.startsWith(n))!), 'utf8');
const s = (id: string, html = `<p>texto de ${id}</p>`) => ({ id, html });

test('cada sección de cada plantilla está en una pestaña o es interna', () => {
  for (const [agente, n] of [['research', '125'], ['estratega', '126'], ['funnel_builder', '155']] as const) {
    const sql = migracion(n);
    const suyas = [...sql.slice(sql.indexOf(COLUMNA_DE[agente])).matchAll(/\{\{seccion:([a-z0-9_]+)\}\}/g)].map((m) => m[1]!);
    assert.ok(suyas.length >= 6, `${agente}: no encontré su plantilla`);
    assert.deepEqual([...new Set(suyas)].sort(), [...seccionesRepartidas(agente)].sort(), agente);
  }
});

test('las pestañas son las del diseño', () => {
  const nombres = (a: AgenteConPestanas, ids: string[]) => pestanasDe(a, ids.map((i) => s(i))).map((p) => p.nombre);
  assert.deepEqual(nombres('research', seccionesRepartidas('research')), ['Tu nicho', 'Competidores']);
  assert.deepEqual(nombres('estratega', seccionesRepartidas('estratega')), ['Cliente ideal', 'Oferta', 'Mecanismo', 'Camino']);
  assert.deepEqual(nombres('funnel_builder', seccionesRepartidas('funnel_builder')), ['Prompt de la landing', 'Voz y chat', 'Formulario e instalación']);
  assert.deepEqual(nombres('copywriter', ['guion_vsl', 'anuncios_1']), ['VSL', 'Anuncios']);
  assert.deepEqual(nombres('copywriter', ['guion_vsl']), ['VSL'], 'una pestaña vacía no se dibuja');
});

test('lo interno del Research no sale, salvo para quien vendió', () => {
  const secciones = [...seccionesRepartidas('research').map((i) => s(i)), s('conclusiones', '<p>PREDIAGNÓSTICO</p>'), s('fuentes', '<p>Apify run 77</p>')];
  assert.doesNotMatch(JSON.stringify(pestanasDe('research', secciones)), /PREDIAGNÓSTICO|Apify|onclusiones|Interno/);
  const suya = pestanasDe('research', secciones, { conInternas: true }).at(-1)!;
  assert.equal(suya.nombre, 'Interno');
  assert.match(suya.cuerpo, /PREDIAGNÓSTICO[\s\S]*Apify run 77/);
  for (const a of AGENTES_CON_PESTANAS.filter((x) => x !== 'research')) assert.ok(!pestanasDe(a, [s('resumen'), s('guion_vsl'), s('inicio')], { conInternas: true }).some((p) => p.clave === 'interno'), a);
});

test('una sección que nadie repartió no se muestra', () => {
  assert.doesNotMatch(JSON.stringify(pestanasDe('estratega', [s('inicio'), s('nota_para_el_coach', '<p>SECRETO</p>')], { conInternas: true })), /SECRETO/);
});

test('no quedan llamadas a una fuente ni la clave de una evidencia, y los enlaces de verdad sí', () => {
  const html =
    '<p>Nadie contestó <a class="ref" href="#f4">F4</a> <span class="ref">F12</span>.</p><p><a href="#dolores">ver dolores</a></p>' +
    '<cite>Reseñas de Google Maps · publica:3f2a9c1e-0000-4000-8000-000000000001</cite><a href="https://ejemplo.test/x">la reseña</a>';
  const { cuerpo } = pestanasDe('research', [s('dolores', html)])[0]!;
  assert.doesNotMatch(cuerpo, /F4|F12|publica:|href="#/);
  assert.match(cuerpo, /Nadie contestó\.<\/p>/, 'quedó el hueco de la cita');
  assert.match(cuerpo, /ver dolores/);
  assert.match(cuerpo, /<cite>Reseñas de Google Maps<\/cite>/);
  assert.match(cuerpo, /href="https:\/\/ejemplo\.test\/x"/);
});

test('las rondas de anuncios salen todas, la última primero, y la landing partida queda junta', () => {
  const anuncios = pestanasDe('copywriter', [s('anuncios_1'), s('guion_vsl'), s('anuncios_10'), s('anuncios_2')]).find((p) => p.clave === 'anuncios')!.cuerpo;
  assert.deepEqual([...anuncios.matchAll(/Ronda (\d+)/g)].map((m) => m[1]), ['10', '2', '1']);
  const landing = pestanasDe('funnel_builder', [s('landing_2'), s('landing')])[0]!.cuerpo;
  assert.ok(landing.indexOf('texto de landing<') < landing.indexOf('texto de landing_2<'));
});

test('el documento conserva su estilo, sigue al modo del panel y abre las fuentes afuera', () => {
  const guardado = '<!DOCTYPE html>\n<html lang="es"><head><title>X</title><style>.a{b:c}@media (prefers-color-scheme:dark){:root{d:e}}</style></head><body>\n<main>EL RESTO</main></body></html>';
  const cabeza = cabezaDe(guardado);
  assert.doesNotMatch(cabeza, /EL RESTO/);
  const claro = documentoDe(cabeza, ['<p>uno</p>', '<p>dos</p>']);
  assert.match(claro, /<style>\.a\{b:c\}@media not all\{/);
  assert.match(claro, /<base target="_blank">/);
  assert.ok(claro.indexOf('main>section:first-child') > claro.indexOf('.a{b:c}'), 'el ajuste de las pestañas va antes que el estilo guardado');
  assert.match(claro, /<p>uno<\/p>\n<p>dos<\/p>\n<\/body><\/html>$/);
  assert.match(documentoDe(cabeza, [], 'oscuro'), /@media all\{/);
  assert.match(documentoDe(cabezaDe('sin cuerpo'), ['<p>x</p>']), /^<!DOCTYPE html>/);
});

test('sólo cuatro agentes tienen pestañas: lo que quien vende sabe del cliente no es uno', () => {
  for (const otro of ['sales_assistant', 'sales_coach', 'brief', 'triage', 'toString', '']) assert.equal(conPestanas(otro), false, otro);
});
