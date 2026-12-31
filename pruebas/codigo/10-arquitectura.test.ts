// ADR-0202 — Toda operación abre el contexto de su organización. INNEGOCIABLE.
// ADR-0203 — Un solo lugar crea el cliente de base.
// ADR-0209 — Ninguna operación cruza los dos dominios sin decirlo.
// ADR-0211 — Solo los archivos autorizados usan el acceso sin filtro.
// Tipo: Código.
//
// ═══════════════════════════════════════════════════════════════════════════════
// ES ANÁLISIS ESTÁTICO ESCRITO COMO PRUEBA, Y ES LO MÁS VALIOSO DEL SISTEMA
//
// "Un portero es inútil si una operación se olvida de llamarlo. Y olvidarse NO FALLA:
// la operación funciona, sin verificar nada" (03 § 6).
//
// "Parece rudimentario y es lo más valioso del sistema: una operación nueva que se
// olvide del portero rompe la suite, que es la única forma de que no se olvide — sobre
// todo si el código lo escribe un asistente que no leyó esta documentación."
//
// En el sistema del que salen estas notas, CATORCE operaciones ya estaban escritas sin
// activar el contexto de organización. Ninguna fallaba: leían los datos de la
// organización equivocada. El 04 § 7 lo dice sin vueltas: "escribila antes de la segunda
// operación, no después de la decimocuarta".
//
// Hoy no hay ni una operación. Por eso estas pruebas se escriben AHORA, cuando el conteo
// es cero y no cuesta nada, en vez de cuando ya hay catorce.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { archivosFuente, archivosQueContienen, RAIZ } from '../apoyo/fuente.ts';
import {
  ARCHIVOS_AUTORIZADOS,
  CRUZAN_LOS_DOS_DOMINIOS,
  RUTAS_PUBLICAS,
  RUTAS_SIN_BASE,
} from '../apoyo/autorizados.ts';

/**
 * Los manejadores de ruta del App Router.
 *
 * Las CUATRO extensiones, no solo `.ts`: `pageExtensions` por omisión es
 * `['tsx','ts','jsx','js']` y el emparejador de Next acepta las cuatro para `route`
 * (`node_modules/next/dist/server/lib/find-page-file.js`). Los grupos entre paréntesis, los
 * corchetes de las rutas dinámicas y las arrobas de las rutas paralelas **no cambian el
 * nombre del archivo**, así que el recorrido recursivo los cubre solo.
 *
 * LO QUE SE LE ESCAPA, dicho acá para que nadie lo descubra tarde: las rutas de metadatos
 * (`sitemap`, `opengraph-image`, `icon`, `robots`, `manifest`) se compilan a manejadores de
 * ruta que exportan `GET`, pueden consultar la base, **no se llaman `route.*`** y salen con
 * caché PÚBLICA. Hoy no existe ninguna, y la comprobación de abajo lo afirma.
 */
function manejadoresDeRuta(): string[] {
  const dir = join(RAIZ, 'app');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /^route\.(ts|js|tsx|jsx)$/.test(e.name))
    .map((e) => relative(RAIZ, join(e.parentPath, e.name)).split(sep).join('/'))
    .sort();
}

/** Los métodos HTTP que un manejador de ruta puede exportar. */
const METODOS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

/**
 * Los métodos exportados por un archivo, con el cuerpo de cada uno.
 *
 * POR QUÉ POR MÉTODO Y NO POR ARCHIVO, que es el agujero de la versión literal del 03 § 6
 * (*"afirmar que codigo contiene 'exigir('"*): un `route.ts` con `GET` y `POST` donde **solo
 * `GET`** llama al portero pasa la comprobación a nivel de archivo. El `POST` queda abierto y
 * responde 200.
 *
 * El corte por método es textual —desde `export … function METODO(` hasta el próximo— y no un
 * analizador. Para lo que se busca —¿aparece el portero dentro de este cuerpo?— errar
 * partiendo de más produce un falso ROJO visible, no un falso verde.
 */
function metodosDe(limpio: string): { metodo: string; cuerpo: string }[] {
  const marcas: { metodo: string; desde: number }[] = [];
  for (const m of METODOS) {
    const re = new RegExp(`export\\s+(?:async\\s+)?(?:function\\s+${m}\\b|const\\s+${m}\\b)`, 'g');
    for (let hit = re.exec(limpio); hit; hit = re.exec(limpio)) {
      marcas.push({ metodo: m, desde: hit.index });
    }
  }
  marcas.sort((a, b) => a.desde - b.desde);
  return marcas.map((mk, i) => ({
    metodo: mk.metodo,
    cuerpo: limpio.slice(mk.desde, marcas[i + 1]?.desde ?? limpio.length),
  }));
}

// ─── ADR-0203 · un solo lugar crea el cliente ───────────────────────────────

test('ADR-0203 · solo `lib/datos/capa.ts` construye un cliente de base', () => {
  // El 04 § 7 explica por qué su texto dice EXACTAMENTE DOS y no UNO: "escrita como 'un
  // solo lugar', esta prueba falla sobre código correcto la primera vez que exista el
  // segundo dominio — y una prueba que falla sobre lo correcto se ignora, que es como
  // mueren las pruebas arquitectónicas".
  //
  // La reconciliación con la fila de PRUEBAS: UN ARCHIVO, DOS CLIENTES. `crearCliente(`
  // aparece en un solo archivo; ese archivo construye uno por dominio.
  assert.deepEqual(archivosQueContienen(/\bcrearCliente\s*\(/), ['lib/datos/capa.ts']);
});

test('ADR-0203 · nadie fuera de la capa de datos importa el controlador', () => {
  // El controlador es `pg`. Si otro archivo lo importa, puede abrir su propia conexión y
  // saltearse el régimen entero — sin que nada falle.
  //
  // `pruebas/apoyo/conexiones.ts` sí lo importa, a propósito: las pruebas de base y de
  // catálogo necesitan conectarse como un rol concreto y afirmar que una operación FALLA.
  // `archivosFuente()` excluye `pruebas/` por omisión, así que no aparece acá — y la
  // afirmación complementaria de abajo cierra el hueco que eso abre.
  const importan = archivosFuente().filter((a) => /from\s+['"]pg['"]/.test(a.limpio));
  assert.deepEqual(
    importan.map((a) => a.ruta).sort(),
    [
      // La capa de datos: es su trabajo, y el único constructor de clientes del proyecto.
      'lib/datos/capa.ts',
      // El arranque del clúster y la fase `verificar`: se conectan como un ROL CONCRETO para
      // crear objetos del clúster y para afirmar qué ve cada uno. Eso no es acceso a datos de
      // la aplicación, es inspección.
      'scripts/db.mjs',
      // Las comprobaciones contra el proveedor administrado. Mismo caso que `db.mjs`, y por eso
      // está acá y no en la capa: inspecciona el catálogo como `migrador` y comprueba que las
      // FRONTERAS ENTRE DOMINIOS LANZAN — dos cosas que por definición no pueden pasar por la
      // capa de datos, porque lo que verifican es que la capa no alcance.
      //
      // Sus lecturas de negocio SÍ van por `conOrganizacion()` y `datos()`: no pone
      // `app.org_id` a mano, y `ADR-0201` lo hace cumplir.
      'scripts/compatibilidad.mjs',
      // El sembrado de los agentes BORRA sus empresas sintéticas como `postgres`: quitar una empresa es
      // vaciar `negocio` e `identidad` a la vez, y cada rol de la aplicación ve uno solo. Escribe por la
      // capa; sólo el borrado va por fuera, y sólo contra un anfitrión local (`exigirBaseLocalParaLosCasos`).
      'db/sembrado/casos-de-los-agentes.ts',
    ].sort(),
    'un archivo nuevo importa `pg`: o va en la capa de datos, o hay que justificarlo acá',
  );
});

test('ADR-0203 · nada de `app/` ni `lib/` importa de `pruebas/`', () => {
  // La afirmación complementaria, sin la cual excluir `pruebas/` del recorrido sería un
  // agujero: si el código de producción importara de ahí, alcanzaría el cliente crudo
  // por una puerta que ninguna prueba mira.
  const malos = archivosFuente(['app', 'lib', 'components'])
    .filter((a) => /from\s+['"][^'"]*pruebas\//.test(a.limpio))
    .map((a) => a.ruta);
  assert.deepEqual(malos, []);
});

// ─── La exención de `RUTAS_SIN_BASE` se comprueba, no se cree ───────────────

test('ADR-0202 · las rutas exentas por no tocar la base, de verdad no la tocan', () => {
  // Sin esta prueba, `RUTAS_SIN_BASE` sería un permiso permanente: alguien agrega una consulta
  // a una ruta exenta, la exención la salta de `ADR-0202`, y queda una consulta SIN AISLAR que
  // la lista prometía que no existía. Es el mismo argumento que la comprobación de entradas
  // muertas de `ARCHIVOS_AUTORIZADOS` hace para la suya.
  assert.ok(RUTAS_SIN_BASE.length > 0, 'la lista está vacía: el bucle pasaría en vacío');

  for (const ruta of RUTAS_SIN_BASE) {
    const contenido = archivosFuente(['app']).find((a) => a.ruta === ruta);
    assert.ok(contenido, `RUTAS_SIN_BASE nombra ${ruta}, que no existe: sacala de la lista`);

    // Las tres puertas a la base. `datos(` cubre las consultas de negocio, y las otras dos los
    // dos contextos. Si aparece cualquiera, la ruta toca la base y la exención no corresponde.
    for (const [patron, nombre] of [
      [/\bconOrganizacion\s*\(/, 'conOrganizacion('],
      [/\bconIdentidad\b\s*(?:<[^>]*>)?\s*\(/, 'conIdentidad('],
      [/\bdatos\s*\(\s*\)/, 'datos()'],
    ] as const) {
      assert.doesNotMatch(
        contenido.limpio,
        patron,
        `${ruta} está en RUTAS_SIN_BASE —"no toca la base"— pero usa \`${nombre}\`. O saca la ` +
          'consulta, o saca la ruta de la lista y hacela abrir el contexto de su organización.',
      );
    }
  }
});

// ─── ADR-0211 · la escotilla, solo donde está autorizada ────────────────────

test('ADR-0211 · solo los archivos autorizados usan `conIdentidad(`', () => {
  // El patrón tolera el genérico de TypeScript, y NO es un detalle de estilo:
  // `conIdentidad<T>(` **no contiene la cadena literal `conIdentidad(`**. EJECUCION § 6
  // dice que los nombres son las cadenas que buscan las pruebas — y en TypeScript la
  // DECLARACIÓN de una función genérica no coincide con esa cadena, aunque todas sus
  // llamadas sí. Sin el grupo opcional, el archivo que define la escotilla queda
  // invisible para su propia prueba, y la comprobación de entradas muertas lo delata.
  const usan = archivosQueContienen(/\bconIdentidad\b\s*(?:<[^>]*>)?\s*\(/);
  assert.deepEqual(
    usan.filter((r) => !ARCHIVOS_AUTORIZADOS.includes(r)),
    [],
    'un archivo usa el acceso sin filtro sin estar autorizado: agregalo a ' +
      'pruebas/apoyo/autorizados.ts a mano, en un cambio que alguien revise',
  );

  // Entradas MUERTAS. Sin esto, la lista blanca se convierte en permiso permanente: una
  // autorización que ya no hace falta queda habilitando algo que nadie va a volver a
  // mirar.
  assert.deepEqual(
    ARCHIVOS_AUTORIZADOS.filter((r) => !usan.includes(r)),
    [],
    'hay entradas muertas en ARCHIVOS_AUTORIZADOS: sacalas',
  );
});

// ─── ADR-0209 · los dos dominios en un archivo ──────────────────────────────

test('ADR-0209 · ningún archivo nuevo cruza los dos dominios sin decirlo', () => {
  // Entre dominios NO hay atomicidad: son dos transacciones distintas y una puede
  // confirmar y la otra fallar. Si la segunda mitad falla, la respuesta va a decir que
  // todo salió bien porque la primera funcionó — un éxito reportado que no ocurrió.
  //
  // `PRUEBAS.md` dice que estos archivos "se revisan a mano". Eso no es una prueba. Acá
  // está como lista blanca: un archivo nuevo en la intersección rompe la suite.
  const cruzan = archivosFuente()
    .filter(
      (a) =>
        /\bconIdentidad\b\s*(?:<[^>]*>)?\s*\(/.test(a.limpio) &&
        /\bconOrganizacion\b\s*(?:<[^>]*>)?\s*\(/.test(a.limpio),
    )
    .map((a) => a.ruta);

  assert.deepEqual(
    cruzan.filter((r) => !CRUZAN_LOS_DOS_DOMINIOS.includes(r)),
    [],
    'un archivo nuevo escribe en los dos dominios: no hay atomicidad entre ellos, así ' +
      'que tiene que decir en su propio código qué pasa si la segunda mitad falla',
  );
  assert.deepEqual(
    CRUZAN_LOS_DOS_DOMINIOS.filter((r) => !cruzan.includes(r)),
    [],
    'hay entradas muertas en CRUZAN_LOS_DOS_DOMINIOS: sacalas',
  );
});

// ─── ADR-0202 · toda operación abre el contexto ─────────────────────────────

test('ADR-0202 · todo manejador de ruta abre el contexto de su organización', () => {
  const rutas = manejadoresDeRuta();

  // El cable trampa que estuvo armado desde la Etapa 1 decía `deepEqual(rutas, [])` —"hoy no
  // hay ninguno"— y DISPARÓ al aparecer el primer manejador, que es exactamente para lo que
  // estaba. Lo reemplaza la guarda contraria: ahora la prueba exige que HAYA manejadores,
  // porque un bucle sobre cero archivos pasa siempre y *"una prueba que pasa en vacío es peor
  // que ninguna"* (09 § 4).
  assert.ok(rutas.length > 0, 'no hay ningún manejador de ruta: el bucle pasaría en vacío');

  for (const ruta of rutas) {
    if (RUTAS_PUBLICAS.includes(ruta)) continue;
    // Las operaciones del dominio de IDENTIDAD —login, alta de usuarios y de
    // organizaciones, la lista para las tareas programadas— legítimamente NUNCA abren
    // contexto de inquilino y tampoco son públicas: van en la misma lista de autorizados.
    // Sin esa exención, esta prueba falla sobre operaciones correctas — y una prueba que
    // falla sobre lo correcto se termina ignorando.
    if (ARCHIVOS_AUTORIZADOS.includes(ruta)) continue;
    // La ruta de la sonda delega en `lib/deteccion/sonda.ts`, que SÍ abre el contexto de cada
    // organización de control. Está en `ARCHIVOS_AUTORIZADOS` y `CRUZAN_LOS_DOS_DOMINIOS` con su
    // justificación; la ruta es una cáscara con autenticación propia.
    if (ruta === 'app/api/sonda/route.ts') continue;
    // El Welcome del comprador (tanda G): la ruta pasa por el portero y lee el vínculo de la sesión; abrir, guardar y
    // enviar están en `lib/onboarding/enviar.ts`, que SÍ abre el contexto de la cuenta VENDEDORA del vínculo (se afirma
    // acá). No es `ambitoDe(contexto)` a propósito: la sesión es la de la cuenta de nivel 3 del comprador, y el lead vive
    // en la cuenta que le vendió. Por eso tampoco abre el contexto en la ruta misma (la 265 lo exigiría con `ambitoDe(`).
    // La agenda del Welcome (156): igual, con el vínculo de la sesión; `lib/onboarding/agenda.ts` abre el de la vendedora.
    if (ruta === 'app/api/welcome/agenda/route.ts') {
      assert.match(archivosFuente(['lib']).find((a) => a.ruta === 'lib/onboarding/agenda.ts')?.limpio ?? '', /ambito = ambitoDeUnCliente\(d\.orgId, d\.cuentaId\)[^]*\bconOrganizacion\(ambito,/, 'la agenda dejó de abrir el contexto de la vendedora');
      assert.match(archivosFuente(['app']).find((a) => a.ruta === ruta)?.limpio ?? '', /const d = await vinculoDeLaSesion\(contexto\)/, 'la agenda no usa el vínculo de la sesión');
      continue;
    }
    if (ruta === 'app/api/welcome/route.ts') {
      const lib = archivosFuente(['lib']).find((a) => a.ruta === 'lib/onboarding/enviar.ts');
      assert.match(lib?.limpio ?? '', /\bconOrganizacion\(ambitoDeUnCliente\(/, 'lib/onboarding/enviar.ts dejó de abrir el contexto de la cuenta vendedora');
      const ruta_ = archivosFuente(['app']).find((a) => a.ruta === ruta);
      assert.match(ruta_?.limpio ?? '', /vinculoDeLaSesion\(contexto\)/, 'el Welcome no saca el destino del vínculo de la sesión');
      continue;
    }
    // La activación del Welcome (tanda G): la misma forma. La ruta sólo compara la firma del token; leer al lead y
    // activar están en `lib/welcome/activar.ts`, que SÍ abre el contexto de la organización del token (se afirma acá).
    if (ruta === 'app/api/welcome/activar/[token]/route.ts') {
      const lib = archivosFuente(['lib']).find((a) => a.ruta === 'lib/welcome/activar.ts');
      assert.match(lib?.limpio ?? '', /\bconOrganizacion\s*\(/, 'lib/welcome/activar.ts dejó de abrir el contexto');
      continue;
    }
    // Los pedidos a los agentes (2026-12-28): la ruta pasa por el portero y manda el ámbito de la SESIÓN; `lib/mcp/pedidos.ts`
    // abre el contexto con ése, porque entre leer y anotar está GoHighLevel (las dos cosas se afirman acá).
    if (ruta === 'app/api/panel-mcp/pedidos/route.ts') {
      assert.match(archivosFuente(['lib']).find((a) => a.ruta === 'lib/mcp/pedidos.ts')?.limpio ?? '', /function pedir\(ambito: Ambito,[^]*?\bconOrganizacion\(ambito,/, 'pedir dejó de abrir el contexto');
      assert.match(archivosFuente(['app']).find((a) => a.ruta === ruta)?.limpio ?? '', /pedir\(ambitoDe\(contexto, PANTALLA\),/, 'los pedidos no usan el ámbito de la sesión');
      continue;
    }
    // El formulario de cliente (2026-12-28): la ruta pasa por el portero, deja afuera al cliente final y manda la empresa de
    // la SESIÓN; `lib/formCliente/enviar.ts` busca su cuenta y SÍ abre el contexto (las dos cosas se afirman acá).
    if (ruta === 'app/api/panel-mcp/form-cliente/route.ts') {
      const lib = archivosFuente(['lib']).find((a) => a.ruta === 'lib/formCliente/enviar.ts');
      assert.match(lib?.limpio ?? '', /ambito = ambitoDeUnCliente\(p\.orgId, cuenta\.id\)[^]*\bconOrganizacion\(ambito,/, 'lib/formCliente/enviar.ts dejó de abrir el contexto de la cuenta de la empresa');
      const ruta_ = archivosFuente(['app']).find((a) => a.ruta === ruta);
      assert.match(ruta_?.limpio ?? '', /orgId: contexto\.orgEfectiva,/, 'el formulario de cliente no usa la empresa de la sesión');
      continue;
    }
    // Los documentos hechos para la cuenta que se mira (2026-12-31): como el Welcome, de quién son sale del vínculo de la SESIÓN, y
    // `lib/panelMcp/documentosDeLaCuenta.ts` abre el contexto de la cuenta que le vendió (las dos cosas se afirman acá).
    if (ruta === 'app/api/panel-mcp/documentos/route.ts') {
      const lib = archivosFuente(['lib']).find((a) => a.ruta === 'lib/panelMcp/documentosDeLaCuenta.ts')?.limpio ?? '';
      assert.equal(lib.match(/\bconOrganizacion\(ambitoDeUnCliente\(d\.orgId, d\.cuentaId\)/g)?.length, 2, 'los documentos dejaron de abrir el contexto de la cuenta vendedora');
      assert.match(archivosFuente(['app']).find((a) => a.ruta === ruta)?.limpio ?? '', /await destinoDeLosDocumentos\(contexto\)/, 'los documentos no salen del vínculo de la sesión');
      continue;
    }
    // Los clientes de la empresa en el panel (2026-12-23): la ruta pasa por el portero y deja afuera al cliente final; la
    // lista la arma `lib/panelMcp/clientes.ts`, que SÍ abre el contexto de la organización de la sesión (se afirma acá).
    if (ruta === 'app/api/panel-mcp/clientes/route.ts') {
      const lib = archivosFuente(['lib']).find((a) => a.ruta === 'lib/panelMcp/clientes.ts');
      assert.match(lib?.limpio ?? '', /\bconOrganizacion\(\{ orgId: contexto\.orgEfectiva,/, 'lib/panelMcp/clientes.ts dejó de abrir el contexto de la sesión');
      continue;
    }
    // Los proxies autenticados que no tocan la base. No hay contexto que abrir porque no hay
    // consulta que aislar — y más abajo se AFIRMA que de verdad no consultan nada, así que la
    // exención no puede volverse mentira sin que una prueba lo diga.
    if (RUTAS_SIN_BASE.includes(ruta)) continue;

    const contenido = archivosFuente(['app']).find((a) => a.ruta === ruta);
    assert.ok(contenido, `no se pudo leer ${ruta}`);
    assert.match(
      contenido.limpio,
      /\bconOrganizacion\s*\(/,
      `${ruta} no abre el contexto de organización. Olvidarse no falla: la operación ` +
        'funciona y lee los datos de la organización equivocada.',
    );
  }
});

// ─── El léxico: los nombres SON las cadenas que buscan las pruebas ──────────

test('los nombres del léxico existen, y los sinónimos prohibidos no', () => {
  // EJECUCION § 6: "Los nombres son las cadenas que buscan las pruebas. Un sinónimo rompe
  // la prueba sin romper el código, que es la peor combinación."
  //
  // Esta prueba es la que hace que esa frase sea verdad y no una intención. Sin ella, un
  // renombre deja todas las pruebas de arriba buscando cadenas que ya no existen — y
  // pasando, porque no encuentran nada que objetar.
  const fuente = archivosFuente();
  const contiene = (p: RegExp) => fuente.some((a) => p.test(a.limpio));

  assert.ok(contiene(/\bconOrganizacion\s*\(/), 'falta `conOrganizacion(`');
  assert.ok(contiene(/\bconIdentidad\s*\(/), 'falta `conIdentidad(`');
  assert.ok(contiene(/\bcrearCliente\s*\(/), 'falta `crearCliente(`');

  // `activarContexto` NO existe: EJECUCION § 6 lo nombra, pero § 3 cerró la primitiva que
  // ENVUELVE Y CIERRA, y `activarContexto` es por construcción la que entra sin cerrar.
  // Decisión confirmada y documentada en docs/1-plataforma/LEXICO.md.
  const prohibidos: Array<[string, RegExp]> = [
    ['activarContexto', /\bactivarContexto\s*\(/],
    ['dbSinScope', /\bdbSinScope\s*\(/],
    ['createClient', /\bcreateClient\s*\(/],
    ['super_admin', /\bsuper_admin\b/],
    ['empresa_id', /\bempresa_id\b/],
  ];
  for (const [nombre, patron] of prohibidos) {
    const malos = fuente.filter((a) => patron.test(a.limpio)).map((a) => a.ruta);
    assert.deepEqual(malos, [], `sinónimo prohibido \`${nombre}\` en: ${malos.join(', ')}`);
  }
});

test('ninguna primitiva de caché bajo `app/`', () => {
  // EJECUCION § 2 prohíbe "cualquier primitiva de caché" en rutas del API. Verificado en
  // los docs de Next 16.3: los manejadores de ruta NO se cachean por omisión con
  // `cacheComponents` sin activar, así que "nada se cachea" es el comportamiento por
  // defecto — y esta búsqueda es lo que impide que alguien lo cambie sin decidirlo.
  const vocabulario = [
    /'use cache'/,
    /\bunstable_cache\b/,
    /\bcacheLife\b/,
    /\bcacheTag\b/,
    /\brevalidateTag\b/,
    /\brevalidatePath\b/,
    /\bupdateTag\b/,
    /export\s+const\s+(dynamic|revalidate|fetchCache|dynamicParams|experimental_ppr)\b/,
    /cache:\s*['"]force-cache['"]/,
    // `generateStaticParams` SOLA, sin ninguna otra opción, ya activa la generación
    // estática (`is-static-gen-enabled.js`).
    /\bgenerateStaticParams\b/,
    /\bnext:\s*\{\s*revalidate/,
  ];
  for (const patron of vocabulario) {
    assert.deepEqual(
      archivosQueContienen(patron, ['app']),
      [],
      `primitiva de caché ${patron} bajo app/`,
    );
  }

  // LA TRAMPA DE ESTA LISTA, verificada en el código de Next y no deducida:
  //
  //   isStaticGenEnabled = dynamic === 'force-static' || dynamic === 'error'
  //                     || revalidate === false || (revalidate !== undefined && revalidate > 0)
  //                     || typeof generateStaticParams === 'function'
  //
  // Los documentos de Next describen `revalidate = false` como *"(default)"*, así que alguien
  // lo escribe **para ser explícito** — y con eso el manejador entra en generación estática.
  // Lo mismo `dynamic = 'error'`. Los dos son un cambio de régimen escrito con la intención
  // opuesta, y por eso la búsqueda prohíbe el `export const` entero en vez de sus valores.
  //
  // Y hay un empujón para escribirlos: el 08 § 3 regla 1 pide *"toda ruta autenticada se
  // declara dinámica, explícitamente"*. En esta versión la única forma de hacerlo es
  // `export const dynamic = 'force-dynamic'`, que es una primitiva de caché — justo lo que
  // `EJECUCION` § 2 prohíbe. Gana `EJECUCION`, y la explicitud se consigue de dos formas que
  // no son primitivas: esta búsqueda (que no se puede olvidar, a diferencia de una
  // declaración por archivo) y el `Cache-Control: no-store` de `lib/autorizacion/respuesta.ts`.
  assert.match(
    archivosFuente(['lib']).find((a) => a.ruta === 'lib/autorizacion/respuesta.ts')?.limpio ?? '',
    /cache-control['"]\s*,\s*['"]no-store/,
    'el constructor de respuestas tiene que poner `no-store` explícito',
  );
});

test('la caché no se puede activar por la puerta de al lado', () => {
  // La comprobación anterior mira `app/`. Ésta mira la CONFIGURACIÓN, y la lista es más larga
  // que `cacheComponents` porque hay varias formas de habilitar lo mismo. La que más importa:
  // `experimental.useCache: true` habilita `'use cache'` **sin** `cacheComponents` — en
  // `node_modules/next/dist/server/config.js`, `result.experimental.useCache =
  // result.cacheComponents` solo cuando el usuario NO lo definió.
  const config = archivosFuente(['.']).find((a) => a.ruta === 'next.config.mjs');
  const texto = config?.limpio ?? '';
  assert.ok(texto.length > 0, 'no se pudo leer next.config.mjs');

  for (const clave of [
    'cacheComponents',
    'useCache',
    'dynamicIO',
    'ppr',
    'cacheLife',
    'cacheHandlers',
    'expireTime',
    'staleTimes',
  ]) {
    assert.doesNotMatch(
      texto,
      new RegExp(`\\b${clave}\\b`),
      `${clave} en next.config.mjs cambia el régimen de caché de todo el proyecto`,
    );
  }
  // `output: 'export'` convertiría todo en estático y los manejadores de ruta dejarían de
  // existir como tales.
  assert.doesNotMatch(texto, /output\s*:\s*['"]export['"]/);
});

test('ningún `use server`: una acción exportada es alcanzable por un POST directo', () => {
  // EJECUCION § 2 lo prohíbe, y verificado en los docs de Next 16.3 no hay interruptor de
  // configuración: `serverActions` solo expone `allowedOrigins` y `bodySizeLimit`. Una
  // acción exportada "es alcanzable por un POST directo, no solo a través de la interfaz"
  // AUNQUE NADIE LA IMPORTE.
  //
  // Así que la prohibición es enforceable SOLO por esta búsqueda — y tiene que matchear
  // directivas en línea, no solo al principio del archivo. Esta fila NO está en
  // `PRUEBAS.md`: hay que agregarla.
  assert.deepEqual(archivosQueContienen(/['"]use server['"]/), []);
});

test('`cacheComponents` no está activado', () => {
  const config = archivosFuente(['.']).find((a) => a.ruta === 'next.config.mjs');
  // `archivosFuente(['.'])` no recorre la raíz, así que se lee directo.
  const texto = config?.limpio ?? '';
  assert.doesNotMatch(
    texto + archivosFuente(['app', 'lib']).map((a) => a.limpio).join('\n'),
    /cacheComponents\s*:\s*true/,
    'activar Cache Components cambia el régimen de caché de todo el proyecto',
  );
});

test('ADR-0201 · un solo archivo pone `app.org_id`', () => {
  // Lo encontró una verificación adversarial de la Etapa 2, y es el complemento exacto de
  // ADR-0203: si `crearCliente(` vive en un solo lugar para que nadie abra una conexión
  // por su cuenta, `set_config('app.org_id'` tiene que vivir en un solo lugar por el
  // mismo motivo. Es la variable de la que depende TODO el aislamiento.
  //
  // El agujero concreto: `datos()` entrega la transacción cruda, así que código de
  // negocio puede correr `set_config('app.org_id', <otra>, true)` sobre ella y quedar
  // leyendo otra organización mientras `organizacionActual()` sigue diciendo la primera.
  // No es un salto de la política —la base hace exactamente lo que le pidieron— pero
  // convierte el contexto en una sugerencia, y una revisión no lo ve.
  //
  // No hace falta prohibir el SQL crudo ni sacarle la transacción a nadie: basta con que
  // poner la variable a mano ROMPA LA SUITE.
  assert.deepEqual(
    archivosQueContienen(/set_config\s*\(\s*['"]app\.org_id['"]/).filter(
      (r) => r !== 'lib/datos/contexto.ts',
    ),
    [],
    'la variable de la organización se pone en `conOrganizacion()` y en ningún otro lado',
  );

  // La otra mitad, sin la que ésta pasaría si alguien renombrara la variable: el archivo
  // autorizado SÍ la pone. Es la comprobación de entrada muerta de una lista de uno.
  assert.deepEqual(archivosQueContienen(/set_config\s*\(\s*['"]app\.org_id['"]/), [
    'lib/datos/contexto.ts',
  ]);
});

test('ADR-0201 · y un solo archivo pone `app.cuentas`, la segunda llave', () => {
  // La misma regla para la variable de las subcuentas del modelo multiempresa (Fase 0, 2026-10-16): la política por
  // cuenta la exige, y poner otra lista a mano sobre la transacción cruda de `datos()` dejaría leyendo cuentas que la
  // sesión no tiene. Las dos mitades, como la de arriba.
  assert.deepEqual(
    archivosQueContienen(/set_config\s*\(\s*['"]app\.cuentas['"]/).filter((r) => r !== 'lib/datos/contexto.ts'),
    [],
    'la variable de las cuentas se pone en `conOrganizacion()` y en ningún otro lado',
  );
  assert.deepEqual(archivosQueContienen(/set_config\s*\(\s*['"]app\.cuentas['"]/), ['lib/datos/contexto.ts']);
});

test('ADR-0201 · y un solo archivo pone `app.toda_la_organizacion`, la tercera', () => {
  // El nivel 3 (2026-10-18): la variable que separa a la empresa —que ve la organización entera— del cliente final,
  // que sólo ve sus cuentas. Ponerla en `'si'` a mano sobre la transacción cruda le abriría al cliente final todo lo
  // que es de la organización. Las dos mitades, como las de arriba.
  assert.deepEqual(
    archivosQueContienen(/set_config\s*\(\s*['"]app\.toda_la_organizacion['"]/).filter((r) => r !== 'lib/datos/contexto.ts'),
    [],
    'la variable de la organización entera se pone en `conOrganizacion()` y en ningún otro lado',
  );
  assert.deepEqual(archivosQueContienen(/set_config\s*\(\s*['"]app\.toda_la_organizacion['"]/), ['lib/datos/contexto.ts']);
});

// ─── Que el código esté DENTRO del repositorio ──────────────────────────────

test('ningún archivo de código está ignorado por git', async () => {
  // ── EL DEFECTO QUE ESTO ATRAPA, Y CÓMO SE PAGÓ ────────────────────────────
  //
  // `.gitignore` tiene `credenciales*` y `secretos*` — dos reglas por PREFIJO y sin
  // extensión, puestas a propósito así: un volcado de credenciales se llama "credenciales de
  // produccion" y no tiene extensión, y este repositorio es público.
  //
  // El 2026-08-24 esa regla se tragó `components/ajustes/Credenciales.jsx`, que es un
  // componente de React. Y falló de la peor forma posible: **el build LOCAL pasaba**, porque
  // el archivo está en el disco. `npm run build`, `npm test` y los tipos, todo en verde. Solo
  // se cayó al construir desde el repositorio, con `Module not found`.
  //
  // O sea que ninguna comprobación que corra sobre el disco puede verlo. Hay que preguntarle
  // a git, que es lo único que sabe qué se va a publicar.
  const { execFileSync } = await import('node:child_process');

  const fuentes = archivosFuente(['app', 'components', 'lib']).map((a) => a.ruta);
  assert.ok(fuentes.length > 50, 'no se encontraron archivos de código: la prueba sería vacua');

  // `check-ignore` devuelve las rutas ignoradas y sale con 1 cuando no hay ninguna, que es el
  // caso bueno. Se le pasan todas juntas: una llamada por archivo son cientos de procesos.
  let ignorados: string[] = [];
  try {
    const salida = execFileSync('git', ['check-ignore', '--stdin'], {
      cwd: RAIZ,
      input: fuentes.join('\n'),
      encoding: 'utf8',
    });
    ignorados = salida.split('\n').map((l) => l.trim()).filter(Boolean);
  } catch (e) {
    // Salida 1 = ninguna ruta ignorada. Cualquier otra cosa es un fallo real de la
    // herramienta, y se deja pasar en vez de fingir que la comprobación se hizo.
    const codigo = (e as { status?: number }).status;
    if (codigo !== 1) throw e;
  }

  assert.deepEqual(
    ignorados.map((r) => r.replace(/\\/g, '/')).sort(),
    [],
    'estos archivos de código están ignorados por git: existen en tu disco y NO en el ' +
      'repositorio, así que el build local pasa y el del servidor falla con `Module not found`',
  );
});
