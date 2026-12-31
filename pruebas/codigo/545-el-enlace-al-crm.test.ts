// «Ir a mi CRM» y «Academia» (rediseño, 2026-12-30). Tipo: Código.
//
// QUÉ PUEDE FALLAR EN SILENCIO: que abra la subcuenta de otro cliente, que un id raro arme una dirección ajena, o que al
// cliente final de una empresa se le muestre la Academia de ARIA.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { crmDelPanel } from '../../lib/panelMcp/enlaceDelCrm.ts';

const c = (subcuenta: string | null, esPorOmision = false) => ({ subcuenta, esPorOmision });

test('abre la cuenta propia; en el panel de un cliente, la suya', () => {
  assert.deepEqual(crmDelPanel([c('cliente0001'), c('empresa0001', true)]), { tipo: 'abrir', href: 'https://app.gohighlevel.com/v2/location/empresa0001/dashboard' });
  assert.deepEqual(crmDelPanel([c('cliente0001')]), { tipo: 'abrir', href: 'https://app.gohighlevel.com/v2/location/cliente0001/dashboard' });
});

test('sin subcuenta, o con varias y ninguna propia, manda a conectar y no adivina', () => {
  for (const lista of [[], [c(null, true)], [c(null, true), c('cliente0001')], [c('cliente0001'), c('cliente0002')]]) assert.deepEqual(crmDelPanel(lista), { tipo: 'conectar' });
});

test('un id que no tiene la forma de GoHighLevel no arma una dirección', () => {
  for (const malo of ['../../otra', 'abc?x=1', 'a b c d e f g h', 'corto', 'x'.repeat(41), 'cuenta0001/../y']) assert.deepEqual(crmDelPanel([c(malo, true)]), { tipo: 'conectar' }, malo);
});

test('la Academia no se le ofrece al cliente final ni a quien entró a él, y si la lectura falla no se dice «Conectar»', () => {
  const f = sinComentarios(readFileSync(join(RAIZ, 'components/mcp/usarEnlaces.js'), 'utf8'));
  assert.match(f, /return Boolean\(sesion\?\.cuentas\) && !esElPanelDeUnCliente\(sesion\.cuentas\);/);
  assert.match(f, /if \(veLaAcademia\(sesion\)\) lista\.push/);
  assert.match(f, /r\.tipo === 'datos'\) setCrm/);
  assert.match(f, /crm\?\.tipo === 'conectar'/);
  for (const p of ['components/mcp/Armazon.jsx', 'components/MenuDeUsuario.jsx']) assert.match(readFileSync(join(RAIZ, p), 'utf8'), /afuera \? \{ target: '_blank', rel: 'noopener noreferrer' \} : \{\}/, p);
});
