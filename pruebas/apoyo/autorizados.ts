// La lista de archivos autorizados. UNA sola, UN solo nombre, en UN solo lugar.
//
// El 04 § 4 es explícito sobre por qué este archivo existe y no tres copias:
//
//   "UNA sola lista, UN solo nombre, y en UN solo lugar del código. Esta lista la usan
//    TRES pruebas distintas —la del portero, la del contexto y la del acceso sin
//    filtro—: si cada una tiene su propia copia, DIVERGEN y las tres pasan mientras el
//    archivo nuevo se escapa por la que no lo mira."
//
// El punto no es prohibir la escotilla —hace falta— sino que **agregarla sea un acto
// deliberado que aparece en un cambio que alguien revisa**, en vez de una decisión que
// se toma sola a las dos de la mañana con un "solo esta vez".

/**
 * Los archivos que pueden usar `conIdentidad(` — el acceso al dominio de identidad,
 * sin filtro de organización.
 *
 * El 04 § 4 nombra cuatro operaciones que legítimamente cruzan organizaciones, y
 * enseguida aclara que **hace falta menos de lo que parece**: de las cuatro, tres NO
 * necesitan leer datos de negocio sin filtro —las tareas programadas necesitan la
 * *lista* de organizaciones y después trabajan de una en una; el enrutador de eventos
 * consulta una tabla de identidad; el alta de organización escribe en `organizaciones`,
 * que tampoco es de negocio—. Queda solo el login.
 *
 * Rutas relativas a la raíz del repo, siempre con `/`.
 */
export const ARCHIVOS_AUTORIZADOS: readonly string[] = [
  // Mueve el alcance `auditoria` a `conversation` cuando el supervisor pasó a ser dos pestañas de
  // Conversation. Escribe en `identidad.usuarios_secciones`, que ES identidad, y por eso está acá.
  //
  // Y no podía ser una migración, que es lo que lo hace legítimo y no una comodidad: esa tabla
  // tiene `force row level security` sin política para `migrador`, así que desde una migración se
  // ven **cero filas** y un `update` informaría éxito sin tocar nada. Es el mismo argumento con el
  // que `scripts/organizacion-principal.mjs` está en esta lista.
  'scripts/mudar-auditoria.mjs',
  // Mide la respuesta de citas del CRM contra la subcuenta real para saber si trae un sello de
  // creación y cómo se llama. Necesita la LISTA de organizaciones, sus clientes activos y la credencial
  // de cada uno (el nivel 3) —identidad— y después trabaja de a un cliente: es el caso que el 04 § 4
  // nombra como legítimo, el mismo de `scripts/db.mjs verificar`.
  //
  // Y sólo hace `GET`: no escribe ni en el CRM ni en la base, y no imprime datos de nadie.
  'scripts/medir-cita.mjs',
  // Hermano del de arriba, y con el mismo argumento: mide contra la subcuenta real si el
  // identificador de usuario del CRM alcanza para saber que un mensaje lo escribió el agente, o si
  // hace falta guardar `source`. Necesita la lista de organizaciones, sus clientes activos y las
  // credenciales de cada uno —identidad— y después trabaja de a un cliente (el nivel 3). Sólo `GET`, y
  // no imprime ningún mensaje de nadie.
  'scripts/medir-mensaje.mjs',
  // El tercero de la familia, con el mismo argumento: mide si el CRM manda la atribución del
  // anuncio —`attributionSource`, las UTM, el `fbclid`— que el documento de arquitectura pide y que
  // el tipo del contacto no declara. Lee sus clientes activos y la credencial de cada uno (el nivel
  // 3), y trabaja de a un cliente. Sólo `GET`, y de esos campos imprime la FORMA y nunca el valor:
  // un `referrer` puede llevar el identificador de una persona adentro.
  'scripts/medir-contacto.mjs',
  // El cuarto, con el mismo argumento (2026-09-29): mide si alguna lectura del Ad Manager de
  // GoHighLevel trae la miniatura, el video o el link al post de cada anuncio, antes de conectar
  // Meta directo (`docs/2-departamentos/creative/15-LA-MINIATURA-Y-EL-VIDEO.md`). Lista de organizaciones, sus clientes
  // activos y la credencial de cada uno, y después de a uno. Sólo `GET`; claves y hosts, nunca valores, y una
  // clave con forma de secreto —`/integration` trae el token de la Página— se nombra y no se sigue.
  'scripts/medir-activos-en-ghl.mjs',
  // El quinto, con el mismo argumento (2026-10-26, ICP en cuadrantes · Q0): mide en la subcuenta de cada cliente el
  // campo `contact.cuadrante_de_clasificacion` —su id, tipo y opciones— y cuántos de los contactos más nuevos traen
  // cada una de las cuatro palabras. Sólo `GET`; un valor que no es una de las cuatro se cuenta por su largo, nunca se
  // imprime.
  'scripts/medir-cuadrante.mjs',
  // El relleno del cuadrante (2026-10-29, `docs/4-produccion/RELLENO-DEL-CUADRANTE.md`): lee de identidad la empresa
  // por su slug, sus clientes activos y, SÓLO con `--escribir`, la credencial de cada uno; después trabaja de a un
  // cliente con `conOrganizacion()`. Es el caso que el 04 § 4 nombra como legítimo. En seco no resuelve credenciales.
  'scripts/clasificar-calificados-viejos.mjs',
  // Define la función. Es el dominio de identidad entero.
  'lib/datos/capa.ts',
  // El sembrado de desarrollo escribe organizaciones y usuarios, que son identidad.
  // Está acá porque el propio 04 § 4 advierte que sin la exención "la prueba falla
  // sobre código correcto y se termina ignorando".
  'db/sembrado/organizaciones.ts',
  // Las empresas sintéticas de los agentes (AG4): crean empresas y personas, que son identidad. Sólo en
  // local, con la misma guarda que el sembrado de desarrollo.
  'db/sembrado/casos-de-los-agentes.ts',
  // La empresa `gamma` del nivel 3 (C6): crea la empresa, sus personas y el vínculo y la Conexión de sus
  // clientes, que son identidad. Sólo en local, con la misma guarda que el sembrado de desarrollo.
  'db/sembrado/nivel-3.ts',
  // El cerebro del Inicio (AG5): la llave de IA de la empresa se resuelve acá, en la ruta, y viaja como
  // dato. Nada bajo `lib/agentes/` importa la conexión de identidad.
  'app/api/executive/route.ts',
  // Las cajas del pie del cerebro (AG6), una por sección: lo mismo que la del Inicio. Al preguntar leen
  // además por qué el auditor no audita y el estado de las integraciones, también como dato.
  'app/api/acquisition/cerebro/route.ts',
  'app/api/creative/cerebro/route.ts',
  'app/api/conversion/cerebro/route.ts',
  'app/api/auditoria/cerebro/route.ts',
  'app/api/sales/cerebro/route.ts',
  'app/api/leads-portal/cerebro/route.ts',
  'app/api/setter/cerebro/route.ts',
  'app/api/closer/cerebro/route.ts',
  'app/api/analizadores/cerebro/route.ts',
  'app/api/tools/cerebro/route.ts',
  'app/api/fundaciones/cerebro/route.ts',
  // El Brief del closer (AG12): la llave de IA de la empresa, resuelta en la ruta, como el cerebro.
  'app/api/closer/brief/route.ts',
  // La evaluación real de los agentes lee la llave de IA de la organización principal, que es identidad.
  // Sólo en local, y sólo después del `--confirmo` con el número de pedidos.
  'scripts/evaluar-agentes.mjs',
  // La fase `verificar` lee las organizaciones para recorrerlas de una en una. Es
  // exactamente el caso que el 04 § 4 nombra como legítimo: las tareas programadas
  // "necesitan la LISTA de organizaciones, y después trabajar de una en una, abriendo el
  // contexto en cada vuelta como una petición normal". No lee datos de negocio sin
  // filtro.
  'scripts/db.mjs',
  // ── Etapa 3 ──────────────────────────────────────────────────────────────────
  // Resolver la sesión ES el dominio de identidad: `identidad.sesiones` no tiene columna de
  // organización, porque se busca por hash de token ANTES de saber quién es nadie. El rol
  // del inquilino no tiene ni `select` sobre esa tabla, así que esto no es una comodidad:
  // es el único camino que existe.
  'lib/autorizacion/sesion.ts',
  // Las tres operaciones de la propia sesión: leerla, borrarla, y cambiar la organización
  // activa del rol de plataforma. Las tres escriben o leen `identidad.sesiones`.
  'app/api/auth/sesion/route.ts',
  // La preferencia de tema de quien pide. Escribe UNA columna de `identidad.usuarios` y el `where`
  // es `contexto.usuarioId`, que sale de la cookie de sesión y no del cuerpo: no hay parámetro que
  // pueda nombrar a otra persona. No abre contexto de organización porque no toca ni una fila de
  // negocio — es una preferencia de quien mira, sobre sí mismo, y el rol del inquilino ni siquiera
  // tiene `select` sobre esa columna (sus privilegios en `usuarios` son POR COLUMNA).
  'app/api/auth/tema/route.ts',
  // La lista de usuarios de la organización efectiva. Es el caso que el 04 § 4 llama
  // legítimo y a la vez el más peligroso: acá el filtro por organización lo pone la consulta
  // A MANO (`where org_id = contexto.orgEfectiva`), porque la política de identidad para este
  // rol es `using (true)`. Es el único lugar del sistema donde olvidarse un `where` devuelve
  // filas de otra organización sin error — y por eso está en una lista que alguien revisa.
  'app/api/usuarios/route.ts',
  // ── Etapa 4 ──────────────────────────────────────────────────────────────────
  // El login. Es el caso que el 04 § 4 nombra como el ÚNICO que de verdad necesita la
  // escotilla: *"de las cuatro [operaciones que cruzan organizaciones], tres NO necesitan
  // leer datos de negocio sin filtro… Queda solo el login."* Y no puede ser de otra forma:
  // busca por correo, ANTES de saber a qué organización pertenece nadie.
  'app/api/auth/login/route.ts',
  // El registro de accesos. `auditarSuelto()` abre su propia transacción de identidad para
  // los caminos donde no hay nada más que escribir —un rechazo por freno, un intento contra
  // un correo inexistente—. `auditoria_accesos` es una tabla de identidad y la escritura no
  // tiene organización cuando el usuario no existe.
  'lib/autenticacion/auditoria.ts',
  // Las tres rutas del segundo factor. Escriben y leen `identidad.usuarios_segundo_factor`,
  // que es identidad pura: el secreto se busca por usuario, no por organización, y el rol del
  // inquilino no tiene ningún acceso a esa tabla.
  'app/api/auth/2fo/configurar/route.ts',
  'app/api/auth/2fo/confirmar/route.ts',
  'app/api/auth/2fo/verificar/route.ts',
  // ── Etapa 5 ──────────────────────────────────────────────────────────────────
  //
  // `lib/administracion/objetivo.ts` NO está en esta lista, y la comprobación de entradas muertas
  // lo demostró: la puse por costumbre y rompió la suite. No abre la escotilla — RECIBE la
  // transacción ya abierta. Que la lista rechace lo que no le corresponde es la mitad de su valor.
  //
  // El alta de organización. El 05 § 2 lo dice literal: *"es una de las pocas operaciones que
  // legítimamente corre SIN contexto de organización: la está creando. Si tu capa de aislamiento
  // lanza cuando no hay organización activa —y debería—, esta operación tiene que usar el acceso
  // sin filtro, y estar en la lista de autorizadas."*
  'app/api/admin/organizaciones/route.ts',
  // Las TRES operaciones que el 09 § 2 deja en identidad: *"quedan en el dominio de identidad solo
  // las tres operaciones que tocan credenciales: el alta (genera el hash de la temporal), el
  // restablecimiento y la asignación de roles."* Las tres filtran por `usuarioObjetivo()`.
  'app/api/admin/usuarios/route.ts',
  'app/api/admin/usuarios/[id]/restablecer-password/route.ts',
  'app/api/admin/usuarios/[id]/roles/route.ts',
  // Desactivar LEE identidad para contar administradores activos —`usuarios_roles` es inalcanzable
  // desde el inquilino— y ESCRIBE por el inquilino. Es una lectura en el otro dominio, no una
  // escritura: no hay una segunda mitad que pueda confirmar. La escritura sigue teniendo la red de
  // la política.
  'app/api/admin/usuarios/[id]/desactivar/route.ts',
  // El arranque del primer administrador. Corre SIN contexto de organización por el mismo motivo
  // que el alta de organización: es lo primero que existe. `EJECUCION` § 3 lo cerró como *"script
  // contra la base, no endpoint HTTP"*, así que nunca está expuesto.
  'scripts/arranque.mjs',
  // ── Etapa 6 ──────────────────────────────────────────────────────────────────
  // Las credenciales viven en `identidad.organizaciones_credenciales`, y el rol del inquilino no
  // tiene NINGÚN acceso a esa tabla —ni `select`—: es la tabla que guarda los secretos de todas las
  // organizaciones. El filtro por organización lo pone la consulta con `contexto.orgEfectiva`.
  'app/api/admin/credenciales/route.ts',
  // «Probar conexión» con Meta (Ajustes). Lee el token de Meta de la misma tabla de secretos, con el mismo filtro
  // `contexto.orgEfectiva`, y lo usa para tres lecturas a Meta: no escribe nada (`lib/meta/conexion.ts`).
  'app/api/admin/credenciales/meta/route.ts',
  // «Conectar con Meta» (Meta directo, M2). Las conexiones con Meta, sus cuentas publicitarias y el `state` del viaje
  // viven en `identidad` (`101`) y el inquilino no tiene ningún acceso a esas tablas: guardan tokens. Cada consulta
  // filtra por `contexto.orgEfectiva`; el canje, además, exige que el `state` sea de la misma sesión, persona y
  // organización. Ninguna escribe negocio; la asignación y el canje lo LEEN (M10: lo leído de Meta en otro cliente), y
  // por eso están también en `CRUZAN_LOS_DOS_DOMINIOS`.
  'app/api/admin/meta/route.ts',
  'app/api/admin/meta/conectar/route.ts',
  'app/api/admin/meta/canje/route.ts',
  'app/api/admin/meta/cuentas/[act]/route.ts',
  'app/api/admin/meta/conexiones/[id]/route.ts',
  // Cada escritura de la pasada de Meta (M10, el cierre de la revisión): relee en `cuentas_publicitarias_de_meta` si el
  // `act_` sigue asignado al cliente del ámbito, con la fila en `for share`, filtrando por `ambito.orgId`. No escribe
  // identidad; está también en `CRUZAN_LOS_DOS_DOMINIOS`.
  'lib/meta/loLeidoDeMeta.ts',
  // Los dos avisos de Meta (Meta directo, M6): encuentran las conexiones por el id en la app de quien firmó, que puede
  // tenerlas en varias organizaciones —por eso no filtran por una—, las revocan o las borran, y anotan el pedido de
  // borrado (`104`). Lo leído de negocio lo borra el recolector de Meta, con el ámbito de cada cliente. Y la página
  // pública del estado de un borrado, que sólo busca un pedido por el sha256 de su código.
  'app/api/meta/desautorizado/route.ts',
  'app/api/meta/borrado/route.ts',
  'app/meta/borrado/[codigo]/page.tsx',
  // El webhook de Fathom (la 116, 2026-11-13): la ÚNICA lectura de identidad es la organización principal y los correos
  // de sus usuarios, para saber quién es del equipo (y no el lead) y quién grabó. Sólo lectura, y DESPUÉS de comprobar
  // la firma: nada sin firma llega al agrupador de identidad. Está también en `CRUZAN_LOS_DOS_DOMINIOS`.
  'app/api/fathom/webhook/route.ts',
  // ── Etapa 8 ──────────────────────────────────────────────────────────────────
  // El portero, para emitir `permiso_denegado`. La auditoría es una tabla de identidad, y en el
  // paso 5 el portero ya resolvió la sesión — así que sabe de qué organización se trata y filtra
  // por ella. Y no puede ir por el dominio del inquilino: `auditoria_accesos` sí es alcanzable
  // desde ahí, pero el portero corre ANTES de que exista contexto de organización.
  'lib/autorizacion/portero.ts',
  // La sonda LEE identidad para obtener las dos organizaciones de control, y después abre el
  // contexto de cada una. Es el mismo caso que `scripts/db.mjs verificar`, y el 04 § 4 lo nombra
  // como legítimo: *"las tareas programadas necesitan la LISTA de organizaciones, y después
  // trabajar de una en una, abriendo el contexto en cada vuelta como una petición normal."*
  'lib/deteccion/sonda.ts',
  // Las dos organizaciones de control de la sonda. Escribe en `identidad.organizaciones`, que es el
  // mismo caso que el alta de organización (`app/api/admin/organizaciones/route.ts`) y que el
  // arranque: **está creando la organización**, así que no puede haber contexto de organización
  // todavía. El 05 § 2 lo nombra literal como uno de los casos que legítimamente corren sin él.
  //
  // No es un endpoint y nunca está expuesto: lo llaman `scripts/arranque.mjs` y el sembrado.
  'db/controles/sonda.ts',
  // La organización principal, contra el proveedor administrado. Mismo caso exacto que el alta
  // de organización y que el arranque: **está creando la primera organización**, así que no puede
  // haber contexto de organización todavía.
  //
  // Existe porque quedaba un hueco: las migraciones no pueden insertarla —`migrador` no tiene
  // política— y el sembrado, que sí sabe, se niega a correr contra un anfitrión remoto. Es un
  // guión, nunca un endpoint.
  'scripts/organizacion-principal.mjs',
  // ── Etapa 9 · Fundaciones ────────────────────────────────────────────────────
  //
  // Las rutas de ICP & Oferta que GASTAN: generar, conversar con el agente y rellenar. Usan la
  // escotilla para UNA cosa: leer la llave de IA de la organización, que vive en
  // `identidad.organizaciones_credenciales` —la tabla que guarda los secretos de todas las
  // organizaciones y sobre la que el rol del inquilino no tiene ni `select`—. Es el mismo caso que
  // `app/api/admin/credenciales/route.ts`, y el filtro por organización lo pone esa consulta a mano
  // con `contexto.orgEfectiva`.
  //
  // Todo lo demás —leer y escribir el estado— va por `conOrganizacion(` y la política de fila,
  // desde `lib/fundaciones/almacen.ts`, sobre `public.aria_cc_foundations`. Hasta el 2026-09-07 el
  // estado vivía en el almacén de ARIA-brain y estas rutas leían además el `cliente_id` del hub;
  // las de ESTADO estaban en esta lista por eso, y salieron: ya no usan la escotilla y abren el
  // contexto de su organización como cualquier otra ruta.
  'app/api/fundaciones/generar/route.ts',
  'app/api/fundaciones/conversar/route.ts',
  'app/api/fundaciones/rellenar/route.ts',
  // La mirada al mercado real, primera punta: pide al modelo el rubro del paso 1, así que resuelve
  // la llave de IA por la escotilla, como las tres de arriba. Su segunda punta
  // (`mercado/route.ts`) no está acá: no gasta tokens y abre `conOrganizacion(` como cualquiera.
  'app/api/fundaciones/mercado/preparar/route.ts',
  // ── Etapa 11 ─────────────────────────────────────────────────────────────────
  // Traer los contactos de GoHighLevel. Usa la escotilla para UNA cosa: leer el token y el
  // Location ID de cada cliente activo (el nivel 3: el del principal en
  // `identidad.organizaciones_credenciales`, el de los demás en `cuentas_credenciales` y `cuentas`) —
  // tablas de identidad sobre las que el rol del inquilino no tiene ni `select`, y con razón:
  // guardan los secretos de todas las organizaciones.
  //
  // El filtro por organización lo pone esa llamada A MANO, con `contexto.orgEfectiva`, igual
  // que `app/api/fundaciones/estado/route.ts`. Todo lo que ESCRIBE va por el otro camino
  // —`conOrganizacion(` y la política de fila— así que la escotilla no toca datos de negocio.
  'app/api/contactos/sincronizar/route.ts',
  // La ficha del contacto. Lee la credencial de GoHighLevel para refrescar ese contacto al
  // abrirla, que es exactamente el mismo caso que la sincronizacion de al lado: el token vive en
  // `identidad.organizaciones_credenciales`, una tabla sobre la que el rol del inquilino no tiene
  // ni `select`. Todo lo que ESCRIBE va por `conOrganizacion(` y la politica de fila.
  'app/api/contactos/[id]/route.ts',
  // El listado de organizaciones. Es la ÚNICA consulta del sistema que cruza organizaciones A
  // PROPÓSITO. Lo que la hace aceptable no es un `where`: es `organizaciones.listar`, que solo
  // tiene el rol de plataforma, comprobada por el portero una línea antes.
  //
  // `lib/administracion/organizaciones.ts` NO está en esta lista, y no es un olvido: recibe la
  // transacción por parámetro y no llama a `conIdentidad(` ni una vez. La comprobación de
  // entradas muertas de esta lista lo atrapó, y tiene razón — una entrada de más acá enseña a
  // leer la lista como decorativa.
  'app/api/admin/organizaciones/route.ts',
  // El catálogo de roles. Lee `identidad.roles`, que es de ese dominio. No cruza nada: los
  // roles globales no pertenecen a ninguna organización.
  'app/api/admin/roles/route.ts',
  // ── Las rutas de la pantalla `tools` que gastan ─────────────────────────────
  //
  // Gemelas de las tres de Fundaciones y por el mismo motivo: leen la llave de IA de la fila de
  // credenciales, que el rol del inquilino no puede ni mirar, con el filtro puesto a mano. El
  // estado va por `conOrganizacion(` desde el almacén. `tools/estado` salió de esta lista el
  // 2026-09-07 junto con `fundaciones/estado`.
  'app/api/tools/generar/route.ts',
  'app/api/tools/conversar/route.ts',
  'app/api/tools/rellenar/route.ts',
  // El análisis con IA del Espía de Anuncios. Lee UNA columna de `organizaciones_credenciales` —la
  // llave de IA cifrada— que es una tabla de identidad sobre la que el rol del inquilino no tiene ni
  // `select`. Los anuncios no salen de esta base: se los pide al backend de scraping con el
  // `org_id` de la sesión. El filtro por organización lo pone esa consulta a mano.
  'app/api/tools/espia/route.ts',
  // Subir leads seleccionados al CRM. Lee el Private Integration Token del cliente elegido por
  // identidad —las credenciales son inalcanzables desde el rol del inquilino— con
  // `resolverAccesoAGhl`, exactamente como la ruta de mensajes. El filtro por organización lo
  // pone la propia función con `contexto.orgEfectiva`.
  'app/api/tools/leads/enviar/route.ts',
  // Los Analizadores. Las cinco leen `organizaciones_credenciales` —la llave de IA, y la de tl;dv las
  // que descubren— con los resolvedores de siempre y `contexto.orgEfectiva`. Siguen el patrón del
  // Espía: la ruta resuelve la llave y NO abre `conOrganizacion(`; el trabajo de negocio lo hace
  // `lib/analizadores/`, con transacciones cortas que no quedan abiertas mientras piensa el modelo.
  // `estado/` solo lee si las llaves están cargadas, nunca su valor.
  'app/api/analizadores/estado/route.ts',
  'app/api/analizadores/llamadas/[id]/analizar/route.ts',
  'app/api/analizadores/llamadas/[id]/ficha/route.ts',
  'app/api/analizadores/manual/route.ts',
  'app/api/analizadores/sincronizar/route.ts',
  //
  // ── EL PROXY DEL SCRAPER SALIÓ DE ESTA LISTA, Y VALE DECIR POR QUÉ ──────────
  //
  // `app/api/tools/scrape/route.ts` estuvo acá mientras el monedero de leads vivía en una base
  // ajena indexada por `fundaciones_cliente_id`: para saber de quién era el saldo había que
  // leer la fila de credenciales de la organización, que el rol del inquilino no puede mirar.
  //
  // Con `006_aria_cc_scraper.sql` el monedero pasó a esta base y su llave es `org_id`, que el
  // portero ya entrega en `contexto.orgEfectiva`. La ruta dejó de necesitar identidad, así que
  // la entrada quedó MUERTA — y la comprobación de entradas muertas de
  // `10-arquitectura.test.ts` la habría delatado, que es exactamente para lo que está: *"una
  // autorización que ya no hace falta queda habilitando algo que nadie va a volver a mirar"*.
  //
  // Lo mismo va a pasar con las dos de arriba cuando Fundaciones lea de `aria_cc_foundations`
  // por `org_id`. Si alguien vuelve a agregar el proxy acá, es señal de que algo se reatipó al
  // hub y hay que preguntar por qué.
  // ── Etapa 13 · el chat ───────────────────────────────────────────────────────
  //
  // Mandar un mensaje. Lee el token de GoHighLevel por identidad, exactamente como las dos de
  // arriba, y escribe la fila del mensaje por `conOrganizacion(` y la política de fila.
  'app/api/contactos/[id]/mensajes/route.ts',
  // Los PORCENTAJES DE COMISIÓN. Lee `identidad.usuarios` para comprobar que la persona a la que se
  // le fija el porcentaje es de esta empresa, y tiene que ser por identidad y no por el inquilino:
  // `usuarioObjetivo(` selecciona `es_admin_principal`, y el rol del inquilino tiene concedidas cinco
  // columnas de esa tabla y ésa no es una. Medido a golpes: la versión anterior falló con
  // «permission denied for table usuarios».
  //
  // La escritura va entera por `conOrganizacion(`, incluida la fila de auditoría — que puede ir por el
  // inquilino porque la migración 005 le da `insert` con una política que exige que `org_id` sea el de
  // la sesión. Eso es mejor que auditar por identidad: **la comisión y su rastro van en la misma
  // transacción**, así que no existe el estado «se cambió el porcentaje y no quedó registrado quién».
  'app/api/admin/comisiones/route.ts',
  // QUIÉN ES EL CLOSER. Lee de identidad **quiénes pueden serlo**, y ahí no hay alternativa: la
  // condición son capacidades y secciones concedidas, y las tres fuentes que lo dicen —la vista
  // `usuarios_permisos`, `usuarios_roles` y `usuarios_secciones`— solo las alcanza `app_identidad`.
  // El rol del inquilino no las tiene concedidas.
  //
  // Y esa lectura no es una comodidad: es la que hace cumplir la regla de que un administrador no
  // pueda ser closer. Sin ella el endpoint solo podría comprobar que el usuario existe, y un
  // administrador existe — mandaría su propio identificador en el cuerpo y quedaría designado.
  //
  // La escritura va entera por `conOrganizacion(`, incluida la auditoría, por el mismo motivo que
  // arriba: la designación y su rastro en la misma transacción.
  'app/api/admin/closer/route.ts',
  // Los usuarios de la subcuenta de GoHighLevel, para vincular a cada closer con el suyo.
  //
  // **Qué queda a medias si algo falla: nada.** Es un `GET` que no escribe una sola fila. Abre
  // identidad para dos cosas de la misma tabla y en la misma transacción —el token del CRM y el
  // identificador del agente de IA, que vive en la fila de al lado— y después habla con el
  // proveedor. No toca `negocio` ni una vez, así que no hay dos dominios que cruzar.
  'app/api/admin/closer/usuarios-crm/route.ts',
  // Avanzar. Lee el token para avisarle al CRM qué resultado se registró, y esa era la ÚNICA
  // escritura al CRM de todo el sistema hasta que apareció la de abajo. Todo lo que escribe en la
  // base va por `conOrganizacion(`.
  'app/api/contactos/[id]/avanzar/route.ts',
  /* ── Etapa 13 · resolver una intervención ─────────────────────────────
   *
   * Lee el token por el mismo motivo que Avanzar y para la operación simétrica: **quitarle al CRM
   * las etiquetas que tienen pausado al agente**. Es la segunda escritura al CRM del sistema.
   *
   * Y la lectura es la mínima: `resolverAccesoAGhl` de SU propia organización, la que el portero ya
   * resolvió. No hay ninguna consulta sin filtro. Todo lo que escribe en la base va por
   * `conOrganizacion(`, dentro de `resolverLaIntervencion`. */
  /* ── Etapa 13 · la pantalla del técnico ───────────────────────────────
   *
   * Lee `resolverAccesoAlAuditor` de SU propia organización —la que el portero ya resolvió— para
   * saber si esta empresa audita, que es el primero de los tres estados de las tarjetas. No hay
   * ninguna consulta sin filtro, y **la pantalla no escribe nada**: es un `GET`. */
  'app/api/auditoria/route.ts',
  'app/api/contactos/[id]/resolver/route.ts',
  /* ── Etapa 5.5 · el aviso del CRM ───────────────────────────────────
   *
   * Usa `conIdentidad(` para DOS lecturas, y ninguna es un descuido:
   *
   *   1. buscar la empresa por el **hash de su secreto**. Es la llave de atribución: sin esta
   *      lectura no hay forma de saber de quién es el aviso, y la alternativa —sacarla del cuerpo
   *      del webhook— es la fuga que la plataforma anterior tenía, porque el cuerpo lo controla
   *      quien manda el evento;
   *   2. resolver su acceso al CRM, para poder releer el contacto y su territorio.
   *
   * Las dos son de solo lectura y las dos van ANTES de escribir nada. */
  'app/api/avisos/crm/route.ts',
  // Traer las citas del calendario. Mismo motivo para el token —el de cada cliente activo, con su
  // subcuenta—, y **no llama a `conOrganizacion(` en el manejador**: es una cáscara que delega en
  // `lib/negocio/citas.ts`, que lo abre para cada una de sus escrituras. Estar acá lo exime también
  // de `ADR-0202`, así que queda dicho dónde vive el contexto: en `barrerCitas(`, que recibe el ámbito
  // de UN cliente por parámetro (`traerDeCadaCliente`) y nunca lo deduce.
  //
  // La cáscara existe por lo mismo que la de la ingesta: el barrido hace diez llamadas contra un
  // servicio ajeno, y sostener una transacción mientras tanto retendría una conexión del agrupador
  // todo ese rato.
  'app/api/closer/agenda/refrescar/route.ts',
  // Las TAREAS PROGRAMADAS. Mismo motivo para el token, y uno propio además: necesita **la lista de
  // organizaciones**, que es la única consulta del sistema que cruza organizaciones a propósito.
  //
  // Las dos cosas viven en identidad: `identidad.organizaciones_credenciales` es una tabla sobre la
  // que el rol del inquilino no tiene ni `select`, y la lista de empresas por definición no puede
  // filtrarse por una organización. Estar acá lo exime también de `ADR-0202`, así que queda dicho
  // dónde vive el contexto de inquilino: en `ingerirMensajes(` y `barrerCitas(`, que reciben la
  // organización por parámetro y nunca la deducen, y en el bucle de `barrerTodo(`, que abre
  // `conOrganizacion(` una vez por empresa y una vez por sello.
  //
  // `resolverAccesoAGhl` se llama UNA VEZ POR EMPRESA, no con una consulta que traiga todas las
  // credenciales juntas. Esa consulta sería más rápida y sumaría un cuarto lugar donde el filtro por
  // organización lo pone una consulta escrita a mano — y olvidarse un `where` ahí entrega el token de
  // una empresa a otra sin ningún error.
  'app/api/cron/route.ts',
  // El ciclo de ingesta. Mismo motivo para el token —el de cada cliente activo—, y **no llama a
  // `conOrganizacion(` en el manejador**: es una cáscara que delega en `lib/negocio/ingesta.ts`, que
  // lo abre para cada una de sus tres transacciones cortas. Está acá por el token, y estar acá lo
  // exime también de `ADR-0202` — así que queda dicho dónde vive el contexto: en `ingerirMensajes(`,
  // que recibe el ámbito de UN cliente por parámetro (`traerDeCadaCliente`) y nunca lo deduce.
  //
  // La cáscara existe porque el candado NO puede vivir en una sola transacción: un ciclo hace
  // hasta trece llamadas contra un servicio ajeno, y sostener la transacción mientras tanto
  // retendría una conexión del agrupador todo ese rato.
  'app/api/mensajes/ingesta/route.ts',
  // ── Etapa 12 ─────────────────────────────────────────────────────────────────
  //
  // Editar y borrar una empresa. Es el caso simétrico del alta: la política del inquilino sobre
  // `identidad.organizaciones` es `id = app.org_id`, o sea que desde el inquilino solo se puede
  // tocar la organización PROPIA — y esto es exactamente lo contrario, el rol de plataforma
  // administrando una empresa que no es la suya.
  //
  // Lo que lo hace aceptable no es un `where`: es que `organizaciones.editar` y
  // `organizaciones.borrar` las tiene solo el rol de plataforma, comprobado por el portero una
  // línea antes. El reparto del catálogo le niega al administrador la familia entera.
  'app/api/admin/organizaciones/[id]/route.ts',
  // ── Etapa 12 · el alta de los Clientes High Ticket ───────────────────────────
  //
  // Crea organizaciones y usuarios, así que corre SIN contexto de organización — el mismo caso que
  // `scripts/arranque.mjs` y que el alta de organizaciones de arriba, y el `05` § 2 lo nombra
  // literal: *"es una de las pocas operaciones que legítimamente corre SIN contexto de
  // organización: la está creando."*
  //
  // No es un endpoint: `EJECUCION` § 3 cerró que el alta de administradores es *"script contra la
  // base, no endpoint HTTP"*, así que nunca está expuesto. Corre a mano, y por omisión no escribe.
  'scripts/altas-high-ticket.mjs',
  /* ── La carga inicial de los links de cobro ──────────────────────────────────
   *
   * Usa `conIdentidad(` para DOS lecturas y ninguna escritura: buscar la empresa por su slug, y a
   * quién atribuirle la carga. Las dos son de `identidad`, que el inquilino no alcanza, y las dos
   * corren antes de saber sobre qué organización se va a trabajar — que es justo el caso que el
   * `04` § 4 nombra como legítimo.
   *
   * Lo que ESCRIBE no pasa por acá: los links entran por `conOrganizacion(`, o sea por la misma
   * política de RLS que pasaría una petición de esa empresa. Es la mitad que importa — cargar links
   * de cobro sin contexto de organización es exactamente el defecto que esta lista persigue.
   *
   * Y no es un endpoint: corre a mano, y por omisión no escribe. */
  'scripts/enlaces-rapidos.mjs',
  // ── El Panel de Monitoreo ────────────────────────────────────────────────────
  //
  // Lee la LISTA de organizaciones y nada más. Es literalmente el caso que el 04 § 4 nombra como
  // legítimo —*"necesitan la lista de organizaciones, y después trabajar de una en una, abriendo
  // el contexto en cada vuelta como una petición normal"*— y es exactamente lo que hace: el
  // consumo de cada empresa sale por `conOrganizacion(`, o sea por la misma política de RLS que
  // pasaría una petición de esa empresa.
  //
  // Lo que NO hace, y es la mitad que importa: **no lee ni una fila de negocio por esta puerta.**
  // Si lo intentara, el rol de identidad no tiene el privilegio y fallaría fuerte y a la vista,
  // que es la propiedad que hace que esta escotilla sea aceptable.
  'app/api/monitoreo/route.ts',
  // El detalle de UNA empresa del panel. Lee identidad para UNA cosa: comprobar que el
  // identificador pedido corresponde a una empresa real —y no a una de las dos organizaciones de
  // control de la sonda—. Todo lo demás sale por `conOrganizacion(`. Usa `listarOrganizaciones`,
  // la misma función que la tabla, para que la exclusión de las de control sea la MISMA: dos
  // listas que tienen que coincidir son dos listas que se desincronizan.
  'app/api/monitoreo/[orgId]/route.ts',
  // El Panel de Incidentes. La misma escotilla que el de Monitoreo: identidad para la LISTA de
  // empresas y para los NOMBRES de quienes vieron cada incidente; los incidentes salen por
  // `conOrganizacion(`, con la RLS de cada empresa.
  'app/api/incidentes/route.ts',
  // El tablero de Negocios (el nivel 3). La misma escotilla que Incidentes: identidad para la configuración y los
  // nombres de todas las empresas y sus clientes (`leerLaConfiguracion`, sólo presencias), y la foto por
  // `conOrganizacion(` de la principal, que es su dueña. Lo acota `negocios.ver`, que sólo tiene el superadministrador,
  // más `esDeLaPrincipal` antes de abrir identidad.
  'app/api/negocios/route.ts',
  // ── El nivel 3 · vincular un cliente con su subcuenta del CRM ──────────────────
  //
  // Escribe `crm_cuenta_id` y `es_prueba` de una cuenta, que el inquilino no puede escribir a propósito (`086`): una
  // empresa que pudiera elegir su location podría ocupar la de otra. Lo acota la capacidad `cuentas.vincular`, que
  // sólo tiene la plataforma, más `esDeLaPrincipal` una línea después del portero; y el `update` nombra la
  // organización además del id.
  'app/api/admin/cuentas/[id]/vinculo/route.ts',
  // La lista de chequeo en vivo de Ajustes › Clientes (C6 · D5): lee de identidad si cada cliente tiene su conexión
  // cargada —sólo presencias, `is not null`, nunca un valor (`leerLosClientesDe`)—, porque el rol del inquilino no tiene
  // ni `select` sobre las credenciales. La empresa va en el `where` y la elige `empresaDestino` después del portero
  // (`cuentas.ver`): la de la sesión, o —sólo la plataforma— la que pide con `orgId`. El alta de ese archivo no la usa.
  'app/api/admin/cuentas/route.ts',
  // La conexión de un cliente que no es el principal: su token y su calendario del CRM, su Meta y el secreto de su
  // aviso, en `identidad.cuentas_credenciales`. La misma escotilla que `app/api/admin/credenciales/route.ts`, con su
  // misma capacidad (`credenciales.ver`/`.editar`); el cliente se busca por (organización efectiva, id) antes de
  // escribir, y uno de otra empresa es 404.
  'app/api/admin/cuentas/[id]/conexion/route.ts',
  // Las cuentas de un cliente final: `usuarios_cuentas` sólo la escribe identidad. La persona sale de
  // `usuarioObjetivo(`, acotada a la empresa de la sesión, y las cuentas se comprueban de esa misma empresa antes de
  // escribir; la clave foránea compuesta lo repite en la base.
  'app/api/admin/usuarios/[id]/cuentas/route.ts',
  // El foco de la sesión en un cliente: escribe la fila de la PROPIA sesión, como el cambio de empresa
  // (`app/api/auth/sesion/route.ts`). El cliente se comprueba contra los que la sesión ve.
  'app/api/auth/cliente/route.ts',
  // El estado de la integración de GoHighLevel en el panel de ARIA MCP (F0): las credenciales sólo las lee identidad.
  // Devuelve sólo el estado (`integracionDeLasCuentas`), nunca el token ni su vista previa, y sólo de las cuentas que la
  // sesión ve (el cliente final, las suyas), después del portero (`mcp.usar`).
  'app/api/panel-mcp/integracion/route.ts',
  // Probar esa integración contra GoHighLevel (tanda C, 2026-12-16): descifra el token con `resolverAccesoAGhl` sólo
  // para hacer la llamada, sin devolverlo ni escribir nada, y sólo de una cuenta que la sesión ve.
  'app/api/panel-mcp/integracion/probar/route.ts',
  // La página de captación de cada cuenta (147, 2026-12-21): lee y escribe `identidad.cuentas.pagina_de_captacion`, sólo
  // de una cuenta que la sesión ve y con la organización en el `where`, como el vínculo de la subcuenta. No toca negocio.
  'app/api/panel-mcp/captacion/route.ts',
  // Las preguntas del Welcome (149, 2026-12-22): lee y escribe `identidad.organizaciones.preguntas_del_welcome`, sólo de la
  // empresa que la sesión está mirando y nunca de la principal. No toca negocio.
  'app/api/panel-mcp/preguntas/route.ts',
  // «¿Está todo listo?» de una cuenta (tanda E, 2026-12-16): lee de identidad las conexiones y el acceso a GHL (que
  // descifra el token sólo para probarlo, sin devolverlo), de una cuenta que la sesión ve; no escribe nada.
  // La usan el panel y la lista de empresas de ARIA; quién puede y qué cuenta lo comprueba cada ruta antes.
  'lib/panelMcp/requisitos.ts',
  // «Revisar» de la lista de empresas (2026-12-23): sólo la plataforma. Busca la cuenta dentro de la empresa de la dirección.
  'app/api/admin/organizaciones/[id]/revisar/route.ts',
  // Traer de GHL al lead antes de abrir su corrida (tanda E): resuelve el acceso de la cuenta de la conexión del MCP.
  'lib/mcp/asegurarElContacto.ts',
  // El onboarding del comprador de una empresa (tanda F): lee de identidad la cuenta y su acceso a GHL (descifra el token
  // sólo para escribir los campos del contacto y sumar la etiqueta), de la cuenta vendedora del vínculo de la sesión
  // (desde la tanda G; antes, la del token firmado del enlace).
  'lib/onboarding/enviar.ts',
  // Si el comprador ya agendó (156): lo mismo, el acceso a GHL de la cuenta vendedora, sólo para leer sus citas.
  'lib/onboarding/agenda.ts',
  // El formulario de cliente (153): lee de identidad la cuenta de la empresa de la sesión y su acceso a GHL (descifra el
  // token sólo para crear o leer al contacto, escribir los campos del pago y sumar la etiqueta). Y el test de ARIA, con la
  // cuenta de la conexión del MCP, sólo para sumar `research-iniciar`.
  'lib/formCliente/enviar.ts',
  // Arrancar a un agente con su etiqueta (2026-12-28): lee el acceso a GHL de la cuenta del lead, y nada más.
  'lib/ghl/dispararConEtiqueta.ts',
  // El Welcome de la sesión (tanda G, G2): lee de identidad el vínculo del comprador (`compradores`, 145) para las cuentas
  // que la sesión ya ve, y el de su empresa si le compró a ARIA (`empresas_compradoras`, 152). Sólo lee: el propio y, para
  // mirarlo, el del cliente al que entraron ARIA o la empresa, o el de la empresa a la que entró ARIA.
  'lib/welcome/vinculo.ts',
  // Los clientes de la empresa en el panel (2026-12-23): lee el vínculo de compra de las cuentas que la sesión ya ve.
  'lib/panelMcp/clientes.ts',
  // Quién compró y no llenó su Welcome (2026-12-31): lee qué leads de la empresa de la sesión ya activaron su acceso.
  'lib/panelMcp/pendientesDelWelcome.ts',
  // Cargar la integración de la cuenta de un cliente (2026-12-23): su token, su subcuenta y su Fathom, en
  // `cuentas_credenciales` y `cuentas`. Sólo la cuenta que la ruta comprobó entre las del panel de la sesión, con la
  // organización en cada `where`; la subcuenta, sólo si su token la abre en GoHighLevel (o si es ARIA).
  'lib/panelMcp/integracionDelCliente.ts',
  // La activación del Welcome del comprador (tanda G, 145): crea en identidad la cuenta de nivel 3, el usuario limitado a
  // ella, el vínculo con el lead, la auditoría y la sesión, en una transacción. Si vendió ARIA (152), lo que crea es la
  // empresa del comprador y su administrador. Sólo para la empresa, la cuenta y el lead que dice el token firmado
  // (comparado en la ruta antes de tocar la base), y sólo si siguen activos.
  'lib/welcome/activar.ts',
  // ── El ARIA MCP (Paso 1): las cinco tablas de la 130 son de identidad ──
  // El endpoint del MCP valida el token contra las conexiones y anota cada llamada; las herramientas corren aparte,
  // como inquilino, en `lib/mcp/ejecutar.ts`.
  'app/api/mcp/route.ts',
  // El servidor de autorización: clientes, pedidos, canje de códigos y tokens, revocación.
  'app/api/oauth/registrar/route.ts',
  'app/api/oauth/autorizar/route.ts',
  'app/api/oauth/token/route.ts',
  'app/api/oauth/revocar/route.ts',
  // La pantalla /conectar: lee el pedido y las cuentas conectables de la sesión (después del portero, `mcp.usar`), y
  // aprueba con el código del segundo factor si la persona lo tiene.
  'app/api/oauth/pedido/[id]/route.ts',
  'app/api/oauth/aprobar/route.ts',
  // El panel: las conexiones de las cuentas que ve la sesión (y desconectar), y los agentes con su estado.
  'app/api/panel-mcp/conexiones/route.ts',
  'app/api/panel-mcp/conexiones/[id]/route.ts',
  'app/api/panel-mcp/agentes/route.ts',
  // El Paso 2: las instrucciones y skills de los agentes, que sólo ve identidad. Sólo ARIA (`mcp.administrar` y
  // `esDeLaPrincipal`): la lista, la subida, la historia, el texto, restaurar y borrar.
  'app/api/panel-mcp/aria/documentos/route.ts',
  'app/api/panel-mcp/aria/documentos/[id]/route.ts',
  'app/api/panel-mcp/aria/versiones/[id]/route.ts',
  'app/api/panel-mcp/aria/adaptar/route.ts',
];

/**
 * Los archivos que pueden tocar LOS DOS dominios en un mismo archivo.
 *
 * El 09 § 6 dice por qué esto necesita vigilancia: "una operación que escribe en los dos
 * dominios NO PUEDE SER ATÓMICA. Son dos transacciones distintas; una puede confirmar y
 * la otra fallar. Y si la segunda mitad falla, la respuesta —a menos que alguien lo haya
 * pensado— va a decir que todo salió bien, porque la primera mitad funcionó. Es
 * exactamente UN ÉXITO REPORTADO QUE NO OCURRIÓ."
 *
 * `PRUEBAS.md` dice que estos archivos "se revisan a mano". Eso no es una prueba, así que
 * acá está como lista blanca instantánea: un archivo nuevo en la intersección rompe la
 * suite hasta que alguien lo agregue a propósito. Es la misma forma que el 04 § 4
 * defiende para la escotilla.
 */
export const CRUZAN_LOS_DOS_DOMINIOS: readonly string[] = [
  /* Los clientes de la empresa en el panel (2026-12-23). **Qué queda a medias si la segunda mitad falla: NADA**: sólo lee.
     De identidad, el vínculo de compra; de negocio, si el Welcome empezó o se envió. Si una falla, la ruta responde el
     error y no una lista a medias. */
  'lib/panelMcp/clientes.ts',
  /* El onboarding del comprador (tanda F, 2026-12-17). **Qué queda a medias si la segunda mitad falla: nada que haya que
     deshacer.** De identidad sólo LEE (la cuenta y su acceso a GHL). La escritura de negocio va PRIMERO y es una sola: las
     respuestas y la ficha de cliente 2. Después se escribe en GHL; si eso falla, el resultado queda en `en_ghl` y el panel
     lo muestra, y reenviar el formulario lo vuelve a intentar. */
  'lib/onboarding/enviar.ts',
  /* Si el comprador ya agendó (156). **Qué queda a medias: nada.** De identidad sólo LEE; la única escritura es la marca. */
  'lib/onboarding/agenda.ts',
  /* El formulario de cliente (2026-12-28). **Qué queda a medias si la segunda mitad falla: nada que haya que deshacer.** De
     identidad sólo LEE. El envío se guarda en negocio ANTES de la etiqueta; si GHL no la acepta queda anotado
     (`en_ghl.compro = 'fallo'`), la pantalla lo dice y se puede reenviar en el acto. Si lo que falla es la base después de
     crear al contacto en GHL, el envío siguiente lo encuentra por su correo. */
  'lib/formCliente/enviar.ts',
  /* La activación del Welcome del comprador (tanda G, 2026-12-18). **Qué queda a medias si la segunda mitad falla: nada.**
     De negocio sólo LEE (el nombre y el correo del lead, en el ámbito de la cuenta del token), y lo hace PRIMERO. Todas
     las escrituras son de identidad y van en UNA transacción (la cuenta, el usuario, el vínculo, la auditoría y la
     sesión): o quedan todas o ninguna. La fila de `activacion_rechazada` va sola, en la suya, cuando no se crea nada. */
  'lib/welcome/activar.ts',
  /* «¿Está todo listo?» desde la lista de empresas de ARIA (la revisión es de la tanda E, 2026-12-16). **Qué queda a medias si la segunda mitad falla: NADA**: no
     escribe en ningún lado. De negocio lee los campos, el catálogo y los leads con cuadrante de la cuenta; de identidad,
     las conexiones del MCP y el acceso a GHL (para un `GET` de la subcuenta). Si una de las dos lecturas falla, la ruta
     responde el error y no muestra una lista a medias. */
  'app/api/admin/organizaciones/[id]/revisar/route.ts',
  /* Traer al lead antes de abrir su corrida (tanda E). **Qué queda a medias si la segunda mitad falla: nada que haya que
     arreglar**: de negocio sólo lee si el lead está; de identidad lee el acceso a GHL; y la única escritura es la de
     `refrescarUnContacto` en negocio, la misma del aviso y del cron, que es idempotente. Si falla, la corrida se abre
     como antes y sus instrucciones deciden; el próximo aviso o la próxima pasada del cron traen al lead igual. */
  'lib/mcp/asegurarElContacto.ts',
  /* La medición de `source` contra el CRM. **Qué queda a medias si la segunda mitad falla: NADA, y
     es el caso más benigno posible de esta lista** — más que el de n8n, que al menos escribe afuera.
     Acá NO SE ESCRIBE EN NINGUNA PARTE: de identidad se leen las organizaciones, sus clientes activos
     y, de cada uno, la credencial y el identificador del agente; de negocio se leen los mensajes
     salientes de ese cliente; y contra el CRM sólo se hace `GET`. No hay confirmación parcial que
     pueda existir.

     Cruza los dos dominios porque la pregunta lo exige: el identificador del agente vive en
     identidad y las filas cuya atribución está en disputa viven en negocio, y la medición consiste
     justamente en ponerlas una contra la otra. Separarlo en dos guiones no compraría nada — no hay
     escritura que proteger — y perdería el emparejamiento, que es lo único que hace que esto sea una
     auditoría y no una muestra. */
  'scripts/medir-mensaje.mjs',
  /* La carga inicial de los links de cobro. **Qué queda a medias si la segunda mitad falla: nada**,
     porque la primera NO ESCRIBE: de identidad se leen la empresa y a quién atribuirle la carga, y
     lo único que se escribe es en negocio.

     Lo que sí puede quedar a medias es la carga en sí: son diez `insert` sueltos y no una
     transacción, así que un fallo en el séptimo deja seis links cargados. Es deliberado y está
     dicho en el guion: cada uno informa su propio motivo, y volver a correrlo carga los que faltan
     porque se saltea los que ya están. Envolverlo en una transacción cambiaría «seis cargados y
     cuatro que faltan, dicho» por «nada cargado», que no es mejor para lo que esto hace. */
  'scripts/enlaces-rapidos.mjs',
  // Subir leads al CRM. **Qué queda a medias si la segunda mitad falla: NADA.** Es el caso más
  // benigno de esta lista, porque NINGUNA de las dos mitades escribe en nuestra base: la primera
  // LEE la credencial del cliente elegido, la segunda LEE los leads de negocio, y la única escritura es a un
  // sistema externo, después de que las dos lecturas salieron bien. No hay confirmación parcial
  // posible.
  //
  // Lo que sí puede quedar a medias es la escritura EXTERNA: si n8n crea los contactos y la
  // respuesta se pierde en el camino, quien mira la pantalla ve un fallo y va a reintentar,
  // duplicando contactos en el CRM. No es un problema de atomicidad entre dominios —el que esta
  // lista vigila— y no se arregla con una transacción; haría falta una llave de idempotencia del
  // lado del flujo. Queda dicho acá porque es la pregunta que alguien va a hacerse al leer esto.
  'app/api/tools/leads/enviar/route.ts',
  // Los porcentajes de comisión. **Qué queda a medias si la segunda mitad falla: nada**, porque la
  // primera no escribe — se lee de identidad quién es la persona y se escribe en negocio su
  // porcentaje. Es la misma forma y la misma justificación que la ingesta de mensajes.
  'app/api/admin/comisiones/route.ts',
  // Quién es el closer. **Qué queda a medias si la segunda mitad falla: nada.** El `GET` solo lee
  // —identidad para los candidatos, negocio para el porcentaje y la designación— y el `PUT` lee de
  // identidad ANTES de escribir: si la lectura falla no se escribió nada, y si la escritura falla la
  // lectura no dejó rastro. Es la misma forma y la misma justificación que los porcentajes.
  'app/api/admin/closer/route.ts',
  // Asignar una cuenta publicitaria de Meta a un cliente (M10). **Qué queda a medias si la segunda mitad falla:
  // nada.** De negocio sólo LEE si el `act_` ya tiene campañas o gasto en otro cliente, DENTRO de la transacción de
  // identidad y con la fila de la cuenta bloqueada (`for update`); la única escritura (la asignación y su auditoría) va
  // entera en esa transacción. Si la lectura falla, la transacción de identidad se revierte y no se escribió nada.
  'app/api/admin/meta/cuentas/[act]/route.ts',
  // El canje de «Conectar con Meta» (M10 también por OAuth). **Qué queda a medias si la segunda mitad falla: nada.** Es
  // la misma forma que la asignación de arriba: de negocio sólo LEE lo leído de Meta de las cuentas que trae la conexión,
  // con sus filas bloqueadas en la transacción de identidad, y toda la escritura (la conexión, sus cuentas y la
  // auditoría) va en esa transacción. Si la lectura falla, se revierte entera.
  'app/api/admin/meta/canje/route.ts',
  // Cada escritura de la pasada de Meta, sólo si el `act_` sigue siendo del cliente (M10 y una pasada ya en curso).
  // **Qué queda a medias si la segunda mitad falla: nada.** De identidad sólo LEE la asignación, con la fila en
  // `for share` mientras escribe; la única escritura es la de negocio, en su propia transacción y anidada en la de
  // identidad: si falla, la de identidad se revierte sin haber escrito nada, y el error sube como antes.
  'lib/meta/loLeidoDeMeta.ts',
  // El sembrado: identidad por `conIdentidad()`, negocio por bucle de
  // `conOrganizacion()`. Aceptable porque es idempotente POR DESTRUCCIÓN —`db:reset`
  // tira la base primero, así que una falla a medias se arregla volviendo a correrlo— y
  // porque `db.mjs verificar` es una fase aparte que comprueba el EFECTO, no la ausencia
  // de error.
  'db/sembrado/organizaciones.ts',
  // El cerebro del Inicio: LEE identidad (la llave) y escribe negocio (el hilo, la pregunta, la respuesta).
  // Qué queda a medias si la segunda mitad falla: nada que dure. La identidad sólo se lee; lo de negocio va
  // en transacciones cortas de `lib/agentes/executive/preguntar.ts`, y una pregunta que no llega a
  // respuesta queda `fallida`: cuenta para el tope sólo si el proveedor contestó, o sea si se pagó.
  'app/api/executive/route.ts',
  // Las cajas del pie del cerebro, una por sección: lo mismo que la del Inicio, con la misma razón. Al
  // preguntar leen además por qué el auditor no audita y el estado de las integraciones, que pueden dejar
  // el registro de una credencial ilegible (lo deja su resolvedor, como en sus pantallas): no es negocio.
  'app/api/acquisition/cerebro/route.ts',
  'app/api/creative/cerebro/route.ts',
  'app/api/conversion/cerebro/route.ts',
  'app/api/auditoria/cerebro/route.ts',
  'app/api/sales/cerebro/route.ts',
  'app/api/leads-portal/cerebro/route.ts',
  'app/api/setter/cerebro/route.ts',
  'app/api/closer/cerebro/route.ts',
  'app/api/analizadores/cerebro/route.ts',
  'app/api/tools/cerebro/route.ts',
  'app/api/fundaciones/cerebro/route.ts',
  // El Brief del closer: LEE identidad (la llave) y escribe negocio (el Brief y, al regenerar, el lugar en el
  // tope). Qué queda a medias si la segunda mitad falla: nada que dure. La identidad sólo se lee; el Brief se
  // guarda en una transacción corta después del modelo, y un lugar reservado que no se cierra deja de contar a
  // los diez minutos (`lib/agentes/executive/topes.ts`).
  'app/api/closer/brief/route.ts',
  // Las empresas sintéticas de los agentes: identidad por `conIdentidad()` y negocio por `conOrganizacion()`.
  // Qué queda a medias si la segunda mitad falla: las empresas y sus personas, sin datos o con parte. Es
  // aceptable por la misma razón que el sembrado de desarrollo: es idempotente POR DESTRUCCIÓN —cada corrida
  // empieza quitando todo lo del prefijo—, y la prueba 205 comprueba el EFECTO, cifra por cifra.
  'db/sembrado/casos-de-los-agentes.ts',
  // La empresa `gamma` del nivel 3: identidad por `conIdentidad()` (la empresa, sus personas, el vínculo y la
  // Conexión) y negocio por `conOrganizacion()` (los clientes con las funciones de Ajustes y los datos sintéticos).
  // Qué queda a medias si la segunda mitad falla: la empresa y sus personas, con parte de sus datos. Es aceptable
  // porque es reaplicable —otra corrida busca lo que ya está y rehace los datos—, y la prueba 300 comprueba el
  // EFECTO de dos corridas seguidas.
  'db/sembrado/nivel-3.ts',
  // La tanda `cerebro` de la evaluación real: escribe en identidad las sesiones de las personas sembradas y
  // en negocio lo que escribe el cerebro al preguntar (hilos, mensajes, uso). Qué queda a medias si la
  // segunda mitad falla: sesiones y hilos de una empresa sintética, que el `finally` quita con la empresa
  // (`quitarEmpresasDeLosAgentes` vacía cada tabla con `org_id` y las personas, y sus sesiones se van en
  // cascada). Sólo corre contra la base local (la guarda del sembrado) y nunca toca una empresa real.
  'scripts/evaluar-agentes.mjs',
  // La fase `verificar` de `db.mjs`: lee identidad para obtener la lista de
  // organizaciones y después abre el contexto de cada una para contar sus filas de
  // negocio. NO ESCRIBE EN NINGUNO DE LOS DOS — solo lee, así que la falta de atomicidad
  // entre dominios no la afecta: no hay una mitad que pueda confirmar mientras la otra
  // falla. Si algún día escribe, hay que volver a pensarlo acá.
  'scripts/db.mjs',
  // ── Etapa 5 ──────────────────────────────────────────────────────────────────
  // Desactivar: LEE identidad (contar administradores activos) y ESCRIBE por el inquilino
  // (`activo = false`). Aceptable porque **solo hay UNA escritura**: la falta de atomicidad entre
  // dominios del 09 § 6 necesita dos escrituras para producir el "éxito reportado que no ocurrió",
  // y acá la otra mitad es una lectura. Lo que sí queda es una CARRERA —entre el conteo y la
  // escritura, otro administrador podría desactivarse— y está aceptada a la vista en el propio
  // manejador, con su costo escrito.
  'app/api/admin/usuarios/[id]/desactivar/route.ts',
  // ── Etapa 8 ──────────────────────────────────────────────────────────────────
  // La sonda: LEE identidad (la lista de organizaciones de control) y LEE negocio por el contexto
  // de cada una. **No escribe en ninguno de los dos**, así que la falta de atomicidad entre dominios
  // del 09 § 6 no la afecta: no hay una mitad que pueda confirmar mientras la otra falla. Es
  // exactamente el mismo caso que `scripts/db.mjs`, y con el mismo comentario.
  'lib/deteccion/sonda.ts',
  // Los controles de la sonda: ESCRIBE en los dos —organizaciones por `conIdentidad()`, sus filas
  // de control por `conOrganizacion()`— y por lo tanto es el caso peligroso de verdad, no la
  // variante con una sola escritura de las dos entradas de arriba.
  //
  // Escribir el bloque que el 09 § 6 exige ENCONTRÓ UN DEFECTO, y vale dejarlo dicho acá: con la
  // primera mitad confirmada y la segunda fallada, quedaba una organización de control sin su fila,
  // y la sonda —que contaba organizaciones y no filas— devolvía "todo bien" habiendo revisado una
  // sola. El "éxito reportado que no ocurrió", en la única cosa que puede detectar la fuga misma.
  //
  // Aceptable ahora por tres propiedades, las tres escritas en el encabezado del archivo: se
  // DETECTA (la sonda avisa con gravedad máxima), se REPARA volviendo a correr el arranque
  // —idempotente por organización y por mitad—, y no hay datos de nadie que perder.
  'db/controles/sonda.ts',
  // ── Etapa 11 ─────────────────────────────────────────────────────────────────
  // Traer los contactos de GoHighLevel: LEE identidad (el token y el Location ID de cada
  // cliente activo) y ESCRIBE por el inquilino (`negocio.contactos`), en el ámbito de cada cliente
  // (`conOrganizacion(ambito, …)`, una transacción por cliente).
  //
  // ── QUÉ PASA SI LA SEGUNDA MITAD FALLA ──
  //
  // La mitad de identidad **no escribe en el camino de éxito**. `resolverAccesoAGhl` solo lee;
  // su única escritura posible es la fila de auditoría `credencial_ilegible`, y ésa ocurre
  // exactamente en la rama que devuelve `falta` — donde la segunda mitad de ESE cliente NUNCA
  // corre. Así que
  // el defecto del 09 § 6 —una mitad confirmada y la otra fallida produciendo un éxito
  // reportado— no se puede dar acá: hace falta que las dos escriban, y una no escribe.
  //
  // Lo que SÍ puede quedar a medias es dentro del dominio de negocio: los contactos se
  // escriben de a uno, no en una transacción, así que si GoHighLevel falla en la página tres
  // quedan guardados los de las dos primeras. Es aceptable y está sostenido por dos cosas
  // escritas en el código, no por suerte:
  //
  //   · el `insert … on conflict (org_id, ghl_contact_id) do update` es IDEMPOTENTE, así que
  //     volver a traer completa lo que faltó en vez de duplicar;
  //   · el manejador responde el FALLO, no un éxito parcial disfrazado — y cuando sí termina,
  //     devuelve el resumen con los salteados y el aviso de truncado, que son los dos casos en
  //     que la lista queda corta y parece completa.
  //
  // Y con varios clientes (el nivel 3, G4), en serie y cada uno en su transacción: si falla el
  // segundo, lo del primero ya quedó confirmado, A PROPÓSITO, y la respuesta lo dice cliente por
  // cliente (`clientes`, con el estado de cada uno), así que no hay un éxito parcial callado.
  'app/api/contactos/sincronizar/route.ts',
  // La ficha: lee la credencial por identidad y escribe el contacto refrescado por el inquilino.
  //
  // Lo que queda a medias si la segunda mitad falla es NADA, y por eso es aceptable: la primera
  // solo LEE. Y el orden lo garantiza — la ficha se arma de la cache ANTES del refresco, asi que
  // un fallo del CRM no impide abrirla, solo deja el aviso de que no se actualizo.
  'app/api/contactos/[id]/route.ts',
  // ── Etapa 13 ─────────────────────────────────────────────────────────────────
  //
  // Mandar un mensaje: lee la credencial por identidad y escribe la fila por el inquilino.
  //
  // Y ACÁ SÍ HAY UN ESTADO A MEDIAS POSIBLE, así que se dice de frente: si el alta de la fila
  // falla después de que el canal aceptó el mensaje, **el contacto lo recibió y nosotros no
  // tenemos registro**. No es una hipótesis cómoda: es el orden inevitable, porque el
  // identificador que se guarda lo devuelve el envío.
  //
  // Lo que lo hace aceptable es que **se repara solo, y sin intervención**: ese mensaje existe en
  // la conversación del CRM, así que la ingesta lo trae en el ciclo siguiente con su
  // identificador de verdad. La ventana de inconsistencia es de un ciclo, y lo único que se
  // pierde en el medio es la atribución a la persona que lo escribió — la fila reconstruida dice
  // `agente` en vez de su nombre.
  'app/api/contactos/[id]/mensajes/route.ts',
  // Avanzar: escribe el resultado por el inquilino y le avisa al CRM por identidad.
  //
  // ── EL ORDEN ES LA RESPUESTA A ESTA PREGUNTA ────────────────────────────────
  //
  // Qué queda a medias si la segunda mitad falla: **el CRM no disparó sus automatismos**. El
  // resultado está registrado, los números de Inicio ya lo cuentan y el contacto ya se movió de
  // columna; lo único que falta es el aviso. Se puede reintentar, y **la respuesta lo dice** en su
  // propio campo `crm` en vez de colapsarlo en el éxito general.
  //
  // Al revés —CRM primero— un fallo de la base dejaría al CRM disparando flujos por un resultado
  // que acá no existe: nadie sabría que pasó, no habría fila que reintentar, y no se repara solo.
  // Por eso el orden no es preferencia, y está escrito en el encabezado del manejador.
  'app/api/contactos/[id]/avanzar/route.ts',
  /* ── Etapa 13 · resolver una intervención ─────────────────────────────
   *
   * Qué queda a medias si falla la segunda mitad: **la etiqueta sigue puesta en el CRM, así que el
   * agente sigue pausado**. El aviso está cerrado acá, el contacto ya salió de la cola roja y quedó
   * el rastro de quién lo tomó; lo único que falta es reactivar el agente, y hay que hacerlo a mano
   * en el CRM. **La respuesta lo dice en su propio campo `crm`** en vez de colapsarlo en el éxito.
   *
   * Y NO se devuelve un error: la resolución ya ocurrió. Un 502 haría que el vendedor apretara el
   * botón otra vez sobre algo que ya está hecho, y a la tercera dejaría de leer la respuesta.
   *
   * Al revés —CRM primero— un fallo de la base dejaría al contacto sin etiqueta y con la
   * intervención abierta: el agente vuelve a atender **y la cola sigue pidiendo que alguien lo
   * tome**. Los dos estados que no queremos, a la vez. */
  /* ── Etapa 13 · la pantalla del técnico ───────────────────────────────
   *
   * Qué queda a medias si falla la segunda mitad: **NADA**, y sale de que este archivo NO ESCRIBE.
   * Es un `GET` con dos lecturas: si esta empresa audita (identidad) y qué encontró el auditor
   * (negocio). La única escritura que hay en el camino es ajena y ya está resuelta —
   * `resolverAccesoAlAuditor` registra `credencial_ilegible` **en su propia transacción de
   * identidad**, que es lo que `ADR-0809` exige.
   *
   * Está en la lista igual porque la comprobación es sintáctica —cruza `conIdentidad(` con
   * `conOrganizacion(`— y **así tiene que ser**: distinguir lectura de escritura leyendo el código
   * es justo lo que una prueba no puede hacer bien, y el lado por el que conviene equivocarse es
   * pedir que alguien escriba estas cinco líneas. */
  'app/api/auditoria/route.ts',
  'app/api/contactos/[id]/resolver/route.ts',
  /* ── Etapa 5.5 · el aviso del CRM ───────────────────────────────────
   *
   * Esta lista exige responder qué queda A MEDIAS si falla la segunda mitad. La respuesta es
   * **NADA**, y sale del orden:
   *
   *   1. IDENTIDAD, y solo LEE: la empresa por el hash de su secreto, y su acceso al CRM. Dos
   *      `select`, cero escrituras.
   *   2. NEGOCIO, y ahí sí escribe: la fila de cuarentena, y después el contacto y el mensaje.
   *
   * Si falla la primera no hay nada escrito y se responde 503 — el proveedor reintenta, y el sondeo
   * lo trae igual. Si falla la segunda, identidad no se tocó.
   *
   * Y el orden inverso no es «peor» sino imposible: sin la lectura de identidad no se sabe de qué
   * empresa es el evento, así que no hay contexto de inquilino que abrir. */
  'app/api/avisos/crm/route.ts',
  // El Panel de Monitoreo: identidad para la lista de empresas, negocio por un bucle de
  // `conOrganizacion()`. **Qué queda a medias si la segunda mitad falla: nada, porque NO
  // ESCRIBE.** Las dos mitades son lecturas, así que el "éxito reportado que no ocurrió" del
  // 09 § 6 —que necesita dos escrituras— no es alcanzable acá. Es la misma forma y la misma
  // justificación que la fase `verificar` de `db.mjs`, que recorre las organizaciones igual.
  //
  // Y la lectura de cada empresa está envuelta en su propio `try`: una que falle deja su fila
  // marcada `ilegible` en vez de tumbar el panel entero. Eso NO es tolerancia a la falta de
  // atomicidad —no hay nada que deshacer— es que un tablero que desaparece por una empresa con
  // problemas es un tablero que no sirve justo el día que hace falta.
  'app/api/monitoreo/route.ts',
  // El detalle de una empresa: identidad para resolver cuál es, negocio por `conOrganizacion()`.
  // **Qué queda a medias si la segunda mitad falla: nada, porque NO ESCRIBE.** Las dos mitades
  // son lecturas, así que el "éxito reportado que no ocurrió" del 09 § 6 —que necesita dos
  // escrituras— no es alcanzable. Y la lectura de identidad va PRIMERO a propósito: si la empresa
  // no existe se responde 404 sin haber abierto ningún contexto de inquilino.
  'app/api/monitoreo/[orgId]/route.ts',
  // El Panel de Incidentes: identidad para la lista de empresas y los nombres, negocio por un bucle
  // de `conOrganizacion()`. **Qué queda a medias si la segunda mitad falla: nada, porque NO
  // ESCRIBE.** Las tres lecturas son independientes y una empresa que no se lee va en `ilegibles`.
  'app/api/incidentes/route.ts',
  // El tablero de Negocios: identidad para la configuración, negocio para la foto de la principal. **Qué queda a medias
  // si la segunda mitad falla: nada, porque NO ESCRIBE.** Son dos lecturas.
  'app/api/negocios/route.ts',
  // Ajustes › Clientes (C6 · D5): el GET lee de identidad las presencias de la conexión de cada cliente y después, por
  // `conOrganizacion()`, la lista y lo que se mide. **Qué queda a medias si la segunda mitad falla: nada, porque el GET
  // NO ESCRIBE**: son dos lecturas. El POST del mismo archivo (el alta) no abre identidad: escribe sólo por el inquilino.
  'app/api/admin/cuentas/route.ts',
  // El relleno del cuadrante. **Qué queda a medias si la segunda mitad falla: nada de identidad**, porque de identidad
  // sólo LEE (la empresa, sus clientes, la credencial; el resolvedor puede dejar el registro de una credencial ilegible,
  // que no es negocio) y lo hace ANTES de escribir nada. Lo que sí puede quedar a medias es la escritura EXTERNA: un PUT
  // aceptado por el CRM cuya relectura falla. El guion lo anota en el diario igual (el `finally` de
  // `correrElRelleno`), así se puede deshacer, y la sincronización alcanza el valor en diez minutos (con origen `crm`,
  // no `persona`: está dicho en el guion). No es atomicidad entre dominios y no se arregla con una transacción.
  'scripts/clasificar-calificados-viejos.mjs',
  /* El webhook de Fathom (la 116). Dos dominios, dos transacciones, y la primera sólo LEE:
   *   1. IDENTIDAD: la organización principal y los correos de sus usuarios. Cero escrituras.
   *   2. NEGOCIO: la recepción y, si es una venta con lead, la llamada y su transcripción, juntas en UNA transacción.
   *
   * Si falla la primera no hay nada escrito. Si falla la segunda por los datos, una tercera deja la recepción en
   * `error`; si falla por la conexión, nada quedó escrito y se responde 503 para que Fathom reintente. */
  'app/api/fathom/webhook/route.ts',
];

/**
 * Las rutas públicas: no exigen sesión y no abren contexto de organización.
 *
 * DOS ENTRADAS, NO TRES, y la diferencia está resuelta por precedencia. `PRUEBAS.md` dice
 * *"salvo las rutas públicas (login, salud, arranque)"*, pero `EJECUCION` § 3 cerró que el
 * arranque del primer administrador es un **script contra la base, no endpoint HTTP** — y el
 * 03 § 6 coincide con `EJECUCION`: su pseudocódigo dice *"(login, salud)"*, sin arranque. Una
 * tercera entrada rompería la comprobación de entradas muertas de abajo.
 *
 * El login es de la Etapa 4. Hoy está la salud, y nada más.
 */
export const RUTAS_PUBLICAS: readonly string[] = [
  'app/api/salud/route.ts',
  // El login. Es público por definición —no puede exigir sesión para crear una— y aun así
  // **verifica el origen**: el 08 § 5.3 pone `verificarOrigen` "en el portero", el login no
  // pasa por el portero, y la fila de PRUEBAS de la Etapa 3 pide que toda petición que
  // modifica lo verifique. Estar en esta lista lo exime del portero, NO de la verificación
  // de origen, y hay una prueba que lo afirma.
  'app/api/auth/login/route.ts',
];

/**
 * Las mutaciones que se autorizan con una capacidad de LECTURA, y por qué cada una.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * LA REGLA QUE ESTA LISTA EXIME, Y EL DEFECTO QUE LA REGLA ATRAPA
 *
 * Un método que modifica no puede quedar satisfecho por una capacidad `.ver`: eso deja a un rol de
 * consulta —uno con `.ver` y sin `.editar`, que `ADR-0304` defiende explícitamente que pueda
 * existir— ejecutando escrituras.
 *
 * Se descubrió mutando el `POST` que genera el secreto del aviso del CRM: cambiar su
 * `credenciales.editar` por `credenciales.ver` dejaba la suite entera en verde, y habilitaba que
 * alguien con permiso de solo mirar **rotara el secreto** — lo que invalida el anterior en el acto,
 * corta las siete entregas de GoHighLevel, y no se puede deshacer porque el secreto viejo no queda
 * guardado en ninguna parte.
 *
 * ── POR QUÉ HAY EXCEPCIONES, Y POR QUÉ SE DECLARAN UNA POR UNA ─────────────
 *
 * «Modifica» por método HTTP y «modifica algo que quien lee no tiene derecho a cambiar» no son lo
 * mismo. Las cuatro de abajo son `POST`/`PATCH` porque escriben, pero lo que escriben es (a) nuestra
 * propia caché con datos que la persona ya puede ver, o (b) una columna de su propia fila. Ninguna
 * decide quién puede ver qué, y ninguna destruye nada.
 *
 * Esa distinción es un juicio, no un patrón — así que se ejerce una vez por ruta y queda escrita,
 * igual que `RUTAS_PUBLICAS` y `SIN_PANTALLA`. Lo que importa es que la trampa sigue armada para la
 * quinta: agregar una ruta así sin pensarlo pone la prueba en rojo.
 * ═══════════════════════════════════════════════════════════════════════════
 */
export const MUTACIONES_CON_CAPACIDAD_DE_LECTURA: readonly string[] = [
  /* Traer las citas del calendario de GoHighLevel a nuestra caché. No decide territorio y no crea
     nada: reescribe con lo que el CRM dice, y lo que trae es exactamente lo que la Agenda ya muestra
     a quien tiene `closer.ver`. El `POST` es por el costo —diez llamadas al proveedor— y porque un
     `GET` con efectos no se puede poner detrás de una caché, no porque cambie autoridad. */
  'app/api/closer/agenda/refrescar/route.ts',

  /* La meta del mes de la propia persona, y su encabezado ya lo argumenta: *«se escribe una columna
     de la fila de quien está pidiendo, y de ninguna otra»*. Exigir una capacidad de administración
     acá sería MÁS estricto y estaría mal — el anillo diría «cargá tu meta» y el botón fallaría para
     todo el equipo salvo quien administra. */
  'app/api/closer/meta/route.ts',

  /* Y la del setter, por lo mismo. Es la misma operación sobre la misma tabla —una columna de la
     fila de quien pide— con una diferencia que **no cambia la autoridad**: son dos filas en vez de
     una, porque el `tipo` está en la clave primaria y el setter tiene dos tramos.
     El `tramo` llega del navegador y se valida contra una lista de DOS, no contra las tres de la
     base: dejar pasar `'closer'` le permitiría a un setter escribirle la meta al closer, y el `check`
     de la base no lo impediría porque ese tipo es válido. Esa guarda está en la ruta y probada. */
  'app/api/setter/meta/route.ts',

  /* Traer los contactos del CRM. Mismo caso que refrescar la agenda: trae las dos zonas y el
     territorio se decide en el servidor al LEER, no acá. */
  'app/api/contactos/sincronizar/route.ts',

  /* Un ciclo de ingesta de mensajes. Escribe mensajes que vienen del CRM —no los inventa— y son los
     mismos que la conversación ya muestra a quien tiene `contactos.ver`. */
  'app/api/mensajes/ingesta/route.ts',
];

/**
 * Los `GET` cuya capacidad NO es la que declara su sección en `SECCIONES`.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * EL HUECO QUE ESTA LISTA HACE VISIBLE
 *
 * `ADR-0304` comparaba los conjuntos de capacidades de las operaciones de una pantalla **entre
 * sí**, y nunca contra `capacidadRequerida` de su sección. Con una sola ruta por pantalla el
 * conjunto es trivialmente consistente, así que nada impedía que una ruta pidiera una capacidad
 * que el menú no exige.
 *
 * La consecuencia es exactamente el `07` § 4: **la entrada aparece en el menú y cada petición
 * devuelve 403**. Quien mira ve una pantalla que existe y no carga, sin ningún error que explique
 * por qué — el defecto que `ADR-0305` nombra.
 *
 * Se encontró el 2026-09-21 mutando la capacidad de `app/api/sales/route.ts`: cambiar
 * `tablero.ver` por `closer.ver` dejaba la suite entera en verde.
 *
 * ── LA ÚNICA EXCEPCIÓN QUE HUBO, Y SE RESOLVIÓ ────────────────────────────
 *
 * `app/api/auditoria/route.ts` declara `PANTALLA = 'conversation'` y su `GET` pide `auditor.ver`,
 * mientras la sección `conversation` declara `tablero.ver`.
 *
 * **Hoy no muerde**, y eso se midió contra producción el 2026-09-21: los tres roles que existen
 * —`administrador` (8 personas), `superadministrador` (2) y `usuario` (4)— llevan las dos
 * capacidades, así que nadie ve la entrada sin poder cargarla.
 *
 * Mordía el día que existiera un rol de solo lectura de tableros, que es justamente el rol que
 * cualquiera crea primero. **Y ya mordía en un lugar**: la pestaña de permisos de Usuarios le
 * ofrecía la casilla de Conversation a un rol con sólo `tablero.ver`, o sea un control que se ve y
 * no puede cumplir, marcado por quien administra sin que nada avisara.
 *
 * **Resuelto el 2026-09-21 alineando la SECCIÓN a la ruta**: `conversation` pasó a pedir
 * `auditor.ver`. Se eligió esa dirección y no la contraria porque Conversation no es un tablero —es
 * el supervisor de los agentes— y hacer que la ruta pidiera `tablero.ver` habría ampliado el acceso
 * a lo más sensible de las dos. El argumento entero está en `lib/autorizacion/secciones.ts`, en el
 * comentario de esa sección.
 *
 * Lo que sí queda es la trampa armada para la SEGUNDA: una ruta nueva con este desajuste pone la
 * prueba en rojo.
 * ═══════════════════════════════════════════════════════════════════════════
 */
export const GET_CON_CAPACIDAD_DISTINTA_DE_SU_SECCION: readonly string[] = [
  /* VACÍA, y eso es lo correcto: no hay ninguna excepción viva.
     *
     La única que hubo fue `app/api/auditoria/route.ts`, y se resolvió el 2026-09-21 alineando la
     sección `conversation` a lo que su ruta ya pedía (`auditor.ver`). La lista se deja declarada
     porque el cable de arriba la consulta y porque su encabezado guarda el argumento: una excepción
     acá es una decisión que se escribe, no un silencio. */
];

/**
 * Las rutas que usan `sesionOpcional(` en vez del portero.
 *
 * NO son públicas y no son una excepción cómoda: tienen su propio contrato, definido en el
 * paso 0 del 03 § 5. `exigir(` LANZA si se lo llama con una de ellas, así que no es posible
 * pasar por el camino equivocado sin que reviente.
 *
 * Están separadas de `RUTAS_PUBLICAS` a propósito: una ruta pública no mira la sesión; éstas
 * la miran y **toleran que no haya**. Colapsar las dos listas convertiría "tolera que no
 * haya sesión" en "no mira la sesión", que es un permiso mucho más grande.
 */
export const RUTAS_CON_SESION_OPCIONAL: readonly string[] = ['app/api/auth/sesion/route.ts'];

/**
 * Las rutas con su PROPIA autenticación, que no es una sesión.
 *
 * Una sola, y es la única del sistema que no encaja en ninguna de las otras dos categorías. Eso hay
 * que resolverlo a la vista en vez de meterla en la lista que menos moleste:
 *
 *   · **no puede pasar por el portero**: no hay sesión. La llama una tarea programada, y `exigir()`
 *     respondería 401 a la única cosa que puede detectar una fuga en producción;
 *   · **no puede ser pública**: dejar que cualquiera la llame es dejar que cualquiera pregunte por el
 *     estado del aislamiento y consuma conexiones de la base sin autenticarse.
 *
 * Así que tiene un secreto compartido en una cabecera, comparado con `timingSafeEqual`. Sin el
 * secreto configurado la ruta responde 403 y **no corre la sonda**: no hay respaldo, porque una
 * sonda que corre sin autenticación es un punto de entrada abierto.
 *
 * Esta lista existe para que agregar una segunda entrada sea un acto deliberado. Un endpoint con
 * "su propia autenticación" es exactamente la forma que toma un portero saltado por comodidad.
 */
export const RUTAS_CON_SECRETO_PROPIO: readonly string[] = [
  'app/api/sonda/route.ts',
  // ── Etapa 13 · las tareas programadas ──────────────────────────────────────
  //
  // La segunda entrada, y el comentario de arriba pide que sea un acto deliberado. Lo es, y por el
  // mismo par de razones que la sonda:
  //
  //   · **No puede pasar por el portero**: no hay sesión. La llama el disparador de la plataforma, y
  //     `exigir()` respondería 401 a CADA corrida — o sea que la ingesta de mensajes y el barrido de
  //     citas no correrían nunca, y el síntoma sería «el chat tiene dos días de atraso», no un error.
  //   · **No puede ser pública**: dispararía la ingesta y el barrido de todas las empresas para
  //     cualquiera en internet, con su coste en llamadas al proveedor.
  //
  // Su autenticación es `Authorization: Bearer CRON_SECRET`, comparada con `timingSafeEqual`, y con
  // el guardia de «la variable no está definida» ANTES de la comparación: sin él se compara contra
  // el literal `'Bearer undefined'`, que cualquiera puede mandar.
  //
  // La diferencia con la sonda —y es la que hace que no se pueda copiar— es que Vercel manda el
  // prefijo `Bearer ` COMO PARTE DEL VALOR de la cabecera. La sonda compara la cabecera entera; acá
  // hay que quitar el prefijo antes, o son 403 en todas las corridas para siempre.
  'app/api/cron/route.ts',
  // ── Etapa 5.5 · el aviso del CRM ────────────────────────────────────
  //
  // La TERCERA entrada, y el comentario de arriba pide que sea deliberada. Lo es, y es la primera de
  // las tres que **recibe datos** en vez de disparar trabajo nuestro — así que las dos razones son
  // las mismas y la superficie es mayor:
  //
  //   · **No puede pasar por el portero**: no hay sesión. La llama un workflow de GoHighLevel, y
  //     `exigir()` respondería 401 a CADA entrega. El síntoma no sería un error visible sino
  //     «el CRM no nos avisa nada», y encima GoHighLevel desactiva un workflow ante fallos repetidos.
  //   · **No puede ser pública**: cualquiera podría inyectar mensajes y contactos falsos en la base
  //     de una empresa, y disparar llamadas al CRM a nuestra cuenta.
  //
  // Su autenticación tiene DOS mitades en una cabecera —`X-Webhook-Secret: <pimienta>.<secreto>`— y
  // esa forma no se puede copiar de las otras dos:
  //
  //   · la mitad izquierda se compara contra `AVISO_PIMIENTA` **antes de tocar la base**, porque el
  //     agrupador de `identidad` es `max: 5` y lo comparte con el login de todos los inquilinos: sin
  //     ese portón, cualquiera que descubra la URL deja sin sesión a todo el mundo con un bucle;
  //   · la derecha identifica la EMPRESA por el hash de su secreto, y eso es lo que hace que el
  //     aislamiento no dependa de que el cuerpo del webhook diga la verdad.
  //
  // Y también con el guardia de «la variable no está definida» ANTES de comparar, igual que el cron.
  'app/api/avisos/crm/route.ts',
  // ── Meta directo, M6 · los dos avisos de Meta ─────────────────────────────
  //
  // La cuarta y la quinta, deliberadas por las mismas dos razones: **no pueden pasar por el portero** —las llama Meta,
  // sin sesión, cuando un negocio quita la app o pide borrar sus datos, y Meta exige las dos URL para aprobar la app— y
  // **no pueden ser públicas**: cualquiera podría revocar o borrar las conexiones de otro.
  //
  // Su autenticación es la firma del `signed_request` que manda Meta: el HMAC-SHA256 de los datos con el secreto de la
  // app (`META_APP_SECRET`), comparado con `timingSafeEqual` en la ruta, con el guardia de «el secreto no está» antes, y
  // las longitudes comparadas antes de llamarlo. Lo que hay que saber para firmar es el secreto de la app, que nunca
  // sale del servidor.
  'app/api/meta/desautorizado/route.ts',
  'app/api/meta/borrado/route.ts',
  // ── Fathom (la 116) · el webhook de las grabaciones ─────────────────────────
  //
  // La sexta, deliberada por las mismas dos razones: **no puede pasar por el portero** —la llama Fathom, sin sesión, cuando
  // una grabación termina de procesarse— y **no puede ser pública**: cualquiera podría inventar llamadas de venta y
  // transcripciones a nombre de un lead.
  //
  // Su autenticación es la firma «Standard Webhooks»: el HMAC-SHA256 de `id.timestamp.cuerpo` con el secreto `whsec_` de
  // `FATHOM_SECRETO_WEBHOOK` (varios, separados por coma, para rotarlo), comparado con `timingSafeEqual` en la ruta, con
  // el guardia de «el secreto no está» antes, el timestamp a menos de 5 minutos y las longitudes comparadas antes. Fathom
  // no deja agregar cabeceras propias, así que no hay pimienta: la firma es el portón, y va antes de tocar la base.
  //
  // El Fathom de cada empresa (la 143): con `?empresa=[org]&clave=[…]` el secreto de la firma está en la base, así que el
  // portón previo es la CLAVE de la dirección (un HMAC del id con una clave derivada de la maestra), comparada con
  // `timingSafeEqual` antes de tocar nada. Sin ella no se lee la base; con ella, se lee el secreto y manda la firma.
  'app/api/fathom/webhook/route.ts',
  // ── La activación del Welcome del comprador (tanda G del nivel 2, 2026-12-18) ─
  //
  // La séptima, por las mismas dos razones: **no puede pasar por el portero** —la abre el comprador desde el enlace del
  // Brief, todavía sin usuario: es la ruta que se lo crea y le abre la sesión— y **no puede ser pública**: cualquiera
  // podría quedarse con el Welcome de otro lead eligiendo su contraseña. Su autenticación es el TOKEN firmado del enlace
  // (`lib/onboarding/token.ts`, el de la tanda F, cuya página pública sin sesión se quitó en esta misma tanda): la firma
  // se compara con `timingSafeEqual` en la ruta, con las longitudes antes, y un token inventado o cambiado es un 404 antes
  // de tocar la base. El POST además verifica el origen, como el login.
  'app/api/welcome/activar/[token]/route.ts',
];

/**
 * Las rutas que NO abren contexto de organización porque **no tocan la base de datos**.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * POR QUÉ ESTA LISTA ES NUEVA Y NO UNA ENTRADA MÁS EN `ARCHIVOS_AUTORIZADOS`
 *
 * `ADR-0202` exige que todo manejador de ruta abra el contexto de su organización, y tiene
 * razón: *"olvidarse no falla — la operación funciona y lee los datos de la organización
 * equivocada"*. Las exenciones que existían eran dos, y ninguna describe este caso:
 *
 *   · `RUTAS_PUBLICAS` — no hay sesión. Acá sí la hay, y el portero corre.
 *   · `ARCHIVOS_AUTORIZADOS` — usan `conIdentidad(`, el acceso sin filtro. Acá no se usa, y
 *     meterlo ahí habría hecho fallar la comprobación de entradas muertas de esa misma lista.
 *
 * El caso real es un tercero: **un proxy autenticado que no lee ni escribe una sola fila**.
 * `tools/scrape` valida la sesión, saca `org_id` del contexto del portero y se lo pasa al
 * backend de scraping por HTTP. No hay contexto que abrir porque no hay consulta que aislar.
 *
 * Antes esta ruta SÍ tocaba la base —resolvía `fundaciones_cliente_id` con `conIdentidad(`— y
 * por eso vivía en la otra lista. La migración `006_aria_cc_scraper.sql` le quitó esa lectura:
 * `org_id` ya viene del portero. Ver el comentario en `ARCHIVOS_AUTORIZADOS`.
 *
 * ── LA EXENCIÓN SE VERIFICA, NO SE CREE ────────────────────────────────────────
 *
 * Una lista blanca cuya condición nadie comprueba es un permiso permanente. La prueba de
 * `ADR-0202` no sólo salta estas rutas: **afirma que de verdad no tocan la base**. Si alguien
 * agrega una consulta acá, la exención deja de valer y la prueba lo dice — en vez de dejar
 * pasar en silencio la consulta sin aislar que la exención prometía que no existía.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
export const RUTAS_SIN_BASE: readonly string[] = [
  // El proxy del motor de scraping. Ver el bloque de arriba.
  'app/api/tools/scrape/route.ts',
  // Los metadatos del ARIA MCP (RFC 9728 y 8414, Paso 1): documentos fijos y públicos, sin base.
  'app/.well-known/oauth-protected-resource/[[...resto]]/route.ts',
  'app/.well-known/oauth-authorization-server/route.ts',
];

/**
 * Las rutas del ARIA MCP que no pasan por el portero (Paso 1), y la llamada que cada una TIENE que hacer.
 *
 * Las llama el servidor de GoHighLevel, no una persona con sesión: el endpoint del MCP (con su token Bearer) y el
 * servidor de autorización OAuth (metadatos, registro, pedido, canje, revocación). Ninguna puede pasar por `exigir`
 * —no hay cookie, y el chequeo de `Origin` rechazaría toda llamada de servidor a servidor—, pero cada una autentica
 * o valida a su manera, y la prueba exige que LLAME a esa función (mencionarla no alcanza), como con `timingSafeEqual`
 * en `RUTAS_CON_SECRETO_PROPIO`. Una entrada que no existe, o que deja de llamar a lo suyo, rompe la prueba.
 */
export const RUTAS_DEL_ARIA_MCP: Readonly<Record<string, string>> = {
  // El MCP: sin token válido no hay inquilino, y el 401 anuncia los metadatos.
  'app/api/mcp/route.ts': 'validarTokenDelMcp',
  // Los metadatos: documentos fijos.
  'app/.well-known/oauth-protected-resource/[[...resto]]/route.ts': 'metadatosDelRecurso',
  'app/.well-known/oauth-authorization-server/route.ts': 'metadatosDelServidor',
  // El registro dinámico: sólo con retornos permitidos y con tope por hora.
  'app/api/oauth/registrar/route.ts': 'registrarCliente',
  // El pedido: valida cliente, retorno exacto y PKCE antes de llevar a la persona a /conectar.
  'app/api/oauth/autorizar/route.ts': 'abrirPedido',
  // El canje: el código de un solo uso con su verificador de PKCE, o el refresco.
  'app/api/oauth/token/route.ts': 'canjearCodigo',
  // La revocación: tener el token es la autorización para tirarlo.
  'app/api/oauth/revocar/route.ts': 'revocarToken',
};
