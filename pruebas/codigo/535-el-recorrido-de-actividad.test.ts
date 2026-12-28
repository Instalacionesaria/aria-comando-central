// LA FICHA DE CLIENTE 2 ES UNA ESTACIÓN DEL RECORRIDO, SIN SER UN AGENTE. Tipo: Código.
//
// Desde el 2026-12-26 la arma la plataforma y no n8n, y se ve en Actividad entre el Brief y el Research. En el panel de
// un cliente final no va: no tiene compradores. Mutaciones: ponerla al final, o mostrarla siempre.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';
import { FICHA_2, estacionInicial, estacionesDelRecorrido } from '../../lib/panelMcp/recorrido.ts';

const corrida = (agente: string, abiertaEl: string) => ({ agente, abiertaEl });

test('va entre el Brief y el Research, y el cliente final no la tiene', () => {
  assert.deepEqual(
    estacionesDelRecorrido([], true).map((g) => g.agente),
    ['sales_assistant', 'sales_coach', 'brief', FICHA_2, 'research', 'estratega', 'funnel_builder', 'copywriter'],
  );
  assert.deepEqual(
    estacionesDelRecorrido([], false).map((g) => g.agente),
    AGENTES_DEL_CASCARON.map((a) => a.clave),
  );
  assert.ok(!AGENTES_DEL_CASCARON.some((a) => a.clave === FICHA_2), 'no es un agente: no se conecta ni tiene cascarón');
});

test('un agente retirado sigue al final, y cada corrida queda en el suyo', () => {
  const g = estacionesDelRecorrido([corrida('brief', '2026-12-02'), corrida('triage', '2026-12-01'), corrida('brief', '2026-11-30')], true);
  assert.equal(g.at(-1)!.agente, 'triage');
  assert.deepEqual(g.find((x) => x.agente === 'brief')!.corridas.map((c) => c.abiertaEl), ['2026-12-02', '2026-11-30']);
  assert.equal(g.find((x) => x.agente === FICHA_2)!.corridas.length, 0);
});

test('se abre la estación que trabajó último', () => {
  const brief = [corrida('brief', '2026-12-20T10:00:00Z')];
  assert.equal(estacionInicial(brief, [{ enviadoEl: '2026-12-20T11:00:00Z' }]), FICHA_2);
  assert.equal(estacionInicial(brief, [{ enviadoEl: '2026-12-20T09:00:00Z' }]), 'brief');
  assert.equal(estacionInicial(brief, []), 'brief');
  assert.equal(estacionInicial([], []), AGENTES_DEL_CASCARON[0]!.clave);
});

test('el rojo es sólo para un agente desconectado, y la tarjeta no muestra la última corrida', () => {
  const fuente = sinComentarios(readFileSync(join(RAIZ, 'components/mcp/Actividad.jsx'), 'utf8'));
  const situacion = /const SITUACION = \{([^]*?)\n\};/.exec(fuente)![1]!;
  assert.deepEqual([...situacion.matchAll(/(\w+): \{ clase: '(\w+)'/g)].filter((m) => m[2] === 'crit').map((m) => m[1]), ['falta_conectar']);
  const recorrido = fuente.slice(fuente.indexOf('<ol className='), fuente.indexOf('</ol>'));
  assert.match(recorrido, /className=\{situacion \? `con-\$\{situacion\.clase\}`/, 'el punto no sale del estado del agente');
  assert.doesNotMatch(recorrido, /mcp-error|ultima|\.lead/);
});
