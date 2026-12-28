// EL FRENTE ES ARIA MCP. Tipo: Código.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (F0, 2026-12-01)
//
// Desde F0 el login lleva siempre a `/mcp` y las pantallas viejas quedan apagadas para todos, también por la URL
// directa, sin borrar nada (`lib/autorizacion/frente.ts`). Lo que se rompe en silencio si alguien toca esto:
//
//   · el interruptor se apaga sin querer — mutación: `SOLO_PANEL_MCP = false`;
//   · un camino que sólo empieza igual (`/mcpx`) pasa por el panel — mutación: `startsWith(CAMINO_MCP)` sin la barra;
//   · el proxy deja de mandar las pantallas viejas al panel, o lo hace ANTES de dejar pasar la entrada (y quien está a
//     medio entrar, con la contraseña temporal o el segundo factor, queda encerrado) — mutación: mover o borrar la
//     comprobación;
//   · la entrada vuelve a mandar a `/` — mutación: quitar `destinoTrasEntrar(` de `app/entrar/page.tsx`;
//   · a quien ya tenía pestañas recortadas no se le concede el panel, y entraría a una aplicación sin ninguna
//     pantalla — mutación: que la fase `conceder-mcp` no conceda `mcp`, o que el alta del panel no la pida;
//   · el cliente final pierde el panel — mutación: sacar `mcp` de `SECCIONES_DEL_CLIENTE` o `mcp.usar` de sus
//     capacidades;
//   · el Welcome del comprador (tanda G) deja de ser del panel y el proxy lo manda a `/mcp` — mutación: sacar
//     `CAMINO_WELCOME` de `esDelPanel`; o el comprador pierde su única pantalla — mutación: sacar `welcome` de
//     `SECCIONES_DEL_CLIENTE`, de lo que concede la activación o del `check` de la 146.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import {
  CAMINO_MCP,
  CAMINO_WELCOME,
  SECCION_MCP,
  SOLO_PANEL_MCP,
  destinoTrasEntrar,
  esDelPanel,
  pantallaApagada,
} from '../../lib/autorizacion/frente.ts';
import { SECCIONES } from '../../lib/autorizacion/secciones.ts';
import { CAPACIDADES } from '../../lib/autorizacion/capacidades.ts';
import { CAPACIDADES_DEL_CLIENTE, SECCIONES_DEL_CLIENTE } from '../../lib/autorizacion/cliente.ts';

test('el interruptor está prendido y el panel es /mcp', () => {
  assert.equal(SOLO_PANEL_MCP, true, 'el interruptor de F0 está apagado: la aplicación vieja vuelve a verse');
  assert.equal(CAMINO_MCP, '/mcp');
});

test('el panel es /mcp y lo que cuelga de él, nunca un nombre que sólo empieza igual', () => {
  for (const camino of ['/mcp', '/mcp/', '/mcp/algo', '/conectar/0b1c', '/conectar/no-valido', '/welcome', '/welcome/activar/abc', '/form-cliente']) {
    assert.equal(esDelPanel(camino), true, camino);
  }
  for (const camino of ['/mcpx', '/mcp-viejo', '/conectarx', '/welcomex', '/form-clientes', '/', '/brand', '/meta/retorno', '/ajustes', '/entrar']) {
    assert.equal(esDelPanel(camino), false, camino);
  }
});

test('con el interruptor prendido, toda pantalla que no es el panel está apagada', () => {
  for (const camino of ['/', '/brand', '/meta/retorno', '/ajustes', '/mcpx']) {
    assert.equal(pantallaApagada(camino), true, `${camino} se seguiría viendo`);
  }
  for (const camino of ['/mcp', '/mcp/algo', '/welcome', '/form-cliente']) assert.equal(pantallaApagada(camino), false, camino);
});

test('después de entrar se va al panel, salvo que el destino ya sea el panel', () => {
  assert.equal(destinoTrasEntrar('/'), '/mcp');
  assert.equal(destinoTrasEntrar('/brand'), '/mcp');
  assert.equal(destinoTrasEntrar('/?x=1#y'), '/mcp');
  assert.equal(destinoTrasEntrar('/mcp'), '/mcp');
  assert.equal(destinoTrasEntrar('/mcp/algo?x=1'), '/mcp/algo?x=1');
  // La aprobación de una conexión del ARIA MCP (Paso 1): quien entra en medio del login de GoHighLevel vuelve a ella.
  assert.equal(destinoTrasEntrar('/conectar/0b1c'), '/conectar/0b1c');
  // El Welcome (tanda G): el comprador que entra con `?volver=/welcome` vuelve a él.
  assert.equal(CAMINO_WELCOME, '/welcome');
  assert.equal(destinoTrasEntrar('/welcome'), '/welcome');
});

test('el Welcome es una sección propia, del cliente final, y la activación la concede junto con el panel', () => {
  const seccion = SECCIONES.find((s) => s.clave === 'welcome');
  assert.ok(seccion, 'no hay sección welcome');
  assert.equal(seccion.capacidadRequerida, 'mcp.usar');
  assert.equal(seccion.menu, undefined, 'el Welcome tiene su página y la barra del panel');
  assert.ok(SECCIONES_DEL_CLIENTE.has('welcome'), 'el comprador no tendría ninguna pantalla');
  const activar = sinComentarios(readFileSync(join(RAIZ, 'lib/welcome/activar.ts'), 'utf8'));
  assert.match(activar, /SECCIONES_DEL_COMPRADOR: readonly string\[\] = \['mcp', 'welcome'\];/, 'la activación no concede (sólo) el panel y el Welcome');
  const migracion = readFileSync(join(RAIZ, 'db/migraciones/146_la_pestana_del_welcome.sql'), 'utf8');
  assert.match(migracion, /'mcp',\s*'welcome'\s*\)\);/, 'el check de la base no acepta la pestaña del Welcome');
  // Quien sólo tiene el Welcome y llega a `/mcp` (la entrada lleva ahí) va a su Welcome, con un literal.
  const panel = sinComentarios(readFileSync(join(RAIZ, 'components/mcp/PanelMcp.jsx'), 'utf8'));
  assert.match(panel, /if \(soloWelcome\) window\.location\.replace\('\/welcome'\);/);
});

test('el proxy deja pasar la entrada y las públicas ANTES de mandar las pantallas viejas al panel', () => {
  const fuente = sinComentarios(readFileSync(join(RAIZ, 'proxy.ts'), 'utf8'));
  const publicas = fuente.indexOf('if (esCaminoPublico(pathname)) return NextResponse.next();');
  const entrada = fuente.indexOf('if (enEntrar) return NextResponse.next();');
  const apagada = fuente.indexOf('if (pantallaApagada(pathname))');
  assert.ok(publicas > 0, 'el proxy no deja pasar las páginas públicas');
  assert.ok(entrada > 0, 'el proxy no deja pasar la entrada con cookie');
  assert.ok(apagada > 0, 'el proxy no manda las pantallas viejas al panel');
  assert.ok(publicas < apagada && entrada < apagada, 'el proxy apaga pantallas antes de dejar pasar la entrada o las públicas');
  assert.match(fuente, /destino\.pathname = CAMINO_MCP;/);
});

test('la entrada lleva al panel', () => {
  const fuente = sinComentarios(readFileSync(join(RAIZ, 'app/entrar/page.tsx'), 'utf8'));
  assert.match(fuente, /window\.location\.replace\(destinoTrasEntrar\(volver\)\)/);
});

test('la sección del panel existe, sin menú, y la tiene todo el que entra', () => {
  const seccion = SECCIONES.find((s) => s.clave === SECCION_MCP);
  assert.ok(seccion, 'no hay sección mcp');
  assert.equal(seccion.capacidadRequerida, 'mcp.usar');
  assert.equal(seccion.menu, undefined, 'el panel tiene su barra propia: en el menú viejo pediría una vista en VISTAS');
  assert.ok((CAPACIDADES as readonly string[]).includes('mcp.usar'));
  assert.ok(SECCIONES_DEL_CLIENTE.has(SECCION_MCP), 'el cliente final no tendría ninguna pantalla');
  assert.ok(CAPACIDADES_DEL_CLIENTE.has('mcp.usar'), 'el cliente final no tendría ninguna pantalla');
  const fase = sinComentarios(readFileSync(join(RAIZ, 'db/arranque/012_la_pestana_de_aria_mcp.sql'), 'utf8'));
  assert.match(fase, /insert into identidad\.usuarios_secciones/, 'la fase no concede el panel a quienes ya existían');
  assert.match(fase, /'mcp'/);
  const db = readFileSync(join(RAIZ, 'scripts/db.mjs'), 'utf8');
  assert.match(db, /'conceder-mcp': concederMcp/, 'la fase no está en scripts/db.mjs');
  const alta = sinComentarios(readFileSync(join(RAIZ, 'components/mcp/AltaDePersona.jsx'), 'utf8'));
  assert.match(alta, /cuerpo\.secciones = \['mcp'\]/, 'el alta del cliente final no le concede el panel');
});

test('el catálogo de la base carga mcp.usar y el check de pestañas la acepta', () => {
  const catalogo = readFileSync(join(RAIZ, 'db/arranque/001_catalogo.sql'), 'utf8');
  assert.match(catalogo, /\('mcp\.usar',/);
  const migracion = readFileSync(join(RAIZ, 'db/migraciones/129_la_pestana_de_aria_mcp.sql'), 'utf8');
  assert.match(migracion, /'clientes', 'negocios',\s*'mcp'\s*\)\);/);
});
