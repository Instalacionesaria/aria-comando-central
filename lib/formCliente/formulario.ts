// El formulario de cliente (2026-12-28): lo que el equipo llena cuando un lead paga. Puro: lo usan la página y el servidor.
//
// Dos modos:
//   · `original` — los campos del formulario de GoHighLevel que reemplaza («PROGRAMA HIGH TICKET»), en ARIA y en cada
//     empresa de nivel 2;
//   · `test` — sólo ARIA: para mostrar los agentes en vivo. No hubo formulario ni llamada, así que pide lo mínimo para que
//     el Brief y el Research tengan qué investigar. Sin los obligatorios, el Research se detiene (nicho y lugar).

export const MODOS = ['original', 'test'] as const;
export type Modo = (typeof MODOS)[number];

export interface CampoDelFormulario {
  clave: string;
  etiqueta: string;
  tipo: 'texto' | 'correo' | 'telefono' | 'lista' | 'parrafo';
  obligatorio: boolean;
  /** En una lista: el valor que se guarda y viaja a GHL (las opciones de su campo) y cómo se lee. */
  opciones?: readonly { valor: string; nombre: string }[];
  ayuda?: string;
  ejemplo?: string;
}

const PERSONA: readonly CampoDelFormulario[] = [
  { clave: 'nombre', etiqueta: 'Nombre completo', tipo: 'texto', obligatorio: true },
  { clave: 'correo', etiqueta: 'Correo', tipo: 'correo', obligatorio: true },
  { clave: 'telefono', etiqueta: 'Teléfono', tipo: 'telefono', obligatorio: true, ayuda: 'Con el código del país.', ejemplo: '+51 912 345 678' },
];

export const CAMPOS: Readonly<Record<Modo, readonly CampoDelFormulario[]>> = {
  original: [
    ...PERSONA,
    {
      clave: 'metodo_de_pago',
      etiqueta: 'Método de pago',
      tipo: 'lista',
      obligatorio: true,
      opciones: [
        { valor: 'Stripe', nombre: 'Stripe' },
        { valor: 'Otro', nombre: 'Otro' },
      ],
    },
    {
      clave: 'tiempo_del_programa',
      etiqueta: 'Tiempo del programa',
      tipo: 'lista',
      obligatorio: false,
      opciones: [
        { valor: '03 meses', nombre: '3 meses' },
        { valor: '06 meses', nombre: '6 meses' },
      ],
    },
    { clave: 'politica_de_pagos', etiqueta: 'Política de pagos', tipo: 'parrafo', obligatorio: false, ayuda: 'Sólo si hay un acuerdo de pago.' },
  ],
  test: [
    ...PERSONA,
    { clave: 'negocio', etiqueta: 'Nombre del negocio', tipo: 'texto', obligatorio: true },
    { clave: 'instagram_o_web', etiqueta: 'Instagram o web', tipo: 'texto', obligatorio: true, ejemplo: '@negocio o www.negocio.com' },
    { clave: 'pais_y_ciudad', etiqueta: 'País y ciudad donde vende', tipo: 'texto', obligatorio: true, ejemplo: 'Perú, Lima' },
    { clave: 'que_vende', etiqueta: 'Qué vende', tipo: 'parrafo', obligatorio: true },
    { clave: 'a_quien', etiqueta: 'A quién le vende', tipo: 'texto', obligatorio: true, ejemplo: 'Clínicas dentales pequeñas' },
    { clave: 'ticket', etiqueta: 'Cuánto le paga cada cliente', tipo: 'texto', obligatorio: false, ejemplo: 'USD 800 al mes' },
    { clave: 'clientes_activos', etiqueta: 'Clientes activos', tipo: 'texto', obligatorio: false },
    { clave: 'freno', etiqueta: 'Qué lo está frenando', tipo: 'parrafo', obligatorio: false },
  ],
};

export const LARGO_CORTO = 200;
export const LARGO_DEL_PARRAFO = 3_000;

export type Respuestas = Record<string, string>;

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** El teléfono en E.164, o `null`. Nueve dígitos que empiezan en 9 son de Perú, como en el formulario que reemplaza. */
export function telefonoLimpio(crudo: string): string | null {
  const t = crudo.replace(/[\s().-]/g, '').replace(/^00/, '+');
  if (/^9\d{8}$/.test(t)) return `+51${t}`;
  return /^\+[1-9]\d{7,14}$/.test(t) ? t : null;
}

/** Lo que acepta el servidor: sólo las claves del modo, sin espacios de más, y lo que falta o está mal. */
export function leerElFormulario(modo: Modo, crudo: unknown): { respuestas: Respuestas; errores: Record<string, string> } {
  const entrada = crudo && typeof crudo === 'object' && !Array.isArray(crudo) ? (crudo as Record<string, unknown>) : {};
  const respuestas: Respuestas = {};
  const errores: Record<string, string> = {};
  for (const c of CAMPOS[modo]) {
    const v = entrada[c.clave];
    const texto = typeof v === 'string' ? (c.tipo === 'parrafo' ? v.trim() : v.replace(/\s+/g, ' ').trim()) : '';
    if (!texto) {
      if (c.obligatorio) errores[c.clave] = 'Falta este dato.';
      continue;
    }
    if (texto.length > (c.tipo === 'parrafo' ? LARGO_DEL_PARRAFO : LARGO_CORTO)) errores[c.clave] = 'Es demasiado largo.';
    else if (c.tipo === 'correo') {
      if (CORREO.test(texto)) respuestas[c.clave] = texto.toLowerCase();
      else errores[c.clave] = 'Revisa el correo.';
    } else if (c.tipo === 'telefono') {
      const t = telefonoLimpio(texto);
      if (t) respuestas[c.clave] = t;
      else errores[c.clave] = 'Escríbelo con el código del país, por ejemplo +51 912 345 678.';
    } else if (c.tipo === 'lista') {
      if (c.opciones!.some((o) => o.valor === texto)) respuestas[c.clave] = texto;
      else errores[c.clave] = 'Elige una opción de la lista.';
    } else respuestas[c.clave] = texto;
  }
  return { respuestas, errores };
}

/** Los campos del pago y dónde van en GoHighLevel. GHL arma la clave a su manera («Método» → `mtodo`), y según la
 *  subcuenta puede ser otra: se busca por cualquiera de sus claves o, si no, por el nombre. */
export const CAMPOS_EN_GHL: readonly { clave: string; nombre: string; claves: readonly string[] }[] = [
  { clave: 'metodo_de_pago', nombre: 'Método de pago', claves: ['mtodo_de_pago', 'metodo_de_pago'] },
  { clave: 'tiempo_del_programa', nombre: 'Tiempo del programa', claves: ['tiempo_del_programa'] },
  { clave: 'politica_de_pagos', nombre: 'Política de pagos', claves: ['politica_de_pagos', 'poltica_de_pagos'] },
];

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Lo que se escribe en GHL y los campos que esa subcuenta todavía no tiene (por su nombre, para decirlo). */
export function camposDelPago(
  r: Respuestas,
  campos: readonly { campo_id: string; clave: string | null; nombre: string | null }[],
): { campos: { id: string; valor: string }[]; sinCampo: string[] } {
  const fuera: { id: string; valor: string }[] = [];
  const sinCampo: string[] = [];
  for (const c of CAMPOS_EN_GHL) {
    const valor = r[c.clave];
    if (valor === undefined) continue;
    const suyo =
      campos.find((f) => c.claves.includes((f.clave ?? '').replace(/^contact\./, ''))) ??
      campos.find((f) => f.nombre !== null && sinTildes(f.nombre) === sinTildes(c.nombre));
    if (suyo) fuera.push({ id: suyo.campo_id, valor });
    else sinCampo.push(c.nombre);
  }
  return { campos: fuera, sinCampo };
}
