// «REVISA Y PUBLICA» CON UN DESPLEGABLE POR AGENTE. Tipo: Código.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-15)
//
// En «Instrucciones y skills», el paso 2 mostraba todos los documentos de todos los agentes a la vez, y la lista era
// muy larga (el Estratega solo tiene 7). Ahora cada agente es un desplegable, cerrado al entrar; abierto se ve igual.
//
//   · al entrar, todos cerrados — mutación: arrancar el conjunto con las claves de los agentes;
//   · los documentos sólo se dibujan con el agente abierto — mutación: dibujarlos siempre;
//   · la cabecera es un botón que dice si está abierto y qué abre (`aria-expanded`, `aria-controls`) — mutación:
//     quitar cualquiera de los dos;
//   · la cabecera cerrada avisa los borradores sin publicar y los borrados, que no cuenta como documentos — mutación:
//     quitar el conteo de `hayBorrador` o de `borrado`;
//   · al subir, se abre el agente del documento: si no, la subida queda escondida — mutación: `alSubir={leer}`.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';

const editor = sinComentarios(readFileSync(join(RAIZ, 'components/mcp/EditorDeInstrucciones.jsx'), 'utf8'));
const paso2 = editor.slice(editor.indexOf('titulo="Revisa y publica"'));

test('al entrar, todos los agentes están cerrados', () => {
  assert.ok(editor.includes('useState(() => new Set())'), 'los agentes ya no arrancan cerrados');
});

test('los documentos de un agente sólo se dibujan con el agente abierto', () => {
  const i = paso2.indexOf('{desplegado ? (');
  const j = paso2.indexOf('<Documento');
  assert.ok(i > 0 && j > i, 'los documentos se dibujan sin mirar si el agente está abierto');
});

test('la cabecera del agente es un botón que dice si está abierto y qué abre', () => {
  const clase = paso2.indexOf('className="mcp-cuenta-cabeza mcp-agente-boton"');
  const inicio = paso2.lastIndexOf('<', clase);
  const boton = paso2.slice(inicio, paso2.indexOf('onClick={() => alternarAgente(a.clave)}'));
  assert.ok(clase > 0 && boton.startsWith('<button'), 'la cabecera dejó de ser un botón');
  assert.ok(boton.includes('aria-expanded={desplegado}'), 'falta aria-expanded');
  assert.ok(boton.includes('aria-controls={idDeLaLista}'), 'falta aria-controls');
  assert.ok(paso2.includes('id={idDeLaLista}'), 'la lista no tiene el id que nombra el botón');
});

test('la cabecera cerrada avisa los borradores sin publicar y los borrados', () => {
  assert.ok(paso2.includes('docs.filter((d) => d.hayBorrador).length'), 'la cabecera ya no cuenta los borradores');
  assert.ok(paso2.includes('docs.filter((d) => d.borrado).length'), 'la cabecera ya no separa los borrados');
  assert.ok(paso2.includes('const vigentes = docs.length - borrados'), 'los borrados se cuentan como documentos vigentes');
});

test('al subir, se abre el agente del documento', () => {
  assert.ok(editor.includes('alSubir={alSubir}'), 'la subida ya no abre su agente');
  assert.ok(editor.includes('alSubir(agente);'), 'la subida no dice de qué agente era');
  assert.ok(/const alSubir = useCallback\(\s*\(clave\) => \{\s*setAgentesAbiertos/.test(editor), 'alSubir ya no abre el agente');
  // Medido en el navegador el 2026-12-15: definida antes que `leer`, el panel entero se caía con «Cannot access
  // 'leer' before initialization».
  assert.ok(editor.indexOf('const leer = ') < editor.indexOf('const alSubir = '), 'alSubir usa leer antes de que exista');
});
