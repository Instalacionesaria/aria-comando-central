// ¿ES UNA LLAMADA DE VENTA? · por el título, y sólo por el título.
//
// ═══════════════════════════════════════════════════════════════════════════════
// LA REGLA (decisión del usuario del 2026-11-24; reemplaza la del «HT» al comienzo, del 2026-11-13)
//
// GHL titula las citas con plantillas fijas:
//
//   · la llamada de venta (HT):  «{{contact.name}} - ARIA»                   → «Juan Pérez - ARIA»;
//   · el onboarding (OB):         «Fase 0: Onboarding Quantum - {{contact.name}}»;
//   · cualquier otra (internas, coaching…), sin plantilla.
//
// Sólo la primera es venta. Todo lo demás se ignora (queda `no_es_venta`, sin transcripción).
//
// «Es la plantilla de venta» quiere decir: el título TERMINA en un guion (o raya) seguido de «ARIA», con o sin espacios
// alrededor del guion, y antes hay un nombre (al menos una letra). Además, por las dudas, nada que diga «Onboarding» es
// venta, aunque termine en «- ARIA». Así:
//
//   · venta:    «Juan Pérez - ARIA», «juan pérez - aria», «Juan–ARIA» (raya), «María José Díaz - ARIA »;
//   · no venta: «Fase 0: Onboarding Quantum - Juan», «Onboarding - ARIA», «- ARIA», «Juan - MARIA», «ARIA - Juan»,
//               «Reunión ARIA», «Juan - ARIA IA», «HT_Juan» (la regla vieja ya no vale).
//
// Se mira primero el TÍTULO DEL CALENDARIO (`meeting_title`, el que puso GHL al agendar) y después el de la grabación
// (`title`), que se puede editar en Fathom sin que el webhook se vuelva a disparar.
//
// La normalización es NFKD (lleva los caracteres de ancho completo a los comunes), sin marcas diacríticas y en mayúsculas.
// ═══════════════════════════════════════════════════════════════════════════════

/** «<algo con una letra> - ARIA» al final: guion, guion corto o raya, con espacios opcionales; nada después salvo blancos. */
const PLANTILLA_DE_VENTA = /^(.*\p{L}.*?)\s*[-‐-―−]\s*ARIA[\s\p{Cf}]*$/u;

/** La plantilla del onboarding («Fase 0: Onboarding Quantum - …») y cualquier otra que lo nombre. */
const ES_ONBOARDING = /ONBOARDING/u;

/** El título sin tildes, en mayúsculas y con los caracteres de ancho completo llevados a los comunes. */
export function normalizarTitulo(titulo: string): string {
  return titulo.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase();
}

// ═══════════════════════════════════════════════════════════════════════════════
// EL SUFIJO DE CADA EMPRESA (la 143, tanda F2 del nivel 2, 2026-12-17)
//
// Cada empresa de nivel 2 tiene su Fathom, y el título de venta de su calendario es «{{contact.name}} - [sufijo]». El
// sufijo lo carga la empresa en el panel; sin cargar es «ARIA», que es lo que trae el calendario del snapshot. Para
// «ARIA» se usa la MISMA regex de siempre (`PLANTILLA_DE_VENTA`): ARIA no cambia.
// ═══════════════════════════════════════════════════════════════════════════════

/** El sufijo de ARIA, y el de toda empresa que no cargó el suyo. */
export const SUFIJO_DE_ARIA = 'ARIA';

/** La plantilla de venta de un sufijo: la de siempre con «ARIA» cambiado por el sufijo (normalizado y escapado). */
function plantillaDe(sufijo: string): RegExp {
  const s = normalizarTitulo(sufijo).trim();
  if (s === '' || s === SUFIJO_DE_ARIA) return PLANTILLA_DE_VENTA;
  const escapado = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  // Con una función y no con el texto: en el texto de reemplazo, `$&` y compañía significan otra cosa.
  const base = PLANTILLA_DE_VENTA.source.replace('ARIA', () => escapado);
  return new RegExp(base, PLANTILLA_DE_VENTA.flags);
}

/** ¿Este título, solo, es de una llamada de venta («{{contact.name}} - [sufijo]»; por omisión «- ARIA»)? */
export function tituloDeVenta(titulo: string | null | undefined, sufijo: string = SUFIJO_DE_ARIA): boolean {
  if (typeof titulo !== 'string' || titulo.trim() === '') return false;
  const t = normalizarTitulo(titulo);
  if (ES_ONBOARDING.test(t)) return false;
  return plantillaDe(sufijo).test(t);
}

/**
 * El nombre del lead que trae un título de venta: lo que va antes de « - [sufijo]» («{{contact.name}}»), normalizado
 * como `normalizarTitulo` (mayúsculas, sin tildes). `null` si el título no es de venta.
 */
export function nombreDelTitulo(titulo: string | null | undefined, sufijo: string = SUFIJO_DE_ARIA): string | null {
  if (!tituloDeVenta(titulo, sufijo)) return null;
  const m = plantillaDe(sufijo).exec(normalizarTitulo(titulo as string));
  const nombre = m?.[1]?.trim() ?? '';
  return nombre === '' ? null : nombre;
}

// ═══════════════════════════════════════════════════════════════════════════════
// EL NOMBRE COMO DESEMPATE (decisión del usuario del 2026-12-03)
//
// GHL escribe en el título el nombre del contacto tal como lo tiene. Cuando varios contactos casan por correo o por cita,
// gana el que se llama IGUAL que el título. «Igual» quiere decir: las mismas palabras, sin importar mayúsculas, tildes,
// puntuación ni el orden («Pérez, Juan» = «juan perez»). No vale «parecido»: «Juan Pérez» no es «Juan Carlos Pérez».
// Si el nombre no alcanza para elegir uno solo, la llamada NO se guarda (queda `ambiguo`): guardarla en el lead
// equivocado es peor que no guardarla.
// ═══════════════════════════════════════════════════════════════════════════════

/** Las palabras del nombre, sin tildes, en mayúsculas, sin puntuación y ordenadas. Vacío si no hay ninguna letra. */
export function claveDelNombre(nombre: string | null | undefined): string {
  if (typeof nombre !== 'string') return '';
  const palabras = normalizarTitulo(nombre)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((p) => p !== '');
  if (!palabras.some((p) => /\p{L}/u.test(p))) return '';
  return palabras.sort().join(' ');
}

/** ¿Los dos nombres son el mismo (mismas palabras)? Dos nombres vacíos NO son el mismo. */
export function mismoNombre(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = claveDelNombre(a);
  return ca !== '' && ca === claveDelNombre(b);
}

export type CualTitulo = 'calendario' | 'grabacion';

export interface Clasificacion {
  esVenta: boolean;
  /** Cuál de los dos títulos lo decidió. `null` si ninguno era de venta. */
  porTitulo: CualTitulo | null;
  /** El nombre del lead que trae ese título (ver `nombreDelTitulo`). `null` si no es venta. */
  nombre: string | null;
}

/** La llamada es de venta si el título del calendario lo es; si no, si lo es el de la grabación. */
export function esVentaPorTitulo(
  tituloDelCalendario: string | null | undefined,
  tituloDeLaGrabacion: string | null | undefined,
  sufijo: string = SUFIJO_DE_ARIA,
): Clasificacion {
  if (tituloDeVenta(tituloDelCalendario, sufijo)) return { esVenta: true, porTitulo: 'calendario', nombre: nombreDelTitulo(tituloDelCalendario, sufijo) };
  if (tituloDeVenta(tituloDeLaGrabacion, sufijo)) return { esVenta: true, porTitulo: 'grabacion', nombre: nombreDelTitulo(tituloDeLaGrabacion, sufijo) };
  return { esVenta: false, porTitulo: null, nombre: null };
}
