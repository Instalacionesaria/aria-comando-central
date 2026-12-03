// Traer los contactos de GoHighLevel a `negocio.contactos`.
//
// ═══════════════════════════════════════════════════════════════════════════════
// LAS DOS ETIQUETAS, Y POR QUÉ EL CLOSER GANA
//
// Se pidió así: *"los que tengan zona closer se van para el closer, y los contactos que tengan
// la etiqueta de zona setter se van para el setter"*.
//
// Un contacto puede tener LAS DOS. Pasa de forma normal: el workflow WF 04.1 de GoHighLevel
// cambia la zona al agendar, y según cómo esté armado puede sumar la nueva sin sacar la vieja.
// Con las dos etiquetas hay que elegir, y **gana el closer**: un contacto que ya llegó a la
// agenda del closer no vuelve a la bandeja del setter. Que aparezca en las dos listas sería
// peor que elegir mal — dos personas trabajando el mismo lead sin saberlo, y atender una no
// cierra la otra.
//
// ── LO QUE NO SE INVENTA ────────────────────────────────────────────────────
//
// GoHighLevel **no documenta** una fecha de última actividad entrante ni saliente por contacto.
// Lo más cercano es `lastActivity`, que no distingue dirección, y los filtros de dirección
// están en `conversations/search` —otra versión de cabecera— cuyo esquema de respuesta
// documentado ni siquiera lista esos campos.
//
// Así que `ultimo_entrante_el`, `ultimo_entrante_texto` y `ultimo_saliente_el` **quedan nulos**.
// La consecuencia es visible y es correcta: la fila no muestra microtexto de actividad. Poner
// `dateAdded` ahí sería más fácil y diría "respondió hace 3 días" de alguien que nunca escribió.
//
// Lo mismo con `etapa` (el contacto de GHL no trae etapa: vive en la oportunidad, y la etapa del
// Pipeline Maestro llega por el aviso `oportunidad.etapa`, `lib/negocio/etapaDelCrm.ts`) y `score`
// (nada lo calcula). Lo de `responsable_id` **dejó de ser cierto** y su lugar lo ocupa `crm_asignado_a`,
// que se explica abajo, en el `on conflict`.
//
// ═══════════════════════════════════════════════════════════════════════════════
// TRAER NO ALCANZA: HAY QUE MIRAR LO QUE **YA NO** VINO
//
// La búsqueda es POR ETIQUETA. Un contacto que gana `zona_closer` aparece en la respuesta y se
// escribe; uno que pasa de setter a closer aparece en la otra etiqueta y se mueve. Los dos casos
// funcionaban.
//
// El que no: **el contacto que pierde las dos etiquetas**. Deja de aparecer en cualquier búsqueda,
// así que nadie vuelve a leerlo y su fila se queda con el territorio viejo **para siempre**. El
// estado «congelado» que este archivo describe —*«sigue visible y atenuado, no se borra, no entra
// a las colas»*— existía para exactamente eso y **no se alcanzaba nunca**, porque para congelarlo
// había que volver a mirarlo.
//
// Medido en producción el 2026-09-01: nuestra base tenía **157** contactos con `territorio =
// 'closer'` y GoHighLevel devolvía **152** con la etiqueta. Los cinco de más existen en el CRM y ya
// no la tienen. Cinco leads en el Pipeline de un closer que el CRM ya sacó de su zona.
//
// ── LA CORRECCIÓN NO CUESTA NI UNA LLAMADA MÁS ─────────────────────────────
//
// Y ésa era la condición: *«no haciendo más llamadas sino aprovechando las que ya hacemos»*.
//
// El bucle de abajo ya construye `vistos` —el conjunto de identificadores que HOY tienen alguna
// etiqueta de zona— porque lo necesita para que el closer gane sobre el setter. Ese conjunto es,
// sin pedir nada más, **la lista completa de quién sigue estando**. Lo que falta es la resta: todo
// lo que tenemos con territorio y no está ahí, lo perdió.
//
// Es una sentencia `update` sobre nuestra propia base. Cero peticiones a GoHighLevel.
// ═══════════════════════════════════════════════════════════════════════════════

import { sql } from 'kysely';
import { datos } from '../datos/contexto.ts';
import type { Territorio } from '../datos/esquema.ts';
import { aInstante } from '../ghl/conversaciones.ts';
import {
  atribucionDelContacto,
  camposDelContacto,
  contactoPorId,
  etiquetasDeLaSubcuenta,
  nombreDe,
  todosLosContactosPorEtiqueta,
  type ContactoDeGhl,
  type FalloDeGhl,
} from '../ghl/cliente.ts';
import {
  camposDelCuadrante,
  camposDelPuntaje,
  puntajeDeUnValor,
  recalcularLosCuadrantes,
  recalcularLosInputs,
  refrescarCatalogoDeCampos,
  type ResumenDelCatalogo,
} from './camposDelCrm.ts';
import { cuadranteDeUnValor, type Cuadrante } from './cuadrantesDelIcp.ts';

/**
 * Las etiquetas de GoHighLevel, y a qué territorio corresponde cada una.
 *
 * El orden ES la precedencia: el primero que coincida gana. Ver el encabezado.
 */
export const ETIQUETAS: readonly { etiqueta: string; territorio: Territorio }[] = [
  { etiqueta: 'zona_closer', territorio: 'closer' },
  { etiqueta: 'zona_setter', territorio: 'setter' },
];

/**
 * El territorio de un contacto según SUS etiquetas: la primera de `ETIQUETAS` que tenga, o `null` (congelado, en
 * ninguna cola). El único lugar que lo decide para un contacto suelto —el refresco de la ficha, la relectura de los
 * congelados y el cron sin etiqueta—: dos comparaciones serían dos lugares donde divergir.
 */
export function territorioDeLasEtiquetas(etiquetas: readonly string[] | undefined): Territorio | null {
  const suyas = etiquetas ?? [];
  return ETIQUETAS.find((e) => suyas.includes(e.etiqueta))?.territorio ?? null;
}

/** Lo que pasó en una sincronización. */
export interface Resumen {
  /** Cuántos contactos trajo GoHighLevel, por etiqueta. */
  traidos: Record<string, number>;
  /** Cuántas filas quedaron escritas, por territorio. */
  guardados: Record<Territorio, number>;
  /**
   * Los que NO se guardaron, con el motivo. **Se informan uno por uno.**
   *
   * Un contacto salteado en silencio es la peor forma de esto: la lista queda corta, se ve
   * completa, y el síntoma que llega es "faltan contactos" sin nada que mirar.
   */
  salteados: { id: string; porque: string }[];
  /** `true` si se llegó al tope de páginas sin agotar una etiqueta. Ver `TOPE_DE_PAGINAS`. */
  truncado: boolean;
  /**
   * Cuántos contactos se CONGELARON: tenían territorio y ya no traen ninguna etiqueta de zona.
   *
   * Se informa como los salteados y por el mismo motivo: un contacto que sale de las colas en
   * silencio es indistinguible de uno que nunca estuvo. El closer ve bajar su cartera y no tiene
   * dónde mirar por qué.
   *
   * `null` = **no se pudo conciliar**, que no es lo mismo que cero. Pasa cuando la traída quedó
   * truncada o cuando no vino ningún contacto: en los dos casos `vistos` está incompleto, y una
   * resta contra un conjunto incompleto congelaría contactos que sí tienen la etiqueta. Ver
   * `congelarLosQueYaNoEstan`.
   */
  congelados: number | null;
  /**
   * Cuántas llamadas a GoHighLevel costó esta corrida.
   *
   * Se agregó cuando esta función pasó a correr desde el cron: el reporte del barrido informa las
   * llamadas por empresa y por tarea, y es la columna con la que se mira si el trabajo automático se
   * está comiendo el presupuesto del proveedor.
   *
   * Es una por página de cada etiqueta, más la consulta de etiquetas de la cuenta cuando se hace.
   */
  llamadas: number;
  /**
   * Las etiquetas que EXISTEN en la subcuenta. Solo se consulta cuando no vino ningún
   * contacto, que es cuando sirve para algo.
   *
   * `null` = no se preguntó, o no se pudo (el token puede no tener `locations/tags.readonly`,
   * que es un alcance distinto del que usa la búsqueda). `[]` = la subcuenta no tiene ninguna
   * etiqueta. Los dos NO son lo mismo: uno manda a revisar el token y el otro las etiquetas.
   */
  etiquetasDeLaCuenta: string[] | null;
  /**
   * Qué pasó con el catálogo de campos personalizados. `null` = **no se pudo leer**.
   *
   * Se informa por lo mismo que los salteados y los congelados: sin esto, un token sin el alcance
   * para leer campos personalizados daría un Perfil con seis campos —el de siempre— y ninguna
   * señal de por qué. `saltado: true` es el caso normal: el catálogo estaba fresco y no se pidió.
   */
  catalogoDeCampos: ResumenDelCatalogo | null;
}

export type ResultadoDeSincronizar =
  | { tipo: 'listo'; resumen: Resumen }
  | { tipo: 'fallo'; fallo: FalloDeGhl };

/**
 * Trae los contactos de las dos etiquetas y los deja en `negocio.contactos`.
 *
 * ── SE CORRE DENTRO DE `conOrganizacion(` ───────────────────────────────────
 *
 * No recibe `orgId` y no lo escribe: lo inyecta la capa fina, y la política de fila hace el
 * resto. Este archivo no nombra `org_id` ni una vez, que es la propiedad que se busca — un
 * `org_id` escrito a mano acá sería un lugar más donde equivocarse.
 */
export async function sincronizarContactos(acceso: {
  token: string;
  locationId: string;
}): Promise<ResultadoDeSincronizar> {
  await exigirUnSoloCliente();
  const resumen: Resumen = {
    traidos: {},
    guardados: { closer: 0, setter: 0 },
    salteados: [],
    truncado: false,
    congelados: null,
    llamadas: 0,
    etiquetasDeLaCuenta: null,
    catalogoDeCampos: null,
  };

  // Se recorren las etiquetas en orden de precedencia y se queda el PRIMER territorio que le
  // toque a cada contacto. `vistos` es lo que hace que el closer gane sobre el setter.
  const vistos = new Set<string>();
  // El campo del puntaje y el del cuadrante en la subcuenta de este cliente (el nivel 3), una vez por pasada.
  const puntaje = await camposDelPuntaje();
  const cuadrante = await camposDelCuadrante();

  for (const { etiqueta, territorio } of ETIQUETAS) {
    const r = await todosLosContactosPorEtiqueta(acceso, etiqueta);
    if (r.tipo === 'fallo') return r;

    resumen.traidos[etiqueta] = r.datos.contactos.length;
    resumen.llamadas += r.datos.paginas;
    if (r.datos.truncado) resumen.truncado = true;

    for (const c of r.datos.contactos) {
      if (vistos.has(c.id)) continue;
      vistos.add(c.id);

      const guardado = await guardar(c, territorio, puntaje, cuadrante);
      if (guardado === true) resumen.guardados[territorio] += 1;
      else resumen.salteados.push({ id: c.id, porque: guardado });
    }
  }

  /* ── LA RESTA, QUE ES LA MITAD QUE FALTABA ────────────────────────────────
   *
   * `vistos` ya está armado y no costó nada: es el mismo conjunto que hizo que el closer ganara
   * sobre el setter. Acá se usa para lo otro que sabe decir — quién sigue estando— y de ahí sale
   * quién no.
   *
   * Va DESPUÉS del bucle entero y no dentro de cada etiqueta: un contacto que perdió `zona_setter`
   * pero tiene `zona_closer` aparece en la segunda vuelta, y congelarlo al terminar la primera lo
   * sacaría de las colas hasta la sincronización siguiente. */
  resumen.congelados = await congelarLosQueYaNoEstan(vistos, resumen.truncado);

  /* ── EL CATÁLOGO DE CAMPOS VA DESPUÉS DEL BUCLE, Y ESO SE MIDIÓ ────────────
   *
   * Los contactos ya guardaron sus campos personalizados: vienen crudos, como `{id: valor}`, y no
   * necesitan el catálogo para escribirse. Lo único que el catálogo agrega es **cómo se llama cada
   * id**, y eso se lee al abrir una ficha, no al sincronizar. Así que puede ir al final, y una
   * empresa recién conectada igual termina esta misma corrida con el Perfil completo.
   *
   * Ponerlo ANTES parecía indistinto y no lo era: con un token rechazado, la sincronización se
   * corta en la PRIMERA llamada —*«no se sigue preguntando con un token que ya se sabe malo»*, y
   * `98-closer-sincronizar` lo afirma— y una lectura de catálogo adelante convertía esa promesa en
   * dos llamadas. Lo cazó esa prueba, que es exactamente para lo que estaba escrita.
   *
   * Y su fallo NO rompe nada: `null` se informa y la sincronización sigue. Leer campos
   * personalizados puede necesitar un alcance del token que la búsqueda de contactos no necesita
   * —lo mismo que pasa con el catálogo de etiquetas—, y convertir un permiso que falta en «la
   * sincronización falló» mandaría a mirar el lugar equivocado. */
  resumen.catalogoDeCampos = await refrescarCatalogoDeCampos(acceso);
  /* El `?? 1` no es una reserva arbitraria: `null` solo se devuelve DESPUÉS de intentar la lectura
     —si el catálogo estaba fresco vuelve un resumen con `llamadas: 0`—, así que un fallo costó
     exactamente una llamada. Poner `0` ahí haría que el reporte del cron subestime el gasto justo
     en las corridas que fallan, que son las que se miran. */
  resumen.llamadas += resumen.catalogoDeCampos?.llamadas ?? 1;
  /* El cuadrante, desde lo guardado, cada vez que el catálogo se releyó: la pasada de arriba escribió los contactos con
     los ids del campo de ANTES de releer, y la primera después de la `105` no los conocía (el catálogo no tenía
     claves). Cero llamadas al CRM. Ver `recalcularLosCuadrantes`. */
  if (resumen.catalogoDeCampos !== null && !resumen.catalogoDeCampos.saltado) {
    await recalcularLosCuadrantes();
    // 132: los inputs de los agentes, por si el catálogo trajo el fieldKey de un campo que ya estaba guardado.
    await recalcularLosInputs();
  }

  // Si no vino NI UN contacto, la pregunta siguiente siempre es la misma: ¿estarán mal los
  // nombres de las etiquetas? Se contesta antes de que alguien la haga.
  //
  // Solo en ese caso: cuando vinieron contactos, el catálogo no aporta nada y sería una
  // llamada más contra el límite de tasa de GoHighLevel.
  const vinoAlgo = Object.values(resumen.traidos).some((n) => n > 0);
  if (!vinoAlgo) {
    resumen.etiquetasDeLaCuenta = await etiquetasDeLaSubcuenta(acceso);
  }

  return { tipo: 'listo', resumen };
}

/**
 * Congela los contactos que YA NO traen ninguna etiqueta de zona. **Cero llamadas al CRM.**
 *
 * @param vistos  Los identificadores de GoHighLevel que la búsqueda devolvió en esta corrida.
 * @param truncado `true` si alguna etiqueta se cortó por el tope de páginas.
 * @returns Cuántos se congelaron, o `null` si no se pudo conciliar.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LAS DOS GUARDAS, Y SIN ELLAS ESTO BORRA EL TRABAJO DE TODOS
 *
 * Esta función afirma algo muy fuerte: *«todo lo que no vino, ya no está»*. Es cierto **solo si la
 * traída fue completa**, y hay dos formas de que no lo sea. En las dos, correr la resta igual
 * dejaría a la empresa entera sin territorios — la lista de trabajo de todos, vacía, sin un solo
 * error en ninguna parte.
 *
 *   1 · **Truncado.** `todosLosContactosPorEtiqueta` corta a las 100 páginas y lo informa. Con la
 *       lista cortada, los que no entraron se ven exactamente igual que los que perdieron la
 *       etiqueta.
 *   2 · **Ningún contacto.** `vistos` vacío no significa «la empresa no tiene contactos»: también
 *       es lo que devuelve una etiqueta mal escrita o una subcuenta recién conectada. Restar
 *       contra el conjunto vacío congela TODO.
 *
 * En los dos casos se devuelve `null` —«no se pudo conciliar»— y no `0`. Un cero afirmaría que se
 * miró y no había ninguno que congelar, que es la clase de cero que este proyecto persigue en
 * todas partes.
 *
 * ── POR QUÉ CONGELAR Y NO BORRAR ──────────────────────────────────────────
 *
 * Lo dice el `01` § 2 y este archivo lo repite: el congelado *«sigue visible y atenuado, sigue
 * siendo movible, no se borra»*. Un contacto que sale de una zona no deja de haber existido —
 * tiene mensajes, resultados, quizá una comisión— y borrarlo se llevaría todo eso. Y se descongela
 * solo: si la etiqueta reaparece, la búsqueda lo devuelve y `guardar` le repone el territorio.
 *
 * ── LO QUE NO SE TOCA ─────────────────────────────────────────────────────
 *
 * Solo `territorio`. Ni las etiquetas —que son la última foto real que tuvimos y sirven para
 * diagnosticar por qué cayó donde cayó— ni `crm_asignado_a`, ni nada nuestro. Congelar es un
 * hecho sobre la ZONA, no sobre el contacto.
 *
 * Y no lleva `org_id`: la política de fila lo pone con lo que `conOrganizacion(` dejó en la
 * transacción. Este archivo no lo nombra ni una vez, que es la propiedad que se busca.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
/**
 * La sincronización es de UN cliente (el nivel 3). La resta congela a todo contacto con territorio que la búsqueda no
 * trajo, y la búsqueda es de una subcuenta: con varios clientes a la vista, congelaría los de los demás, que se buscan
 * con otro token. Así que corre en el ámbito de un cliente (el barrido y la ruta manual lo abren), o con la empresa
 * entera sólo si tiene un único cliente activo. Si no, se lanza: congelar a otro cliente no da ningún error.
 */
async function exigirUnSoloCliente(): Promise<void> {
  const r = await sql<{ todas: boolean; activas: number }>`
    select current_setting('app.cuentas', true) = '*' as todas,
           (select count(*)::int from identidad.cuentas where estado = 'activa') as activas`.execute(datos());
  const f = r.rows[0];
  if (f?.todas && f.activas > 1) {
    throw new Error('sincronizarContactos: la empresa tiene varios clientes activos; hace falta el ámbito de uno');
  }
}

/* El congelamiento queda ARCHIVADO, y no hay una línea acá que lo haga: lo hace el disparador de la
   migración `047` sobre `negocio.contactos`. Es el hecho con menos sustitutos de todo el módulo —acá
   se pone el territorio en nulo y **no se tocan las etiquetas**, así que sin esa tabla no queda rastro
   de cuándo ocurrió ni de qué zona salió el contacto—. Y el derivado que parecía taparlo no sirve:
   `guardar()` pisa `sincronizado_el` en cada pasada, y abrir la ficha lo pisa también. */
export async function congelarLosQueYaNoEstan(
  vistos: ReadonlySet<string>,
  truncado: boolean,
): Promise<number | null> {
  if (truncado || vistos.size === 0) return null;

  const r = await datos()
    .updateTable('contactos')
    .set({ territorio: null } as never)
    // Solo los que HOY tienen territorio. Sin esto, cada corrida reescribiría las filas ya
    // congeladas: el mismo resultado, y un contador que dice que congeló doscientos cada vez.
    .where('territorio', 'is not', null)
    .where('ghl_contact_id', 'not in', [...vistos])
    .executeTakeFirst();

  return Number(r?.numUpdatedRows ?? 0);
}

/**
 * Guarda un contacto. Devuelve `true`, o el motivo por el que se salteó.
 *
 * ── EL `on conflict` ES POR `(org_id, ghl_contact_id)` ──────────────────────
 *
 * Que es único POR ORGANIZACIÓN y no globalmente, y eso es lo que hace que traer de nuevo sea
 * idempotente entre inquilinos. Con un único global, el `insert` de una organización chocaría
 * con la fila INVISIBLE de otra y devolvería `23505` en vez de escribir — un error que además
 * confirma que ese contacto existe en otro cliente.
 *
 * ── Y LO QUE EL `do update` NO PISA ─────────────────────────────────────────
 *
 * `sello_setter_id`, `sello_setter_el`, `etapa`, `score` y `responsable_id` no están en el
 * `set`. Son datos NUESTROS, no de GoHighLevel: pisarlos en cada sincronización borraría la
 * atribución del setter y el trabajo hecho acá. El sello además tiene un disparador que lo
 * protege, así que esto es el cinturón además del tirante.
 *
 * ── Y `crm_asignado_a` SÍ ESTÁ, QUE ES LA OTRA MITAD DE LA MISMA REGLA ─────
 *
 * Es un hecho de GoHighLevel, no nuestro. Si allá reasignan un contacto a otro closer, acá
 * tiene que moverse — y si quedara fuera del `set`, el primer valor sería el definitivo: el
 * lead se quedaría para siempre con el closer que lo tuvo el día que se sincronizó por primera
 * vez, y ninguna reasignación en el CRM tendría efecto. Nada fallaría.
 *
 * La regla completa, entonces: **lo que decide GoHighLevel se pisa; lo que decidimos acá, no.**
 */
async function guardar(
  c: ContactoDeGhl,
  /**
   * `null` = **congelado**: el contacto no esta en ningun territorio.
   *
   * El `01` seccion 2 lo define asi y aclara que le pasa: sigue visible y atenuado, sigue siendo
   * movible, **no se borra**, y no entra a las colas de trabajo. Y se descongela solo si una
   * etiqueta de territorio reaparece.
   *
   * La definicion importa: la primera version de esa regla decia «perdio `zona_closer`», y con eso
   * **todo contacto del setter nacia congelado** -- nunca tuvo `zona_closer`, la gana recien al
   * agendar. El modulo del setter habria quedado inerte sin que nada fallara.
   */
  territorio: Territorio | null,
  // Los ids del campo del puntaje, uno por subcuenta (`camposDelPuntaje`): se buscan una vez por pasada.
  puntaje: readonly string[],
  // Los del campo del cuadrante (`camposDelCuadrante`), igual. Vacío = todavía no se conoce: no se escribe.
  cuadrante: readonly string[],
): Promise<true | string> {
  const nombre = nombreDe(c);
  // La columna `nombre` es obligatoria. Un contacto sin nombre se saltea CON MOTIVO en vez de
  // entrar como "Sin nombre", que después se lee como si fuera su nombre.
  if (!nombre) return 'el contacto no trae ningún nombre';
  if (!c.id) return 'el contacto no trae identificador';

  const valores = {
    ghl_contact_id: c.id,
    nombre,
    telefono: c.phone ?? null,
    email: c.email ?? null,
    // Las etiquetas completas, tal como vienen. Sirven para diagnosticar por qué un contacto
    // cayó donde cayó, que es la primera pregunta cuando alguien dice "éste no va acá".
    etiquetas: c.tags ?? [],
    territorio,
    // `source` es texto libre que pone quien creó el contacto. Cuando no viene se deja que la
    // base ponga su valor de reserva: el `11` § 7.1 exige que ninguna fila quede sin chip de
    // fuente, y la reserva vive en la base para que no dependa de este archivo.
    ...(c.source ? { fuente: c.source } : {}),
    /* A quién lo tiene asignado el CRM. Crudo, sin resolver a nuestro usuario: el motivo está
       en `db/migraciones/034_varios_closers.sql` y en el tipo. `null` cuando no viene, que son
       17 de los 152 medidos y no es un error. */
    crm_asignado_a: c.assignedTo ?? null,
    /* ── LOS CAMPOS PERSONALIZADOS, QUE YA VENÍAN EN ESTA MISMA RESPUESTA ──
     *
     * Cero llamadas nuevas: es una clave más del objeto que ya está en memoria, igual que
     * `crm_asignado_a` acá arriba. Se guardan CRUDOS y por identificador — quién es cada id lo dice
     * `negocio.campos_del_crm`, y guardarlos por nombre los congelaría el día que alguien renombre
     * un campo en el CRM.
     *
     * ── LA CLAVE AUSENTE Y LA LISTA VACÍA NO SON LO MISMO ───────────────
     *
     * Si la respuesta NO TRAE `customFields`, no se escribe nada: se deja lo que había. Si la trae
     * vacía, se escribe `{}` — el CRM está diciendo que este contacto no tiene ninguno.
     *
     * La diferencia es la que impide un defecto que no falla en ninguna parte. `guardar()` corre
     * también al ABRIR LA FICHA, con lo que devuelva `GET /contacts/{id}`. Hoy ese endpoint los
     * trae —medido el 2026-09-07, 27 valores del mismo contacto que la búsqueda—, pero eso es una
     * propiedad del proveedor, no nuestra. El día que dejara de traerlos, o que alguien sacara
     * `customFields` de `ContactoDeGhl` «porque el GET no lo usa», los campos aparecerían al
     * sincronizar y se irían al abrir la ficha: justo cuando alguien los mira, y sin un solo error.
     *
     * `JSON.stringify` porque la columna es `jsonb`: es la misma disciplina que
     * `analisis_del_agente.observaciones`. */
    ...(c.customFields === undefined
      ? {}
      : { campos_del_crm: JSON.stringify(camposDelContacto(c)) }),
    /* ── Y EL PUNTAJE, QUE SALE DE ESOS MISMOS CAMPOS ─────────────────────
     *
     * `contactos.score` estuvo vacía desde que existe —0 de 590— y el encabezado de `esquema.ts`
     * decía que era porque *«nada calcula el score»*. **Medido el 2026-09-21, eso era falso**: el
     * CRM lo calcula, se llama «Puntaje | ICP» y está en 471 de los 590 con rango 0–100.
     *
     * Cero llamadas nuevas: se deriva del mismo mapa que la línea de arriba acaba de normalizar.
     * Cuál campo es el puntaje no se puede deducir —17 campos en el grupo `calificacion`, uno solo
     * es el puntaje— así que se elige por cliente (`098`), con `CAMPO_DEL_PUNTAJE` y el nombre de respaldo.
     *
     * ── EL MISMO PATRÓN DE LA CLAVE AUSENTE, Y ACÁ TIENE UN FILO MÁS ────
     *
     * Sin `customFields` no se escribe: se deja lo que había. Es lo mismo que arriba y por el mismo
     * motivo —`guardar()` corre también al abrir la ficha— pero el daño sería peor: el jsonb al
     * menos se nota vacío en la pantalla, y una columna `score` en blanco se lee como «este lead no
     * está calificado».
     *
     * ── Y EL CERO NO SE COLAPSA A NULO ──────────────────────────────────
     *
     * `?? null` y no `?? '0'` ni un descarte del cero. Medido: 47 de los 471 valen exactamente `0`,
     * y son un grupo identificable —todos entre el 21 de agosto y el 3 de septiembre, con 2,7
     * etiquetas de media contra 4,1 del resto, ninguno reciente—. **No se sabe** si el CRM calculó
     * cero o si su workflow no corrió: el proveedor no dice la diferencia.
     *
     * Así que `0` se guarda como `0` y la ausencia como `null`, que son los dos ceros que este
     * proyecto separa en todas partes. Colapsarlos acá sería decidir por el CRM. */
    ...(c.customFields === undefined ? {} : { score: puntajeDelCrm(c, puntaje) }),
    /* ── Y EL CUADRANTE DEL ICP, DE LOS MISMOS CAMPOS (la `105`) ──────────
     *
     * Con la misma salvedad de la clave ausente, y una más: sin los ids del campo tampoco se escribe. La primera pasada
     * después de subir corre con un catálogo sin claves, y escribir `null` ahí borraría la clasificación de todos hasta
     * que `recalcularLosCuadrantes` la devolviera al final de la corrida — y en una ficha abierta en ese momento, la
     * borraría sin que nada la devolviera. Un valor que no es ninguna de las cuatro palabras va como `null`. */
    ...(c.customFields === undefined || cuadrante.length === 0 ? {} : { cuadrante: cuadranteDelCrm(c, cuadrante) }),
    /* ── DE DÓNDE VINO EL LEAD Y CUÁNDO ENTRÓ ─────────────────────────────
     *
     * Las cinco llegan en esta misma respuesta y hasta la migración `048` se descartaban al
     * parsear, porque `ContactoDeGhl` no las declaraba. Cero llamadas nuevas, igual que
     * `crm_asignado_a` y `campos_del_crm`.
     *
     * **Las cinco con el patrón de la clave ausente**, no con el de `source`. Son dos patrones
     * distintos que se parecen: el de `source` (`...(c.source ? …)`) existe para cederle la
     * decisión al `default` de la columna; éste existe porque **ausente y vacío no son lo mismo**.
     * Ausente ⟹ se deja lo que había. Vacío ⟹ se escribe vacío, que es el CRM diciendo que no
     * tiene.
     *
     * Medido el 2026-09-14 sobre el mismo contacto en las dos llamadas: las cuatro que trae
     * `POST /contacts/search` las trae también `GET /contacts/{id}`, así que hoy abrir la ficha
     * las refresca. Eso es una propiedad del proveedor, no nuestra — el patrón es lo que decide
     * qué pasa el día que deje de ser cierta.
     *
     * `zona_horaria_del_lead` viene en 13 de 100 y por eso casi siempre entra como `null`: con el
     * patrón de `source` la columna se quedaría para siempre con el primer valor que apareciera,
     * incluso después de que el contacto cambiara de zona. */
    ...(c.dateAdded === undefined ? {} : { alta_en_el_crm: aInstante(c.dateAdded) }),
    ...(c.attributionSource === undefined
      ? {}
      : { atribucion_primera: JSON.stringify(atribucionDelContacto(c.attributionSource)) }),
    ...(c.lastAttributionSource === undefined
      ? {}
      : { atribucion_ultima: JSON.stringify(atribucionDelContacto(c.lastAttributionSource)) }),
    ...(c.timezone === undefined ? {} : { zona_horaria_del_lead: c.timezone || null }),
    ...(c.country === undefined ? {} : { pais: c.country || null }),
    /* La empresa (118): un hecho de GoHighLevel, así que se pisa; y sólo si la respuesta la traía, como el país.
       GHL manda `companyName: null` cuando el contacto no tiene empresa: un `.trim()` directo rompía la sincronización
       entera (2026-11-20, desde las 12:50). Cualquier cosa que no sea texto se guarda como vacía. */
    ...(c.companyName === undefined
      ? {}
      : { empresa: (typeof c.companyName === 'string' ? c.companyName.trim().slice(0, 300) : '') || null }),
    sincronizado_el: sql<Date>`now()`,
  };

  await datos()
    .insertInto('contactos')
    .values(valores as never)
    .onConflict((oc) =>
      // Por las DOS columnas, que es como está declarado el único. Nombrar solo
      // `ghl_contact_id` haría que PostgreSQL no encontrara el índice y el `insert` fallara
      // con `42P10` — un error de forma, no de datos, y por eso fácil de no ver hasta que se
      // corre contra una base real.
      oc.columns(['org_id', 'ghl_contact_id']).doUpdateSet({
        nombre: valores.nombre,
        telefono: valores.telefono,
        email: valores.email,
        etiquetas: valores.etiquetas,
        territorio: valores.territorio,
        crm_asignado_a: valores.crm_asignado_a,
        ...(c.source ? { fuente: c.source } : {}),
        /* Los campos son un hecho de GoHighLevel, así que se pisan — la regla de arriba. Pero
           SOLO si la respuesta los traía: el `...` de arriba deja la clave afuera cuando no
           vinieron, y entonces acá tampoco entra y la fila conserva los suyos. */
        ...('campos_del_crm' in valores ? { campos_del_crm: valores.campos_del_crm } : {}),
        /* Y el puntaje, que sale de esos mismos campos y por eso viaja con ellos.
           *
           Tiene que estar ACÁ y no sólo en el `insert`: el puntaje **cambia** —el CRM lo recalcula
           cuando el lead responde el cuestionario— así que una columna que sólo se escribe al nacer
           se queda con el primer valor para siempre. Y no falla: muestra un número creíble y viejo,
           que es peor que no mostrarlo. Es el mismo argumento que `etiquetas` y `territorio`, que se
           pisan por lo mismo. */
        ...('score' in valores ? { score: valores.score } : {}),
        // El cuadrante, por lo mismo que el puntaje: el CRM lo recalcula y una columna escrita sólo al nacer envejece.
        ...('cuadrante' in valores ? { cuadrante: valores.cuadrante } : {}),
        /* Las cinco de la `048` son hechos de GoHighLevel, así que se pisan — «lo que decide
           GoHighLevel se pisa; lo que decidimos acá, no». Y con la misma salvedad que los campos:
           sólo si la respuesta las traía. */
        ...('alta_en_el_crm' in valores ? { alta_en_el_crm: valores.alta_en_el_crm } : {}),
        ...('atribucion_primera' in valores
          ? { atribucion_primera: valores.atribucion_primera }
          : {}),
        ...('atribucion_ultima' in valores ? { atribucion_ultima: valores.atribucion_ultima } : {}),
        ...('zona_horaria_del_lead' in valores
          ? { zona_horaria_del_lead: valores.zona_horaria_del_lead }
          : {}),
        ...('pais' in valores ? { pais: valores.pais } : {}),
        ...('empresa' in valores ? { empresa: valores.empresa } : {}),
        sincronizado_el: valores.sincronizado_el,
        // El CRM lo devolvió: si tenía baja (la `108`), ya no la tiene. Ver `marcarLaBaja`.
        baja_en_el_crm: null,
      } as never),
    )
    .execute();

  return true;
}

/**
 * El puntaje que el CRM calcula para el lead, listo para la columna. `null` si no hay uno usable.
 *
 * ── VALIDA EN VEZ DE CONFIAR, Y ESO NO ES PRECAUCIÓN VACÍA ──────────────────
 *
 * La columna es `smallint` con `check between 0 and 100` (migración `055`), así que un valor raro
 * del proveedor **no se pierde solo: rompe el `insert`**. Y este `insert` no es de un contacto — la
 * tarea de contactos corre cada diez minutos y con ella caen los mensajes y la auditoría del mismo
 * horario. Un `140` en un campo del CRM apagaría tres tareas.
 *
 * Medido el 2026-09-21 sobre los 471 que lo traen: enteros los 471, ninguno con decimales, ninguno
 * fuera de 0–100. O sea que hoy esta guarda no descarta nada. Está por lo que el proveedor puede
 * hacer mañana, que es de lo que ya se aprendió con `value` —declarado `unknown` a propósito porque
 * «Puntaje | ICP» vuelve como número y un campo de casillas como arreglo—.
 *
 * ── Y EL CERO NO SE CONFUNDE CON LA AUSENCIA ────────────────────────────────
 *
 * Se valida el texto y no un `if (!n)`: un `0` es falsy y se iría como `null`. Medido: **47 de los
 * 471 valen exactamente 0**, y son un grupo identificable —todos entre el 21 de agosto y el 3 de
 * septiembre, ninguno reciente—. No se sabe si el CRM calculó cero o si su workflow no corrió: el
 * proveedor no dice la diferencia, así que el cero se guarda como cero.
 */
function puntajeDelCrm(c: ContactoDeGhl, puntaje: readonly string[]): number | null {
  // El id de la subcuenta del contacto (el nivel 3): sus campos sólo traen los de la suya. Ver `camposDelPuntaje`.
  const campos = camposDelContacto(c);
  const id = puntaje.find((p) => campos[p] !== undefined);
  const crudo = id === undefined ? undefined : campos[id];
  if (crudo === undefined) return null;
  // Un entero de 0 a 100 escrito con dígitos: LA validación del puntaje (C6 · D4). Desde la `105` nadie lo lee.
  return puntajeDeUnValor(crudo);
}

/**
 * El cuadrante del ICP que el CRM calculó para el lead, listo para la columna: una de las cuatro claves, o `null`.
 *
 * Normaliza en vez de confiar por lo mismo que el puntaje valida: la columna tiene un `check` con las cuatro claves (la
 * `105`), así que «Prioriza» tal cual —la opción como la escribe el CRM— rompería el `insert`, y con él la tarea de
 * contactos de cada diez minutos. Lo que no es ninguna de las cuatro se pierde como `null` para este contacto, y lo
 * cuenta el guardián del Leads Portal.
 */
function cuadranteDelCrm(c: ContactoDeGhl, cuadrante: readonly string[]): Cuadrante | null {
  const campos = camposDelContacto(c);
  const id = cuadrante.find((p) => campos[p] !== undefined);
  return id === undefined ? null : cuadranteDeUnValor(campos[id]);
}

/**
 * Refrescar UN contacto contra el CRM. Es la llamada que cuesta abrir la ficha.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL TERRITORIO SE RECALCULA, Y ES LA MITAD IMPORTANTE
 *
 * El refresco no es solo «traer el nombre nuevo»: **relee las etiquetas**, y de ellas dependen el
 * estado del agente, la cita agendada y el seguimiento automático — tres de los seis íconos.
 *
 * Y con las etiquetas viene el territorio. Un contacto que agendó pierde `zona_setter` y gana
 * `zona_closer`: es **el mismo contacto cambiando de dueño, sin resetear ningún dato**. Su
 * historial, sus notas y sus llamadas siguen ahí porque el `do update` de `guardar` no los toca.
 *
 * Si no tiene ninguna de las dos queda **congelado**, con `territorio` nulo — que es lo que el
 * `01` § 2 pide: se ve, se mueve, no cuesta llamadas, y se descongela solo cuando la etiqueta
 * reaparece.
 *
 * ── UN CONTACTO BORRADO EN EL CRM NO SE BORRA ACÁ ───────────────────────────
 *
 * `contactoPorId` devuelve `datos: null` para un 404, y acá eso se traduce a `no_esta_en_el_crm`
 * **sin tocar la fila**. Borrarla arrastraría en cascada sus mensajes, sus notas y sus resultados —
 * el historial de un trabajo que sí ocurrió. La ficha lo dice y nadie pierde nada.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
export type ResultadoDeRefresco =
  | { tipo: 'listo'; territorio: Territorio | null }
  | { tipo: 'no_esta_en_el_crm' }
  | { tipo: 'salteado'; motivo: string }
  | { tipo: 'fallo'; fallo: FalloDeGhl };

export async function refrescarUnContacto(
  acceso: { token: string; locationId: string },
  ghlContactId: string,
): Promise<ResultadoDeRefresco> {
  const r = await contactoPorId(acceso, ghlContactId);
  if (r.tipo === 'fallo') return { tipo: 'fallo', fallo: r.fallo };
  if (!r.datos) {
    // La fila no se toca, salvo la marca: la baja con su fecha (la `108`), que la saca de las colas.
    await marcarLaBaja(ghlContactId);
    return { tipo: 'no_esta_en_el_crm' };
  }

  // El territorio, con la MISMA precedencia que la sincronización completa: el orden de `ETIQUETAS`
  // es el orden de prioridad y el closer gana. Se recorre esa lista y no se escribe otra
  // comparación — dos lugares que decidan el territorio es un lugar donde divergir, y el síntoma
  // sería un contacto que aparece en las dos pestañas o en ninguna.
  const territorio = territorioDeLasEtiquetas(r.datos.tags);

  const guardado = await guardar(r.datos, territorio, await camposDelPuntaje(), await camposDelCuadrante());
  if (guardado !== true) return { tipo: 'salteado', motivo: guardado };
  return { tipo: 'listo', territorio };
}

/**
 * Marca la baja de un contacto que el CRM ya no tiene (la `108`). **Sólo con un 404**: quien llama lo decide con
 * `contactoPorId`, que devuelve `datos: null` para ese caso; cualquier otro rechazo es un fallo y no llega acá.
 *
 * Se marca y no se borra —el encabezado de `refrescarUnContacto`—, y la fecha es la PRIMERA vez que se vio: el
 * `is null` hace que una segunda lectura no la corra. No toca `sincronizado_el`: la fila sigue siendo la foto del
 * último día que el CRM la devolvió, y la ficha dice de cuándo es.
 */
async function marcarLaBaja(ghlContactId: string): Promise<boolean> {
  const r = await datos()
    .updateTable('contactos')
    .set({ baja_en_el_crm: sql<Date>`now()` } as never)
    .where('ghl_contact_id', '=', ghlContactId)
    .where('baja_en_el_crm', 'is', null)
    .executeTakeFirst();
  return Number(r?.numUpdatedRows ?? 0) > 0;
}

/** Cuántos congelados se releen por pasada. Ver `releerLosCongelados`. */
export const TOPE_DE_CONGELADOS = 40;

/** Lo que dejó una pasada de la relectura de los congelados. */
export interface RelecturaDeCongelados {
  /** Cuántos se pidieron al CRM: es lo que cuesta, una llamada cada uno. */
  pedidos: number;
  /** El CRM los devolvió y se guardaron (descongelados si recuperaron una etiqueta de zona). */
  releidos: number;
  /** 404: el CRM ya no los tiene. Quedan con `baja_en_el_crm`. */
  dadosDeBaja: number;
  /** Otro rechazo: se registran y se saltean; la pasada siguiente los vuelve a pedir. */
  fallidos: number;
  /** `true` si la pasada se cortó por el fin de la corrida o por un rechazo que vale para todos (token, tasa). */
  cortada: boolean;
}

/**
 * Relee por id los contactos CONGELADOS (`territorio` nulo) que hace más de un día que nadie lee.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL CONGELADO ERA UNA FOTO QUE NADIE VOLVÍA A MIRAR
 *
 * La búsqueda es por etiqueta, así que un contacto sin etiqueta de zona no vuelve a aparecer: medido el 2026-10-29,
 * 41 congelados y el más viejo con 65,7 días sin leer. Y un contacto borrado en el CRM se ve igual que uno al que le
 * quitaron la etiqueta. Esta pasada los distingue, de a uno, con `GET /contacts/{id}`:
 *
 *   · **200** → `guardar()`, con el territorio de sus etiquetas: se refresca la foto, se descongela si recuperó una
 *     zona y se le quita la baja si la tenía.
 *   · **404** → `baja_en_el_crm = now()`. Sólo un 404: es el único que dice algo del contacto.
 *   · **otro rechazo** → se registra y se saltea. Un 401, 403 o 429 vale para todos los que faltan, así que corta la
 *     pasada en vez de gastar el resto de las llamadas en el mismo rechazo.
 *
 * Los que ya tienen baja no se vuelven a pedir: cada pasada costaría una llamada por cada contacto borrado, para
 * siempre. El de lectura más vieja va primero, y el tope (`TOPE_DE_CONGELADOS`) acota el costo por pasada: 41 llamadas
 * el primer día y después una por congelado por día. Corre dentro de `conOrganizacion(` con el ámbito de UN cliente:
 * el token es el de su subcuenta, y la política de fila deja ver sólo sus contactos.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
export async function releerLosCongelados(
  acceso: { token: string; locationId: string },
  tope: number = TOPE_DE_CONGELADOS,
  // El fin de la corrida del cron (opcional): no se empieza un pedido después.
  plazo?: { fin: number; ahora: () => number },
): Promise<RelecturaDeCongelados> {
  const r: RelecturaDeCongelados = { pedidos: 0, releidos: 0, dadosDeBaja: 0, fallidos: 0, cortada: false };
  const congelados = await datos()
    .selectFrom('contactos')
    .select(['ghl_contact_id'])
    .where('territorio', 'is', null)
    .where('baja_en_el_crm', 'is', null)
    .where(sql<boolean>`coalesce(sincronizado_el, '-infinity') < now() - interval '1 day'`)
    .orderBy(sql`sincronizado_el asc nulls first`)
    .limit(tope)
    .execute();
  if (congelados.length === 0) return r;

  const puntaje = await camposDelPuntaje();
  const cuadrante = await camposDelCuadrante();
  for (const { ghl_contact_id: id } of congelados) {
    if (plazo && plazo.ahora() >= plazo.fin) {
      r.cortada = true;
      break;
    }
    r.pedidos++;
    const leido = await contactoPorId(acceso, id);
    if (leido.tipo === 'fallo') {
      r.fallidos++;
      console.error(`releerLosCongelados: el CRM respondió ${leido.fallo.tipo} para un congelado`);
      if (leido.fallo.tipo === 'no_autorizado' || leido.fallo.tipo === 'demasiadas_peticiones') {
        r.cortada = true;
        break;
      }
      continue;
    }
    if (!leido.datos) {
      if (await marcarLaBaja(id)) r.dadosDeBaja++;
      continue;
    }
    const territorio = territorioDeLasEtiquetas(leido.datos.tags);
    const guardado = await guardar(leido.datos, territorio, puntaje, cuadrante);
    if (guardado === true) r.releidos++;
    else r.fallidos++;
  }
  return r;
}

/**
 * `guardar()` para el cron de contactos sin etiqueta (`contactosSinEtiqueta.ts`): el mismo upsert, con la misma regla
 * —lo que decide GoHighLevel se pisa; lo que decidimos acá, no—. Corre dentro de `conOrganizacion(`.
 */
export const guardarUnContacto = guardar;
