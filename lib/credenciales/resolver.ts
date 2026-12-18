// ADR-0604 — Sin credencial, la organización no opera y lo dice.
// ADR-0606 — Un estado ausente y uno vencido no se muestran igual.
//
// `resolverCredenciales(` — la función única, y los cuatro estados.
//
// ═══════════════════════════════════════════════════════════════════════════════
// EL DEFECTO QUE ESTE ARCHIVO EXISTE PARA IMPEDIR, Y YA SE PAGÓ
//
// El `07` § 1 lo cuenta entero. La regla era *"una organización sin credencial no opera y lo
// dice"*. El código decía:
//
//     crmToken: () => credencialesActivas()?.token ?? entorno("CRM_TOKEN")
//
// *"Ese `??` convertía **'esta organización no tiene token'** en **'usá el de la principal'**, para
// todas. La regla estaba escrita, documentada y con pruebas; **dos caracteres al final de una
// línea la desactivaban.**"*
//
// Y el `05` § 2 cuenta el resultado: la organización nueva **escribía en la cuenta externa de otra
// empresa**. *"Nada falló — el token era válido, la API respondía 200."*
//
// El `08` § 9 lo repite con más peso: *"la regla que ya valía y acá vale doble: nunca un valor por
// defecto que use la credencial de otra organización."*
//
// ── LA DECISIÓN QUE TOMÉ: NO HAY RESPALDO, NI SIQUIERA EXPLÍCITO ─────────────
//
// El `06` § 6 describe un respaldo *"explícito, nombrado y acotado"* a las variables de entorno de
// la organización principal, y lo presenta como condicional: *"es habitual que la organización
// principal… tenga sus credenciales en variables de entorno desde antes"*.
//
// **Acá no hay ninguna de esas variables**, `EJECUCION` no lo menciona en ningún lado, y nadie lo
// pidió. Implementar el mecanismo que `ADR-0604` existe para vigilar, "por si acaso", es agregar
// exactamente el camino que ya costó una fuga entre clientes. Si algún día hace falta, se agrega
// con su nombre y con su prueba — que es lo que el `06` § 6 quiere decir con *"explícito"*.
//
// Por eso `origen` es siempre `'organizacion'`: el tipo tiene un solo valor a propósito, y el día
// que aparezca un segundo va a ser un cambio que alguien revisa.
// ═══════════════════════════════════════════════════════════════════════════════

import { descifrar } from './cifrado.ts';
import type { Trx } from '../datos/capa.ts';

// ═══════════════════════════════════════════════════════════════════════════════
// EL NIVEL 3 · DE QUIÉN ES CADA CREDENCIAL
//
// Cada cliente de una empresa (`identidad.cuentas`) puede tener su propia subcuenta del CRM y su propia cuenta de
// Meta. El cliente POR OMISIÓN usa las de la empresa —`organizaciones_credenciales`, que es donde las carga Ajustes ›
// Credenciales—; los demás, las suyas —`cuentas_credenciales`, más la subcuenta en `cuentas.crm_cuenta_id`, que
// vincula la plataforma—.
//
// El cliente es OBLIGATORIO en cada resolvedor de algo del CRM o de Meta, y no hay una caída silenciosa a la
// empresa: con el token de la empresa, el contacto de otro cliente no existe en su subcuenta, y un enlace de reservas
// con el dominio de la empresa le llegaría al lead de otro negocio. Sin fila o sin token, el cliente «falta», con
// el mismo motivo que una empresa sin cargar. `'la_de_la_empresa'` lo dice quien de verdad quiere la de la empresa
// (el cron, en las tareas de la empresa; quiénes, lo lista la 277). La llave de IA, tl;dv y los pagos son de la empresa.
// ═══════════════════════════════════════════════════════════════════════════════

/** De qué cliente es la credencial que se pide. */
export type ClienteDeLaCredencial = { id: string; esPorOmision: boolean } | 'la_de_la_empresa';

/** `true` = se lee la de la empresa (el cliente por omisión, o quien la pide a propósito). */
function esDeLaEmpresa(cliente: ClienteDeLaCredencial): cliente is 'la_de_la_empresa' | { id: string; esPorOmision: true } {
  return cliente === 'la_de_la_empresa' || cliente.esPorOmision;
}

/** Las credenciales de un cliente que no es el por omisión, con su subcuenta. Siempre por (organización, cliente). */
async function credencialesDelCliente(db: Trx, orgId: string, cuentaId: string) {
  return db
    .selectFrom('cuentas as c')
    .leftJoin('cuentas_credenciales as cc', (j) => j.onRef('cc.cuenta_id', '=', 'c.id').onRef('cc.org_id', '=', 'c.org_id'))
    .select([
      'c.crm_cuenta_id',
      'cc.crm_token_cifrado',
      'cc.crm_estado',
      'cc.crm_calendario_id',
      'cc.crm_dominio_reservas',
      'cc.crm_agente_usuario_id',
      'cc.meta_token_cifrado',
      'cc.meta_cuenta_id',
    ])
    .where('c.org_id', '=', orgId)
    .where('c.id', '=', cuentaId)
    .executeTakeFirst();
}
import { auditar } from '../autenticacion/auditoria.ts';

/**
 * Los cuatro estados del `08` § 9, con su texto de interfaz **literal**.
 *
 * *"Cuatro estados, no dos. La distinción entre `ausente` ('nunca se cargó') y `vencida` ('se cargó
 * y dejó de servir') y `revocada` ('el cliente cortó el acceso desde su panel') es exactamente la
 * clase de distinción que un buen diseño de datos exige en todas partes: **un valor significa una
 * sola cosa**."*
 */
export const ESTADOS_DE_CREDENCIAL = {
  ausente: 'Falta conectar esta integración',
  activa: null,
  vencida: 'La conexión venció. Hay que volver a autorizarla',
  revocada: 'El acceso fue revocado desde el panel del servicio',
} as const;

export type EstadoCredencial = keyof typeof ESTADOS_DE_CREDENCIAL;

/**
 * Un quinto estado que la especificación NO tiene, y que hace falta.
 *
 * El `05` § 7 nombra la acción de auditoría `credencial_ilegible` —*"en la función que descifra
 * credenciales"*— pero el `check` de la columna solo admite cuatro valores y el JSON del `06` § 7
 * no tiene rama para *"hay algo cargado y no lo puedo descifrar"*.
 *
 * Ese caso existe y es frecuente: pasa cada vez que se restaura una copia de la base en otro
 * entorno, donde la clave maestra es otra. No se persiste —la columna no lo admite— pero **sí se
 * informa**, porque el texto que corresponde no es ninguno de los cuatro: no es que falte conectar
 * ni que haya vencido, es que el servidor no puede leer lo que tiene guardado.
 */
export const ILEGIBLE = 'ilegible' as const;
export const TEXTO_ILEGIBLE =
  'La credencial está cargada pero el servidor no puede leerla. Hay que volver a cargarla.';

/** Lo que se muestra de una credencial. **Nunca el valor.** */
export interface CredencialVisible {
  cargado: boolean;
  estado: EstadoCredencial | typeof ILEGIBLE;
  /** El texto de interfaz, o `null` cuando está activa y no hay nada que decir. */
  texto: string | null;
  /** Los últimos cuatro caracteres, o `null`. Ver `enmascarar()`. */
  vistaPrevia: string | null;
  /** Siempre `'organizacion'`. Ver el encabezado. */
  origen: 'organizacion';
}

/**
 * Enmascara un valor para mostrarlo. **Se calcula en el SERVIDOR.**
 *
 * Que se calcule acá y no en el navegador es la diferencia entre un enmascarado y un adorno: si el
 * valor completo viajara para enmascararlo del otro lado, el secreto ya salió y el asterisco es
 * decoración sobre un dato que está en las herramientas de desarrollo.
 *
 * Un valor corto no se enmascara parcialmente: se enmascara **entero**. Mostrar dos de cuatro
 * caracteres de un secreto corto es mostrar medio secreto.
 */
export function enmascarar(valor: string): string {
  if (valor.length < 8) return '••••';
  return '••••' + valor.slice(-4);
}

/**
 * Lo que devuelve la función única.
 *
 * ── POR QUÉ TRES CREDENCIALES Y NO UNA ──────────────────────────────────────
 *
 * Hasta la Etapa 11 esto devolvía solo `crm`, y las otras dos columnas de la tabla
 * —`ia_clave_cifrada`, `pagos_clave_cifrada`— existían desde la migración 006 sin que nada
 * las leyera. Que existieran sin leerse tenía una consecuencia concreta: **no había forma de
 * cargar la llave de IA de una organización**, así que la pantalla `icp` respondía
 * `sin_llave_de_ia` para siempre y el único arreglo aparente era una variable de entorno
 * global — que es exactamente la fuga que el encabezado de este archivo describe.
 *
 * Cada una tiene su propio estado. Tener uno solo haría que "no cargó GHL" y "no cargó la
 * llave de IA" fueran el mismo hecho, y son dos: una organización puede operar el pipeline
 * sin generar documentos, y al revés.
 *
 * ── Y LOS IDENTIFICADORES PÚBLICOS VAN COMPLETOS, NO ENMASCARADOS ───────────
 *
 * `crm_cuenta_id` y `pagos_comercio_id` **no son secretos**: son el
 * identificador de esta organización en una cuenta ajena. Enmascararlos daría la impresión
 * contraria —que son lo que protege algo— y volvería imposible la única cosa que hace falta
 * hacer con ellos: mirarlos para comprobar que apuntan a la subcuenta correcta.
 */
export interface Credenciales {
  orgId: string;
  activa: boolean;
  /** El token de GoHighLevel. La integración del pipeline. */
  crm: CredencialVisible;
  /** La llave de la API de Anthropic **de esta organización**. Ver el encabezado. */
  ia: CredencialVisible;
  /** La clave de la pasarela de pagos. */
  pagos: CredencialVisible;
  /**
   * La llave de tl;dv de los Analizadores (`057`). Como la de IA: su estado y una vista previa,
   * nunca el valor.
   */
  tldv: CredencialVisible;
  /** El secreto del webhook de Fathom de la empresa (`143`): su estado y una vista previa, nunca el valor. */
  fathom: CredencialVisible;
  /** El sufijo del título de sus llamadas de venta (`143`). No es secreto. `null` = «ARIA». */
  fathomSufijo: string | null;
  /**
   * El token de Meta de Creative (`064`): el de un usuario del sistema del Business Manager, sólo
   * lectura. Como la de IA: su estado y una vista previa, nunca el valor.
   */
  meta: CredencialVisible;
  /** La cuenta publicitaria de Meta (`act_…`). NO es secreto: va completa, como `crmCuentaId`. */
  metaCuentaId: string | null;
  /** La subcuenta de GoHighLevel. NO es secreto: va completo. */
  crmCuentaId: string | null;
  /**
   * El calendario de agendamiento. **No es un secreto y no es un filtro**: ver la migración 016.
   *
   * Va en la misma clase que `crmCuentaId` —identificador de una cuenta ajena, viaja completo— y no
   * en la de los tokens.
   */
  crmCalendarioId: string | null;
  /** El dominio propio del widget de reservas. `null` usa el de GoHighLevel. */
  crmDominioReservas: string | null;
  /**
   * El usuario con el que el agente de IA manda mensajes en el CRM. **Sin esto no se audita.**
   *
   * No es un secreto —es el identificador de un usuario de una cuenta ajena, como `crmCuentaId`— y
   * va y viene completo: quien lo carga necesita poder VERLO para comprobar que puso el correcto.
   */
  crmAgenteUsuarioId: string | null;
  /** El comercio de la pasarela. NO es secreto: va completo. */
  pagosComercioId: string | null;
  /**
   * ¿Hay secreto del aviso configurado? **Un booleano, nunca el valor ni el hash.**
   *
   * ── POR QUÉ NI SIQUIERA EL HASH ─────────────────────────────────────
   *
   * El hash no sirve para autenticarse —la ruta compara el hash de lo que le presentan— así que
   * mandarlo parecería inocuo. No lo es: es sha256 sin sal de un valor que nosotros generamos, y
   * publicarlo en una respuesta de la aplicación lo convierte en algo que se puede atacar sin límite
   * de intentos y fuera de nuestros registros. Un booleano responde la única pregunta que la pantalla
   * necesita: «¿hay que generarlo o ya está?».
   *
   * El valor completo se muestra **una sola vez**, en la respuesta del `POST` que lo genera.
   */
  avisoSecretoConfigurado: boolean;
  /** Cuándo se tocó por última vez esta configuración. `null` = nunca hubo fila. */
  actualizadoEl: Date | null;
}

/**
 * La función ÚNICA por la que se resuelven las credenciales de una organización.
 *
 * El `06` § 5 da tres razones para que sea una sola, y la tercera es la que importa acá: con un
 * solo lugar, el respaldo implícito tiene un solo lugar donde poder aparecer — y por lo tanto un
 * solo lugar donde vigilarlo.
 *
 * **El caso más frecuente del sistema es el que el pseudocódigo del `06` § 5 no cubre:** una
 * organización recién creada **no tiene fila** en `organizaciones_credenciales`, porque el `05` § 2
 * dice que junto con la organización no se crea *"nada más"*. El pseudocódigo desreferencia
 * `fila.crm_token_cifrado` sin rama para eso. Acá la ausencia de fila es `ausente`, que es
 * exactamente lo que significa.
 */
export async function resolverCredenciales(db: Trx, orgId: string): Promise<Credenciales> {
  const org = await db
    .selectFrom('organizaciones')
    .select(['id', 'activa'])
    .where('id', '=', orgId)
    .executeTakeFirstOrThrow();

  const fila = await db
    .selectFrom('organizaciones_credenciales')
    .select([
      'crm_token_cifrado',
      'crm_estado',
      'ia_clave_cifrada',
      'pagos_clave_cifrada',
      'tldv_clave_cifrada',
      'fathom_secreto_cifrado',
      'fathom_sufijo',
      'meta_token_cifrado',
      'meta_cuenta_id',
      'crm_cuenta_id',
      'crm_calendario_id',
      'crm_dominio_reservas',
      'crm_agente_usuario_id',
      'aviso_secreto_hash',
      'pagos_comercio_id',
      'actualizado_el',
    ])
    .where('org_id', '=', orgId)
    .executeTakeFirst();

  const crm = verCredencial(fila?.crm_token_cifrado ?? null, fila?.crm_estado ?? 'ausente');

  // La llave de IA y la de pagos NO tienen columna de estado propia, y eso NO se resuelve
  // reusando `crm_estado`: diría "vencida" de una llave de Anthropic porque venció el token de
  // GoHighLevel. Se derivan de la presencia, que es lo único que la tabla sabe de ellas.
  //
  // Las dos siguen distinguiendo `ausente` de `ilegible`, que es la distinción que importa: una
  // llave que está cargada y no se puede descifrar necesita que alguien la vuelva a cargar, y
  // decirle "falta conectar" manda a reconectar algo que ya está conectado.
  const ia = verCredencial(fila?.ia_clave_cifrada ?? null, 'activa');
  const pagos = verCredencial(fila?.pagos_clave_cifrada ?? null, 'activa');
  // La de tl;dv es de la misma clase: sin columna de estado propio, se deriva de la presencia.
  const tldv = verCredencial(fila?.tldv_clave_cifrada ?? null, 'activa');
  // Y el secreto del webhook de Fathom de la empresa (`143`), también sin columna de estado.
  const fathom = verCredencial(fila?.fathom_secreto_cifrado ?? null, 'activa');
  // Y la de Meta (`064`), también sin columna de estado: se deriva de la presencia.
  const meta = verCredencial(fila?.meta_token_cifrado ?? null, 'activa');

  // ADR-0809 · Se EMITE `credencial_ilegible`, en la función única que descifra.
  //
  // El `10` § 1 lo pone en su tabla: *"`credencial_ilegible` → en la función única que descifra
  // credenciales"*. Es la señal 2, de cadencia **diaria**: no interrumpe, se consulta.
  //
  // Va en la MISMA transacción que la lectura. Si fuera aparte, existiría el caso "la credencial no
  // se pudo leer y nadie lo registró", que es el cero indistinguible de "nadie cableó el punto de
  // emisión" que `ADR-0809` existe para impedir.
  //
  // Y cubre las TRES, no solo el CRM. Una llave de IA ilegible tiene la misma causa —la clave
  // maestra cambió— y el mismo síntoma para quien la sufre: la pantalla dice que no puede
  // generar y nadie sabe por qué. Emitir solo por una de las tres dejaría dos tercios de la
  // señal sin cablear, que es el cero indistinguible que `ADR-0809` existe para impedir.
  if (crm.estado === ILEGIBLE || ia.estado === ILEGIBLE || pagos.estado === ILEGIBLE || tldv.estado === ILEGIBLE || meta.estado === ILEGIBLE || fathom.estado === ILEGIBLE) {
    await auditar(db, { accion: 'credencial_ilegible', orgId: org.id });
  }

  return {
    orgId: org.id,
    activa: org.activa,
    crm,
    ia,
    pagos,
    tldv,
    meta,
    fathom,
    fathomSufijo: fila?.fathom_sufijo ?? null,
    metaCuentaId: fila?.meta_cuenta_id ?? null,
    crmCuentaId: fila?.crm_cuenta_id ?? null,
    crmCalendarioId: fila?.crm_calendario_id ?? null,
    crmDominioReservas: fila?.crm_dominio_reservas ?? null,
    crmAgenteUsuarioId: fila?.crm_agente_usuario_id ?? null,
    // Un booleano y NO el hash. Ver el campo.
    avisoSecretoConfigurado: (fila?.aviso_secreto_hash ?? null) !== null,
    pagosComercioId: fila?.pagos_comercio_id ?? null,
    actualizadoEl: fila?.actualizado_el ?? null,
  };
}


/** Lo que se ve de la conexión de un cliente (el nivel 3). Como `Credenciales`: estados y vistas previas, nunca un valor. */
export interface CredencialesDelCliente {
  cuentaId: string;
  /** El cliente principal usa las de la empresa: su conexión se ve y se carga en Ajustes › Credenciales. */
  esPorOmision: boolean;
  crm: CredencialVisible;
  meta: CredencialVisible;
  metaCuentaId: string | null;
  /** La subcuenta del CRM. La vincula la plataforma; acá sólo se muestra. */
  crmCuentaId: string | null;
  crmCalendarioId: string | null;
  crmDominioReservas: string | null;
  crmAgenteUsuarioId: string | null;
  /** Un booleano, nunca el hash: ver `Credenciales.avisoSecretoConfigurado`. */
  avisoSecretoConfigurado: boolean;
  actualizadoEl: Date | null;
}

/**
 * La conexión de UN cliente de la organización, o `null` si no es suyo. **Con la `Trx` de identidad.** Emite
 * `credencial_ilegible` igual que `resolverCredenciales`, en la misma transacción que la lectura (`ADR-0809`).
 */
export async function resolverCredencialesDelCliente(
  db: Trx,
  orgId: string,
  cuentaId: string,
): Promise<CredencialesDelCliente | null> {
  const fila = await db
    .selectFrom('cuentas as c')
    .leftJoin('cuentas_credenciales as cc', (j) => j.onRef('cc.cuenta_id', '=', 'c.id').onRef('cc.org_id', '=', 'c.org_id'))
    .select([
      'c.id',
      'c.es_por_omision',
      'c.crm_cuenta_id',
      'cc.crm_token_cifrado',
      'cc.crm_estado',
      'cc.meta_token_cifrado',
      'cc.meta_cuenta_id',
      'cc.crm_calendario_id',
      'cc.crm_dominio_reservas',
      'cc.crm_agente_usuario_id',
      'cc.aviso_secreto_hash',
      'cc.actualizado_el',
    ])
    .where('c.org_id', '=', orgId)
    .where('c.id', '=', cuentaId)
    .executeTakeFirst();
  if (!fila) return null;

  const crm = verCredencial(fila.crm_token_cifrado ?? null, fila.crm_estado ?? 'ausente');
  const meta = verCredencial(fila.meta_token_cifrado ?? null, 'activa');
  if (crm.estado === ILEGIBLE || meta.estado === ILEGIBLE) await auditar(db, { accion: 'credencial_ilegible', orgId });

  return {
    cuentaId: fila.id,
    esPorOmision: fila.es_por_omision,
    crm,
    meta,
    metaCuentaId: fila.meta_cuenta_id ?? null,
    crmCuentaId: fila.crm_cuenta_id ?? null,
    crmCalendarioId: fila.crm_calendario_id ?? null,
    crmDominioReservas: fila.crm_dominio_reservas ?? null,
    crmAgenteUsuarioId: fila.crm_agente_usuario_id ?? null,
    avisoSecretoConfigurado: (fila.aviso_secreto_hash ?? null) !== null,
    actualizadoEl: fila.actualizado_el ?? null,
  };
}

/**
 * El estado visible de UNA credencial cifrada.
 *
 * Toma el blob y su estado por separado —y no la fila entera— porque desde la Etapa 11 hay
 * tres credenciales en la misma fila. Con la firma anterior, la llave de IA habría tenido que
 * pasar por acá disfrazada de `crm_token_cifrado`, y el nombre habría dejado de decir la
 * verdad justo en la función que decide qué se muestra de un secreto.
 */
function verCredencial(cifrado: string | null, estado: EstadoCredencial): CredencialVisible {
  // Sin fila y con fila vacía significan lo mismo hacia afuera —nunca se cargó— y las dos son
  // `ausente`. Lo que NO pueden significar es lo mismo que `vencida`: eso es la fila `ADR-0606`.
  if (!cifrado) {
    return {
      cargado: false,
      estado: 'ausente',
      texto: ESTADOS_DE_CREDENCIAL.ausente,
      vistaPrevia: null,
      origen: 'organizacion',
    };
  }

  let vistaPrevia: string | null;
  try {
    vistaPrevia = enmascarar(descifrar(cifrado));
  } catch {
    // Hay algo guardado y no se puede leer. **No es `ausente`**: decir "falta conectar" mandaría a
    // reconectar una integración que está conectada, y el problema real —la clave maestra— quedaría
    // sin diagnosticar. Ver `ILEGIBLE` arriba.
    return {
      cargado: true,
      estado: ILEGIBLE,
      texto: TEXTO_ILEGIBLE,
      vistaPrevia: null,
      origen: 'organizacion',
    };
  }

  return {
    cargado: true,
    estado,
    texto: ESTADOS_DE_CREDENCIAL[estado],
    vistaPrevia,
    origen: 'organizacion',
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// ETAPA 9 · LAS DOS COSAS QUE FUNDACIONES NECESITA DE ESTA TABLA
//
// La pantalla `icp` (ICP & Oferta) genera documentos con un modelo de lenguaje y guarda el estado
// en `public.aria_cc_foundations`, por organización. Para GENERAR necesita UN valor de
// `organizaciones_credenciales`:
//
//   · `ia_clave_cifrada` — la llave de la API de Anthropic **de esta organización**. La columna
//     existía desde la migración 006 y hasta la Etapa 9 nadie la leía.
//
// Hasta el 2026-09-07 necesitaba además `fundaciones_cliente_id` —el alumno del hub—, porque el
// estado vivía en la tabla de ARIA-brain. Ya no: ver `lib/fundaciones/almacen.ts`.
//
// ── POR QUÉ NO HAY RESPALDO AL ENTORNO, OTRA VEZ ─────────────────────────────
//
// La tentación acá es enorme y concreta: una sola `ANTHROPIC_API_KEY` en Vercel y listo. Sería
// exactamente el `??` del `07` § 1 con la peor consecuencia de esta etapa: **el consumo de tokens
// de todas las organizaciones facturado a una**, y sin que nada falle — la API responde 200 y el
// documento sale bien. Es el mismo defecto que ARIA-brain ya pagó y quitó en agosto de 2026 (ver
// `lib/accountKeys.ts` en ese repositorio: *"el fallback hacía que el consumo de cualquier cuenta
// lo pagara ARIA"*).
//
// Sin llave propia, la organización no genera y lo dice. `ADR-0604`, sin excepción.
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Por qué una organización no puede generar. Cada valor significa una sola cosa.
 *
 * Eran tres. `sin_alumno_vinculado` se fue el 2026-09-07 con el almacén del hub: el estado de
 * Fundaciones vive ahora en la base propia, por `org_id`, y **una organización no necesita existir en
 * ARIA-brain para trabajar**. Lo único que le hace falta para generar es su llave de IA.
 */
export type FaltaParaGenerar = 'sin_llave_de_ia' | 'llave_de_ia_ilegible';

/** Lo que hace falta para GENERAR: la llave, y la organización a la que se le carga el trabajo. */
export type AccesoAFundaciones =
  | { tipo: 'listo'; claveIa: string; orgId: string }
  | { tipo: 'falta'; que: FaltaParaGenerar };

/**
 * La llave de IA de esta organización, o **qué falta**, con el `org_id` que el almacén necesita.
 *
 * Es `resolverLlaveDeIa` con el identificador de la organización pegado, y nada más. Existe con
 * nombre propio porque ocho rutas la llaman y porque el tipo de retorno —`Acceso` en
 * `operaciones.ts`— lleva el `org_id` que el almacén usa como llave. Ese `org_id` sale del portero
 * (la sesión), nunca del navegador.
 *
 * **Leer no necesita la llave**, y por eso las rutas de estado no la llaman: una organización a la
 * que todavía no le cargaron la llave tiene que poder abrir la pantalla y ver lo que ya generó.
 */
export async function resolverAccesoAFundaciones(
  db: Trx,
  orgId: string,
): Promise<AccesoAFundaciones> {
  const llave = await resolverLlaveDeIa(db, orgId);
  if (llave.tipo === 'falta') return llave;
  return { tipo: 'listo', claveIa: llave.claveIa, orgId };
}

/** Lo que hace falta para pedirle algo al modelo SIN ser una herramienta de Fundaciones. */
export type FaltaLaLlave = 'sin_llave_de_ia' | 'llave_de_ia_ilegible';

export type LlaveDeIa =
  | { tipo: 'listo'; claveIa: string }
  | { tipo: 'falta'; que: FaltaLaLlave };

/**
 * La llave de IA de la organización, y nada más.
 *
 * Es la base de `resolverAccesoAFundaciones` (que le agrega el `org_id`) y la que usan el Espía de
 * Anuncios y el auditor directamente. Hasta el 2026-09-07 había un motivo para no reusar la de
 * Fundaciones: exigía además el vínculo con el alumno del hub, y una organización sin ese vínculo
 * salía como `sin_alumno_vinculado` en pantallas que no tenían nada que ver con el hub. Ese error se
 * pagó dos veces —el scraper hasta la migración 006, y un cliente real en ICP & Oferta— y ya no
 * puede volver: la falta no existe más.
 */
export async function resolverLlaveDeIa(db: Trx, orgId: string): Promise<LlaveDeIa> {
  const fila = await db
    .selectFrom('organizaciones_credenciales')
    .select(['ia_clave_cifrada'])
    .where('org_id', '=', orgId)
    .executeTakeFirst();

  if (!fila || !fila.ia_clave_cifrada) return { tipo: 'falta', que: 'sin_llave_de_ia' };

  try {
    return { tipo: 'listo', claveIa: descifrar(fila.ia_clave_cifrada) };
  } catch {
    // ADR-0809 · mismo punto de emisión que las otras dos, y en la misma transacción: un descifrado
    // que falla y no queda registrado es el cero indistinguible de «nadie cableó la señal».
    await auditar(db, { accion: 'credencial_ilegible', orgId });
    return { tipo: 'falta', que: 'llave_de_ia_ilegible' };
  }
}

/**
 * Lo que le falta a una empresa para poder auditar. **Cuatro, y ninguno es un error.**
 *
 * Las cuatro faltas se distinguen porque llevan a cuatro acciones distintas: cargar la llave,
 * revisar la clave maestra del servidor, escribir el identificador del agente en el CRM, y encender
 * el interruptor. Colapsarlas en «no se puede auditar» manda a las cuatro personas al lugar
 * equivocado — es la misma lección que el comentario de `FaltaParaGenerar` de más arriba.
 */
export type FaltaParaAuditar =
  | 'auditor_apagado'
  | 'sin_llave_de_ia'
  | 'llave_de_ia_ilegible'
  | 'sin_id_del_agente';

export type AccesoAlAuditor =
  | { tipo: 'listo'; claveIa: string; idDelAgente: string }
  | { tipo: 'falta'; que: FaltaParaAuditar };

export const TEXTO_DE_FALTA_AUDITOR: Readonly<Record<FaltaParaAuditar, string>> = {
  auditor_apagado: 'El auditor de IA está apagado para esta empresa.',
  sin_llave_de_ia:
    'Esta empresa no tiene su llave de IA cargada. Se carga en Integraciones, y sin ella no se puede ' +
    'auditar.',
  llave_de_ia_ilegible:
    'La llave de IA está cargada pero el servidor no puede leerla. Hay que volver a cargarla.',
  sin_id_del_agente:
    'Falta el identificador del agente de IA en el CRM. Sin él no se puede saber qué líneas de la ' +
    'conversación escribió el agente, así que no se audita.',
};

/**
 * La llave de IA, el identificador del agente y el interruptor. O **qué falta**.
 *
 * ── EL ORDEN DE LAS COMPROBACIONES ES EL DEL PORTÓN 0 ──────────────────────
 *
 * El interruptor primero, y por el mismo motivo que en `lib/auditor/portones.ts`: es el único de los
 * cuatro que alguien apretó a propósito. Con el orden al revés, una empresa apagada Y sin llave
 * saldría reportada como «sin llave», y quien la apagó iría a arreglar algo que no está roto.
 *
 * Y **corta antes de descifrar**: descifrar una llave que no se va a usar es trabajo criptográfico
 * por cada empresa apagada en cada corrida del cron.
 */
export async function resolverAccesoAlAuditor(db: Trx, orgId: string, cliente: ClienteDeLaCredencial): Promise<AccesoAlAuditor> {
  const deLaEmpresa = await db
    .selectFrom('organizaciones_credenciales')
    .select(['auditor_activo', 'ia_clave_cifrada', 'crm_agente_usuario_id'])
    .where('org_id', '=', orgId)
    .executeTakeFirst();
  /* El agente del CRM es de la subcuenta (el nivel 3): el de otro cliente sale de SUS credenciales. La llave de IA y
     el interruptor siguen siendo de la empresa. */
  const fila = deLaEmpresa && !esDeLaEmpresa(cliente)
    ? { ...deLaEmpresa, crm_agente_usuario_id: (await credencialesDelCliente(db, orgId, cliente.id))?.crm_agente_usuario_id ?? null }
    : deLaEmpresa;

  /* Sin fila de credenciales, la falta que corresponde es la de la llave y no «apagado»: el
     interruptor nace ENCENDIDO (`default true`), así que una empresa sin fila no tiene el auditor
     apagado — tiene todo por cargar. Decir «apagado» mandaría a buscar un interruptor que nadie tocó. */
  if (!fila) return { tipo: 'falta', que: 'sin_llave_de_ia' };
  if (fila.auditor_activo === false) return { tipo: 'falta', que: 'auditor_apagado' };
  if (!fila.ia_clave_cifrada) return { tipo: 'falta', que: 'sin_llave_de_ia' };

  const idDelAgente = (fila.crm_agente_usuario_id ?? '').trim();
  /* Se comprueba ANTES de descifrar. Es el orden barato, y además el que evita el caso peor: con el
     identificador vacío, el atribuidor no encontraría ni una línea del agente y cada conversación se
     auditaría para producir un «no auditable» — gasto puro con apariencia de funcionar. */
  if (idDelAgente === '') return { tipo: 'falta', que: 'sin_id_del_agente' };

  let claveIa: string;
  try {
    claveIa = descifrar(fila.ia_clave_cifrada);
  } catch {
    // `ADR-0809` · el mismo punto de emisión y la misma transacción que los otros dos resolvedores:
    // un descifrado que falla y no queda registrado es el cero indistinguible de «nadie cableó la señal».
    await auditar(db, { accion: 'credencial_ilegible', orgId });
    return { tipo: 'falta', que: 'llave_de_ia_ilegible' };
  }

  return { tipo: 'listo', claveIa, idDelAgente };
}

/**
 * Si el auditor puede auditar a la EMPRESA entera (el nivel 3): el de cada cliente activo, y vale el PEOR —el primer
 * cliente al que le falta algo, con su falta—. Cada cliente se audita con el agente de SU subcuenta: con el del
 * principal solo, la pantalla decía «no audita» con otro cliente auditándose, o «audita» con uno sin auditar.
 * Sin clientes a la vista, el de la empresa.
 */
export async function resolverAccesoAlAuditorDeLaEmpresa(db: Trx, orgId: string): Promise<AccesoAlAuditor> {
  const clientes = await db
    .selectFrom('cuentas')
    .select(['id', 'es_por_omision'])
    .where('org_id', '=', orgId)
    .where('estado', '=', 'activa')
    .orderBy('es_por_omision', 'desc')
    .orderBy('id')
    .execute();
  if (clientes.length === 0) return resolverAccesoAlAuditor(db, orgId, 'la_de_la_empresa');
  let primero: AccesoAlAuditor | null = null;
  for (const c of clientes) {
    const acceso = await resolverAccesoAlAuditor(db, orgId, { id: c.id, esPorOmision: c.es_por_omision });
    if (acceso.tipo === 'falta') return acceso;
    primero ??= acceso;
  }
  return primero!;
}

/**
 * Lo que le falta a una empresa para que los Analizadores DESCUBRAN reuniones en tl;dv.
 *
 * Analizar una transcripción pegada a mano no pasa por acá: eso pide solo la llave de IA, y para eso
 * está `resolverLlaveDeIa`. Esto es para el cron y el botón Sincronizar, que necesitan las dos.
 */
export type FaltaParaDescubrir =
  | 'sin_llave_de_tldv'
  | 'llave_de_tldv_ilegible'
  | 'sin_llave_de_ia'
  | 'llave_de_ia_ilegible';

export type AccesoAlAnalizador =
  | { tipo: 'listo'; claveIa: string; claveTldv: string }
  | { tipo: 'falta'; que: FaltaParaDescubrir };

export const TEXTO_DE_FALTA_ANALIZADOR: Readonly<Record<FaltaParaDescubrir, string>> = {
  sin_llave_de_tldv:
    'Esta empresa no tiene su llave de tl;dv cargada. Se carga en Ajustes › Credenciales; sin ella no se ' +
    'descubren reuniones, pero una transcripción pegada a mano se analiza igual.',
  llave_de_tldv_ilegible:
    'La llave de tl;dv está cargada pero el servidor no puede leerla. Hay que volver a cargarla.',
  sin_llave_de_ia:
    'Esta empresa no tiene su llave de IA cargada. Se carga en Ajustes › Credenciales, y sin ella no se ' +
    'puede clasificar ni analizar.',
  llave_de_ia_ilegible:
    'La llave de IA está cargada pero el servidor no puede leerla. Hay que volver a cargarla.',
};

/**
 * Las dos llaves del descubrimiento, o **qué falta**.
 *
 * ── tl;dv PRIMERO, Y NO ES UN DETALLE ────────────────────────────────────────
 *
 * Sin llave de tl;dv una empresa simplemente no usa el descubrimiento —es el caso de casi todas—, y
 * el cron la saltea sin decir nada. Con la llave de tl;dv y sin la de IA, en cambio, alguien quiso
 * usarlo y no puede: ése sí es un aviso. Con el orden al revés, las empresas que nunca cargaron tl;dv
 * saldrían todas reportadas como «sin llave de IA», y el aviso que importa se perdería entre ellas.
 *
 * Y las dos presencias se miran ANTES de descifrar ninguna: descifrar una llave que no se va a usar
 * es trabajo criptográfico por cada empresa en cada corrida.
 */
export async function resolverAccesoAlAnalizador(db: Trx, orgId: string): Promise<AccesoAlAnalizador> {
  const fila = await db
    .selectFrom('organizaciones_credenciales')
    .select(['tldv_clave_cifrada', 'ia_clave_cifrada'])
    .where('org_id', '=', orgId)
    .executeTakeFirst();

  if (!fila || !fila.tldv_clave_cifrada) return { tipo: 'falta', que: 'sin_llave_de_tldv' };
  if (!fila.ia_clave_cifrada) return { tipo: 'falta', que: 'sin_llave_de_ia' };

  let claveTldv: string;
  try {
    claveTldv = descifrar(fila.tldv_clave_cifrada);
  } catch {
    // `ADR-0809` · el mismo punto de emisión y la misma transacción que los demás resolvedores.
    await auditar(db, { accion: 'credencial_ilegible', orgId });
    return { tipo: 'falta', que: 'llave_de_tldv_ilegible' };
  }
  let claveIa: string;
  try {
    claveIa = descifrar(fila.ia_clave_cifrada);
  } catch {
    await auditar(db, { accion: 'credencial_ilegible', orgId });
    return { tipo: 'falta', que: 'llave_de_ia_ilegible' };
  }
  return { tipo: 'listo', claveIa, claveTldv };
}

/**
 * Lo que le falta a una empresa para que Creative lea la miniatura y el video de sus anuncios en Meta
 * (docs/2-departamentos/creative/15-LA-MINIATURA-Y-EL-VIDEO.md). Sin nada de esto la pantalla funciona igual: dice
 * el hueco y ofrece el link manual de cada pieza.
 */
export type FaltaParaMeta = 'sin_token_de_meta' | 'token_de_meta_ilegible' | 'sin_cuenta_de_meta';

export type AccesoAMeta =
  | { tipo: 'listo'; token: string; cuentaId: string }
  | { tipo: 'falta'; que: FaltaParaMeta };

export const TEXTO_DE_FALTA_META: Readonly<Record<FaltaParaMeta, string>> = {
  sin_token_de_meta:
    'Esta empresa no tiene su token de Meta cargado. Se carga en Ajustes › Credenciales; sin él no se ' +
    'muestran las miniaturas ni los videos de los anuncios.',
  token_de_meta_ilegible:
    'El token de Meta está cargado pero el servidor no puede leerlo. Hay que volver a cargarlo.',
  sin_cuenta_de_meta:
    'Falta la cuenta publicitaria de Meta (el act_… del Administrador de anuncios). Se carga en Ajustes › ' +
    'Credenciales, al lado del token: sin ella no se puede comprobar que cada anuncio es de esta empresa.',
};

/**
 * La cuenta publicitaria en la forma que usa Meta, `act_<dígitos>`, o `null` si no tiene esa forma.
 *
 * Se acepta con o sin el prefijo —el Administrador de anuncios muestra los dígitos solos en unas
 * pantallas y con `act_` en otras— y se normaliza acá, en un lugar, para que la comparación contra
 * lo que devuelve Meta no dependa de cómo la tipeó cada persona.
 */
export function cuentaDeMeta(texto: string | null | undefined): string | null {
  const limpio = (texto ?? '').trim().replace(/^act_/i, '');
  return /^\d{5,25}$/.test(limpio) ? `act_${limpio}` : null;
}

/**
 * El token de Meta descifrado y la cuenta, o **qué falta**.
 *
 * El token PRIMERO: sin token la empresa simplemente no conectó Meta —hoy, todas— y la pantalla lo
 * dice como hueco, no como error. Con token y sin cuenta, alguien quiso conectar y le falta un paso:
 * ése es el aviso que importa, y con el orden al revés se perdería entre las que nunca conectaron.
 * La presencia se mira antes de descifrar, como en `resolverAccesoAlAnalizador`.
 */
export async function resolverAccesoAMeta(db: Trx, orgId: string, cliente: ClienteDeLaCredencial): Promise<AccesoAMeta> {
  const fila = esDeLaEmpresa(cliente)
    ? await db
        .selectFrom('organizaciones_credenciales')
        .select(['meta_token_cifrado', 'meta_cuenta_id'])
        .where('org_id', '=', orgId)
        .executeTakeFirst()
    : await credencialesDelCliente(db, orgId, cliente.id);

  if (!fila || !fila.meta_token_cifrado) return { tipo: 'falta', que: 'sin_token_de_meta' };
  const cuentaId = cuentaDeMeta(fila.meta_cuenta_id);
  if (cuentaId === null) return { tipo: 'falta', que: 'sin_cuenta_de_meta' };

  let token: string;
  try {
    token = descifrar(fila.meta_token_cifrado);
  } catch {
    // `ADR-0809` · el mismo punto de emisión y la misma transacción que los demás resolvedores.
    await auditar(db, { accion: 'credencial_ilegible', orgId });
    return { tipo: 'falta', que: 'token_de_meta_ilegible' };
  }
  return { tipo: 'listo', token, cuentaId };
}

/**
 * Una cuenta publicitaria de Meta asignada a un cliente, con el token de la conexión que la lee (101, «Conectar con
 * Meta»). La moneda y la zona son las de la cuenta en Meta: todo su gasto está en esa moneda y sus días empiezan en
 * esa zona.
 */
export interface CuentaDeMetaDelCliente {
  act: string;
  token: string;
  conexionId: string;
  moneda: string | null;
  zonaHoraria: string | null;
  /** `true` = el token es de una conexión por «Conectar con Meta» (de nuestra app): va con su `appsecret_proof`. */
  conPrueba: boolean;
}

/** Por qué un cliente no tiene cuentas de Meta que leer. */
export type FaltaDeCuentasDeMeta = 'sin_cuentas_de_meta' | 'conexion_de_meta_caida' | 'token_de_meta_ilegible';

export type CuentasDeMeta =
  | { tipo: 'listo'; cuentas: CuentaDeMetaDelCliente[] }
  | { tipo: 'falta'; que: FaltaDeCuentasDeMeta };

/** Lo que se le dice a quien mira el sello o el aviso, por motivo. En tú, con la acción. */
export const TEXTO_DE_FALTA_CUENTAS_DE_META: Readonly<Record<FaltaDeCuentasDeMeta, string>> = {
  sin_cuentas_de_meta:
    'Meta no está conectado para este cliente: conéctalo en Ajustes (o asígnale una cuenta publicitaria). Sin eso no ' +
    'se leen sus campañas, su gasto ni sus anuncios.',
  conexion_de_meta_caida: 'La conexión con Meta se cayó (se quitó en Meta o venció). Vuelve a conectar Meta en Ajustes.',
  token_de_meta_ilegible: 'La conexión con Meta está guardada pero el servidor no puede leerla. Vuelve a conectar Meta en Ajustes.',
};

/**
 * Las cuentas publicitarias de Meta asignadas a un cliente, cada una con el token descifrado de su conexión, o **qué
 * falta**.
 *
 * Lee las tablas de la `101`, no las columnas `meta_*` de las credenciales: desde «Conectar con Meta» una conexión puede
 * ser de la empresa y servir a varios clientes, y un cliente puede tener varias cuentas. `'la_de_la_empresa'` es el
 * cliente principal (el token pegado de la empresa siempre fue para él). Sólo cuentan las conexiones `activa`: una
 * revocada o vencida no se usa, y si todas las de un cliente lo están, el cliente «falta» con ese motivo, que pide
 * volver a conectar y no conectar por primera vez.
 */
export async function resolverCuentasDeMeta(db: Trx, orgId: string, cliente: ClienteDeLaCredencial): Promise<CuentasDeMeta> {
  const cuentaId =
    cliente === 'la_de_la_empresa'
      ? (
          await db
            .selectFrom('cuentas')
            .select('id')
            .where('org_id', '=', orgId)
            .where('es_por_omision', '=', true)
            .executeTakeFirst()
        )?.id
      : cliente.id;
  if (!cuentaId) return { tipo: 'falta', que: 'sin_cuentas_de_meta' };

  const filas = await db
    .selectFrom('cuentas_publicitarias_de_meta as p')
    .innerJoin('conexiones_de_meta as c', (j) => j.onRef('c.org_id', '=', 'p.org_id').onRef('c.id', '=', 'p.conexion_id'))
    .select(['p.act_id', 'p.moneda', 'p.zona_horaria', 'c.id as conexion_id', 'c.estado', 'c.origen', 'c.token_cifrado'])
    .where('p.org_id', '=', orgId)
    .where('p.cuenta_id', '=', cuentaId)
    .orderBy('p.act_id')
    .execute();
  if (filas.length === 0) return { tipo: 'falta', que: 'sin_cuentas_de_meta' };

  const activas = filas.filter((f) => f.estado === 'activa');
  if (activas.length === 0) return { tipo: 'falta', que: 'conexion_de_meta_caida' };

  const cuentas: CuentaDeMetaDelCliente[] = [];
  for (const f of activas) {
    let token: string;
    try {
      token = descifrar(f.token_cifrado);
    } catch {
      // `ADR-0809` · el mismo punto de emisión y la misma transacción que los demás resolvedores.
      await auditar(db, { accion: 'credencial_ilegible', orgId });
      return { tipo: 'falta', que: 'token_de_meta_ilegible' };
    }
    cuentas.push({
      act: f.act_id,
      token,
      conexionId: f.conexion_id,
      moneda: f.moneda,
      zonaHoraria: f.zona_horaria,
      conPrueba: f.origen === 'oauth',
    });
  }
  return { tipo: 'listo', cuentas };
}

/** El texto que se le muestra a quien no puede generar. Uno por faltante. */
export const TEXTO_DE_FALTA: Readonly<Record<FaltaParaGenerar, string>> = {
  sin_llave_de_ia:
    'Esta organización todavía no tiene su llave de IA. Se carga en Integraciones, y sin ella no se puede generar.',
  llave_de_ia_ilegible:
    'La llave de IA está cargada pero el servidor no puede leerla. Hay que volver a cargarla.',
};

// ═══════════════════════════════════════════════════════════════════════════════
// ETAPA 11 · LO QUE LAS PESTAÑAS CLOSER Y SETTER NECESITAN DE ESTA TABLA
//
// Dos valores por organización, y los dos ya tenían columna desde la migración 006:
//
//   · `crm_token_cifrado` — el Private Integration Token de la subcuenta de GoHighLevel.
//   · `crm_cuenta_id`     — el Location ID de esa subcuenta. NO es secreto: es el
//     identificador de la cuenta, va y viene completo.
//
// Y hacen falta LOS DOS. Un token sin Location ID no sirve: cada llamada a la API v2 de GHL
// lleva el `locationId`, y un token que abarca varias subcuentas sin decir cuál devolvería los
// contactos de otra empresa del mismo cliente. Eso no fallaría — devolvería 200 con datos de
// alguien más.
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Por qué una organización no puede sincronizar con GoHighLevel.
 *
 * CINCO razones y no una, con el mismo criterio que el resto de este archivo: cada una lleva a
 * una acción distinta, y colapsarlas en *"no se pudo conectar"* manda a cinco personas al lugar
 * equivocado.
 *
 *   · `sin_token`       → nunca se cargó. Se carga en Ajustes.
 *   · `token_ilegible`  → está cargado y el servidor no lo puede descifrar. **No es que falte**:
 *     decir "falta conectar" mandaría a reconectar algo conectado, y el problema real —la clave
 *     maestra del servidor— quedaría sin diagnosticar. Pasa al restaurar una copia de la base.
 *   · `token_vencido`   → se cargó y dejó de servir. Hay que volver a autorizarlo.
 *   · `token_revocado`  → lo cortaron desde el panel de GoHighLevel. Lo arregla el cliente, no
 *     nosotros, y decirle "está vencido" lo mandaría a esperar una renovación que no va a venir.
 *   · `sin_subcuenta`   → hay token y falta el Location ID. Ver el encabezado: sin él, un token
 *     de varias subcuentas traería los contactos de otra empresa **sin fallar**.
 */
export type FaltaParaGhl =
  | 'sin_token'
  | 'token_ilegible'
  | 'token_vencido'
  | 'token_revocado'
  | 'sin_subcuenta';

/** El texto de cada faltante. Uno por razón, ninguno genérico. */
export const TEXTO_DE_FALTA_GHL: Readonly<Record<FaltaParaGhl, string>> = {
  sin_token:
    'Falta el token de GoHighLevel de esta organización. Se carga en Ajustes.',
  token_ilegible:
    'El token está cargado y el servidor no puede leerlo. Hay que volver a cargarlo en Ajustes.',
  token_vencido:
    'La conexión con GoHighLevel venció. Hay que volver a autorizarla en Ajustes.',
  token_revocado:
    'El acceso fue revocado desde el panel de GoHighLevel. Hay que volver a autorizarlo ahí y cargar el token nuevo.',
  sin_subcuenta:
    'Falta el Location ID de tu subcuenta de GoHighLevel. Sin él no se sabe de qué cuenta traer los contactos.',
};

/** Lo que hace falta para hablar con GoHighLevel. */
export type AccesoAGhl =
  | { tipo: 'listo'; token: string; locationId: string }
  | { tipo: 'falta'; que: FaltaParaGhl };

/**
 * El token y la subcuenta de GoHighLevel de esta organización, o **qué falta**.
 *
 * ── EL ORDEN DE LAS COMPROBACIONES IMPORTA ──────────────────────────────────
 *
 * Primero la presencia, después el estado, y al final el descifrado. Si el estado se mirara
 * antes que la presencia, una organización sin fila —que es el caso normal de una organización
 * recién creada— recibiría el estado por omisión `ausente` traducido a un texto de conexión
 * rota, en vez de "falta cargarlo".
 *
 * Y `sin_subcuenta` se comprueba con el token YA descifrado, no antes: si se mirara primero,
 * alguien con el Location ID puesto y el token ilegible recibiría "falta la subcuenta" y se
 * pondría a buscar un dato que ya tiene.
 */
export async function resolverAccesoAGhl(db: Trx, orgId: string, cliente: ClienteDeLaCredencial): Promise<AccesoAGhl> {
  const fila = esDeLaEmpresa(cliente)
    ? await db
        .selectFrom('organizaciones_credenciales')
        .select(['crm_token_cifrado', 'crm_estado', 'crm_cuenta_id'])
        .where('org_id', '=', orgId)
        .executeTakeFirst()
    : await credencialesDelCliente(db, orgId, cliente.id);

  if (!fila || !fila.crm_token_cifrado) return { tipo: 'falta', que: 'sin_token' };
  if (fila.crm_estado === 'vencida') return { tipo: 'falta', que: 'token_vencido' };
  if (fila.crm_estado === 'revocada') return { tipo: 'falta', que: 'token_revocado' };

  let token: string;
  try {
    token = descifrar(fila.crm_token_cifrado);
  } catch {
    // ADR-0809 · el mismo punto de emisión que las otras dos funciones de este archivo, y en la
    // misma transacción: un descifrado que falla y no queda registrado es el cero
    // indistinguible de "nadie cableó la señal".
    await auditar(db, { accion: 'credencial_ilegible', orgId });
    return { tipo: 'falta', que: 'token_ilegible' };
  }

  if (!fila.crm_cuenta_id) return { tipo: 'falta', que: 'sin_subcuenta' };

  return { tipo: 'listo', token, locationId: fila.crm_cuenta_id };
}

/**
 * Solo el dominio de reservas. **Una columna, sin descifrar nada.**
 *
 * ────────────────────────── POR QUÉ UNA FUNCIÓN PROPIA Y NO `resolverAccesoAGhl` ──────────────────────────
 *
 * Esa otra resuelve el acceso al CRM: lee el token cifrado y lo DESCIFRA. Usarla para sacar un
 * dominio público sería descifrar un secreto en cada apertura de ficha para no mirarlo — trabajo
 * de criptografía y una copia del token en memoria, las dos por nada.
 *
 * Devuelve `null` cuando no hay fila o el campo está vacío, y con `null` se usa el dominio de
 * GoHighLevel. La cadena vacía cuenta como ausencia: un campo de texto guardado sin tocar llega
 * como `''`.
 */
export async function dominioDeReservasDe(
  db: Trx,
  orgId: string,
  // El del cliente del contacto (el nivel 3): el enlace de reservas de otro negocio no se le manda a nadie.
  cliente: ClienteDeLaCredencial,
): Promise<string | null> {
  const fila = esDeLaEmpresa(cliente)
    ? await db
        .selectFrom('organizaciones_credenciales')
        .select('crm_dominio_reservas')
        .where('org_id', '=', orgId)
        .executeTakeFirst()
    : await credencialesDelCliente(db, orgId, cliente.id);

  const d = (fila?.crm_dominio_reservas ?? '').trim();
  return d === '' ? null : d;
}

/**
 * El mismo faltante, dicho para un cliente que NO es el principal (el nivel 3). `TEXTO_DE_FALTA_GHL` manda a Ajustes,
 * que para la empresa es Ajustes › Credenciales; lo de otro cliente se carga en su Conexión, y su subcuenta no la
 * carga nadie de la empresa: la vincula la plataforma. Con el texto de la empresa, quien lee iría a cargar el token
 * del cliente en el lugar de las credenciales de la empresa, o a buscar «tu subcuenta» donde no se puede tocar.
 */
export const TEXTO_DE_FALTA_GHL_DEL_CLIENTE: Readonly<Record<FaltaParaGhl, string>> = {
  sin_token:
    'Falta el token de GoHighLevel de este cliente. Se carga en Ajustes › Clientes › Conexión.',
  token_ilegible:
    'El token de este cliente está cargado y el servidor no puede leerlo. Hay que volver a cargarlo en Ajustes › ' +
    'Clientes › Conexión.',
  token_vencido:
    'La conexión de este cliente con GoHighLevel venció. Hay que volver a autorizarla y cargar el token en Ajustes › ' +
    'Clientes › Conexión.',
  token_revocado:
    'El acceso de este cliente fue revocado desde el panel de GoHighLevel. Hay que volver a autorizarlo ahí y cargar ' +
    'el token nuevo en Ajustes › Clientes › Conexión.',
  sin_subcuenta:
    'Este cliente todavía no tiene su subcuenta de GoHighLevel vinculada. La vincula la plataforma, no se carga en ' +
    'Ajustes: sin ella no se sabe de qué cuenta traer.',
};

/**
 * El identificador del agente de IA en la subcuenta de ese cliente, o `null`. Sin descifrar nada, como
 * `dominioDeReservasDe`: el del principal está en las credenciales de la empresa, el de otro cliente en las suyas. Es
 * el mismo reparto que `resolverAccesoAlAuditor`, que además pide la llave de IA y el interruptor.
 */
export async function agenteDelCrmDe(db: Trx, orgId: string, cliente: ClienteDeLaCredencial): Promise<string | null> {
  const fila = esDeLaEmpresa(cliente)
    ? await db
        .selectFrom('organizaciones_credenciales')
        .select('crm_agente_usuario_id')
        .where('org_id', '=', orgId)
        .executeTakeFirst()
    : await credencialesDelCliente(db, orgId, cliente.id);

  const id = (fila?.crm_agente_usuario_id ?? '').trim();
  return id === '' ? null : id;
}
