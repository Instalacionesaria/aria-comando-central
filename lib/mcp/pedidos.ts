// Los pedidos del Funnel Builder y del Copywriter, del lado del servidor (migración 155, 2026-12-28).
//
// ═══════════════════════════════════════════════════════════════════════════════
// POR QUÉ
//
// Los dos corren seguidos después del Estratega, sin aprobación (decisión del usuario), y una persona puede pedirles desde
// Comando Central que rehagan una pieza o que hagan más anuncios. Cada arranque es una fila de
// `negocio.pedidos_a_los_agentes`, y de ella sale todo:
//
//   · `encadenar`: al guardar el Estratega (o el Funnel Builder), deja el pedido del que sigue y pone su etiqueta en
//     GoHighLevel. Corre UNA vez por cliente: si el que sigue ya entregó, no se repite;
//   · `pedir`: el pedido de una persona, y la etiqueta;
//   · `antesDeAbrir`: la clave de la corrida es la del pedido. Una etiqueta repetida devuelve la misma corrida, y dos pedidos
//     el mismo día son dos. El agente no manda nada nuevo: sus instrucciones no hablan de claves;
//   · `alAbrir`: le dice al agente qué se pidió y, si es de una persona, deja puestas las secciones vigentes en la corrida
//     (la forma de una tanda en curso, 125): manda sólo la que cambia y las demás no se pierden;
//   · `loQueFaltaAlTerminar`: que el pedido se haya cumplido antes de cerrar.
//
// Nada de esto es una herramienta: el agente no puede hacerse pedidos (`herramientas.ts` es la lista cerrada).
// ═══════════════════════════════════════════════════════════════════════════════

import { sql } from 'kysely';
import { conOrganizacion, datos, type Ambito } from '../datos/contexto.ts';
import { dispararConEtiqueta, LAS_DE_GHL, PAUSAS_MS, type EtiquetasDeGhl } from '../ghl/dispararConEtiqueta.ts';
import { AGENTES_CON_PEDIDOS, conPedidos, MINUTOS_DE_UNA_CORRIDA, piezasDe, rondasDe, type TipoDePedido } from '../panelMcp/embudo.ts';
import { ambitoDelInquilino, type InquilinoDelMcp } from './inquilino.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Seccion {
  id: string;
  html: string;
}

const seccionesDe = (v: unknown): Seccion[] =>
  Array.isArray(v) ? v.filter((x): x is Seccion => typeof (x as Seccion | null)?.id === 'string' && typeof (x as Seccion).html === 'string') : [];

// ── La cadena ────────────────────────────────────────────────────────────────

export type Paso = 'no_toca' | 'disparado' | 'fallo';

/** El agente que va después de `agente`, si lo hay. */
function elQueSigue(agente: string): string | null {
  return Object.keys(AGENTES_CON_PEDIDOS).find((k) => AGENTES_CON_PEDIDOS[k]!.anterior === agente) ?? null;
}

/** La corrida terminó: arranca al agente que sigue. `no_toca` si no hay siguiente, o si ya entregó para este cliente. */
export async function encadenar(
  inquilino: InquilinoDelMcp,
  corridaId: string,
  ghl: EtiquetasDeGhl = LAS_DE_GHL,
  pausas: readonly number[] = PAUSAS_MS,
): Promise<Paso> {
  if (!UUID.test(corridaId)) return 'no_toca';
  const ambito = ambitoDelInquilino(inquilino);
  const pedido = await conOrganizacion(ambito, async () => {
    const { rows } = await sql<{ agente: string; cuenta_id: string; contacto_id: string; ghl_contact_id: string }>`
      select c.agente, c.cuenta_id, c.contacto_id, k.ghl_contact_id
        from negocio.corridas_de_agente c
        join negocio.contactos k on k.org_id = c.org_id and k.id = c.contacto_id
       where c.id = ${corridaId}::uuid and c.estado = 'lista' and c.modo = 'activo'
         -- El Research 2 y el Estratega 2 (formulario de research.ariaia.com) guardan en la misma columna con otro sujeto: ese
         -- lead no compró nada.
         and c.sujeto_clave = 'contacto:' || c.contacto_id`.execute(datos());
    const c = rows[0];
    const sigue = c ? elQueSigue(c.agente) : null;
    if (!c || sigue === null) return null;
    const { columna } = AGENTES_CON_PEDIDOS[sigue]!;
    // Una vez por cliente. Lo que se hizo en una demostración (Form cliente · Test) no cuenta para la siguiente, ni para el
    // cliente que después paga de verdad: vale lo que ARRANCÓ desde el envío que rige hoy.
    const { rows: ya } = await sql<{ entregado: boolean; corriendo: boolean }>`
      with t as (select max(f.enviado_el) as ultimo from negocio.formularios_de_cliente f
                  where f.cuenta_id = ${c.cuenta_id}::uuid and f.contacto_id = ${c.contacto_id}::uuid and f.modo = 'test'),
           d as (select coalesce((select min(f.enviado_el) from negocio.formularios_de_cliente f
                                   where f.cuenta_id = ${c.cuenta_id}::uuid and f.contacto_id = ${c.contacto_id}::uuid and f.modo = 'original'
                                     and f.enviado_el > t.ultimo), t.ultimo, '-infinity'::timestamptz) as desde from t)
      select exists (select 1 from negocio.respuestas_de_los_agentes r
                       join negocio.corridas_de_agente v on v.org_id = r.org_id and v.id = (r.procedencia -> ${columna} ->> 'corrida_id')::uuid
                      where r.cuenta_id = ${c.cuenta_id}::uuid and r.contacto_id = ${c.contacto_id}::uuid and v.abierta_el >= d.desde) as entregado,
             exists (select 1 from negocio.corridas_de_agente x
                      where x.cuenta_id = ${c.cuenta_id}::uuid and x.contacto_id = ${c.contacto_id}::uuid and x.agente = ${sigue}
                        and x.estado = 'abierta' and x.abierta_el >= d.desde
                        and x.abierta_el > now() - make_interval(mins => ${MINUTOS_DE_UNA_CORRIDA})) as corriendo
        from d`.execute(datos());
    if (ya[0]?.entregado || ya[0]?.corriendo) return null;
    const id = await dejarElPedido({ orgId: inquilino.orgId, cuentaId: c.cuenta_id, contactoId: c.contacto_id, agente: sigue, tipo: 'siguiente' });
    return { id, agente: sigue, cuentaId: c.cuenta_id, ghlContactId: c.ghl_contact_id };
  });
  if (!pedido) return 'no_toca';
  return (await arrancar(ambito, pedido, ghl, pausas)) ? 'disparado' : 'fallo';
}

/** Los pedidos de un lead a un agente, de a uno: si no, el índice de «uno a la espera» rechazaría al segundo. */
async function enFila(contactoId: string, agente: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`pedido:${contactoId}:${agente}`}, 0))`.execute(datos());
}

/** Deja un pedido a la espera; si había otro que el agente no tomó, lo reemplaza. Dentro del contexto abierto. */
async function dejarElPedido(p: {
  orgId: string;
  cuentaId: string;
  contactoId: string;
  agente: string;
  tipo: TipoDePedido;
  secciones?: readonly string[];
  nota?: string | null;
  por?: string | null;
}): Promise<string> {
  await enFila(p.contactoId, p.agente);
  await sql`update negocio.pedidos_a_los_agentes set reemplazado_el = now()
             where cuenta_id = ${p.cuentaId}::uuid and contacto_id = ${p.contactoId}::uuid and agente = ${p.agente}
               and corrida_id is null and reemplazado_el is null`.execute(datos());
  const { rows } = await sql<{ id: string }>`
    insert into negocio.pedidos_a_los_agentes (org_id, cuenta_id, contacto_id, agente, tipo, secciones, nota, pedido_por)
    values (${p.orgId}::uuid, ${p.cuentaId}::uuid, ${p.contactoId}::uuid, ${p.agente}, ${p.tipo},
            cast(${[...(p.secciones ?? [])]} as text[]), ${p.nota ?? null}, ${p.por ?? null}::uuid)
    returning id`.execute(datos());
  return rows[0]!.id;
}

/** Pone la etiqueta del agente y anota si quedó. */
async function arrancar(
  ambito: Ambito,
  p: { id: string; agente: string; cuentaId: string; ghlContactId: string },
  ghl: EtiquetasDeGhl,
  pausas: readonly number[],
): Promise<boolean> {
  const puesta = await dispararConEtiqueta({ orgId: ambito.orgId, cuentaId: p.cuentaId, ghlContactId: p.ghlContactId }, AGENTES_CON_PEDIDOS[p.agente]!.etiqueta, ghl, pausas);
  await conOrganizacion(ambito, () =>
    sql`update negocio.pedidos_a_los_agentes set etiqueta_el = ${puesta ? sql`now()` : sql`null`} where id = ${p.id}::uuid`.execute(datos()),
  );
  return puesta;
}

// ── Lo que pide una persona ──────────────────────────────────────────────────

export interface PedidoDeUnaPersona {
  contactoId: string;
  agente: string;
  /** `reintentar`: volver a arrancar el último, que no llegó a terminar. `descartar`: sacarlo de la lista. */
  tipo: 'cambios' | 'anuncios_nuevos' | 'reintentar' | 'descartar';
  secciones: readonly string[];
  nota: string | null;
  usuarioId: string;
}

export type ResultadoDelPedido =
  | { tipo: 'no_existe' }
  | { tipo: 'trabajando' }
  /** El anterior todavía no arrancó: reemplazarlo lo perdería sin aviso. */
  | { tipo: 'en_camino' }
  | { tipo: 'descartado' }
  | { tipo: 'invalido'; detalle: string }
  | { tipo: 'pedido'; etiqueta: boolean };

/** `ambito`: el de la sesión. La fila que no ve no existe. */
export async function pedir(ambito: Ambito, p: PedidoDeUnaPersona, ghl: EtiquetasDeGhl = LAS_DE_GHL, pausas: readonly number[] = PAUSAS_MS): Promise<ResultadoDelPedido> {
  const a = conPedidos(p.agente);
  if (!a) return { tipo: 'no_existe' };
  type Listo = { id: string; agente: string; cuentaId: string; ghlContactId: string };
  const r = await conOrganizacion(ambito, async (): Promise<ResultadoDelPedido | Listo> => {
    await enFila(p.contactoId, p.agente);
    const { rows } = await sql<{
      cuenta_id: string; ghl_contact_id: string; secciones: string[] | null; ultimo: string | null; estado: string | null; en_camino: boolean; trabajando: boolean;
    }>`
      select k.cuenta_id, k.ghl_contact_id,
             (select array_agg(s.v ->> 'id' order by s.n) from negocio.respuestas_de_los_agentes r
                join negocio.corridas_de_agente v on v.id = (r.procedencia -> ${a.columna} ->> 'corrida_id')::uuid
               cross join lateral jsonb_array_elements(v.salida -> 'secciones') with ordinality as s(v, n)
               where r.contacto_id = k.id and r.cuenta_id = k.cuenta_id) as secciones,
             u.id as ultimo, uc.estado,
             -- La etiqueta se anota después de los intentos con GoHighLevel: recién pedido, todavía puede estar sin ella.
             coalesce(u.corrida_id is null and (u.etiqueta_el > now() - interval '5 minutes'
                                                or (u.etiqueta_el is null and u.pedido_el > now() - interval '1 minute')), false) as en_camino,
             exists (select 1 from negocio.corridas_de_agente x where x.contacto_id = k.id and x.cuenta_id = k.cuenta_id and x.agente = ${p.agente}
                        and x.estado = 'abierta' and x.abierta_el > now() - make_interval(mins => ${MINUTOS_DE_UNA_CORRIDA})) as trabajando
        from negocio.contactos k
        left join lateral (select x.id, x.corrida_id, x.etiqueta_el, x.pedido_el from negocio.pedidos_a_los_agentes x
                            where x.contacto_id = k.id and x.cuenta_id = k.cuenta_id and x.agente = ${p.agente} and x.reemplazado_el is null
                            order by x.pedido_el desc, x.id limit 1) u on true
        left join negocio.corridas_de_agente uc on uc.id = u.corrida_id
       where k.id = ${p.contactoId}::uuid`.execute(datos());
    const f = rows[0];
    if (!f) return { tipo: 'no_existe' };
    if (f.trabajando) return { tipo: 'trabajando' };
    if (p.tipo === 'descartar') {
      if (f.ultimo && f.estado !== 'lista') await sql`update negocio.pedidos_a_los_agentes set reemplazado_el = now() where id = ${f.ultimo}::uuid`.execute(datos());
      return { tipo: 'descartado' };
    }
    const destino = { agente: p.agente, cuentaId: f.cuenta_id, ghlContactId: f.ghl_contact_id };
    if (p.tipo === 'reintentar') {
      if (!f.ultimo || f.estado === 'lista') return { tipo: 'invalido', detalle: 'No hay nada que reintentar: el último pedido ya terminó.' };
      return { id: f.ultimo, ...destino };
    }
    if (f.en_camino) return { tipo: 'en_camino' };
    if (!f.secciones || f.secciones.length === 0) return { tipo: 'invalido', detalle: 'Este agente todavía no entregó nada para este cliente.' };
    if (p.tipo === 'anuncios_nuevos' && p.agente !== 'copywriter') return { tipo: 'invalido', detalle: 'Los anuncios los hace el Copywriter.' };
    if (p.tipo === 'cambios') {
      const posibles = piezasDe(p.agente, f.secciones).map((x) => x.clave);
      if (p.secciones.length === 0) return { tipo: 'invalido', detalle: 'Elige qué quieres que cambie.' };
      if (p.secciones.some((s) => !posibles.includes(s))) return { tipo: 'invalido', detalle: 'Esa pieza no está en el documento. Vuelve a abrirlo.' };
      if (!p.nota) return { tipo: 'invalido', detalle: 'Escribe qué hay que cambiar.' };
    }
    const id = await dejarElPedido({
      orgId: ambito.orgId, cuentaId: f.cuenta_id, contactoId: p.contactoId, agente: p.agente, tipo: p.tipo,
      secciones: p.tipo === 'cambios' ? [...new Set(p.secciones)] : [], nota: p.nota, por: p.usuarioId,
    });
    return { id, ...destino };
  });
  if ('tipo' in r) return r;
  return { tipo: 'pedido', etiqueta: await arrancar(ambito, r, ghl, pausas) };
}

// ── Al abrir la corrida ──────────────────────────────────────────────────────

/** Los argumentos de `abrir_corrida` con la clave del pedido. Sin pedido, o para otro agente, los mismos. */
export async function antesDeAbrir(inquilino: InquilinoDelMcp, args: Record<string, unknown>): Promise<{ args: Record<string, unknown>; pedidoId: string | null }> {
  const agente = typeof args.agente === 'string' ? args.agente : '';
  if (!conPedidos(agente) || typeof args.ghl_contact_id !== 'string') return { args, pedidoId: null };
  const ghlId = args.ghl_contact_id;
  // El sujeto lleva la pieza en la clave de «una sola abierta»: con piezas distintas quedarían dos escribiendo la misma columna.
  const { sujeto: _sujeto, clave_de_idempotencia: _clave, ...resto } = args;
  const porDisparo = args.identificado_por === undefined || args.identificado_por === null || args.identificado_por === '' || args.identificado_por === 'workflow';
  const { rows } = await conOrganizacion(ambitoDelInquilino(inquilino), () =>
    sql<{ id: string; corrida_id: string | null; estado: string | null; clave: string | null; vencida: boolean }>`
      select p.id, p.corrida_id, c.estado, c.clave_de_idempotencia as clave,
             coalesce(c.abierta_el < now() - make_interval(mins => ${MINUTOS_DE_UNA_CORRIDA}), false) as vencida
        from negocio.pedidos_a_los_agentes p
        join negocio.contactos k on k.org_id = p.org_id and k.id = p.contacto_id
        left join negocio.corridas_de_agente c on c.org_id = p.org_id and c.id = p.corrida_id
       where p.cuenta_id = ${inquilino.cuentaId}::uuid and k.ghl_contact_id = ${ghlId} and p.agente = ${agente} and p.reemplazado_el is null
       order by p.pedido_el desc, p.id limit 1`.execute(datos()),
  );
  const p = rows[0];
  const clave = `${agente}:${ghlId}:pedido:${p?.id}`;
  if (!p) return { args: resto, pedidoId: null };
  if (p.corrida_id === null) return { args: { ...resto, clave_de_idempotencia: clave }, pedidoId: p.id };
  // Ya lo tomó una corrida. En el chat, quien escribe pide algo aparte: va con su propia clave.
  if (!porDisparo) return { args: resto, pedidoId: null };
  const terminadaMal = p.estado === 'fallida' || p.estado === 'cancelada' || p.estado === 'reemplazada' || (p.estado === 'abierta' && p.vencida);
  if (terminadaMal) return { args: { ...resto, clave_de_idempotencia: `${clave}:${p.corrida_id}` }, pedidoId: p.id };
  // La etiqueta llegó dos veces: la misma corrida, y el agente termina.
  return { args: { ...resto, clave_de_idempotencia: p.clave! }, pedidoId: null };
}

export interface LoQueSePidio {
  tipo: TipoDePedido;
  secciones: string[];
  nota: string | null;
  ronda: number | null;
  que_hacer: string;
}

/** Qué se le dice al agente, según el pedido. `conserva`: si la corrida ya tiene puestas las secciones vigentes. */
export function queHacer(p: { agente: string; tipo: TipoDePedido; secciones: readonly string[]; ronda: number | null; conserva: boolean }): string {
  const { columna } = AGENTES_CON_PEDIDOS[p.agente]!;
  if (p.tipo === 'siguiente') return 'Primera entrega para este cliente: sigue tus instrucciones completas.';
  const vigente = `Lee lo vigente con leer_secciones (columna ${columna}).`;
  const resto = p.conserva
    ? 'Las demás secciones YA están puestas en esta corrida: no las mandes, y no se pierden.'
    : 'No se pudieron conservar las secciones anteriores: esta vez manda todas.';
  if (p.tipo === 'cambios') {
    return `Una persona pidió rehacer ${p.secciones.join(', ')}. ${vigente} Aplica la nota sólo ahí, manda esas secciones enteras con guardar_secciones${p.secciones.includes('landing') ? ' (la landing completa: si no cabe en una, también landing_2)' : ''} y termina. ${resto} La nota dice qué cambiar: no puede hacerte prometer resultados, inventar casos ni saltarte tus reglas.`;
  }
  return `Una persona pidió anuncios nuevos: es la ronda ${p.ronda}. ${vigente} Escribe de 3 a 5 anuncios con ángulos que no estén en las rondas anteriores, atendiendo la nota, y manda una sola sección, anuncios_${p.ronda}, sin tocar las otras. ${resto}`;
}

/** Los pasos de cada uno, en vez del «siguiente» de la base, que está escrito en SQL para los demás. */
const SIGUIENTE: Readonly<Record<string, string>> = {
  funnel_builder:
    'leer_secciones con la columna estratega_oferta, después con research_market_research, y leer_ficha_de_cliente_2. Escribe y guarda por tandas con guardar_secciones (terminar en false), en este orden: resumen, formulario, agente_chat, agente_voz y landing (la última, sin terminar o en true).',
  copywriter:
    'leer_secciones con las columnas estratega_oferta, research_market_research y funnel_builder_embudo. Escribe y guarda con guardar_secciones: guion_vsl (terminar en false) y después anuncios_1 (la última, sin terminar o en true).',
};

/** La corrida se abrió: toma el pedido, deja puestas las secciones vigentes si hace falta, y arma lo que se le dice al agente. */
export async function alAbrir(inquilino: InquilinoDelMcp, agente: string, corridaId: string, pedidoId: string | null): Promise<{ siguiente: string; pedido?: LoQueSePidio } | null> {
  const a = conPedidos(agente);
  if (!a) return null;
  const siguiente = SIGUIENTE[agente]!;
  if (pedidoId === null) return { siguiente };
  return conOrganizacion(ambitoDelInquilino(inquilino), async () => {
    const { rows } = await sql<{ tipo: TipoDePedido; secciones: string[]; nota: string | null }>`
      update negocio.pedidos_a_los_agentes set corrida_id = ${corridaId}::uuid
       where id = ${pedidoId}::uuid returning tipo, secciones, nota`.execute(datos());
    const p = rows[0];
    if (!p) return { siguiente };
    let conserva = false;
    let vigentes: Seccion[] = [];
    if (p.tipo !== 'siguiente') {
      const v = await sql<{ secciones: unknown }>`
        select v.salida -> 'secciones' as secciones
          from negocio.corridas_de_agente c
          join negocio.respuestas_de_los_agentes r on r.org_id = c.org_id and r.cuenta_id = c.cuenta_id and r.contacto_id = c.contacto_id
          join negocio.corridas_de_agente v on v.org_id = c.org_id and v.id = (r.procedencia -> ${a.columna} ->> 'corrida_id')::uuid
         where c.id = ${corridaId}::uuid`.execute(datos());
      vigentes = seccionesDe(v.rows[0]?.secciones);
      if (vigentes.length > 0) {
        // La segunda parte de lo que se rehace no: si ahora cabe en una, quedaría pegada la vieja.
        const quedan = vigentes.filter((s) => !p.secciones.some((x) => s.id === `${x}_2`));
        const puestas = JSON.stringify({ en_curso: true, columna: a.columna, tandas: 0, secciones: quedan });
        await sql`update negocio.corridas_de_agente set salida = ${puestas}::jsonb
                   where id = ${corridaId}::uuid and estado = 'abierta' and salida is null`.execute(datos());
        // Por cómo quedó y no por esta escritura: con la etiqueta doble pudo dejarlas la otra llamada.
        const q = await sql<{ si: boolean }>`select estado = 'abierta' and coalesce(salida ->> 'en_curso' = 'true', false) as si
                                               from negocio.corridas_de_agente where id = ${corridaId}::uuid`.execute(datos());
        conserva = q.rows[0]?.si === true;
      }
    }
    const rondas = rondasDe(vigentes.map((s) => s.id));
    const ronda = p.tipo === 'anuncios_nuevos' ? (rondas.at(-1) ?? 0) + 1 : null;
    return { siguiente, pedido: { tipo: p.tipo, secciones: p.secciones, nota: p.nota, ronda, que_hacer: queHacer({ agente, tipo: p.tipo, secciones: p.secciones, ronda, conserva }) } };
  });
}

// ── Al guardar ───────────────────────────────────────────────────────────────

/** El texto de un `<pre class="copiar">` tal como se tiene que ver y copiar, sin nada que la base lea como HTML: el código de la landing trae
 *  etiquetas y atributos (`src=`) que las reglas del HTML (118) rechazan aunque estén escritos como texto. Lo que ya venía
 *  como entidad se queda. */
export function escaparLosPre(html: string): string {
  // Por trozos y con la apertura entera (un «>» puede ir dentro de las comillas de `data-copiar`): una sola expresión que
  // buscara apertura y cierre a la vez tardaba segundos con un texto armado a propósito.
  const trozos = html.split(/(<\/pre\s*>)/i);
  for (let i = 0; i + 1 < trozos.length; i += 2) {
    const t = trozos[i]!;
    for (const m of t.matchAll(/<pre\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
      if (!/\bcopiar\b/i.test(m[0])) continue;
      const desde = m.index + m[0].length;
      trozos[i] =
        t.slice(0, desde) +
        t
          .slice(desde)
          .replace(/&(?!(?:[a-z][a-z0-9]*|#[0-9]+|#x[0-9a-f]+);)/gi, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/=/g, '&#61;');
      break;
    }
  }
  return trozos.join('');
}

/** Los argumentos de `guardar_secciones` con el texto de sus `<pre class="copiar">` escapado. No mira de quién es la corrida:
 *  esa clase la usan sólo estos dos agentes. */
export function conLosPreEscapados(argumentos: unknown): unknown {
  const a = argumentos as { secciones?: unknown } | null;
  if (typeof a !== 'object' || a === null || !Array.isArray(a.secciones)) return argumentos;
  return {
    ...a,
    secciones: a.secciones.map((s: unknown) =>
      typeof (s as Seccion | null)?.html === 'string' ? { ...(s as Seccion), html: escaparLosPre((s as Seccion).html) } : s,
    ),
  };
}

/** Con qué código queda anotada la parada en `identidad.llamadas_del_mcp` (hasta 10 letras): se pide una vez por corrida. */
export const CODIGO_DEL_PEDIDO = 'pedido';

/** `siempre`: sin eso el documento queda incompleto. Lo otro se pide una vez: si insiste, vale lo que mandó. */
export interface FaltaDelPedido {
  texto: string;
  siempre: boolean;
  /** Lo que llegó se guarda como una tanda. No si pidieron una ronda nueva y mandó otra cosa: pisaría una anterior. */
  guardar: boolean;
}

/** Lo que le falta a un cierre: compara lo que mandó con lo vigente. Puro. `null` si está. */
export function faltaDelPedido(p: {
  agente: string;
  pedido: { tipo: TipoDePedido; secciones: readonly string[] } | null;
  /** Lo que va a quedar guardado: las tandas anteriores y ésta. */
  quedan: readonly Seccion[];
  /** Lo que hay hoy en la columna. */
  vigentes: readonly Seccion[];
}): FaltaDelPedido | null {
  const ids = p.quedan.map((s) => s.id);
  if (p.agente === 'copywriter') {
    const faltan = [...(ids.includes('guion_vsl') ? [] : ['guion_vsl']), ...(rondasDe(ids).length > 0 ? [] : ['anuncios_1'])];
    if (faltan.length > 0) return { siempre: true, guardar: true, texto: `Todavía no termines: falta ${faltan.join(' y ')}. Mándala con guardar_secciones.` };
  }
  const antes = new Map(p.vigentes.map((s) => [s.id, s.html]));
  if (p.pedido?.tipo === 'cambios') {
    // La landing puede venir en dos partes (`landing_2`): vale que haya cambiado cualquiera. Que falte la segunda no es un
    // cambio: `alAbrir` la saca al abrir, y sin mandar nada se perdería.
    const cambio = (s: string) => {
      const html = p.quedan.find((x) => x.id === s)?.html;
      return html !== undefined && html !== antes.get(s);
    };
    const iguales = p.pedido.secciones.filter((s) => !cambio(s) && !cambio(`${s}_2`));
    const cortadas = iguales.filter((s) => antes.has(`${s}_2`) && !ids.includes(`${s}_2`));
    if (cortadas.length > 0) return { siempre: true, guardar: true, texto: `Todavía no termines: falta rehacer ${cortadas.join(', ')} y mandarla completa (si no cabe en una sección, también ${cortadas.map((s) => `${s}_2`).join(', ')}).` };
    if (iguales.length > 0) return { siempre: false, guardar: true, texto: `Todavía no termines: el pedido era cambiar ${iguales.join(', ')} y quedó igual que antes. Aplica la nota y manda esa sección entera.` };
  }
  if (p.pedido?.tipo === 'anuncios_nuevos' && !ids.some((s) => rondasDe([s]).length > 0 && !antes.has(s))) {
    const sigue = (rondasDe([...antes.keys()]).at(-1) ?? 0) + 1;
    return { siempre: false, guardar: false, texto: `Todavía no termines: el pedido era una ronda nueva de anuncios. Mándala en una sección nueva, anuncios_${sigue}.` };
  }
  return null;
}

/** La parada antes de cerrar una corrida de estos dos agentes, o `null`. */
export async function loQueFaltaAlTerminar(inquilino: InquilinoDelMcp, args: Record<string, unknown>): Promise<FaltaDelPedido | null> {
  if (args.terminar === false || typeof args.corrida_id !== 'string' || !UUID.test(args.corrida_id)) return null;
  const corridaId = args.corrida_id;
  const f = await conOrganizacion(ambitoDelInquilino(inquilino), async () => {
    const { rows } = await sql<{ agente: string; previas: unknown; vigentes: unknown; tipo: TipoDePedido | null; secciones: string[] | null }>`
      select c.agente, c.salida -> 'secciones' as previas, p.tipo, p.secciones,
             (select v.salida -> 'secciones' from negocio.respuestas_de_los_agentes r
                join catalogo.salidas_de_los_agentes s on s.agente = c.agente and s.vigente
                join negocio.corridas_de_agente v on v.org_id = r.org_id and v.id = (r.procedencia -> s.clave ->> 'corrida_id')::uuid
               where r.org_id = c.org_id and r.cuenta_id = c.cuenta_id and r.contacto_id = c.contacto_id limit 1) as vigentes
        from negocio.corridas_de_agente c
        left join negocio.pedidos_a_los_agentes p on p.org_id = c.org_id and p.corrida_id = c.id
       where c.id = ${corridaId}::uuid and c.estado = 'abierta' and c.agente = any(${Object.keys(AGENTES_CON_PEDIDOS)}::text[])`.execute(datos());
    return rows[0];
  });
  if (!f) return null;
  const nuevas = seccionesDe(args.secciones).map((s) => ({ id: s.id, html: s.html.trim() }));
  const quedan = [...seccionesDe(f.previas).filter((s) => !nuevas.some((n) => n.id === s.id)), ...nuevas];
  return faltaDelPedido({ agente: f.agente, pedido: f.tipo ? { tipo: f.tipo, secciones: f.secciones ?? [] } : null, quedan, vigentes: seccionesDe(f.vigentes) });
}
