// Los agentes que muestra el panel de ARIA MCP (F0, 2026-12-01).
//
// Son los managed agents de GoHighLevel que guardan algo en la base: los del catálogo (`catalogo.agentes`) vigentes y
// con una salida en `catalogo.salidas_de_los_agentes`. El Funnel Builder no tiene salida todavía y no aparece.
//
// El panel no muestra sus instrucciones ni sus corridas: sólo el nombre y si están listos. En F0 ninguno lo está,
// porque el servidor MCP todavía no existe (Paso 1): el estado es «falta conectar» para todos.

import { sql } from 'kysely';
import { datos } from '../datos/contexto.ts';

export type EstadoDelAgente = 'falta_conectar';

export interface AgenteDelPanel {
  clave: string;
  nombre: string;
  estado: EstadoDelAgente;
}

/** Los agentes del catálogo que guardan algo en la base, en el orden del flujo. Dentro de `conOrganizacion`. */
export async function agentesDelPanel(): Promise<AgenteDelPanel[]> {
  const { rows } = await sql<{ clave: string; nombre: string }>`
    select a.clave, a.nombre
      from catalogo.agentes a
     where a.vigente
       and exists (select 1 from catalogo.salidas_de_los_agentes s where s.agente = a.clave and s.vigente)
     order by a.orden, a.clave`.execute(datos());
  return rows.map((f) => ({ clave: f.clave, nombre: f.nombre, estado: 'falta_conectar' }));
}
