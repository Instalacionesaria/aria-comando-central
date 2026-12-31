// Los documentos de los agentes, en pestañas (rediseño, V4, 2026-12-31). Módulo puro: lo usan el servidor, que decide qué sale,
// y el navegador, que lo arma para mostrarlo.
//
// ═══════════════════════════════════════════════════════════════════════════════
// El Research, el Estratega, el Funnel Builder y el Copywriter guardan su documento POR SECCIONES (`agentes.guardar_secciones`,
// 125 y 148). Acá se dice a qué pestaña va cada una. No se tocan las plantillas, los ids ni los agentes: el Estratega lee esas
// mismas secciones del Research.
//
//   · LA LISTA ES CERRADA: una sección que no está en el reparto no se muestra. Si un agente empieza a guardar una nueva, se
//     decide acá si es para el cliente; mientras tanto no se le escapa a nadie (la prueba 549 la señala).
//   · LO INTERNO del Research son «Conclusiones» (el prediagnóstico para el coach y el resumen para el siguiente agente) y
//     «Fuentes» (las corridas de Apify y las claves de la evidencia). Al cliente no le llegan: se cortan EN EL SERVIDOR, no en
//     la pantalla. Con ellas se van las llamadas a una fuente («F4»), que ya no llevarían a ningún lado.
//   · Las fichas de Sales Assistant y de Sales Coach no están acá: son lo que quien vende piensa de un lead.
// ═══════════════════════════════════════════════════════════════════════════════

export interface Seccion {
  id: string;
  html: string;
}

export interface Pestana {
  clave: string;
  nombre: string;
  /** El HTML de sus secciones, con las clases que ya conoce el estilo del documento. */
  cuerpo: string;
}

export const AGENTES_CON_PESTANAS = ['research', 'estratega', 'funnel_builder', 'copywriter'] as const;
export type AgenteConPestanas = (typeof AGENTES_CON_PESTANAS)[number];

export function conPestanas(agente: string): agente is AgenteConPestanas {
  return (AGENTES_CON_PESTANAS as readonly string[]).includes(agente);
}

/** Su columna en `negocio.respuestas_de_los_agentes`. */
export const COLUMNA_DE: Readonly<Record<AgenteConPestanas, string>> = {
  research: 'research_market_research',
  estratega: 'estratega_oferta',
  funnel_builder: 'funnel_builder_embudo',
  copywriter: 'copywriter_guion_y_anuncios',
};

/** Una sección con el título que le ponía la plantilla; `null` si ya lo trae adentro. */
type Parte = readonly [id: string, titulo: string | null];

const REPARTO: Readonly<Record<AgenteConPestanas, readonly { clave: string; nombre: string; partes: readonly Parte[] }[]>> = {
  research: [
    { clave: 'nicho', nombre: 'Tu nicho', partes: [['resumen', 'Resumen'], ['a_quien', '¿A quién le vendo?'], ['dolores', '¿Qué le duele?'], ['segmentos', '¿Qué segmento elijo?']] },
    { clave: 'competidores', nombre: 'Competidores', partes: [['quien_lo_resuelve', '¿Quién ya lo resuelve?'], ['precio', '¿Cuánto se puede cobrar?']] },
  ],
  estratega: [
    { clave: 'ideal', nombre: 'Cliente ideal', partes: [['clienta_ideal', 'Cliente ideal'], ['dolores', 'Dolores']] },
    { clave: 'oferta', nombre: 'Oferta', partes: [['inicio', null], ['big_idea', 'La gran idea'], ['formula', 'Fórmula'], ['valor', 'La ecuación de valor'], ['precio', 'Precio'], ['garantia', 'Garantía']] },
    { clave: 'mecanismo', nombre: 'Mecanismo', partes: [['mecanismo', 'Mecanismo']] },
    { clave: 'camino', nombre: 'Camino', partes: [['auditoria', 'Auditoría'], ['process_map', 'El proceso'], ['decisiones', 'Decisiones']] },
  ],
  funnel_builder: [
    { clave: 'landing', nombre: 'Prompt de la landing', partes: [['landing', null], ['landing_2', null]] },
    { clave: 'agentes', nombre: 'Voz y chat', partes: [['agente_chat', null], ['agente_voz', null]] },
    // Hasta que exista Lead Scoring, el formulario lo escribe este agente.
    { clave: 'instalar', nombre: 'Formulario e instalación', partes: [['resumen', null], ['formulario', null]] },
  ],
  // Los anuncios no tienen una lista fija: hay una sección por ronda (`RONDA`).
  copywriter: [{ clave: 'vsl', nombre: 'VSL', partes: [['guion_vsl', null]] }],
};

export const INTERNAS: Readonly<Record<AgenteConPestanas, readonly Parte[]>> = {
  research: [['conclusiones', 'Conclusiones'], ['fuentes', 'Fuentes']],
  estratega: [],
  funnel_builder: [],
  copywriter: [],
};

const RONDA = /^anuncios_([1-9][0-9]?)$/;

/** Las llamadas a una fuente («F4»), con el espacio de antes: su lista no va en la pestaña. */
const LLAMADA = /\s*<(a|span)\b[^>]*\bclass=["']ref["'][^>]*>[\s\S]*?<\/\1>/gi;
/** Cualquier otro enlace a otra parte del documento queda como texto. */
const ENLACE_INTERNO = /<a\b[^>]*\bhref=["']#[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
/** La clave de una evidencia: sólo le sirve al agente. */
const EVIDENCIA = /(?:\s*[·,;]\s*)?\(?\bpublica:\[?[0-9a-f][0-9a-f-]{5,}\]?\)?/gi;

function limpiar(html: string): string {
  return html.replace(LLAMADA, '').replace(ENLACE_INTERNO, '$1').replace(EVIDENCIA, '');
}

function armar(agente: AgenteConPestanas, partes: readonly Parte[], de: ReadonlyMap<string, string>): string {
  const hechas = partes.filter(([id]) => de.has(id)).map(([id, titulo]) => {
    const html = limpiar(de.get(id)!);
    if (agente === 'research') return `<section class="bloque">${titulo ? `<h2>${titulo}</h2>` : ''}\n${html}\n</section>`;
    return `<section class="pestana">${titulo ? `<p class="kicker">${titulo}</p>` : ''}\n${html}\n</section>`;
  });
  if (hechas.length === 0) return '';
  if (agente === 'research') return `<div class="hoja">\n${hechas.join('\n')}\n</div>`;
  return `<main>\n${hechas.join('\n')}\n</main>`;
}

/**
 * Las pestañas de un documento, con sólo las que tienen algo.
 * @param o.conInternas suma «Interno», al final. Sólo para quien vendió: es quien ya ve el documento entero.
 */
export function pestanasDe(agente: AgenteConPestanas, secciones: readonly Seccion[], o: { conInternas?: boolean } = {}): Pestana[] {
  const de = new Map(secciones.map((s) => [s.id, s.html]));
  const lista = REPARTO[agente].map(({ clave, nombre, partes }) => ({ clave, nombre, cuerpo: armar(agente, partes, de) }));
  if (agente === 'copywriter') {
    // La ronda más nueva arriba.
    const rondas = secciones.map((s) => RONDA.exec(s.id)).filter((m) => m !== null).map((m) => Number(m[1])).sort((a, b) => b - a);
    const partes = rondas.map((n) => [`anuncios_${n}`, rondas.length > 1 ? `Ronda ${n}` : null] as const);
    lista.push({ clave: 'anuncios', nombre: 'Anuncios', cuerpo: armar(agente, partes, de) });
  }
  if (o.conInternas) lista.push({ clave: 'interno', nombre: 'Interno', cuerpo: armar(agente, INTERNAS[agente], de) });
  return lista.filter((p) => p.cuerpo !== '');
}

/** Todo lo que se sabe repartir, para la prueba que lo compara con las plantillas. */
export function seccionesRepartidas(agente: AgenteConPestanas): string[] {
  return [...REPARTO[agente].flatMap((p) => p.partes), ...INTERNAS[agente]].map(([id]) => id);
}

/** Lo que va antes del contenido en un documento guardado: su `<head>`, con el estilo, y el `<body>`. */
export function cabezaDe(html: string): string {
  const m = /^[\s\S]*?<body\b[^>]*>/i.exec(html);
  return m ? m[0] : '<!DOCTYPE html>\n<html lang="es"><head><meta charset="utf-8"></head><body>';
}

/** Una pestaña empieza arriba: los márgenes del documento son para separar secciones seguidas. */
const AJUSTE = '<style>body{padding-bottom:0!important}main{padding-top:8px!important;padding-bottom:8px!important}main>section:first-child{padding-top:20px}main>section:last-child{border-bottom:0}.hoja>section:first-child{margin-top:0}</style>';

/** «Tu nicho» es de quien mira; en la cuenta de otro, o para quien le vendió, «Su nicho». */
export function nombreDeLaPestana(p: Pick<Pestana, 'nombre'>, deOtro: boolean): string {
  return deOtro ? p.nombre.replace(/^Tu /, 'Su ') : p.nombre;
}

/**
 * Un documento entero con esos cuerpos, para mostrarlo o imprimirlo. `tema`: el del panel. El estilo guardado sigue al del
 * SISTEMA de quien mira, que puede ser el contrario; para imprimir, siempre claro.
 */
export function documentoDe(cabeza: string, cuerpos: readonly string[], tema: 'claro' | 'oscuro' = 'claro'): string {
  const conTema = cabeza.replace(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)/gi, tema === 'oscuro' ? '@media all' : '@media not all');
  // Las fuentes abren en otra pestaña: el marco no puede mostrar otro sitio.
  const conBase = /<head\b[^>]*>/i.test(conTema) ? conTema.replace(/<head\b[^>]*>/i, '$&<base target="_blank">') : conTema;
  const conAjuste = /<\/head>/i.test(conBase) ? conBase.replace(/<\/head>/i, `${AJUSTE}$&`) : conBase;
  return `${conAjuste}\n${cuerpos.join('\n')}\n</body></html>`;
}
