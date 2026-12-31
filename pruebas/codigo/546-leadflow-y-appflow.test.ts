// «Cómo funciona» de Leadflow y Appflow (rediseño, V11, 2026-12-30). Tipo: Código.
//
// Son flujos del snapshot, no agentes. QUÉ PUEDE FALLAR EN SILENCIO: que se cuele un nombre de ejemplo del diseño, un minuto
// que nadie confirmó, o un «listo» que la plataforma no sabe.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { flujoDe } from '../../lib/panelMcp/flujos.ts';

test('nueve pasos cada uno, sin nombres de ejemplo, minutos, fechas ni enlaces', () => {
  for (const cual of ['leadflow', 'appflow'] as const) {
    for (const deOtro of [true, false]) {
      const f = flujoDe(cual, deOtro);
      assert.equal(f.pasos.length, 9);
      const todo = JSON.stringify(f);
      assert.doesNotMatch(todo, /Rosa|Carlos|Andrea|NovaGrowth|Diagnóstico de/);
      assert.doesNotMatch(todo, /\d|minuto|instalad|https?:|\{tu\}/i);
      if (deOtro) assert.doesNotMatch(todo, /\btu\b/);
    }
  }
});

test('la página no ofrece videos ni abrir GoHighLevel', () => {
  const p = sinComentarios(readFileSync(join(RAIZ, 'components/mcp/ComoFunciona.jsx'), 'utf8'));
  assert.doesNotMatch(p, /Videos|Abrir en|href=/);
});
