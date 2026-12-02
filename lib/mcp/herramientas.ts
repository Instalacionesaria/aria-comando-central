// Las herramientas del ARIA MCP: la LISTA CERRADA de lo que un managed agent puede hacer en la base (Paso 1).
//
// ═══════════════════════════════════════════════════════════════════════════════
// LA LISTA ES UN CONTROL DE SEGURIDAD, NO UN CATÁLOGO
//
// `app_inquilino` puede ejecutar todo el esquema `agentes` (los permisos de la 119 y la 128 recorren el esquema
// entero), incluidas las auxiliares con guion bajo y `registrar_llamada`, `ver_corrida` y `cancelar_corrida`. Lo único
// que separa a un agente de esas funciones es esta lista: el servidor no acepta SQL, sólo un nombre de herramienta que
// está acá, con sus argumentos validados, y arma la llamada con argumentos POR NOMBRE.
//
// Y ninguna herramienta recibe la location: la pone el servidor desde la conexión (`inquilino.ts`). Una prueba exige
// las dos cosas (`pruebas/codigo/511-las-herramientas-del-aria-mcp.test.ts`).
//
// Las descripciones son lo que lee el agente en `tools/list`: en español, cortas y diciendo cuándo se usa cada una.
// ═══════════════════════════════════════════════════════════════════════════════

import { sql, type RawBuilder } from 'kysely';
import type { InquilinoDelMcp } from './inquilino.ts';

type Tipo = 'texto' | 'uuid' | 'objeto' | 'lista_de_objetos' | 'lista_de_textos' | 'booleano' | 'entero';

/** Un argumento de una herramienta: su nombre para el agente, el parámetro de la función y cómo se valida. */
interface Argumento {
  nombre: string;
  /** El parámetro de la función de `agentes`, con su `p_`. */
  parametro: string;
  tipo: Tipo;
  requerido: boolean;
  descripcion: string;
  /** Largo máximo de un texto, o tamaño máximo del JSON serializado de un objeto. */
  maximo?: number;
  /** Los valores posibles de un texto. */
  valores?: readonly string[];
}

export interface Herramienta {
  nombre: string;
  descripcion: string;
  /** La función de `agentes` que llama. */
  funcion: string;
  argumentos: readonly Argumento[];
  /** Los parámetros que pone el servidor desde la conexión, nunca el agente. */
  delInquilino?: readonly 'p_location_id'[];
  /** Sólo la organización principal (ARIA) la ve y la usa: lee la tabla del onboarding de ARIA. */
  soloPrincipal?: true;
}

const CORTO = 200;
const MEDIO = 4_000;
const LARGO = 60_000;
/** El HTML de una ficha o las secciones de una página: grande, pero con tope. */
const DOCUMENTO = 2_000_000;

const corrida: Argumento = {
  nombre: 'corrida_id',
  parametro: 'p_corrida',
  tipo: 'uuid',
  requerido: true,
  descripcion: 'El id de la corrida que devolvió abrir_corrida.',
};

const columna = (requerido: boolean): Argumento => ({
  nombre: 'columna',
  parametro: 'p_columna',
  tipo: 'texto',
  requerido,
  maximo: CORTO,
  descripcion: 'La columna de la tabla de respuestas (por ejemplo sales_assistant_ficha_de_lead_1).',
});

export const HERRAMIENTAS: readonly Herramienta[] = [
  {
    nombre: 'buscar_contacto',
    funcion: 'buscar_contacto',
    descripcion:
      'Busca un lead de tu subcuenta por su correo y devuelve su ghl_contact_id. Úsala cuando te escriben en el chat y no tienes el contacto.',
    delInquilino: ['p_location_id'],
    argumentos: [
      { nombre: 'correo', parametro: 'p_correo', tipo: 'texto', requerido: true, maximo: CORTO, descripcion: 'El correo del lead.' },
    ],
  },
  {
    nombre: 'abrir_corrida',
    funcion: 'abrir_corrida',
    descripcion:
      'Abre la corrida de un agente sobre un lead de tu subcuenta. Siempre es el primer paso: devuelve el corrida_id que piden las demás herramientas.',
    delInquilino: ['p_location_id'],
    argumentos: [
      { nombre: 'agente', parametro: 'p_agente', tipo: 'texto', requerido: true, maximo: 60, descripcion: 'La clave del agente: triage, sales_assistant, sales_coach, brief, research o estratega.' },
      { nombre: 'ghl_contact_id', parametro: 'p_ghl_contact_id', tipo: 'texto', requerido: true, maximo: CORTO, descripcion: 'El id del contacto en GoHighLevel.' },
      { nombre: 'clave_de_idempotencia', parametro: 'p_clave_de_idempotencia', tipo: 'texto', requerido: true, maximo: 300, descripcion: 'La clave que hace que repetir el mismo disparo no abra otra corrida.' },
      { nombre: 'entrada', parametro: 'p_entrada', tipo: 'objeto', requerido: false, maximo: LARGO, descripcion: 'Lo que llegó con el disparo, como objeto.' },
      { nombre: 'disparador', parametro: 'p_disparador', tipo: 'texto', requerido: false, maximo: CORTO, descripcion: 'Qué disparó la corrida.' },
      { nombre: 'sujeto', parametro: 'p_sujeto', tipo: 'objeto', requerido: false, maximo: MEDIO, descripcion: 'El sujeto de la corrida (por ejemplo la cita o la llamada).' },
      { nombre: 'sesion_externa_id', parametro: 'p_sesion_externa_id', tipo: 'texto', requerido: false, maximo: CORTO, descripcion: 'El id de la sesión del agente en GoHighLevel.' },
      { nombre: 'version_del_agente', parametro: 'p_version_del_agente', tipo: 'texto', requerido: false, maximo: 100, descripcion: 'La versión de tus instrucciones.' },
      { nombre: 'modo', parametro: 'p_modo', tipo: 'texto', requerido: false, maximo: 20, descripcion: 'activo (por omisión).' },
      { nombre: 'version_de_la_skill', parametro: 'p_version_de_la_skill', tipo: 'texto', requerido: false, maximo: 100, descripcion: 'La versión de la skill.' },
      { nombre: 'modelo', parametro: 'p_modelo', tipo: 'texto', requerido: false, maximo: 100, descripcion: 'El modelo que corre el agente.' },
      { nombre: 'identificado_por', parametro: 'p_identificado_por', tipo: 'texto', requerido: false, maximo: 30, descripcion: 'workflow (disparo) o chat.' },
    ],
  },
  {
    nombre: 'expediente',
    funcion: 'expediente',
    descripcion: 'Lee el expediente del lead de la corrida: identidad, formulario, agenda, conversación, llamadas y respuestas de los agentes.',
    argumentos: [
      corrida,
      { nombre: 'secciones', parametro: 'p_secciones', tipo: 'lista_de_textos', requerido: false, maximo: 20, descripcion: 'Qué secciones traer. Sin esto, todas.' },
    ],
  },
  {
    nombre: 'leer_respuesta',
    funcion: 'leer_respuesta',
    descripcion: 'Lee lo que guardó un agente en una columna de la tabla de respuestas, para el lead de la corrida.',
    argumentos: [corrida, columna(true)],
  },
  {
    nombre: 'leer_secciones',
    funcion: 'leer_secciones',
    descripcion: 'Lee por secciones un documento guardado en tandas (el Research o el Estratega), para el lead de la corrida.',
    argumentos: [corrida, columna(true)],
  },
  {
    nombre: 'leer_llamada',
    funcion: 'leer_llamada',
    descripcion: 'Lee la transcripción de una llamada del lead de la corrida. Sin llamada_id, la de la corrida.',
    argumentos: [
      corrida,
      { nombre: 'llamada_id', parametro: 'p_llamada_id', tipo: 'uuid', requerido: false, descripcion: 'El id de la llamada.' },
    ],
  },
  {
    nombre: 'leer_brief',
    funcion: 'leer_brief',
    descripcion: 'Lee las fuentes, lo que falta y el contrato del Brief del lead de la corrida.',
    argumentos: [corrida],
  },
  {
    nombre: 'leer_ficha_de_cliente_2',
    funcion: 'leer_ficha_de_cliente_2',
    descripcion: 'Lee la ficha de cliente 2 del onboarding de ARIA para el lead de la corrida.',
    soloPrincipal: true,
    argumentos: [corrida],
  },
  {
    nombre: 'consultar_cuadrante',
    funcion: 'consultar_cuadrante',
    descripcion: 'Consulta el cuadrante que el Triage guardó para un lead de tu subcuenta, sin abrir una corrida.',
    argumentos: [
      { nombre: 'ghl_contact_id', parametro: 'p_ghl_contact_id', tipo: 'texto', requerido: true, maximo: CORTO, descripcion: 'El id del contacto en GoHighLevel.' },
    ],
  },
  {
    nombre: 'registrar_cuadrante',
    funcion: 'registrar_cuadrante',
    descripcion: 'Guarda el cuadrante del Triage (prioriza, valida, financia o descarta) y cierra la corrida.',
    argumentos: [
      corrida,
      { nombre: 'cuadrante', parametro: 'p_cuadrante', tipo: 'texto', requerido: true, maximo: 30, descripcion: 'prioriza, valida, financia o descarta.' },
      { nombre: 'razon', parametro: 'p_razon', tipo: 'texto', requerido: true, maximo: MEDIO, descripcion: 'Por qué.' },
    ],
  },
  {
    nombre: 'registrar_agendamiento',
    funcion: 'registrar_agendamiento',
    descripcion: 'Guarda el estado y la fecha del agendamiento del lead (Sales Assistant). Cancelado o sin cita cierra la corrida.',
    argumentos: [
      corrida,
      { nombre: 'estado', parametro: 'p_estado', tipo: 'texto', requerido: true, maximo: 30, descripcion: 'agendado, reagendado, cancelado o sin_cita.' },
      { nombre: 'fecha', parametro: 'p_fecha', tipo: 'texto', requerido: false, maximo: 60, descripcion: 'La fecha y hora de la cita, con su zona (por ejemplo 2026-12-03T10:00:00-05:00).' },
      { nombre: 'ghl_cita_id', parametro: 'p_ghl_cita_id', tipo: 'texto', requerido: false, maximo: CORTO, descripcion: 'El id de la cita en GoHighLevel.' },
      { nombre: 'ghl_calendario_id', parametro: 'p_ghl_calendario_id', tipo: 'texto', requerido: false, maximo: CORTO, descripcion: 'El id del calendario en GoHighLevel.' },
    ],
  },
  {
    nombre: 'guardar_respuesta',
    funcion: 'guardar_respuesta',
    descripcion: 'Guarda el HTML de la ficha del agente en su columna y cierra la corrida.',
    argumentos: [
      corrida,
      { nombre: 'html', parametro: 'p_html', tipo: 'texto', requerido: true, maximo: DOCUMENTO, descripcion: 'El HTML de la ficha.' },
      columna(false),
    ],
  },
  {
    nombre: 'guardar_secciones',
    funcion: 'guardar_secciones',
    descripcion: 'Guarda un documento por secciones, en tandas. Con terminar en false guarda una tanda y deja la corrida abierta.',
    argumentos: [
      corrida,
      { nombre: 'secciones', parametro: 'p_secciones', tipo: 'lista_de_objetos', requerido: true, maximo: DOCUMENTO, descripcion: 'Las secciones de esta tanda, en el orden del documento: [{"id": "resumen", "html": "…"}, …] (hasta 40). La última tanda puede ir vacía si antes se guardaron otras.' },
      columna(false),
      { nombre: 'terminar', parametro: 'p_terminar', tipo: 'booleano', requerido: false, descripcion: 'true (por omisión) arma el documento y cierra la corrida.' },
    ],
  },
  {
    nombre: 'registrar_fuente_publica',
    funcion: 'registrar_fuente_publica',
    descripcion: 'Registra una fuente pública que el agente leyó (una página, un perfil, un anuncio) para poder citarla.',
    argumentos: [
      corrida,
      { nombre: 'tipo', parametro: 'p_tipo', tipo: 'texto', requerido: true, maximo: 60, descripcion: 'El tipo de fuente.' },
      { nombre: 'extracto', parametro: 'p_extracto', tipo: 'texto', requerido: true, maximo: LARGO, descripcion: 'Lo que se leyó.' },
      { nombre: 'url', parametro: 'p_url', tipo: 'texto', requerido: false, maximo: 2_000, descripcion: 'La dirección.' },
      { nombre: 'titulo', parametro: 'p_titulo', tipo: 'texto', requerido: false, maximo: 500, descripcion: 'El título.' },
      { nombre: 'datos', parametro: 'p_datos', tipo: 'objeto', requerido: false, maximo: LARGO, descripcion: 'Datos extra, como objeto.' },
      { nombre: 'obtenida_por', parametro: 'p_obtenida_por', tipo: 'texto', requerido: false, maximo: 60, descripcion: 'Cómo se obtuvo (web_fetch por omisión).' },
      { nombre: 'vigente_dias', parametro: 'p_vigente_dias', tipo: 'entero', requerido: false, descripcion: 'Cuántos días vale (30 por omisión).' },
    ],
  },
  {
    nombre: 'registrar_accion_externa',
    funcion: 'registrar_accion_externa',
    descripcion: 'Registra algo que el agente hizo fuera de la base, por ejemplo escribir un campo en GoHighLevel.',
    argumentos: [
      corrida,
      { nombre: 'tipo', parametro: 'p_tipo', tipo: 'texto', requerido: true, maximo: 60, descripcion: 'El tipo de acción (por ejemplo campo_del_crm).' },
      { nombre: 'destino', parametro: 'p_destino', tipo: 'texto', requerido: true, maximo: 500, descripcion: 'Dónde se hizo.' },
      { nombre: 'contenido', parametro: 'p_contenido', tipo: 'objeto', requerido: false, maximo: LARGO, descripcion: 'Qué se escribió, como objeto.' },
      { nombre: 'id_externo', parametro: 'p_id_externo', tipo: 'texto', requerido: false, maximo: CORTO, descripcion: 'El id en el sistema externo.' },
    ],
  },
  {
    nombre: 'fallar_corrida',
    funcion: 'fallar_corrida',
    descripcion: 'Cierra la corrida como fallida, con el motivo. Úsala cuando no puedes terminar el trabajo.',
    argumentos: [
      corrida,
      { nombre: 'error', parametro: 'p_error', tipo: 'texto', requerido: true, maximo: MEDIO, descripcion: 'El motivo.' },
    ],
  },
];

/** Las herramientas que ve un inquilino en `tools/list`: las de la principal sólo si lo es. */
export function herramientasDe(inquilino: Pick<InquilinoDelMcp, 'esDeLaPrincipal'>): Herramienta[] {
  return HERRAMIENTAS.filter((h) => !h.soloPrincipal || inquilino.esDeLaPrincipal);
}

/** La herramienta con ese nombre, si existe y el inquilino la puede usar. */
export function herramientaDe(nombre: string, inquilino: Pick<InquilinoDelMcp, 'esDeLaPrincipal'>): Herramienta | undefined {
  return herramientasDe(inquilino).find((h) => h.nombre === nombre);
}

/** El esquema de entrada de una herramienta, como lo pide `tools/list` (JSON Schema). */
export function esquemaDe(h: Herramienta): Record<string, unknown> {
  const propiedades: Record<string, unknown> = {};
  for (const a of h.argumentos) {
    const base: Record<string, unknown> = { description: a.descripcion };
    if (a.tipo === 'texto') Object.assign(base, { type: 'string' }, a.maximo ? { maxLength: a.maximo } : {});
    if (a.tipo === 'uuid') Object.assign(base, { type: 'string', format: 'uuid' });
    if (a.tipo === 'objeto') Object.assign(base, { type: 'object' });
    if (a.tipo === 'lista_de_objetos') Object.assign(base, { type: 'array', items: { type: 'object' } });
    if (a.tipo === 'lista_de_textos') Object.assign(base, { type: 'array', items: { type: 'string' } });
    if (a.tipo === 'booleano') Object.assign(base, { type: 'boolean' });
    if (a.tipo === 'entero') Object.assign(base, { type: 'integer' });
    propiedades[a.nombre] = base;
  }
  return {
    type: 'object',
    properties: propiedades,
    required: h.argumentos.filter((a) => a.requerido).map((a) => a.nombre),
    additionalProperties: false,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un argumento ya validado, listo para la llamada. */
type Valor = { parametro: string; fragmento: RawBuilder<unknown> };

/**
 * Valida los argumentos que mandó el agente contra la herramienta. Devuelve los valores para la llamada, o el texto
 * del problema (que vuelve al agente como error de la herramienta). Un argumento que la herramienta no tiene se
 * rechaza: así un agente no puede colar `location_id`.
 */
export function validarArgumentos(h: Herramienta, crudos: unknown): Valor[] | string {
  const args = crudos === undefined || crudos === null ? {} : crudos;
  if (typeof args !== 'object' || Array.isArray(args)) return 'Los argumentos tienen que ser un objeto.';
  const recibidos = args as Record<string, unknown>;
  const conocidos = new Set(h.argumentos.map((a) => a.nombre));
  const extra = Object.keys(recibidos).filter((k) => !conocidos.has(k));
  if (extra.length > 0) return `La herramienta ${h.nombre} no recibe: ${extra.join(', ')}.`;

  const valores: Valor[] = [];
  for (const a of h.argumentos) {
    const v = recibidos[a.nombre];
    if (v === undefined || v === null) {
      if (a.requerido) return `Falta ${a.nombre}.`;
      continue;
    }
    switch (a.tipo) {
      case 'texto': {
        if (typeof v !== 'string') return `${a.nombre} tiene que ser texto.`;
        if (a.maximo !== undefined && v.length > a.maximo) return `${a.nombre} pasa el máximo de ${a.maximo} caracteres.`;
        valores.push({ parametro: a.parametro, fragmento: sql`${v}::text` });
        break;
      }
      case 'uuid': {
        if (typeof v !== 'string' || !UUID.test(v)) return `${a.nombre} tiene que ser un id (uuid).`;
        valores.push({ parametro: a.parametro, fragmento: sql`${v}::uuid` });
        break;
      }
      case 'objeto': {
        if (typeof v !== 'object' || Array.isArray(v)) return `${a.nombre} tiene que ser un objeto.`;
        const json = JSON.stringify(v);
        if (a.maximo !== undefined && json.length > a.maximo) return `${a.nombre} pasa el tamaño máximo.`;
        valores.push({ parametro: a.parametro, fragmento: sql`${json}::jsonb` });
        break;
      }
      case 'lista_de_objetos': {
        if (!Array.isArray(v) || v.some((x) => typeof x !== 'object' || x === null || Array.isArray(x))) {
          return `${a.nombre} tiene que ser una lista de objetos.`;
        }
        const json = JSON.stringify(v);
        if (a.maximo !== undefined && json.length > a.maximo) return `${a.nombre} pasa el tamaño máximo.`;
        valores.push({ parametro: a.parametro, fragmento: sql`${json}::jsonb` });
        break;
      }
      case 'lista_de_textos': {
        if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || x.length > CORTO)) {
          return `${a.nombre} tiene que ser una lista de textos.`;
        }
        if (a.maximo !== undefined && v.length > a.maximo) return `${a.nombre} tiene demasiados elementos.`;
        valores.push({ parametro: a.parametro, fragmento: sql`${v}::text[]` });
        break;
      }
      case 'booleano': {
        if (typeof v !== 'boolean') return `${a.nombre} tiene que ser true o false.`;
        valores.push({ parametro: a.parametro, fragmento: sql`${v}::boolean` });
        break;
      }
      case 'entero': {
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 3650) return `${a.nombre} tiene que ser un entero.`;
        valores.push({ parametro: a.parametro, fragmento: sql`${v}::integer` });
        break;
      }
    }
  }
  return valores;
}

/** La llamada a la función de `agentes`, con argumentos por nombre y la location puesta por el servidor. */
export function llamadaDe(h: Herramienta, valores: readonly Valor[], inquilino: InquilinoDelMcp): RawBuilder<{ r: unknown }> {
  const todos: Valor[] = [];
  if (h.delInquilino?.includes('p_location_id')) {
    todos.push({ parametro: 'p_location_id', fragmento: sql`${inquilino.locationId}::text` });
  }
  todos.push(...valores);
  // El nombre de la función y de cada parámetro salen de la lista de arriba, nunca del agente: por eso `sql.raw`.
  const argumentos = sql.join(todos.map((v) => sql`${sql.raw(v.parametro)} => ${v.fragmento}`));
  return sql<{ r: unknown }>`select agentes.${sql.raw(h.funcion)}(${argumentos}) as r`;
}
