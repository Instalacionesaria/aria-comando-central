// Las respuestas del onboarding: validarlas, limpiarlas, convertirlas a los campos de GHL y armar la ficha de cliente 2
// (tanda F del nivel 2, 2026-12-17). Puro: sin base ni red, para poder probarlo entero.

import { CLAVES_DE_CONTACTO, PASOS_DEL_ONBOARDING, todasLasPreguntas, type Pregunta } from './formulario.ts';

/** Lo que llega del navegador: texto por clave, o lista de textos en las de varias opciones. */
export type Respuestas = Record<string, string | string[]>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOPE_TEXTO = 4000;
const TOPE_LISTA = 20;

function visible(p: Pregunta, r: Respuestas): boolean {
  if (!p.visibleSi) return true;
  const actual = typeof r[p.visibleSi.clave] === 'string' ? (r[p.visibleSi.clave] as string) : '';
  return p.visibleSi.es ? actual === p.visibleSi.valor : actual !== p.visibleSi.valor;
}

/**
 * Un número como lo escribe una persona, en la forma que entiende GHL, o `null` si es ambiguo. Acepta los separadores
 * de miles de la región («12.000», «12,000», «12 000») y la coma decimal con 1 o 2 decimales («1,5»).
 */
export function normalizarNumero(texto: string): string | null {
  const t = texto.replace(/[\s'’]/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(t) && !(t.includes('.') && t.includes(','))) return t.replace(/[.,]/g, '');
  if (/^\d+([.,]\d{1,2})?$/.test(t)) return t.replace(',', '.');
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(t)) return t.replace(/\./g, '').replace(',', '.');
  if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(t)) return t.replace(/,/g, '');
  return null;
}

/** La moneda que eligió, o la del código de 3 letras que escribió en «Otra». */
function esMoneda(t: string, opciones: readonly string[]): boolean {
  return (opciones.includes(t) && t !== 'Otra') || /^[A-Z]{3}$/.test(t);
}

function vacio(v: string | string[] | undefined): boolean {
  if (v === undefined) return true;
  if (Array.isArray(v)) return v.length === 0;
  const t = v.trim();
  return t === '' || /^Otro:\s*$/.test(t);
}

/**
 * Las respuestas limpias: sólo las claves del formulario, sólo las preguntas visibles, sin vacíos, con los textos
 * recortados y las opciones dentro de su lista. Lo que no tiene forma se descarta (no se inventa).
 */
export function limpiar(crudas: unknown): Respuestas {
  const entrada = crudas && typeof crudas === 'object' && !Array.isArray(crudas) ? (crudas as Record<string, unknown>) : {};
  const fuera: Respuestas = {};
  for (const p of todasLasPreguntas()) {
    const v = entrada[p.clave];
    if (p.tipo === 'multiple') {
      if (!Array.isArray(v)) continue;
      const lista = [...new Set(v.filter((x): x is string => typeof x === 'string' && (p.opciones ?? []).includes(x)))].slice(0, TOPE_LISTA);
      if (lista.length > 0) fuera[p.clave] = lista;
      continue;
    }
    if (typeof v !== 'string') continue;
    const t = v.trim().slice(0, TOPE_TEXTO);
    if (t === '') continue;
    if (p.clave === 'brief_moneda') {
      // «Otra» sola no es una moneda: sin el código, la pregunta queda sin responder.
      if (!esMoneda(t, p.opciones ?? [])) continue;
    } else if (p.tipo === 'opcion') {
      const ops = p.opciones ?? [];
      const esOtro = p.otroAbreTexto && /^Otr[oa]:\s*\S/.test(t);
      if (!ops.includes(t) && !esOtro) continue;
    }
    if (p.tipo === 'numero') {
      const n = normalizarNumero(t);
      if (n === null) continue;
      fuera[p.clave] = n;
      continue;
    }
    fuera[p.clave] = t;
  }
  // Lo oculto por su condición no viaja (welcome lo mandaba igual).
  for (const p of todasLasPreguntas()) if (!visible(p, fuera)) delete fuera[p.clave];
  return fuera;
}

/**
 * Los errores por clave: obligatorias de TODOS los pasos (visibles), el formato del correo y, si se pasan las respuestas
 * crudas, lo que se escribió y no se pudo leer (un número con letras, «Otra» sin su código).
 */
export function validar(r: Respuestas, crudas?: unknown): Record<string, string> {
  const errores: Record<string, string> = {};
  const entrada = crudas && typeof crudas === 'object' && !Array.isArray(crudas) ? (crudas as Record<string, unknown>) : {};
  for (const p of todasLasPreguntas()) {
    if (!visible(p, r)) continue;
    const escrito = typeof entrada[p.clave] === 'string' && (entrada[p.clave] as string).trim() !== '';
    if (p.tipo === 'numero' && escrito && r[p.clave] === undefined) {
      errores[p.clave] = 'Escribe sólo el número, sin símbolos ni letras (por ejemplo 12000).';
    } else if (p.clave === 'brief_moneda' && r[p.clave] === undefined) {
      errores[p.clave] = 'Elige tu moneda o escribe su código de 3 letras (por ejemplo ARS).';
    } else if (p.obligatoria && vacio(r[p.clave])) {
      errores[p.clave] = 'Esta pregunta es obligatoria.';
    }
  }
  const email = r.email;
  if (typeof email === 'string' && email.trim() !== '' && !EMAIL.test(email.trim().toLowerCase())) {
    errores.email = 'Ingresa un email válido.';
  }
  return errores;
}

/** Un campo personalizado de GHL como lo tiene la cuenta: su id y su tipo. */
export interface CampoDeLaCuenta {
  campoId: string;
  tipo: string;
}

export interface CampoParaGhl {
  clave: string;
  id: string;
  valor: string | number | string[];
}

/**
 * Los campos personalizados a escribir en GHL, por fieldKey, con el valor en la forma de su tipo. Los datos de contacto
 * no (el contacto ya existe). Se suman los 5 fijos que mandaba welcome. Las claves sin campo en la cuenta quedan en
 * `sinCampo`: la subcuenta no trae ese campo del snapshot.
 *
 * `vaciar` (un reenvío): las preguntas que ya no tienen respuesta —las borró, o las ocultó su condición— se mandan
 * vacías, para que GHL no se quede con la versión anterior.
 */
export function camposParaGhl(
  r: Respuestas,
  campos: ReadonlyMap<string, CampoDeLaCuenta>,
  fijos: { locationId: string; orgId: string; ahora: Date },
  vaciar = false,
): { campos: CampoParaGhl[]; sinCampo: string[] } {
  const valores: Record<string, string | string[]> = {};
  for (const [clave, v] of Object.entries(r)) if (!CLAVES_DE_CONTACTO.includes(clave)) valores[clave] = v;
  const aVaciar = vaciar
    ? todasLasPreguntas().filter((p) => !CLAVES_DE_CONTACTO.includes(p.clave) && r[p.clave] === undefined && campos.has(p.clave))
    : [];
  valores.brief_tipo_cliente = 'A negocios o empresas';
  valores.brief_location_id = fijos.locationId;
  valores.brief_org_id = fijos.orgId;
  valores.brief_fuente = 'onboarding de la plataforma';
  valores.brief_fecha = fijos.ahora.toISOString();

  const fuera: CampoParaGhl[] = [];
  const sinCampo: string[] = [];
  for (const [clave, v] of Object.entries(valores)) {
    const campo = campos.get(clave);
    if (!campo) {
      sinCampo.push(clave);
      continue;
    }
    const tipo = campo.tipo.toUpperCase();
    let valor: string | number | string[];
    if (tipo === 'NUMERICAL' || tipo === 'MONETORY' || tipo === 'MONETARY') {
      const n = Number(Array.isArray(v) ? v[0] : v);
      if (!Number.isFinite(n)) continue;
      valor = n;
    } else if (tipo === 'MULTIPLE_OPTIONS' || tipo === 'CHECKBOX') {
      valor = Array.isArray(v) ? v : [v];
    } else if (tipo === 'DATE') {
      valor = (Array.isArray(v) ? v[0]! : v).slice(0, 10);
    } else {
      valor = Array.isArray(v) ? v.join(', ') : v;
    }
    fuera.push({ clave, id: campo.campoId, valor });
  }
  for (const p of aVaciar) {
    const campo = campos.get(p.clave)!;
    const tipo = campo.tipo.toUpperCase();
    fuera.push({ clave: p.clave, id: campo.campoId, valor: tipo === 'MULTIPLE_OPTIONS' || tipo === 'CHECKBOX' ? [] : '' });
  }
  return { campos: fuera, sinCampo };
}

function escapar(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * La ficha de cliente 2: las respuestas con sus preguntas, por paso, en un HTML simple que el Research lee con
 * `leer_ficha_de_cliente_2`. Todo el texto del comprador va escapado: es contenido de afuera.
 */
export function fichaDeCliente2(r: Respuestas, empresa: string, ahora: Date): string {
  const moneda = typeof r.brief_moneda === 'string' ? r.brief_moneda : 'la moneda indicada';
  const secciones = PASOS_DEL_ONBOARDING.map((paso) => {
    const filas = paso.preguntas
      .filter((p) => !vacio(r[p.clave]))
      .map((p) => {
        const v = r[p.clave]!;
        const texto = Array.isArray(v) ? v.join(', ') : v;
        return `<dt>${escapar(p.etiqueta.replace('{moneda}', moneda))}</dt><dd>${escapar(texto).replace(/\n/g, '<br>')}</dd>`;
      })
      .join('');
    return filas ? `<section><h2>${escapar(paso.titulo)}</h2><dl>${filas}</dl></section>` : '';
  }).join('');
  return (
    `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Ficha de cliente 2 · ${escapar(empresa)}</title></head>` +
    `<body><h1>Ficha de cliente 2 · ${escapar(empresa)}</h1>` +
    `<p>Onboarding enviado el ${escapar(ahora.toISOString())}.</p>${secciones}</body></html>`
  );
}
