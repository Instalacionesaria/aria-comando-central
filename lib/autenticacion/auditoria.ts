// ADR-0407 — Ninguna ruta de autenticación registra cuerpos. INNEGOCIABLE.
//
// El registro de accesos. UNA sola función lo escribe.
//
// ═══════════════════════════════════════════════════════════════════════════════
// LA PROPIEDAD ES ESTRUCTURAL, NO UNA DISCIPLINA
//
// La fila ⛔ dice *"ningún archivo de esas rutas pasa el cuerpo a la función de registro"*.
// Acá esa propiedad no depende de que nadie se olvide: **`auditar()` no tiene un parámetro
// donde quepa un cuerpo.** `detalle` es un tipo cerrado de campos nombrados, así que
// pasarle el cuerpo de la petición **no compila**.
//
// Por qué importa tanto:
//
//   · una contraseña en claro en un panel de registros **se conserva**, y sobre una tabla
//     inmutable el error es permanente;
//   · *"un registro de contraseñas fallidas es un diccionario de contraseñas reales de tus
//     usuarios, con sus emails al lado"* (comentario de la migración 005);
//   · y el modo de introducirlo no es malicia: es un `console.log(cuerpo)` de una noche de
//     depuración. Por eso la regla es **ni en desarrollo** — el registro de desarrollo es el
//     que termina desplegado.
//
// ── LO QUE SÍ SE GUARDA, Y POR QUÉ CADA CAMPO ────────────────────────────────
//
// El `email` va en `detalle` a propósito, y no es contradictorio con lo de arriba: el correo
// ya está en la tabla `usuarios`, y sin él la señal 4 del `10` § 2 —que cuenta
// `count(distinct detalle->>'email')` por dirección para detectar un barrido de cuentas—
// devuelve cero. Y *"un cero por falta de datos se lee como 'no hay ataque'"* (`07` § 0,
// regla 3).
//
// El `motivo` distingue las tres causas que el mensaje único esconde. El `02` § 4:
// *"el motivo real SÍ se guarda en la auditoría, para poder investigar. La distinción
// existe; lo que no existe es contársela a quien pregunta."*
// ═══════════════════════════════════════════════════════════════════════════════

import { conIdentidad } from '../datos/capa.ts';
import type { Trx } from '../datos/capa.ts';

/**
 * Las acciones que se registran.
 *
 * `freno_por_origen` es una acción **propia** y no `login_fallido`, y ésa es la mitad que
 * el `07` § 3 marca: *"si el rechazo se registra con la misma acción que un intento fallido
 * y el contador cuenta esa acción, el bloqueo se sostiene solo mientras alguien golpee.
 * Como defensa funciona; como diagnóstico confunde, porque el registro no distingue
 * 'intentó y falló' de 'ni lo dejamos intentar'."*
 */
export type Accion =
  | 'login'
  | 'login_fallido'
  | 'freno_por_cuenta'
  | 'freno_por_origen'
  | 'sesion_cerrada'
  | 'password_cambiada'
  | 'organizacion_cambiada'
  | 'segundo_factor_confirmado'
  | 'segundo_factor_verificado'
  | 'segundo_factor_fallido'
  // ── Etapa 5 · el 05 § 7 pide registrar "alta y baja de usuario, cambio de roles" ──
  | 'organizacion_creada'
  | 'usuario_creado'
  | 'usuario_editado'
  | 'usuario_desactivado'
  | 'password_restablecida'
  | 'roles_asignados'
  // ── Etapa 12 · las tres que faltaban del ciclo de vida ────────────────────────
  //
  // `usuario_activado` es la inversa de `usuario_desactivado`, y su ausencia dejaba el registro
  // contando una sola mitad: se veía a quién se sacó de circulación y no a quién se devolvió.
  //
  // `usuario_borrado` y `organizacion_borrada` registran lo único irreversible que el sistema
  // permite hacer. Registrarlas es lo que hace que quedar sin rastro en el negocio no signifique
  // quedar sin rastro en ningún lado: la fila de auditoría sobrevive a la fila borrada.
  | 'usuario_activado'
  | 'usuario_borrado'
  | 'organizacion_editada'
  | 'organizacion_borrada'
  // ── Etapa 13 · la comisión ────────────────────────────────────────────────────
  //
  // Es un número que decide cuánto cobra una persona, y lo fija OTRA persona. Sin esta fila, un
  // porcentaje cambiado no deja ningún rastro de quién lo cambió — y es exactamente la clase de dato
  // sobre la que después alguien pregunta.
  | 'comision_configurada'
  // ── Etapa 14 · quién es el closer ─────────────────────────────────────────────
  //
  // Decide DE QUIÉN son los números y el sueldo que muestra el cockpit, y lo elige otra persona. Es
  // el mismo argumento que la comisión: sin estas filas, un cambio de designación no deja rastro de
  // quién lo hizo, y es la clase de dato sobre la que después alguien pregunta.
  //
  // Son DOS acciones y no una con un valor nulo. «Designé a Ana» y «dejé la empresa sin closer» son
  // hechos distintos, y un registro que los cuenta como el mismo evento con un campo vacío obliga a
  // adivinar cuál fue al leerlo.
  | 'closer_designado'
  | 'closer_quitado'
  /* Se generó (o se rotó) el secreto del aviso del CRM. Se registra QUE pasó y quién, **nunca el
     valor**: el tipo `Detalle` no tiene campo donde quepa un secreto, así que esto no depende de que
     nadie se olvide. Rotar invalida el anterior en el acto, así que saber cuándo se rotó es lo que
     explica por qué un workflow dejó de entregar. */
  | 'aviso_secreto_generado'
  /* Se agregó o se sacó un link rápido de la empresa. En la zona del closer eso decide **a qué
     cuenta le paga un lead**, y quien la cambia no es quien la usa: los cargan quienes administran,
     los mandan closers y setters desde el chat.

     Un link reemplazado por otro no rompe nada visible —el menú se ve igual, el mensaje sale
     igual, el lead paga igual— y por eso el registro es lo único que después permite contestar
     quién lo cambió y por cuál. La dirección va en `detalle.enlace`: sin ella la fila diría
     «alguien tocó los links», que no alcanza para reconstruir nada.

     Son DOS y no una con un campo vacío, por el mismo criterio que el closer: «cargué el de
     $4.000» y «saqué el de $4.000» son hechos distintos.

     ── EL REGISTRO VIEJO NO SE PUEDE RENOMBRAR, Y HAY QUE BUSCAR LOS DOS ──

     Hasta la migración 036 estas acciones se llamaban `enlace_de_pago_creado` y
     `enlace_de_pago_borrado`. Las filas ya escritas conservan ESOS nombres para siempre:
     `identidad.auditoria_accesos` es de solo inserción y `identidad.evitar_mutacion()` lo hace
     cumplir —que es exactamente lo que se quiere de un registro—.

     Medido el 2026-09-02: diez filas `enlace_de_pago_creado` en producción, de la carga inicial de
     ARIA. Una consulta que busque cambios de links tiene que mirar los dos prefijos, o va a
     reportar que antes de esa fecha nadie tocó nada. */
  | 'enlace_rapido_creado'
  | 'enlace_rapido_borrado'
  /* El link manual de una pieza de Creative (docs/2-departamentos/creative/15, C15-06). Se audita por lo mismo que un
     link de pago: un «Ver en Facebook» que lleva a otro lado se ve igual que el bueno. */
  | 'enlace_de_pieza_cargado'
  | 'enlace_de_pieza_borrado'
  /* El funnel de una campaña en Acquisition (docs/2-departamentos/acquisition/14, A14-03). Se audita porque mover una
     campaña de funnel cambia las tres tarjetas y el costo por calificado de cada una, y la pantalla
     se ve igual de bien con la campaña en el funnel equivocado. Son DOS, por el mismo criterio que
     los links: asignar y quitar son hechos distintos. */
  | 'funnel_de_campana_asignado'
  | 'funnel_de_campana_quitado'
  /* La firma de un umbral de los detectores (AG9 de los agentes; `D-11`). Se audita porque cambia qué señal
     nace desde la próxima pasada, y la firma tiene que poder leerse con su valor provisional al lado. */
  | 'umbral_firmado'
  // ── Etapa 14 · el alcance por sección ─────────────────────────────────────────
  //
  // NO se reusa `permiso_denegado`, y el motivo es la señal: esa agrupa por
  // `detalle->>'capacidad'` y acá **no hay capacidad que culpar** —la persona la tiene—. Meterlo ahí
  // contaminaría *"la señal más subestimada"* con filas cuyo problema no es una capacidad.
  | 'seccion_denegada'
  // ── El nivel 3 · el cliente final pidió algo que no es suyo ──
  //
  // Propia, y no `seccion_denegada`: la persona no está restringida por pestañas sino por cuentas, y lo que se
  // arregla es otra cosa. Lleva la ruta, porque muchas de las que no son suyas no tienen pantalla.
  | 'fuera_de_su_cuenta'
  // ── El nivel 3 · los clientes de una empresa ──
  | 'cuenta_creada'
  | 'cuenta_editada'
  | 'cuenta_vinculada'
  | 'cuentas_asignadas'
  // El foco de una sesión en un cliente. Como `organizacion_cambiada`: lleva el destino.
  | 'cuenta_cambiada'
  /* El puntaje y el Perfil de un cliente (C6 · D4). Cambian qué puntaje tienen sus leads y qué ve el closer en el
     Perfil, y la pantalla se ve igual de bien con el campo equivocado. Son acciones distintas por el mismo criterio
     que asignar y quitar: «elegí este campo» y «volví al de su nombre» son hechos distintos. */
  | 'puntaje_elegido'
  | 'puntaje_por_su_nombre'
  | 'carpeta_del_perfil_elegida'
  /* «Conectar con Meta» (Meta directo, M2). Conectar y desconectar son hechos distintos, y asignar una cuenta
     publicitaria a un cliente cambia de quién es su gasto. */
  | 'meta_conectada'
  | 'meta_desconectada'
  | 'meta_cuenta_asignada'
  /* Un resultado de Avanzar (la `107`). Mueve comisiones y, desde la fase 2 del selector de closer, quien supervisa
     puede registrarlo a nombre de otro closer: `detalle.closer` dice a quién quedó acreditado y `usuario_id` quién lo
     registró. Sólo cuando se escribió: un reintento con la misma clave no registra nada. */
  | 'resultado_registrado'
  // ── Etapa 6 ──
  | 'credenciales_cargadas'
  // ── Etapa 8 · las TRES que el `10` § 1 dice que faltan ────────────────────────
  //
  // *"La auditoría suele registrar acceso, intento fallido, alta y baja de usuario, cambio de roles,
  // cambio de credenciales y alta de organización. **Faltan tres**, y son las que dan tres de las
  // cinco señales."*
  //
  // `organizacion_cambiada` ya estaba en este tipo desde la Etapa 3 y **no se emitía en ningún
  // lado** — que es exactamente el defecto que `ADR-0809` existe para atrapar: *"un cero en la
  // vigilancia es indistinguible de 'nadie cableó el punto de emisión'"*.
  | 'permiso_denegado'
  | 'credencial_ilegible'
  // ── El ARIA MCP (Paso 1) · una subcuenta de GoHighLevel conectada o cortada. Llevan la conexión en el detalle. ──
  | 'mcp_conexion_aprobada'
  | 'mcp_conexion_revocada'
  // El Paso 2: un .md de un agente subido, restaurado o borrado desde el panel. Lleva el documento.
  | 'mcp_documento_cambiado'
  /* El Welcome (tanda G, 145): la activación del enlace del Brief no creó nada porque el correo ya es de otra persona.
     Lleva el correo y el contacto, y la dirección: es lo que cuenta el freno de `lib/welcome/activar.ts`, para que un
     enlace no sirva para preguntar en bucle qué correos tienen usuario. Propia, y no `login_fallido`: no se intentó
     entrar, y contarla ahí bloquearía el login de esa dirección por algo que no es un login. */
  | 'activacion_rechazada';

/**
 * Lo único que puede ir en `detalle`. Campos todos opcionales y **todos nombrados**: la lista de abajo
 * dice cuáles, y no se cuentan acá porque el número ya quedó viejo una vez (decía «tres» con once).
 *
 * No hay `[clave: string]: unknown`, y no es una omisión: ese índice abierto es exactamente
 * por donde entraría el cuerpo de la petición. Un campo nuevo acá es un cambio que alguien
 * revisa.
 */
export interface Detalle {
  /** La conexión del ARIA MCP, en `mcp_conexion_*`: el pedido aprobado o la conexión cortada. Un id, nunca un token. */
  conexion?: string;
  /** El documento de un agente, en `mcp_documento_cambiado` (Paso 2). Un id, nunca el texto. */
  documento?: string;
  /** El correo que se intentó. Lo necesita la señal 4 del 10 § 2. NUNCA la contraseña. */
  email?: string;
  /** Por qué falló, para investigar. Las tres cadenas del 02 § 4, y la temporal vencida (138), que va después de
   *  comprobar la contraseña. */
  motivo?: 'email_inexistente' | 'cuenta_inactiva' | 'password' | 'temporal_vencida';
  /** El estado con el que nació la sesión, cuando el login tuvo éxito. */
  estado?: string;
  /**
   * El usuario SOBRE EL QUE se operó, en las acciones de administración.
   *
   * `auditoria_accesos.usuario_id` guarda **quién hizo la operación**, no sobre quién. Sin este
   * campo, una fila de `usuario_desactivado` dice quién desactivó y no a quién — y el registro de
   * una baja sin la baja es peor que no tenerlo.
   */
  objetivo?: string;
  /** Las claves de rol asignadas, en `roles_asignados`. Nunca identificadores opacos. */
  roles?: string[];
  /** El slug de la organización creada. */
  slug?: string;
  /**
   * La capacidad que faltaba, en `permiso_denegado`.
   *
   * La señal 3 del `10` § 1 agrupa por `detalle->>'capacidad'`, y sin este campo la consulta
   * devuelve una sola fila con la capacidad en nulo: se pierde justo lo que la señal quería decir,
   * que es **qué** permiso le falta a qué rol.
   */
  capacidad?: string;
  /**
   * La sección que se negó, en `seccion_denegada`.
   *
   * Campo propio por lo mismo que la acción es propia: una señal que agrupe por sección contesta
   * «¿a quién le falta qué pestaña?», que es otra pregunta que «¿a qué rol le falta qué capacidad?».
   */
  seccion?: string;
  /** La ruta (`MÉTODO /camino`) que se negó, en `fuera_de_su_cuenta`. Sin la consulta: el camino solo. */
  ruta?: string;
  /**
   * La organización a la que se cambió, en `organizacion_cambiada`.
   *
   * La señal 5 cuenta `count(distinct detalle->>'org_destino')` para detectar *"uso indebido de una
   * cuenta con acceso a todo"*. Sin este campo cuenta cero organizaciones distintas por usuario, y
   * un cero por falta de datos se lee como "nadie miró nada".
   */
  org_destino?: string | null;
  /** El cliente enfocado, en `cuenta_cambiada`. `null` = todos. */
  cuenta_destino?: string | null;
  /**
   * El link que se agregó o se sacó, en `enlace_rapido_creado` y `enlace_rapido_borrado`.
   *
   * Es una dirección de checkout pública, no un secreto: guardarla es lo que hace que el registro
   * pueda contestar **cuál** link cambió, y no solo que alguien tocó la lista.
   */
  enlace?: string;
  /**
   * La pieza de Creative del link, en `enlace_de_pieza_cargado` y `enlace_de_pieza_borrado`: el
   * nombre del anuncio normalizado, que no es un dato de nadie. Sin ella, `enlace` diría qué link
   * y no de qué pieza.
   */
  pieza?: string;
  /**
   * El cliente de esa pieza (`identidad.cuentas.id`), en `enlace_de_pieza_cargado` y `enlace_de_pieza_borrado` (el
   * nivel 3): dos clientes de una empresa pueden tener una pieza con el mismo nombre, y sin él las dos dejarían la
   * misma fila. Y el cliente del vínculo, en `closer_designado` (el usuario del CRM es de su subcuenta), y el del
   * puntaje y el Perfil, en `puntaje_elegido`, `puntaje_por_su_nombre` y `carpeta_del_perfil_elegida`.
   */
  cuenta?: string;
  /** El campo del CRM elegido como puntaje, en `puntaje_elegido`: su id en la subcuenta, que no es un dato de nadie. */
  campo?: string;
  /** La carpeta de campos del CRM, en `carpeta_del_perfil_elegida`: su id en la subcuenta. */
  carpeta?: string;
  /** El grupo del Perfil que se eligió para esa carpeta. `null` = no se muestra. */
  grupo?: string | null;
  /**
   * La campaña de Meta, en `funnel_de_campana_asignado` y `funnel_de_campana_quitado`: su
   * identificador, que no es un dato de nadie. Sin él, `funnel` diría qué funnel y no de qué campaña.
   */
  campana?: string;
  /** El funnel que se asignó, o el que se quitó (`leadform`, `profile` o `booking`). */
  funnel?: string;
  /**
   * La regla de un detector, en `umbral_firmado` (`ACQ-CPL-SOSTENIDO`), con el valor firmado y el
   * provisional que reemplaza: sin los dos, la fila diría que alguien firmó y no qué cambió.
   */
  regla?: string;
  valor?: number;
  provisional?: number;
  /**
   * En `resultado_registrado` (la `107`): el closer al que quedó acreditado (`null` = a quien lo registró), el contacto,
   * la salida y el monto (`null` = la salida no lo pide). Identificadores y una cifra: ni la nota ni el nombre.
   */
  closer?: string | null;
  contacto?: string;
  salida?: string;
  monto?: string | null;
}

/**
 * Audita una operación de ADMINISTRACIÓN. `actor` y `objetivo` son **obligatorios**.
 *
 * El `07` § 1 lo pide con esas palabras, y trae el caso real: *"los parámetros que dicen QUIÉN
 * HIZO ESTO van obligatorios y SIN VALOR POR DEFECTO: si mañana aparece un llamador nuevo, que no
 * compile hasta que diga quién es."* El defecto que documenta ocurrió con un parámetro que tenía
 * valor por defecto —el identificador de una persona real— y **todo** lo registrado, de cualquier
 * organización, quedó firmado por esa persona.
 *
 * Acá eso es un error de compilación: no hay valor por omisión que tapar.
 */
export async function auditarAdministracion(
  trx: Trx,
  fila: {
    accion: Extract<
      Accion,
      | 'organizacion_creada'
      | 'usuario_creado'
      | 'usuario_editado'
      | 'usuario_desactivado'
      | 'password_restablecida'
      | 'roles_asignados'
      | 'credenciales_cargadas'
      // Etapa 12 · el resto del ciclo de vida. El `Extract` es deliberadamente una lista y no
      // `Accion` entera: así una acción de autenticación —un `login_fallido`, por ejemplo— no se
      // puede registrar por esta puerta, que exige un actor y un objetivo que ahí no existen.
      | 'usuario_activado'
      | 'usuario_borrado'
      | 'organizacion_editada'
      | 'organizacion_borrada'
      | 'comision_configurada'
      // Etapa 14. Las dos exigen actor y objetivo, que es lo que esta puerta pide: quién designó y a
      // quién. En `closer_quitado` el objetivo es la persona que DEJA de ser closer.
      | 'closer_designado'
      | 'closer_quitado'
      /* Etapa 5.5. Exige actor y objetivo, que es lo que esta puerta pide: quién generó el secreto y
         para qué empresa. El objetivo es la empresa, igual que en `credenciales_cargadas`. */
      | 'aviso_secreto_generado'
      /* Los links rápidos. Exigen actor y objetivo, que es lo que esta puerta pide: quién lo
         cargó o lo sacó, y para qué empresa. El objetivo es la empresa, igual que en
         `credenciales_cargadas`: lo que se tocó es su configuración, no una persona. */
      | 'enlace_rapido_creado'
      | 'enlace_rapido_borrado'
      // El link manual de una pieza. Mismo objetivo que los links rápidos: la empresa.
      | 'enlace_de_pieza_cargado'
      | 'enlace_de_pieza_borrado'
      // El funnel de una campaña. Mismo objetivo que los links: la empresa.
      | 'funnel_de_campana_asignado'
      | 'funnel_de_campana_quitado'
      // La firma de un umbral. Mismo objetivo: la empresa, cuya configuración cambia.
      | 'umbral_firmado'
      // El nivel 3 · los clientes de una empresa. El objetivo es el cliente (la cuenta), y `orgId` su empresa.
      | 'cuenta_creada'
      | 'cuenta_editada'
      | 'cuenta_vinculada'
      // Las cuentas de un cliente final. El objetivo es la persona.
      | 'cuentas_asignadas'
      // El puntaje y el Perfil de un cliente. El objetivo es el cliente, y `detalle.cuenta` también.
      | 'puntaje_elegido'
      | 'puntaje_por_su_nombre'
      | 'carpeta_del_perfil_elegida'
      // «Conectar con Meta». El objetivo es el cliente para el que se conectó o al que se asignó la cuenta (o la
      // empresa, si conectó la empresa).
      | 'meta_conectada'
      | 'meta_desconectada'
      | 'meta_cuenta_asignada'
    >;
    actor: string;
    objetivo: string;
    orgId: string;
    detalle?: Omit<Detalle, 'objetivo'>;
  },
): Promise<void> {
  await auditar(trx, {
    accion: fila.accion,
    usuarioId: fila.actor,
    orgId: fila.orgId,
    detalle: { ...fila.detalle, objetivo: fila.objetivo },
  });
}

/**
 * Escribe una fila de auditoría.
 *
 * `trx` es **obligatorio** cuando hay una transacción en curso: el `07` § 0, regla 1, exige
 * que *"si una escritura falla, la respuesta lo dice"*, y el caso que hay que evitar es
 * "respondí 200 y el acceso no quedó registrado" — un éxito reportado que no ocurrió. Con la
 * auditoría dentro de la misma transacción que el `insert` de la sesión, o van las dos o no
 * va ninguna.
 */
export async function auditar(
  trx: Trx,
  fila: {
    accion: Accion;
    usuarioId?: string | null;
    orgId?: string | null;
    ip?: string | null;
    detalle?: Detalle;
  },
): Promise<void> {
  await trx
    .insertInto('auditoria_accesos')
    .values({
      accion: fila.accion,
      usuario_id: fila.usuarioId ?? null,
      org_id: fila.orgId ?? null,
      ip: fila.ip ?? null,
      detalle: fila.detalle ? JSON.stringify(fila.detalle) : null,
    })
    .execute();
}

/**
 * La misma cosa, en su propia transacción, para cuando no hay una en curso.
 *
 * Se usa en los caminos donde no hay nada más que escribir —un rechazo por freno, un
 * intento contra un correo inexistente— y ahí la falta de atomicidad no importa porque no
 * hay una segunda mitad que pueda confirmar.
 */
export async function auditarSuelto(fila: Parameters<typeof auditar>[1]): Promise<void> {
  await conIdentidad(async (db) => auditar(db, fila));
}
