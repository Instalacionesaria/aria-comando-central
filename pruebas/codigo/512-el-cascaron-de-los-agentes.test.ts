// EL CASCARÓN DE LOS AGENTES, EN EL PANEL. Tipo: Código.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-15)
//
// En GoHighLevel cada managed agent lleva sólo el cascarón: el texto que le dice que pida sus instrucciones al ARIA MCP
// con su clave. Hasta hoy vivía sólo en `docs/` de una máquina. Ahora sale de `lib/mcp/cascaron.ts` y el panel lo
// muestra en una ventana con un botón para copiarlo, para armar un agente o volver al original si alguien lo editó.
//
//   · cada cascarón lleva SU clave en los tres lugares, y ningún `[clave]` sin cambiar — mutación: `replace` en vez de
//     `replaceAll`;
//   · los demás corchetes (`[n]`, `[el error]`, …) siguen ahí: los llena el agente — mutación: borrar todo `[…]`;
//   · una clave rara no produce un cascarón — mutación: quitar la validación;
//   · el cascarón nombra herramientas y argumentos que el servidor de verdad tiene — mutación: renombrar `version_id` o
//     `leer_skill` en el servidor sin tocar el cascarón;
//   · el panel lo muestra en la sección que ven todos — mutación: sacar `<Cascarones />` de «Conexiones»;
//   · la guía de conexión dice Auto (OAuth pide un client id) y pide encender las herramientas — mutación: volver a
//     «elige el método OAuth».
// La lista de agentes contra el catálogo la defiende `pruebas/base/513`.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { AGENTES_DEL_CASCARON, PLANTILLA_DEL_CASCARON, cascaronDe } from '../../lib/mcp/cascaron.ts';
import { HERRAMIENTAS_DEL_SERVIDOR } from '../../lib/mcp/instrucciones.ts';

const fuente = (ruta: string): string => readFileSync(join(RAIZ, ruta), 'utf8');

test('cada cascarón lleva su clave en los tres lugares y ningún [clave] sin cambiar', () => {
  for (const { clave } of AGENTES_DEL_CASCARON) {
    const texto = cascaronDe(clave);
    assert.ok(!texto.includes('[clave]'), `quedó un [clave] en el de ${clave}`);
    assert.ok(texto.includes(`Tu clave es ${clave}.`), clave);
    assert.equal(texto.split(`{"agente": "${clave}"`).length - 1, 3, `el de ${clave} no pide con su clave las instrucciones, sus partes y las skills`);
  }
});

test('los corchetes que llena el agente siguen en el texto', () => {
  const texto = cascaronDe('brief');
  for (const marca of ['[n]', '[el version_id que te dio la parte 1]', '[el error]', '[nombre de la skill]']) {
    assert.ok(texto.includes(marca), marca);
  }
  // La plantilla y el resultado sólo difieren en la clave.
  assert.equal(texto, PLANTILLA_DEL_CASCARON.split('[clave]').join('brief'));
});

test('una clave que no es de agente no produce cascarón', () => {
  for (const mala of ['', 'Brief', 'brief"}', 'a b', '[clave]', 'brief\n']) {
    assert.throws(() => cascaronDe(mala), /clave de agente no válida/, JSON.stringify(mala));
  }
});

test('las claves son únicas y cada agente dice su nombre, su disparador y sus apps', () => {
  const claves = AGENTES_DEL_CASCARON.map((a) => a.clave);
  assert.equal(new Set(claves).size, claves.length);
  for (const a of AGENTES_DEL_CASCARON) {
    assert.match(a.nombreEnGhl, /^MCP · /, a.clave);
    assert.ok(a.disparador.length > 0, a.clave);
    assert.ok(Array.isArray(a.apps), a.clave);
  }
});

test('el cascarón nombra herramientas y argumentos que el servidor tiene', () => {
  const porNombre = new Map(HERRAMIENTAS_DEL_SERVIDOR.map((h) => [h.nombre, h]));
  const usadas: Record<string, string[]> = { leer_instrucciones: ['agente', 'parte', 'version_id'], leer_skill: ['agente', 'nombre'] };
  for (const [nombre, argumentos] of Object.entries(usadas)) {
    assert.ok(PLANTILLA_DEL_CASCARON.includes(nombre), `el cascarón ya no nombra ${nombre}`);
    const h = porNombre.get(nombre);
    assert.ok(h, `el servidor ya no tiene ${nombre}, y el cascarón la pide`);
    const propiedades = Object.keys((h.esquema as { properties: Record<string, unknown> }).properties);
    for (const arg of argumentos) assert.ok(propiedades.includes(arg), `${nombre} ya no acepta ${arg}, y el cascarón lo manda`);
  }
});

test('el panel muestra los cascarones en «Conexiones», que ven todos, y los abre en una ventana con Copiar', () => {
  const panel = sinComentarios(fuente('components/mcp/PanelMcp.jsx'));
  const conexiones = panel.slice(panel.indexOf('id="mcpSeccion-conexiones"'), panel.indexOf('claves.includes(\'actividad\')'));
  assert.ok(conexiones.includes('<PasosDeConexion sesion={sesion} />'), 'los pasos de conexión salieron de la sección que ven todos');
  const pasos = sinComentarios(fuente('components/mcp/PasosDeConexion.jsx'));
  assert.ok(pasos.includes('<Cascarones />'), 'los cascarones salieron de la sección que ven todos');
  const cascarones = sinComentarios(fuente('components/mcp/Cascarones.jsx'));
  assert.ok(cascarones.includes('<Ventana'), 'el cascarón ya no se abre en una ventana');
  assert.ok(cascarones.includes('navigator.clipboard.writeText(texto)'), 'la ventana ya no copia el cascarón');
  assert.ok(cascarones.includes('cascaronDe(agente.clave)'), 'el texto ya no sale de lib/mcp/cascaron.ts');
});

test('la guía de conexión dice Auto y pide encender las herramientas', () => {
  const guia = sinComentarios(fuente('components/mcp/Conectar.jsx'));
  assert.ok(/deja el método en <b>Auto<\/b>/.test(guia), 'la guía ya no dice el método Auto');
  assert.ok(!/elige el método <b>OAuth<\/b>/.test(guia), 'la guía volvió a pedir OAuth, que pide un client id');
  assert.ok(guia.includes('enciende las herramientas'), 'la guía ya no pide encender las herramientas');
});
