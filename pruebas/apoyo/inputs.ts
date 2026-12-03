// Desde la 132, la ficha 1 del Sales Assistant pide algo del lead en negocio.inputs_de_los_agentes (un campo del
// formulario, uno del setter o el cuadrante). Las pruebas que sólo necesitan guardar una ficha le dan al lead un input
// fijo con esto (antes, la 127 pedía registrar la cita con `conCita`).

import type { Client } from 'pg';

/** El input de prueba: uno del setter, que no toca el cuadrante ni las clasificaciones. */
export const INPUT_DE_PRUEBA = 'Agencia de marketing (prueba)';

/** Le da al lead de la corrida un input del setter si todavía no tiene fila de inputs. Sólo para el Sales Assistant. */
export async function conInputs(c: Client, corrida: string): Promise<void> {
  await c.query(
    `insert into negocio.inputs_de_los_agentes (org_id, cuenta_id, contacto_id, setter_tipo_de_negocio)
     select k.org_id, k.cuenta_id, k.contacto_id, $2
       from negocio.corridas_de_agente k
      where k.id = $1 and k.agente = 'sales_assistant' and k.contacto_id is not null
     on conflict (org_id, cuenta_id, contacto_id) do nothing`,
    [corrida, INPUT_DE_PRUEBA]);
}
