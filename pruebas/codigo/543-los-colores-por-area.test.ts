// Los colores de las áreas del panel (rediseño, 2026-12-30). Tipo: Código.
//
// Son relleno de la mascota y nada más: sobre blanco dan menos de 2:1. QUÉ PUEDE FALLAR EN SILENCIO: que alguien los use en un
// texto o un borde, o que un color nuevo deje los ojos sin contraste.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from '../apoyo/fuente.ts';

const sinNotas = (r: string): string => readFileSync(join(RAIZ, r), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const temas = sinNotas('app/temas.css');
const AREAS = ['estrategia', 'sistemas', 'marketing', 'ventas', 'escala'];
const color = (n: string): string => {
  const m = [...temas.matchAll(new RegExp(`--area-${n}:\\s*(#[0-9a-f]{6});`, 'g'))];
  assert.equal(m.length, 1, `--area-${n} tiene que estar una sola vez`);
  return m[0]![1]!;
};
const luz = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test('los ojos se ven sobre el color de cada área', () => {
  for (const a of AREAS) assert.ok((luz(color(a)) + 0.05) / (luz(color('ojos')) + 0.05) >= 4.5, a);
});

test('los colores de área sólo rellenan la mascota', () => {
  const usos = [...sinNotas('app/mcp.css').matchAll(/([\w-]+):\s*var\(--area-(\w+)\)/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(usos.sort(), [...AREAS.map((a) => `background ${a}`), 'fill ojos'].sort());
});
