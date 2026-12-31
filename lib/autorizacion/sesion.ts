// ADR-0301 — Toda operación llama al portero. INNEGOCIABLE.
//
// `resolverSesion(` y el contexto de la petición.
//
// ═══════════════════════════════════════════════════════════════════════════════
// ESTA PIEZA NO ESTÁ ESCRITA JUNTA EN NINGÚN DOCUMENTO
//
// El contrato sale de cruzar cinco: el 02 § 2 (la consulta, el SHA-256, la renovación
// deslizante), el 04 § 8 (`orgPropia` y `orgEfectiva`), el 03 § 4 y § 5 (los permisos
// efectivos y cómo los usa el portero), el 09 § 5 (los cuatro estados y su precedencia) y
// el 08 § 5.1 (el techo absoluto). Lo que sigue es ese cruce, con las decisiones que
// ninguno de los cinco toma marcadas como tales.
//
// El login —que CREA sesiones— es la Etapa 4. Esto solo las CONSUME.
// ═══════════════════════════════════════════════════════════════════════════════

import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import { conIdentidad } from '../datos/capa.ts';
import type { Alcance } from './secciones.ts';
import { CAPACIDADES_DEL_CLIENTE, SECCIONES_DEL_CLIENTE } from './cliente.ts';

/** El nombre de la cookie. El prefijo es parte del nombre, no un adorno (08 § 5.2). */
// El nombre de la cookie se define en `cookie.ts`, que no importa nada, y se REEXPORTA acá.
//
// La dirección de la dependencia se invirtió el día que `proxy.ts` necesitó el nombre: este
// archivo importa `kysely` y `lib/datos/capa.ts`, así que importarlo desde acá arrastraba `pg` y
// el agrupador de conexiones a un archivo que puede correr en el borde. El motivo completo está
// en `cookie.ts`.
//
// Se reexporta en vez de mover y actualizar los diez importadores: una única definición, y ningún
// cambio en los archivos que ya la pedían de acá.
export { COOKIE_SESION } from './cookie.ts';

/** Los cuatro estados, tal como los declara el `check` de `identidad.sesiones`. */
export type EstadoSesion =
  | 'activa'
  | 'pendiente_2fo'
  | 'debe_cambiar_password'
  | 'debe_configurar_2fo';

/**
 * El contexto de la petición: lo que el portero devuelve y lo que toda operación usa.
 *
 * Los nombres `estado`, `permisos`, `orgEfectiva`, `orgPropia` y `esRolDePlataforma` NO
 * son elegibles: son los que usa el 03 § 5 y el 04 § 8, y `EJECUCION` § 6 dice que *"los
 * nombres son las cadenas que buscan las pruebas […] un sinónimo rompe la prueba sin
 * romper el código, que es la peor combinación"*.
 *
 * Nótese que NO hay un booleano `debeCambiarPassword`. El 09 § 5 lo marca explícitamente
 * como *"la regla REEMPLAZADA"*: con un booleano por estado, cada estado nuevo agrega un
 * campo y el frontend maneja dos vocabularios. El estado es UN valor.
 */
/** Los dos temas. Es la misma lista que el `check` de la migración 019. */
export type Tema = 'oscuro' | 'claro';

export interface Contexto {
  sesionId: string;
  /** Cuando se creo la sesion. Lo necesita el tope de codigos del segundo factor. */
  creadaEl: Date;
  usuarioId: string;
  /**
   * El nombre del usuario. Lo necesita el pie del menú, que hasta la Etapa 11 decía
   * *"Francisco · Gerencia"* escrito a mano — el mismo nombre para todos los inquilinos.
   *
   * No cuesta una consulta: la que resuelve la sesión ya une `usuarios` para comprobar que
   * esté activo.
   */
  usuarioNombre: string;
  /**
   * El tema que eligió esta persona: `'oscuro'` o `'claro'` (`app/tema.ts`).
   *
   * Viaja con la sesión, y no en una petición aparte, por el mismo motivo que el menú: la misma
   * respuesta que ya se pide no cuesta un viaje más ni puede quedar vieja respecto del resto.
   */
  tema: Tema;
  estado: EstadoSesion;
  /** La organización a la que PERTENECE el usuario (04 § 8). */
  orgPropia: string;
  /**
   * La organización sobre la que está trabajando AHORA (04 § 8).
   *
   * Es el valor que recibe `conOrganizacion(`. Todo lo demás usa éste, nunca `orgPropia`.
   */
  orgEfectiva: string;
  /**
   * Nombre y estado de `orgEfectiva`. El nombre lo necesita el cartel permanente (03 § 3).
   *
   * `esPrincipal` se agregó en la Etapa 11 y no es decorativo: administrar empresas y usuarios
   * se hace **desde la principal**, y sin este dato la interfaz no puede saber si mostrar esas
   * pestañas. Deducirlo comparando el nombre con la cadena `'ARIA'` sería lo fácil y lo
   * frágil — el día que alguien renombre la organización, la pantalla cambia de comportamiento
   * sin que nadie toque una línea.
   */
  organizacion: {
    id: string;
    nombre: string;
    activa: boolean;
    zonaHoraria: string;
    esPrincipal: boolean;
  };
  /** Los permisos efectivos, calculados en esta petición. Nunca cacheados. */
  permisos: ReadonlySet<string>;
  /**
   * Qué pestañas ve esta persona, **además** de lo que su rol habilita.
   *
   * `{ restringido: false }` = ninguna restricción, y las filas de alcance se ignoran. Es lo que
   * expresa «el administrador está desbloqueado» sin que ningún `if` nombre un rol (`ADR-0302`): sale
   * de la bandera `secciones_restringidas` de la tabla de roles.
   *
   * Se calcula acá y no dentro de `exigir` por un motivo de arquitectura: `GET /api/auth/sesion` —el
   * endpoint que devuelve el menú— **no pasa por el portero**, usa `sesionOpcional`. Si el alcance
   * viviera en el portero, el menú tendría que filtrarse con otra fuente, y volveríamos a tener dos
   * listas que se desordenan una respecto de la otra.
   */
  alcance: Alcance;
  /**
   * Si el usuario tiene algún rol de plataforma.
   *
   * NO habilita ningún atajo en el portero —`EJECUCION` § 3 cerró que el rol de plataforma
   * tiene todas las capacidades cargadas en la tabla—. Lo único que decide es si se
   * respeta `sesiones.org_activa`.
   */
  esRolDePlataforma: boolean;
  /** ¿Está mirando una organización que no es la suya? Lo necesita el cartel permanente. */
  mirandoOtraOrganizacion: boolean;
  /** Compró y todavía no envió su Welcome (159): hasta entonces sólo entra a `/welcome` (paso 3c del portero). */
  welcomePendiente: boolean;
  /**
   * Los clientes de `orgEfectiva` que ve esta persona (el nivel 3: las cuentas), y el que tiene enfocado.
   *
   * `limitado` = es un CLIENTE FINAL: ve sólo sus cuentas (sin ninguna, nada), sólo sus pantallas y sólo con las
   * capacidades del cliente (`lib/autorizacion/cliente.ts`). Para todos los demás, `visibles` son los clientes de la
   * empresa que no están de baja, y `activa` el que eligió mirar, si alguno.
   */
  cuentas: CuentasDeLaSesion;
}

/** Un cliente que la sesión ve. Sin la subcuenta del CRM: eso no viaja con la sesión. */
export interface CuentaDeLaSesion {
  id: string;
  nombre: string;
  zonaHoraria: string;
  esPorOmision: boolean;
  estado: 'activa' | 'pausada';
  esPrueba: boolean;
  /** La cuenta de nivel 3 que creó la activación del Welcome de un comprador (145): no tiene GHL propio. */
  esDeComprador?: boolean;
}

export interface CuentasDeLaSesion {
  limitado: boolean;
  visibles: readonly CuentaDeLaSesion[];
  /** El cliente enfocado: uno de `visibles`, o `null` (todos). */
  activa: string | null;
}

/**
 * El hash del token de sesión. **SHA-256, no el hash lento de las contraseñas.**
 *
 * El 02 § 2 lo dice y explica por qué no es una inconsistencia: *"el token ya son 32 bytes
 * aleatorios, así que no hay diccionario que probar. El costo del algoritmo lento no
 * compraría nada y se pagaría en CADA PETICIÓN"*.
 *
 * Vive acá y no en `lib/datos/hash.ts` a propósito: si estuvieran juntas, la de las
 * contraseñas es la que alguien va a reusar por analogía, y eso son ~100 ms de CPU por
 * petición para cero beneficio.
 *
 * DECISIÓN QUE LA ESPECIFICACIÓN NO TOMA: la codificación es **hexadecimal**. Ningún
 * documento dice hex o base64 — y el que lo elija distinto en la Etapa 4 (que escribe) que
 * en la Etapa 3 (que lee) hace que NADIE pueda entrar. Falla ruidoso, pero desperdicia una
 * tarde. Por eso hay una sola función y las dos etapas la comparten.
 */
export function hashDeToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * ¿Todavía se puede abrir el Welcome de esta compra? La misma condición que `vigente()` (`lib/onboarding/enviar.ts`): la cuenta
 * que le vendió y su empresa siguen activas. Sin mirarla, el comprador de una cuenta en pausa quedaría encerrado: sin panel, y
 * con un Welcome que responde 404. Si el lead se borra, la fila del vínculo se va con él. Los dos nombres son literales del código.
 */
const SE_PUEDE_ABRIR = (compra: 'e' | 'cp', vendedora: 'org_vendedora_id' | 'org_id') => sql`exists (
  select 1 from identidad.cuentas v join identidad.organizaciones vo on vo.id = v.org_id
   where v.org_id = ${sql.ref(`${compra}.${vendedora}`)} and v.id = ${sql.ref(`${compra}.cuenta_vendedora_id`)}
     and v.estado = 'activa' and v.es_por_omision and vo.activa)`;

/**
 * Resuelve la sesión de una petición. Devuelve el contexto, o **nulo** si no hay sesión.
 *
 * "No hay sesión" agrupa tres cosas a propósito —no hay cookie, la fila no existe, venció
 * alguno de los dos plazos— porque hacia afuera son lo mismo. La distinción no la hace esta
 * función: la hace la RUTA (las dos de `SIN_SESION_REQUERIDA` responden 200; el resto, 401).
 *
 * **LO QUE NO HACE: tragarse errores.** Un `try { … } catch { return null }` alrededor de
 * esto convierte un parpadeo de la base en un 401 masivo —todos los usuarios expulsados a
 * la vez, y en los registros parece que a nadie le andaba la sesión—. Viola la regla 2 del
 * `07` § 0 (*"un valor nulo significa una sola cosa"*) y el `07` § 4 lo describe ya
 * ocurrido: *"sin internet la aplicación muestra el login en vez de decir que no pudo
 * preguntar"*. Si la base falla, esto LANZA, y el portero responde 503.
 */
export async function resolverSesion(token: string | undefined): Promise<Contexto | null> {
  if (!token) return null;

  const hash = hashDeToken(token);

  return conIdentidad(async (db) => {
    // Los DOS vencimientos van DENTRO de la consulta, no comparados en TypeScript.
    //
    // El 02 § 2 explica por qué, y es una trampa de las que solo aparecen en producción:
    // *"Filtrarla después, en el lenguaje, haría que el reloj del proceso decidiera si una
    // sesión vencida sigue valiendo. Con varios procesos —o con contenedores cuyos relojes
    // derivan— eso es un problema intermitente. En la consulta decide el reloj de la base,
    // que es uno solo."*
    //
    // Y el segundo vencimiento es el que se olvida: sin `expira_absoluto > now()` una
    // sesión usada a diario NUNCA VENCE, así que *"un token robado vive para siempre
    // mientras el ladrón lo siga usando"* (08 § 5.1). Todas las pruebas de login pasan
    // igual.
    //
    // `u.activo` es DEFENSA EN PROFUNDIDAD y una decisión que la especificación no toma:
    // el 05 § 6 dice que al desactivar un usuario se cierran sus sesiones, o sea que la
    // defensa es una ESCRITURA en otra operación. Si esa escritura falla o se olvida, el
    // usuario desactivado sigue trabajando hasta que la sesión venza, y nada avisa. Una
    // condición más acá cuesta cero y no depende de que otra operación haya salido bien.
    const fila = await db
      .selectFrom('sesiones as s')
      .innerJoin('usuarios as u', 'u.id', 's.usuario_id')
      .where('s.token_hash', '=', hash)
      .where('s.expira_el', '>', sql<Date>`now()`)
      .where('s.expira_absoluto', '>', sql<Date>`now()`)
      .where('u.activo', '=', true)
      .select([
        's.id as sesion_id',
        's.usuario_id',
        's.estado',
        's.org_activa',
        's.cuenta_activa',
        's.expira_el',
        's.creada_el',
        'u.org_id as org_propia',
        'u.nombre as usuario_nombre',
        'u.tema as tema',
        'u.limitado_a_cuentas as limitado',
      ])
      .executeTakeFirst();

    if (!fila) return null;

    // Los permisos efectivos, calculados EN ESTA PETICIÓN.
    //
    // El 03 § 4 es explícito sobre por qué no van en el token ni en la cookie: *"si a
    // alguien le quitan un permiso, seguiría teniéndolo hasta que su sesión venza"*. Con
    // sesiones de siete días, eso es una semana — y como el permiso quitado ya no se usa,
    // nadie reporta nada.
    //
    // La vista `usuarios_permisos` tiene `security_invoker = true`, así que las políticas
    // de las dos tablas que lee siguen aplicando. Sin eso correría con los permisos de su
    // dueño y devolvería TODO.
    const permisos = new Set(
      (
        await db
          .selectFrom('usuarios_permisos')
          .select('permiso')
          .where('usuario_id', '=', fila.usuario_id)
          .execute()
      ).map((p) => p.permiso),
    );

    // ¿Tiene algún rol de plataforma?
    //
    // DECISIÓN QUE LA ESPECIFICACIÓN NO TOMA. Ningún documento define cómo se calcula
    // `esRolDePlataforma`. Se usa la bandera `solo_principal`, que el 03 § 3 llama *"LA
    // BARRERA contra la escalada entre inquilinos"* y que un disparador de la base ya hace
    // cumplir — así que el dato es tan confiable como la barrera misma.
    //
    // Lo que está PROHIBIDO es la tercera vía, la que aparece sola: comparar
    // `clave === 'superadministrador'`. Funciona hoy y miente el día que exista un segundo
    // rol de plataforma, y es exactamente lo que `ADR-0302` busca en el código.
    // ── LAS DOS BANDERAS EN UNA SOLA CONSULTA ────────────────────────────────
    //
    // Antes esto preguntaba solo por `solo_principal`. Ahora trae también
    // `secciones_restringidas`, y los dos agregados son distintos a propósito:
    //
    //   · `bool_or(solo_principal)`  → basta UN rol de plataforma para serlo. Las capacidades SUMAN.
    //   · `bool_and(secciones_restringidas)` → basta UN rol NO restringido para no estar restringido.
    //
    // El segundo es el que sorprende y es el correcto por lo mismo que el primero: los roles solo
    // suman. Alguien con `administrador` **y** `usuario` tiene la unión de las capacidades; con
    // `bool_or` le estaríamos restando pestañas al rol de administrador, que es justo lo que la
    // migración 003 prohíbe. Con cero roles el agregado es nulo y da `false`, y da igual: sin roles no
    // hay capacidades y no hay ninguna sección que mostrar.
    const banderas = await db
      .selectFrom('usuarios_roles as ur')
      .innerJoin('roles as r', 'r.id', 'ur.rol_id')
      .where('ur.usuario_id', '=', fila.usuario_id)
      .select(({ fn }) => [
        fn<boolean | null>('bool_or', ['r.solo_principal']).as('plataforma'),
        fn<boolean | null>('bool_and', ['r.secciones_restringidas']).as('restringido'),
      ])
      .executeTakeFirst();
    const esRolDePlataforma = banderas?.plataforma === true;

    /* ── EL ALCANCE, y las filas se leen SOLO si hacen falta ──────────────────
     *
     * Sin restricción no se consulta nada: es una consulta menos por petición para todo el mundo menos
     * las personas restringidas. Y no se cachea, por el mismo motivo escrito arriba para los permisos:
     * *"si a alguien le quitan un permiso, seguiría teniéndolo hasta que su sesión venza"*. Quitar una
     * pestaña se ve en la petición siguiente.
     *
     * Cero filas con el rol restringido son **cero secciones**, y eso es deliberado: falla cerrado.
     * Ver el encabezado de `seccionesConAlcance`. */
    let alcance: Alcance = { restringido: false };
    if (banderas?.restringido === true) {
      const concedidas = await db
        .selectFrom('usuarios_secciones')
        .select('seccion')
        .where('usuario_id', '=', fila.usuario_id)
        .execute();
      alcance = { restringido: true, concedidas: new Set(concedidas.map((c) => c.seccion)) };
    }

    // LA FÓRMULA DEL 04 § 8, y el `?:` es la barrera entera:
    //
    //   orgEfectiva = (esRolDePlataforma y sesion.orgActiva) ? sesion.orgActiva : orgPropia
    //
    // Calcularla sin exigir `esRolDePlataforma` ES LA FUGA ENTRE INQUILINOS, y no lanza: la
    // consulta anda, devuelve filas, y son de otro cliente. El 04 § 8 lo dice al revés a
    // propósito: *"si alguien escribiera esa columna por otra vía —un script, un bug, una
    // migración— un usuario común seguiría trabajando en su propia organización: el valor
    // está ahí y el código no lo mira"*.
    const orgEfectiva =
      esRolDePlataforma && fila.org_activa ? fila.org_activa : fila.org_propia;

    const org = await db
      .selectFrom('organizaciones')
      .where('id', '=', orgEfectiva)
      .select(['id', 'nombre', 'activa', 'zona_horaria', 'es_principal'])
      // La empresa que le compró a ARIA (159): si le queda un Welcome por enviar, y si alguno ya la habilitó.
      .select([
        sql<boolean>`exists (select 1 from identidad.empresas_compradoras e where e.org_id = organizaciones.id and e.panel_cerrado and ${SE_PUEDE_ABRIR('e', 'org_vendedora_id')})`.as('le_falta'),
        sql<boolean>`exists (select 1 from identidad.empresas_compradoras e where e.org_id = organizaciones.id and not e.panel_cerrado)`.as('ya_abrio'),
      ])
      .executeTakeFirst();

    // Que `orgEfectiva` no exista es imposible por clave foránea, pero si pasara, devolver
    // "no hay sesión" escondería un defecto de integridad detrás de un login.
    if (!org) {
      throw new Error(
        `resolverSesion: la organización ${orgEfectiva} no existe. ` +
          'Es una violación de integridad referencial, no una sesión inválida.',
      );
    }

    /* ── EL NIVEL 3: los clientes que ve, y el que tiene enfocado ──────────────
     *
     * Se calcula en CADA petición, como los permisos: quitarle una cuenta a un cliente final se ve en la siguiente.
     * El cliente final ve sus filas de `usuarios_cuentas`, y sin ninguna, NINGUNA (`087`: el límite es un hecho
     * afirmado en la persona, no la presencia de filas). El enfocado vale sólo si está entre los visibles: una
     * `cuenta_activa` de otra organización, escrita por cualquier vía, se ignora. */
    const limitado = fila.limitado;
    const filasDeCuentas = await db
        .selectFrom('cuentas as c')
        .where('c.org_id', '=', orgEfectiva)
        .where('c.estado', '<>', 'baja')
        .$if(limitado, (q) =>
          q.where('c.id', 'in', db.selectFrom('usuarios_cuentas as uc').select('uc.cuenta_id').where('uc.usuario_id', '=', fila.usuario_id)),
        )
        .select(['c.id', 'c.nombre', 'c.zona_horaria', 'c.es_por_omision', 'c.estado', 'c.es_prueba'])
        .select((eb) =>
          eb
            .exists(eb.selectFrom('compradores as cp').select('cp.cuenta_id').whereRef('cp.org_id', '=', 'c.org_id').whereRef('cp.cuenta_id', '=', 'c.id'))
            .as('es_de_comprador'),
        )
        .select(sql<boolean>`exists (select 1 from identidad.compradores cp where cp.org_id = c.org_id and cp.cuenta_id = c.id and cp.panel_cerrado and ${SE_PUEDE_ABRIR('cp', 'org_id')})`.as('panel_cerrado'))
        .orderBy('c.es_por_omision', 'desc')
        .orderBy('c.alta_el')
        .orderBy('c.id')
        .execute();
    const visibles: CuentaDeLaSesion[] = filasDeCuentas.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      zonaHoraria: c.zona_horaria,
      esPorOmision: c.es_por_omision,
      estado: c.estado === 'pausada' ? 'pausada' : 'activa',
      esPrueba: c.es_prueba,
      esDeComprador: Boolean(c.es_de_comprador),
    }));
    const activa =
      fila.cuenta_activa !== null && visibles.some((c) => c.id === fila.cuenta_activa) ? fila.cuenta_activa : null;

    /* ── EL WELCOME PENDIENTE (159) ────────────────────────────────────────────
     *
     * UNA SOLA COMPRA ABIERTA DEJA PASAR. Quien compró dos veces sólo puede enviar el último Welcome (`/welcome` abre ése), así
     * que exigirlos todos lo dejaría afuera para siempre. Y una compra cuyo Welcome ya no se puede abrir no cuenta
     * (`SE_PUEDE_ABRIR`). Quien mira otra organización, o entra a un cliente, no es el comprador: nunca. */
    const welcomePendiente = limitado
      ? filasDeCuentas.length > 0 && filasDeCuentas.every((c) => c.panel_cerrado)
      : orgEfectiva === fila.org_propia && org.le_falta && !org.ya_abrio;

    await renovar(db, fila.sesion_id, fila.estado, fila.expira_el);

    return {
      sesionId: fila.sesion_id,
      creadaEl: fila.creada_el,
      usuarioId: fila.usuario_id,
      usuarioNombre: fila.usuario_nombre,
      /* Un valor que no sea uno de los dos NO se propaga: la base lo impide con un `check`, pero un
         entorno viejo —o una restauración a medias— podría traer otra cosa, y entonces el atributo
         del `<html>` no coincidiría con ninguna hoja y quedaría la paleta del prototipo sin que
         nadie entienda por qué. Ante la duda, el que la aplicación siempre tuvo. */
      tema: fila.tema === 'claro' ? 'claro' : 'oscuro',
      estado: fila.estado,
      orgPropia: fila.org_propia,
      orgEfectiva,
      organizacion: {
        id: org.id,
        nombre: org.nombre,
        activa: org.activa,
        zonaHoraria: org.zona_horaria,
        esPrincipal: org.es_principal,
      },
      // El cliente final conserva sólo las capacidades del cliente, y sólo sus pantallas: intersecciones, nunca
      // uniones (el alcance no habilita nada que el rol no habilite).
      permisos: limitado ? new Set([...permisos].filter((p) => CAPACIDADES_DEL_CLIENTE.has(p))) : permisos,
      alcance: limitado
        ? {
            restringido: true,
            concedidas: new Set(
              [...(alcance.restringido ? alcance.concedidas : SECCIONES_DEL_CLIENTE)].filter((s) => SECCIONES_DEL_CLIENTE.has(s)),
            ),
          }
        : alcance,
      esRolDePlataforma,
      mirandoOtraOrganizacion: orgEfectiva !== fila.org_propia,
      welcomePendiente,
      cuentas: { limitado, visibles, activa },
    };
  });
}

/**
 * Quién se puede guardar como AUTOR DE UN CAMBIO en una fila de `orgEfectiva`, o `null`.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ESTO NO ES UNA PRECAUCIÓN: CIERRA UN 500 QUE OCURRIÓ EN PRODUCCIÓN
 *
 * Dieciséis tablas atan su columna de «quién lo tocó» con una foránea COMPUESTA:
 *
 *     foreign key (org_id, actualizado_por) references identidad.usuarios (org_id, id)
 *
 * O sea que quien firma el cambio tiene que ser un usuario **de esa misma organización**. Es la
 * regla de aislamiento de siempre —una fila no puede apuntar a una persona de otro inquilino— y
 * está bien que exista.
 *
 * Pero un rol de plataforma trabajando sobre una subcuenta tiene `orgEfectiva` de la subcuenta y
 * `usuarioId` de la principal, así que ese par **no existe**: PostgreSQL rechaza con `23503`, nadie
 * lo atrapa, y sale un 500 sin diagnóstico.
 *
 * Medido el 2026-09-17 sobre la subcuenta `innat8`: cargar la clave de IA desde una cuenta de la
 * propia subcuenta funciona; desde un superadministrador de la principal da 500. Los cuatro
 * usuarios de la organización principal rompen igual. Nunca se había visto porque las credenciales
 * de cada subcuenta las había cargado siempre alguien de adentro.
 *
 * ── POR QUÉ `null` Y NO OTRA COSA ──────────────────────────────────────────
 *
 * Las alternativas son dos y las dos son peores. Aflojar la foránea a `usuarios(id)` rompe el
 * aislamiento que `ADR-0206` declara innegociable. Y rechazar la operación con un mensaje claro
 * sería honesto pero dejaría a un superadministrador sin poder hacer su trabajo.
 *
 * **Y no se pierde el rastro**, que es lo que hace aceptable el nulo: `identidad.auditoria_accesos`
 * registra al actor de verdad en cada una de estas operaciones, y esa tabla **no tiene ninguna
 * clave foránea** —comprobado— así que bajo delegación anota bien. La columna de la fila es una
 * comodidad para la pantalla; la auditoría es el registro.
 *
 * ── DÓNDE **NO** SE USA ESTO, Y ES DELIBERADO ──────────────────────────────
 *
 * Sólo vale para «quién tocó esta configuración» (`actualizado_por`, `resuelto_por`). **No** para
 * la autoría de contenido —`notas.autor_id`, `mensajes.autor_usuario_id`, `resultados.registrado_por`,
 * `tareas.creada_por`—, donde un nulo no es un dato faltante sino una nota sin autor o una venta
 * que no registró nadie. Esas siguen fallando bajo delegación, y está bien que se note: si un rol
 * de plataforma tiene que poder registrar ventas dentro de un inquilino es una decisión de
 * producto, no un defecto que se tape con un nulo.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
export function autorDelCambio(contexto: Contexto): string | null {
  return contexto.mirandoOtraOrganizacion ? null : contexto.usuarioId;
}

/** Cuánto dura la ventana deslizante, y a partir de cuándo vale moverla. */
const VENTANA_DIAS = 7;
const RENOVAR_SI_QUEDA_MENOS_DE_DIAS = 1;

/**
 * La renovación deslizante. **Es una escritura, y hay que decirlo.**
 *
 * Tres condiciones, y cada una tapa un agujero concreto del 02 § 2 y del 08 § 5.1:
 *
 * 1. **Solo si el estado es `activa`.** Sin esto, la primera petición a
 *    `POST /auth/2fo/verificar` extiende a siete días una sesión cuya identidad TODAVÍA NO
 *    SE PROBÓ. Nada falla.
 * 2. **Solo si queda menos de un día.** Renovar en cada petición no rompe nada: solo agrega
 *    una escritura por petición *"contra la tabla más consultada del sistema, para mover una
 *    fecha que casi siempre ya está lejos"*, y convierte la ventana deslizante en
 *    decoración. Se nota como lentitud, no como error.
 * 3. **Nunca toca `expira_absoluto`.** El techo duro es lo único que hace que un token
 *    robado no viva para siempre. Un `.set({ expira_el, expira_absoluto })` copiado del
 *    insert del login es exactamente cómo desaparece, en silencio.
 *
 * Y no hay cookie que reemitir: el 08 § 5.2 escribe la cookie SIN `Expires` —
 * `__Host-sesion=<token>; Path=/; HttpOnly; Secure; SameSite=Lax`— así que el único reloj
 * es el de la base y no hay dos plazos que puedan desincronizarse.
 */
async function renovar(
  db: Parameters<Parameters<typeof conIdentidad>[0]>[0],
  sesionId: string,
  estado: EstadoSesion,
  expiraEl: Date,
): Promise<void> {
  if (estado !== 'activa') return;

  const umbral = new Date(Date.now() + RENOVAR_SI_QUEDA_MENOS_DE_DIAS * 24 * 3600 * 1000);
  if (expiraEl > umbral) return;

  await db
    .updateTable('sesiones')
    .set({ expira_el: sql<Date>`now() + interval '${sql.lit(VENTANA_DIAS)} days'` })
    .where('id', '=', sesionId)
    .execute();
}
