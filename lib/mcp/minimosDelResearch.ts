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
// el HTML. Sólo para una empresa que no es ARIA, como el resto de sus reglas (`reglasDeLaEmpresa.ts`).
// ═══════════════════════════════════════════════════════════════════════════════

import { sql } from 'kysely';
import type { Trx } from '../datos/capa.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { ambitoDelInquilino, type InquilinoDelMcp } from './inquilino.ts';

/** Con qué código queda anotado el pedido en `identidad.llamadas_del_mcp` (hasta 10 letras): así se sabe que ya se pidió. */
export const CODIGO_DE_LOS_MINIMOS = 'minimos';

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

/** Si esta llamada a `guardar_secciones` trae los dolores de un Research de la empresa sin los mínimos, qué falta. */
export async function minimosPendientes(inquilino: InquilinoDelMcp, args: Record<string, unknown>): Promise<string | null> {
  if (inquilino.esDeLaPrincipal || typeof args.corrida_id !== 'string' || !UUID.test(args.corrida_id)) return null;
  const secciones = Array.isArray(args.secciones) ? args.secciones : [];
  if (!secciones.some((s) => (s as { id?: unknown } | null)?.id === 'dolores')) return null;
  const corridaId = args.corrida_id;
  const fila = await conOrganizacion(ambitoDelInquilino(inquilino), async () => {
    const { rows } = await sql<{ tipos: string[] }>`
      select coalesce((select array_agg(f.tipo::text) from negocio.fuentes_publicas f where f.corrida_id = c.id), '{}') as tipos
        from negocio.corridas_de_agente c
       where c.id = ${corridaId}::uuid and c.agente = 'research' and c.estado = 'abierta'`.execute(datos());
    return rows[0];
  });
  return fila ? loQueFalta(fila.tipos) : null;
}

/** Si ya se le pidieron los mínimos en esta corrida. */
export async function yaSePidieron(db: Trx, conexionId: string, corridaId: string): Promise<boolean> {
  const f = await db
    .selectFrom('llamadas_del_mcp')
    .select('id')
    .where('conexion_id', '=', conexionId)
    .where('corrida_id', '=', corridaId)
    .where('codigo', '=', CODIGO_DE_LOS_MINIMOS)
    .limit(1)
    .executeTakeFirst();
  return f !== undefined;
}
