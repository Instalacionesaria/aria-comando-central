// Las herramientas del ARIA MCP que entregan las instrucciones y skills del agente (Paso 2).
//
// El agente del snapshot es un «cascarón»: su única instrucción es pedir las suyas con `leer_instrucciones`, leer
// todas las partes y seguirlas; y pedir cada skill con `leer_skill` cuando sus instrucciones lo digan. El texto le
// llega del documento que le toca a SU cliente (`documentos.ts`: la cuenta, la organización o el base de ARIA), en
// partes si es largo, y cada entrega queda anotada con su versión.
//
// No son funciones de la base: las atiende el servidor, con la `Trx` de identidad que abre el endpoint del MCP.

import { reglasDeLaEmpresa } from './reglasDeLaEmpresa.ts';
import { reglasDeLasPreguntas } from './preguntasDelBrief.ts';
import type { Trx } from '../datos/capa.ts';
import type { InquilinoDelMcp } from './inquilino.ts';
import type { Resultado } from './ejecutar.ts';
import { anotarEntrega, avisoDeParte, documentoVigente, partir, quitarMarcadores, skillsDe, versionEntregada } from './documentos.ts';

/** Una herramienta del servidor, con lo que necesita `tools/list`. */
export interface HerramientaDelServidor {
  nombre: string;
  descripcion: string;
  esquema: Record<string, unknown>;
}

export const HERRAMIENTAS_DEL_SERVIDOR: readonly HerramientaDelServidor[] = [
  {
    nombre: 'leer_instrucciones',
    descripcion:
      'SIEMPRE lo primero: devuelve tus instrucciones completas para este cliente. Si vienen en partes, pide todas antes de empezar y síguelas al pie de la letra. También dice qué skills tienes.',
    esquema: {
      type: 'object',
      properties: {
        agente: { type: 'string', description: 'Tu clave: sales_assistant, sales_coach, brief, research, estratega, funnel_builder o copywriter.' },
        parte: { type: 'integer', description: 'La parte que pides (1 por omisión).' },
        version_id: { type: 'string', description: 'Desde la parte 2: el version_id que te dio la parte 1.' },
      },
      required: ['agente'],
      additionalProperties: false,
    },
  },
  {
    nombre: 'leer_skill',
    descripcion: 'Devuelve una skill tuya cuando tus instrucciones digan que la uses. Si viene en partes, pide todas.',
    esquema: {
      type: 'object',
      properties: {
        agente: { type: 'string', description: 'Tu clave de agente.' },
        nombre: { type: 'string', description: 'El nombre de la skill, como lo dicen tus instrucciones.' },
        parte: { type: 'integer', description: 'La parte que pides (1 por omisión).' },
        version_id: { type: 'string', description: 'Desde la parte 2: el version_id que te dio la parte 1.' },
      },
      required: ['agente', 'nombre'],
      additionalProperties: false,
    },
  },
];

export function esHerramientaDelServidor(nombre: string): boolean {
  return HERRAMIENTAS_DEL_SERVIDOR.some((h) => h.nombre === nombre);
}

const TEXTO = /^[a-z0-9][a-z0-9_-]{0,79}$/;

/** Valida los argumentos: devuelve el texto del problema, o los valores. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function leerArgumentos(nombre: string, crudos: unknown): { agente: string; nombre: string | null; parte: number; versionId: string | null } | string {
  const args = (typeof crudos === 'object' && crudos !== null && !Array.isArray(crudos) ? crudos : {}) as Record<string, unknown>;
  const permitidos = nombre === 'leer_skill' ? ['agente', 'nombre', 'parte', 'version_id'] : ['agente', 'parte', 'version_id'];
  const extra = Object.keys(args).filter((k) => !permitidos.includes(k));
  if (extra.length > 0) return `La herramienta ${nombre} no recibe: ${extra.join(', ')}.`;
  if (typeof args.agente !== 'string' || !TEXTO.test(args.agente)) return 'Falta agente (tu clave, en minúsculas).';
  let skill: string | null = null;
  if (nombre === 'leer_skill') {
    if (typeof args.nombre !== 'string' || !TEXTO.test(args.nombre.trim().toLowerCase())) return 'Falta el nombre de la skill.';
    skill = args.nombre.trim().toLowerCase();
  }
  const parte = args.parte === undefined || args.parte === null ? 1 : args.parte;
  // Sin tope fijo: cuántas partes hay lo decide el documento (se revisa al entregar).
  if (typeof parte !== 'number' || !Number.isInteger(parte) || parte < 1) return 'parte tiene que ser un entero desde 1.';
  const versionId = args.version_id === undefined || args.version_id === null || args.version_id === '' ? null : args.version_id;
  if (versionId !== null && (typeof versionId !== 'string' || !UUID.test(versionId))) return 'version_id tiene que ser el que te dio la parte 1.';
  return { agente: args.agente, nombre: skill, parte, versionId: versionId === null ? null : (versionId as string).toLowerCase() };
}

/** Atiende `leer_instrucciones` y `leer_skill` para el inquilino. Nunca lanza por culpa del agente. */
export async function ejecutarDelServidor(db: Trx, nombre: string, crudos: unknown, inquilino: InquilinoDelMcp): Promise<Resultado> {
  const a = leerArgumentos(nombre, crudos);
  if (typeof a === 'string') return { ok: false, error: a, codigo: null };
  const donde = { orgId: inquilino.orgId, cuentaId: inquilino.cuentaId };
  const tipo = nombre === 'leer_skill' ? 'skill' : 'instrucciones';
  const doc = await documentoVigente(db, a.agente, tipo, a.nombre ?? 'instrucciones', donde);
  if (!doc) {
    const error =
      tipo === 'skill'
        ? `No hay una skill «${a.nombre}» para ${a.agente}. Revisa el nombre en tus instrucciones.`
        : `No hay instrucciones para el agente «${a.agente}» en esta subcuenta. Avisa a ARIA y no hagas nada más.`;
    return { ok: false, error, codigo: null };
  }
  // Desde la parte 2, el version_id es obligatorio: sin él no se puede saber si las partes son del mismo texto.
  const que = tipo === 'skill' ? `la skill «${a.nombre}» con ${nombre}` : `tus instrucciones con ${nombre}`;
  if (a.parte > 1 && a.versionId === null) {
    return { ok: false, error: `Para la parte ${a.parte} manda el version_id que te dio la parte 1, o vuelve a pedir ${que} desde la parte 1.`, codigo: null };
  }
  // Si ARIA publicó otra versión mientras el agente leía por partes, mezclaría dos textos: que empiece de nuevo.
  if (a.versionId !== null && a.versionId !== doc.versionId) {
    return {
      ok: false,
      error: `${tipo === 'skill' ? `La skill «${a.nombre}» cambió mientras la leías` : 'Tus instrucciones cambiaron mientras las leías'} (ahora es la versión ${doc.numero}). Vuelve a pedir ${que} desde la parte 1, sin version_id.`,
      codigo: null,
    };
  }
  // Sin los comentarios de los bloques adaptables (Paso 3): son para ARIA, no para el agente.
  // Y, en una empresa que no es ARIA, con las reglas que la separan de la oferta de ARIA (`reglasDeLaEmpresa.ts`),
  // y el Brief con las preguntas que la empresa ajustó en su Welcome (`preguntasDelBrief.ts`).
  const partes = partir(quitarMarcadores(doc.contenido) + reglasDeLaEmpresa(a.agente, inquilino, tipo) + (await reglasDeLasPreguntas(db, a.agente, inquilino)));
  if (a.parte > partes.length) return { ok: false, error: `Ese documento tiene ${partes.length} parte(s).`, codigo: null };
  await anotarEntrega(db, { conexionId: inquilino.conexionId, versionId: doc.versionId, agente: a.agente, parte: a.parte });
  const texto = partes[a.parte - 1]! + (a.parte < partes.length ? avisoDeParte(a.parte, partes.length, nombre, doc.versionId) : '');
  return {
    ok: true,
    valor: {
      agente: a.agente,
      ...(tipo === 'skill' ? { skill: a.nombre } : { skills: await skillsDe(db, a.agente, donde) }),
      version: doc.numero,
      version_id: doc.versionId,
      parte: a.parte,
      de: partes.length,
      contenido: texto,
    },
  };
}

/**
 * Los argumentos de `abrir_corrida` con la versión de las instrucciones con que corre el agente (Paso 2): la que dice
 * (el version_id que le dio leer_instrucciones) si ESTA conexión la recibió, o si no la última entrega de la conexión.
 * Lo que el servidor sabe MANDA sobre lo que escriba el agente (un texto viejo de sus instrucciones, o null); si no sabe
 * nada, queda lo suyo.
 */
export async function conLaVersionDeLaCorrida(db: Trx, conexionId: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (typeof args.agente !== 'string') return args;
  const dicha = typeof args.version_del_agente === 'string' && UUID.test(args.version_del_agente) ? args.version_del_agente.toLowerCase() : null;
  const version = await versionEntregada(db, conexionId, args.agente, dicha);
  return version ? { ...args, version_del_agente: version } : args;
}
