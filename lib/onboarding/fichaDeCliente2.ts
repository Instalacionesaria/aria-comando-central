// La ficha de cliente 2 POR REGLAS, sin IA (tanda G del nivel 2, pieza G4, 2026-12-18). Puro: sin base ni red.
//
// Sigue el patrón de la ficha que arma el n8n de Walter para ARIA (perfil de cliente, uso interno):
//   · la cabecera: iniciales, nombre, «Fundador de [empresa]», la fase sugerida, 3 cifras (facturación hoy, meta a 6
//     meses, puntos definidos x/17) y las pestañas de las 5 fases;
//   · Su negocio (6 líneas), Su avance (una barra por fase y la leyenda) y Contacto;
//   · las 5 cajas de fase con los 17 puntos fijos, cada uno con su valor, su detalle y su estado (Definido, Parcial o
//     Sin definir).
// Lo que en la de n8n redacta la IA (la síntesis, los puntos de atención y las preguntas para la kickoff) va en un
// bloque OCULTO y VACÍO, preparado para cuando llegue el prompt de Walter. Al final, plegado, van las respuestas tal
// cual con sus preguntas: el Research necesita los datos que la ficha resume.
//
// Las reglas de cada punto y de la fase sugerida salen de comparar las fichas reales de n8n con sus respuestas crudas;
// están escritas, con lo que se midió, en docs/3-agentes/nivel-2/PLAN-TANDA-G.md («Reglas de la ficha 2 (G4)»).
//
// LAS PREGUNTAS OCULTAS (149): lo que la empresa no pregunta no es un dato que falte. Un punto cuyas preguntas `base` están
// todas ocultas y sin respuesta no entra en la cuenta («x/16»); si falta sólo una de las dos que usa, alcanza con la otra.
// Los rótulos son siempre los originales, aunque la empresa haya cambiado cómo se dicen: es la ficha del equipo y los
// agentes.
//
// El punto «Casos de éxito» (el 18.º) salió el 2026-12-28 con su única pregunta, `brief_autoriza_caso`.
//
// La marca es la de la empresa que vende, no ARIA. El estilo sale de los tokens de la envoltura de la ficha del lead
// (120/144), en un <style> propio. El documento cumple las reglas del HTML de las fichas (`agentes._reglas_del_html`,
// 118): sin <meta>, sin <svg>, sin atributos de evento y sólo enlaces http(s), mailto:, tel: o #. Todo el texto del
// comprador va escapado: es contenido de afuera.

import type { Pregunta } from './formulario.ts';
import { pasosDe, preguntasDe, type Plantilla } from './plantillas.ts';
import { normalizarNumero, type Respuestas } from './respuestas.ts';

export type EstadoDelPunto = 'definido' | 'parcial' | 'pendiente';
export type FaseDeLaFicha = 'Foundations' | 'Systems' | 'Grow' | 'Sales' | 'Scale';

export const FASES_DE_LA_FICHA: readonly FaseDeLaFicha[] = ['Foundations', 'Systems', 'Grow', 'Sales', 'Scale'];

/** Las fases que deciden dónde arranca: Systems no, porque es lo que instala el programa (así lo hace la de n8n). */
export const FASES_QUE_DECIDEN: readonly FaseDeLaFicha[] = ['Foundations', 'Grow', 'Sales', 'Scale'];

export const ROTULO_DEL_ESTADO: Readonly<Record<EstadoDelPunto, string>> = {
  definido: 'Definido',
  parcial: 'Parcial',
  pendiente: 'Sin definir',
};

export interface PuntoDeLaFicha {
  fase: FaseDeLaFicha;
  nombre: string;
  /** Las preguntas (claves de `formulario.ts`) que usa la regla. */
  claves: readonly string[];
  estado: EstadoDelPunto;
  valor: string;
  /** El valor es un «no hay dato» (se pinta apagado). */
  sinValor: boolean;
  detalle: string | null;
}

export interface EvaluacionDeLaFicha2 {
  puntos: PuntoDeLaFicha[];
  faseSugerida: FaseDeLaFicha;
  definidos: number;
  /** Los números que se repiten en 5 respuestas o más (relleno): no cuentan como dato. */
  numerosDeRelleno: string[];
}

export interface EntradaDeLaFicha2 {
  respuestas: Respuestas;
  empresaVendedora: string;
  fecha: Date;
  /** Las preguntas que la empresa sacó de su Welcome (149). */
  ocultas?: readonly string[];
  /** Con qué preguntas se llenó (157). */
  plantilla?: Plantilla;
}

// ── Leer las respuestas ────────────────────────────────────────────────────────────────────────────────────────────

const SIN_DATO = 'Sin dato en el formulario';
/** Un mismo número escrito en tantas respuestas (o más) es relleno, no un dato («1222» en 13 campos). */
const REPETICIONES_DE_RELLENO = 5;
/** Los números chicos se repiten de verdad (1 cita, 1 cliente, 1 persona): el relleno se busca desde aquí. */
const RELLENO_DESDE = 10;
/** El mismo texto en tantas respuestas largas (o más) es relleno («Carlos» en todas). */
const TEXTOS_DE_RELLENO = 3;

/** Los datos de contacto no se comparan contra el nombre ni la empresa (son el nombre y la empresa). */
const NO_SE_COMPARAN: readonly string[] = Object.freeze(['nombre', 'empresa', 'email', 'telefono', 'sitio_web', 'pais_ciudad']);

function crudo(r: Respuestas, clave: string): string {
  const v = r[clave];
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string').join(', ').trim();
  return typeof v === 'string' ? v.trim() : '';
}

function lista(r: Respuestas, clave: string): string[] {
  const v = r[clave];
  const todos = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
  return todos.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter((x) => x !== '');
}

function numeroCrudo(r: Respuestas, clave: string): number | null {
  const t = crudo(r, clave);
  if (t === '') return null;
  const n = normalizarNumero(t);
  if (n === null) return null;
  const v = Number(n);
  return Number.isFinite(v) ? v : null;
}

const minusculas = (t: string) => t.normalize('NFC').toLocaleLowerCase('es').replace(/\s+/g, ' ').trim();

class Lector {
  readonly relleno: Set<number>;
  private readonly textosDeRelleno: Set<string>;
  private readonly nombres: Set<string>;
  private readonly r: Respuestas;
  private readonly ocultas: readonly string[];

  constructor(r: Respuestas, ocultas: readonly string[], plantilla: Plantilla) {
    this.r = r;
    this.ocultas = ocultas;
    const preguntas = preguntasDe(plantilla);
    const numericas = preguntas.filter((p) => p.tipo === 'numero').map((p) => p.clave);
    // Sólo las largas: las cortas repiten de verdad (la ciudad en «País y ciudad», la zona y el mercado).
    const largas = preguntas.filter((p) => p.tipo === 'texto_largo').map((p) => p.clave);
    const veces = new Map<number, number>();
    for (const clave of numericas) {
      const n = numeroCrudo(r, clave);
      if (n !== null && n >= RELLENO_DESDE) veces.set(n, (veces.get(n) ?? 0) + 1);
    }
    this.relleno = new Set([...veces].filter(([, k]) => k >= REPETICIONES_DE_RELLENO).map(([n]) => n));

    const textos = new Map<string, number>();
    for (const clave of largas) {
      const t = minusculas(crudo(r, clave));
      if (t !== '') textos.set(t, (textos.get(t) ?? 0) + 1);
    }
    this.textosDeRelleno = new Set([...textos].filter(([, k]) => k >= TEXTOS_DE_RELLENO).map(([t]) => t));
    this.nombres = new Set([crudo(r, 'nombre'), crudo(r, 'empresa')].map(minusculas).filter((t) => t !== ''));
  }

  /** La empresa no la pregunta y no hay respuesta de antes: no es un dato que falte. */
  noSePregunta(clave: string): boolean {
    return this.ocultas.includes(clave) && crudo(this.r, clave) === '';
  }

  texto(clave: string): string {
    return crudo(this.r, clave);
  }

  lista(clave: string): string[] {
    return lista(this.r, clave);
  }

  /** Un número que sirve: escrito, legible y que no es relleno. */
  numero(clave: string): number | null {
    const n = numeroCrudo(this.r, clave);
    return n === null || this.relleno.has(n) ? null : n;
  }

  /** Lo escrito era un número de relleno (para decirlo en el detalle). */
  esRelleno(clave: string): boolean {
    const n = numeroCrudo(this.r, clave);
    return n !== null && this.relleno.has(n);
  }

  /** Un texto libre que sirve: tiene letras, no repite el nombre ni la empresa y no es el relleno de todo el formulario. */
  util(clave: string): string {
    const t = crudo(this.r, clave);
    if (!/\p{L}/u.test(t)) return '';
    const m = minusculas(t);
    if (this.textosDeRelleno.has(m)) return '';
    if (!NO_SE_COMPARAN.includes(clave) && this.nombres.has(m)) return '';
    return t;
  }

  /** Una opción elegida: la respuesta tal cual («Otro: x» queda en «x»). */
  opcion(clave: string): string {
    return crudo(this.r, clave).replace(/^Otr[oa]:\s*/, '');
  }

  get moneda(): string {
    const t = crudo(this.r, 'brief_moneda');
    if (/^[A-Za-z]{3}$/.test(t)) return t.toUpperCase();
    const otra = /^Otr[oa]:\s*([A-Za-z]{3})\s*$/.exec(t);
    return otra ? otra[1]!.toUpperCase() : '';
  }
}

// ── Formatos ───────────────────────────────────────────────────────────────────────────────────────────────────────

function miles(n: number): string {
  const [entero, dec] = (Math.round(n * 100) / 100).toFixed(2).split('.') as [string, string];
  const conComas = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const decimales = dec.replace(/0+$/, '');
  return decimales ? `${conComas}.${decimales}` : conComas;
}

/** Un monto con su moneda, como lo escribe la ficha de n8n: «$12,000», «S/ 2,000». Sin moneda, sólo la cifra. */
export function dinero(n: number, moneda: string): string {
  const cifra = miles(n);
  switch (moneda) {
    case 'USD':
      return `$${cifra}`;
    case 'PEN':
      return `S/ ${cifra}`;
    case 'EUR':
      return `€${cifra}`;
    case '':
      return cifra;
    default:
      return `${moneda} ${cifra}`;
  }
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** La fecha en Lima (UTC−5, sin horario de verano): «18 dic 2026». */
function fechaCorta(fecha: Date): string {
  const lima = new Date(fecha.getTime() - 5 * 3600 * 1000);
  return `${lima.getUTCDate()} ${MESES[lima.getUTCMonth()]} ${lima.getUTCFullYear()}`;
}

function recortar(t: string, tope: number): string {
  const limpio = t.replace(/\s+/g, ' ').trim();
  if (limpio.length <= tope) return limpio;
  const corte = limpio.slice(0, tope);
  const espacio = corte.lastIndexOf(' ');
  return `${(espacio > tope * 0.6 ? corte.slice(0, espacio) : corte).replace(/[\s,.;:–-]+$/, '')}…`;
}

const palabras = (t: string) => t.split(/\s+/).filter((x) => /\p{L}|\d/u.test(x)).length;

function escapar(t: string): string {
  return t
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    // El «=» también: así un texto del comprador como «src=x» no se lee como atributo (las reglas del HTML de la 118).
    .replace(/=/g, '&#61;');
}

// ── Los 17 puntos ──────────────────────────────────────────────────────────────────────────────────────────────────

interface Resultado {
  estado: EstadoDelPunto;
  valor: string | null;
  detalle?: string | null;
}

interface DefinicionDelPunto {
  fase: FaseDeLaFicha;
  nombre: string;
  claves: readonly string[];
  /** Las que deciden el punto, si no son todas `claves`: con todas ocultas, el punto no se cuenta. */
  base?: readonly string[];
  regla: (l: Lector) => Resultado;
}

const relleno = (l: Lector, ...claves: string[]): string | null => {
  const dudosos = claves.filter((c) => l.esRelleno(c));
  return dudosos.length > 0
    ? `Dato dudoso: ${dudosos.map((c) => `«${l.texto(c)}»`).join(', ')} se repite en muchas respuestas. Confírmalo en la kickoff.`
    : null;
};

const juntar = (...partes: (string | null | undefined | false)[]) => partes.filter((x): x is string => !!x).join(' · ');

export const PUNTOS_DE_LA_FICHA: readonly DefinicionDelPunto[] = [
  // ── Foundations ──
  {
    fase: 'Foundations',
    nombre: 'Nicho y segmento',
    claves: ['nicho_modo', 'nicho_detalle', 'nicho_candidatos', 'nicho_categorias_interes', 'nicho_descartes'],
    regla: (l) => {
      const modo = l.opcion('nicho_modo');
      const detalle = l.util('nicho_detalle');
      const descarta = l.util('nicho_descartes');
      const extra = descarta ? `Descarta: ${recortar(descarta, 120)}` : null;
      if (modo === 'Sí, tengo uno' && detalle) return { estado: 'definido', valor: recortar(detalle, 140), detalle: extra };
      if (modo === 'Sí, tengo uno') return { estado: 'parcial', valor: 'Dice tener un nicho, sin detallarlo', detalle: extra };
      if (modo === 'Tengo varias ideas y no sé cuál elegir') {
        const ideas = l.util('nicho_candidatos');
        return { estado: 'parcial', valor: ideas ? `Varias ideas: ${recortar(ideas, 120)}` : 'Tiene varias ideas, sin elegir', detalle: extra };
      }
      const categorias = l.lista('nicho_categorias_interes');
      if (modo === 'No tengo nicho todavía' && categorias.length > 0) {
        return { estado: 'parcial', valor: `Sin nicho; le interesan: ${categorias.join(', ')}`, detalle: extra };
      }
      return { estado: 'pendiente', valor: modo === 'No tengo nicho todavía' ? 'No tiene nicho todavía' : null, detalle: extra };
    },
  },
  {
    fase: 'Foundations',
    nombre: 'Cliente ideal (ICP)',
    claves: ['nicho_detalle', 'mercado_ciudad', 'mercado_pais'],
    regla: (l) => {
      const detalle = l.opcion('nicho_modo') === 'Sí, tengo uno' ? l.util('nicho_detalle') : '';
      const mercado = juntar(l.util('mercado_ciudad'), l.util('mercado_pais'));
      const donde = mercado ? `Mercado: ${recortar(mercado, 100)}` : null;
      const n = palabras(detalle);
      if (n >= 6) return { estado: 'definido', valor: recortar(detalle, 140), detalle: donde };
      if (n >= 3) return { estado: 'parcial', valor: recortar(detalle, 140), detalle: juntar('Falta bajar el perfil del comprador', donde) };
      return { estado: 'pendiente', valor: detalle ? `Sólo el rubro: ${recortar(detalle, 80)}` : null, detalle: donde };
    },
  },
  {
    fase: 'Foundations',
    nombre: 'Oferta',
    claves: ['oferta_tipo', 'brief_que_vendes', 'brief_servicios'],
    regla: (l) => {
      const tipo = l.opcion('oferta_tipo');
      const vende = l.util('brief_que_vendes');
      const servicios = l.util('brief_servicios');
      const lineas = servicios ? servicios.split(/\n+/).filter((x) => x.trim() !== '').length : 0;
      const det = juntar(vende && recortar(vende, 160), lineas > 0 && `${lineas} ${lineas === 1 ? 'servicio listado' : 'servicios listados'}`) || null;
      if (tipo && (vende || servicios || tipo.startsWith('Un sistema'))) return { estado: 'definido', valor: tipo, detalle: det };
      if (tipo) return { estado: 'parcial', valor: tipo, detalle: 'Sin describir qué vende' };
      if (vende || servicios) return { estado: 'parcial', valor: recortar(vende || servicios, 140), detalle: 'No eligió qué va a ofrecer' };
      return { estado: 'pendiente', valor: null };
    },
  },
  {
    fase: 'Foundations',
    nombre: 'Precio y modelo de cobro',
    claves: ['brief_modelo_cobro', 'brief_ticket_entrada', 'brief_moneda'],
    base: ['brief_modelo_cobro', 'brief_ticket_entrada'],
    regla: (l) => {
      const modelo = l.opcion('brief_modelo_cobro');
      const ticket = l.numero('brief_ticket_entrada');
      const conTicket = ticket !== null && ticket > 0;
      const monto = conTicket ? `entrada ${dinero(ticket, l.moneda)}` : null;
      if (modelo && conTicket) return { estado: 'definido', valor: juntar(modelo, monto) };
      if (modelo && l.noSePregunta('brief_ticket_entrada')) return { estado: 'definido', valor: modelo };
      if (conTicket && l.noSePregunta('brief_modelo_cobro')) return { estado: 'definido', valor: `Ticket de ${monto}` };
      if (modelo) return { estado: 'parcial', valor: `${modelo}, monto sin dato claro`, detalle: relleno(l, 'brief_ticket_entrada') };
      if (conTicket) return { estado: 'parcial', valor: `Ticket de ${monto}`, detalle: 'Sin modelo de cobro' };
      return { estado: 'pendiente', valor: null, detalle: relleno(l, 'brief_ticket_entrada') };
    },
  },
  // ── Systems ──
  {
    fase: 'Systems',
    nombre: 'CRM',
    claves: ['brief_crm'],
    regla: (l) => {
      const crm = l.opcion('brief_crm');
      if (crm === 'GoHighLevel') return { estado: 'definido', valor: 'Usa GoHighLevel como CRM' };
      if (crm === 'Otro CRM') return { estado: 'parcial', valor: 'Usa otro CRM' };
      if (crm === 'Excel o Google Sheets') return { estado: 'parcial', valor: 'Usa Excel o Google Sheets, sin CRM' };
      if (crm === 'WhatsApp o libreta') return { estado: 'pendiente', valor: 'Guarda sus clientes en WhatsApp o en una libreta' };
      if (crm) return { estado: 'pendiente', valor: 'No guarda sus clientes en ningún lado' };
      return { estado: 'pendiente', valor: null };
    },
  },
  {
    fase: 'Systems',
    nombre: 'Agentes de IA',
    claves: ['brief_agentes_ia'],
    regla: (l) => {
      const a = l.opcion('brief_agentes_ia');
      if (a === 'Sí, funcionando con clientes') return { estado: 'definido', valor: 'Agentes de IA funcionando con clientes' };
      if (a === 'Solo pruebas') return { estado: 'parcial', valor: 'Agentes de IA sólo en pruebas' };
      if (a) return { estado: 'pendiente', valor: 'No usa agentes de IA' };
      return { estado: 'pendiente', valor: null };
    },
  },
  {
    fase: 'Systems',
    nombre: 'Atención a leads y clientes',
    claves: ['brief_quien_responde', 'brief_tiempo_respuesta'],
    base: ['brief_quien_responde'],
    regla: (l) => {
      const quien = l.opcion('brief_quien_responde');
      const tiempo = l.opcion('brief_tiempo_respuesta');
      const QUIEN: Record<string, string> = {
        Yo: 'Responde personalmente',
        'Alguien de mi equipo': 'Responde alguien de su equipo',
        'Un bot o agente de IA': 'Responde un bot o agente de IA',
      };
      if (QUIEN[quien] && l.noSePregunta('brief_tiempo_respuesta')) return { estado: 'definido', valor: QUIEN[quien]! };
      const det = tiempo ? `Tiempo de respuesta: ${tiempo.toLocaleLowerCase('es')}` : 'Sin tiempo de respuesta';
      if (QUIEN[quien] && (tiempo === 'Menos de 5 minutos' || tiempo === 'Dentro de la hora')) return { estado: 'definido', valor: QUIEN[quien]!, detalle: det };
      if (QUIEN[quien]) return { estado: 'parcial', valor: QUIEN[quien]!, detalle: det };
      if (quien) return { estado: 'pendiente', valor: 'Nadie en particular responde a los leads' };
      return { estado: 'pendiente', valor: null };
    },
  },
  // ── Grow ──
  {
    fase: 'Grow',
    nombre: 'Canales de adquisición',
    claves: ['brief_canales'],
    regla: (l) => {
      const canales = l.lista('brief_canales').filter((c) => c !== 'Todavía no tengo un sistema');
      if (canales.length >= 3) return { estado: 'definido', valor: canales.join(', ') };
      if (canales.length > 0) return { estado: 'parcial', valor: canales.join(', '), detalle: canales.length === 1 ? 'Un solo canal' : null };
      return { estado: 'pendiente', valor: l.lista('brief_canales').length > 0 ? 'Todavía no tiene un sistema para conseguir clientes' : null };
    },
  },
  {
    fase: 'Grow',
    nombre: 'Publicidad pagada',
    claves: ['brief_inversion_ads', 'brief_presupuesto_ads', 'brief_meta_bm'],
    base: ['brief_inversion_ads'],
    regla: (l) => {
      const inv = l.numero('brief_inversion_ads');
      const pres = l.numero('brief_presupuesto_ads');
      const bm = l.opcion('brief_meta_bm');
      const det = juntar(pres !== null && `Presupuesto desde ahora: ${dinero(pres, l.moneda)}`, bm && `Business Manager de Meta: ${bm}`) || null;
      if (inv !== null && inv > 0) {
        const valor = `Invierte ${dinero(inv, l.moneda)} al mes`;
        if ((bm === 'Sí' || l.noSePregunta('brief_meta_bm')) && (pres === null || pres <= inv)) return { estado: 'definido', valor, detalle: det };
        return { estado: 'parcial', valor, detalle: det };
      }
      if (inv === 0) return { estado: 'pendiente', valor: 'No invierte en publicidad hoy', detalle: det };
      return { estado: 'pendiente', valor: null, detalle: relleno(l, 'brief_inversion_ads') ?? det };
    },
  },
  {
    fase: 'Grow',
    nombre: 'Volumen de leads',
    claves: ['brief_leads_mes'],
    regla: (l) => {
      const n = l.numero('brief_leads_mes');
      if (n !== null && n > 0) return { estado: 'definido', valor: `${miles(n)} leads al mes` };
      if (n === 0) return { estado: 'pendiente', valor: 'No recibe leads hoy' };
      return { estado: 'pendiente', valor: null, detalle: relleno(l, 'brief_leads_mes') };
    },
  },
  // ── Sales ──
  {
    fase: 'Sales',
    nombre: 'Citas y asistencia',
    claves: ['brief_citas_mes', 'brief_asisten_mes', 'brief_como_compra'],
    base: ['brief_citas_mes', 'brief_asisten_mes'],
    regla: (l) => {
      if (l.opcion('brief_como_compra') === 'Directo, sin hablar con nadie (tienda o web)') {
        return { estado: 'pendiente', valor: 'Vende directo, sin cita' };
      }
      const citas = l.numero('brief_citas_mes');
      const asisten = l.numero('brief_asisten_mes');
      const hayCitas = citas !== null && citas > 0;
      const hayAsisten = asisten !== null && asisten > 0;
      if (hayCitas && hayAsisten && asisten <= citas) {
        return { estado: 'definido', valor: `${miles(citas)} citas al mes, asisten ${miles(asisten)}`, detalle: `Asistencia del ${Math.round((asisten / citas) * 100)}%` };
      }
      if (hayCitas && l.noSePregunta('brief_asisten_mes')) return { estado: 'definido', valor: `${miles(citas)} citas al mes` };
      if (hayAsisten && l.noSePregunta('brief_citas_mes')) return { estado: 'definido', valor: `Asisten ${miles(asisten)} citas al mes` };
      if (hayCitas || hayAsisten) {
        return { estado: 'parcial', valor: juntar(hayCitas && `${miles(citas!)} citas al mes`, hayAsisten && `asisten ${miles(asisten!)}`), detalle: hayCitas && hayAsisten ? 'Asisten más de las que agenda: revisar' : null };
      }
      return { estado: 'pendiente', valor: null, detalle: relleno(l, 'brief_citas_mes', 'brief_asisten_mes') };
    },
  },
  {
    fase: 'Sales',
    nombre: 'Cierres por mes',
    claves: ['brief_clientes_nuevos_mes', 'brief_leads_mes', 'brief_meta_clientes'],
    base: ['brief_clientes_nuevos_mes'],
    regla: (l) => {
      const n = l.numero('brief_clientes_nuevos_mes');
      const leads = l.numero('brief_leads_mes');
      const meta = l.numero('brief_meta_clientes');
      const det = meta !== null && meta > 0 ? `Meta: ${miles(meta)} al mes` : null;
      if (n === null) return { estado: 'pendiente', valor: null, detalle: relleno(l, 'brief_clientes_nuevos_mes') };
      if (n === 0) return { estado: 'pendiente', valor: 'No está cerrando clientes nuevos', detalle: det };
      const valor = `${miles(n)} ${n === 1 ? 'cliente nuevo' : 'clientes nuevos'} al mes`;
      if (n >= 2 && (leads === null || n < leads)) return { estado: 'definido', valor, detalle: det };
      return { estado: 'parcial', valor, detalle: leads !== null && n >= leads ? 'Cierra tantos como leads recibe: revisar' : det };
    },
  },
  {
    fase: 'Sales',
    nombre: 'Ticket y valor por cliente',
    claves: ['brief_ticket_entrada', 'brief_valor_cliente', 'ltv_minimo'],
    base: ['brief_ticket_entrada', 'brief_valor_cliente'],
    regla: (l) => {
      const ticket = l.numero('brief_ticket_entrada');
      const valor = l.numero('brief_valor_cliente');
      const ltv = l.numero('ltv_minimo');
      const m = l.moneda;
      const partes = juntar(ticket !== null && ticket > 0 && `Ticket de entrada ${dinero(ticket, m)}`, valor !== null && valor > 0 && `valor por cliente ${dinero(valor, m)}`);
      const det = ltv !== null && ltv > 0 ? `Su mercado paga como mínimo ${miles(ltv)}` : null;
      if (ticket !== null && ticket > 0 && valor !== null && valor >= ticket) return { estado: 'definido', valor: partes, detalle: det };
      if (partes && (l.noSePregunta('brief_valor_cliente') || l.noSePregunta('brief_ticket_entrada'))) return { estado: 'definido', valor: partes, detalle: det };
      if (partes || det) return { estado: 'parcial', valor: partes || 'Sin ticket ni valor por cliente confiables', detalle: juntar(det, relleno(l, 'brief_ticket_entrada', 'brief_valor_cliente')) || null };
      return { estado: 'pendiente', valor: null, detalle: relleno(l, 'brief_ticket_entrada', 'brief_valor_cliente') };
    },
  },
  // ── Scale ──
  {
    fase: 'Scale',
    nombre: 'Equipo',
    claves: ['brief_tamano_equipo'],
    regla: (l) => {
      const n = l.numero('brief_tamano_equipo');
      if (n !== null && n >= 1) return { estado: 'definido', valor: `Equipo de ${miles(n)} ${n === 1 ? 'persona' : 'personas'}` };
      if (n === 0) return { estado: 'pendiente', valor: 'Sin equipo: trabaja por su cuenta' };
      return { estado: 'pendiente', valor: null, detalle: relleno(l, 'brief_tamano_equipo') };
    },
  },
  {
    fase: 'Scale',
    nombre: 'Clientes y capacidad',
    claves: ['brief_base_clientes', 'brief_capacidad', 'brief_meta_clientes'],
    base: ['brief_base_clientes', 'brief_capacidad'],
    regla: (l) => {
      const base = l.numero('brief_base_clientes');
      const cap = l.numero('brief_capacidad');
      const meta = l.numero('brief_meta_clientes');
      const hayBase = base !== null && base > 0;
      const hayCap = cap !== null && cap > 0;
      const valor = juntar(hayBase && `Base de ${miles(base!)} clientes`, hayCap && `puede atender ${miles(cap!)} nuevos al mes`);
      if (hayBase && hayCap && (meta === null || cap! >= meta)) return { estado: 'definido', valor, detalle: meta !== null ? `Meta: ${miles(meta)} nuevos al mes` : null };
      if (hayBase && l.noSePregunta('brief_capacidad')) return { estado: 'definido', valor };
      if (hayCap && l.noSePregunta('brief_base_clientes') && (meta === null || cap! >= meta)) return { estado: 'definido', valor };
      if (hayBase || hayCap) {
        const det = hayCap && meta !== null && cap! < meta ? `La meta (${miles(meta)} al mes) pasa su capacidad` : !hayCap ? 'Sin dato de capacidad' : 'Sin base de clientes registrada';
        return { estado: 'parcial', valor, detalle: det };
      }
      return { estado: 'pendiente', valor: null, detalle: relleno(l, 'brief_base_clientes', 'brief_capacidad') };
    },
  },
  {
    fase: 'Scale',
    nombre: 'Obstáculo principal',
    claves: ['brief_obstaculo'],
    regla: (l) => {
      const o = l.util('brief_obstaculo');
      if (palabras(o) >= 4) return { estado: 'definido', valor: recortar(o, 160) };
      if (o) return { estado: 'parcial', valor: recortar(o, 160), detalle: 'Contado en pocas palabras' };
      return { estado: 'pendiente', valor: l.texto('brief_obstaculo') ? 'No especificado con claridad' : null };
    },
  },
  {
    fase: 'Scale',
    nombre: 'Tiempo para el programa',
    claves: ['brief_horas_semana'],
    regla: (l) => {
      const h = l.numero('brief_horas_semana');
      if (h !== null && h > 0 && h <= 100) return { estado: 'definido', valor: `${miles(h)} horas por semana` };
      if (h !== null && h > 100) return { estado: 'parcial', valor: `${miles(h)} horas por semana`, detalle: 'Más de 100 horas: revisar' };
      return { estado: 'pendiente', valor: null, detalle: relleno(l, 'brief_horas_semana') };
    },
  },
];

/** Los 3 puntos de Foundations que cambian en la plantilla de negocios: no se le pregunta por nicho ni por qué sistema de IA
 *  va a ofrecer, sino a quién le vende, contra quién compite y qué servicio quiere impulsar. */
const FOUNDATIONS_DE_NEGOCIOS: readonly DefinicionDelPunto[] = [
  {
    fase: 'Foundations',
    nombre: 'Cliente ideal (ICP)',
    claves: ['nicho_detalle', 'brief_tipo_cliente', 'nicho_descartes', 'mercado_ciudad', 'mercado_pais'],
    base: ['nicho_detalle'],
    regla: (l) => {
      const detalle = l.util('nicho_detalle');
      const tipo = l.opcion('brief_tipo_cliente');
      const evita = l.util('nicho_descartes');
      const mercado = juntar(l.util('mercado_ciudad'), l.util('mercado_pais'));
      const det = juntar(tipo && `Le vende ${tipo.toLocaleLowerCase('es')}`, mercado && `Mercado: ${recortar(mercado, 100)}`, evita && `Evita: ${recortar(evita, 100)}`) || null;
      if (palabras(detalle) >= 6) return { estado: 'definido', valor: recortar(detalle, 140), detalle: det };
      if (detalle) return { estado: 'parcial', valor: recortar(detalle, 140), detalle: juntar('Falta bajar el perfil del comprador', det) };
      return { estado: 'pendiente', valor: null, detalle: det };
    },
  },
  {
    fase: 'Foundations',
    nombre: 'Ventaja y competencia',
    claves: ['brief_diferencia', 'brief_competidores'],
    regla: (l) => {
      const ventaja = l.util('brief_diferencia');
      const competidores = l.util('brief_competidores');
      const det = competidores ? `Compite con: ${recortar(competidores, 140)}` : null;
      if (ventaja && (competidores || l.noSePregunta('brief_competidores'))) return { estado: 'definido', valor: recortar(ventaja, 160), detalle: det };
      if (ventaja) return { estado: 'parcial', valor: recortar(ventaja, 160), detalle: 'No nombró competidores' };
      if (competidores && l.noSePregunta('brief_diferencia')) return { estado: 'definido', valor: recortar(competidores, 160) };
      if (competidores) return { estado: 'parcial', valor: 'Sin decir por qué lo eligen', detalle: det };
      return { estado: 'pendiente', valor: null };
    },
  },
  {
    fase: 'Foundations',
    nombre: 'Servicio estrella',
    claves: ['brief_servicio_estrella', 'brief_precio_estrella', 'brief_promocion', 'brief_que_vendes'],
    base: ['brief_servicio_estrella'],
    regla: (l) => {
      const servicio = l.util('brief_servicio_estrella');
      const precio = l.numero('brief_precio_estrella');
      const promocion = l.util('brief_promocion');
      const vende = l.util('brief_que_vendes');
      const conPrecio = precio !== null && precio > 0;
      const det = juntar(conPrecio && `Precio: ${dinero(precio, l.moneda)}`, promocion && `Para clientes nuevos: ${recortar(promocion, 120)}`) || null;
      if (servicio && (conPrecio || l.noSePregunta('brief_precio_estrella'))) return { estado: 'definido', valor: recortar(servicio, 140), detalle: det };
      if (servicio) return { estado: 'parcial', valor: recortar(servicio, 140), detalle: juntar('Sin precio', det, relleno(l, 'brief_precio_estrella')) };
      if (vende) return { estado: 'parcial', valor: recortar(vende, 140), detalle: 'No eligió qué servicio impulsar' };
      return { estado: 'pendiente', valor: null };
    },
  },
];

const CAMBIAN_EN_NEGOCIOS: readonly string[] = ['Nicho y segmento', 'Cliente ideal (ICP)', 'Oferta'];

/** Los puntos de una plantilla: 17 en las dos. */
export function puntosDe(plantilla: Plantilla): readonly DefinicionDelPunto[] {
  return plantilla === 'original' ? PUNTOS_DE_LA_FICHA : [...FOUNDATIONS_DE_NEGOCIOS, ...PUNTOS_DE_LA_FICHA.filter((p) => !CAMBIAN_EN_NEGOCIOS.includes(p.nombre))];
}

/** Cuántos definidos necesita una fase para darla por cubierta: el 80 % de sus puntos (3 de 3, 4 de 4). */
export const cubierta = (puntos: number) => Math.ceil(puntos * 0.8);

/** Los 17 puntos con su estado y la fase sugerida, por reglas fijas. Sin los que la empresa no pregunta. */
export function evaluarFicha2(respuestas: Respuestas, ocultas: readonly string[] = [], plantilla: Plantilla = 'original'): EvaluacionDeLaFicha2 {
  const l = new Lector(respuestas ?? {}, ocultas, plantilla);
  const puntos: PuntoDeLaFicha[] = puntosDe(plantilla).filter((p) => !(p.base ?? p.claves).every((c) => l.noSePregunta(c))).map((p) => {
    const r = p.regla(l);
    return {
      fase: p.fase,
      nombre: p.nombre,
      claves: p.claves,
      estado: r.estado,
      valor: r.valor || SIN_DATO,
      sinValor: !r.valor || r.estado === 'pendiente',
      detalle: r.detalle || null,
    };
  });
  // La fase sugerida: la primera (sin Systems) que no llega al 80 % de definidos. Con todas cubiertas, Scale.
  const faseSugerida =
    FASES_QUE_DECIDEN.find((f) => {
      const de = puntos.filter((p) => p.fase === f);
      return de.filter((p) => p.estado === 'definido').length < cubierta(de.length);
    }) ?? 'Scale';
  return {
    puntos,
    faseSugerida,
    definidos: puntos.filter((p) => p.estado === 'definido').length,
    numerosDeRelleno: [...l.relleno].map((n) => miles(n)),
  };
}

// ── El HTML ────────────────────────────────────────────────────────────────────────────────────────────────────────

const ESTILO = `
@import url('https://fonts.googleapis.com/css2?family=Geist:wght@200;300;400;500&family=Geist+Mono:wght@400;500&display=swap');
/* La ficha de cliente 2 por reglas (G4): los tokens de la envoltura de la ficha del lead (120/144). Uso interno. */
:root {
  --bg: #FFFFFF; --bg-alt: #F6F7F9; --active: #E9EDF2;
  --line: #E3E7ED; --line-strong: #CDD3DC;
  --ink: #04060A; --ink-2: #3D4654; --ink-3: #5B6576; --ink-4: #7F8A9B;
  --accent: #0B6F93; --accent-bg: #EEF6F9; --accent-line: #BFDCE7; --signal: #8A6A12; --signal-line: #E8DDBF;
  --dots: #CDD3DC;
  --sans: "Geist", "Inter", system-ui, sans-serif;
  --mono: "Geist Mono", ui-monospace, "SFMono-Regular", monospace;
  color-scheme: light;
}
@page { size: A4; margin: 12mm 11mm; }
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
body {
  margin: 0; background: var(--bg); color: var(--ink); padding: 0 16px;
  font-family: var(--sans); font-weight: 300; font-size: 13px; line-height: 1.55;
  -webkit-font-smoothing: antialiased; -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
a { color: var(--accent); text-decoration: none; }
.hoja { max-width: 860px; margin: 0 auto; padding: 0 0 24px; }

.top { min-height: 52px; border-bottom: 1px solid var(--line); display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; margin-bottom: 18px; padding-block: 8px; }
.marca { display: flex; align-items: center; gap: 10px; font-size: 13.5px; font-weight: 500; color: var(--ink); min-width: 0; overflow-wrap: anywhere; }
.marca::before { content: ""; width: 20px; height: 20px; border-radius: 50%; flex: none; background: var(--accent); }
.marca small { font-weight: 300; color: var(--ink-4); font-size: 13px; }
.etiqueta { margin-left: auto; font-family: var(--mono); font-size: 11px; color: var(--signal); border: 1px solid var(--signal-line); border-radius: 999px; padding: 3px 11px; white-space: nowrap; }
.fecha { font-family: var(--mono); font-size: 11px; color: var(--ink-4); white-space: nowrap; }

.cabecera { border: 1px solid var(--line); border-radius: 18px; overflow: hidden; background: var(--bg-alt); break-inside: avoid; }
.portada { height: 100px; background-image: radial-gradient(var(--dots) 1px, transparent 1.2px); background-size: 16px 16px; border-bottom: 1px solid var(--line); }
.identidad { display: flex; gap: 20px; align-items: flex-start; padding: 0 24px 18px; margin-top: -52px; }
.foto { width: 108px; height: 108px; border-radius: 50%; border: 4px solid var(--bg-alt); outline: 1px solid var(--line-strong); background: var(--active); flex: none; display: grid; place-items: center; }
.foto .ini { font-size: 36px; font-weight: 200; letter-spacing: -.03em; color: var(--ink-2); }
.quien { flex: 1; min-width: 0; margin-top: 62px; }
.quien h1 { margin: 0; font-size: 26px; line-height: 1.1; font-weight: 500; letter-spacing: -.03em; overflow-wrap: anywhere; }
.quien p { margin: 4px 0 0; color: var(--ink-2); font-size: 14px; overflow-wrap: anywhere; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.chip { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 9px; border: 1px solid var(--line-strong); border-radius: 999px; font-size: 11.5px; color: var(--ink-2); white-space: nowrap; background: var(--bg); }
.chip.sug { color: var(--signal); border-color: var(--signal-line); }
.dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.dot.pendiente { border: 1.5px solid var(--ink-4); }
.dot.parcial { background: var(--signal); }
.dot.definido { background: var(--accent); }
.cifras { display: flex; gap: 20px; margin-top: 66px; }
.cifras div { text-align: right; }
.cifras b { display: block; font-family: var(--mono); font-weight: 400; font-size: 16px; color: var(--ink); white-space: nowrap; }
.cifras span { font-size: 11.5px; color: var(--ink-3); white-space: nowrap; }
.tabs { display: flex; flex-wrap: wrap; gap: 2px; border-top: 1px solid var(--line); padding: 0 14px; }
.tab { padding: 11px 11px 9px; font-size: 13px; color: var(--ink-3); border-bottom: 2px solid transparent; white-space: nowrap; display: flex; align-items: center; gap: 7px; }
.tab small { font-family: var(--mono); font-size: 10.5px; color: var(--ink-4); }
.tab.on { color: var(--ink); font-weight: 500; border-bottom-color: var(--ink); }

.cuerpo { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-top: 16px; align-items: start; }
.caja { border: 1px solid var(--line); border-radius: 18px; background: var(--bg-alt); padding: 18px; break-inside: avoid; }
.caja h2 { margin: 0 0 12px; font-size: 15px; font-weight: 500; letter-spacing: -.01em; break-after: avoid; }
.eyebrow { font-family: var(--mono); font-size: 10.5px; font-weight: 500; letter-spacing: .12em; color: var(--accent); text-transform: uppercase; margin: 0; break-after: avoid; }
.intro { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 11px; }
.intro li { font-size: 12.5px; color: var(--ink-2); min-width: 0; overflow-wrap: anywhere; }
.intro b { font-weight: 500; color: var(--ink); }
.intro .nada { color: var(--ink-4); font-style: italic; }
.avance { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 11px; }
.avance li { display: grid; grid-template-columns: 1fr auto; gap: 5px 12px; font-size: 12.5px; color: var(--ink-2); }
.avance li span:nth-child(2) { font-family: var(--mono); font-size: 11.5px; color: var(--ink-3); }
.bar { grid-column: 1 / -1; height: 4px; border-radius: 4px; background: var(--line); overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--accent); }
.leyenda { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }

.lectura { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-top: 16px; }
.contenido { border: 1px solid var(--line); border-radius: 12px; background: var(--bg); padding: 12px 14px; font-size: 13.5px; color: var(--ink-2); }
.caja.alerta { border-color: var(--signal-line); }
.caja.alerta h2 { color: var(--signal); }
.num, .aviso { margin: 0; padding-left: 18px; font-size: 12.5px; color: var(--ink-2); }

.playbook { display: flex; flex-direction: column; gap: 16px; margin-top: 16px; }
.caja.fase { break-inside: auto; }
.caja.fase.sugerida { border-color: var(--signal-line); }
.caja-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; margin-bottom: 4px; break-after: avoid; }
.caja-head h2 { margin: 4px 0 0; }
.lado { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 10px; }
.cnt { font-family: var(--mono); font-size: 11.5px; color: var(--ink-3); white-space: nowrap; }
.lista { list-style: none; margin: 0; padding: 0; }
.fila { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; align-items: start; gap: 12px; padding: 11px 4px; border-top: 1px solid var(--line); break-inside: avoid; }
.lista .fila:first-child { border-top: 0; }
.ico { width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--line-strong); display: grid; place-items: center; background: var(--bg); font-family: var(--mono); font-size: 11px; color: var(--ink-3); }
.txt { min-width: 0; overflow-wrap: anywhere; }
.nom { font-size: 13.5px; font-weight: 400; display: block; color: var(--ink); }
.val { font-size: 12.5px; color: var(--ink-2); display: block; margin-top: 1px; }
.val.nada { color: var(--ink-4); font-style: italic; }
.det { font-size: 11.5px; color: var(--ink-3); display: block; margin-top: 3px; }
.fila .chip { margin-top: 5px; }

.literal { margin-top: 16px; }
.literal summary { cursor: pointer; font-size: 15px; font-weight: 500; }
.literal h3 { margin: 16px 0 8px; font-family: var(--mono); font-size: 10.5px; font-weight: 500; letter-spacing: .12em; text-transform: uppercase; color: var(--accent); }
.literal dl { margin: 0; }
.literal dt { margin-top: 10px; font-size: 12.5px; color: var(--ink); font-weight: 400; }
.literal dd { margin: 2px 0 0; font-size: 12.5px; color: var(--ink-2); overflow-wrap: anywhere; }
.literal dd.falta { color: var(--ink-4); font-style: italic; }

.pie { margin-top: 18px; padding-top: 12px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px; font-family: var(--mono); font-size: 10px; letter-spacing: .06em; color: var(--ink-4); text-transform: uppercase; }

@media print {
  body { padding: 0; }
  .hoja { max-width: none; }
  details > * { display: block; }
  details::details-content { content-visibility: visible; display: block; }
}
@media (max-width: 620px) {
  .identidad { flex-direction: column; align-items: flex-start; gap: 12px; }
  .quien, .cifras { margin-top: 0; }
  .cifras { flex-wrap: wrap; }
  .cifras div { text-align: left; }
  .cuerpo, .lectura { grid-template-columns: minmax(0, 1fr); }
  .etiqueta { margin-left: 0; }
  .fila { grid-template-columns: minmax(0, 1fr); }
  .ico { display: none; }
}
`;

const ancla = (f: FaseDeLaFicha) => `fase-${f.toLowerCase()}`;

function chipDeEstado(e: EstadoDelPunto): string {
  return `<span class="chip"><span class="dot ${e}"></span>${ROTULO_DEL_ESTADO[e]}</span>`;
}

/** Una línea de «Su negocio». Sin valor y con todas sus preguntas ocultas (`sinPreguntar`), no va. */
function lineaDeNegocio(rotulo: string, valor: string, sinPreguntar = false): string {
  if (!valor && sinPreguntar) return '';
  return valor
    ? `<li>${escapar(rotulo)}: <b>${escapar(valor)}</b></li>`
    : `<li>${escapar(rotulo)}: <span class="nada">${SIN_DATO}</span></li>`;
}

function iniciales(nombre: string, empresa: string): string {
  const base = (nombre || empresa).split(/\s+/).filter((x) => /\p{L}/u.test(x));
  const letras = base.slice(0, 2).map((x) => [...x.replace(/^[^\p{L}]+/u, '')][0] ?? '').join('');
  return letras.toLocaleUpperCase('es') || '—';
}

const EMAIL = /^[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+$/;
const WEB = /^https?:\/\/[^\s"'<>]+$/i;

function contacto(l: Lector): string {
  const items: string[] = [];
  const correo = l.texto('email');
  if (correo) items.push(EMAIL.test(correo) ? `<li><a href="mailto:${escapar(correo)}">${escapar(correo)}</a></li>` : `<li>${escapar(correo)}</li>`);
  const tel = l.texto('telefono');
  const digitos = tel.replace(/[^\d+]/g, '');
  if (tel) items.push(/^\+?\d{6,15}$/.test(digitos) ? `<li><a href="tel:${escapar(digitos)}">${escapar(tel)}</a></li>` : `<li>${escapar(tel)}</li>`);
  const lugar = l.texto('pais_ciudad');
  if (lugar) items.push(`<li>${escapar(lugar)}</li>`);
  const web = l.texto('sitio_web');
  if (web) {
    for (const parte of web.split(/\s+\/\s+|\s+/).filter((x) => x !== '')) {
      items.push(WEB.test(parte) ? `<li><a href="${escapar(parte)}">${escapar(parte)}</a></li>` : `<li>${escapar(parte)}</li>`);
    }
  }
  return items.length > 0 ? items.join('') : `<li><span class="nada">${SIN_DATO}</span></li>`;
}

function visible(p: Pregunta, r: Respuestas): boolean {
  if (!p.visibleSi) return true;
  const v = r[p.visibleSi.clave];
  const actual = typeof v === 'string' ? v : '';
  return p.visibleSi.es ? actual === p.visibleSi.valor : actual !== p.visibleSi.valor;
}

/** Las respuestas tal cual, con sus preguntas, por paso (como la ficha de F1, que esta reemplaza). */
function respuestasLiterales(r: Respuestas, moneda: string, l: Lector, plantilla: Plantilla): string {
  const etiquetaDeMoneda = moneda || 'la moneda indicada';
  return pasosDe(plantilla).map((paso) => {
    const filas = paso.preguntas
      .filter((p) => visible(p, r) && !l.noSePregunta(p.clave))
      .map((p) => {
        const texto = crudo(r, p.clave);
        const dd = texto ? `<dd>${escapar(texto).replace(/\r?\n/g, '<br>')}</dd>` : '<dd class="falta">Sin respuesta</dd>';
        return `<dt>${escapar(p.etiqueta.replace('{moneda}', etiquetaDeMoneda))}</dt>${dd}`;
      })
      .join('');
    return `<section><h3>${escapar(paso.titulo)}</h3><dl>${filas}</dl></section>`;
  }).join('');
}

/**
 * La ficha de cliente 2, armada por reglas a partir de las respuestas del onboarding: un HTML completo, con la marca
 * de la empresa que vende. Pura: la misma entrada da el mismo documento.
 */
export function fichaDeCliente2PorReglas(entrada: EntradaDeLaFicha2): string {
  const r = entrada.respuestas ?? {};
  const ocultas = entrada.ocultas ?? [];
  const plantilla = entrada.plantilla ?? 'original';
  const l = new Lector(r, ocultas, plantilla);
  const ev = evaluarFicha2(r, ocultas, plantilla);
  const sinPreguntar = (...claves: string[]) => claves.every((c) => l.noSePregunta(c));
  const vendedora = entrada.empresaVendedora.trim() || 'Tu equipo';
  const nombre = l.texto('nombre');
  const empresa = l.texto('empresa');
  const m = l.moneda;

  const porFase = new Map(FASES_DE_LA_FICHA.map((f) => [f, ev.puntos.filter((p) => p.fase === f)]));
  // Una fase de la que la empresa no pregunta nada no se dibuja (su número no se corre).
  const fases = FASES_DE_LA_FICHA.filter((f) => porFase.get(f)!.length > 0);
  const cuenta = (f: FaseDeLaFicha) => {
    const de = porFase.get(f)!;
    return { hechos: de.filter((p) => p.estado === 'definido').length, total: de.length };
  };

  const facturacion = l.numero('brief_facturacion_actual');
  const meta = l.numero('brief_meta_facturacion');
  const cifra = (n: number | null) => (n !== null && n > 0 ? dinero(n, m) : '—');

  const tabs = fases.map((f) => {
    const c = cuenta(f);
    return `<a class="tab${f === ev.faseSugerida ? ' on' : ''}" href="#${ancla(f)}">${f}<small>${c.hechos}/${c.total}</small></a>`;
  }).join('');

  // Su negocio: 6 líneas.
  const leVende =
    ((plantilla === 'negocios' || l.opcion('nicho_modo') === 'Sí, tengo uno') && l.util('nicho_detalle')) ||
    l.util('nicho_candidatos') ||
    l.lista('nicho_categorias_interes').join(', ');
  const rubro = l.opcion('brief_rubro');
  const compra = l.opcion('brief_como_compra');
  const promete = l.util('brief_que_vendes') || l.opcion('oferta_tipo') || l.util('brief_servicio_estrella');
  const ticket = l.numero('brief_ticket_entrada');
  const valorCliente = l.numero('brief_valor_cliente');
  const lineaTicket = juntar(
    l.opcion('brief_modelo_cobro'),
    ticket !== null && ticket > 0 && `entrada ${dinero(ticket, m)}`,
    valorCliente !== null && valorCliente > 0 && `valor por cliente ${dinero(valorCliente, m)}`,
  );
  const mercado = juntar(l.util('mercado_ciudad'), l.util('mercado_pais')) || l.texto('pais_ciudad');
  const horas = l.numero('brief_horas_semana');
  const operando = juntar(l.opcion('brief_antiguedad'), horas !== null && horas > 0 && horas <= 100 && `${miles(horas)} horas por semana`);
  const negocio = [
    lineaDeNegocio('Le vende a', recortar(leVende, 140)),
    lineaDeNegocio('Modelo', juntar(rubro && recortar(rubro, 80), compra), sinPreguntar('brief_rubro', 'brief_como_compra')),
    lineaDeNegocio('Promete', recortar(promete, 160)),
    lineaDeNegocio('Ticket', lineaTicket, sinPreguntar('brief_modelo_cobro', 'brief_ticket_entrada', 'brief_valor_cliente')),
    lineaDeNegocio('Mercado', recortar(mercado, 120)),
    lineaDeNegocio('Operando', operando, sinPreguntar('brief_antiguedad', 'brief_horas_semana')),
  ].join('');

  const avance = fases.map((f) => {
    const c = cuenta(f);
    const pct = c.total ? Math.round((c.hechos / c.total) * 100) : 0;
    return `<li><span>${f}</span><span>${c.hechos}/${c.total}</span><span class="bar"><i style="width:${pct}%"></i></span></li>`;
  }).join('');

  let n = 0;
  const playbook = fases.map((f) => {
    const c = cuenta(f);
    const filas = porFase
      .get(f)!
      .map((p) => {
        n += 1;
        return (
          `<li class="fila" data-punto="${escapar(p.nombre)}" data-estado="${p.estado}">` +
          `<span class="ico">${String(n).padStart(2, '0')}</span>` +
          `<span class="txt"><span class="nom">${escapar(p.nombre)}</span>` +
          `<span class="val${p.sinValor ? ' nada' : ''}">${escapar(p.valor)}</span>` +
          (p.detalle ? `<span class="det">${escapar(p.detalle)}</span>` : '') +
          `</span>${chipDeEstado(p.estado)}</li>`
        );
      })
      .join('');
    const sugerida = f === ev.faseSugerida;
    return (
      `<section class="caja fase${sugerida ? ' sugerida' : ''}" id="${ancla(f)}">` +
      `<div class="caja-head"><div><p class="eyebrow">Fase ${FASES_DE_LA_FICHA.indexOf(f) + 1}</p><h2>${f}</h2></div>` +
      `<div class="lado">${sugerida ? '<span class="chip sug">Fase sugerida para arrancar</span>' : ''}` +
      `<span class="cnt">${c.hechos} de ${c.total} definidos</span></div></div>` +
      `<ul class="lista">${filas}</ul></section>`
    );
  }).join('');

  const titulo = juntar('Ficha de cliente 2', nombre || empresa, vendedora);
  return (
    `<!DOCTYPE html>\n<html lang="es"><head>\n<title>${escapar(titulo)}</title>\n<style>${ESTILO}</style></head><body>\n` +
    `<div class="hoja" data-ficha="cliente-2" data-armada="reglas" data-fase-sugerida="${ev.faseSugerida}" data-definidos="${ev.definidos}">\n` +
    `<div class="top"><div class="marca">${escapar(vendedora)}<small>· Perfil de cliente</small></div>` +
    `<span class="etiqueta">Ficha de cliente 2 · uso interno</span><span class="fecha">${fechaCorta(entrada.fecha)}</span></div>\n` +
    `<section class="cabecera"><div class="portada"></div><div class="identidad">` +
    `<div class="foto"><span class="ini">${escapar(iniciales(nombre, empresa))}</span></div>` +
    `<div class="quien"><h1>${escapar(nombre || 'Sin nombre')}</h1>` +
    `<p>${empresa ? `Fundador de ${escapar(empresa)}` : 'Sin nombre de negocio'}</p>` +
    `<div class="chips"><span class="chip"><span class="dot definido"></span>Arranca en ${ev.faseSugerida}</span></div></div>` +
    `<div class="cifras"><div><b>${escapar(cifra(facturacion))}</b><span>al mes hoy</span></div>` +
    `<div><b>${escapar(cifra(meta))}</b><span>meta a 6 meses</span></div>` +
    `<div><b>${ev.definidos}/${ev.puntos.length}</b><span>puntos definidos</span></div></div></div>` +
    `<nav class="tabs">${tabs}</nav></section>\n` +
    `<div class="cuerpo">` +
    `<section class="caja" id="su-negocio"><h2>Su negocio</h2><ul class="intro">${negocio}</ul></section>` +
    `<section class="caja" id="su-avance"><h2>Su avance</h2><ul class="avance">${avance}</ul>` +
    `<div class="leyenda">${chipDeEstado('definido')}${chipDeEstado('parcial')}${chipDeEstado('pendiente')}</div></section>` +
    `<section class="caja" id="contacto"><h2>Contacto</h2><ul class="intro">${contacto(l)}</ul></section>` +
    `</div>\n` +
    // Lo que en la de n8n redacta la IA. Hoy va oculto y vacío; lo llenará el prompt de Walter.
    `<div class="lectura" id="lectura-del-equipo" data-pendiente="prompt" hidden>` +
    `<section class="caja" id="sintesis-del-cliente"><p class="eyebrow">Pre-kickoff</p><h2>Síntesis del cliente</h2><div class="contenido"></div></section>` +
    `<section class="caja alerta" id="puntos-de-atencion"><h2>Puntos de atención</h2><ul class="aviso"></ul></section>` +
    `<section class="caja" id="preguntas-para-la-kickoff"><h2>Preguntas para la Kickoff</h2><ol class="num"></ol></section>` +
    `</div>\n` +
    `<div class="playbook">${playbook}</div>\n` +
    `<details class="caja literal" id="respuestas-del-onboarding"><summary>Las respuestas del onboarding, tal cual</summary>` +
    `${respuestasLiterales(r, m, l, plantilla)}</details>\n` +
    `<div class="pie"><span>${escapar(vendedora)} · Ficha de cliente 2 · armada por reglas</span><span>${escapar(entrada.fecha.toISOString())}</span></div>\n` +
    `</div></body></html>\n`
  );
}

/** Para las pruebas y la documentación: qué preguntas usa cada punto. */
export function preguntasDelPunto(nombre: string, plantilla: Plantilla = 'original'): readonly Pregunta[] {
  const p = puntosDe(plantilla).find((x) => x.nombre === nombre);
  const preguntas = preguntasDe(plantilla);
  return p ? p.claves.map((c) => preguntas.find((q) => q.clave === c)).filter((x): x is Pregunta => !!x) : [];
}
