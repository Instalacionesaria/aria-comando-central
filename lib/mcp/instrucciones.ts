// Las herramientas del ARIA MCP que entregan las instrucciones y skills del agente (Paso 2).
//
// El agente del snapshot es un «cascarón»: su única instrucción es pedir las suyas con `leer_instrucciones`, leer
// todas las partes y seguirlas; y pedir cada skill con `leer_skill` cuando sus instrucciones lo digan. El texto le
// llega del documento que le toca a SU cliente (`documentos.ts`: la cuenta, la organización o el base de ARIA), en
// partes si es largo, y cada entrega queda anotada con su versión.
//
// No son funciones de la base: las atiende el servidor, con la `Trx` de identidad que abre el endpoint del MCP.

import type { Trx } from '../datos/capa.ts';
import type { InquilinoDelMcp } from './inquilino.ts';
import type { Resultado } from './ejecutar.ts';
import { anotarEntrega, avisoDeParte, documentoVigente, partir, skillsDe } from './documentos.ts';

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
        agente: { type: 'string', description: 'Tu clave: sales_assistant, sales_coach, brief, research o estratega.' },
        parte: { type: 'integer', description: 'La parte que pides (1 por omisión).' },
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
function leerArgumentos(nombre: string, crudos: unknown): { agente: string; nombre: string | null; parte: number } | string {
  const args = (typeof crudos === 'object' && crudos !== null && !Array.isArray(crudos) ? crudos : {}) as Record<string, unknown>;
  const permitidos = nombre === 'leer_skill' ? ['agente', 'nombre', 'parte'] : ['agente', 'parte'];
  const extra = Object.keys(args).filter((k) => !permitidos.includes(k));
  if (extra.length > 0) return `La herramienta ${nombre} no recibe: ${extra.join(', ')}.`;
  if (typeof args.agente !== 'string' || !TEXTO.test(args.agente)) return 'Falta agente (tu clave, en minúsculas).';
  let skill: string | null = null;
  if (nombre === 'leer_skill') {
    if (typeof args.nombre !== 'string' || !TEXTO.test(args.nombre.trim().toLowerCase())) return 'Falta el nombre de la skill.';
    skill = args.nombre.trim().toLowerCase();
  }
  const parte = args.parte === undefined || args.parte === null ? 1 : args.parte;
  if (typeof parte !== 'number' || !Number.isInteger(parte) || parte < 1 || parte > 100) return 'parte tiene que ser un entero desde 1.';
  return { agente: args.agente, nombre: skill, parte };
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
  const partes = partir(doc.contenido);
  if (a.parte > partes.length) return { ok: false, error: `Ese documento tiene ${partes.length} parte(s).`, codigo: null };
  await anotarEntrega(db, { conexionId: inquilino.conexionId, versionId: doc.versionId, agente: a.agente, parte: a.parte });
  const texto = partes[a.parte - 1]! + (a.parte < partes.length ? avisoDeParte(a.parte, partes.length, nombre) : '');
  return {
    ok: true,
    valor: {
      agente: a.agente,
      ...(tipo === 'skill' ? { skill: a.nombre } : { skills: await skillsDe(db, a.agente, donde) }),
      version: doc.numero,
      parte: a.parte,
      de: partes.length,
      contenido: texto,
    },
  };
}
