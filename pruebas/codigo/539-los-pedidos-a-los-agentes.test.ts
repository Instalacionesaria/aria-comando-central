// LO QUE SE COPIA Y LO QUE SE PIDE AL FUNNEL BUILDER Y AL COPYWRITER. Tipo: Código.

import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';
import { HERRAMIENTAS } from '../../lib/mcp/herramientas.ts';
import { escaparLosPre, faltaDelPedido } from '../../lib/mcp/pedidos.ts';
import { AGENTES_CON_PEDIDOS, piezasDe, unirLoQueSeCopia } from '../../lib/panelMcp/embudo.ts';

test('cada uno arranca con su etiqueta, la misma que dice su cascarón, y después del que dice', () => {
  const orden = AGENTES_DEL_CASCARON.map((a) => a.clave);
  for (const [clave, a] of Object.entries(AGENTES_CON_PEDIDOS)) {
    assert.equal(AGENTES_DEL_CASCARON.find((x) => x.clave === clave)?.disparador, `Etiqueta agregada: ${a.etiqueta}`);
    assert.equal(orden[orden.indexOf(clave) - 1], a.anterior);
  }
});

test('ninguna herramienta deja a un agente hacerse un pedido', () => {
  assert.ok(!HERRAMIENTAS.some((h) => /pedid|aprobar/.test(`${h.nombre} ${h.funcion}`)));
});

test('las piezas que se pueden rehacer: las rondas, en orden y sólo las que hay', () => {
  assert.deepEqual(piezasDe('funnel_builder', ['resumen', 'formulario', 'landing', 'landing_2']).map((p) => p.clave), ['formulario', 'landing']);
  assert.deepEqual(piezasDe('copywriter', ['guion_vsl', 'anuncios_1']).map((p) => p.nombre), ['Guion del VSL', 'Anuncios']);
  assert.deepEqual(piezasDe('copywriter', ['anuncios_10', 'anuncios_2', 'guion_vsl']).map((p) => p.clave), ['guion_vsl', 'anuncios_2', 'anuncios_10']);
  assert.deepEqual(piezasDe('research', ['dolores']), []);
});

test('una landing en dos partes se copia de una vez, y lo vacío no tiene botón', () => {
  assert.deepEqual(
    unirLoQueSeCopia([{ nombre: 'Prompt de la landing', texto: '\nuno\n' }, { nombre: 'Otro', texto: '  ' }, { nombre: ' Prompt  de la landing', texto: 'dos' }]),
    [{ nombre: 'Prompt de la landing', texto: 'uno\n\ndos' }],
  );
});

test('dentro de un pre que se copia todo es texto; afuera no se toca nada', () => {
  assert.equal(
    escaparLosPre('<p class="a">x = 1</p><pre class="copiar" data-copiar="A">a &amp; b & c <b x="1"> &#61; 2 = 2</pre><pre>n = <b>1</b></pre>'),
    '<p class="a">x = 1</p><pre class="copiar" data-copiar="A">a &amp; b &amp; c &lt;b x&#61;"1"&gt; &#61; 2 &#61; 2</pre><pre>n = <b>1</b></pre>',
  );
});

test('un «>» en el nombre del anuncio no rompe el bloque, y un texto armado a propósito no lo cuelga', () => {
  const sano = '<pre class="copiar" data-copiar="Anuncio 2 · Citas > seguidores">Titular: hola</pre><p>sigue</p>';
  assert.equal(escaparLosPre(sano), sano);
  assert.equal(escaparLosPre('<pre>x</pre><pre class="copiar" data-copiar="A">a<b>'), '<pre>x</pre><pre class="copiar" data-copiar="A">a<b>', 'sin cierre no se toca');
  for (const malo of ['<pre ', '<pre class="copiar">', '<pre "']) {
    const t = performance.now();
    escaparLosPre(malo.repeat(100_000));
    assert.ok(performance.now() - t < 2_000, `se cuelga con ${malo}`);
  }
});

test('un cambio en la landing vale si cambió cualquiera de sus dos partes', () => {
  const s = (id: string, html: string) => ({ id, html });
  const vigentes = [s('landing', 'a'), s('landing_2', 'b')];
  const p = { agente: 'funnel_builder', pedido: { tipo: 'cambios' as const, secciones: ['landing'] }, vigentes };
  assert.ok(faltaDelPedido({ ...p, quedan: vigentes }));
  assert.equal(faltaDelPedido({ ...p, quedan: [s('landing', 'a'), s('landing_2', 'B')] }), null);
  assert.equal(faltaDelPedido({ ...p, quedan: [s('landing', 'A')] }), null, 'ahora cabe en una');
  assert.equal(faltaDelPedido({ ...p, quedan: [s('landing', 'a')] })?.siempre, true, 'cerró sin mandar nada y perdió la segunda parte');
});
