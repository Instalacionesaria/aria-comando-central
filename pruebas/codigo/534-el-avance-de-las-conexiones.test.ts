// EL AVANCE DE «CONEXIONES E INTEGRACIONES». Tipo: Código.
//
// Qué defiende (2026-12-23): los pasos listos se cierran y la cabecera dice cuántos hay. Un «listo» de más esconde lo que
// falta conectar; uno de menos manda a repetir lo hecho.
//   · nada se afirma hasta haber leído todo — mutación: calcular con lo que haya;
//   · un paso con varias cuentas está listo sólo si lo están TODAS — mutación: `some`;
//   · conectada pide el token Y la subcuenta; un agente con errores ya se identificó: su cascarón está;
//   · lo que no se puede comprobar (el Fathom de ARIA) no cuenta ni a favor ni en contra.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from '../apoyo/fuente.ts';
import { avanceDeConexiones, type LoLeido } from '../../lib/panelMcp/avance.ts';

const agentes = (...estados: string[]) => estados.map((estado) => ({ estado }));
const PAGINA = { enlace: 'https://a.test/', conCalendario: true, calendario: 'https://c.test/' };
const COMPLETO: Required<LoLeido> = {
  captacion: { paginas: [PAGINA] },
  integracion: { integraciones: [{ estado: 'activa', subcuenta: 'loc' }], fathom: { estado: 'activa' }, fathomDeClientes: [] },
  conexiones: [{ estado: 'viva' }, { estado: 'cortada' }],
  agentes: agentes('activo', 'activo'),
};
const listos = (l: LoLeido) => Object.fromEntries(avanceDeConexiones(l)!.map((p) => [p.clave, p.listo]));

test('todo conectado: los cinco pasos listos; y sin haber leído todo, no dice nada', () => {
  assert.ok(avanceDeConexiones(COMPLETO)!.every((p) => p.listo === true));
  assert.equal(avanceDeConexiones(COMPLETO)!.length, 5);
  for (const falta of Object.keys(COMPLETO)) assert.equal(avanceDeConexiones({ ...COMPLETO, [falta]: undefined }), null, falta);
});

test('con varias cuentas, listo es todas; y conectada pide también la subcuenta', () => {
  assert.equal(listos({ ...COMPLETO, captacion: { paginas: [PAGINA, { ...PAGINA, enlace: null }] } }).pagina, false);
  const conDos = (b: { estado: string; subcuenta: string | null }) =>
    listos({ ...COMPLETO, integracion: { ...COMPLETO.integracion, integraciones: [{ estado: 'activa', subcuenta: 'loc' }, b] } }).integracion;
  assert.equal(conDos({ estado: 'ausente', subcuenta: 'loc2' }), false);
  assert.equal(conDos({ estado: 'activa', subcuenta: null }), false);
  assert.equal(listos({ ...COMPLETO, captacion: { paginas: [] } }).pagina, false);
});

test('la página y el calendario van al final, y falta el que falta; un cliente final no lleva calendario', () => {
  assert.equal(avanceDeConexiones(COMPLETO)!.at(-1)!.clave, 'pagina');
  const con = (p: object) => avanceDeConexiones({ ...COMPLETO, captacion: { paginas: [{ ...PAGINA, ...p }] } })!.at(-1)!;
  assert.deepEqual([con({}).listo, con({ calendario: null }).listo, con({ calendario: null }).texto], [true, false, 'Falta el calendario']);
  assert.equal(con({ enlace: null, calendario: null }).texto, 'Falta la página');
  assert.equal(con({ conCalendario: false, calendario: null }).listo, true);
  // El orden de la pantalla es el mismo: el número de cada paso sale de `TITULOS`.
  const titulos = /const TITULOS = \{([^]*?)\n\};/.exec(readFileSync(join(RAIZ, 'components/mcp/PasosDeConexion.jsx'), 'utf8'))![1]!;
  assert.deepEqual([...titulos.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]), avanceDeConexiones(COMPLETO)!.map((p) => p.clave));
});

test('un agente con errores ya tiene su cascarón; sólo una conexión viva cuenta', () => {
  const l = listos({ ...COMPLETO, agentes: agentes('activo', 'con_errores') });
  assert.equal(l.cascaron, true);
  assert.equal(listos({ ...COMPLETO, agentes: agentes('activo', 'sin_actividad') }).cascaron, false);
  const cortada = listos({ ...COMPLETO, conexiones: [{ estado: 'cortada' }] });
  assert.equal(cortada.mcp, false);
});

test('el Fathom: el de la empresa o el del cliente; el de ARIA no se puede comprobar y no cuenta', () => {
  const con = (fathom: { estado: string } | null, fathomDeClientes: { estado: string }[]) =>
    listos({ ...COMPLETO, integracion: { ...COMPLETO.integracion, fathom, fathomDeClientes } }).herramientas;
  assert.equal(con({ estado: 'ausente' }, []), false);
  assert.equal(con(null, [{ estado: 'activa' }]), true);
  assert.equal(con(null, [{ estado: 'activa' }, { estado: 'ausente' }]), false);
  assert.equal(con(null, []), null);
});

test('la dirección del Fathom va con la clave tapada, y «Copiar» copia la entera', () => {
  const f = readFileSync(join(RAIZ, 'components/mcp/FathomDeLaEmpresa.jsx'), 'utf8');
  assert.match(f, /value=\{destapada \? fathom\.direccion : fathom\.direccion\.replace\(\/\(clave=\)\.\*\$\/, '\$1••••••••'\)\}/);
  assert.match(f, /clipboard\.writeText\(fathom\.direccion\)/);
});

test('desconectar pide una casilla además del clic, y va dentro de la integración de su cuenta', () => {
  const f = readFileSync(join(RAIZ, 'components/mcp/Conexiones.jsx'), 'utf8');
  assert.match(f, /disabled=\{!entendido \|\| ocupado\} onClick=\{\(\) => void desconectar\(\)\}/);
  assert.equal((f.match(/metodo: 'DELETE'/g) ?? []).length, 1, 'hay otro camino para desconectar');
  assert.match(readFileSync(join(RAIZ, 'components/mcp/Integracion.jsx'), 'utf8'), /c\.cuentaId === i\.cuentaId/);
});
