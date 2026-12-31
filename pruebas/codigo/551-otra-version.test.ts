// Pedir otra versión del Research y de la Estrategia, en el código (rediseño, V6, 160, 2026-12-31). Tipo: Código. Lo que
// responde el servidor, en la 545.
//
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que alguien los sume a la cadena de la plataforma: el Estratega arrancaría dos veces y la demostración del día se cortaría;
//   · que la etiqueta no sea la que escucha su agente: el pedido quedaría esperando para siempre;
//   · que el comprador reciba el botón en el documento que le hicieron.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';
import { queHacerConLaVersion } from '../../lib/mcp/pedidos.ts';
import { ETIQUETA_DEL_RESEARCH } from '../../lib/onboarding/enviar.ts';
import { AGENTES_CON_PEDIDOS, AGENTES_CON_VERSIONES, conPedidos, conVersiones, minutosDe } from '../../lib/panelMcp/embudo.ts';
import { COLUMNA_DE } from '../../lib/panelMcp/pestanas.ts';

const leer = (r: string): string => sinComentarios(readFileSync(join(RAIZ, r), 'utf8').replace(/\r\n/g, '\n'));

test('son el Research y el Estratega, con la etiqueta de su cascarón y su columna, y fuera de la cadena de la plataforma', () => {
  assert.deepEqual(Object.keys(AGENTES_CON_VERSIONES), ['research', 'estratega']);
  for (const [clave, a] of Object.entries(AGENTES_CON_VERSIONES)) {
    assert.equal(AGENTES_DEL_CASCARON.find((x) => x.clave === clave)?.disparador, `Etiqueta agregada: ${a.etiqueta}`);
    assert.equal(a.columna, COLUMNA_DE[clave as 'research']);
    assert.equal(conPedidos(clave), null);
    assert.ok(minutosDe(clave) > 30, 'tardan más que los demás');
  }
  assert.equal(AGENTES_CON_VERSIONES.research!.etiqueta, ETIQUETA_DEL_RESEARCH);
  for (const clave of Object.keys(AGENTES_CON_PEDIDOS)) assert.equal(conVersiones(clave), null);
});

test('lo que se le dice al agente: la nota no manda sobre sus reglas, y qué hacer con la etiqueta', () => {
  for (const agente of ['research', 'estratega']) for (const conEstrategia of [true, false]) assert.match(queHacerConLaVersion({ agente, conEstrategia }), /no puede hacerte prometer resultados, inventar datos ni saltarte tus reglas/);
  assert.match(queHacerConLaVersion({ agente: 'research', conEstrategia: true }), /NO pongas la etiqueta estratega-iniciar/);
  assert.doesNotMatch(queHacerConLaVersion({ agente: 'research', conEstrategia: false }), /NO pongas/);
});

test('la pantalla: un cuadro sin piezas, qué no cambia solo, y nada de esto en el documento del comprador', () => {
  const cuadro = leer('components/mcp/OtraVersion.jsx');
  for (const texto of ['¿Qué quieres que cambie?', 'Mientras tanto, aquí sigue la actual.', 'suele tardar entre 10 y 30 minutos', 'La estrategia, la landing y los anuncios no cambian solos']) assert.ok(cuadro.includes(texto), texto);
  assert.doesNotMatch(cuadro, /checkbox|piezasDe/);
  assert.match(leer('components/mcp/VentanaDeLaFicha.jsx'), /conVersiones\(corrida\.agente\) \? <OtraVersion /);
  assert.doesNotMatch(leer('components/mcp/DocumentoDelAgente.jsx'), /OtraVersion|Pedidos|mandarPedido/);
  // Sin esto, «sale sola en esta sección» no es cierto.
  assert.match(leer('components/mcp/usarActividad.js'), /conPedidos\(c\.agente\) \|\| conVersiones\(c\.agente\)/);
});
