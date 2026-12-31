// ADR-0108 — "Y además, permisos: la tabla es ACCESIBLE para el rol que la usa."
// Tipo: Catálogo. INNEGOCIABLE (⛔).
//
// ═══════════════════════════════════════════════════════════════════════════════
// ESTA FILA NO SE PUEDE ESCRIBIR COMO ESTÁ EN `PRUEBAS.md`, Y ESTÁ VERIFICADO
//
// `PRUEBAS.md` dice: "`has_table_privilege` por tabla". Pero el 09 § 2 otorga
// `select (id, org_id, nombre, email, activo)` sobre `identidad.usuarios`: un permiso
// POR COLUMNA. La compuerta del controlador de la Etapa 0 lo midió contra la versión
// real de PostgreSQL: `has_table_privilege` devuelve **false** sobre una columna
// otorgada por columna.
//
// Escrita literalmente, esta fila ⛔ FALLARÍA SOBRE CÓDIGO CORRECTO — y una prueba que
// falla sobre lo correcto se termina comentando, que es como mueren las pruebas
// arquitectónicas.
//
// El 09 § 4 ya lo resuelve: su bucle de `has_table_privilege` está acotado a "cada
// tabla del ESQUEMA DE NEGOCIO", donde no hay permisos por columna. Se implementa esa
// versión, más un mapa explícito de expectativas por rol para las diez tablas de
// identidad — que es donde vive el contenido real hoy, porque `negocio` está vacío.
//
// Las políticas filtran FILAS; los permisos filtran COLUMNAS. Son dos ejes distintos y
// hacen falta los dos.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila, filas } from '../apoyo/conexiones.ts';

let mig: Client;
let ident: Client;

before(async () => {
  // `migrador` para el CATÁLOGO —`pg_class`, `has_*_privilege`— que son metadatos y no
  // pasan por las políticas de fila.
  mig = await conectar('migrador');
  // Y `app_identidad` para las consultas de DATOS. Como `migrador`,
  // `select count(*) from identidad.permisos` devuelve CERO: force RLS sin política que
  // lo nombre. Es la misma asimetría del 09 § 2, y acá muerde en una prueba en vez de
  // en producción.
  ident = await conectar('identidad');
});

after(async () => {
  await cerrarTodo();
});

type Privilegio = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';

interface Esperado {
  /** Privilegios que tienen que existir a NIVEL DE TABLA. */
  tabla?: Privilegio[];
  /** Privilegios otorgados POR COLUMNA: a nivel de tabla dan `false`. */
  columnas?: Partial<Record<Privilegio, string[]>>;
}

// El mapa sale línea por línea del 09 § 2. Si una migración cambia un grant, esto
// falla y nombra la tabla.
const ESPERADO: Record<string, Partial<Record<'app_inquilino' | 'app_identidad', Esperado>>> = {
  organizaciones: {
    app_inquilino: { tabla: ['SELECT'], columnas: { UPDATE: ['nombre', 'zona_horaria'] } },
    // `DELETE` desde la Etapa 12: borrar una empresa es una operación de PLATAFORMA sobre una
    // empresa que no es la propia, y la política del inquilino (`id = app.org_id`) solo alcanza la
    // propia. Lo que la acota no es la política sino la capacidad `organizaciones.borrar`, que el
    // reparto le niega al administrador junto con toda la familia `organizaciones.%`.
    app_identidad: { tabla: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  },
  // Permiso POR COLUMNA: el dominio del inquilino necesita nombre y correo para
  // mostrar autores y listas. NO necesita el hash ni las marcas de bloqueo. Si una
  // consulta de negocio tuviera una inyección, el hash no está a su alcance.
  usuarios: {
    app_inquilino: {
      // `DELETE` al INQUILINO y no a identidad, que es lo contrario de lo que uno esperaría, y es
      // la decisión que más importa de la migración 012.
      //
      // La política del inquilino filtra por organización; la de identidad es `using (true)`. O
      // sea que con identidad el único freno al peor fallo posible —borrar a alguien de OTRA
      // empresa— sería un `where org_id` escrito a mano, que se puede borrar sin que nada falle.
      // Con el inquilino ese fallo es inalcanzable: la fila no se ve, el `delete` toca cero y sale
      // 404. Se acepta una superficie más ancha a cambio de un límite duro.
      tabla: ['DELETE'],
      columnas: {
        SELECT: ['id', 'org_id', 'nombre', 'email', 'activo'],
        // `email` desde la Etapa 12: un correo mal escrito deja a la persona sin poder entrar, y
        // sin esta columna la única salida era borrarla y crearla de nuevo. Se otorgó la columna en
        // vez de mover la ruta a identidad, para no perder la red de la política.
        UPDATE: ['nombre', 'activo', 'email'],
      },
    },
    // Identidad sigue SIN `DELETE`. Es la mitad que no se movió, y es la que importa.
    app_identidad: { tabla: ['SELECT', 'INSERT', 'UPDATE'] },
  },
  permisos: {
    app_identidad: { tabla: ['SELECT'] },
  },
  roles: {
    app_inquilino: { tabla: ['SELECT'] },
    app_identidad: { tabla: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  },
  roles_permisos: {
    app_identidad: { tabla: ['SELECT', 'INSERT', 'DELETE'] },
  },
  usuarios_roles: {
    app_identidad: { tabla: ['SELECT', 'INSERT', 'DELETE'] },
  },
  // Los MISMOS tres que la tabla hermana, y sin `UPDATE`: una fila de asignación no se edita, se
  // pone y se quita. Este mapa compara los privilegios EXACTOS, así que un `UPDATE` otorgado sin
  // declararlo acá se ve — que es para lo que sirve la comparación exacta.
  usuarios_secciones: {
    app_identidad: { tabla: ['SELECT', 'INSERT', 'DELETE'] },
  },
  sesiones: {
    app_identidad: { tabla: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  },
  auditoria_accesos: {
    app_inquilino: { tabla: ['SELECT', 'INSERT'] },
    app_identidad: { tabla: ['SELECT', 'INSERT'] },
  },
  usuarios_segundo_factor: {
    app_identidad: { tabla: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  },
  organizaciones_credenciales: {
    app_identidad: { tabla: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  },
  // Los clientes de una empresa (el nivel 3, `080` y `086`). La empresa los da de alta y los edita por el inquilino,
  // con la red de la política; la subcuenta del CRM, la marca de prueba, la versión del snapshot y la cuenta por
  // omisión las escribe sólo la plataforma: una empresa que escribiera `crm_cuenta_id` podría ocupar la location de
  // otra.
  cuentas: {
    app_inquilino: {
      tabla: ['SELECT'],
      columnas: {
        INSERT: [
          'org_id', 'nombre', 'slug', 'nicho', 'nicho_confirmado_el', 'nicho_confirmado_por', 'nicho_confirmado_desde',
          'modelo_de_negocio', 'pais', 'moneda', 'zona_horaria',
        ],
        UPDATE: [
          'nombre', 'nicho', 'nicho_confirmado_el', 'nicho_confirmado_por', 'nicho_confirmado_desde', 'modelo_de_negocio',
          'pais', 'moneda', 'zona_horaria', 'estado', 'baja_el',
        ],
      },
    },
    app_identidad: { tabla: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  },
  // El comprador y su cuenta de nivel 3 (`145`): lo escribe la activación y lo lee la sesión, sólo identidad. Se
  // inserta y se lee; no se edita ni se borra desde la aplicación (lo borra la cascada del contacto o de la cuenta). Salvo
  // `panel_cerrado` (`159`), que se suelta al enviar el Welcome.
  compradores: {
    app_identidad: { tabla: ['SELECT', 'INSERT'], columnas: { UPDATE: ['panel_cerrado'] } },
  },
};

const TODOS: Privilegio[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];

// `DELETE` NO EXISTE A NIVEL DE COLUMNA, y verificarlo cuesta un error: PostgreSQL
// rechaza `has_column_privilege(..., 'DELETE')` con "unrecognized privilege type".
// Tiene sentido — no se borra "una columna", se borra una fila.
//
// Consecuencia real para este diseño: "el inquilino no puede borrar un usuario" solo
// se puede afirmar A NIVEL DE TABLA. Eso está en `20-invariantes.test.ts`, en la
// afirmación de la segunda capa.
const COLUMNARES: Privilegio[] = ['SELECT', 'INSERT', 'UPDATE'];

test('cada tabla de identidad tiene exactamente los permisos de tabla que le corresponden', async () => {
  for (const [tabla, porRol] of Object.entries(ESPERADO)) {
    for (const rol of ['app_inquilino', 'app_identidad'] as const) {
      const esperado = porRol[rol];
      const conTabla = new Set(esperado?.tabla ?? []);
      for (const priv of TODOS) {
        const f = await unaFila<{ tiene: boolean }>(
          mig,
          'select has_table_privilege($1, $2, $3) as tiene',
          [rol, `identidad.${tabla}`, priv],
        );
        assert.equal(
          f?.tiene,
          conTabla.has(priv),
          `${rol} sobre identidad.${tabla}: ${priv} tendría que ser ${conTabla.has(priv)}`,
        );
      }
    }
  }
});

test('los permisos POR COLUMNA otorgan solo las columnas nombradas', async () => {
  for (const [tabla, porRol] of Object.entries(ESPERADO)) {
    for (const rol of ['app_inquilino', 'app_identidad'] as const) {
      const columnas = porRol[rol]?.columnas;
      if (!columnas) continue;

      const todas = await filas<{ column_name: string }>(
        mig,
        `select column_name from information_schema.columns
          where table_schema = 'identidad' and table_name = $1`,
        [tabla],
      );

      for (const [priv, permitidas] of Object.entries(columnas)) {
        const permitido = new Set(permitidas);
        for (const { column_name } of todas) {
          const f = await unaFila<{ tiene: boolean }>(
            mig,
            'select has_column_privilege($1, $2, $3, $4) as tiene',
            [rol, `identidad.${tabla}`, column_name, priv],
          );
          assert.equal(
            f?.tiene,
            permitido.has(column_name),
            `${rol} sobre identidad.${tabla}.${column_name}: ${priv} tendría que ser ${permitido.has(column_name)}`,
          );
        }
      }
    }
  }
});

test('el hash y las marcas de bloqueo NO son alcanzables por el inquilino, por ninguna vía', async () => {
  // La afirmación que protege lo que el 09 § 2 dice proteger, escrita aparte para que
  // no se pierda entre las genéricas de arriba.
  for (const col of ['password_hash', 'intentos_fallidos', 'bloqueado_hasta', 'debe_cambiar_password']) {
    for (const priv of COLUMNARES) {
      const f = await unaFila<{ tiene: boolean }>(
        mig,
        'select has_column_privilege($1, $2, $3, $4) as tiene',
        ['app_inquilino', 'identidad.usuarios', col, priv],
      );
      assert.equal(f?.tiene, false, `app_inquilino alcanza usuarios.${col} con ${priv}`);
    }
  }
});

test('toda tabla de identidad es ACCESIBLE por al menos un rol', async () => {
  // El punto de esta fila: "una tabla con política perfecta y sin permiso pasa la fila
  // anterior y rompe en producción". Una tabla que nadie puede leer ni escribir es una
  // tabla que va a fallar en la primera consulta, ya desplegada.
  const tablas = await filas<{ relname: string }>(
    mig,
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'identidad' and c.relkind in ('r', 'p') order by c.relname`,
  );
  // Quince desde la `080`: las once de siempre más las cuentas, sus credenciales, qué cuentas ve cada usuario y los
  // acuerdos (modelo multiempresa, Fase 0). Dieciocho desde la `101` (Meta directo): las conexiones de Meta, sus cuentas
  // publicitarias y los viajes de OAuth. Diecinueve desde la `104`: los pedidos de borrado que reenvía Meta. Veinticuatro
  // desde la `130` (el ARIA MCP): clientes de OAuth, pedidos de autorización, conexiones, tokens y llamadas.
  // Veintisiete desde la `136`: los documentos de los agentes, sus versiones y sus entregas. Veintiocho desde la `145`:
  // los compradores (la cuenta de nivel 3 de cada uno y su lead). Veintinueve desde la `152`: las empresas que le
  // compraron a ARIA y su lead.
  assert.equal(tablas.length, 29, 'son veintinueve tablas de identidad');

  for (const { relname } of tablas) {
    const f = await unaFila<{ alcanzable: boolean }>(
      mig,
      `select (has_table_privilege('app_identidad', $1, 'SELECT')
               or has_table_privilege('app_inquilino', $1, 'SELECT')
               or has_any_column_privilege('app_identidad', $1, 'SELECT')
               or has_any_column_privilege('app_inquilino', $1, 'SELECT')) as alcanzable`,
      [`identidad.${relname}`],
    );
    assert.equal(f?.alcanzable, true, `identidad.${relname} no es legible por ningún rol`);
  }
});

test('toda tabla de negocio es accesible para el inquilino, con las cuatro operaciones', async () => {
  // Ésta es la versión del 09 § 4, acotada a `negocio` — donde NO hay permisos por
  // columna, así que `has_table_privilege` sí sirve.
  //
  // Hasta la Etapa 2 este bucle corría sobre cero tablas, y en vez de dejarlo pasar en
  // vacío había una afirmación de que el conteo era cero. Esa afirmación FALLÓ en cuanto
  // apareció `control_aislamiento`, que es exactamente lo que tenía que pasar: obligó a
  // decidir a propósito qué se espera del bucle en vez de heredar una prueba que pasaba
  // sin comprobar nada.
  const tablas = await filas<{ relname: string }>(
    mig,
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'negocio' and c.relkind in ('r', 'p') and not c.relispartition order by c.relname`,
  );
  assert.ok(tablas.length > 0, 'no hay ninguna tabla de negocio: el bucle pasaría en vacío');

  /* ── LA EXCEPCIÓN, DELIBERADA: LO DE SÓLO AGREGAR (`084`) ───────────────────
     Un evento no se edita ni se borra: un hecho que cambia es un evento nuevo. El inquilino lo agrega y lo lee; el
     borrado en cascada al borrar a la persona lo hace la base. La 257 mide las cinco operaciones de los eventos. Las
     particiones se excluyen arriba: se leen a través de su madre. */
  /* Y la historia del lead (`106`): las clasificaciones, las respuestas y los toques, que escriben los disparadores
     de contactos. Lo mismo que los eventos: se agregan y se leen, y se van en cascada con el contacto. */
  const SOLO_AGREGAR: Readonly<Record<string, readonly string[]>> = {
    eventos: ['SELECT', 'INSERT'],
    clasificaciones: ['SELECT', 'INSERT'],
    respuestas_del_lead: ['SELECT', 'INSERT'],
    toques_de_marketing: ['SELECT', 'INSERT'],
    /* Y los managed agents (`110` a `118`): lo que leyeron y lo que hicieron no se pisa ni se borra. Lo que tiene
       estado (la corrida) se actualiza, pero no se borra. Las que sólo aceptan cambios en algunas columnas no tienen
       UPDATE de tabla: tienen el de esas columnas. (La 123 borró los entregables, el Brief estructurado, el research
       en tablas, la Kickoff y las piezas de contenido.) */
    corridas_de_agente: ['SELECT', 'INSERT', 'UPDATE'],
    fuentes_publicas: ['SELECT', 'INSERT'],
    acciones_externas: ['SELECT', 'INSERT'],
    transcripciones: ['SELECT', 'INSERT'],
    // 118: se inserta sólo la fila vacía del lead y se actualizan sólo las salidas (los dos, de columna, no de tabla);
    // no se borra. La 123 suma las columnas del Research y del Estratega.
    respuestas_de_los_agentes: ['SELECT'],
    // 132: lo que el lead respondió, en columnas; lo escribe el disparador de contactos con INSERT y UPDATE de columna
    // (sólo los inputs), no de tabla. No se borra: se va en cascada con el contacto.
    inputs_de_los_agentes: ['SELECT'],
    // 142: el onboarding del comprador. El inquilino inserta y actualiza sólo las columnas del onboarding (de columna, no
    // de tabla), y no lo borra: se va en cascada con el contacto.
    onboardings: ['SELECT'],
    // 153: el formulario de cliente. Lo enviado no se cambia ni se borra; lo de GHL se anota por columna.
    formularios_de_cliente: ['SELECT'],
    // 155: los pedidos a los agentes. Se insertan por columna; lo pedido no se cambia ni se borra.
    pedidos_a_los_agentes: ['SELECT'],
  };

  for (const { relname } of tablas) {
    // Las de la lista se miden en LOS DOS SENTIDOS: tiene lo que dice y NO tiene lo demás. Sin la segunda mitad, borrar
    // el `revoke update, delete` de una tabla de sólo agregar dejaría esto en verde.
    const esperados = SOLO_AGREGAR[relname] ?? TODOS;
    for (const priv of TODOS) {
      const f = await unaFila<{ tiene: boolean }>(
        mig,
        'select has_table_privilege($1, $2, $3) as tiene',
        ['app_inquilino', `negocio.${relname}`, priv],
      );
      // "Una tabla con política perfecta y sin permiso pasa la fila anterior y ROMPE EN
      // PRODUCCIÓN." La función `aplicar_aislamiento()` otorga las cuatro; si alguien
      // creara una tabla de negocio sin llamarla, el corredor de migraciones la rechaza
      // antes — y si igual llegara, esto la agarra.
      assert.equal(
        f?.tiene,
        esperados.includes(priv),
        esperados.includes(priv)
          ? `app_inquilino no tiene ${priv} sobre negocio.${relname}`
          : `app_inquilino tiene ${priv} sobre negocio.${relname}, que es de sólo agregar`,
      );
    }

    // Y el rol de IDENTIDAD no la alcanza, en ninguna de las cuatro. Es la mitad
    // complementaria: la frontera entre dominios se construye con `grant`, no con
    // políticas, porque sin permiso falla fuerte y a la vista.
    for (const priv of TODOS) {
      const f = await unaFila<{ tiene: boolean }>(
        mig,
        'select has_table_privilege($1, $2, $3) as tiene',
        ['app_identidad', `negocio.${relname}`, priv],
      );
      assert.equal(f?.tiene, false, `app_identidad alcanza ${priv} sobre negocio.${relname}`);
    }
  }
});

test('toda vista de identidad corre con los permisos de QUIEN LA INVOCA', async () => {
  // 09 § 2, "lo que ninguna política cubre", punto 2: "una vista se ejecuta con los
  // permisos de su dueño, no de quien la consulta. Una vista sobre tablas de inquilino,
  // creada por el rol que migra, EVADE las políticas del inquilino y devuelve todo."
  //
  // `security_invoker` es lo que lo cierra. Sin esta afirmación, alguien podría
  // recrear la vista sin la opción y nada fallaría hasta que devolviera datos de otro.
  const vistas = await filas<{ relname: string; reloptions: string[] | null }>(
    mig,
    `select c.relname, c.reloptions from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'identidad' and c.relkind = 'v' order by c.relname`,
  );
  // La segunda llega con la `080`: si cada organización participa hoy en los benchmarks. Con los permisos de su dueño
  // (el migrador, sin política sobre los acuerdos) devolvería cero filas sin error, y nadie participaría nunca.
  assert.deepEqual(
    vistas.map((v) => v.relname),
    ['participacion_en_benchmarks', 'usuarios_permisos'],
    'apareció una vista nueva: tiene que declarar security_invoker',
  );
  for (const v of vistas) {
    assert.ok(
      (v.reloptions ?? []).includes('security_invoker=true'),
      `la vista ${v.relname} no declara security_invoker=true`,
    );
  }

  // Y solo la alcanza el rol de identidad: quien la invoca necesita permiso sobre las
  // tres tablas que lee, y el inquilino no lo tiene sobre dos de ellas.
  const identidad = await unaFila<{ tiene: boolean }>(
    mig,
    `select has_table_privilege('app_identidad', 'identidad.usuarios_permisos', 'SELECT') as tiene`,
  );
  const inquilino = await unaFila<{ tiene: boolean }>(
    mig,
    `select has_table_privilege('app_inquilino', 'identidad.usuarios_permisos', 'SELECT') as tiene`,
  );
  assert.equal(identidad?.tiene, true);
  assert.equal(inquilino?.tiene, false);
});

test('toda vista de negocio corre con los permisos de QUIEN LA INVOCA, y el inquilino sólo la lee', async () => {
  // Lo mismo que las de identidad, para las vistas de la historia del lead (la `106`): sobre los eventos y los
  // contactos, con los permisos de su dueño (el migrador, sin política) devolverían cero filas sin error, y con un
  // dueño que viera todo, las de todas las organizaciones.
  const vistas = await filas<{ relname: string; reloptions: string[] | null }>(
    mig,
    `select c.relname, c.reloptions from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'negocio' and c.relkind = 'v' order by c.relname`,
  );
  assert.deepEqual(
    vistas.map((v) => v.relname),
    [
      'embudo_por_dia', 'etapas_del_lead', 'expediente_del_lead',
      'metricas_meta_del_dia', 'respuestas_del_lead_traducidas', 'respuestas_por_lead',
    ],
    'apareció una vista nueva en negocio: tiene que declarar security_invoker y sumarse acá',
  );
  for (const v of vistas) {
    assert.ok((v.reloptions ?? []).includes('security_invoker=true'), `la vista ${v.relname} no declara security_invoker=true`);
    for (const priv of TODOS) {
      const f = await unaFila<{ tiene: boolean }>(mig, 'select has_table_privilege($1, $2, $3) as tiene', [
        'app_inquilino',
        `negocio.${v.relname}`,
        priv,
      ]);
      assert.equal(f?.tiene, priv === 'SELECT', `el inquilino ${priv === 'SELECT' ? 'no lee' : `tiene ${priv} sobre`} negocio.${v.relname}`);
    }
  }
});

test('la vista de permisos efectivos DEVUELVE FILAS, no solo tiene permiso', async () => {
  // Que el permiso exista no es que funcione. Con `security_invoker`, la vista corre con
  // las políticas de quien la invoca — y si una de las tres tablas que lee no tuviera
  // política para `app_identidad`, la vista devolvería CERO FILAS SIN ERROR.
  //
  // Ése es el modo de falla que este diseño persigue en todas partes: un éxito
  // reportado que no ocurrió. Un portero que resuelve "cero capacidades" para todo el
  // mundo rechaza todo, y el síntoma sería "no tengo permisos" en vez de "la vista está
  // vacía".
  const f = await unaFila<{ n: number }>(
    ident,
    `select count(*)::int as n from identidad.usuarios_permisos up
        join identidad.usuarios u on u.id = up.usuario_id
       where u.es_admin_principal`,
  );
  assert.ok(
    (f?.n ?? 0) > 0,
    'la vista de permisos efectivos no devuelve nada para el fundador: tiene el rol de plataforma con todas las capacidades',
  );

  // Y el fundador tiene EXACTAMENTE todas las capacidades del catálogo, por la vista
  // —no por la tabla— que es el camino que va a recorrer el portero.
  const cotejo = await unaFila<{ suyas: number; total: number }>(
    ident,
    `select (select count(distinct up.permiso) from identidad.usuarios_permisos up
               join identidad.usuarios u on u.id = up.usuario_id
              where u.es_admin_principal)::int as suyas,
            (select count(*) from identidad.permisos)::int as total`,
  );
  assert.equal(cotejo?.suyas, cotejo?.total);
});

test('el rol de plataforma tiene TODAS las capacidades cargadas en la tabla', async () => {
  // EJECUCION § 3 cerró que no hay atajo en el portero: "con las capacidades en la
  // tabla hay un solo camino, y una prueba de catálogo garantiza que el rol de
  // plataforma las tenga todas".
  //
  // Sin esta prueba, la decisión de no tener atajo se paga sin obtener su beneficio:
  // una capacidad nueva que nadie le agregue al superadministrador lo deja sin ella, en
  // silencio.
  const f = await unaFila<{ faltan: number; total: number }>(
    ident,
    `select (select count(*) from identidad.permisos p
              where not exists (select 1 from identidad.roles_permisos rp
                                  join identidad.roles r on r.id = rp.rol_id
                                 where r.clave = 'superadministrador' and rp.permiso = p.clave))::int as faltan,
            (select count(*) from identidad.permisos)::int as total`,
  );
  assert.ok((f?.total ?? 0) > 0, 'el catálogo de capacidades está vacío');
  assert.equal(f?.faltan, 0, `al superadministrador le faltan ${f?.faltan} capacidades`);
});

test('el administrador NO tiene las capacidades de organizaciones', async () => {
  // El administrador de un cliente no da de alta organizaciones ni las lista: eso es
  // del rol de plataforma. Si las tuviera, cualquier administrador podría enumerar
  // clientes.
  const f = await unaFila<{ n: number }>(
    ident,
    `select count(*)::int as n from identidad.roles_permisos rp
        join identidad.roles r on r.id = rp.rol_id
       where r.clave = 'administrador' and rp.permiso like 'organizaciones.%'`,
  );
  assert.equal(f?.n, 0);
});
