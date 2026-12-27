// El recorrido de «Actividad» (panel de ARIA MCP): las estaciones, en el orden en que trabajan, y cuál se abre al entrar.
//
// Los 5 agentes salen de `AGENTES_DEL_CASCARON`. La ficha de cliente 2 es una estación especial (2026-12-26, pedido del
// usuario): no la escribe un agente sino la plataforma, cuando el comprador envía su Welcome. Va justo antes del
// Research, que es quien la lee.

import { AGENTES_DEL_CASCARON } from '../mcp/cascaron.ts';

export const FICHA_2 = 'ficha_de_cliente_2';

interface ConAgente {
  agente: string;
  abiertaEl: string | Date;
}

export interface Estacion<C> {
  agente: string;
  corridas: C[];
}

/* Los 5 agentes en su orden (aunque no tengan corridas) y, al final, cualquier otro que aparezca. La API ya las trae de
   la más nueva a la más vieja, y ese orden se conserva dentro de cada grupo. */
export function gruposDeCorridas<C extends ConAgente>(corridas: readonly C[]): Estacion<C>[] {
  const grupos = new Map<string, C[]>(AGENTES_DEL_CASCARON.map((a) => [a.clave, []]));
  for (const c of corridas) {
    const suyas = grupos.get(c.agente);
    if (suyas) suyas.push(c);
    else grupos.set(c.agente, [c]);
  }
  return [...grupos].map(([agente, deEse]) => ({ agente, corridas: deEse }));
}

/** Los agentes y, justo antes del Research, la ficha de cliente 2 donde hay compradores que llenan el Welcome. */
export function estacionesDelRecorrido<C extends ConAgente>(corridas: readonly C[], conFicha2: boolean): Estacion<C>[] {
  const grupos = gruposDeCorridas(corridas);
  if (!conFicha2) return grupos;
  const donde = grupos.findIndex((g) => g.agente === 'research');
  const especial: Estacion<C> = { agente: FICHA_2, corridas: [] };
  return donde < 0 ? [...grupos, especial] : [...grupos.slice(0, donde), especial, ...grupos.slice(donde)];
}

/** La que trabajó último, sea un agente o la ficha de cliente 2. Las dos listas vienen de la más nueva a la más vieja. */
export function estacionInicial(corridas: readonly ConAgente[], onboardings: readonly { enviadoEl: string | Date }[]): string {
  const corrida = corridas[0] ?? null;
  const envio = onboardings[0] ?? null;
  if (envio && (!corrida || new Date(envio.enviadoEl) > new Date(corrida.abiertaEl))) return FICHA_2;
  return corrida?.agente ?? AGENTES_DEL_CASCARON[0]!.clave;
}
