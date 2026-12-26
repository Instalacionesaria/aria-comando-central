// EL ENLACE DE ONBOARDING VA EN LA CORRIDA DEL BRIEF. Tipo: Código.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (tanda F del nivel 2, 2026-12-17)
//
// El Brief pone en la ficha de cliente 1 el enlace del onboarding del lead. No lee el expediente, y GHL guarda la lista
// de herramientas al conectar (una herramienta nueva no le llegaría), así que el servidor del MCP suma
// `enlace_de_onboarding` a la respuesta de `abrir_corrida` del Brief (`app/api/mcp/route.ts`):
//   · sólo en `abrir_corrida` y sólo para el agente `brief`: los demás no lo necesitan y no se les arma un token;
//   · con `enlaceDelOnboardingDeLaCorrida`, que arma el del Welcome de ese lead en la plataforma, también para ARIA (536);
//   · de mejor esfuerzo: si falla, la corrida se abre igual (un `try` alrededor).
// La base de punta a punta (pruebas/base/528) comprueba el enlace; ésta, que la ruta lo pone donde debe.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const RAIZ = join(import.meta.dirname, '..', '..');
const ruta = readFileSync(join(RAIZ, 'app/api/mcp/route.ts'), 'utf8');

test('la ruta del MCP suma el enlace sólo en abrir_corrida del Brief, y sin tumbar la corrida', () => {
  const i = ruta.indexOf('enlaceDelOnboardingDeLaCorrida(inquilino');
  assert.ok(i > 0, 'la ruta no arma el enlace de onboarding');
  const antes = ruta.slice(Math.max(0, i - 900), i);
  assert.match(antes, /nombre === 'abrir_corrida' && args\.agente === 'brief'/, 'el enlace no está acotado a abrir_corrida del Brief');
  assert.match(antes, /try \{\s*const enlace = await $/, 'armar el enlace no está dentro de un try: un fallo tumbaría la corrida');
  assert.equal(ruta.split('enlaceDelOnboardingDeLaCorrida(').length - 1, 1, 'el enlace se arma en más de un lugar');
  assert.match(ruta.slice(i, i + 400), /enlace_de_onboarding: enlace/);
});
