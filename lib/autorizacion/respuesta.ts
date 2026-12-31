// ADR-0305 — Un rechazo por permiso no se muestra como "no hay datos".
//
// El único constructor de respuestas del API.
//
// ═══════════════════════════════════════════════════════════════════════════════
// POR QUÉ UNO SOLO, Y POR QUÉ NINGÚN MANEJADOR CONSTRUYE `Response` DIRECTO
//
// Dos propiedades tienen que valer en TODA respuesta autenticada, y las dos se pierden por
// omisión:
//
//   · `Cache-Control: no-store`. La cabecera que Next pone por omisión en una respuesta
//     dinámica NO es `no-store`. Una respuesta con datos de un inquilino que quede en un
//     caché intermedio es la fuga del 08 § 3, y la fila de la Etapa 7 la va a verificar.
//   · Un cuerpo de error con `codigo`. El 03 § 5 y el 09 § 5 dicen dos veces que los cinco
//     403 no se pueden colapsar. Si cada manejador arma su propio cuerpo, se colapsan.
//
// Con un solo constructor las dos son estructurales. Con `Response.json()` suelto en cada
// manejador, las dos dependen de que nadie se olvide — y olvidarse no falla.
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Los códigos de rechazo. Cada uno significa **una** cosa.
 *
 * Cinco de los seis son 403 y eso es deliberado. El 03 § 5:
 *
 *   "Cada estado devuelve su propio código de respuesta, distinto del de falta de permiso.
 *    Los dos son 403 y son cosas distintas: el de permiso se muestra muchas veces como
 *    'no hay datos', y si se confunden, EL USUARIO NUNCA SABE QUE LE FALTA UN PASO."
 *
 * Colapsarlos en un "no tenés permiso" deja a quien está en `debe_cambiar_password` leyendo
 * que le falta un permiso, cuando la salida —cambiar la contraseña— es justo la que no va a
 * buscar.
 */
export const RECHAZOS = {
  // Paso 1 del portero.
  sin_sesion: 401,
  // Paso 2: el estado de la sesión. Son los mismos valores que el `check` de la tabla.
  pendiente_2fo: 403,
  debe_cambiar_password: 403,
  debe_configurar_2fo: 403,
  // Paso 3.
  organizacion_inactiva: 403,
  // Paso 5.
  sin_permiso: 403,
  // Paso 6 · la sección no está en el alcance de esta persona.
  //
  // Código propio y NO `sin_permiso`, aunque los dos sean 403: son cosas distintas y la diferencia
  // decide qué hace quien administra. `sin_permiso` significa «a tu rol le falta una capacidad» y se
  // arregla en el catálogo de roles; esto significa «tu rol la tiene y a vos no te dieron esta
  // pestaña», y se arregla en la ficha de esa persona. Colapsarlos manda a buscar al lugar equivocado.
  seccion_no_concedida: 403,
  // Paso 3b · el cliente final (el nivel 3) pidió algo que no es suyo, o no tiene ninguna cuenta. Códigos propios: el
  // primero se arregla dándole otra pantalla (que es una decisión de producto, en `lib/autorizacion/cliente.ts`), el
  // segundo asignándole una cuenta en Ajustes › Usuarios.
  fuera_de_su_cuenta: 403,
  // Paso 3c · compró y todavía no envió su Welcome (159). Código propio: se arregla terminándolo, no pidiendo un permiso.
  welcome_pendiente: 403,
  sin_cuentas: 403,
  // El nivel 3 · la subcuenta del CRM ya es de otro cliente: es única en toda la plataforma. 409 y sin decir de quién.
  subcuenta_en_uso: 409,
  // Meta directo (M10) · la cuenta publicitaria ya tiene campañas o gasto leídos en OTRO cliente. Reasignarla haría
  // fallar al recolector en cada pasada (las claves de Meta no llevan el cliente): primero hay que borrar lo leído.
  cuenta_de_meta_con_datos: 409,
  // El nivel 3 · lo del cliente principal es de la empresa: su conexión se carga en Ajustes › Credenciales y su subcuenta
  // es la de la empresa. Un CONFLICTO y no un permiso, igual que `sobre_si_mismo`: quien pide tiene la capacidad.
  cliente_principal: 409,
  // ARIA MCP (Paso 2): alguien subió otra versión de un documento de un agente mientras la persona miraba la anterior.
  version_desactualizada: 409,
  // El Welcome del comprador (tanda G del nivel 2): ya lo envió y queda en solo lectura hasta que su empresa lo reabra.
  // Un CONFLICTO con el estado, no un permiso: es su Welcome, pero ya no se edita.
  solo_lectura: 409,
  // 08 § 5.3. DECISIÓN: la especificación es el único lugar donde da un 403 SIN código de
  // cuerpo —"responder 403 'Origen no permitido'"—, y justo es el que el cliente no podría
  // distinguir de los otros cinco. Se le pone código.
  origen_no_permitido: 403,
  // ── Etapa 4 · el login ──────────────────────────────────────────────────────
  //
  // NINGUNO de estos tres está en la especificación con un código de cuerpo. Los tres hacen
  // falta, y los tres tienen que ser distinguibles.
  //
  // `credenciales_invalidas` es 401 y **no** es `sin_sesion`, y la diferencia no es
  // cosmética: `hayQueVolverAEntrar()` del cliente HTTP mira el código, no el estado, así
  // que si compartieran código una contraseña mal tipeada quedaría indistinguible de "se te
  // venció la sesión" para todo el frontend. El mensaje que se muestra es el mismo para las
  // tres causas —correo inexistente, cuenta inactiva, contraseña mal—; lo que se distingue
  // es el CÓDIGO DE SITUACIÓN, no la causa.
  credenciales_invalidas: 401,
  // La excepción deliberada al mensaje único (02 § 4): *"cuando la cuenta está bloqueada, se
  // dice. Rompe el mensaje único a propósito — quien llegó hasta ahí ya sabe que la cuenta
  // existe, porque la bloqueó él. Ocultarlo solo confunde al dueño legítimo, que necesita
  // saber que tiene que esperar."*
  cuenta_bloqueada: 429,
  // El freno por origen. Código propio y distinto del de cuenta: el 09 § 5 exige que
  // rechazos distintos sean distinguibles por el cliente, y estos dos significan cosas
  // opuestas —"tu cuenta está protegida" contra "esta dirección está golpeando"—.
  demasiados_intentos: 429,
  // ── Etapa 5 · administración ─────────────────────────────────────────────────
  //
  // NINGUNO de los tres está en la especificación con un código de cuerpo.
  //
  // `no_encontrado` es 404 y NO 403, y la diferencia es la fila INNEGOCIABLE de la etapa:
  // *"404, nunca 200 — y 404 y no 403, porque un 403 CONFIRMA QUE ESE IDENTIFICADOR EXISTE"*.
  // También se usa para un id mal formado: distinguirlo sería un oráculo más débil, pero gratis
  // de cerrar.
  no_encontrado: 404,
  // "Nadie se borra, desactiva ni degrada a sí mismo". Es un CONFLICTO, no una falta de permiso:
  // quien lo intenta tiene la capacidad, y lo que está mal es el objetivo. Con 403 el mensaje
  // diría "no tenés permiso" cuando sí lo tiene, y buscaría el permiso que le falta.
  sobre_si_mismo: 409,
  // "No se puede dejar una organización sin administrador activo". Mismo razonamiento.
  ultimo_administrador: 409,
  // Unicidad. El 05 § 3 lo nombra literal —`409`, código `email_duplicado`— y explica por qué NO
  // se devuelve el mensaje de la base: *"las verificaciones de unicidad y de integridad
  // referencial NO PASAN por la seguridad a nivel de fila… un mensaje de 'ya existe una fila con
  // ese valor' es entonces un canal que CONFIRMA LA EXISTENCIA DE UN REGISTRO DE OTRA
  // ORGANIZACIÓN, aunque quien pregunta no pueda verlo."*
  email_duplicado: 409,
  // Cualquier rechazo de un DISPARADOR, con el mensaje de la base tal cual. El 05 § 3: *"si los
  // mensajes de los disparadores están escritos para leerse, traducirlos en el backend sería
  // mantener dos textos que dicen lo mismo y que van a divergir."* La excepción son unicidad y
  // clave foránea, que tienen su propio código arriba.
  rechazo_de_la_base: 409,
  // No está en ningún documento, y hace falta: si la base falla, la respuesta NO puede ser
  // 401 `sin_sesion` —eso expulsaría a todo el mundo ante un parpadeo de red y en los
  // registros parecería que a nadie le andaba la sesión (07 § 4)—. Es la regla 2 del
  // 07 § 0: un valor significa una sola cosa.
  base_no_disponible: 503,

  // ── EL AVISO DEL CRM: dos códigos, y ninguno se podía reusar ─────────────
  //
  // `cuerpo_demasiado_grande` es 413, y no había ningún 413 en toda esta tabla: contra cuerpos
  // enormes este repositorio no hacía nada. Ver `lib/http/cuerpoAcotado.ts`.
  //
  // Y NO lleva `detalle`: la ruta del aviso es alcanzable sin autenticar, así que cualquier texto
  // extra es información que se le regala a quien golpea la puerta (`ADR-0704`).
  cuerpo_demasiado_grande: 413,
  //
  // `avisos_demasiados` es 429, y **no se colapsa** con los tres 429 que ya había. Los tres dicen
  // otra cosa: `cuenta_bloqueada` y `demasiados_intentos` son del login —«esta dirección está
  // golpeando el inicio de sesión»— y `servicio_externo_saturado` es GoHighLevel limitándonos a
  // NOSOTROS. Reusar cualquiera de los tres mandaría a mirar el lugar equivocado.
  avisos_demasiados: 429,
  // ── Etapa 9 · Fundaciones (la pantalla `icp`) ───────────────────────────────
  //
  // Varios códigos, y la tentación era uno: `no_se_pudo_generar`. Cada uno de estos lleva a
  // una acción DISTINTA de una persona distinta, y colapsarlos manda a todos a buscar al lugar
  // equivocado — que es literalmente el defecto del `07` § 2 aplicado a una pantalla nueva.
  //
  // Los de la llave son 409 y no 403: quien los recibe TIENE el permiso. Lo que falta es una
  // configuración de la organización, y un 403 lo mandaría a pedirle un permiso a alguien que no
  // se lo puede dar. (`sin_alumno_vinculado` estuvo acá hasta el 2026-09-07: el almacén dejó de
  // ser el del hub y esa falta dejó de existir.)
  peticion_invalida: 400,
  sin_llave_de_ia: 409,
  llave_de_ia_ilegible: 409,
  // El modelo respondió mal o no respondió. NO es 500: nuestro servidor está bien, y un 500 haría
  // que alguien revisara este código en vez del estado del servicio.
  modelo_no_disponible: 502,
  // El almacén de Fundaciones no contestó. Desde el 2026-09-07 es una tabla de nuestra base, pero
  // el código se conserva: la pantalla lo traduce a «tu trabajo no está vacío, no se pudo leer», que
  // es la mitad de `ADR-0305` que importa acá.
  almacen_no_disponible: 503,
  // El archivo de metodología no se pudo leer. Sí es nuestro: falta en el paquete construido.
  metodologia_ilegible: 500,

  // ── El motor de scraping ─────────────────────────────────────────────
  //
  // TRES códigos para un solo servicio externo, y la separación es la misma que ya se paga en
  // Fundaciones: cada uno manda a una persona distinta.
  //
  //   · `motor_no_configurado` — falta `SCRAPER_BACKEND_URL` en el entorno. 409 y no 500: el
  //     servidor anda, lo que falta es una variable, y lo arregla quien despliega.
  //   · `motor_no_disponible`  — el backend no contesta. 503, como el almacén: es SU guardia el
  //     que hay que mirar, no el nuestro.
  //   · `motor_rechazo`        — el backend contestó que no, y su detalle viaja tal cual. 502
  //     porque la respuesta que rompe vino de aguas arriba. El caso normal es el saldo de leads
  //     agotado, y ése es el único mensaje accionable que la pantalla puede dar.
  motor_no_configurado: 409,
  motor_no_disponible: 503,
  motor_rechazo: 502,

  // ── Etapa 11 · GoHighLevel ───────────────────────────────────────────
  //
  // Los tres son 409 y 503, nunca 500, y la distinción vale lo mismo que la de la Etapa 9:
  // nuestro servidor está bien en los tres casos, y un 500 haría que alguien revisara este
  // código en vez de la configuración o el estado del servicio ajeno.

  // Falta el token o el Location ID de la organización. 409 y no 403: el detalle dice cuál de
  // los cinco faltantes es, y se arregla en Ajustes. Un 403 mandaría a pedirle un permiso a
  // alguien que no tiene nada que dar.
  credenciales_incompletas: 409,
  // El token existe y GoHighLevel lo rechazó. Distinto del anterior: ahí falta cargar algo, acá
  // lo cargado dejó de servir — o es de agencia en vez de subcuenta, que es el error más
  // frecuente al crear un Private Integration.
  credencial_rechazada: 409,
  // El segundo factor ya está confirmado y alguien pidió configurarlo de nuevo (2026-12-16). Antes se pisaba sin pedir
  // el código vigente: ver `app/api/auth/2fo/configurar/route.ts`.
  segundo_factor_ya_configurado: 409,
  // La contraseña temporal pasó su vida sin que nadie entrara a cambiarla (138). Va después de comprobar la contraseña,
  // así que decirlo no revela nada: quien llega hasta acá ya la sabe. Se arregla pidiendo una nueva.
  temporal_vencida: 403,
  // El servicio externo está limitando las peticiones. Tiene su propio código porque es lo
  // único de esta lista que se arregla ESPERANDO: colapsarlo con "no disponible" hace que
  // alguien reintente en bucle y empeore justo lo que está midiendo el límite.
  servicio_externo_saturado: 429,
  // No se pudo hablar con el servicio externo. NO es "no hay contactos": es que no se pudo
  // preguntar, y confundirlos es el defecto que `ADR-0305` persigue.
  servicio_externo_no_disponible: 503,

  // Administrar empresas y usuarios se hace DESDE la organización principal. 409 y no 403: no
  // es que falte un permiso —quien llega hasta acá lo tiene— es que la sesión está conmutada
  // a otra organización. Un 403 mandaría a pedir un permiso que ya se tiene.
  fuera_de_la_principal: 409,
  // El identificador corto de una empresa ya existe. 409 como el resto de los conflictos, y con
  // código propio: es el único de los cuatro rechazos del alta que se arregla cambiando UN
  // campo, y quien lo recibe tiene que saber cuál.
  slug_duplicado: 409,

  // ── Etapa 13 · El chat ───────────────────────────────────────────────
  //
  // Pasaron más de 24 horas desde el último mensaje del contacto, así que el canal solo acepta
  // plantillas aprobadas. 409 y no 403: quien lo recibe TIENE el permiso de responder; lo que
  // falta es que el contacto escriba. Un 403 lo mandaría a pedirle un permiso a alguien que no
  // se lo puede dar, cuando la única salida está del otro lado de la conversación.
  //
  // Y tiene código propio en vez de caer en `peticion_invalida` porque la petición está bien: es
  // el momento el que no sirve, y el compositor tiene que poder distinguir «arreglá el texto» de
  // «esperá a que te escriba».
  ventana_cerrada: 409,

  // ── Los Analizadores HT y OB ─────────────────────────────────────────
  //
  // Todos 409 salvo uno, y por el motivo de siempre: quien los recibe TIENE el permiso. Lo que falta
  // es una llave, un estado de la llamada o una etapa que todavía no llegó, y un 403 lo mandaría a
  // pedirle un permiso a alguien que no se lo puede dar.
  //
  // Las llaves, separadas en tres cada una porque llevan a tres acciones: cargarla, revisar la clave
  // maestra del servidor, o generar una nueva porque el proveedor dejó de aceptarla.
  sin_llave_de_tldv: 409,
  llave_de_tldv_ilegible: 409,
  llave_de_tldv_rechazada: 409,
  llave_de_ia_rechazada: 409,
  // Un tipo que se clasifica pero cuyo análisis está apagado (`TIPOS_QUE_SE_ANALIZAN`): fue OB durante
  // la fase HT. Código propio y no `peticion_invalida`: la petición está bien, lo que falta es la etapa.
  analizador_no_disponible: 409,
  // Una reunión que el clasificador descartó. Se analiza después de reencaminarla, y el texto lo dice.
  tipo_otro: 409,
  sin_transcripcion: 409,
  // Otra corrida —el cron o una segunda pestaña— la está analizando. Esperar, no reintentar.
  llamada_en_curso: 409,
  // Ya no está en el estado en que la pantalla la vio: otra corrida la terminó o la movió. Recargar.
  // Separado de `llamada_en_curso` porque la acción es otra: acá esperar no sirve, hay que mirar.
  llamada_cambio: 409,
  // Una DONE no se reencamina: quedaría PENDING con el informe del otro tipo adentro.
  llamada_ya_analizada: 409,
  // La ficha se genera sobre una HT ya analizada, y solo sobre HT.
  llamada_sin_analizar: 409,
  ficha_solo_ht: 409,
  // La función no tiene tiempo para un análisis entero. 503 y no 409: no es la llamada, es el
  // momento, y se arregla reintentando. Con la función recién arrancada no debería pasar nunca.
  sin_tiempo_para_analizar: 503,

  // ── El cerebro (AG5 de los agentes) ──────────────────────────────────
  //
  // Bajo delegación el cerebro no responde (`D-17`): lo que gasta se apaga, y lo rechaza el servidor, no
  // sólo la pantalla. 409: la petición está bien y la persona también; es el momento.
  cerebro_bajo_delegacion: 409,
  // Llegó al tope de preguntas del día, suyo o de la empresa. 429: se arregla esperando, y el detalle dice
  // a qué hora se renueva.
  tope_del_cerebro: 429,
  // Ninguna de las pestañas que la persona ve tiene datos que el cerebro sepa leer (AG-43: sin datos, no
  // se llama al modelo). 409: la pregunta está bien; lo que falta es qué leer.
  cerebro_sin_datos: 409,

  // ── Las señales (AG9 de los agentes) ─────────────────────────────────
  //
  // Bajo delegación no se marca, no se resuelve ni se firma (`05`, AG-82): un autor de la principal dentro de
  // un cliente da `23503`, y la firma de un umbral es del Admin DE LA EMPRESA. 409, como el cerebro.
  senales_bajo_delegacion: 409,
  // La señal ya está cerrada —resuelta, descartada o cerrada sola—: no hay nada que resolver. 409.
  senal_cerrada: 409,
  // «Conectar con Meta» (Meta directo, M2). La app de Meta de ARIA no está configurada en el servidor (faltan sus
  // variables): no es un permiso ni algo que arregle quien conecta, lo arregla quien administra el despliegue.
  meta_sin_configurar: 409,
  // El viaje a Meta no vale: el `state` no existe, ya se usó, venció o es de otra sesión, persona o cliente. Se vuelve a
  // apretar «Conectar con Meta». 409 y no 403: quien pide tiene la capacidad.
  viaje_a_meta_vencido: 409,
} as const;

/**
 * El único texto que ve quien falla el login. **Uno solo, para tres situaciones.**
 *
 * El `02` § 4: *"`401` con 'Credenciales inválidas.' para las tres situaciones: el email no
 * existe, la cuenta está inactiva, o la contraseña está mal. Distinguirlas le confirma a un
 * atacante qué emails son reales — un enumerador de cuentas gratis."*
 */
export const CREDENCIALES_INVALIDAS = 'Credenciales inválidas.';

export type CodigoRechazo = keyof typeof RECHAZOS;

/**
 * ADR-0704 — Las respuestas de error no revelan estructura.
 *
 * El mensaje de un error de la base, **solo si viene de un disparador que alguien escribió para
 * que lo lea una persona**. Para cualquier otro error devuelve `null`.
 *
 * ── EL DISCRIMINANTE ES EL SQLSTATE, NO EL TEXTO ─────────────────────────────
 *
 * El `05` § 3 pide devolver el mensaje de la base *"tal cual"* porque *"si los mensajes de los
 * disparadores están escritos para leerse, traducirlos en el backend sería mantener dos textos que
 * dicen lo mismo y que van a divergir"*. Y tiene razón.
 *
 * Pero `ADR-0704` exige que ningún cuerpo de error contenga nombres de tablas ni consultas. Las dos
 * cosas son compatibles **solo si se distingue qué error es**, y el texto no sirve para eso. Medido
 * contra esta base:
 *
 *   · un disparador:  `El administrador principal no se puede degradar (usuario 6fffc…).`
 *   · un error real:  `column "columna_inexistente" of relation "usuarios" does not exist`
 *
 * El segundo **nombra la tabla**. Un filtro por patrones sobre el texto sería una lista de palabras
 * prohibidas que hay que mantener, y que falla en el idioma equivocado.
 *
 * `P0001` es `raise_exception`: **el código que produce exactamente un `raise exception` de
 * plpgsql, y ningún otro error**. Los errores estructurales tienen los suyos —`42703` para una
 * columna que no existe, `42P01` para una tabla— y ninguno pasa.
 *
 * Nótese que `23505` (unicidad) y `23503` (clave foránea) **tampoco** pasan, y eso es deliberado:
 * el `05` § 3 los excluye por su cuenta porque *"las verificaciones de unicidad y de integridad
 * referencial no pasan por la seguridad a nivel de fila… un mensaje de 'ya existe una fila con ese
 * valor' es un canal que confirma la existencia de un registro de otra organización"*.
 */
export function mensajeDeDisparador(e: unknown): string | null {
  const codigo = (e as { code?: unknown } | null)?.code;
  if (codigo !== 'P0001') return null;
  const mensaje = (e as { message?: unknown } | null)?.message;
  if (typeof mensaje !== 'string' || mensaje.length === 0) return null;
  // Solo la primera línea: el `CONTEXT:` de plpgsql nombra la función y su número de línea.
  return mensaje.split('\n')[0] ?? null;
}

/** Las cabeceras que lleva TODA respuesta del API. */
function cabeceras(): Headers {
  const h = new Headers();
  h.set('content-type', 'application/json; charset=utf-8');
  // `no-store` y no `no-cache`: `no-cache` permite guardar y revalidar, `no-store` no
  // permite guardar. Con datos de inquilino la diferencia importa.
  h.set('cache-control', 'no-store');
  return h;
}

/** Una respuesta de éxito. */
export function ok(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: cabeceras() });
}

/**
 * Un rechazo, con su código en el cuerpo.
 *
 * El campo se llama `codigo` porque así lo escribe el 03 § 5 (`{ codigo: "sin_sesion" }`).
 * `detalle` es opcional y **nunca** lleva nada que el cliente no deba saber: por qué falló
 * en detalle es información del servidor.
 */
export function rechazo(codigo: CodigoRechazo, detalle?: string): Response {
  return new Response(JSON.stringify(detalle ? { codigo, detalle } : { codigo }), {
    status: RECHAZOS[codigo],
    headers: cabeceras(),
  });
}

/* ── El protocolo del ARIA MCP (Paso 1) ────────────────────────────────────────
 *
 * OAuth y MCP fijan la forma de sus respuestas: el cuerpo de un error es `{ error, error_description }` y no
 * `{ codigo }`, el retorno del login es una redirección, un 401 lleva `WWW-Authenticate`, y los metadatos y el token se
 * piden desde otro origen (CORS). Se arman ACÁ y no en las rutas, para que `no-store` siga siendo estructural: estas
 * respuestas llevan tokens y códigos, y ninguna puede quedar en un caché. */

/** Las cabeceras de CORS de las rutas del ARIA MCP: sin credenciales (todo va por el token), cualquier origen. */
const CORS_DEL_MCP: Readonly<Record<string, string>> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'access-control-expose-headers': 'www-authenticate, mcp-protocol-version',
  'access-control-max-age': '600',
};

/** Una respuesta JSON del protocolo (OAuth o MCP), con `no-store`, CORS y las cabeceras extra que pida. */
export function respuestaDelProtocolo(cuerpo: unknown, estado = 200, extra: Readonly<Record<string, string>> = {}): Response {
  const h = cabeceras();
  for (const [k, v] of Object.entries({ ...CORS_DEL_MCP, ...extra })) h.set(k, v);
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: h });
}

/** La respuesta a un `OPTIONS` (CORS) o a una notificación del MCP: sin cuerpo. */
export function sinCuerpoDelProtocolo(estado = 204): Response {
  const h = new Headers();
  h.set('cache-control', 'no-store');
  for (const [k, v] of Object.entries(CORS_DEL_MCP)) h.set(k, v);
  return new Response(null, { status: estado, headers: h });
}

/** Una redirección (302) del login del ARIA MCP: al retorno de GoHighLevel con el código, o a la pantalla. */
export function redireccion(url: string): Response {
  const h = new Headers();
  h.set('cache-control', 'no-store');
  h.set('location', url);
  return new Response(null, { status: 302, headers: h });
}
