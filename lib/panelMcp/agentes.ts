// Los agentes que muestra el panel de ARIA MCP (F0, Paso 1).
//
// Son los managed agents de GoHighLevel que guardan algo en la base: los del catálogo (`catalogo.agentes`) vigentes y
// con una salida en `catalogo.salidas_de_los_agentes`. El Funnel Builder no tiene salida todavía y no aparece.
//
// El panel no muestra sus instrucciones ni sus corridas: sólo el nombre y su estado, que sale de las conexiones del
// ARIA MCP de las cuentas que ve la persona:
//   · `activo`          el agente llamó al MCP en los últimos 30 días;
//   · `sin_actividad`   hay una subcuenta conectada, pero el agente no llamó;
//   · `falta_conectar`  ninguna subcuenta conectada.
//
// Recibe la `Trx` de identidad: las conexiones y sus llamadas sólo las lee `app_identidad` (el catálogo, también).

import { sql } from 'kysely';
import type { Trx } from '../datos/capa.ts';

export type EstadoDelAgente = 'activo' | 'sin_actividad' | 'falta_conectar';

export interface AgenteDelPanel {
  clave: string;
  nombre: string;
  estado: EstadoDelAgente;
}

/** Los agentes del catálogo que guardan algo en la base, en el orden del flujo, con su estado en esas cuentas. */
export async function agentesDelPanel(db: Trx, orgId: string, cuentaIds: readonly string[]): Promise<AgenteDelPanel[]> {
  const cuentas = [...cuentaIds];
  const { rows } = await sql<{ clave: string; nombre: string; activo: boolean; conectada: boolean }>`
    select a.clave, a.nombre,
           exists (select 1 from identidad.llamadas_del_mcp l
                     join identidad.conexiones_del_mcp c on c.id = l.conexion_id
                    where c.org_id = ${orgId}::uuid and c.cuenta_id = any(${cuentas}::uuid[]) and c.revocada_el is null
                      and l.agente = a.clave and l.ocurrio_el > now() - interval '30 days') as activo,
           exists (select 1 from identidad.conexiones_del_mcp c
                    where c.org_id = ${orgId}::uuid and c.cuenta_id = any(${cuentas}::uuid[]) and c.revocada_el is null) as conectada
      from catalogo.agentes a
     where a.vigente
       and exists (select 1 from catalogo.salidas_de_los_agentes s where s.agente = a.clave and s.vigente)
     order by a.orden, a.clave`.execute(db);
  return rows.map((f) => ({
    clave: f.clave,
    nombre: f.nombre,
    estado: f.activo ? 'activo' : f.conectada ? 'sin_actividad' : 'falta_conectar',
  }));
}
