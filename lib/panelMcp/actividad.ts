// La actividad de los agentes en el panel de ARIA MCP (tanda E del nivel 2, 2026-12-16): sus corridas, la ficha de cada
// una, y la lista «¿está todo listo?» de cada cuenta.
//
// Decisiones del usuario (2026-12-16): las corridas y las fichas las ven ARIA y la administración de la empresa, no el
// cliente final; la lista revisa los campos y el cuadrante, y el token y el MCP.
//
// Lo de negocio (corridas, contactos, campos) se lee como inquilino: estas funciones corren DENTRO del `conOrganizacion`
// que abre la ruta (ADR-0202) con `ambitoDe(contexto, 'mcp')`. Lo de identidad (las conexiones del MCP, las credenciales)
// lo leen las rutas con `conIdentidad`.

import { sql } from 'kysely';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { ORIGEN_DE_LA_EMPRESA } from '../fathom/guardar.ts';

/** Una corrida como la ve el panel: sin la entrada ni la salida, que pueden ser grandes. */
export interface CorridaDelPanel {
  id: string;
  cuentaId: string;
  agente: string;
  estado: string;
  lead: string | null;
  abiertaEl: Date;
  terminadaEl: Date | null;
  /** Por qué falló o se canceló, recortado. Nulo si terminó bien. */
  error: string | null;
  version: string | null;
  conFicha: boolean;
}

/** Por agente: con un tope para todos, el que más corre tapaba a los demás (el Estratega salía con 1 corrida de 8). */
export const TOPE_DE_CORRIDAS = 50;

/**
 * Las últimas corridas de cada agente vigente, del ámbito abierto, la más reciente primero. `sinLasCuentas`: las de los compradores de la empresa,
 * que tienen su propio panel (2026-12-23); mezcladas, le gastaban el tope a las de la empresa.
 */
export async function corridasDelPanel(sinLasCuentas: readonly string[] = []): Promise<CorridaDelPanel[]> {
  {
    const { rows } = await sql<{
      id: string;
      cuenta_id: string;
      agente: string;
      estado: string;
      lead: string | null;
      abierta_el: Date;
      terminada_el: Date | null;
      error: string | null;
      version: string | null;
      con_ficha: boolean;
    }>`
      select c.id, c.cuenta_id, c.agente, c.estado, k.nombre as lead, c.abierta_el, c.terminada_el,
             case when c.estado = 'lista' then null else left(c.ultimo_error, 300) end as error,
             c.version_del_agente as version,
             coalesce(c.salida ? 'html', false) as con_ficha
        from catalogo.agentes a
        cross join lateral (
          select * from negocio.corridas_de_agente x
           where x.agente = a.clave and not (x.cuenta_id = any(cast(${[...sinLasCuentas]} as uuid[])))
           order by x.abierta_el desc, x.id
           limit ${TOPE_DE_CORRIDAS}) c
        left join negocio.contactos k on k.org_id = c.org_id and k.id = c.contacto_id
       where a.vigente
       order by c.abierta_el desc, c.id`.execute(datos());
    return rows.map((f) => ({
      id: f.id,
      cuentaId: f.cuenta_id,
      agente: f.agente,
      estado: f.estado,
      lead: f.lead,
      abiertaEl: f.abierta_el,
      terminadaEl: f.terminada_el,
      error: f.error,
      version: f.version,
      conFicha: f.con_ficha,
    }));
  }
}

/** Cuántas corridas tuvo cada agente vigente en total, y cuántas fallaron. */
export async function totalesDeLasCorridas(sinLasCuentas: readonly string[] = []): Promise<{ agente: string; total: number; fallidas: number }[]> {
  const { rows } = await sql<{ agente: string; total: number; fallidas: number }>`
    select c.agente, count(*)::int as total, (count(*) filter (where c.estado = 'fallida'))::int as fallidas
      from negocio.corridas_de_agente c
      join catalogo.agentes a on a.clave = c.agente and a.vigente
     where not (c.cuenta_id = any(cast(${[...sinLasCuentas]} as uuid[])))
     group by c.agente`.execute(datos());
  return rows;
}

/** El HTML que guardó una corrida, o `null` si no es del ámbito abierto o no guardó ficha. */
export async function fichaDeLaCorrida(corridaId: string): Promise<string | null> {
  {
    const fila = await datos()
      .selectFrom('corridas_de_agente')
      .select(sql<string | null>`salida->>'html'`.as('html'))
      .where('id', '=', corridaId)
      .executeTakeFirst();
    return fila?.html ?? null;
  }
}

/** Lo que la lista «¿está todo listo?» lee de negocio para una cuenta. */
export interface LoDeLaCuenta {
  campos: number;
  /** Los campos del formulario y del setter de ARIA que la subcuenta tiene, de los que espera el catálogo. */
  camposEsperados: number;
  camposPresentes: number;
  /** Los nombres de los primeros que faltan (hasta 3): el resto se dice con «…». */
  faltan: string[];
  /** Los leads con cuadrante que entraron en los últimos 30 días. */
  conCuadrante: number;
  /** Las grabaciones que llegaron a la cuenta en 30 días por el Fathom pedido (el de la empresa, o el de ese cliente: 150), y cuántas se guardaron en un lead (tanda F4). */
  fathom30: number;
  fathomGuardadas30: number;
  /** Los onboardings que enviaron sus compradores, y cuántos no quedaron escritos en GHL (tanda F4). */
  onboardingsEnviados: number;
  onboardingsSinGhl: number;
}

/** Lo de negocio de una cuenta, dentro del ámbito de esa cuenta que abre la ruta. */
export async function loDeLaCuenta(cuentaId: string, origenDeFathom: string = ORIGEN_DE_LA_EMPRESA): Promise<LoDeLaCuenta> {
  {
    const { rows } = await sql<{
      campos: number;
      esperados: number;
      presentes: number;
      faltan: string[] | null;
      con_cuadrante: number;
      fathom30: number;
      fathom_guardadas30: number;
      onboardings: number;
      onboardings_sin_ghl: number;
    }>`
      select (select count(*)::int from negocio.campos_del_crm cc where cc.cuenta_id = ${cuentaId}::uuid) as campos,
             (select count(*)::int from catalogo.campos_de_los_inputs m where m.vigente and m.grupo in ('formulario', 'setter')) as esperados,
             (select count(*)::int from catalogo.campos_de_los_inputs m
               where m.vigente and m.grupo in ('formulario', 'setter')
                 and exists (select 1 from negocio.campos_del_crm cc
                              where cc.cuenta_id = ${cuentaId}::uuid
                                and regexp_replace(coalesce(cc.clave, ''), '^contact\\.', '') = m.clave_del_crm)) as presentes,
             (select array_agg(x.nombre order by x.orden) from (
                select m.nombre, m.orden from catalogo.campos_de_los_inputs m
                 where m.vigente and m.grupo in ('formulario', 'setter')
                   and not exists (select 1 from negocio.campos_del_crm cc
                                    where cc.cuenta_id = ${cuentaId}::uuid
                                      and regexp_replace(coalesce(cc.clave, ''), '^contact\\.', '') = m.clave_del_crm)
                 order by m.orden limit 3) x) as faltan,
             (select count(*)::int from negocio.contactos k
               where k.cuenta_id = ${cuentaId}::uuid and k.cuadrante is not null
                 and coalesce(k.alta_en_el_crm, k.creado_el) > now() - interval '30 days') as con_cuadrante,
             (select count(*)::int from negocio.recepciones_de_fathom r
               where r.cuenta_id = ${cuentaId}::uuid and r.origen = ${origenDeFathom} and r.recibido_el > now() - interval '30 days') as fathom30,
             (select count(*)::int from negocio.recepciones_de_fathom r
               where r.cuenta_id = ${cuentaId}::uuid and r.origen = ${origenDeFathom} and r.recibido_el > now() - interval '30 days' and r.estado = 'guardada') as fathom_guardadas30,
             (select count(*)::int from negocio.onboardings o where o.cuenta_id = ${cuentaId}::uuid and o.enviado_el is not null) as onboardings,
             (select count(*)::int from negocio.onboardings o
               where o.cuenta_id = ${cuentaId}::uuid and o.enviado_el is not null
                 and coalesce(o.en_ghl->>'resultado', '') <> 'escrito') as onboardings_sin_ghl`.execute(datos());
    const f = rows[0]!;
    return {
      campos: f.campos,
      camposEsperados: f.esperados,
      camposPresentes: f.presentes,
      faltan: f.faltan ?? [],
      conCuadrante: f.con_cuadrante,
      fathom30: f.fathom30,
      fathomGuardadas30: f.fathom_guardadas30,
      onboardingsEnviados: f.onboardings,
      onboardingsSinGhl: f.onboardings_sin_ghl,
    };
  }
}

/** Un onboarding enviado, como lo ve el panel (tanda F4): el lead, cuándo, y qué pasó en GHL. Nunca las respuestas. */
export interface OnboardingDelPanel {
  contactoId: string;
  cuentaId: string;
  lead: string | null;
  enviadoEl: Date;
  /** `escrito`, `fallo` o `sin_acceso`; `null` si todavía no se intentó. */
  resultado: string | null;
  /** Si la etiqueta del Research ya se puso. */
  researchDisparado: boolean;
  /** Por qué no quedó escrito, en una línea. */
  motivo: string | null;
  /** «Reabrir» (tanda G): el comprador lo puede volver a editar hasta que lo reenvíe. */
  reabierto: boolean;
}

export const TOPE_DE_ONBOARDINGS = 50;

/** Los últimos onboardings enviados del ámbito abierto, el más reciente primero. */
export async function onboardingsDelPanel(): Promise<OnboardingDelPanel[]> {
  const { rows } = await sql<{
    contacto_id: string;
    cuenta_id: string;
    lead: string | null;
    enviado_el: Date;
    resultado: string | null;
    etiqueta: string | null;
    motivo: string | null;
    reabierto: boolean;
  }>`
    select o.contacto_id, o.cuenta_id, k.nombre as lead, o.enviado_el,
           o.en_ghl->>'resultado' as resultado, o.en_ghl->>'etiqueta' as etiqueta,
           (o.en_ghl->>'reabierto_el') is not null as reabierto,
           left(coalesce(o.en_ghl->>'motivo',
                         case when o.en_ghl->'campos_fallo' <> 'null'::jsonb then 'GHL rechazó los campos' end,
                         case when o.en_ghl->'etiqueta_fallo' <> 'null'::jsonb then 'GHL no puso la etiqueta' end), 200) as motivo
      from negocio.onboardings o
      left join negocio.contactos k on k.org_id = o.org_id and k.id = o.contacto_id
     where o.enviado_el is not null
     order by o.enviado_el desc, o.contacto_id
     limit ${TOPE_DE_ONBOARDINGS}`.execute(datos());
  return rows.map((f) => ({
    contactoId: f.contacto_id,
    cuentaId: f.cuenta_id,
    lead: f.lead,
    enviadoEl: f.enviado_el,
    resultado: f.resultado,
    researchDisparado: f.etiqueta === 'puesta',
    motivo: f.resultado === 'escrito' ? null : f.motivo,
    reabierto: f.reabierto,
  }));
}

/**
 * La ficha de cliente 2 de un onboarding ENVIADO (su HTML), para «Ver ficha» en Actividad › Ficha de cliente 2 (tanda G). Del ámbito abierto:
 * la ruta lo abre con el de la sesión, así que sólo de una cuenta que la sesión ve. `null` si no hay.
 */
export async function fichaDelOnboarding(contactoId: string): Promise<string | null> {
  const fila = await datos()
    .selectFrom('onboardings')
    .select('ficha_html')
    .where('contacto_id', '=', contactoId)
    .where('enviado_el', 'is not', null)
    .executeTakeFirst();
  return fila?.ficha_html ?? null;
}

/** Una ficha de cliente 2 que hizo n8n antes de que la armara la plataforma (154). Sólo se puede ver. */
export interface FichaDeN8n {
  id: string;
  lead: string | null;
  negocio: string | null;
  hechaEl: Date | null;
}

/** Las que hizo n8n. Sólo ARIA tiene: para otra organización la función devuelve vacío. */
export async function fichasDeN8n(orgId: string): Promise<FichaDeN8n[]> {
  const { rows } = await sql<{ id: string; nombre: string | null; negocio: string | null; hecha_el: Date | null }>`
    select * from agentes._fichas_de_cliente_2_de_n8n(${orgId}::uuid)`.execute(datos());
  return rows.map((f) => ({ id: f.id, lead: f.nombre, negocio: f.negocio, hechaEl: f.hecha_el }));
}

export async function fichaDeN8n(orgId: string, id: string): Promise<string | null> {
  const { rows } = await sql<{ html: string | null }>`select agentes._ficha_de_cliente_2_de_n8n(${orgId}::uuid, ${id}::uuid) as html`.execute(datos());
  return rows[0]?.html ?? null;
}

/**
 * Las grabaciones de Fathom de TODA la empresa en 30 días, y cuántas se guardaron en un lead (tanda F4).
 *
 * La única función de este archivo que abre su PROPIO contexto, y a propósito: el Fathom es de la empresa y sus llamadas
 * quedan en la cuenta de cada lead, así que se cuenta con la organización entera a la vista (`cuentas: '*'`). Con el
 * ámbito de la sesión, un foco en un cliente dejaría que la RLS cuente sólo ése (revisión del 2026-12-17). Sólo dos
 * números, nada de un lead. **Quien la llama tiene que haber dejado afuera al cliente final** (la ruta de requisitos lo
 * hace antes que nada): él no ve la organización entera.
 */
export async function fathomDeLaEmpresa30(orgId: string): Promise<{ llegaron: number; guardadas: number }> {
  return conOrganizacion({ orgId, todaLaOrganizacion: true, cuentas: '*' }, async () => {
    const { rows } = await sql<{ llegaron: number; guardadas: number }>`
      select count(*)::int as llegaron, (count(*) filter (where r.estado = 'guardada'))::int as guardadas
        from negocio.recepciones_de_fathom r
       where r.origen = 'empresa' and r.recibido_el > now() - interval '30 days'`.execute(datos());
    return rows[0] ?? { llegaron: 0, guardadas: 0 };
  });
}
