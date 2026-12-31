// LA FICHA SE DESCARGA COMO PDF, SIN DARLE PERMISOS. Tipo: Código.
//
// El visor muestra una ficha escrita por un agente. El marco que se VE no comparte el origen; el que se IMPRIME lo
// comparte y no corre scripts. Los dos permisos juntos le darían a un script de la ficha la sesión de quien la mira —
// mutación: `allow-scripts allow-same-origin` en cualquiera de los dos.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from '../apoyo/fuente.ts';
import { PERMISOS_PARA_IMPRIMIR, nombreDelPdf } from '../../lib/panelMcp/imprimirFicha.ts';

// Todos los del panel: un visor nuevo con el marco mal puesto también tiene que caer.
const visor = readdirSync(join(RAIZ, 'components/mcp')).filter((f) => f.endsWith('.jsx')).map((f) => readFileSync(join(RAIZ, 'components/mcp', f), 'utf8')).join('\n');

test('ningún marco de la ficha tiene a la vez scripts y el origen', () => {
  const permisos = PERMISOS_PARA_IMPRIMIR.split(' ');
  assert.ok(permisos.includes('allow-same-origin') && permisos.includes('allow-modals'), 'así no se puede imprimir');
  assert.ok(!permisos.includes('allow-scripts'));
  const marcos = [...visor.matchAll(/sandbox="([^"]*)"/g)].map((m) => m[1]!);
  assert.ok(marcos.length > 0, 'el visor perdió su sandbox');
  for (const m of marcos) assert.ok(!(m.includes('allow-scripts') && m.includes('allow-same-origin')), `permisos juntos: ${m}`);
});

test('el nombre del archivo queda sin caracteres que un archivo no acepta, y nunca vacío', () => {
  assert.equal(nombreDelPdf('Ficha de cliente · Valeria Ríos Paredes'), 'Ficha de cliente · Valeria Ríos Paredes');
  assert.equal(nombreDelPdf('a/b\\c:d*e?"f<g>|h\n'), 'a b c d e f g h');
  assert.equal(nombreDelPdf('///'), 'Ficha');
  assert.ok(nombreDelPdf('x'.repeat(500)).length <= 120);
});
