// Lo que el panel de ARIA necesita además de los documentos (Paso 2): los agentes a los que se les puede subir algo.
//
// Son los del catálogo vigentes que guardan algo en la base (los mismos del panel del cliente), más el adaptador del
// Paso 3, cuyo único documento es la guía de la entrevista. Recibe la `Trx` de identidad.

import { sql } from 'kysely';
import type { Trx } from '../datos/capa.ts';

export interface AgenteConDocumentos {
  clave: string;
  nombre: string;
}

export async function agentesConDocumentos(db: Trx): Promise<AgenteConDocumentos[]> {
  const { rows } = await sql<AgenteConDocumentos>`
    select a.clave, a.nombre
      from catalogo.agentes a
     where a.vigente
       and exists (select 1 from catalogo.salidas_de_los_agentes s where s.agente = a.clave and s.vigente)
     order by a.orden, a.clave`.execute(db);
  return [...rows, { clave: 'adaptador', nombre: 'Adaptador (la guía de la entrevista)' }];
}
