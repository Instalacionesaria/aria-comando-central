// El Funnel Builder y el Copywriter (2026-12-28), y otra versión del Research y del Estratega (2026-12-31): qué guardan y qué
// se les puede pedir. Módulo puro, sin imports: lo usan el servidor (`lib/mcp/pedidos.ts`), el panel en el navegador y las pruebas.

export type TipoDePedido = 'siguiente' | 'cambios' | 'anuncios_nuevos' | 'version';

/** Desde cuándo una corrida abierta se da por perdida: estos agentes escriben en minutos. */
export const MINUTOS_DE_UNA_CORRIDA = 30;

/** Los que tardan más: el Research investiga de verdad, y el Estratega escribe doce secciones. Estimados (2026-12-30). */
export const MINUTOS_DE: Readonly<Record<string, number>> = { research: 90, estratega: 45 };

/** Desde cuándo se da por perdida una corrida abierta de ese agente. */
export function minutosDe(agente: string): number {
  return Object.hasOwn(MINUTOS_DE, agente) ? MINUTOS_DE[agente]! : MINUTOS_DE_UNA_CORRIDA;
}

export interface AgenteConPedidos {
  /** Su columna en `negocio.respuestas_de_los_agentes`. */
  columna: string;
  /** La etiqueta de GoHighLevel que lo arranca. La pone la plataforma. */
  etiqueta: string;
  /** El agente que va antes: al terminar él, arranca éste. */
  anterior: string;
  /** Lo que una persona puede pedir que rehaga, con su nombre en pantalla. */
  piezas: readonly { clave: string; nombre: string }[];
}

export const AGENTES_CON_PEDIDOS: Readonly<Record<string, AgenteConPedidos>> = {
  funnel_builder: {
    columna: 'funnel_builder_embudo',
    etiqueta: 'funnel-iniciar',
    anterior: 'estratega',
    piezas: [
      { clave: 'formulario', nombre: 'Formulario' },
      { clave: 'agente_chat', nombre: 'Agente de chat' },
      { clave: 'agente_voz', nombre: 'Agente de voz' },
      { clave: 'landing', nombre: 'Landing' },
    ],
  },
  copywriter: {
    columna: 'copywriter_guion_y_anuncios',
    etiqueta: 'copy-iniciar',
    anterior: 'funnel_builder',
    // Las rondas de anuncios se suman según las que tenga el documento (`piezasDe`).
    piezas: [{ clave: 'guion_vsl', nombre: 'Guion del VSL' }],
  },
};

export function conPedidos(agente: string): AgenteConPedidos | null {
  return Object.hasOwn(AGENTES_CON_PEDIDOS, agente) ? AGENTES_CON_PEDIDOS[agente]! : null;
}

export interface AgenteConVersiones {
  /** Su columna en `negocio.respuestas_de_los_agentes`. */
  columna: string;
  /** La etiqueta de GoHighLevel que lo arranca. */
  etiqueta: string;
}

/**
 * A los que se les pide el documento ENTERO otra vez, con una nota (160).
 *
 * Aparte de `AGENTES_CON_PEDIDOS`, a propósito: aquélla es la cadena que arranca la PLATAFORMA. Con ellos dos ahí, el Estratega
 * arrancaría dos veces (ya lo arranca el Research) y sus disparos de siempre perderían la clave que mandan.
 */
export const AGENTES_CON_VERSIONES: Readonly<Record<string, AgenteConVersiones>> = {
  research: { columna: 'research_market_research', etiqueta: 'research-iniciar' },
  estratega: { columna: 'estratega_oferta', etiqueta: 'estratega-iniciar' },
};

export function conVersiones(agente: string): AgenteConVersiones | null {
  return Object.hasOwn(AGENTES_CON_VERSIONES, agente) ? AGENTES_CON_VERSIONES[agente]! : null;
}

const RONDA = /^anuncios_([1-9][0-9]?)$/;

/** Las rondas de anuncios que tiene un documento, en orden. */
export function rondasDe(secciones: readonly string[]): number[] {
  return secciones
    .map((s) => RONDA.exec(s))
    .filter((m) => m !== null)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
}

/** Lo que se puede pedir que rehaga, para un documento con esas secciones. */
export function piezasDe(agente: string, secciones: readonly string[]): { clave: string; nombre: string }[] {
  const a = conPedidos(agente);
  if (!a) return [];
  const fijas = a.piezas.filter((p) => secciones.includes(p.clave));
  if (agente !== 'copywriter') return fijas;
  const rondas = rondasDe(secciones);
  return [...fijas, ...rondas.map((n) => ({ clave: `anuncios_${n}`, nombre: rondas.length === 1 ? 'Anuncios' : `Anuncios · ronda ${n}` }))];
}

/** Lo que se copia de un documento, por botón: los `<pre data-copiar>` con el mismo nombre se unen en su orden (una landing larga
 *  llega en dos). `leer` separa el HTML en esos bloques: en el navegador es el DOM. */
export function unirLoQueSeCopia(bloques: readonly { nombre: string; texto: string }[]): { nombre: string; texto: string }[] {
  const porNombre = new Map<string, string[]>();
  for (const b of bloques) {
    const nombre = b.nombre.replace(/\s+/g, ' ').trim().slice(0, 80);
    const texto = b.texto.replace(/^\n+|\s+$/g, '');
    if (nombre === '' || texto === '') continue;
    porNombre.set(nombre, [...(porNombre.get(nombre) ?? []), texto]);
  }
  return [...porNombre].map(([nombre, textos]) => ({ nombre, texto: textos.join('\n\n') }));
}
