// Escala: Clientes y Form de onboarding (rediseño, V9 y V10, 2026-12-31). Tipo: Código.
//
// QUÉ PUEDE FALLAR EN SILENCIO: que el enlace del Welcome —una llave— viaje en una lista o quede en pantalla sin decir qué es, o
// que un estado nuevo del servidor no tenga cómo decirse.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, archivosQueContienen, sinComentarios } from '../apoyo/fuente.ts';

const leer = (r: string): string => sinComentarios(readFileSync(join(RAIZ, r), 'utf8').replace(/\r\n/g, '\n'));

test('el enlace se pide al tocar el botón, y se dice que es una llave', () => {
  const p = leer('components/mcp/PendientesDelWelcome.jsx');
  assert.match(p, /onClick=\{\(\) => void copiar\(p\)\}/);
  assert.match(p, /quien lo abre primero elige la contraseña/);
  assert.match(p, /navigator\.clipboard\.writeText\(r\.datos\.enlace\)/);
  assert.deepEqual(archivosQueContienen(/onboardings\/enlace/, ['components']), ['components/mcp/PendientesDelWelcome.jsx']);
  assert.doesNotMatch(leer('app/api/panel-mcp/onboardings/pendientes/route.ts'), /enlaceDeActivacion|tokenDelOnboarding/);
});

test('cada estado del servidor tiene sus palabras', () => {
  const tipo = (archivo: string, nombre: string) => [...new RegExp(`export type ${nombre} = ([^;]+);`).exec(leer(archivo))![1]!.matchAll(/'(\w+)'/g)].map((m) => m[1]!);
  const pendientes = leer('components/mcp/PendientesDelWelcome.jsx');
  for (const e of tipo('lib/panelMcp/pendientesDelWelcome.ts', 'EstadoDelPendiente')) assert.match(pendientes, new RegExp(`\\n  ${e}: '`), e);
  const clientes = leer('components/mcp/Clientes.jsx');
  for (const e of [...tipo('lib/panelMcp/avanceDelCliente.ts', 'EstadoDePaso'), ...tipo('lib/panelMcp/avanceDelCliente.ts', 'ClaveDePaso')]) assert.match(clientes, new RegExp(`\\b${e}: `), e);
});

test('los que faltan van antes que los enviados, y cada lista tiene su propio aviso', () => {
  const f = leer('components/mcp/FormDeOnboarding.jsx');
  assert.ok(f.indexOf('<PendientesDelWelcome') < f.indexOf('<OnboardingsDeClientes'));
  assert.match(f, /causa=\{causaDeLosPendientes\}/);
  assert.match(f, /leer=\{releerClientes\}/, 'reabrir a alguien no lo suma a los que faltan');
});
