// La pantalla de leads (rediseño, V7, 2026-12-31). Tipo: Código.
//
// QUÉ PUEDE FALLAR EN SILENCIO: que vuelva a filtrar en el navegador (con miles de leads mira sólo la primera página), que la
// respuesta de una búsqueda vieja pise a la nueva, o que elegir «Sin clasificar» con «Con cita» puesto muestre una lista vacía.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';

const leer = (r: string): string => sinComentarios(readFileSync(join(RAIZ, r), 'utf8').replace(/\r\n/g, '\n'));
const pantalla = leer('components/mcp/Leads.jsx');

test('filtra el servidor, y lo buscado no va en la dirección', () => {
  assert.match(pantalla, /pedir\('\/api\/panel-mcp\/leads', \{ metodo: 'POST'/);
  assert.doesNotMatch(pantalla, /leads\s*\.filter\(|leads\.sort\(/);
  assert.doesNotMatch(pantalla, /leads\?/);
});

test('una respuesta que llega tarde se descarta', () => {
  assert.match(pantalla, /if \(mio !== turno\.current\) return;/);
});

test('«Mostrar más» es del filtro con que se pidió la lista', () => {
  assert.match(pantalla, /datos\.siguiente && datos\.de === filtro \?/);
});

test('buscar y «Sin clasificar» miran a todos', () => {
  assert.match(pantalla, /cita: texto \? 'todos' : f\.cita/);
  assert.match(pantalla, /e\.target\.value === 'sin_clasificar' \? 'todos' : f\.cita/);
});

test('dice cuando un agente no pudo, y cuando de verdad no hay leads', () => {
  assert.match(pantalla, /\{nombre\}: no pudo/);
  assert.match(pantalla, /datos\.hayLeads \? 'Ningún lead con ese filtro\.' : 'Todavía no llegan leads\.'/);
});

test('un lead por dentro no ofrece volver a intentar', () => {
  assert.doesNotMatch(leer('components/mcp/FichaDelLead.jsx'), /Volver a intentar|Reintentar/);
});
