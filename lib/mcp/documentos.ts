// Las instrucciones y skills de los agentes, en el ARIA MCP (Paso 2): qué documento le toca a cada cliente, cómo se
// parte uno largo, qué se le entregó a cada conexión, y lo que hace el panel de ARIA (subir, borrar, restaurar).
//
// ═══════════════════════════════════════════════════════════════════════════════
// EL MÁS ESPECÍFICO GANA
//
// Un documento es un `.md` de un agente: sus instrucciones, una skill o la guía de la entrevista (Paso 3). Puede ser
// el BASE de ARIA (sin organización), el de una ORGANIZACIÓN (una agencia y todos sus clientes) o el de una CUENTA.
// Al agente le llega el más específico que tenga una versión publicada: la cuenta, si no la organización, si no el
// base. Borrar el de un cliente es volver al siguiente; la historia queda.
//
// Recibe la `Trx` de IDENTIDAD (las tres tablas de la 136 sólo las ve `app_identidad`), y la abre quien llama: el
// endpoint del MCP después de validar el token, o el panel después del portero con `mcp.administrar`.
// ═══════════════════════════════════════════════════════════════════════════════

import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import type { Trx } from '../datos/capa.ts';

export type TipoDeDocumento = 'instrucciones' | 'skill' | 'guia_de_entrevista';
export type Alcance = 'cuenta' | 'organizacion' | 'base';

/** Dónde se pide: la organización y la cuenta del cliente (o nada, para ver sólo el base). */
export interface Donde {
  orgId: string | null;
  cuentaId: string | null;
}

/** El documento que le toca a un cliente, con su versión vigente. */
export interface DocumentoVigente {
  documentoId: string;
  versionId: string;
  numero: number;
  contenido: string;
  alcance: Alcance;
}

const NOMBRE = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const AGENTE = /^[a-z][a-z0-9_]{1,59}$/;

/**
 * El tope de cada parte, en caracteres del texto ya serializado como JSON. GoHighLevel corta una respuesta larga (se
 * midió un corte cerca de 23 KB en la salida del agente); hasta medirlo en la respuesta de una herramienta (Paso 0),
 * va con margen. `MCP_TOPE_DE_PARTE` lo cambia sin redesplegar código.
 */
export function topeDeParte(): number {
  const crudo = Number(process.env.MCP_TOPE_DE_PARTE);
  return Number.isInteger(crudo) && crudo >= 2_000 && crudo <= 200_000 ? crudo : 15_000;
}

const alcanceDe = (f: { org_id: string | null; cuenta_id: string | null }): Alcance =>
  f.cuenta_id !== null ? 'cuenta' : f.org_id !== null ? 'organizacion' : 'base';

/** La versión publicada de número más alto de cada documento que aplica al cliente, del más específico al base. */
async function candidatos(db: Trx, agente: string, tipo: TipoDeDocumento, nombre: string | null, donde: Donde) {
  const { rows } = await sql<{
    documento_id: string;
    nombre: string;
    org_id: string | null;
    cuenta_id: string | null;
    version_id: string;
    numero: number;
    contenido: string;
  }>`
    select d.id as documento_id, d.nombre, d.org_id, d.cuenta_id, v.id as version_id, v.numero, v.contenido
      from identidad.documentos_de_los_agentes d
      join lateral (select x.id, x.numero, x.contenido from identidad.versiones_de_los_documentos x
                     where x.documento_id = d.id and x.estado = 'publicada'
                     order by x.numero desc limit 1) v on true
     where d.agente = ${agente} and d.tipo = ${tipo} and d.borrado_el is null
       and (${nombre}::text is null or d.nombre = ${nombre}::text)
       and ((d.org_id is null and d.cuenta_id is null)
            or (d.org_id = ${donde.orgId}::uuid and d.cuenta_id is null)
            or (d.org_id = ${donde.orgId}::uuid and d.cuenta_id = ${donde.cuentaId}::uuid))
     order by d.nombre, (d.cuenta_id is not null) desc, (d.org_id is not null) desc`.execute(db);
  return rows;
}

/** El documento que le toca al cliente: el de la cuenta, si no el de la organización, si no el base. */
export async function documentoVigente(
  db: Trx,
  agente: string,
  tipo: TipoDeDocumento,
  nombre: string,
  donde: Donde,
): Promise<DocumentoVigente | null> {
  const [f] = await candidatos(db, agente, tipo, nombre, donde);
  if (!f) return null;
  return { documentoId: f.documento_id, versionId: f.version_id, numero: f.numero, contenido: f.contenido, alcance: alcanceDe(f) };
}

/** Las skills que tiene el agente para ese cliente (cada nombre una vez, el más específico). */
export async function skillsDe(db: Trx, agente: string, donde: Donde): Promise<string[]> {
  const filas = await candidatos(db, agente, 'skill', null, donde);
  return [...new Set(filas.map((f) => f.nombre))];
}

/**
 * Parte un documento en pedazos que entran en una respuesta: primero por títulos (`## `), después por párrafos, y
 * nunca a mitad de una línea (salvo una línea que sola no entra). Mide el texto serializado como JSON, que es lo que
 * viaja. Cada parte, salvo la última, dice que hay que pedir la siguiente.
 */
export function partir(contenido: string, tope = topeDeParte()): string[] {
  const medida = (s: string) => JSON.stringify(s).length;
  const AVISO = 160; // lo que suma el aviso de «parte i de n»
  const limite = tope - AVISO;
  if (medida(contenido) <= tope) return [contenido];

  // Bloques: secciones por título; una sección que no entra, por párrafos; un párrafo que no entra, por líneas; una
  // línea que no entra, por caracteres.
  const trozar = (texto: string, separador: RegExp): string[] => texto.split(separador).filter((x) => x.length > 0);
  const bloques: string[] = [];
  for (const seccion of trozar(contenido, /(?=^## )/m)) {
    if (medida(seccion) <= limite) { bloques.push(seccion); continue; }
    for (const parrafo of trozar(seccion, /(?<=\n\n)/)) {
      if (medida(parrafo) <= limite) { bloques.push(parrafo); continue; }
      for (const linea of trozar(parrafo, /(?<=\n)/)) {
        if (medida(linea) <= limite) { bloques.push(linea); continue; }
        let resto = linea;
        while (resto.length > 0) {
          let n = Math.min(resto.length, limite);
          while (n > 1 && medida(resto.slice(0, n)) > limite) n = Math.floor(n * 0.9);
          bloques.push(resto.slice(0, n));
          resto = resto.slice(n);
        }
      }
    }
  }
  const partes: string[] = [];
  let actual = '';
  for (const b of bloques) {
    if (actual && medida(actual + b) > limite) { partes.push(actual); actual = ''; }
    actual += b;
  }
  if (actual) partes.push(actual);
  return partes;
}

/** El aviso al final de una parte que no es la última. */
export function avisoDeParte(i: number, de: number, herramienta: string): string {
  return `\n\n— Parte ${i} de ${de}. Antes de seguir, llama ${herramienta} otra vez con parte = ${i + 1}.`;
}

/** Anota una entrega: qué versión y qué parte recibió la conexión. */
export async function anotarEntrega(db: Trx, e: { conexionId: string; versionId: string; agente: string; parte: number }): Promise<void> {
  await db
    .insertInto('entregas_de_los_documentos')
    .values({ conexion_id: e.conexionId, version_id: e.versionId, agente: e.agente, parte: e.parte })
    .execute();
}

/**
 * La versión de las instrucciones que recibió la conexión para ese agente en la última hora, como la anota
 * `abrir_corrida` (`instrucciones@v7`, o `instrucciones-cuenta@v2`), o `null` si no pidió ninguna.
 */
export async function versionEntregada(db: Trx, conexionId: string, agente: string): Promise<string | null> {
  const { rows } = await sql<{ numero: number; org_id: string | null; cuenta_id: string | null }>`
    select v.numero, d.org_id, d.cuenta_id
      from identidad.entregas_de_los_documentos e
      join identidad.versiones_de_los_documentos v on v.id = e.version_id
      join identidad.documentos_de_los_agentes d on d.id = v.documento_id
     where e.conexion_id = ${conexionId}::uuid and e.agente = ${agente} and d.tipo = 'instrucciones'
       and e.entregada_el > now() - interval '1 hour'
     order by e.entregada_el desc, e.id desc
     limit 1`.execute(db);
  const f = rows[0];
  if (!f) return null;
  const alcance = alcanceDe(f);
  return `instrucciones${alcance === 'base' ? '' : `-${alcance}`}@v${f.numero}`;
}

// ─── El panel de ARIA ───────────────────────────────────────────────────────────

/** Un documento como lo lista el panel: sin el contenido. */
export interface DocumentoDelPanel {
  id: string;
  agente: string;
  tipo: TipoDeDocumento;
  nombre: string;
  alcance: Alcance;
  orgId: string | null;
  cuentaId: string | null;
  borrado: boolean;
  version: number | null;
  bytes: number | null;
  partes: number | null;
  actualizadoEl: Date | null;
}

/** Los documentos del base y, si se pide, los de esa organización y esa cuenta. */
export async function documentosDelPanel(db: Trx, donde: Donde): Promise<DocumentoDelPanel[]> {
  const { rows } = await sql<{
    id: string;
    agente: string;
    tipo: TipoDeDocumento;
    nombre: string;
    org_id: string | null;
    cuenta_id: string | null;
    borrado_el: Date | null;
    numero: number | null;
    contenido: string | null;
    bytes: number | null;
    creada_el: Date | null;
  }>`
    select d.id, d.agente, d.tipo, d.nombre, d.org_id, d.cuenta_id, d.borrado_el,
           v.numero, v.contenido, v.bytes, v.creada_el
      from identidad.documentos_de_los_agentes d
      left join lateral (select x.numero, x.contenido, x.bytes, x.creada_el from identidad.versiones_de_los_documentos x
                          where x.documento_id = d.id and x.estado = 'publicada'
                          order by x.numero desc limit 1) v on true
     where (d.org_id is null and d.cuenta_id is null)
        or (d.org_id = ${donde.orgId}::uuid and (d.cuenta_id is null or d.cuenta_id = ${donde.cuentaId}::uuid))
     order by d.agente, d.tipo, d.nombre, (d.org_id is not null), (d.cuenta_id is not null)`.execute(db);
  return rows.map((f) => ({
    id: f.id,
    agente: f.agente,
    tipo: f.tipo,
    nombre: f.nombre,
    alcance: alcanceDe(f),
    orgId: f.org_id,
    cuentaId: f.cuenta_id,
    borrado: f.borrado_el !== null,
    version: f.numero,
    bytes: f.bytes,
    partes: f.contenido === null ? null : partir(f.contenido).length,
    actualizadoEl: f.creada_el,
  }));
}

/** Lo que se pide al subir un `.md`. */
export interface Subida {
  agente: string;
  tipo: TipoDeDocumento;
  nombre: string;
  orgId: string | null;
  cuentaId: string | null;
  contenido: string;
  /** La versión que la persona estaba mirando (`null` si el documento es nuevo): si alguien subió otra, se rechaza. */
  versionEsperada: number | null;
  autor: string | null;
  origen?: 'subida' | 'restauracion' | 'ia';
  basadaEn?: string | null;
  estado?: 'publicada' | 'borrador';
  nota?: string | null;
}

export type ResultadoDeSubida =
  | { tipo: 'listo'; documentoId: string; version: number }
  | { tipo: 'invalido'; motivo: string }
  | { tipo: 'conflicto'; vigente: number | null };

/** Valida lo que se sube. Devuelve el motivo, o `null`. */
export function problemaDeLaSubida(s: Pick<Subida, 'agente' | 'tipo' | 'nombre' | 'contenido' | 'orgId' | 'cuentaId'>): string | null {
  if (!AGENTE.test(s.agente)) return 'El agente no es válido.';
  if (!['instrucciones', 'skill', 'guia_de_entrevista'].includes(s.tipo)) return 'El tipo no es válido.';
  if (!NOMBRE.test(s.nombre)) return 'El nombre va en minúsculas, con letras, números, guiones o guiones bajos.';
  if (s.tipo === 'instrucciones' && s.nombre !== 'instrucciones') return 'Las instrucciones de un agente se llaman «instrucciones».';
  if (s.cuentaId !== null && s.orgId === null) return 'Una cuenta va con su organización.';
  if (s.contenido.trim().length === 0) return 'El archivo está vacío.';
  if (s.contenido.includes('\u0000')) return 'El archivo no es texto.';
  if (Buffer.byteLength(s.contenido, 'utf8') > 262_144) return 'El archivo pasa los 256 KB.';
  return null;
}

/** Sube una versión nueva (crea el documento si no existe, y lo «desborra» si estaba borrado). */
export async function subirVersion(db: Trx, s: Subida): Promise<ResultadoDeSubida> {
  const problema = problemaDeLaSubida(s);
  if (problema) return { tipo: 'invalido', motivo: problema };
  // El documento: se busca o se crea, y se bloquea para que dos subidas no tomen el mismo número.
  await sql`
    insert into identidad.documentos_de_los_agentes (agente, tipo, nombre, org_id, cuenta_id)
    values (${s.agente}, ${s.tipo}, ${s.nombre}, ${s.orgId}::uuid, ${s.cuentaId}::uuid)
    on conflict (agente, tipo, nombre, org_id, cuenta_id) do nothing`.execute(db);
  const { rows } = await sql<{ id: string }>`
    select id from identidad.documentos_de_los_agentes
     where agente = ${s.agente} and tipo = ${s.tipo} and nombre = ${s.nombre}
       and org_id is not distinct from ${s.orgId}::uuid and cuenta_id is not distinct from ${s.cuentaId}::uuid
     for update`.execute(db);
  const documentoId = rows[0]!.id;
  const ultima = await db
    .selectFrom('versiones_de_los_documentos')
    .select((eb) => eb.fn.max('numero').as('n'))
    .where('documento_id', '=', documentoId)
    .executeTakeFirst();
  const vigente = ultima?.n ?? null;
  if (vigente !== s.versionEsperada) return { tipo: 'conflicto', vigente };
  const numero = (vigente ?? 0) + 1;
  await db
    .insertInto('versiones_de_los_documentos')
    .values({
      documento_id: documentoId,
      numero,
      contenido: s.contenido,
      sha256: createHash('sha256').update(s.contenido, 'utf8').digest('hex'),
      bytes: Buffer.byteLength(s.contenido, 'utf8'),
      origen: s.origen ?? 'subida',
      basada_en_version_id: s.basadaEn ?? null,
      estado: s.estado ?? 'publicada',
      nota: s.nota ? s.nota.slice(0, 500) : null,
      creada_por: s.autor,
    })
    .execute();
  await db.updateTable('documentos_de_los_agentes').set({ borrado_el: null }).where('id', '=', documentoId).execute();
  return { tipo: 'listo', documentoId, version: numero };
}

/** Borra un documento: deja de entregarse (vuelve el siguiente) y la historia queda. */
export async function borrarDocumento(db: Trx, documentoId: string): Promise<boolean> {
  const r = await db
    .updateTable('documentos_de_los_agentes')
    .set({ borrado_el: new Date() })
    .where('id', '=', documentoId)
    .where('borrado_el', 'is', null)
    .executeTakeFirst();
  return Number(r.numUpdatedRows) > 0;
}

/** La historia de un documento, de la más nueva a la más vieja, sin el contenido. */
export async function versionesDe(db: Trx, documentoId: string) {
  return db
    .selectFrom('versiones_de_los_documentos as v')
    .leftJoin('usuarios as u', 'u.id', 'v.creada_por')
    .select(['v.id', 'v.numero', 'v.bytes', 'v.origen', 'v.estado', 'v.nota', 'v.creada_el', 'u.nombre as autor'])
    .where('v.documento_id', '=', documentoId)
    .orderBy('v.numero', 'desc')
    .execute();
}

/** El texto de una versión, con su documento. */
export async function contenidoDe(db: Trx, versionId: string) {
  return db
    .selectFrom('versiones_de_los_documentos as v')
    .innerJoin('documentos_de_los_agentes as d', 'd.id', 'v.documento_id')
    .select(['v.id', 'v.numero', 'v.contenido', 'v.estado', 'd.id as documento_id', 'd.agente', 'd.tipo', 'd.nombre'])
    .where('v.id', '=', versionId)
    .executeTakeFirst();
}

/** Restaura una versión vieja: una versión nueva con su texto. */
export async function restaurar(db: Trx, versionId: string, autor: string | null): Promise<ResultadoDeSubida> {
  const v = await db
    .selectFrom('versiones_de_los_documentos as v')
    .innerJoin('documentos_de_los_agentes as d', 'd.id', 'v.documento_id')
    .select(['v.id', 'v.contenido', 'd.id as documento_id', 'd.agente', 'd.tipo', 'd.nombre', 'd.org_id', 'd.cuenta_id'])
    .where('v.id', '=', versionId)
    .executeTakeFirst();
  if (!v) return { tipo: 'invalido', motivo: 'Esa versión no existe.' };
  const ultima = await db
    .selectFrom('versiones_de_los_documentos')
    .select((eb) => eb.fn.max('numero').as('n'))
    .where('documento_id', '=', v.documento_id)
    .executeTakeFirst();
  return subirVersion(db, {
    agente: v.agente,
    tipo: v.tipo,
    nombre: v.nombre,
    orgId: v.org_id,
    cuentaId: v.cuenta_id,
    contenido: v.contenido,
    versionEsperada: ultima?.n ?? null,
    autor,
    origen: 'restauracion',
    basadaEn: v.id,
  });
}
