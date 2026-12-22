// Los mínimos de evidencia del Research, contados por el servidor al guardar los dolores (2026-12-22).
//
// ═══════════════════════════════════════════════════════════════════════════════
// POR QUÉ
//
// El método pide una cantidad de fuentes para los dolores, y el agente la incumplía: en la prueba real de nivel 2 usó un
// tercio de su tope, no leyó un hilo donde los compradores hablaban de su problema, y ningún dolor quedó confirmado. La
// estrategia se arma sobre eso. Una regla más en un texto no alcanza: acá se cuenta lo que registró de verdad
// (`negocio.fuentes_publicas`), no lo que dice que hizo.
//
// Se pide UNA vez por corrida. Si vuelve sin llegar, se acepta: hay mercados sin más evidencia, y un informe que declara lo
// que le faltó vale más que una corrida fallida. No gasta los cinco rechazos de la base (`agentes._rechazar`), que son para
// el HTML.
//
// Y una segunda parada, también una vez: si marca un dolor como CONFIRMADO, el servidor le devuelve el texto de sus propias
// fuentes para que mire si de verdad lo dicen. En la segunda corrida de la misma prueba confirmó «no atienden la llegada»
// con cuatro reseñas, y una era del aire acondicionado y otra de unas obras. Si una cita describe un dolor no lo puede
// decidir una cuenta; lo que sí se puede garantizar es que lo decida con el texto delante y no de memoria.
//
// Sólo para una empresa que no es ARIA, como el resto de sus reglas (`reglasDeLaEmpresa.ts`).
// ═══════════════════════════════════════════════════════════════════════════════

import { sql } from 'kysely';
import type { Trx } from '../datos/capa.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { ambitoDelInquilino, type InquilinoDelMcp } from './inquilino.ts';

/** Con qué código queda anotado el pedido en `identidad.llamadas_del_mcp` (hasta 10 letras): así se sabe que ya se pidió. */
export const CODIGO_DE_LOS_MINIMOS = 'minimos';
/** El de la revisión de las citas de un dolor confirmado. */
export const CODIGO_DE_LAS_CITAS = 'citas';
/** Cuánto de cada fuente se le devuelve, y cuántas: que entre en una respuesta. */
const LARGO_DE_LA_CITA = 320;
const TOPE_DE_CITAS = 25;

/** Dónde habla la gente. Una ficha de Google Maps, un anuncio o la web de un competidor no son una queja. */
export const DONDE_SE_QUEJAN: readonly string[] = ['google_resena', 'facebook', 'instagram', 'tiktok', 'youtube', 'foro'];
export const MINIMO_DE_FUENTES = 6;
export const MINIMO_DE_LUGARES = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lo que falta, para el agente, según los tipos de las fuentes que registró (uno por fuente). `null` si alcanza. */
export function loQueFalta(tipos: readonly string[]): string | null {
  const quejas = tipos.filter((t) => DONDE_SE_QUEJAN.includes(t));
  const lugares = new Set(quejas);
  if (quejas.length >= MINIMO_DE_FUENTES && lugares.size >= MINIMO_DE_LUGARES) return null;
  const sinUsar = DONDE_SE_QUEJAN.filter((t) => !lugares.has(t));
  return [
    `Todavía no guardes los dolores: registraste ${quejas.length} fuente(s) donde habla la gente, de ${lugares.size} lugar(es) distinto(s), y el mínimo es ${MINIMO_DE_FUENTES} fuentes de ${MINIMO_DE_LUGARES} lugares.`,
    `Sin usar: ${sinUsar.join(', ')}.`,
    'Sigue investigando la pregunta 2 en esta misma corrida: lee completos los hilos y publicaciones que ya encontraste donde habla quien compra, y corre las fuentes sin usar que apliquen (el tope es de 25 ejecuciones de Apify).',
    'Registra cada hallazgo con registrar_fuente_publica y vuelve a llamar guardar_secciones.',
    'No falles la corrida por esto. Se pide una sola vez: si después de buscar no hay más, guarda igual y escribe en los dolores qué fuentes corriste, cuáles no devolvieron nada y qué faltó.',
  ].join(' ');
}

export interface FuenteRegistrada {
  id: string;
  tipo: string;
  extracto: string;
}

/** Las fuentes de quien habla, para que el agente compruebe lo que marcó como confirmado. `null` si no confirmó nada. */
export function citasPorComprobar(html: string, fuentes: readonly FuenteRegistrada[]): string | null {
  if (!/class\s*=\s*["']?[^"'>]*\bconfirmado\b/i.test(html)) return null;
  const quejas = fuentes.filter((f) => DONDE_SE_QUEJAN.includes(f.tipo));
  const lista = quejas.slice(0, TOPE_DE_CITAS).map((f) => {
    const t = f.extracto.replace(/\s+/g, ' ').trim();
    return `publica:${f.id} (${f.tipo}): ${t.length > LARGO_DE_LA_CITA ? `${t.slice(0, LARGO_DE_LA_CITA)}…` : t}`;
  });
  return [
    'Antes de guardar, comprueba cada dolor que marcaste como confirmado. Abajo está el texto de tus fuentes tal como lo registraste.',
    'Una fuente cuenta para un dolor sólo si SU TEXTO describe ESE dolor. No cuenta si se queja de otra cosa (el aire acondicionado, una obra), si da un consejo, si ofrece el servicio o si el parecido lo pones tú. Varias reseñas del mismo negocio son una sola voz.',
    'Confirmado = 3 o más que lo dicen, de 2 lugares distintos. Si no llega, es hipótesis viva, aunque sea el dolor crítico.',
    'Corrige el veredicto, los números («N reseñas»), las referencias de la tabla y el dolor crítico, y vuelve a llamar guardar_secciones. Si después de mirarlo todo está bien, guarda igual. No falles la corrida por esto: se pide una sola vez.',
    ...lista,
  ].join('\n');
}

export interface ParadaDelResearch {
  codigo: typeof CODIGO_DE_LOS_MINIMOS | typeof CODIGO_DE_LAS_CITAS;
  texto: string;
}

/** Lo que hay que mirar antes de guardar los dolores de un Research de la empresa, en orden. Vacío si no hay nada. */
export async function paradasDelResearch(inquilino: InquilinoDelMcp, args: Record<string, unknown>): Promise<ParadaDelResearch[]> {
  if (inquilino.esDeLaPrincipal || typeof args.corrida_id !== 'string' || !UUID.test(args.corrida_id)) return [];
  const secciones = Array.isArray(args.secciones) ? args.secciones : [];
  const dolores = secciones.find((s) => (s as { id?: unknown } | null)?.id === 'dolores') as { html?: unknown } | undefined;
  if (!dolores) return [];
  const corridaId = args.corrida_id;
  const fila = await conOrganizacion(ambitoDelInquilino(inquilino), async () => {
    const { rows } = await sql<{ fuentes: FuenteRegistrada[] }>`
      select coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'tipo', f.tipo, 'extracto', f.extracto) order by f.observada_el, f.id)
                         from negocio.fuentes_publicas f where f.corrida_id = c.id), '[]'::jsonb) as fuentes
        from negocio.corridas_de_agente c
       where c.id = ${corridaId}::uuid and c.agente = 'research' and c.estado = 'abierta'`.execute(datos());
    return rows[0];
  });
  if (!fila) return [];
  const paradas: ParadaDelResearch[] = [];
  const falta = loQueFalta(fila.fuentes.map((f) => f.tipo));
  if (falta !== null) paradas.push({ codigo: CODIGO_DE_LOS_MINIMOS, texto: falta });
  const citas = typeof dolores.html === 'string' ? citasPorComprobar(dolores.html, fila.fuentes) : null;
  if (citas !== null) paradas.push({ codigo: CODIGO_DE_LAS_CITAS, texto: citas });
  return paradas;
}

/** La primera parada que todavía no se le pidió en esta corrida, o `null` si ya se pidieron todas. */
export async function laQueToca(db: Trx, conexionId: string, corridaId: string, paradas: readonly ParadaDelResearch[]): Promise<ParadaDelResearch | null> {
  if (paradas.length === 0) return null;
  const pedidas = await db
    .selectFrom('llamadas_del_mcp')
    .select('codigo')
    .where('conexion_id', '=', conexionId)
    .where('corrida_id', '=', corridaId)
    .where('codigo', 'in', [CODIGO_DE_LOS_MINIMOS, CODIGO_DE_LAS_CITAS])
    .execute();
  return paradas.find((p) => !pedidas.some((x) => x.codigo === p.codigo)) ?? null;
}
