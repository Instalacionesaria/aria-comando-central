// El cliente de GoHighLevel. Solo lectura de contactos, por ahora.
//
// ═══════════════════════════════════════════════════════════════════════════════
// TODO LO DE ACÁ SALE DE LA DOCUMENTACIÓN OFICIAL, Y LO QUE NO ESTÁ CONFIRMADO SE DICE
//
// La API de GoHighLevel tiene dos generaciones vivas y documentación en migración, así que
// **nada de este archivo se escribió de memoria**. Las fuentes son el OpenAPI oficial
// (`apps/contacts.json` del repositorio `GoHighLevel/highlevel-api-docs`) y
// `marketplace.gohighlevel.com/docs`. Donde la documentación no alcanza, está dicho.
//
// La regla que sigue este archivo es la del `11` § 9 regla 1 llevada a una integración: **un
// campo que la fuente no da se guarda como nulo, no se infiere.** Un valor inventado acá se
// convierte en un número en la pantalla del closer, y ahí ya no se distingue de un dato.
// ═══════════════════════════════════════════════════════════════════════════════

import { pedirExterno } from '../http/cliente.ts';

/** La base de la API v2. `public-api.gohighlevel.com` y `rest.gohighlevel.com/v1` son la v1, EOL. */
const BASE = 'https://services.leadconnectorhq.com';

/**
 * El valor de la cabecera `Version`, que es OBLIGATORIA.
 *
 * Hay dos válidas para la misma ruta: `2021-07-28` (por fecha) y `v3` (nombrada, la que los
 * documentos muestran por omisión). Se usa la de fecha porque es la que aparece en todos los
 * ejemplos oficiales de Private Integration Token.
 *
 * Está en una constante y no en cada llamada para que pasar a `v3` sea una línea. **Y no se
 * puede hacer sin revalidar**: no hay changelog oficial que documente las diferencias de este
 * endpoint entre las dos versiones, y en los dos OpenAPI el cuerpo figura como un esquema
 * vacío. O sea que un cambio de versión no falla — devuelve otra forma.
 */
const VERSION_CONTACTOS = '2021-07-28';

/**
 * Cuántos contactos por página. El máximo documentado es 500.
 *
 * Se piden 100 y no 500 a propósito: la paginación estándar tiene un tope de **10.000
 * registros en total** (`page` × `pageLimit`), y pasado eso hay que cambiar a `searchAfter`.
 * Con páginas de 100 el cambio ocurre en la página 100, que da mucho margen para notarlo; con
 * 500 ocurre en la 20.
 */
const POR_PAGINA = 100;

/**
 * El tope de páginas por sincronización.
 *
 * NO es una decisión de rendimiento: es que **la paginación por `page` no puede pasar de
 * 10.000 registros**, y este archivo todavía no implementa `searchAfter`. Con 100 páginas de
 * 100 se llega justo a ese techo.
 *
 * Cuando se alcanza, `sincronizar` lo INFORMA (`truncado: true`) en vez de devolver lo que
 * trajo como si fuera todo. Un corte silencioso acá se ve como "faltan contactos" y se
 * diagnostica como un problema de etiquetas.
 */
const TOPE_DE_PAGINAS = 100;

/** Un contacto tal como lo devuelve `POST /contacts/search`. Solo los campos que se usan. */
export interface ContactoDeGhl {
  id: string;
  locationId?: string;
  /**
   * OJO: `/contacts/search` devuelve las variantes EN MINÚSCULA. El ejemplo oficial trae
   * `firstNameLowerCase` / `lastNameLowerCase` con el comentario textual *"first name without
   * lowercase is not yet available"*. Las versiones con mayúsculas están confirmadas solo en
   * `GET /contacts/{id}`.
   */
  firstNameLowerCase?: string;
  lastNameLowerCase?: string;
  contactName?: string;
  firstName?: string;
  lastName?: string;
  name?: string;
  phone?: string;
  email?: string;
  tags?: string[];
  /** Texto libre que pone quien creó el contacto: `"Website"`, `"public api"`, `"xyz form"`. */
  source?: string;
  /**
   * **Cuándo entró el lead al CRM.** Medido el 2026-09-14: 100 de 100.
   *
   * Estuvo declarado desde el principio y se usaba **sólo para ordenar** la búsqueda. Toda cohorte
   * de este sistema se arma con `creado_el`, que es cuándo lo vio nuestro barrido — y en la carga
   * inicial es la misma marca para todos, así que «los leads de esta semana» son los que
   * sincronizamos esta semana, no los que entraron.
   *
   * Llega en UTC con `Z` (`"2026-05-14T02:18:36.000Z"`), a diferencia del `startTime` de una cita
   * que llega con desfase. Lo parsea `aInstante` de `lib/ghl/conversaciones.ts`, que aguanta las dos
   * formas y además la época en número.
   */
  dateAdded?: string;
  /**
   * **Cuándo cambió por última vez en el CRM.** Es la marca de agua del cron de contactos sin etiqueta
   * (`sincronizarLosCambiados`). Medido el 2026-11-20: viene en 100 de 100, en UTC con `Z`.
   */
  dateUpdated?: string;
  /**
   * El cursor de la búsqueda: `[dateUpdated en milisegundos, id]` con el orden por `dateUpdated`. Se manda tal cual
   * en `searchAfter` para pedir la página siguiente. Medido el 2026-11-20.
   */
  searchAfter?: unknown[];
  /**
   * **La atribución del PRIMER toque.** Medido el 2026-09-14: el objeto viene en 100 de 100, y
   * adentro `sessionSource` en 98, `utmSource` en 20, `fbclid`/`fbc`/`fbp` en 3.
   *
   * ── VENÍA HACE RATO Y SE TIRABA AL PARSEAR ──────────────────────────────
   *
   * El documento pide campaña, ad set, anuncio, creativo y UTM de primer y último toque, y la
   * respuesta que parecía obvia era conectar el API de Meta. No hace falta: llega en la MISMA
   * respuesta que ya se pide, y como esta interfaz no lo declaraba, se descartaba al parsear.
   *
   * `unknown` y no una forma declarada: las claves las decide GoHighLevel y ya trae `gaClientId`,
   * `fbc`, `fbp`, `mediumId` además de las documentadas. Lo normaliza `atribucionDelContacto`.
   */
  attributionSource?: unknown;
  /**
   * **La atribución del ÚLTIMO toque.** 100 de 100, con `sessionSource` en 91, `campaignId` en 7 y
   * `adId` en 5.
   *
   * Es una clave distinta de la anterior y no un refinamiento: `attributionSource.utmSource` viene
   * en 20 contactos y `lastAttributionSource.utmSource` en 9. Guardar una sola perdería justo la
   * pregunta que se quiere contestar — por dónde llegó contra por dónde volvió.
   */
  lastAttributionSource?: unknown;
  /**
   * La zona horaria del CONTACTO. Medido: **13 de 100**, y aun así vale traerla.
   *
   * Hoy la única zona horaria del sistema es la de la empresa, así que un «primer contacto a las 9»
   * puede estar saliendo a las 3 de la madrugada del lead y nada permite darse cuenta. Con 13 de
   * 100 no se construye una métrica: se construye una advertencia cuando se sabe.
   */
  timezone?: string;
  /** El país del contacto. 100 de 100 — es el que hace útil a `timezone` cuando falta. */
  country?: string;
  /**
   * El nombre de la empresa del contacto (`{{contact.company_name}}` en los workflows). Lo necesita el Brief en la
   * venta (doc LEAD, 2026-11-20); se guarda en `contactos.empresa` (118).
   */
  companyName?: string | null;
  /**
   * A QUÉ USUARIO DEL CRM está asignado este contacto. **Es la señal que reparte los leads.**
   *
   * ── VIENE HACE RATO Y SE ESTABA DESCARTANDO ─────────────────────────────
   *
   * `lib/negocio/fila.ts` y la migración 011 dicen los dos que *«GHL no da asignación — da
   * zona»*, y sobre eso se decidió que un closer viera el territorio entero. Medido el
   * 2026-09-01 contra la subcuenta real, con esta misma llamada y **paginando hasta el final**:
   * de los 152 contactos de `zona_closer`, **135 lo traen poblado**. En `zona_setter`, 3 de 100.
   *
   * O sea que la señal existe, es del closer, y llega en la respuesta que ya se pide. Leerlo
   * cuesta **cero llamadas nuevas**: es una clave más del objeto que ya está en memoria.
   *
   * Nulo o ausente = el CRM no tiene a nadie asignado. No es un error ni un caso raro: son 17 de
   * los 152, y la aplicación tiene que saber decir «sin asignar» en vez de esconderlos.
   */
  assignedTo?: string;
  /**
   * Los campos personalizados del contacto. **Solo `id` y `value`: ni el nombre ni la carpeta.**
   *
   * ── LLEGAN EN LAS DOS LLAMADAS QUE YA SE HACEN ──────────────────────────
   *
   * Medido el 2026-09-07 contra la subcuenta real: `POST /contacts/search` trae 24 valores en el
   * primer contacto y `GET /contacts/{id}` trae 27 del mismo contacto, **con la misma forma**.
   * Leerlos cuesta cero llamadas nuevas, igual que `assignedTo` acá arriba.
   *
   * Que las dos formas sean iguales es lo que hace seguro escribirlos: si el `GET` no los trajera,
   * abrir una ficha borraría lo que la sincronización guardó, sin fallar en ninguna parte.
   *
   * ── `value` ES `unknown` A PROPÓSITO ────────────────────────────────────
   *
   * **No siempre es texto.** «Puntaje | ICP» es `NUMERICAL` y vuelve como el número `68`. Declararlo
   * `string` lo haría pasar el compilador y llegar a la pantalla como `"[object Object]"` el día
   * que aparezca un campo de casillas, que devuelve un arreglo. Lo normaliza `camposDelContacto`.
   */
  customFields?: { id?: unknown; value?: unknown }[];
}

/**
 * Los campos personalizados de un contacto, normalizados a `{id: texto}`.
 *
 * ── UN CAMPO SIN VALOR NO ENTRA AL MAPA ─────────────────────────────────────
 *
 * No se guarda con cadena vacía: se OMITE la clave. GoHighLevel manda el campo igual cuando el
 * lead no lo respondió, y una clave con `""` guardada haría que el Perfil tuviera que volver a
 * filtrar lo mismo más tarde — dos filtros del mismo hecho, y el día que discrepen gana el que
 * nadie mira. Acá se decide una vez y lo que queda guardado ya es lo que se puede mostrar.
 *
 * Un arreglo se une con comas: es lo que devuelve un campo de casillas, y la alternativa sería
 * `"[object Object]"` en la pantalla del closer.
 */
export function camposDelContacto(c: ContactoDeGhl): Record<string, string> {
  const mapa: Record<string, string> = {};
  for (const campo of c.customFields ?? []) {
    if (typeof campo?.id !== 'string' || campo.id === '') continue;
    const v = campo.value;
    let texto: string;
    if (Array.isArray(v)) {
      texto = v.filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(', ');
    } else if (v === null || v === undefined || typeof v === 'object') {
      // Un objeto que no es arreglo no tiene representación honesta —`String()` da
      // `"[object Object]"`, que se dibujaría como si fuera la respuesta del lead—, así que se
      // saltea. No se ha visto ninguno; está por si aparece.
      continue;
    } else {
      texto = String(v);
    }
    if (texto.trim() === '') continue;
    mapa[campo.id] = texto;
  }
  return mapa;
}

/**
 * Un objeto de atribución de GoHighLevel, normalizado a `{clave: texto}`.
 *
 * ── QUÉ SE DESCARTA, Y POR QUÉ NO SE FILTRA POR LISTA DE CLAVES ─────────────
 *
 * No hay lista blanca. GoHighLevel decide las claves y en la medición del 2026-09-14 ya mandaba
 * cuatro que su propia documentación no menciona (`gaClientId`, `fbc`, `fbp`, `mediumId`): una
 * lista blanca las tiraría en silencio, y la única señal sería que una cifra futura saliera vacía.
 * Se guarda lo que manda y se decide al leer, que es la misma razón por la que `etiquetas` y
 * `campos_del_crm` se guardan crudos.
 *
 * Lo que sí se descarta es lo que no tiene representación honesta: un objeto anidado se saltea en
 * vez de convertirse en `"[object Object]"`, igual que en `camposDelContacto`.
 *
 * Una clave sin valor se OMITE, no se guarda como `""`. Así lo que queda guardado ya es lo que se
 * puede usar, y nadie tiene que volver a filtrar lo mismo más tarde.
 */
export function atribucionDelContacto(v: unknown): Record<string, string> {
  const mapa: Record<string, string> = {};
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return mapa;
  for (const [clave, valor] of Object.entries(v as Record<string, unknown>)) {
    if (valor === null || valor === undefined || typeof valor === 'object') continue;
    const texto = String(valor);
    if (texto.trim() === '') continue;
    mapa[clave] = texto;
  }
  return mapa;
}

/** Lo que devuelve la búsqueda. */
export interface PaginaDeContactos {
  contactos: ContactoDeGhl[];
  total: number | null;
}

/** Por qué falló una llamada a GoHighLevel. Cada valor lleva a una acción distinta. */
export type FalloDeGhl =
  | { tipo: 'sin_respuesta'; causa: string }
  | { tipo: 'no_autorizado'; estado: number }
  | { tipo: 'demasiadas_peticiones'; estado: number }
  | { tipo: 'rechazado'; estado: number; codigo: string };

export type ResultadoDeGhl<T> = { tipo: 'datos'; datos: T } | { tipo: 'fallo'; fallo: FalloDeGhl };

/** Las cabeceras de toda llamada. El token va como Bearer: el PIT es un token OAuth fijo. */
function cabeceras(token: string, version: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Version: version,
    Accept: 'application/json',
  };
}

/**
 * Traduce el rechazo de `pedirExterno` a algo que la pantalla pueda decir.
 *
 * `401`/`403` se separan del resto porque son los únicos que significan **"el token no sirve"**
 * — y ésa es la única causa que quien mira la pantalla puede arreglar, cargando el token de
 * nuevo en Ajustes. Colapsarlos con un 500 de GoHighLevel mandaría a alguien a revisar sus
 * credenciales por una caída ajena.
 *
 * El `429` va aparte porque tampoco se arregla tocando nada: hay que esperar.
 */
function traducirFallo(r: { tipo: 'sin_respuesta'; causa: string } | { tipo: 'rechazado'; estado: number; codigo: string }): FalloDeGhl {
  if (r.tipo === 'sin_respuesta') return { tipo: 'sin_respuesta', causa: r.causa };
  if (r.estado === 401 || r.estado === 403) return { tipo: 'no_autorizado', estado: r.estado };
  // El código exacto que devuelve GoHighLevel al pasarse del límite NO está confirmado: su
  // página de Rate Limits detalla los límites y las cabeceras pero no dice qué situación
  // responde. Se trata el 429 como el caso conocido y el resto cae en `rechazado`.
  if (r.estado === 429) return { tipo: 'demasiadas_peticiones', estado: r.estado };
  return { tipo: 'rechazado', estado: r.estado, codigo: r.codigo };
}

/**
 * Los contactos de una subcuenta que tienen una etiqueta.
 *
 * ── POR QUÉ `eq` Y NUNCA `contains` ─────────────────────────────────────────
 *
 * Los dos operadores existen para el campo `tags`, y `contains` hace coincidencia por
 * SUBCADENA. Filtrar `contains "zona_closer"` traería también `"zona_closer_viejo"` o
 * `"ex_zona_closer"` — contactos de otro territorio, en la bandeja equivocada, **sin que nada
 * falle**. Además la documentación aclara que `contains` no admite caracteres especiales.
 *
 * ── Y POR QUÉ SE PAGINA CON `page` Y NO CON `searchAfter` ───────────────────
 *
 * `searchAfter` es el cursor que hace falta pasando los 10.000 registros, y **no se pueden
 * mezclar**: la documentación dice que con `searchAfter` no hay que mandar `page`. Con los
 * volúmenes de hoy —cientos de contactos— `page` alcanza, y el tope se informa en vez de
 * cortar en silencio. Implementar el cursor sin necesitarlo sería código sin forma de probar.
 */
export async function contactosPorEtiqueta(
  acceso: { token: string; locationId: string },
  etiqueta: string,
  opciones: { pagina?: number } = {},
): Promise<ResultadoDeGhl<PaginaDeContactos>> {
  const r = await pedirExterno<{ contacts?: unknown; total?: unknown }>(`${BASE}/contacts/search`, {
    metodo: 'POST',
    cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS),
    cuerpo: {
      // Va SIEMPRE, aunque el token ya sea de esa subcuenta: es obligatorio, y un token que
      // abarque varias subcuentas sin decir cuál devolvería los contactos de otra empresa.
      locationId: acceso.locationId,
      page: opciones.pagina ?? 1,
      pageLimit: POR_PAGINA,
      filters: [{ field: 'tags', operator: 'eq', value: etiqueta }],
      // Por fecha de alta descendente: si algún día hay que cortar, que lo que se traiga sea lo
      // más nuevo y no una porción arbitraria.
      sort: [{ field: 'dateAdded', direction: 'desc' }],
    },
  });

  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };

  const contactos = Array.isArray(r.datos?.contacts) ? (r.datos.contacts as ContactoDeGhl[]) : [];
  // `total` puede no venir. Se devuelve `null` y no `0`: un cero acá se leería como "esta
  // etiqueta no tiene contactos", que es una afirmación distinta de "no me dijeron cuántos".
  const total = typeof r.datos?.total === 'number' ? r.datos.total : null;
  return { tipo: 'datos', datos: { contactos, total } };
}

/**
 * El contacto de la subcuenta que tiene ESE correo, o `null` si no hay ninguno.
 *
 * Lo usa el webhook de Fathom (`lib/fathom/ghl.ts`) cuando el correo del lead todavía no está en nuestra base: si GHL lo
 * tiene, se trae y se guarda la llamada. Es sólo lectura.
 *
 * ── `eq` Y, DESPUÉS, LA MISMA COMPARACIÓN EN CASA ───────────────────────────
 *
 * El filtro va con `eq` por la misma razón que el de etiquetas (`contains` es por subcadena: «ana@x.com» traería a
 * «juana@x.com»). Y como el proveedor no documenta si `eq` distingue mayúsculas, cada resultado se vuelve a comparar acá
 * sin mayúsculas ni espacios: un contacto que no tiene exactamente ese correo no se devuelve, aunque GHL lo mande.
 * Si hay varios con el mismo correo (GHL permite duplicados), gana el de alta más reciente.
 */
export async function contactoPorCorreo(
  acceso: { token: string; locationId: string },
  correo: string,
): Promise<ResultadoDeGhl<ContactoDeGhl | null>> {
  const buscado = correo.trim().toLowerCase();
  if (!buscado.includes('@')) return { tipo: 'datos', datos: null };
  const r = await pedirExterno<{ contacts?: unknown }>(`${BASE}/contacts/search`, {
    metodo: 'POST',
    cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS),
    cuerpo: {
      locationId: acceso.locationId,
      page: 1,
      pageLimit: 10,
      filters: [{ field: 'email', operator: 'eq', value: buscado }],
      sort: [{ field: 'dateAdded', direction: 'desc' }],
    },
  });
  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };
  const contactos = Array.isArray(r.datos?.contacts) ? (r.datos.contacts as ContactoDeGhl[]) : [];
  const igual = contactos.find((c) => typeof c.email === 'string' && c.email.trim().toLowerCase() === buscado && c.id);
  return { tipo: 'datos', datos: igual ?? null };
}

/**
 * TODOS los contactos con ese correo exacto, el de alta más reciente primero (el formulario de cliente, 2026-12-28).
 *
 * `contactoPorCorreo` se queda con el más nuevo, y acá eso elegiría mal en silencio: GHL permite duplicados, y la llamada
 * de venta puede estar en otro. Quien llena el formulario elige.
 */
export async function contactosPorCorreo(
  acceso: { token: string; locationId: string },
  correo: string,
): Promise<ResultadoDeGhl<ContactoDeGhl[]>> {
  const buscado = correo.trim().toLowerCase();
  if (!buscado.includes('@')) return { tipo: 'datos', datos: [] };
  const r = await pedirExterno<{ contacts?: unknown }>(`${BASE}/contacts/search`, {
    metodo: 'POST',
    cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS),
    cuerpo: {
      locationId: acceso.locationId,
      page: 1,
      pageLimit: 20,
      filters: [{ field: 'email', operator: 'eq', value: buscado }],
      sort: [{ field: 'dateAdded', direction: 'desc' }],
    },
  });
  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };
  // Una respuesta sin la lista no es «nadie tiene ese correo»: crearía un duplicado.
  if (!Array.isArray(r.datos?.contacts)) return { tipo: 'fallo', fallo: { tipo: 'rechazado', estado: 200, codigo: 'busqueda_sin_forma' } };
  return {
    tipo: 'datos',
    datos: (r.datos.contacts as ContactoDeGhl[]).filter((c) => typeof c.email === 'string' && c.email.trim().toLowerCase() === buscado && c.id),
  };
}

/**
 * Crea un contacto (el formulario de cliente, 2026-12-28): la única alta de contactos del sistema. Sin etiquetas, que van
 * aparte con `ponerEtiquetas`. `POST /contacts/` y no `upsert`: el upsert casa también por teléfono y le pisaría los datos
 * a otra persona. Si la subcuenta no admite duplicados y el correo o el teléfono ya es de otro, GHL responde 400 y no
 * guarda nada: sale como `repetido`. No es idempotente: quien llama busca antes por el correo.
 */
export async function crearContacto(
  acceso: { token: string; locationId: string },
  c: { nombre: string; correo: string; telefono: string },
): Promise<{ tipo: 'datos'; datos: { id: string } } | { tipo: 'repetido' } | { tipo: 'fallo'; fallo: FalloDeGhl }> {
  const [primero, ...resto] = c.nombre.trim().split(/\s+/);
  const r = await pedirExterno<{ contact?: { id?: unknown } }>(`${BASE}/contacts/`, {
    metodo: 'POST',
    cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS),
    cuerpo: {
      locationId: acceso.locationId,
      firstName: primero,
      ...(resto.length > 0 ? { lastName: resto.join(' ') } : {}),
      email: c.correo,
      phone: c.telefono,
    },
  });
  if (r.tipo !== 'datos') {
    if (r.tipo === 'rechazado' && r.estado === 400 && /duplicat/i.test(r.detalle ?? '')) return { tipo: 'repetido' };
    return { tipo: 'fallo', fallo: traducirFallo(r) };
  }
  const id = r.datos?.contact?.id;
  if (typeof id !== 'string' || id === '') return { tipo: 'fallo', fallo: { tipo: 'rechazado', estado: 201, codigo: 'contacto_sin_forma' } };
  return { tipo: 'datos', datos: { id } };
}

/**
 * TODOS los contactos con una etiqueta, paginando.
 *
 * Devuelve `truncado: true` si se llegó al tope sin agotar la etiqueta. Quien llama tiene que
 * mirarlo: sin eso, una lista incompleta se ve exactamente igual que una completa.
 */
export async function todosLosContactosPorEtiqueta(
  acceso: { token: string; locationId: string },
  etiqueta: string,
): Promise<ResultadoDeGhl<{ contactos: ContactoDeGhl[]; truncado: boolean; paginas: number }>> {
  const juntos: ContactoDeGhl[] = [];

  /* ── `paginas` SE INFORMA, Y ES UNA LLAMADA POR PÁGINA ──────────────────
   *
   * Se agregó porque esta función pasó a correr desde el CRON, y el reporte del barrido cuenta las
   * llamadas por empresa y por tarea. Sin este número, la tarea de contactos tendría que informar
   * `llamadas: null` —«no se midió»— y el reporte perdería justo la columna que sirve para saber si
   * el cron se está comiendo el presupuesto del proveedor.
   *
   * Contarlo acá y no en quien llama es lo mismo que ya se hace en la ingesta: el que hace la llamada
   * es el que sabe cuántas hizo. Deducirlo de la cantidad de contactos —`ceil(n / 100)`— daría cero
   * para una etiqueta vacía, y una etiqueta vacía cuesta una llamada igual. */
  for (let pagina = 1; pagina <= TOPE_DE_PAGINAS; pagina += 1) {
    const r = await contactosPorEtiqueta(acceso, etiqueta, { pagina });
    if (r.tipo === 'fallo') return r;

    juntos.push(...r.datos.contactos);

    // Una página incompleta significa que no hay más. Es el corte fiable: `total` puede no
    // venir, y contarlo contra `total` fallaría justo cuando falta ese campo.
    if (r.datos.contactos.length < POR_PAGINA) {
      return { tipo: 'datos', datos: { contactos: juntos, truncado: false, paginas: pagina } };
    }
  }

  return { tipo: 'datos', datos: { contactos: juntos, truncado: true, paginas: TOPE_DE_PAGINAS } };
}

/**
 * De a cuántos se piden los contactos SIN filtro de etiqueta. Medido el 2026-11-20 en la subcuenta de ARIA: 500
 * funciona (~1 s por página) y 1000 devuelve 400.
 */
export const POR_PAGINA_SIN_ETIQUETA = 500;

/** Una página de la búsqueda sin etiqueta: los contactos y el cursor para pedir la siguiente. */
export interface PaginaConCursor {
  contactos: ContactoDeGhl[];
  /** El `searchAfter` del último contacto, o `null` si la página vino vacía o sin cursor. */
  siguiente: unknown[] | null;
}

/**
 * Una página de los contactos NUEVOS que cambiaron desde una fecha, sin filtro de etiqueta: creados desde
 * `creadosDesde` y con `dateUpdated` desde `cambiadosDesde`, por `dateUpdated` ascendente, con el cursor `searchAfter`.
 *
 * Los dos filtros van juntos y GHL los combina con «y»: medido el 2026-11-20 en ARIA, 4.299 creados en 30 días, 217
 * cambiados en el último día y 200 que cumplen las dos (todos con el alta dentro de los 30 días).
 *
 * ── POR QUÉ `searchAfter` Y NO `page` ────────────────────────────────────────
 *
 * `page` × `pageLimit` no puede pasar de 10.000 registros. El cursor no tiene techo: cada contacto trae el suyo y se
 * manda el del último. No se mezclan —con `searchAfter` no va `page`—, así que la primera página lleva `page: 1`.
 */
export async function contactosNuevosCambiados(
  acceso: { token: string; locationId: string },
  opciones: { creadosDesde: Date; cambiadosDesde: Date; despuesDe?: readonly unknown[] | null },
): Promise<ResultadoDeGhl<PaginaConCursor>> {
  const r = await pedirExterno<{ contacts?: unknown }>(`${BASE}/contacts/search`, {
    metodo: 'POST',
    cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS),
    cuerpo: {
      locationId: acceso.locationId,
      pageLimit: POR_PAGINA_SIN_ETIQUETA,
      ...(opciones.despuesDe ? { searchAfter: opciones.despuesDe } : { page: 1 }),
      filters: [
        { field: 'dateAdded', operator: 'range', value: { gte: opciones.creadosDesde.toISOString() } },
        { field: 'dateUpdated', operator: 'range', value: { gte: opciones.cambiadosDesde.toISOString() } },
      ],
      sort: [{ field: 'dateUpdated', direction: 'asc' }],
    },
  });

  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };

  const contactos = Array.isArray(r.datos?.contacts) ? (r.datos.contacts as ContactoDeGhl[]) : [];
  const ultimo = contactos.at(-1);
  const siguiente = Array.isArray(ultimo?.searchAfter) && ultimo.searchAfter.length > 0 ? ultimo.searchAfter : null;
  return { tipo: 'datos', datos: { contactos, siguiente } };
}

/**
 * El nombre de un contacto, con la fuente que haya.
 *
 * `/contacts/search` devuelve las variantes EN MINÚSCULA —lo dice la documentación oficial con
 * todas las letras— así que se prefieren las que conservan mayúsculas cuando vienen, y se cae
 * a las minúsculas cuando no.
 *
 * Y si no viene ninguna, devuelve `null` y **no** una cadena vacía ni `'Sin nombre'`: la
 * columna `nombre` es obligatoria en la base, así que un contacto sin nombre tiene que
 * saltearse con un motivo, no entrar con una etiqueta inventada que después alguien lee como
 * si fuera el nombre real.
 */
export function nombreDe(c: ContactoDeGhl): string | null {
  const crudo = [
    c.contactName,
    c.name,
    [c.firstName, c.lastName].filter(Boolean).join(' '),
    [c.firstNameLowerCase, c.lastNameLowerCase].filter(Boolean).join(' '),
  ]
    .map((n) => (typeof n === 'string' ? n.trim() : ''))
    .find((n) => n.length > 0);

  if (!crudo) return null;
  return conCaja(crudo);
}

/**
 * Le devuelve la mayúscula inicial a un nombre **solo si la fuente la perdió**.
 *
 * ── LA REGLA, Y POR QUÉ NO ES "CAPITALIZAR SIEMPRE" ─────────────────────────
 *
 * Se decide mirando el propio valor: **si no tiene NI UNA mayúscula, la caja se perdió**. Si
 * tiene alguna, se respeta tal cual, porque entonces alguien la escribió a propósito — y
 * capitalizar «McDonald» o «van der Berg» sería romper un nombre que estaba bien.
 *
 * ── POR QUÉ NO ALCANZABA CON PREFERIR LOS CAMPOS "CON CAJA" ─────────────────
 *
 * La primera versión elegía `contactName` / `name` / `firstName` antes que las variantes
 * `*LowerCase`, dando por sentado que las primeras traían mayúsculas. **Medido contra la
 * subcuenta real: no.** Después de resincronizar los 124 contactos seguían en minúscula, o sea
 * que GoHighLevel devuelve uno de esos campos y su contenido también viene en minúscula.
 *
 * Mirar el VALOR en vez del nombre del campo funciona sin importar cuál vino, y sigue
 * funcionando el día que la API cambie qué devuelve.
 *
 * ── Y ESTO NO ES INVENTAR UN DATO ───────────────────────────────────────────
 *
 * La distinción importa porque este proyecto no inventa ninguno: **la fuente perdió la CAJA, no
 * el nombre.** La persona se llama igual; lo que falta es una convención de presentación, y una
 * lista de trabajo entera en minúscula se lee como datos de prueba.
 *
 * Es APROXIMADO, y hay que decirlo: «de la cruz» sale «De La Cruz», que no es como se escribe.
 * La alternativa exacta es pedir `GET /contacts/{id}` por cada contacto —124 llamadas más
 * contra un límite de tasa ajeno, por una mayúscula— y no vale ese precio.
 */
function conCaja(nombre: string): string {
  // `\p{Lu}` y no `[A-Z]`: un nombre puede empezar con Á, Ñ o Ö y estar perfectamente escrito.
  if (/\p{Lu}/u.test(nombre)) return nombre;
  return nombre.replace(/(^|[\s'-])(\p{L})/gu, (_, antes, letra) => antes + letra.toUpperCase());
}


// ═══════════════════════════════════════════════════════════════════════════════
// EL CATÁLOGO DE ETIQUETAS — PARA QUE UN VACÍO DIGA POR QUÉ ESTÁ VACÍO
//
// Cuando una sincronización trae cero contactos hay exactamente dos causas, y desde afuera se
// ven idénticas:
//
//   1. la subcuenta no tiene contactos con esa etiqueta;
//   2. la etiqueta **se llama distinto** — `Zona Closer`, `zona-closer`, `ZONA_CLOSER`.
//
// La segunda es la frecuente, y la documentación oficial **no confirma** si GoHighLevel
// normaliza los tags al guardarlos ni si el filtro `eq` distingue mayúsculas. Así que no se
// adivina: se lee el catálogo real de la subcuenta y se muestra.
//
// Sin esto, el síntoma que llega es "no carga nada" y no hay dónde mirar. Con esto, la
// pantalla dice *"busqué `zona_closer` y tu cuenta tiene `Zona Closer`"*, que es un diagnóstico.
//
// ── Y SI EL TOKEN NO TIENE ESE PERMISO ──────────────────────────────────────
//
// Leer tags necesita el alcance `locations/tags.readonly`, que es DISTINTO del
// `contacts.readonly` que necesita la búsqueda. Un token que sirve para traer contactos puede
// no servir para esto. Por eso el catálogo es informativo y su fallo NO rompe la
// sincronización: se devuelve `null` y la pantalla dice que no pudo leerlo, en vez de convertir
// un permiso que falta en "la sincronización falló".
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Las etiquetas que existen en la subcuenta, o `null` si no se pudieron leer.
 *
 * `null` y `[]` significan cosas distintas y por eso no se colapsan: `[]` es "esta subcuenta
 * no tiene ninguna etiqueta" —un hecho— y `null` es "no pude preguntar", que manda a revisar
 * el alcance del token y no las etiquetas.
 */
export async function etiquetasDeLaSubcuenta(acceso: {
  token: string;
  locationId: string;
}): Promise<string[] | null> {
  const r = await pedirExterno<{ tags?: unknown }>(
    `${BASE}/locations/${encodeURIComponent(acceso.locationId)}/tags`,
    { cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS) },
  );
  if (r.tipo !== 'datos') return null;
  if (!Array.isArray(r.datos?.tags)) return null;
  return (r.datos.tags as { name?: unknown }[])
    .map((t) => (typeof t?.name === 'string' ? t.name : null))
    .filter((n): n is string => n !== null);
}

/**
 * ¿Este token abre ESTA subcuenta? `GET /locations/{id}` (tanda C del panel ARIA MCP, 2026-12-16).
 *
 * El panel marcaba «Conectada» por el solo hecho de haber guardado un token, sin preguntarle nada a GoHighLevel: un
 * token de otra subcuenta, uno mal copiado o uno de agencia se veían igual que uno bueno, y los agentes fallaban sin
 * que el panel explicara por qué. Un token de integración privada sólo puede leer su propia subcuenta, así que leerla
 * prueba las dos cosas a la vez: que el token sirve y que es de esa location. Devuelve el nombre, para mostrarlo.
 */
export async function probarLaSubcuenta(acceso: { token: string; locationId: string }): Promise<ResultadoDeGhl<{ nombre: string | null }>> {
  const r = await pedirExterno<{ location?: { name?: unknown } }>(
    `${BASE}/locations/${encodeURIComponent(acceso.locationId)}`,
    { cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS) },
  );
  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };
  const nombre = r.datos?.location?.name;
  return { tipo: 'datos', datos: { nombre: typeof nombre === 'string' ? nombre : null } };
}

/** Un usuario de la subcuenta, tal como lo devuelve `GET /users/`. */
export interface UsuarioDeGhl {
  id: string;
  nombre: string;
  email: string | null;
}

/**
 * Los usuarios de la subcuenta. `GET /users/?locationId=…`.
 *
 * ── PARA QUÉ, Y POR QUÉ NO ALCANZA UN CAMPO DE TEXTO ──────────────────────
 *
 * Es lo que llena el desplegable con el que se vincula a cada closer con su usuario del CRM. Sin
 * esta llamada habría que pegar a mano un identificador de veinte caracteres como
 * `0peGoq7VvFqnDGA7gxtX`, y un carácter cambiado no da error: da un closer que ve **cero leads**,
 * indistinguible de un closer sin trabajo. Es el mismo defecto que el identificador del agente de
 * IA ya tuvo, y ahí se pagó con una medición truncada a diez caracteres.
 *
 * Medido el 2026-09-01 contra la subcuenta real: responde 200 con 19 usuarios, cada uno con `id`,
 * `name`, `email` y `roles`.
 *
 * ── LA PAGINACIÓN NO SE IMPLEMENTA, Y SE DICE ─────────────────────────────
 *
 * Este endpoint no la ofrece: devuelve los usuarios de la subcuenta de una vez. Una subcuenta con
 * cientos de usuarios no existe —son las personas de una agencia, no sus contactos— y si algún día
 * existiera, el síntoma sería un desplegable incompleto, no una lista silenciosamente cortada:
 * quien no ve a su closer en la lista lo dice.
 */
export async function usuariosDelCrm(acceso: {
  token: string;
  locationId: string;
}): Promise<ResultadoDeGhl<UsuarioDeGhl[]>> {
  const r = await pedirExterno<{ users?: unknown }>(
    `${BASE}/users/?locationId=${encodeURIComponent(acceso.locationId)}`,
    { cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS) },
  );
  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };

  const crudos = Array.isArray(r.datos?.users) ? r.datos.users : [];
  const usuarios = crudos
    .map((u) => u as { id?: unknown; name?: unknown; firstName?: unknown; lastName?: unknown; email?: unknown; deleted?: unknown })
    /* Los BORRADOS no se ofrecen. GoHighLevel los sigue devolviendo con `deleted: true`, y
       vincular a un closer con un usuario borrado da cero leads sin ningún error. */
    .filter((u) => typeof u.id === 'string' && u.deleted !== true)
    .map((u) => ({
      id: u.id as string,
      /* El nombre con la fuente que haya, igual que `nombreDe` hace con los contactos. Un usuario
         sin nombre existe —se midió uno en la subcuenta real— y sin este respaldo su opción del
         desplegable saldría en blanco: imposible de elegir a propósito. */
      nombre:
        (typeof u.name === 'string' && u.name.trim()) ||
        [u.firstName, u.lastName].filter((x) => typeof x === 'string' && x.trim()).join(' ').trim() ||
        (typeof u.email === 'string' ? u.email : '') ||
        (u.id as string),
      email: typeof u.email === 'string' ? u.email : null,
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  return { tipo: 'datos', datos: usuarios };
}

/**
 * UN contacto por su identificador. `GET /contacts/{id}`.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * PARA QUÉ EXISTE, Y POR QUÉ ES LA ÚNICA LLAMADA QUE CUESTA ABRIR UNA FICHA
 *
 * Todo lo que la ficha muestra sale de la caché: cero llamadas al CRM por pestaña, por mensaje y
 * por ícono. La excepción es la apertura, y es deliberada.
 *
 * El estado del agente, la cita agendada y el seguimiento automático **se derivan de las
 * etiquetas**, y las etiquetas las mantiene una sincronización que hoy corre cuando alguien
 * aprieta un botón. Sin refrescar al abrir, la ficha diría «el bot está apagado» leyendo una
 * etiqueta de hace días — y el bot es exactamente lo que la persona viene a mirar antes de
 * escribir.
 *
 * Una llamada por apertura, por acción explícita de una persona. Comparado con un reloj que
 * refresque, es gratis.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
export async function contactoPorId(
  acceso: { token: string; locationId: string },
  ghlContactId: string,
  // Cuánto esperar. La ficha usa el de por omisión; la pasada de miniaturas, uno corto (`miniaturaDelContacto.ts`).
  espera?: number,
): Promise<ResultadoDeGhl<ContactoDeGhl | null>> {
  const r = await pedirExterno<{ contact?: unknown }>(
    `${BASE}/contacts/${encodeURIComponent(ghlContactId)}`,
    { cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS), ...(espera === undefined ? {} : { espera }) },
  );

  if (r.tipo !== 'datos') {
    // UN 404 NO ES UN FALLO, y distinguirlo importa: significa que ese contacto ya no está en el
    // CRM —lo borraron— y la ficha tiene que poder decir eso en vez de «no se pudo consultar».
    // Se devuelve `datos: null`, que es un hecho medido, no un error.
    if (r.tipo === 'rechazado' && r.estado === 404) return { tipo: 'datos', datos: null };
    return { tipo: 'fallo', fallo: traducirFallo(r) };
  }

  // La respuesta envuelve el contacto en `contact`. Sin esa forma es un FALLO y no un objeto a medias (un contacto sin
  // `tags` borraría las etiquetas que teníamos) ni un `null`: `null` es el 404, y desde la `108` marca la baja.
  // Un 200 raro no dice que el contacto no exista (ver `citaPorId`, que hace lo mismo con la cita).
  const c = r.datos?.contact;
  if (!c || typeof c !== 'object') return { tipo: 'fallo', fallo: { tipo: 'rechazado', estado: 200, codigo: 'contacto_sin_forma' } };
  return { tipo: 'datos', datos: c as ContactoDeGhl };
}

/**
 * Le pone etiquetas a un contacto. **Suma, no reemplaza.**
 *
 * ── UNA DE LAS DOS ESCRITURAS AL CRM DE TODO EL SISTEMA ─────────────────────
 *
 * Era la única hasta que `quitarEtiquetas` apareció acá abajo, para resolver una intervención. Todo
 * lo demás lee. Esto escribe, y por eso lleva su propia advertencia: el endpoint AGREGA a las
 * que el contacto ya tiene. Es lo correcto y es lo que el contrato pide —*"escribir un resultado
 * nuevo no borra los anteriores"*, porque un contacto puede haber sido no-show en junio y venta en
 * julio, y las dos cosas ocurrieron—.
 *
 * ── LO QUE ESTA FUNCIÓN NO PUEDE COMPROBAR, Y HAY QUE SABERLO ───────────────
 *
 * Que la etiqueta EXISTA en la subcuenta. Una que no existe se acepta con un 200 y no hace nada:
 * es el defecto que el encabezado de `contrato.ts` llama el más caro de su lista, *"porque es
 * invisible"*. La defensa es `sePuedeMandar()` y va **antes** de llamar acá — no adentro, porque
 * esta función es el transporte y esa es una decisión de negocio.
 *
 * Devolver éxito acá significa «el CRM aceptó la petición», nunca «la etiqueta quedó puesta».
 */
export async function ponerEtiquetas(
  acceso: { token: string },
  ghlContactId: string,
  etiquetas: readonly string[],
): Promise<ResultadoDeGhl<{ puestas: number }>> {
  // Una lista vacía NO se manda: sería una petición que no puede lograr nada, y el proveedor
  // podría contestar un 400 que se leería como un fallo real.
  if (etiquetas.length === 0) return { tipo: 'datos', datos: { puestas: 0 } };

  const r = await pedirExterno<unknown>(
    `${BASE}/contacts/${encodeURIComponent(ghlContactId)}/tags`,
    {
      metodo: 'POST',
      cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS),
      cuerpo: { tags: [...etiquetas] },
    },
  );
  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };
  return { tipo: 'datos', datos: { puestas: etiquetas.length } };
}

/**
 * Le QUITA etiquetas a un contacto. **La segunda escritura al CRM de todo el sistema.**
 *
 * ── POR QUÉ HACE FALTA UNA FUNCIÓN QUE BORRA, Y QUÉ LA HACE DISTINTA ───────
 *
 * Las etiquetas del CRM **nadie las quita**: registrar un resultado solo agrega, y eso está escrito
 * en `lib/negocio/colas.ts` como el motivo por el que un contacto cerrado tiene que salir de la cola
 * por otra vía. Resolver una intervención es la primera operación del sistema que necesita lo
 * contrario, porque la etiqueta de fallo **dispara un automatismo del CRM**: mientras esté puesta, el
 * agente sigue pausado.
 *
 * Y eso la vuelve más peligrosa que `ponerEtiquetas`, en una forma que conviene tener escrita: **una
 * etiqueta de más se ve y se puede sacar; una de menos no se ve.** Quitar la equivocada apaga un
 * estado que nadie va a notar que falta — el territorio de un contacto, su resultado, su serie de
 * seguimiento. Por eso quien llama tiene que pasar una lista corta y decidida, nunca un filtro.
 *
 * ── LO QUE ESTA FUNCIÓN NO PUEDE COMPROBAR ────────────────────────────────
 *
 * Lo mismo que su gemela: que la etiqueta EXISTIERA. El CRM acepta con un 200 el borrado de una que
 * el contacto no tenía, así que **devolver éxito significa «el CRM aceptó la petición»**, nunca «la
 * etiqueta ya no está». La comprobación real es la relectura del barrido.
 *
 * `DELETE` con cuerpo, que es lo que este endpoint pide. No es lo habitual y por eso se dice: es el
 * contrato del proveedor, no una elección nuestra.
 */
export async function quitarEtiquetas(
  acceso: { token: string },
  ghlContactId: string,
  etiquetas: readonly string[],
): Promise<ResultadoDeGhl<{ quitadas: number }>> {
  // Una lista vacía NO se manda, igual que en `ponerEtiquetas`: sería una petición que no puede
  // lograr nada, y el proveedor podría contestar un 400 que se leería como un fallo real.
  if (etiquetas.length === 0) return { tipo: 'datos', datos: { quitadas: 0 } };

  const r = await pedirExterno<unknown>(
    `${BASE}/contacts/${encodeURIComponent(ghlContactId)}/tags`,
    {
      metodo: 'DELETE',
      cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS),
      cuerpo: { tags: [...etiquetas] },
    },
  );
  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };
  return { tipo: 'datos', datos: { quitadas: etiquetas.length } };
}

// ═══════════════════════════════════════════════════════════════════════════════
// EL CATÁLOGO DE CAMPOS PERSONALIZADOS
//
// El contacto trae `[{id, value}]` y nada más. Para saber que `9HXxl5DW6aayQgKUPiOS` se llama
// «Puntaje | ICP» y vive en la carpeta «Contact» hay que leer el catálogo de la subcuenta, que es
// una llamada aparte y **no es por contacto**: son 170 campos en 24 carpetas, iguales para todos.
//
// ── LAS CARPETAS NO SE PUEDEN LISTAR. SE MIDIÓ. ───────────────────────────────
//
// `GET /locations/{loc}/customFields` devuelve los campos con su `parentId`, pero **ninguna forma
// de pedir las carpetas funciona**. Probadas el 2026-09-07 contra la subcuenta real:
//
//   `…/customFields?model=contact`                → 200, pero devuelve CAMPOS, no carpetas
//   `…/customFields/folder`                       → 400 «CustomField with id folder not found»
//   `/custom-fields/folder?locationId=…`          → 400, el mismo error
//   `/objects/contact/fields?locationId=…`        → 404
//
// La única que sirve es `…/customFields/{id}` con el id de la carpeta, **una por una**. Por eso
// `nombreDeCarpeta` está separada de `camposPersonalizados`: quien llama decide cuáles pedir, y
// `lib/negocio/camposDelCrm.ts` pide solo las que todavía no conoce. La primera vez son 24
// llamadas; después, cero, y una sola cada vez que aparece una carpeta nueva.
//
// Es la misma cota dura que `calendarios.ts` documenta para su barrido, y se dice por lo mismo:
// un número que nadie escribió es un número que nadie mira cuando la factura sube.
// ═══════════════════════════════════════════════════════════════════════════════

/** Una definición de campo personalizado, ya podada a lo que se guarda. */
export interface CampoDelCrm {
  id: string;
  /** El `name` de GoHighLevel, tal cual. */
  nombre: string;
  /** La carpeta a la que pertenece. */
  carpetaId: string;
  /** El `dataType`: `LARGE_TEXT`, `RADIO`, `SINGLE_OPTIONS`, `TEXT`, `NUMERICAL`… */
  tipo: string;
  /** El `position` dentro de su carpeta. Llega fraccionario: se midió `12.5`. */
  posicion: number;
  /**
   * El `fieldKey` (`contact.algo`): la identidad del campo entre subcuentas, que no cambia al renombrarlo (la `105`).
   * `null` si no vino: medido el 2026-10-26, lo traen los 207 campos de la subcuenta de ARIA.
   */
  clave: string | null;
}

/**
 * El catálogo de campos personalizados de la subcuenta. **Una llamada.**
 *
 * `null` = no se pudo leer. Como `etiquetasDeLaSubcuenta`, y por el mismo motivo: esto puede
 * necesitar un alcance del token que la búsqueda de contactos no necesita, y convertir un permiso
 * que falta en «la sincronización falló» mandaría a revisar el lugar equivocado.
 *
 * ── LO QUE SE DESCARTA, Y POR QUÉ NO ES UN FILTRO DE NEGOCIO ────────────────
 *
 * Las entradas con `documentType` distinto de `'field'` — las carpetas se devuelven mezcladas con
 * los campos en algunas respuestas. Y las que no traen `parentId`: medido, **0 de 170** están en
 * ese caso, así que un campo sin carpeta sería una forma nueva y guardarlo obligaría a inventar a
 * qué carpeta pertenece. Cuál carpeta se MUESTRA no se decide acá: eso vive en la base.
 */
export async function camposPersonalizados(
  acceso: {
    token: string;
    locationId: string;
  },
  /** Cuánto esperar a GoHighLevel. Sin ella, la de siempre (`ESPERA_EXTERNA_MS`). */
  espera?: number,
): Promise<CampoDelCrm[] | null> {
  const r = await pedirExterno<{ customFields?: unknown }>(
    `${BASE}/locations/${encodeURIComponent(acceso.locationId)}/customFields`,
    { cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS), ...(espera === undefined ? {} : { espera }) },
  );
  if (r.tipo !== 'datos') return null;
  if (!Array.isArray(r.datos?.customFields)) return null;

  return (r.datos.customFields as Record<string, unknown>[])
    .filter(
      (f) =>
        typeof f?.id === 'string' &&
        f.id !== '' &&
        typeof f.name === 'string' &&
        f.name.trim() !== '' &&
        typeof f.parentId === 'string' &&
        f.parentId !== '' &&
        // Solo campos. Una carpeta que se colara acá entraría al catálogo como si fuera un dato
        // del contacto, con un nombre que parece una etiqueta y un valor que nunca llega.
        (f.documentType === undefined || f.documentType === 'field'),
    )
    .map((f) => ({
      id: f.id as string,
      nombre: (f.name as string).trim(),
      carpetaId: f.parentId as string,
      tipo: typeof f.dataType === 'string' && f.dataType !== '' ? f.dataType : 'DESCONOCIDO',
      posicion: typeof f.position === 'number' && Number.isFinite(f.position) ? f.position : 0,
      clave: typeof f.fieldKey === 'string' && f.fieldKey.trim() !== '' ? f.fieldKey.trim() : null,
    }));
}

/**
 * El nombre de UNA carpeta. `null` = no se pudo leer.
 *
 * Se llama una vez por carpeta desconocida — ver el bloque de arriba: GoHighLevel no las lista.
 *
 * El `null` se guarda tal cual y no se reemplaza por el identificador: una carpeta sin nombre sigue
 * funcionando entera —el filtro es por id— y poner `sVdAfUBdIWUzYedio9NZ` de reserva lo dibujaría
 * como si fuera un título que alguien eligió.
 */
export async function nombreDeCarpeta(
  acceso: { token: string; locationId: string },
  carpetaId: string,
): Promise<string | null> {
  const r = await pedirExterno<{ customField?: { name?: unknown } }>(
    `${BASE}/locations/${encodeURIComponent(acceso.locationId)}/customFields/${encodeURIComponent(carpetaId)}`,
    { cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS) },
  );
  if (r.tipo !== 'datos') return null;
  const n = r.datos?.customField?.name;
  return typeof n === 'string' && n.trim() !== '' ? n.trim() : null;
}

// ═══════════════════════════════════════════════════════════════════════════════
// LA ESCRITURA DE UN CAMPO DEL CONTACTO (el relleno del cuadrante, 2026-10-29)
// ═══════════════════════════════════════════════════════════════════════════════

/** Lo que se puede escribir en el campo del cuadrante: una de las cuatro opciones del RADIO, o `''` para deshacer. */
export type ValorDelCuadranteEnElCrm = 'Prioriza' | 'Valida' | 'Financia' | 'Descarta' | '';

/** Las opciones del RADIO «Cuadrante de Clasificacion» tal como las escribe el CRM (medido el 2026-10-26), y el vacío. */
export const VALORES_DEL_CUADRANTE_EN_EL_CRM: readonly ValorDelCuadranteEnElCrm[] = ['Prioriza', 'Valida', 'Financia', 'Descarta', ''];

/**
 * Escribe VARIOS campos personalizados de un contacto: las respuestas del onboarding de una empresa (tanda F del nivel 2,
 * 2026-12-17). `PUT /contacts/{id}` con `customFields` y NADA más: en un PUT de contacto `tags` reemplaza la lista
 * entera (ver abajo), así que el cuerpo se arma acá con esa sola clave. Las etiquetas se suman aparte, con
 * `ponerEtiquetas` (que es un POST que agrega).
 *
 * El valor va en la forma del tipo del campo (lo decide `lib/onboarding/respuestas.ts`): número, lista o texto. Como en
 * el de abajo, un 200 dice que GHL aceptó la petición, no que cada campo quedó: lo confirma la relectura del contacto.
 */
export async function escribirCamposDelContacto(
  acceso: { token: string },
  ghlContactId: string,
  campos: readonly { id: string; valor: string | number | string[] }[],
): Promise<ResultadoDeGhl<{ escritos: number }>> {
  if (typeof ghlContactId !== 'string' || ghlContactId.trim() === '') throw new Error('escribirCamposDelContacto: falta el contacto');
  if (campos.length === 0) return { tipo: 'datos', datos: { escritos: 0 } };
  if (campos.some((c) => typeof c.id !== 'string' || c.id.trim() === '')) throw new Error('escribirCamposDelContacto: un campo sin id');
  const r = await pedirExterno<unknown>(`${BASE}/contacts/${encodeURIComponent(ghlContactId)}`, {
    metodo: 'PUT',
    cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS),
    cuerpo: { customFields: campos.map((c) => ({ id: c.id, field_value: c.valor })) },
  });
  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };
  return { tipo: 'datos', datos: { escritos: campos.length } };
}

/**
 * Escribe UN campo personalizado de un contacto: el del cuadrante del ICP. `PUT /contacts/{id}`.
 *
 * ── SÓLO `customFields`, NUNCA `tags` ───────────────────────────────────────
 *
 * En un PUT de contacto, `tags` REEMPLAZA la lista entera: un cuerpo con las etiquetas que creíamos que tenía le borraría
 * al contacto las que el CRM sumó después (su zona, su resultado, la que pausa al agente), y nadie lo notaría. Por eso el
 * cuerpo se arma acá, con una sola clave, y no recibe nada de quien llama más que el id del campo y el valor.
 *
 * ── SÓLO LAS CUATRO PALABRAS, O EL VACÍO ────────────────────────────────────
 *
 * Es un RADIO del CRM: un texto que no es una de sus opciones se aceptaría o no según el proveedor, y si se aceptara la
 * sincronización lo leería como `null` (`cuadranteDeUnValor`). Se rechaza antes de llamar. `''` vacía el campo: es el
 * deshacer del relleno (`scripts/clasificar-calificados-viejos.mjs --deshacer`).
 *
 * ── UN 200 NO GARANTIZA LA ESCRITURA ────────────────────────────────────────
 *
 * Como `ponerEtiquetas`: devolver éxito significa «el CRM aceptó la petición», nunca «el campo quedó con ese valor». Un
 * id de campo de otra subcuenta, o una opción que el RADIO no tiene, pueden contestar 200 sin escribir nada. La
 * comprobación real es la relectura (`refrescarUnContacto`), y por eso el relleno relee cada contacto después del PUT.
 *
 * Es la tercera escritura de contactos al CRM (después de poner y quitar etiquetas) y la usa SÓLO el relleno del
 * cuadrante. La otra escritura de campos es la del onboarding de cada empresa (`escribirCamposDelContacto`, arriba).
 */
export async function escribirCampoDelContacto(
  acceso: { token: string },
  ghlContactId: string,
  campoId: string,
  valor: ValorDelCuadranteEnElCrm,
): Promise<ResultadoDeGhl<{ escrito: ValorDelCuadranteEnElCrm }>> {
  if (!(VALORES_DEL_CUADRANTE_EN_EL_CRM as readonly unknown[]).includes(valor)) {
    throw new Error(`escribirCampoDelContacto: «${String(valor)}» no es una opción del cuadrante`);
  }
  if (typeof ghlContactId !== 'string' || ghlContactId.trim() === '') throw new Error('escribirCampoDelContacto: falta el contacto');
  if (typeof campoId !== 'string' || campoId.trim() === '') throw new Error('escribirCampoDelContacto: falta el campo');

  const r = await pedirExterno<unknown>(`${BASE}/contacts/${encodeURIComponent(ghlContactId)}`, {
    metodo: 'PUT',
    cabeceras: cabeceras(acceso.token, VERSION_CONTACTOS),
    cuerpo: { customFields: [{ id: campoId, field_value: valor }] },
  });
  if (r.tipo !== 'datos') return { tipo: 'fallo', fallo: traducirFallo(r) };
  return { tipo: 'datos', datos: { escrito: valor } };
}
