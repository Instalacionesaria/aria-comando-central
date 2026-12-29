// El prerrelleno del Welcome (tanda G del nivel 2, pieza G3, 2026-12-18): de la ficha de cliente 1 que arma el Brief a
// las respuestas del formulario (`formulario.ts`). Puro: sin base ni red, para poder probarlo entero.
//
// Cómo se lee cada fila de la ficha 1 (una `<tr>` con su `<th>` y su `<td>`):
//   · formato nuevo (G5): la `<tr>` trae `data-clave` (la clave del formulario) y, en números y opciones, `data-valor`
//     (el valor crudo: el número sin separadores, la opción con el texto exacto, varias separadas por `|`). En los
//     textos, desde el 2026-12-22, `data-valor` es la respuesta en primera persona: la celda le habla de tú al comprador;
//   · fichas viejas: la etiqueta del `<th>` se busca en un mapa fijo (las de la skill y las del formulario) y el valor
//     se saca del texto de la celda, sin su «de dónde salió» (`span.de`).
//
// Lo que NO se prerrellena (queda vacío y lo responde el comprador):
//   · las celdas `td.falta` («Por responder», «Solo tú puedes responderla», «Confírmalo en el formulario»);
//   · una fila que no es de una pregunta del formulario (las fichas de antes del 2026-12-28 traen el permiso del caso de
//     éxito, que ya no se pregunta);
//   · una respuesta DEDUCIDA (`data-origen="deducido"`) fuera de `SE_PUEDEN_DEDUCIR`: una cifra de dinero no se deduce;
//   · el correo y el teléfono: la skill no los escribe; salen del contacto, no de la ficha;
//   · un número ambiguo (un rango, «más de 30», un porcentaje, dos cifras): mejor vacío que un número inventado;
//   · una opción que no casa con una de su lista (con la equivalencia de `meta_bm`) y «Otro» sin su texto;
//   · una pregunta condicional cuya condición, prerrellenada, la oculta.
// Cada valor pasa por `limpiar()` de `respuestas.ts`: lo que sale de acá es lo mismo que aceptaría el envío.
//
// Sin dependencias: un lector acotado de filas de tabla, robusto a los atributos en cualquier orden y entre comillas.

import type { Pregunta } from './formulario.ts';
import { preguntasDe, type Plantilla } from './plantillas.ts';
import { limpiar, normalizarNumero } from './respuestas.ts';

/**
 * Las preguntas que el Brief puede contestar DEDUCIENDO de algo que el comprador dijo (decisión del usuario del
 * 2026-12-22). El Welcome las muestra «lo dedujimos, confírmalo». Fuera de esta lista, una deducida no se ofrece: ni la
 * facturación, ni las metas, ni el ticket, ni nada que mida el «antes» del cliente. La misma lista, con los nombres de
 * la skill, va en `lib/mcp/reglasDeLaEmpresa.ts` (la prueba 531 las cruza).
 */
export const SE_PUEDEN_DEDUCIR: readonly string[] = [
  'brief_rubro',
  'brief_servicios',
  'brief_como_compra',
  'brief_donde_clientes',
  'brief_zona_atencion',
  'brief_modelo_cobro',
  'brief_canales',
  'brief_clientes_nuevos_mes',
  'brief_crm',
  'nicho_modo',
  'nicho_detalle',
  'mercado_pais',
  'mercado_ciudad',
  'oferta_tipo',
];

/** Lo mismo en la plantilla de negocios: no pregunta si ya tiene nicho ni qué sistema va a ofrecer, y a quién le vende se
 *  desprende de lo que contó. */
export const SE_PUEDEN_DEDUCIR_DE_NEGOCIOS: readonly string[] = [
  ...SE_PUEDEN_DEDUCIR.filter((c) => c !== 'nicho_modo' && c !== 'oferta_tipo'),
  'brief_tipo_cliente',
];

/** El correo y el teléfono salen del contacto: la skill deja esas filas siempre en blanco. */
const DEL_CONTACTO: readonly string[] = ['email', 'telefono'];

/** Las claves cortas de la skill (sección 5) → la clave del formulario. Por si el agente escribe la corta en `data-clave`. */
export const CLAVE_DE_LA_SKILL: Readonly<Record<string, string>> = {
  nombre: 'nombre',
  negocio: 'empresa',
  email: 'email',
  whatsapp: 'telefono',
  ubicacion: 'pais_ciudad',
  web_ig: 'sitio_web',
  rubro: 'brief_rubro',
  propuesta: 'brief_que_vendes',
  servicios: 'brief_servicios',
  como_compran: 'brief_como_compra',
  antiguedad: 'brief_antiguedad',
  mercados: 'brief_donde_clientes',
  zona: 'brief_zona_atencion',
  moneda: 'brief_moneda',
  facturacion: 'brief_facturacion_actual',
  facturacion_tiempo: 'brief_tiempo_nivel',
  modelo_pago: 'brief_modelo_cobro',
  ticket: 'brief_ticket_entrada',
  ltv: 'brief_valor_cliente',
  horas: 'brief_horas_semana',
  equipo: 'brief_tamano_equipo',
  canales: 'brief_canales',
  quien_responde: 'brief_quien_responde',
  tiempo_respuesta: 'brief_tiempo_respuesta',
  inversion_ads: 'brief_inversion_ads',
  leads: 'brief_leads_mes',
  citas: 'brief_citas_mes',
  asistencia: 'brief_asisten_mes',
  clientes_nuevos: 'brief_clientes_nuevos_mes',
  presupuesto_ads: 'brief_presupuesto_ads',
  base_clientes: 'brief_base_clientes',
  resenas: 'brief_resenas_google',
  crm: 'brief_crm',
  agentes_ia: 'brief_agentes_ia',
  meta_bm: 'brief_meta_bm',
  meta_facturacion: 'brief_meta_facturacion',
  meta_clientes: 'brief_meta_clientes',
  capacidad: 'brief_capacidad',
  primeros_30: 'brief_resultado_30_dias',
  obstaculo: 'brief_obstaculo',
  nicho: 'nicho_modo',
  nicho_cual: 'nicho_detalle',
  nicho_ideas: 'nicho_candidatos',
  nicho_categorias: 'nicho_categorias_interes',
  rubros_no: 'nicho_descartes',
  experiencia: 'experiencia_industrias',
  trasfondo: 'experiencia_previa',
  pais_venta: 'mercado_pais',
  ciudades: 'mercado_ciudad',
  oferta: 'oferta_tipo',
  ticket_minimo: 'ltv_minimo',
};

/** Las cortas de las preguntas que sólo están en la plantilla de negocios. */
export const CLAVE_DE_LA_SKILL_DE_NEGOCIOS: Readonly<Record<string, string>> = {
  tipo_cliente: 'brief_tipo_cliente',
  diferencia: 'brief_diferencia',
  competidores: 'brief_competidores',
  servicio_estrella: 'brief_servicio_estrella',
  precio_estrella: 'brief_precio_estrella',
  promocion: 'brief_promocion',
};

/**
 * Las etiquetas del `<th>` que escribe la skill `ficha-de-cliente-aria` (su plantilla y su lista de preguntas; son las
 * de las fichas 1 de producción del 2026-12-18), por clave del formulario. Se suman, al armar el mapa, las etiquetas
 * del propio formulario.
 */
export const ETIQUETAS_DE_LA_SKILL: Readonly<Record<string, readonly string[]>> = {
  nombre: ['Nombre completo'],
  empresa: ['Nombre de tu negocio o marca'],
  pais_ciudad: ['País y ciudad'],
  email: ['Email'],
  telefono: ['WhatsApp (con código de país)'],
  sitio_web: ['Web e Instagram del negocio'],
  brief_rubro: ['¿En qué rubro está tu negocio?'],
  brief_que_vendes: ['¿Qué vendes, a quién y qué resultados les das?'],
  brief_servicios: ['Tus servicios'],
  brief_como_compra: ['¿Cómo te compran tus clientes?'],
  brief_antiguedad: ['¿Hace cuánto opera tu negocio?'],
  brief_donde_clientes: ['¿Dónde están tus clientes?'],
  brief_zona_atencion: ['¿En qué zona atiendes?'],
  brief_moneda: ['¿En qué moneda cobras?'],
  brief_facturacion_actual: ['Facturación mensual promedio de los últimos 3 meses'],
  brief_tiempo_nivel: ['¿Hace cuánto estás en ese nivel de facturación?'],
  brief_modelo_cobro: ['¿Cómo te pagan tus clientes?'],
  brief_ticket_entrada: ['Ticket promedio de un cliente nuevo'],
  brief_valor_cliente: ['Valor total de vida del cliente (LTV aproximado)'],
  brief_horas_semana: ['¿Cuántas horas a la semana trabajas tú?'],
  brief_tamano_equipo: ['Personas en tu equipo'],
  brief_canales: ['¿Cómo consigues clientes hoy?'],
  brief_quien_responde: ['¿Quién les responde cuando escriben?'],
  brief_tiempo_respuesta: ['¿En cuánto tiempo reciben respuesta?'],
  brief_inversion_ads: ['Inversión mensual en publicidad'],
  brief_leads_mes: ['Leads o interesados al mes (aprox.)'],
  brief_citas_mes: ['Citas o llamadas agendadas al mes'],
  brief_asisten_mes: ['¿A cuántas de esas citas sí asisten?'],
  brief_clientes_nuevos_mes: ['Clientes nuevos al mes (promedio)'],
  brief_presupuesto_ads: ['Presupuesto para invertir en publicidad desde ahora'],
  brief_base_clientes: ['Clientes anteriores registrados'],
  brief_resenas_google: ['Reseñas en Google y calificación'],
  brief_crm: ['¿Dónde guardas a tus clientes y prospectos?'],
  brief_agentes_ia: ['¿Ya usas agentes de IA (chat o voz)?'],
  brief_meta_bm: ['¿Tienes Business Manager de Meta activo?'],
  brief_meta_facturacion: ['Meta de facturación mensual a 6 meses'],
  brief_meta_clientes: ['Meta de clientes nuevos al mes dentro de 6 meses'],
  brief_capacidad: ['¿Cuántos clientes nuevos al mes puedes atender hoy sin que se te caiga la operación?'],
  brief_resultado_30_dias: ['¿Qué tiene que pasar en los primeros 30 días para que sientas que vas por buen camino?'],
  brief_obstaculo: ['¿Cuál es el mayor obstáculo que hoy te impide crecer?'],
  nicho_modo: ['¿Ya sabes a qué nicho quieres venderle?'],
  nicho_detalle: ['¿Cuál es tu nicho?'],
  nicho_candidatos: ['Escribe tus ideas tal como las tienes, sin filtrar.'],
  nicho_categorias_interes: ['¿Qué categorías te interesan?'],
  nicho_descartes: ['¿Hay algún rubro con el que no quieras trabajar?'],
  experiencia_industrias: ['¿En qué industrias tienes experiencia, contactos o resultados?'],
  experiencia_previa: ['¿Cuál es tu trasfondo profesional?'],
  mercado_pais: ['¿En qué país quieres vender?'],
  mercado_ciudad: ['¿En qué ciudades?'],
  oferta_tipo: ['¿Qué les vas a ofrecer?'],
  ltv_minimo: ['¿Cuánto paga como mínimo un cliente del negocio al que quieres venderle?'],
};

/** Opciones que la skill escribe distinto que el formulario: texto de la skill → opción del formulario. */
export const EQUIVALENCIAS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  brief_meta_bm: { 'Tengo Business Manager, pero sin cuenta publicitaria': 'Tengo Business Manager, pero no cuenta' },
};

/** Lo que la skill escribe cuando no hay respuesta (por si una celda viene sin la clase `falta`). */
const SIN_RESPUESTA = ['por responder', 'solo tu puedes responderla', 'confirmalo en el formulario'];

const TOPE_HTML = 1_000_000;

// ─── Texto ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Minúsculas, sin tildes ni espacios de más: para comparar etiquetas y opciones. */
function plegar(t: string): string {
  return t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Una etiqueta para buscarla en el mapa: sin signos de pregunta ni puntos, sin «(en {moneda})». */
function plegarEtiqueta(t: string): string {
  return plegar(t.replace(/\((?:en )?\{moneda\}\)/g, '').replace(/[¿?¡!:.]/g, ''));
}

const ENTIDADES: Readonly<Record<string, string>> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
  iquest: '¿', iexcl: '¡', middot: '·', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»',
};

function decodificar(t: string): string {
  return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (todo, ent: string) => {
    if (ent[0] === '#') {
      const n = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : todo;
    }
    return Object.hasOwn(ENTIDADES, ent) ? ENTIDADES[ent]! : todo;
  });
}

// ─── El lector de filas ────────────────────────────────────────────────────────────────────────────────────────────

/** Los atributos de una etiqueta: entre comillas dobles, simples o sin comillas; un `>` dentro de comillas no la cierra. */
const ATRIBUTOS = `((?:[^>"']|"[^"]*"|'[^']*')*)`;
const FILA = new RegExp(`<tr\\b${ATRIBUTOS}>([\\s\\S]*?)(?=<\\/tr\\s*>|<tr\\b|<\\/t(?:able|body)\\b|$)`, 'gi');
const CABECERA = new RegExp(`<th\\b${ATRIBUTOS}>([\\s\\S]*?)(?:<\\/th\\s*>|(?=<td\\b)|$)`, 'i');
const CELDA = new RegExp(`<td\\b${ATRIBUTOS}>([\\s\\S]*?)(?:<\\/td\\s*>|(?=<td\\b)|$)`, 'i');
const DE_DONDE = new RegExp(`<span\\b${ATRIBUTOS}>[\\s\\S]*?<\\/span\\s*>`, 'gi');
const ETIQUETA_HTML = new RegExp(`<\\/?[a-zA-Z][\\w:-]*${ATRIBUTOS}>`, 'g');
const UN_ATRIBUTO = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function atributosDe(crudo: string): Record<string, string> {
  const fuera: Record<string, string> = {};
  for (const m of crudo.matchAll(UN_ATRIBUTO)) {
    const nombre = m[1]!.toLowerCase();
    if (nombre in fuera) continue; // como el navegador: vale el primero
    fuera[nombre] = decodificar(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return fuera;
}

function clases(a: Record<string, string>): string[] {
  return (a.class ?? '').split(/\s+/).filter(Boolean);
}

/** El texto visible de un trozo de HTML: `<br>` y los cierres de bloque son saltos de línea; lo demás, sin etiquetas. */
function textoDe(html: string): string {
  const plano = decodificar(
    html
      .replace(/<br\b[^>]*>/gi, '\n')
      .replace(/<\/(?:p|div|li)\s*>/gi, '\n')
      .replace(ETIQUETA_HTML, ''),
  );
  return plano
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((l) => l.replace(/[ \t\r\f\v]+/g, ' ').trim())
    .filter((l, i, todas) => l !== '' || (i > 0 && i < todas.length - 1))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface Fila {
  clave: string | null;
  etiqueta: string | null;
  valor: string | null;
  texto: string;
  falta: boolean;
  /** `data-origen="deducido"`: el comprador no lo dijo con esas palabras. */
  deducida: boolean;
}

function* filasDe(html: string): Generator<Fila> {
  for (const m of html.matchAll(FILA)) {
    const atr = atributosDe(m[1] ?? '');
    const dentro = m[2] ?? '';
    const th = CABECERA.exec(dentro);
    const td = CELDA.exec(dentro);
    if (!td) continue;
    const atrTd = atributosDe(td[1] ?? '');
    const atrTh = th ? atributosDe(th[1] ?? '') : {};
    const clave = atr['data-clave'] ?? atrTd['data-clave'] ?? atrTh['data-clave'] ?? null;
    const valor = atr['data-valor'] ?? atrTd['data-valor'] ?? atrTh['data-valor'] ?? null;
    if (!th && clave === null) continue; // la tabla de cifras y cualquier otra fila sin pregunta
    const sinDeDonde = (td[2] ?? '').replace(DE_DONDE, (span, a: string) => (clases(atributosDe(a)).includes('de') ? '' : span));
    yield {
      clave,
      etiqueta: th ? textoDe(th[2] ?? '') : null,
      valor,
      texto: textoDe(sinDeDonde),
      falta: clases(atrTd).includes('falta'),
      deducida: (atr['data-origen'] ?? atrTd['data-origen'] ?? '').trim().toLowerCase() === 'deducido',
    };
  }
}

// ─── Las claves ────────────────────────────────────────────────────────────────────────────────────────────────────

// Tablas fijas, congeladas y derivadas sólo de constantes (ADR-0703: nada mutable en el nivel superior). Se buscan
// siempre con `Object.hasOwn`: una clave como «constructor» no puede traer algo del prototipo.
const porClave = (plantilla: Plantilla): Readonly<Record<string, Pregunta>> => Object.freeze(Object.fromEntries(preguntasDe(plantilla).map((p) => [p.clave, p])));
const PREGUNTAS: Readonly<Record<Plantilla, Readonly<Record<string, Pregunta>>>> = Object.freeze({ original: porClave('original'), negocios: porClave('negocios') });

function pregunta(clave: string, plantilla: Plantilla): Pregunta | null {
  return Object.hasOwn(PREGUNTAS[plantilla], clave) ? PREGUNTAS[plantilla][clave]! : null;
}

/** Etiqueta plegada → clave. Una etiqueta que apuntara a dos claves no se usa (queda `null`). */
const porEtiquetaDe = (plantilla: Plantilla): Readonly<Record<string, string | null>> => Object.freeze(
  (() => {
    const mapa: Record<string, string | null> = {};
    const sumar = (etiqueta: string, clave: string) => {
      const k = plegarEtiqueta(etiqueta);
      if (k === '') return;
      const ya = Object.hasOwn(mapa, k) ? mapa[k] : undefined;
      mapa[k] = ya === undefined || ya === clave ? clave : null;
    };
    for (const [clave, etiquetas] of Object.entries(ETIQUETAS_DE_LA_SKILL)) for (const e of etiquetas) sumar(e, clave);
    for (const p of preguntasDe(plantilla)) sumar(p.etiqueta, p.clave);
    return mapa;
  })(),
);
const POR_ETIQUETA: Readonly<Record<Plantilla, Readonly<Record<string, string | null>>>> = Object.freeze({ original: porEtiquetaDe('original'), negocios: porEtiquetaDe('negocios') });

/** La clave del formulario de una etiqueta del `<th>`, o `null` si no se reconoce (o es ambigua). */
export function claveDeLaEtiqueta(etiqueta: string, plantilla: Plantilla = 'original'): string | null {
  const k = plegarEtiqueta(etiqueta);
  return Object.hasOwn(POR_ETIQUETA[plantilla], k) ? (POR_ETIQUETA[plantilla][k] ?? null) : null;
}

function claveDelDato(dato: string, plantilla: Plantilla): string | null {
  const t = dato.trim();
  if (pregunta(t, plantilla)) return t;
  if (plantilla === 'negocios' && Object.hasOwn(CLAVE_DE_LA_SKILL_DE_NEGOCIOS, t)) return CLAVE_DE_LA_SKILL_DE_NEGOCIOS[t]!;
  return Object.hasOwn(CLAVE_DE_LA_SKILL, t) ? CLAVE_DE_LA_SKILL[t]! : null;
}

// ─── Los valores ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Un número de la celda, sólo si no es ambiguo: una sola cifra, sin rango, sin «más de», sin porcentaje. */
const CIFRA = /\d{1,3}(?:[.,'’ ]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d+)?/g;
const COTA = /\b(?:mas de|menos de|hasta|entre|minimo|maximo|al menos|por lo menos)\b/;

function numeroDe(texto: string): string | null {
  const t = texto.replace(/\u00a0/g, ' ').trim();
  if (t === '' || t.includes('%')) return null;
  if (COTA.test(plegar(t)) || /\d\s*\+|\+\s*\d/.test(t)) return null;
  const cifras = [...t.matchAll(CIFRA)];
  if (cifras.length !== 1) return null;
  const c = cifras[0]!;
  const n = normalizarNumero(c[0]);
  if (n === null) return null;
  const despues = plegar(t.slice((c.index ?? 0) + c[0].length));
  const por = /^(?:millon|millones)\b/.test(despues) ? 1_000_000 : /^(?:mil|k)\b/.test(despues) ? 1000 : 1;
  if (por === 1) return n;
  const total = Math.round(Number(n) * por * 100) / 100;
  return Number.isFinite(total) ? String(total) : null;
}

function quitarPuntoFinal(t: string): string {
  return t.replace(/[.\s]+$/, '');
}

/** La opción de la lista que es este texto (sin importar tildes ni mayúsculas), o `null`. */
function opcionDe(p: Pregunta, texto: string): string | null {
  const ops = p.opciones ?? [];
  const f = plegar(quitarPuntoFinal(texto));
  if (f === '') return null;
  const equivalencias = Object.hasOwn(EQUIVALENCIAS, p.clave) ? EQUIVALENCIAS[p.clave]! : {};
  for (const [de, a] of Object.entries(equivalencias)) if (plegar(de) === f && ops.includes(a)) return a;
  const iguales = ops.filter((o) => plegar(o) === f);
  if (iguales.length === 1) {
    const o = iguales[0]!;
    // «Otro» sin su texto no es una respuesta: el formulario pediría escribirlo.
    return p.otroAbreTexto && /^Otr[oa]$/.test(o) ? null : o;
  }
  if (p.otroAbreTexto) {
    const otro = /^otr([oa])\s*:\s*(\S[\s\S]*)$/i.exec(texto.trim());
    const nombre = ops.find((o) => /^Otr[oa]$/.test(o));
    if (otro && nombre) return `${nombre}: ${otro[2]!.trim()}`;
  }
  return null;
}

const MONEDAS_EN_PALABRAS: ReadonlyArray<[RegExp, string]> = [
  [/\bdolar(?:es)?\b/, 'USD'],
  [/\bsol(?:es)?\b/, 'PEN'],
  [/\beuros?\b/, 'EUR'],
  [/\bpesos? mexicanos?\b/, 'MXN'],
  [/\bpesos? colombianos?\b/, 'COP'],
];

/** La moneda: una opción de la lista, un código de 3 letras en mayúsculas, o el único código o nombre que se nombra. */
function monedaDe(p: Pregunta, texto: string): string | null {
  const t = quitarPuntoFinal(texto.trim());
  const directa = opcionDe(p, t);
  if (directa && directa !== 'Otra') return directa;
  if (/^[A-Z]{3}$/.test(t)) return t;
  const codigos = new Set([...t.matchAll(/\b[A-Z]{3}\b/g)].map((m) => m[0]).filter((c) => (p.opciones ?? []).includes(c)));
  const f = plegar(t);
  for (const [re, codigo] of MONEDAS_EN_PALABRAS) if (re.test(f)) codigos.add(codigo);
  return codigos.size === 1 ? [...codigos][0]! : null;
}

/**
 * Las opciones de una pregunta de varias, escritas en una celda («Boca a boca o referidos · Contenido orgánico»). Se
 * consumen de izquierda a derecha (la opción más larga primero, porque algunas llevan coma) con un separador entre
 * cada una. Si un trozo no es una opción, no se prerrellena ninguna.
 */
function variasDe(p: Pregunta, texto: string): string[] | null {
  const ops = [...(p.opciones ?? [])].map((o) => [plegar(o), o] as const).sort((a, b) => b[0].length - a[0].length);
  let resto = plegar(quitarPuntoFinal(texto.replace(/\n+/g, ' · ')));
  const fuera: string[] = [];
  while (resto !== '') {
    const hallada = ops.find(([f]) => resto.startsWith(f) && (resto.length === f.length || /^[\s·|,;/•]/.test(resto.slice(f.length))));
    if (!hallada) return null;
    fuera.push(hallada[1]);
    resto = resto.slice(hallada[0].length);
    if (resto === '') break;
    const sep = /^\s*(?:[·|,;/•]|y(?=\s)|e(?=\s))\s*/.exec(resto);
    if (!sep || sep[0].trim() === '') return null;
    resto = resto.slice(sep[0].length);
  }
  return fuera.length > 0 ? [...new Set(fuera)] : null;
}

function variasDelDato(p: Pregunta, dato: string): string[] | null {
  const trozos = dato.split('|').map((x) => x.trim()).filter(Boolean);
  if (trozos.length === 0) return null;
  const fuera: string[] = [];
  for (const t of trozos) {
    const o = opcionDe(p, t);
    if (!o) return null;
    fuera.push(o);
  }
  return [...new Set(fuera)];
}

/** Lo que `limpiar()` deja de este valor, mirando la pregunta como visible (su condición se mira aparte). */
function loQueAceptaElEnvio(p: Pregunta, v: string | string[], plantilla: Plantilla): string | string[] | undefined {
  const entrada: Record<string, unknown> = { [p.clave]: v };
  if (p.visibleSi?.es) entrada[p.visibleSi.clave] = p.visibleSi.valor;
  return limpiar(entrada, [], plantilla)[p.clave];
}

function valorDe(p: Pregunta, fila: Fila, plantilla: Plantilla): string | string[] | undefined {
  const candidatos = [fila.valor, fila.texto].filter((x): x is string => typeof x === 'string' && x.trim() !== '');
  let v: string | string[] | null = null;
  if (p.tipo === 'numero') {
    for (const c of candidatos) if ((v = numeroDe(c)) !== null) break;
  } else if (p.clave === 'brief_moneda') {
    for (const c of candidatos) if ((v = monedaDe(p, c)) !== null) break;
  } else if (p.tipo === 'opcion') {
    for (const c of candidatos) if ((v = opcionDe(p, c)) !== null) break;
  } else if (p.tipo === 'multiple') {
    if (fila.valor) v = variasDelDato(p, fila.valor);
    if (v === null && fila.texto) v = variasDe(p, fila.texto);
  } else {
    // Texto: el `data-valor`, que es la respuesta en primera persona («Administro…»). La celda le habla al comprador
    // («Administras…»), y es lo que queda si la ficha no lo trae. Con «Por responder» adentro no vale.
    v = candidatos.find((c) => !esSinRespuesta(c)) ?? null;
  }
  if (v === null) return undefined;
  return loQueAceptaElEnvio(p, v, plantilla);
}

function esSinRespuesta(texto: string): boolean {
  const f = plegar(quitarPuntoFinal(texto));
  return f === '' || SIN_RESPUESTA.includes(f) || f.includes('(ejemplo)');
}

// ─── La función ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * El prerrelleno del formulario del Welcome a partir de la ficha de cliente 1 del Brief (el documento entero de la
 * base o sólo el contenido). Claves = las de `formulario.ts`, en su orden; varias opciones, en lista. Una fila con
 * `data-clave` manda sobre la que se reconoce por la etiqueta. HTML vacío o sin filas reconocibles: `{}`.
 */
export function prerellenoDeLaFicha1(html: string, plantilla: Plantilla = 'original'): Record<string, string | string[]> {
  return leerLaFicha1(html, plantilla).respuestas;
}

/** Lo mismo, con las claves que el Brief dedujo (de las que quedaron en `respuestas`). */
export function leerLaFicha1(html: string, plantilla: Plantilla = 'original'): { respuestas: Record<string, string | string[]>; deducidas: string[] } {
  if (typeof html !== 'string' || html.trim() === '') return { respuestas: {}, deducidas: [] };
  const limpio = html
    .slice(0, TOPE_HTML)
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '');

  const sePuedenDeducir = plantilla === 'negocios' ? SE_PUEDEN_DEDUCIR_DE_NEGOCIOS : SE_PUEDEN_DEDUCIR;
  const preguntas = preguntasDe(plantilla);
  const porDato = new Map<string, string | string[]>();
  const porEtiqueta = new Map<string, string | string[]>();
  const deducidas = new Set<string>();
  for (const fila of filasDe(limpio)) {
    const delDato = fila.clave !== null ? claveDelDato(fila.clave, plantilla) : null;
    const clave = delDato ?? (fila.etiqueta !== null ? claveDeLaEtiqueta(fila.etiqueta, plantilla) : null);
    if (clave === null) continue;
    const destino = delDato !== null ? porDato : porEtiqueta;
    if (destino.has(clave)) continue;
    if (fila.falta || DEL_CONTACTO.includes(clave)) continue;
    // Un texto de «sin respuesta» (aunque la celda venga sin la clase) no se ofrece; una celda vacía, sólo con su dato.
    if (fila.texto !== '' ? esSinRespuesta(fila.texto) : !fila.valor?.trim()) continue;
    const p = pregunta(clave, plantilla);
    if (!p) continue;
    if (fila.deducida && !sePuedenDeducir.includes(clave)) continue;
    const v = valorDe(p, fila, plantilla);
    if (v === undefined) continue;
    destino.set(clave, v);
    if (destino === porDato && fila.deducida) deducidas.add(clave);
  }

  const juntas: Record<string, string | string[]> = {};
  for (const p of preguntas) {
    const v = porDato.get(p.clave) ?? porEtiqueta.get(p.clave);
    if (v !== undefined) juntas[p.clave] = v;
  }
  // Una condicional que su condición (prerrellenada) oculta no se ofrece; si la condición no consta, se deja.
  for (const p of preguntas) {
    if (!p.visibleSi || juntas[p.clave] === undefined) continue;
    const condicion = juntas[p.visibleSi.clave];
    if (typeof condicion !== 'string') continue;
    const visible = p.visibleSi.es ? condicion === p.visibleSi.valor : condicion !== p.visibleSi.valor;
    if (!visible) delete juntas[p.clave];
  }
  return { respuestas: juntas, deducidas: Object.keys(juntas).filter((c) => deducidas.has(c)) };
}
