// Los agentes que muestra el panel de ARIA MCP (F0, Paso 1).
//
// Son los managed agents de GoHighLevel que guardan algo en la base: los del catálogo (`catalogo.agentes`) vigentes y
// con una salida en `catalogo.salidas_de_los_agentes`. El Funnel Builder no tiene salida todavía y no aparece.
//
// El panel no muestra sus instrucciones ni sus corridas: sólo el nombre y su estado, que sale de las conexiones del
// ARIA MCP de las cuentas que ve la persona:
//   · `activo`          en cada subcuenta donde el agente llamó al MCP en los últimos 30 días, su última llamada salió
//                       bien;
//   · `con_errores`     en alguna subcuenta su última llamada falló (p. ej. no hay instrucciones para esa empresa).
//                       Antes de 2026-12-15 esto se mostraba como «activo», porque contaba cualquier llamada sin mirar
//                       si salió bien. Es POR SUBCUENTA: con una sola «última» de toda la empresa, la subcuenta que
//                       dispara más seguido tapaba a la rota, y el chip cambiaba según quién llamó último;
//   · `sin_actividad`   hay una subcuenta conectada, pero el agente no llamó;
//   · `falta_conectar`  ninguna subcuenta con una conexión VIVA. Desde el 2026-12-28 cuenta también la que se cortó (la
//                       persona que la aprobó ya no está o no tiene acceso, la cuenta está pausada) o venció: el MCP
//                       rechaza esas llamadas antes de anotarlas, así que su última anotada era buena y el agente salía
//                       «activo» estando desconectado. Lo decide `conexionesDe`, lo mismo que dice la pestaña Conexiones.
//
// Sólo las llamadas que dicen de qué agente son (`leer_instrucciones`, `leer_skill`, `abrir_corrida`) tienen `agente`:
// la primera de cada corrida es `leer_instrucciones`, así que una corrida que no arranca se ve.
//
// Recibe la `Trx` de identidad: las conexiones y sus llamadas sólo las lee `app_identidad` (el catálogo, también).

import { sql } from 'kysely';
import type { Trx } from '../datos/capa.ts';
import { conexionesDe } from '../mcp/autorizacion.ts';

export type EstadoDelAgente = 'activo' | 'con_errores' | 'sin_actividad' | 'falta_conectar';

export interface AgenteDelPanel {
  clave: string;
  nombre: string;
  estado: EstadoDelAgente;
}

/** Los agentes del catálogo que guardan algo en la base, en el orden del flujo, con su estado en esas cuentas. */
export async function agentesDelPanel(db: Trx, orgId: string, cuentaIds: readonly string[]): Promise<AgenteDelPanel[]> {
  const vivas = (await conexionesDe(db, orgId, cuentaIds)).filter((c) => c.estado === 'viva').map((c) => c.id);
  // `todas_bien`: null si el agente no llamó; si llamó, si la última llamada de CADA subcuenta salió bien.
  const { rows } = await sql<{ clave: string; nombre: string; todas_bien: boolean | null; conectada: boolean }>`
    select a.clave, a.nombre,
           (select bool_and(u.ok)
              from (select distinct on (c.cuenta_id) l.ok
                      from identidad.llamadas_del_mcp l
                      join identidad.conexiones_del_mcp c on c.id = l.conexion_id
                     where c.id = any(${vivas}::uuid[])
                       and l.agente = a.clave and l.ocurrio_el > now() - interval '30 days'
                     order by c.cuenta_id, l.ocurrio_el desc, l.id desc) u) as todas_bien,
           ${vivas.length > 0}::boolean as conectada
      from catalogo.agentes a
     where a.vigente
       and exists (select 1 from catalogo.salidas_de_los_agentes s where s.agente = a.clave and s.vigente)
     order by a.orden, a.clave`.execute(db);
  return rows.map((f) => ({
    clave: f.clave,
    nombre: f.nombre,
    estado: f.todas_bien === true ? 'activo' : f.todas_bien === false ? 'con_errores' : f.conectada ? 'sin_actividad' : 'falta_conectar',
  }));
}
