// Las preguntas del Welcome como las ajusta cada empresa (nivel 2, 2026-12-22; migración 149). Puro: sin base ni red; lo
// usan el servidor y las dos pantallas (el Welcome y el editor del panel).
//
// ── QUÉ SE PUEDE Y QUÉ NO ────────────────────────────────────────────────────
//
//   · OCULTAR una pregunta: no se muestra, no se exige y no se guarda una respuesta nueva. No se borra: vuelve cuando la
//     empresa quiera. Algunas no se ocultan (`SIEMPRE_VISIBLES`): sin ellas no hay ficha 2, o el Research no sabe qué
//     mercado investigar;
//   · cambiar CÓMO SE DICE: sólo el texto. La clave, el tipo, las opciones y la condición no cambian, y son las que leen
//     la ficha de cliente 2, GoHighLevel y los agentes. Que el texto nuevo pregunte lo MISMO no lo puede comprobar el
//     servidor: el editor muestra siempre la original al lado, y la ficha 2 (uso interno) rotula con la original.
//
// Se guarda sólo lo que se aparta del original. Una clave que ya no existe, o una obligada que alguien marcó oculta a mano
// en la base, se ignora al leer: un ajuste viejo nunca rompe un Welcome.

import type { Paso, Pregunta } from './formulario.ts';
import { pasosDe, preguntasDe, type Plantilla } from './plantillas.ts';

export interface AjusteDePregunta {
  oculta?: true;
  etiqueta?: string;
}

/** Por clave del formulario. */
export type AjustesDelWelcome = Readonly<Record<string, AjusteDePregunta>>;

/** Las que no se ocultan: quién es, qué vende, en qué moneda están sus números, y a quién y dónde quiere vender. */
export const SIEMPRE_VISIBLES: readonly string[] = [
  'nombre',
  'empresa',
  'email',
  'brief_que_vendes',
  'brief_moneda',
  'nicho_modo',
  'nicho_detalle',
  'nicho_candidatos',
  'nicho_categorias_interes',
  'mercado_pais',
  'mercado_ciudad',
  'oferta_tipo',
];

/** Lo mismo en la plantilla de negocios: el servicio que quiere impulsar hace de oferta, y a quién le vende, de nicho. */
const SIEMPRE_VISIBLES_DE_NEGOCIOS: readonly string[] = [
  'nombre',
  'empresa',
  'email',
  'brief_que_vendes',
  'brief_moneda',
  'nicho_detalle',
  'brief_tipo_cliente',
  'mercado_pais',
  'mercado_ciudad',
  'brief_servicio_estrella',
];

export function siempreVisibles(plantilla: Plantilla): readonly string[] {
  return plantilla === 'negocios' ? SIEMPRE_VISIBLES_DE_NEGOCIOS : SIEMPRE_VISIBLES;
}

export const LARGO_DE_LA_ETIQUETA = 200;
const LARGO_MINIMO = 5;

/** «(en {moneda})» o «({moneda})» al final: la moneda que eligió el comprador, que se agrega sola. */
const CON_MONEDA = /\s*\((?:en )?\{moneda\}\)\s*$/;

/** El texto de una pregunta como se edita: sin la moneda, que se agrega sola. */
export function etiquetaEditable(p: Pregunta): string {
  return p.etiqueta.replace(CON_MONEDA, '').trim();
}

function conSuMoneda(p: Pregunta, etiqueta: string): string {
  const cola = CON_MONEDA.exec(p.etiqueta);
  return cola ? `${etiqueta} ${cola[0].trim()}` : etiqueta;
}

const unaLinea = (t: string) => t.replace(/\s+/g, ' ').trim();

/** Por qué no sirve un texto, o `null`. Los signos `<>{}` no: el texto también llega a las instrucciones del Brief. */
export function problemaDeLaEtiqueta(texto: string): string | null {
  const t = unaLinea(texto);
  if (t.length < LARGO_MINIMO) return 'Escribe la pregunta completa.';
  if (t.length > LARGO_DE_LA_ETIQUETA) return `La pregunta es muy larga (más de ${LARGO_DE_LA_ETIQUETA} caracteres).`;
  if (/[<>{}]/.test(t) || /[\u0000-\u001f\u007f]/.test(t)) return 'La pregunta no puede llevar los signos < > { }.';
  return null;
}

/** Comparten clave en las dos plantillas y no piden lo mismo (el nicho y el cliente ideal; el rubro y el cliente que evita). Lo que
 *  una empresa escribe es para la de negocios: en un Welcome de antes, éstas van con su texto original. */
const PIDEN_OTRA_COSA: readonly string[] = ['nicho_detalle', 'nicho_descartes'];

/** Los ajustes guardados, sin nada que no sirva. Nunca lanza. */
export function leerAjustes(crudos: unknown, plantilla: Plantilla = 'original'): AjustesDelWelcome {
  const c = crudos && typeof crudos === 'object' && !Array.isArray(crudos) ? (crudos as Record<string, unknown>) : {};
  const fuera: Record<string, AjusteDePregunta> = {};
  const fijas = siempreVisibles(plantilla);
  for (const p of preguntasDe(plantilla)) {
    if (!Object.hasOwn(c, p.clave)) continue;
    const a = c[p.clave];
    if (!a || typeof a !== 'object') continue;
    const { oculta, etiqueta } = a as { oculta?: unknown; etiqueta?: unknown };
    const limpio: AjusteDePregunta = {};
    if (oculta === true && !fijas.includes(p.clave)) limpio.oculta = true;
    const sirve = plantilla === 'negocios' || !PIDEN_OTRA_COSA.includes(p.clave);
    if (sirve && typeof etiqueta === 'string' && problemaDeLaEtiqueta(etiqueta) === null && unaLinea(etiqueta) !== etiquetaEditable(p)) limpio.etiqueta = unaLinea(etiqueta);
    if (limpio.oculta || limpio.etiqueta) fuera[p.clave] = limpio;
  }
  return fuera;
}

/** Los ajustes que manda el editor: los limpios, o qué está mal (con la clave, si es de una pregunta). */
export function validarAjustes(crudos: unknown, plantilla: Plantilla = 'original'): { ajustes: AjustesDelWelcome } | { error: string; clave: string | null } {
  if (!crudos || typeof crudos !== 'object' || Array.isArray(crudos)) return { error: 'Faltan los ajustes.', clave: null };
  const porClave = preguntasDe(plantilla);
  for (const [clave, a] of Object.entries(crudos)) {
    const p = porClave.find((q) => q.clave === clave);
    if (!p || !a || typeof a !== 'object' || Array.isArray(a)) return { error: 'Hay una pregunta que no es del Welcome. Vuelve a cargar la página.', clave: null };
    const { oculta, etiqueta, ...resto } = a as Record<string, unknown>;
    if (Object.keys(resto).length > 0 || (oculta !== undefined && typeof oculta !== 'boolean') || (etiqueta !== undefined && typeof etiqueta !== 'string')) {
      return { error: 'De una pregunta sólo se puede cambiar si se muestra y cómo se dice.', clave };
    }
    if (oculta === true && siempreVisibles(plantilla).includes(clave)) return { error: `«${etiquetaEditable(p)}» no se puede ocultar: los agentes la necesitan.`, clave };
    if (typeof etiqueta === 'string') {
      const problema = problemaDeLaEtiqueta(etiqueta);
      if (problema) return { error: problema, clave };
    }
  }
  const ajustes = leerAjustes(crudos, plantilla);
  const vacio = pasosDe(plantilla).find((paso) => paso.preguntas.every((p) => ajustes[p.clave]?.oculta));
  if (vacio) return { error: `Deja al menos una pregunta en «${vacio.titulo}».`, clave: null };
  return { ajustes };
}

/** Las claves que la empresa ocultó. */
export function ocultasDe(ajustes: AjustesDelWelcome): string[] {
  return Object.keys(ajustes).filter((c) => ajustes[c]!.oculta === true);
}

/**
 * Los pasos como los ve el comprador: sin las ocultas y con el texto de la empresa. Siempre son los mismos pasos en el
 * mismo orden (los confirmados se guardan por índice). La numeración es corrida de punta a punta: con alguna oculta, los
 * números se corren para que no queden huecos.
 *
 * `respondidas`: lo que ya se envió. Una pregunta que se ocultó DESPUÉS y tiene respuesta se sigue mostrando (la solo
 * lectura tiene que mostrar todo lo que el comprador mandó).
 */
export function pasosDeLaEmpresa(ajustes: AjustesDelWelcome, respondidas: Readonly<Record<string, unknown>> = {}, plantilla: Plantilla = 'original'): Paso[] {
  let n = 0;
  return pasosDe(plantilla).map((paso) => ({
    ...paso,
    preguntas: paso.preguntas
      .filter((p) => !(ajustes[p.clave]?.oculta === true && respondidas[p.clave] === undefined))
      .map((p) => {
        const etiqueta = ajustes[p.clave]?.etiqueta;
        n += 1;
        return { ...p, numero: String(n), ...(etiqueta ? { etiqueta: conSuMoneda(p, etiqueta) } : {}) };
      }),
  }));
}
