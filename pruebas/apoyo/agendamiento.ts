// Desde la 127, la ficha 1 del Sales Assistant pide la cita registrada en la misma corrida (agendado o reagendado).
// Las pruebas que sólo necesitan guardar una ficha registran antes una cita fija con esto.

import type { Client } from 'pg';

/** La fecha de la cita de prueba: la misma siempre, así una segunda corrida no la vuelve «reagendado». */
export const FECHA_DE_PRUEBA = '2026-12-10T15:00:00Z';

/** Registra la cita de prueba si la corrida es del Sales Assistant, está abierta, tiene lead y todavía no la tiene. */
export async function conCita(c: Client, corrida: string): Promise<void> {
  await c.query(
    `select agentes.registrar_agendamiento(k.id, 'agendado', $2)
       from negocio.corridas_de_agente k
      where k.id = $1 and k.agente = 'sales_assistant' and k.estado = 'abierta' and k.contacto_id is not null
        and not exists (select 1 from negocio.respuestas_de_los_agentes r
                         where r.org_id = k.org_id and r.cuenta_id = k.cuenta_id and r.contacto_id = k.contacto_id
                           and r.procedencia -> 'sales_assistant_estado_del_agendamiento' ->> 'corrida_id' = k.id::text)`,
    [corrida, FECHA_DE_PRUEBA]);
}
