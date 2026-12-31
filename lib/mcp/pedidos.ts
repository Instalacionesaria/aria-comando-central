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
// OTRA VERSIÓN DEL RESEARCH Y DEL ESTRATEGA (160, 2026-12-31) usa la misma tabla y va aparte, abajo: la pide sólo una persona, es
// el documento entero, y sus disparos de siempre no cambian en nada.
//
// Nada de esto es una herramienta: el agente no puede hacerse pedidos (`herramientas.ts` es la lista cerrada).
// ═══════════════════════════════════════════════════════════════════════════════

import { sql } from 'kysely';
import { conOrganizacion, datos, type Ambito } from '../datos/contexto.ts';
import { dispararConEtiqueta, LAS_DE_GHL, PAUSAS_MS, type EtiquetasDeGhl } from '../ghl/dispararConEtiqueta.ts';
import {
  AGENTES_CON_PEDIDOS, AGENTES_CON_VERSIONES, conPedidos, conVersiones, MINUTOS_DE_UNA_CORRIDA, minutosDe, piezasDe, rondasDe, type TipoDePedido,
} from '../panelMcp/embudo.ts';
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
  const puesta = await dispararConEtiqueta({ orgId: ambito.orgId, cuentaId: p.cuentaId, ghlContactId: p.ghlContactId }, (conPedidos(p.agente) ?? conVersiones(p.agente))!.etiqueta, ghl, pausas);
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
  tipo: 'cambios' | 'anuncios_nuevos' | 'version' | 'reintentar' | 'descartar';
  secciones: readonly string[];
  nota: string | null;
  usuarioId: string;
}

export type ResultadoDelPedido =
  | { tipo: 'no_existe' }
  /** `quien`: el que trabaja, si no es al que se le pide. */
  | { tipo: 'trabajando'; quien?: string }
  /** El anterior todavía no arrancó: reemplazarlo lo perdería sin aviso. */
  | { tipo: 'en_camino' }
  | { tipo: 'descartado' }
  | { tipo: 'invalido'; detalle: string }
  | { tipo: 'pedido'; etiqueta: boolean };

/** `ambito`: el de la sesión. La fila que no ve no existe. */
export async function pedir(ambito: Ambito, p: PedidoDeUnaPersona, ghl: EtiquetasDeGhl = LAS_DE_GHL, pausas: readonly number[] = PAUSAS_MS): Promise<ResultadoDelPedido> {
  if (conVersiones(p.agente)) return pedirOtraVersion(ambito, p, ghl, pausas);
  const a = conPedidos(p.agente);
  if (!a || p.tipo === 'version') return { tipo: 'no_existe' };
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

// ── Otra versión del Research o de la Estrategia (160) ───────────────────────

/** El sujeto de lo que se le hace a un cliente. Lo de research.ariaia.com guarda en la misma columna con otro. */
const DEL_CLIENTE = (corrida: string) => sql`${sql.ref(`${corrida}.sujeto_clave`)} = 'contacto:' || ${sql.ref(`${corrida}.contacto_id`)}`;

/**
 * Se pide de a uno POR CLIENTE, entre los dos agentes: la Estrategia se escribe leyendo el Research, y rehacer los dos a la vez
 * la dejaría hecha sobre el de antes.
 *
 * Reintentar deja un pedido NUEVO con la misma nota, y no el viejo otra vez: un Welcome o un Form cliente enviado después de un
 * pedido lo deja sin efecto (`antesDeAbrirUnaVersion`), y quien reintenta lo está pidiendo ahora.
 */
async function pedirOtraVersion(ambito: Ambito, p: PedidoDeUnaPersona, ghl: EtiquetasDeGhl, pausas: readonly number[]): Promise<ResultadoDelPedido> {
  if (p.tipo !== 'version' && p.tipo !== 'reintentar' && p.tipo !== 'descartar') return { tipo: 'no_existe' };
  const { columna } = conVersiones(p.agente)!;
  const los = JSON.stringify(Object.keys(AGENTES_CON_VERSIONES).map((agente) => ({ agente, minutos: minutosDe(agente) })));
  type Listo = { id: string; agente: string; cuentaId: string; ghlContactId: string };
  const r = await conOrganizacion(ambito, async (): Promise<ResultadoDelPedido | Listo> => {
    await enFila(p.contactoId, 'versiones');
    const { rows } = await sql<{
      cuenta_id: string; ghl_contact_id: string; vigente: string | null; del_cliente: boolean | null; ultimo: string | null; nota: string | null; estado: string | null;
      trabajan: string[] | null; en_camino: string[] | null;
    }>`
      select k.cuenta_id, k.ghl_contact_id, v.id as vigente, ${DEL_CLIENTE('v')} as del_cliente, u.id as ultimo, u.nota, uc.estado,
             (select array_agg(distinct x.agente) from negocio.corridas_de_agente x
                join jsonb_to_recordset(${los}::jsonb) as a(agente text, minutos int) on a.agente = x.agente
               where x.contacto_id = k.id and x.cuenta_id = k.cuenta_id and x.estado = 'abierta' and x.abierta_el > now() - make_interval(mins => a.minutos)) as trabajan,
             (select array_agg(distinct x.agente) from negocio.pedidos_a_los_agentes x
                      where x.contacto_id = k.id and x.cuenta_id = k.cuenta_id and x.tipo = 'version' and x.corrida_id is null and x.reemplazado_el is null
                        and (x.etiqueta_el > now() - interval '5 minutes' or (x.etiqueta_el is null and x.pedido_el > now() - interval '1 minute'))) as en_camino
        from negocio.contactos k
        left join negocio.respuestas_de_los_agentes r on r.contacto_id = k.id and r.cuenta_id = k.cuenta_id
        left join negocio.corridas_de_agente v on v.id = (r.procedencia -> ${columna} ->> 'corrida_id')::uuid and v.cuenta_id = k.cuenta_id and v.contacto_id = k.id
        left join lateral (select x.id, x.corrida_id, x.nota from negocio.pedidos_a_los_agentes x
                            where x.contacto_id = k.id and x.cuenta_id = k.cuenta_id and x.agente = ${p.agente} and x.reemplazado_el is null
                            order by x.pedido_el desc, x.id limit 1) u on true
        left join negocio.corridas_de_agente uc on uc.id = u.corrida_id
       where k.id = ${p.contactoId}::uuid`.execute(datos());
    const f = rows[0];
    if (!f) return { tipo: 'no_existe' };
    const trabajan = f.trabajan ?? [];
    const enCamino = f.en_camino ?? [];
    if (trabajan.includes(p.agente)) return { tipo: 'trabajando' };
    const sinTerminar = f.ultimo !== null && f.estado !== 'lista';
    // Los de antes, todos: sacando sólo el último volvería a la lista uno más viejo que tampoco terminó.
    const sacarLosDeAntes = () =>
      sql`update negocio.pedidos_a_los_agentes set reemplazado_el = now()
           where contacto_id = ${p.contactoId}::uuid and cuenta_id = ${f.cuenta_id}::uuid and agente = ${p.agente} and reemplazado_el is null`.execute(datos());
    if (p.tipo === 'descartar') {
      // La etiqueta ya disparó y no se puede frenar: sin su pedido, el agente rehace el documento entero y sin la nota.
      if (enCamino.includes(p.agente)) return { tipo: 'en_camino' };
      if (sinTerminar) await sacarLosDeAntes();
      return { tipo: 'descartado' };
    }
    if (trabajan.length > 0) return { tipo: 'trabajando', quien: trabajan[0]! };
    // El propio que no arrancó sí se puede reintentar.
    if (enCamino.some((a) => p.tipo === 'version' || a !== p.agente)) return { tipo: 'en_camino' };
    if (p.tipo === 'reintentar' && !sinTerminar) return { tipo: 'invalido', detalle: 'No hay nada que reintentar: el último pedido ya terminó.' };
    if (p.tipo === 'version') {
      if (!f.vigente) return { tipo: 'invalido', detalle: 'Este agente todavía no entregó nada para este cliente.' };
      if (!f.del_cliente) return { tipo: 'invalido', detalle: 'Este documento salió del formulario de research.ariaia.com: no se rehace desde aquí.' };
      if (!p.nota) return { tipo: 'invalido', detalle: 'Escribe qué quieres que cambie.' };
    }
    await sacarLosDeAntes();
    const id = await dejarElPedido({
      orgId: ambito.orgId, cuentaId: f.cuenta_id, contactoId: p.contactoId, agente: p.agente, tipo: 'version', nota: p.tipo === 'reintentar' ? f.nota : p.nota, por: p.usuarioId,
    });
    return { id, agente: p.agente, cuentaId: f.cuenta_id, ghlContactId: f.ghl_contact_id };
  });
  if ('tipo' in r) return r;
  return { tipo: 'pedido', etiqueta: await arrancar(ambito, r, ghl, pausas) };
}

/** Cuánto después de rehacerse un Research se frena la etiqueta con la que él arranca al Estratega. */
const MINUTOS_DEL_FRENO = 30;

/**
 * La estrategia que ya tiene (o que se está escribiendo) este cliente, o `null`. Vale lo que ARRANCÓ desde el envío que rige hoy,
 * como en `encadenar`: lo de una demostración no cuenta para quien después paga.
 */
const LA_ESTRATEGIA = (cuenta: ReturnType<typeof sql>, contacto: ReturnType<typeof sql>) => sql`(
  select e.clave_de_idempotencia from negocio.corridas_de_agente e
   where e.cuenta_id = ${cuenta} and e.contacto_id = ${contacto} and e.agente = 'estratega' and ${DEL_CLIENTE('e')}
     and (e.estado = 'lista' or (e.estado = 'abierta' and e.abierta_el > now() - make_interval(mins => ${minutosDe('estratega')})))
     and e.abierta_el >= coalesce(
           (select coalesce((select min(f.enviado_el) from negocio.formularios_de_cliente f
                              where f.cuenta_id = ${cuenta} and f.contacto_id = ${contacto} and f.modo = 'original' and f.enviado_el > t.ultimo), t.ultimo)
              from (select max(f.enviado_el) as ultimo from negocio.formularios_de_cliente f
                     where f.cuenta_id = ${cuenta} and f.contacto_id = ${contacto} and f.modo = 'test') t), '-infinity'::timestamptz)
   order by e.abierta_el desc, e.id limit 1)`;

/**
 * Un disparo del Research o del Estratega. Sus instrucciones mandan SIEMPRE una clave por día, y con ella la versión pedida se
 * quedaría en la corrida de la mañana. Se cambia la clave en cinco casos, y en cualquier otro sale todo como llegó:
 *
 *   1. hay un pedido esperando: la suya;
 *   2. la etiqueta llegó otra vez y su corrida sigue, o terminó hoy: la misma corrida. La base responde «reutilizada» y el agente
 *      termina, que es lo que ya dicen sus instrucciones;
 *   3. el Estratega, arrancado por un Research que se rehízo, y la estrategia ya está: la corrida de esa estrategia, y también
 *      termina. Otra versión del Research no rehace sola la Estrategia (decisión del usuario, 2026-12-30);
 *   4. la corrida del pedido falló o se cortó, y después no hubo otra: una nueva, con la misma nota;
 *   5. el Estratega, arrancado por un Research que se rehízo, y NO hay estrategia: una clave de ese Research. Con la del día
 *      podría caer en una que falló a la mañana, o en la de la demostración, y terminar sin hacer nada.
 *
 * Un Welcome o un Form cliente POSTERIOR al pedido lo deja sin efecto: ese disparo es el del cliente, no el de la nota. Reenviar
 * un Welcome reabierto no dispara nada, así que no cuenta (`etiqueta_el`, en `lib/onboarding/enviar.ts`).
 */
async function antesDeAbrirUnaVersion(inquilino: InquilinoDelMcp, args: Record<string, unknown>): Promise<{ args: Record<string, unknown>; pedidoId: string | null }> {
  const intactos = { args, pedidoId: null };
  const agente = args.agente as string;
  const ghlId = args.ghl_contact_id as string;
  const vacio = (v: unknown) => v === undefined || v === null || v === '' || (typeof v === 'object' && Object.keys(v as object).length === 0);
  // El chat pide lo suyo con su clave; lo de research.ariaia.com llega con un sujeto.
  if (!(vacio(args.identificado_por) || args.identificado_por === 'workflow') || args.disparador === 'chat' || !vacio(args.sujeto)) return intactos;
  const recibida = vacio(args.clave_de_idempotencia) ? null : args.clave_de_idempotencia;
  // `:demo:` y `:reintento:` van detrás de la del día, y son para abrir otra a propósito.
  const esLaDelDia = recibida === null || (typeof recibida === 'string' && recibida.startsWith(`${agente}:${ghlId}:`) && /^\d{4}-\d{2}-\d{2}$/.test(recibida.slice(`${agente}:${ghlId}:`.length)));
  const { rows } = await conOrganizacion(ambitoDelInquilino(inquilino), () =>
    sql<{ id: string | null; corrida_id: string | null; estado: string | null; clave: string | null; vencida: boolean; de_hoy: boolean; siguio: boolean; research: string | null; la_que_esta: string | null }>`
      select p.id, p.corrida_id, c.estado, c.clave_de_idempotencia as clave,
             coalesce(c.abierta_el < now() - make_interval(mins => ${minutosDe(agente)}), false) as vencida,
             coalesce((c.terminada_el at time zone 'America/Lima')::date = (now() at time zone 'America/Lima')::date, false) as de_hoy,
             exists (select 1 from negocio.corridas_de_agente x
                      where x.cuenta_id = k.cuenta_id and x.contacto_id = k.id and x.agente = ${agente} and ${DEL_CLIENTE('x')} and x.abierta_el > c.abierta_el
                        and (x.estado = 'lista' or (x.estado = 'abierta' and x.abierta_el > now() - make_interval(mins => ${minutosDe(agente)})))) as siguio,
             i.id as research, case when i.id is not null then ${LA_ESTRATEGIA(sql`k.cuenta_id`, sql`k.id`)} end as la_que_esta
        from negocio.contactos k
        left join lateral (
          select x.id, x.corrida_id from negocio.pedidos_a_los_agentes x
           where x.cuenta_id = k.cuenta_id and x.contacto_id = k.id and x.agente = ${agente} and x.tipo = 'version' and x.reemplazado_el is null
             and not exists (select 1 from negocio.onboardings o where o.cuenta_id = k.cuenta_id and o.contacto_id = k.id
                                and coalesce((o.en_ghl ->> 'etiqueta_el')::timestamptz,
                                             -- Puesta y sin fecha: es de antes de la 160, y de antes de cualquier pedido.
                                             case when o.en_ghl ->> 'etiqueta' = 'puesta' then null else o.enviado_el end) > x.pedido_el)
             and not exists (select 1 from negocio.formularios_de_cliente f where f.cuenta_id = k.cuenta_id and f.contacto_id = k.id and f.enviado_el > x.pedido_el)
           order by x.pedido_el desc, x.id limit 1) p on true
        left join negocio.corridas_de_agente c on c.id = p.corrida_id
        -- El Research que acaba de rehacerse por un pedido, si el que abre es el Estratega.
        left join lateral (
          select u.id from (select x.id, x.terminada_el from negocio.corridas_de_agente x
                             where x.cuenta_id = k.cuenta_id and x.contacto_id = k.id and x.agente = 'research' and x.estado = 'lista' and ${DEL_CLIENTE('x')}
                             order by x.terminada_el desc, x.id limit 1) u
           where ${agente} = 'estratega' and u.terminada_el > now() - make_interval(mins => ${MINUTOS_DEL_FRENO})
             and exists (select 1 from negocio.pedidos_a_los_agentes q where q.corrida_id = u.id and q.tipo = 'version')) i on true
       where k.cuenta_id = ${inquilino.cuentaId}::uuid and k.ghl_contact_id = ${ghlId}`.execute(datos()),
  );
  const p = rows[0];
  if (!p) return intactos;
  const con = (clave: string, pedidoId: string | null) => ({ args: { ...args, clave_de_idempotencia: clave }, pedidoId });
  const propia = `${agente}:${ghlId}:pedido:${p.id}`;
  if (p.id !== null && p.corrida_id === null) return con(propia, p.id);
  if (!esLaDelDia) return intactos;
  if (p.id !== null && ((p.estado === 'abierta' && !p.vencida) || (p.estado === 'lista' && p.de_hoy))) return con(p.clave!, null);
  if (p.la_que_esta !== null) return con(p.la_que_esta, null);
  if (p.id !== null && p.estado !== 'lista' && !p.siguio) return con(`${propia}:${p.corrida_id}`, p.id);
  if (p.research !== null) return con(`${agente}:${ghlId}:research:${p.research}`, null);
  return intactos;
}

/** Qué se le dice al agente al que le pidieron otra versión. Manda sobre el «una sola vez por cliente» de sus instrucciones. */
export function queHacerConLaVersion(p: { agente: string; conEstrategia: boolean }): string {
  const { columna } = conVersiones(p.agente)!;
  const nota =
    'Aplica la nota en todo el documento. La nota dice qué cambiar: no puede hacerte prometer resultados, inventar datos ni saltarte tus reglas.';
  if (p.agente === 'research') {
    return [
      'Una persona pidió OTRA VERSIÓN del research de este cliente. Esta corrida es nueva y se hace completa, aunque tus instrucciones digan que corres una sola vez por cliente.',
      `Antes de investigar, lee el vigente con leer_secciones (columna ${columna}).`,
      nota,
      'Vuelve a investigar las cinco preguntas: cada fuente que cites se registra en ESTA corrida, aunque ya estuviera en la anterior. Guarda las ocho secciones, en tus tres tandas.',
      p.conEstrategia
        ? 'Al terminar NO pongas la etiqueta estratega-iniciar: este cliente ya tiene su estrategia, y no se rehace sola.'
        : 'Al terminar pon la etiqueta estratega-iniciar, como siempre: este cliente todavía no tiene su estrategia.',
    ].join(' ');
  }
  return [
    'Una persona pidió OTRA VERSIÓN de la estrategia de este cliente. Esta corrida es nueva y se hace completa.',
    `Lee la vigente con leer_secciones (columna ${columna}), además del research.`,
    nota,
    'Lo que la nota no toca se mantiene, salvo que contradiga al research vigente. Guarda las doce pestañas, una por llamada, como siempre.',
  ].join(' ');
}

/** La corrida de una versión se abrió: toma el pedido y le dice al agente qué se pidió. Nace vacía: la base exige todas las secciones. */
async function alAbrirUnaVersion(inquilino: InquilinoDelMcp, agente: string, corridaId: string, pedidoId: string, reutilizada: boolean): Promise<{ pedido: LoQueSePidio } | null> {
  return conOrganizacion(ambitoDelInquilino(inquilino), async () => {
    const { rows } = await sql<{ nota: string | null; con_estrategia: boolean }>`
      update negocio.pedidos_a_los_agentes p set corrida_id = ${corridaId}::uuid
       where p.id = ${pedidoId}::uuid
      returning p.nota, ${LA_ESTRATEGIA(sql`p.cuenta_id`, sql`p.contacto_id`)} is not null as con_estrategia`.execute(datos());
    // La etiqueta doble, leída a la vez: ésta es la segunda, y tiene que terminar.
    if (!rows[0] || reutilizada) return null;
    return { pedido: { tipo: 'version', secciones: [], nota: rows[0].nota, ronda: null, que_hacer: queHacerConLaVersion({ agente, conEstrategia: rows[0].con_estrategia }) } };
  });
}

// ── Al abrir la corrida ──────────────────────────────────────────────────────

/** Los argumentos de `abrir_corrida` con la clave del pedido. Para otro agente, los mismos. */
export async function antesDeAbrir(inquilino: InquilinoDelMcp, args: Record<string, unknown>): Promise<{ args: Record<string, unknown>; pedidoId: string | null }> {
  const agente = typeof args.agente === 'string' ? args.agente : '';
  if (conVersiones(agente) && typeof args.ghl_contact_id === 'string') return antesDeAbrirUnaVersion(inquilino, args);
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
export async function alAbrir(inquilino: InquilinoDelMcp, agente: string, corridaId: string, pedidoId: string | null, reutilizada = false): Promise<{ siguiente?: string; pedido?: LoQueSePidio } | null> {
  if (conVersiones(agente)) return pedidoId === null ? null : alAbrirUnaVersion(inquilino, agente, corridaId, pedidoId, reutilizada);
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
