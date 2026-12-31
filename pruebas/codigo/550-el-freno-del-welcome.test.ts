// El panel cerrado hasta terminar el Welcome, en el código (rediseño, V3, 159, 2026-12-31). Tipo: Código. Lo que responde, en la 544.
//
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que `/mcp` y `/welcome` se manden a la persona una a la otra sin fin;
//   · que la lista de lo permitido nombre una ruta que ya no existe, o sume una del panel;
//   · que el freno quede después de las operaciones abiertas a cualquier sesión.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { RUTAS_CON_EL_WELCOME_PENDIENTE } from '../../lib/autorizacion/estados.ts';

const leer = (r: string): string => sinComentarios(readFileSync(join(RAIZ, r), 'utf8').replace(/\r\n/g, '\n'));

test('cada ruta permitida existe con ese método, y todas son de la propia sesión', () => {
  assert.ok(RUTAS_CON_EL_WELCOME_PENDIENTE.length > 0);
  for (const ruta of RUTAS_CON_EL_WELCOME_PENDIENTE) {
    const [metodo, camino] = ruta.split(' ') as [string, string];
    const archivo = join(RAIZ, 'app', camino, 'route.ts');
    assert.ok(existsSync(archivo), `${ruta}: no existe`);
    assert.match(readFileSync(archivo, 'utf8'), new RegExp(`export async function ${metodo}\\(`), ruta);
    assert.match(camino, /^\/api\/auth\//, `${ruta} no es de la sesión`);
  }
  // Enfocar a un cliente deja a la empresa sin su propio Welcome: sería perder la salida.
  assert.ok(!(RUTAS_CON_EL_WELCOME_PENDIENTE as readonly string[]).includes('PATCH /api/auth/cliente'));
});

test('el freno va antes de las operaciones abiertas a cualquier sesión', () => {
  const portero = leer('lib/autorizacion/portero.ts');
  const exigir = portero.slice(portero.indexOf('export async function exigir('));
  const freno = exigir.indexOf("return rechazo('welcome_pendiente');");
  assert.ok(freno > 0 && freno < exigir.indexOf('if (capacidadesRequeridas === NINGUNA) return contexto;'));
  assert.ok(freno > exigir.indexOf('if (contexto.cuentas.limitado) {'), 'taparía por qué se rechaza a un cliente final');
});

test('las dos páginas no se mandan una a la otra', () => {
  const guardia = leer('app/guardia.tsx');
  assert.match(guardia, /r\.datos\.welcomePendiente === true && window\.location\.pathname !== '\/welcome'\) \{\s*window\.location\.replace\('\/welcome'\);\s*return;/);
  assert.match(leer('components/welcome/Welcome.jsx'), /const sinWelcome = Boolean\(sesion\) && !pendiente &&/, 'Welcome volvería a mandarlo al panel');
});

test('al enviarlo se le ofrece abrir su panel, con una carga completa', () => {
  assert.match(leer('components/onboarding/FormularioDeOnboarding.jsx'), /\{abrePanel \? \([\s\S]*?<a className="fd-btn" href="\/mcp">/);
});

test('la activación nueva nace cerrada, y sumar una compra respeta cómo estaba', () => {
  const activar = leer('lib/welcome/activar.ts');
  assert.equal(activar.match(/panel_cerrado: true/g)?.length, 1);
  assert.match(activar, /await vincularLaEmpresa\(db, suyo\.orgId, d, true\)/);
  assert.equal(activar.match(/sesion\.welcomePendiente/g)?.length, 2);
});
