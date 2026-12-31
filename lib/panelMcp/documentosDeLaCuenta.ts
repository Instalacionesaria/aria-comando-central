// Los documentos hechos PARA la cuenta que se mira (rediseño, V4 y V5, 2026-12-31): su Research, su Estrategia, su embudo y sus
// anuncios.
//
// ═══════════════════════════════════════════════════════════════════════════════
// Los agentes trabajan sobre un comprador en la cuenta de quien le VENDIÓ, con él como lead: ahí están sus documentos. Acá se
// sigue el vínculo de su compra y se le muestran a él, y a ARIA o a la empresa cuando ENTRAN a su cuenta. Sólo lectura.
//
//   · DE QUIÉN son sale SÓLO de la sesión (`destinoDeLosDocumentos`), como su Welcome. La ruta no acepta ningún id, así que no
//     hay cómo pedir los de otro.
//   · EL ÁMBITO QUE SE ABRE ES EL DE LA CUENTA VENDEDORA ENTERA —para quien le compró a ARIA, todos los leads de ARIA—, y la
//     base no lo recorta más. Por eso TODA consulta de este archivo lleva `cuenta_id` y `contacto_id`. Es la única barrera, y
//     la prueba 543 la rompe a propósito.
//   · Sale lo que devuelve `pestanasDe` sin lo interno: nunca el HTML entero, un id de corrida ni el motivo técnico de un fallo.
// ═══════════════════════════════════════════════════════════════════════════════

import { sql } from 'kysely';
import type { Contexto } from '../autorizacion/sesion.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { ambitoDeUnCliente } from '../negocio/ambitoDelCliente.ts';
import type { DestinoDelOnboarding } from '../onboarding/token.ts';
import { vinculoDeLaSesion, welcomeDelClienteQueSeMira } from '../welcome/vinculo.ts';
import { minutosDe } from './embudo.ts';
import { AGENTES_CON_PESTANAS, COLUMNA_DE, cabezaDe, pestanasDe, type AgenteConPestanas, type Pestana, type Seccion } from './pestanas.ts';

export interface EstadoDelDocumento {
  agente: AgenteConPestanas;
  estado: 'sin_empezar' | 'trabajando' | 'fallo' | 'listo';
  hechoEl: Date | null;
  /** Con uno listo, si después se pidió otra versión: la que se muestra sigue siendo la anterior. */
  otraVersion: null | 'trabajando' | 'fallo';
}

export interface DocumentoDeLaCuenta {
  agente: AgenteConPestanas;
  hechoEl: Date;
  /** El `<head>` con su estilo. Con los cuerpos se arma en el navegador (`documentoDe`). */
  cabeza: string;
  /** Vacía si se guardó antes de que se guardaran por secciones: no hay cómo separar lo interno, así que no se muestra. */
  pestanas: Pestana[];
}

/** El lead que es la cuenta que se mira: el propio o, al entrar a un cliente, el de él. `null` si no nació de una compra. */
export async function destinoDeLosDocumentos(contexto: Pick<Contexto, 'orgPropia' | 'orgEfectiva' | 'cuentas'>): Promise<DestinoDelOnboarding | null> {
  return (await vinculoDeLaSesion(contexto)) ?? (await welcomeDelClienteQueSeMira(contexto));
}

/**
 * La corrida de cada agente que vale para ese lead: la vigente de su columna y, si esa columna la ocupa otra cosa (lo de
 * research.ariaia.com va en la misma, con otro sujeto), la última que terminó para él.
 */
const LA_QUE_VALE = (d: DestinoDelOnboarding, agente: ReturnType<typeof sql>, columna: ReturnType<typeof sql>) => sql`(
  select c.id, c.abierta_el, coalesce(c.terminada_el, c.abierta_el) as hecho_el, c.salida
    from negocio.corridas_de_agente c
   where c.cuenta_id = ${d.cuentaId}::uuid and c.contacto_id = ${d.contactoId}::uuid and c.agente = ${agente}
     and c.estado = 'lista' and c.sujeto_clave = 'contacto:' || c.contacto_id
   order by (c.id::text = (select r.procedencia -> ${columna} ->> 'corrida_id' from negocio.respuestas_de_los_agentes r
                            where r.cuenta_id = ${d.cuentaId}::uuid and r.contacto_id = ${d.contactoId}::uuid)) desc nulls last,
            c.abierta_el desc, c.id
   limit 1)`;

export async function estadosDeLosDocumentos(d: DestinoDelOnboarding): Promise<EstadoDelDocumento[]> {
  const agentes = JSON.stringify(AGENTES_CON_PESTANAS.map((agente) => ({ agente, columna: COLUMNA_DE[agente], minutos: minutosDe(agente) })));
  const { rows } = await conOrganizacion(ambitoDeUnCliente(d.orgId, d.cuentaId), () =>
    sql<EstadoDelDocumento>`
      select a.agente, v.hecho_el as "hechoEl",
             case when v.id is not null then 'listo' when u.id is null then 'sin_empezar' when u.sigue then 'trabajando' else 'fallo' end as estado,
             case when v.id is null or u.id is null or u.id = v.id or u.abierta_el < v.abierta_el or u.estado in ('lista', 'cancelada') or u.descartada then null
                  when u.sigue then 'trabajando' else 'fallo' end as "otraVersion"
        from jsonb_to_recordset(${agentes}::jsonb) as a(agente text, columna text, minutos int)
        left join lateral ${LA_QUE_VALE(d, sql`a.agente`, sql`a.columna`)} v on true
        left join lateral (
          select x.id, x.estado, x.abierta_el, x.estado = 'abierta' and x.abierta_el > now() - make_interval(mins => a.minutos) as sigue,
                 -- El pedido que la arrancó se descartó, o ya se pidió otra vez: no hay nada que avisar.
                 exists (select 1 from negocio.pedidos_a_los_agentes q where q.corrida_id = x.id and q.reemplazado_el is not null)
                   and not (x.estado = 'abierta' and x.abierta_el > now() - make_interval(mins => a.minutos)) as descartada
            from negocio.corridas_de_agente x
           where x.cuenta_id = ${d.cuentaId}::uuid and x.contacto_id = ${d.contactoId}::uuid and x.agente = a.agente
             and x.sujeto_clave = 'contacto:' || x.contacto_id
           order by x.abierta_el desc, x.id limit 1) u on true`.execute(datos()),
  );
  return AGENTES_CON_PESTANAS.map((agente) => rows.find((r) => r.agente === agente)!);
}

export async function documentoDeLaCuenta(d: DestinoDelOnboarding, agente: AgenteConPestanas): Promise<DocumentoDeLaCuenta | null> {
  const { rows } = await conOrganizacion(ambitoDeUnCliente(d.orgId, d.cuentaId), () =>
    sql<{ hecho_el: Date; html: string | null; secciones: Seccion[] | null }>`
      select v.hecho_el, v.salida ->> 'html' as html,
             case when jsonb_typeof(v.salida -> 'secciones') = 'array' then v.salida -> 'secciones' end as secciones
        from ${LA_QUE_VALE(d, sql`${agente}::text`, sql`${COLUMNA_DE[agente]}::text`)} v`.execute(datos()),
  );
  const f = rows[0];
  if (!f) return null;
  return { agente, hechoEl: f.hecho_el, cabeza: cabezaDe(f.html ?? ''), pestanas: pestanasDe(agente, f.secciones ?? []) };
}
