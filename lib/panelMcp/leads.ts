// Los leads en el panel (rediseño, V7, 2026-12-31): la lista completa, con su calificación, su cita y sus documentos, y la
// historia de cada uno.
//
// ═══════════════════════════════════════════════════════════════════════════════
// ARIA recibe miles de contactos por mes, así que se filtra, se busca y se pagina ACÁ y no en el navegador.
//
//   · «Todos» son los que tienen algo: calificados, con cita o trabajados por un agente. El resto no se esconde: sale
//     eligiendo «Sin clasificar», y buscando.
//   · LA CITA es la última reservada en GoHighLevel sin cancelar ni dar de baja, el mismo criterio que
//     `negocio._la_cita_del_lead` (140). La hora que dejó el flujo (`inputs.cita_el`) vale sólo si el lead no tiene NINGUNA
//     cita guardada: al cancelarse la única, esa columna conserva la hora vieja.
//   · EL ORDEN: con un filtro de cita, primero las que vienen (la más próxima arriba) y después las que ya fueron; sin él,
//     el que llegó último arriba. La página siguiente sigue desde la última fila (su lugar en ese orden y su id), con la hora
//     en que se abrió la lista: así nadie cambia de lado a mitad de camino.
//
// Corren DENTRO del `conOrganizacion` que abre la ruta con `ambitoDe(contexto, 'mcp')`. `sinLasCuentas`: las de los
// compradores de la empresa, que tienen su propio panel.
// ═══════════════════════════════════════════════════════════════════════════════

import { sql, type RawBuilder } from 'kysely';
import { datos } from '../datos/contexto.ts';
import { AGENTES_CON_VERSIONES, minutosDe } from './embudo.ts';
import { CALIFICADOS, CON_TILDE, SIN_TILDE, type ClaveDeCuadrante, type Cuadrante } from '../negocio/cuadrantesDelIcp.ts';

export const LEADS_POR_PAGINA = 50;
export const LARGO_DE_LA_BUSQUEDA = 80;

export const FILTROS_DE_CITA = ['todos', 'con_cita', 'cita_hoy', 'llamada_hecha', 'sin_cita'] as const;
export type FiltroDeCita = (typeof FILTROS_DE_CITA)[number];

export interface FiltroDeLeads {
  texto?: string;
  calificacion?: ClaveDeCuadrante;
  cita: FiltroDeCita;
  cursor?: string;
}

export interface DocumentoDelLead {
  corridaId: string;
  estado: string;
  conFicha: boolean;
}

export interface LeadDelPanel {
  id: string;
  cuentaId: string;
  nombre: string | null;
  calificacion: Cuadrante | null;
  llegoEl: Date;
  cita: { el: Date; zonaDelLead: string | null } | null;
  /** La última corrida de Sales Assistant y la de Sales Coach. */
  ficha: DocumentoDelLead | null;
  analisis: DocumentoDelLead | null;
  borradoEnElCrm: boolean;
}

export type ConteosDeLeads = Record<'todas' | ClaveDeCuadrante, number>;

export interface PaginaDeLeads {
  leads: LeadDelPanel[];
  siguiente: string | null;
  /** Cuántos hay de cada calificación con ese filtro de cita y esa búsqueda. Sólo en la primera página. */
  conteos: ConteosDeLeads | null;
  /** Si la cuenta tiene algún lead, aunque el filtro no traiga ninguno. */
  hayLeads: boolean;
}

/** `[la hora en que se abrió]|[el lugar de la última fila]|[su id]`. */
const CURSOR = /^(\d{1,12}(?:\.\d{1,6})?)\|(-?\d{1,16}(?:\.\d{1,6})?)\|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
export function cursorValido(cursor: string): boolean {
  return CURSOR.test(cursor);
}

const plano = (v: RawBuilder<unknown>) => sql`lower(translate(coalesce(${v}, ''), ${sql.lit(CON_TILDE)}, ${sql.lit(SIN_TILDE)}))`;

/** La búsqueda: nombre o correo y, desde tres dígitos, teléfono. Con `position` y no `like`: un `%` escrito es un `%`. */
function busca(texto: string | undefined): RawBuilder<unknown> {
  if (!texto) return sql`true`;
  const p = sql`${texto}::text`;
  const digitos = /^[\d\s()+.-]+$/.test(texto) ? texto.replace(/\D/g, '') : '';
  return sql`(position(${plano(p)} in ${plano(sql`k.nombre`)}) > 0 or position(${plano(p)} in ${plano(sql`k.email`)}) > 0
    ${digitos.length >= 3 ? sql`or position(${digitos}::text in regexp_replace(coalesce(k.telefono, ''), '\\D', '', 'g')) > 0` : sql``})`;
}

/** Los leads del ámbito con su cita y qué se hizo con ellos, como la tabla `l`. */
function losLeads(f: FiltroDeLeads, sinLasCuentas: readonly string[]): RawBuilder<unknown> {
  return sql`
    vigentes as (
      select distinct on (c.contacto_id) c.contacto_id, c.inicio_el, c.zona_del_lead
        from negocio.citas c
       where c.inicio_el is not null and c.baja_en_el_crm is null and lower(coalesce(c.estado_ghl, '')) not in ('cancelled', 'canceled', 'cancelada')
       order by c.contacto_id, coalesce(c.reservada_el, c.creado_el) desc, c.creado_el desc),
    con_citas as (select distinct c.contacto_id from negocio.citas c),
    trabajados as (
      select x.contacto_id, bool_or(x.agente = 'sales_coach' and x.estado = 'lista') as analizada
        from negocio.corridas_de_agente x join catalogo.agentes g on g.clave = x.agente and g.vigente
       where x.contacto_id is not null group by x.contacto_id),
    llamados as (select distinct ll.contacto_id from negocio.llamadas ll where ll.tipo = 'venta'),
    l as (
      select k.org_id, k.id, k.cuenta_id, k.nombre, k.cuadrante, k.baja_en_el_crm is not null as baja, coalesce(k.alta_en_el_crm, k.creado_el) as llego_el,
             case when cc.contacto_id is null then i.cita_el else v.inicio_el end as cita_el,
             case when cc.contacto_id is null then i.cita_zona_del_lead else v.zona_del_lead end as zona_del_lead,
             t.contacto_id is not null as trabajado, (coalesce(t.analizada, false) or ll.contacto_id is not null) as llamada_hecha
        from negocio.contactos k
        left join vigentes v on v.contacto_id = k.id
        left join con_citas cc on cc.contacto_id = k.id
        left join negocio.inputs_de_los_agentes i on i.org_id = k.org_id and i.cuenta_id = k.cuenta_id and i.contacto_id = k.id
        left join trabajados t on t.contacto_id = k.id
        left join llamados ll on ll.contacto_id = k.id
       where not (k.cuenta_id = any(cast(${[...sinLasCuentas]} as uuid[]))) and ${busca(f.texto)})`;
}

/** Quién pasa el filtro de cita, según la calificación que se mira. */
function pasa(f: FiltroDeLeads, calificacion: ClaveDeCuadrante | undefined, zonas: string, zona: string): RawBuilder<unknown> {
  const sinClasificar = calificacion === 'sin_clasificar';
  const suya = calificacion === undefined ? sql`true` : sinClasificar ? sql`l.cuadrante is null` : sql`l.cuadrante = ${calificacion}`;
  const laZona = sql`coalesce(${zonas}::jsonb ->> l.cuenta_id::text, ${zona}::text)`;
  const deCita = {
    // Buscando, o pidiendo a los que no tienen clasificación, no se recorta a nadie.
    todos: sinClasificar || f.texto ? sql`true` : sql`(l.cuadrante is not null or l.cita_el is not null or l.trabajado)`,
    con_cita: sql`l.cita_el is not null`,
    cita_hoy: sql`(l.cita_el at time zone ${laZona})::date = (now() at time zone ${laZona})::date`,
    llamada_hecha: sql`l.llamada_hecha`,
    sin_cita: sinClasificar ? sql`l.cita_el is null` : sql`(l.cita_el is null and l.cuadrante = any(cast(${[...CALIFICADOS]} as text[])))`,
  }[f.cita];
  return sql`(${suya} and ${deCita})`;
}

export async function leadsDelPanel(f: FiltroDeLeads, sinLasCuentas: readonly string[], zonas: Record<string, string>, zona: string): Promise<PaginaDeLeads> {
  const m = f.cursor ? CURSOR.exec(f.cursor) : null;
  const porCita = f.cita === 'con_cita' || f.cita === 'cita_hoy' || f.cita === 'llamada_hecha';
  const mapa = JSON.stringify(zonas);
  const { rows } = await sql<{
    id: string; cuenta_id: string; nombre: string | null; cuadrante: Cuadrante | null; llego_el: Date; cita_el: Date | null; zona_del_lead: string | null; baja: boolean;
    ficha: DocumentoDelLead | null; analisis: DocumentoDelLead | null; ahora: string; lugar: string;
  }>`
    with ${losLeads(f, sinLasCuentas)},
    r as (select ${m ? sql`${m[1]}::numeric` : sql`round(extract(epoch from now()), 6)`} as ahora),
    o as (
      select l.*, r.ahora,
             case when ${porCita}::boolean and l.cita_el is not null
                  then case when extract(epoch from l.cita_el) >= r.ahora then extract(epoch from l.cita_el) else 100000000000 - extract(epoch from l.cita_el) end
                  when ${porCita}::boolean then 1000000000000 - extract(epoch from l.llego_el)
                  else - extract(epoch from l.llego_el) end as lugar
        from l cross join r
       where ${pasa(f, f.calificacion, mapa, zona)}),
    p as (
      select * from o ${m ? sql`where (o.lugar, o.id) > (${m[2]}::numeric, ${m[3]}::uuid)` : sql``}
       order by o.lugar, o.id limit ${LEADS_POR_PAGINA + 1})
    select p.id, p.cuenta_id, p.nombre, p.cuadrante, p.llego_el, p.cita_el, p.zona_del_lead, p.baja, p.ahora::text as ahora, p.lugar::text as lugar,
           ${ultimaDe('sales_assistant')} as ficha, ${ultimaDe('sales_coach')} as analisis
      from p order by p.lugar, p.id`.execute(datos());

  const leads = rows.slice(0, LEADS_POR_PAGINA);
  const ultima = leads.at(-1);
  const primera = m === null;
  return {
    leads: leads.map((x) => ({
      id: x.id,
      cuentaId: x.cuenta_id,
      nombre: x.nombre,
      calificacion: x.cuadrante,
      llegoEl: x.llego_el,
      cita: x.cita_el ? { el: x.cita_el, zonaDelLead: x.zona_del_lead } : null,
      ficha: x.ficha,
      analisis: x.analisis,
      borradoEnElCrm: x.baja,
    })),
    siguiente: rows.length > LEADS_POR_PAGINA && ultima ? `${ultima.ahora}|${ultima.lugar}|${ultima.id}` : null,
    conteos: primera ? await conteosDe(f, sinLasCuentas, mapa, zona) : null,
    hayLeads: leads.length > 0 || (await hayAlguno(sinLasCuentas)),
  };
}

/** La última que dejó documento: si la siguiente falló, el que hay sigue ahí. Sin ninguna, la última; una que se cortó cuenta como fallida. */
function ultimaDe(agente: string): RawBuilder<unknown> {
  return sql`(select jsonb_build_object('corridaId', x.id,
                                        'estado', case when x.estado = 'abierta' and x.abierta_el < now() - make_interval(mins => ${minutosDe(agente)}) then 'fallida' else x.estado end,
                                        'conFicha', coalesce(x.salida ? 'html', false))
                from negocio.corridas_de_agente x
               where x.org_id = p.org_id and x.cuenta_id = p.cuenta_id and x.contacto_id = p.id and x.agente = ${agente}
               order by (x.estado = 'lista' and coalesce(x.salida ? 'html', false)) desc, x.abierta_el desc, x.id limit 1)`;
}

async function conteosDe(f: FiltroDeLeads, sinLasCuentas: readonly string[], zonas: string, zona: string): Promise<ConteosDeLeads> {
  const c = (de: ClaveDeCuadrante | undefined) => sql`(count(*) filter (where ${pasa(f, de, zonas, zona)}))::int`;
  const { rows } = await sql<ConteosDeLeads>`
    with ${losLeads(f, sinLasCuentas)}
    select ${c(undefined)} as todas, ${c('prioriza')} as prioriza, ${c('valida')} as valida, ${c('financia')} as financia,
           ${c('descarta')} as descarta, ${c('sin_clasificar')} as sin_clasificar from l`.execute(datos());
  return rows[0]!;
}

async function hayAlguno(sinLasCuentas: readonly string[]): Promise<boolean> {
  const { rows } = await sql<{ hay: boolean }>`
    select exists (select 1 from negocio.contactos k where not (k.cuenta_id = any(cast(${[...sinLasCuentas]} as uuid[])))) as hay`.execute(datos());
  return rows[0]!.hay;
}

// ── La historia de un lead ───────────────────────────────────────────────────

export type PasoDelLead = { el: Date } & (
  | { tipo: 'llego' }
  /** `aMasTardar`: es la primera vez que se guardó, y pudo ser antes. */
  | { tipo: 'calificacion'; cuadrante: Cuadrante | null; aMasTardar: boolean }
  /** `el` es cuándo la reservó; `para`, la hora de la cita. */
  | { tipo: 'cita'; para: Date; cancelada: boolean }
  | { tipo: 'corrida'; id: string; agente: string; estado: string; error: string | null; version: string | null; conFicha: boolean; contactoId: string; vigente: boolean; admiteVersion: boolean }
  | { tipo: 'llamada' }
  | { tipo: 'pago' }
  | { tipo: 'welcome'; que: 'enviado' | 'agendado' }
);

export interface HistoriaDelLead {
  lead: Pick<LeadDelPanel, 'id' | 'cuentaId' | 'nombre' | 'calificacion' | 'borradoEnElCrm'> & { telefono: string | null; correo: string | null };
  respuestas: { pregunta: string; valor: string }[];
  pasos: PasoDelLead[];
}

/** Todo lo que pasó con un lead, de lo primero a lo último, o `null` si no es del ámbito. */
export async function historiaDelLead(id: string, sinLasCuentas: readonly string[]): Promise<HistoriaDelLead | null> {
  const k = (
    await sql<{ cuenta_id: string; nombre: string | null; telefono: string | null; email: string | null; cuadrante: Cuadrante | null; baja: boolean; llego_el: Date }>`
      select k.cuenta_id, k.nombre, k.telefono, k.email, k.cuadrante, k.baja_en_el_crm is not null as baja, coalesce(k.alta_en_el_crm, k.creado_el) as llego_el
        from negocio.contactos k
       where k.id = ${id}::uuid and not (k.cuenta_id = any(cast(${[...sinLasCuentas]} as uuid[])))`.execute(datos())
  ).rows[0];
  if (!k) return null;
  const suyo = (alias: string) => sql`${sql.ref(`${alias}.cuenta_id`)} = ${k.cuenta_id}::uuid and ${sql.ref(`${alias}.contacto_id`)} = ${id}::uuid`;
  const pasos: PasoDelLead[] = [{ tipo: 'llego', el: k.llego_el }];

  // En serie: es una sola transacción, y una conexión no corre dos consultas a la vez.
  const clasificaciones = await sql<{ el: Date; cuadrante: Cuadrante | null; primera: boolean }>`
    select c.clasificado_el as el, c.cuadrante, c.primera_vez as primera from negocio.clasificaciones c where ${suyo('c')}`.execute(datos());
  for (const c of clasificaciones.rows) pasos.push({ tipo: 'calificacion', el: c.el, cuadrante: c.cuadrante, aMasTardar: c.primera });

  const citas = await sql<{ el: Date; para: Date; cancelada: boolean }>`
    select coalesce(c.reservada_el, c.creado_el) as el, c.inicio_el as para,
           (c.baja_en_el_crm is not null or lower(coalesce(c.estado_ghl, '')) in ('cancelled', 'canceled', 'cancelada')) as cancelada
      from negocio.citas c where ${suyo('c')} and c.inicio_el is not null`.execute(datos());
  for (const c of citas.rows) pasos.push({ tipo: 'cita', ...c });

  const corridas = await sql<{ el: Date; id: string; agente: string; estado: string; error: string | null; version: string | null; con_ficha: boolean; vigente: boolean; admite_version: boolean }>`
    select c.abierta_el as el, c.id, c.agente, c.estado, case when c.estado = 'lista' then null else left(c.ultimo_error, 300) end as error,
           c.version_del_agente as version, coalesce(c.salida ? 'html', false) as con_ficha,
           coalesce((r.procedencia -> (c.salida ->> 'columna') ->> 'corrida_id') = c.id::text, false) as vigente,
           c.agente = any(${Object.keys(AGENTES_CON_VERSIONES)}::text[]) and c.sujeto_clave = 'contacto:' || c.contacto_id as admite_version
      from negocio.corridas_de_agente c
      join catalogo.agentes a on a.clave = c.agente and a.vigente
      left join negocio.respuestas_de_los_agentes r on r.org_id = c.org_id and r.cuenta_id = c.cuenta_id and r.contacto_id = c.contacto_id
     where ${suyo('c')}`.execute(datos());
  for (const c of corridas.rows) {
    pasos.push({ tipo: 'corrida', el: c.el, id: c.id, agente: c.agente, estado: c.estado, error: c.error, version: c.version, conFicha: c.con_ficha, contactoId: id, vigente: c.vigente, admiteVersion: c.vigente && c.admite_version === true });
  }

  const llamadas = await sql<{ el: Date }>`
    select coalesce(ll.inicio_el, ll.creado_el) as el from negocio.llamadas ll where ${suyo('ll')} and ll.tipo = 'venta'`.execute(datos());
  for (const c of llamadas.rows) pasos.push({ tipo: 'llamada', el: c.el });

  // Una demostración (modo test) no es un pago.
  const pagos = await sql<{ el: Date }>`
    select f.enviado_el as el from negocio.formularios_de_cliente f where ${suyo('f')} and f.modo = 'original' and f.compro_el is not null`.execute(datos());
  for (const c of pagos.rows) pasos.push({ tipo: 'pago', el: c.el });

  const welcome = await sql<{ enviado_el: Date | null; agendado_el: Date | null }>`
    select o.enviado_el, o.agendado_el from negocio.onboardings o where ${suyo('o')}`.execute(datos());
  for (const o of welcome.rows) {
    if (o.enviado_el) pasos.push({ tipo: 'welcome', que: 'enviado', el: o.enviado_el });
    if (o.agendado_el) pasos.push({ tipo: 'welcome', que: 'agendado', el: o.agendado_el });
  }

  const respuestas = await sql<{ pregunta: string; valor: string }>`
    select m.nombre as pregunta, btrim(to_jsonb(i) ->> m.columna) as valor
      from negocio.inputs_de_los_agentes i
      join catalogo.campos_de_los_inputs m on m.grupo in ('formulario', 'setter')
     where ${suyo('i')} and btrim(coalesce(to_jsonb(i) ->> m.columna, '')) <> ''
     order by m.orden`.execute(datos());

  return {
    lead: { id, cuentaId: k.cuenta_id, nombre: k.nombre, calificacion: k.cuadrante, borradoEnElCrm: k.baja, telefono: k.telefono, correo: k.email },
    respuestas: respuestas.rows,
    pasos: pasos.sort((x, y) => x.el.getTime() - y.el.getTime()),
  };
}
