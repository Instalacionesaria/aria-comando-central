// El avance de cada cliente (rediseño, V9, 2026-12-31): qué tiene listo quien compró. Cinco pasos: su Welcome, su Research, su
// Estrategia, su embudo y sus anuncios.
//
// Lo que los agentes hacen PARA un comprador se guarda en la cuenta de quien le vendió, con él como lead. Por eso se pregunta
// por la empresa vendedora y los contactos, y no por la cuenta del cliente.
//
//   · «Listo» es que ese agente entregó algo hecho para él: lo de research.ariaia.com va en la misma columna con otro sujeto, y
//     ese lead no compró nada (el mismo criterio de `encadenar`, `lib/mcp/pedidos.ts`);
//   · «Trabajando» vence: una corrida cortada queda abierta para siempre (`minutosDe`, `embudo.ts`).
//
// **Quien la llama ya comprobó que la sesión puede ver a esa empresa**: abre su ámbito entero, y nunca devuelve un documento.

import { sql } from 'kysely';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { minutosDe } from './embudo.ts';

export type ClaveDePaso = 'welcome' | 'research' | 'estrategia' | 'embudo' | 'anuncios';
export type EstadoDePaso = 'falta' | 'trabajando' | 'fallo' | 'listo';
export interface PasoDelCliente {
  clave: ClaveDePaso;
  estado: EstadoDePaso;
}

const PASOS: readonly { clave: Exclude<ClaveDePaso, 'welcome'>; agente: string; columna: string }[] = [
  { clave: 'research', agente: 'research', columna: 'research_market_research' },
  { clave: 'estrategia', agente: 'estratega', columna: 'estratega_oferta' },
  { clave: 'embudo', agente: 'funnel_builder', columna: 'funnel_builder_embudo' },
  { clave: 'anuncios', agente: 'copywriter', columna: 'copywriter_guion_y_anuncios' },
];

export async function avanceDeLosCompradores(orgVendedora: string, contactoIds: readonly string[]): Promise<Map<string, PasoDelCliente[]>> {
  if (contactoIds.length === 0) return new Map();
  const pasos = JSON.stringify(PASOS.map((p) => ({ ...p, minutos: minutosDe(p.agente) })));
  return conOrganizacion({ orgId: orgVendedora, todaLaOrganizacion: true, cuentas: '*' }, async () => {
    const ids = sql`unnest(cast(${[...contactoIds]} as uuid[])) as k(id)`;
    const { rows: welcomes } = await sql<{ id: string; enviado: boolean | null }>`
      select k.id, o.enviado_el is not null as enviado from ${ids} join negocio.onboardings o on o.contacto_id = k.id`.execute(datos());
    const { rows } = await sql<{ id: string; clave: ClaveDePaso; estado: EstadoDePaso }>`
      select k.id, p.clave,
             case when v.id is not null or u.estado = 'lista' then 'listo'
                  when u.estado = 'abierta' and u.abierta_el > now() - make_interval(mins => p.minutos) then 'trabajando'
                  when u.estado is not null then 'fallo'
                  else 'falta' end as estado
        from ${ids}
       cross join jsonb_to_recordset(${pasos}::jsonb) as p(clave text, agente text, columna text, minutos int)
        left join negocio.respuestas_de_los_agentes r on r.contacto_id = k.id
        left join negocio.corridas_de_agente v
               on v.org_id = r.org_id and v.id = (r.procedencia -> p.columna ->> 'corrida_id')::uuid and v.sujeto_clave = 'contacto:' || k.id
        left join lateral (
          select x.estado, x.abierta_el from negocio.corridas_de_agente x
           where x.contacto_id = k.id and x.agente = p.agente and x.sujeto_clave = 'contacto:' || k.id
           order by x.abierta_el desc, x.id limit 1) u on true`.execute(datos());
    const delWelcome = new Map(welcomes.map((w) => [w.id, w.enviado ? 'listo' : 'trabajando'] as const));
    return new Map(
      contactoIds.map((id) => [
        id,
        [
          { clave: 'welcome', estado: delWelcome.get(id) ?? 'falta' },
          ...PASOS.map(({ clave }) => ({ clave, estado: rows.find((f) => f.id === id && f.clave === clave)?.estado ?? 'falta' })),
        ] as PasoDelCliente[],
      ]),
    );
  });
}
