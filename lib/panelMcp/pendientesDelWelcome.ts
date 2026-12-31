// Quién compró y todavía no llenó su Welcome, y su enlace para volver a mandárselo (rediseño, V10, 2026-12-31).
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUIÉN ES «PENDIENTE»
//
//   · su último Form cliente es de un pago (no una demostración) y quedó la etiqueta `compro`;
//   · o ya activó su acceso y no lo envió, o se lo reabrieron;
//   · y en una empresa que no es ARIA, también quien tiene un Brief terminado: ahí la etiqueta se puede poner a mano en
//     GoHighLevel, sin pasar por el Form cliente. En ARIA no: los compradores de antes del 2026-12-28 usaron otra página y
//     saldrían como pendientes sin serlo.
//
// EL ENLACE ES UNA LLAVE: quien lo abre primero elige la contraseña, y en ARIA hace nacer una empresa. Por eso la lista no lo
// trae: se arma recién al pedirlo, para uno solo, y con ESTA MISMA condición. Sin ella, el de cualquier lead serviría.
// Quien ya activó no recibe una llave nueva sino la dirección de su Welcome.
// ═══════════════════════════════════════════════════════════════════════════════

import { sql } from 'kysely';
import { conIdentidad } from '../datos/capa.ts';
import { datos } from '../datos/contexto.ts';

export type EstadoDelPendiente = 'sin_activar' | 'sin_empezar' | 'en_curso' | 'reabierto';

export interface PendienteDelWelcome {
  contactoId: string;
  cuentaId: string;
  lead: string | null;
  desde: Date;
  estado: EstadoDelPendiente;
}

export const TOPE_DE_PENDIENTES = 200;

/** Los leads de una empresa que ya activaron su acceso: sus clientes o, en ARIA, las empresas que le compraron. */
export async function compradoresActivados(orgId: string): Promise<string[]> {
  return conIdentidad(async (db) => {
    const clientes = await db.selectFrom('compradores').select('contacto_id').where('org_id', '=', orgId).execute();
    const empresas = await db.selectFrom('empresas_compradoras').select('contacto_id').where('org_vendedora_id', '=', orgId).execute();
    return [...new Set([...clientes, ...empresas].map((f) => f.contacto_id))];
  });
}

/**
 * Corre DENTRO del `conOrganizacion` de la ruta. `cuentaId`: la de la empresa, la única que da un Welcome.
 * @param soloEste para comprobar a uno, con la misma condición que la lista.
 */
export async function pendientesDelWelcome(
  p: { cuentaId: string; esAria: boolean; activados: readonly string[] },
  soloEste: string | null = null,
): Promise<PendienteDelWelcome[]> {
  const { rows } = await sql<{ id: string; cuenta_id: string; nombre: string | null; desde: Date; estado: EstadoDelPendiente }>`
    with f as (
      select distinct on (x.contacto_id) x.contacto_id, x.modo, x.compro_el
        from negocio.formularios_de_cliente x where x.cuenta_id = ${p.cuentaId}::uuid
       order by x.contacto_id, x.enviado_el desc),
    b as (
      select x.contacto_id, max(x.abierta_el) as el from negocio.corridas_de_agente x
       where x.cuenta_id = ${p.cuentaId}::uuid and x.agente = 'brief' and x.estado = 'lista' and x.contacto_id is not null
       group by x.contacto_id)
    select k.id, k.cuenta_id, k.nombre, coalesce(f.compro_el, b.el, k.alta_en_el_crm, k.creado_el) as desde,
           case when not a.activo then 'sin_activar'
                when o.contacto_id is null then 'sin_empezar'
                when o.enviado_el is null then 'en_curso'
                else 'reabierto' end as estado
      from negocio.contactos k
      left join f on f.contacto_id = k.id
      left join b on b.contacto_id = k.id
      left join negocio.onboardings o on o.org_id = k.org_id and o.cuenta_id = k.cuenta_id and o.contacto_id = k.id
     cross join lateral (select k.id = any(cast(${[...p.activados]} as uuid[])) as activo) a
     where k.cuenta_id = ${p.cuentaId}::uuid
       and (${soloEste}::uuid is null or k.id = ${soloEste}::uuid)
       and (o.enviado_el is null or (o.en_ghl ->> 'reabierto_el') is not null)
       and coalesce(f.modo, 'original') <> 'test'
       and (f.compro_el is not null or a.activo or (${!p.esAria}::boolean and b.contacto_id is not null))
     order by desde desc, k.id
     limit ${TOPE_DE_PENDIENTES}`.execute(datos());
  return rows.map((r) => ({ contactoId: r.id, cuentaId: r.cuenta_id, lead: r.nombre, desde: r.desde, estado: r.estado }));
}
