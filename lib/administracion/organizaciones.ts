// La consulta del listado de organizaciones. Vive en `lib/` y no junto al manejador.
//
// Primero por una regla del repositorio que atrapó el primer intento: **bajo `app/api/` solo
// hay manejadores de ruta**. Un archivo de apoyo ahí dentro rompe esa prueba, y con razón — el
// enrutador de Next resuelve por convención de nombres, así que un archivo suelto en esa
// carpeta es una ruta que nadie declaró.
//
// Y además porque esta consulta es la que **cruza organizaciones a propósito** —la única de
// todo el sistema que lo hace— y eso merece un archivo donde se vea sin buscarlo.

import type { Trx } from '../datos/capa.ts';
import { SLUGS_DE_CONTROL } from '../deteccion/sonda.ts';

/** Una organización, como la ve quien administra la plataforma. */
export interface OrganizacionListada {
  id: string;
  slug: string;
  nombre: string;
  activa: boolean;
  esPrincipal: boolean;
  /**
   * ¿Tiene cargado el token de GoHighLevel?
   *
   * Es la diferencia entre una empresa que existe y una que **opera**. El alta responde
   * `opera: false` una sola vez y después ese dato no se podía consultar en ningún lado: había
   * que conmutar la sesión a cada empresa para averiguarlo de a una.
   *
   * NO se devuelve la credencial ni su vista previa. Solo si la hay: quien administra la
   * plataforma necesita saber qué empresas están sin conectar, no ver sus secretos.
   */
  tieneCredencialDeCrm: boolean;
  /**
   * La zona horaria con la que se calcula «hoy» y se muestra cada hora.
   *
   * Viaja en el listado por dos motivos, y el segundo es el que importa. El primero es que el
   * formulario de edición necesita el valor actual para no proponer uno distinto al guardado.
   *
   * El segundo: **la columna es `not null default 'UTC'`, así que una empresa que nunca la cargó
   * no se distingue de una que eligió UTC a propósito.** Medido en producción, dos de tres
   * empresas estaban así, y con las citas del calendario en `-05:00` eso corría toda cita de la
   * tarde al día siguiente. Sin este dato en la lista, para enterarse había que abrir cada
   * empresa de a una. Ver `lib/negocio/zonas.ts`.
   */
  zonaHoraria: string;
  /**
   * Cuánto paga esta empresa por mes, en USD. `null` = **nadie lo cargó**.
   *
   * No se colapsa con cero, y es la distinción entera: `0` es un hecho medido —esta empresa no
   * paga, y hay casos legítimos: una cuenta de prueba, un canje, la propia ARIA— mientras que
   * `null` es la ausencia de un dato que alguien tiene que ir a cargar. El Panel de Monitoreo los
   * dibuja distinto y **sólo suma el segundo**: un total que contara los nulos como cero afirmaría
   * un ingreso medido sobre empresas que nadie miró.
   *
   * Viaja como texto porque `numeric` viaja como texto en `pg`. Ver `TablaOrganizaciones`.
   */
  precioMensual: string | null;
  /** Cuántos usuarios tiene. Una empresa sin usuarios es una empresa a la que nadie puede entrar. */
  usuarios: number;
  creadaEl: Date;
}

/** Un cliente de una empresa (el nivel 3), para entrar a él desde la lista de empresas. */
export interface ClienteDeLaEmpresa {
  id: string;
  nombre: string;
}

/**
 * Los clientes de TODAS las empresas, por empresa (2026-12-23): las cuentas que no son la de la empresa. Cruza
 * organizaciones por el mismo motivo que `listarOrganizaciones`, y con la misma barrera: `organizaciones.listar`, que
 * exige quien la llama. Sin ella, la cuenta de un cliente no aparecía en ningún lado y no había por dónde entrar.
 */
export async function clientesPorEmpresa(db: Trx): Promise<Map<string, ClienteDeLaEmpresa[]>> {
  const filas = await db
    .selectFrom('cuentas')
    .select(['org_id', 'id', 'nombre'])
    .where('es_por_omision', '=', false)
    .where('estado', '<>', 'baja')
    .orderBy('nombre')
    .orderBy('id')
    .execute();
  const porEmpresa = new Map<string, ClienteDeLaEmpresa[]>();
  for (const f of filas) porEmpresa.set(f.org_id, [...(porEmpresa.get(f.org_id) ?? []), { id: f.id, nombre: f.nombre }]);
  return porEmpresa;
}

/**
 * TODAS las organizaciones. **Sin filtro por inquilino, y es el punto.**
 *
 * ── ESTA ES LA ÚNICA CONSULTA DEL SISTEMA QUE CRUZA ORGANIZACIONES A PROPÓSITO ──
 *
 * Todo el resto del diseño existe para que eso no pase. Acá pasa, y lo que lo hace aceptable
 * no es este archivo: es la capacidad que el manejador exige antes de llamarlo,
 * `organizaciones.listar`, que **solo tiene el rol de plataforma** — la migración 003 se la
 * niega al administrador con `not like 'organizaciones.%'`.
 *
 * O sea que la barrera está en el portero, una línea antes, y no en un `where`. Por eso este
 * archivo no lleva ninguno: un `where org_id = …` acá daría la impresión de que hay un filtro,
 * y el día que alguien lo quitara para "arreglar" el listado no se notaría que la protección
 * era otra.
 */
export async function listarOrganizaciones(db: Trx): Promise<OrganizacionListada[]> {
  const filas = await db
    .selectFrom('organizaciones as o')
    // ── LAS DOS DE LA SONDA NO SON EMPRESAS, Y NO SE LISTAN ──────────────────
    //
    // `control-a` y `control-b` son INFRAESTRUCTURA: existen para que la sonda horaria pueda
    // comprobar en producción que el aislamiento entre inquilinos de verdad funciona —se pone en
    // una e intenta ver la fila de la otra—. Es la única señal del sistema que detecta **la fuga
    // misma** en vez de sus alrededores, y su costo son estas dos filas.
    //
    // Nacen con `activa = false` a propósito, así que nadie puede entrar a ellas. Lo que faltaba
    // era esto: **listarlas como si fueran clientes**. Aparecían con un botón «Administrar» que
    // conmutaba la sesión a una organización inactiva, y de ahí no se salía.
    //
    // Se filtran por `SLUGS_DE_CONTROL`, que es la MISMA constante que usa la sonda para
    // encontrarlas. No por «las inactivas»: una empresa cliente desactivada también lo está, y
    // tiene que seguir viéndose — el `02` regla 7 es explícito sobre que lo apagado se ve.
    .where('o.slug', 'not in', SLUGS_DE_CONTROL)
    .leftJoin('organizaciones_credenciales as c', 'c.org_id', 'o.id')
    .select((eb) => [
      'o.id',
      'o.slug',
      'o.nombre',
      'o.activa',
      'o.es_principal',
      'o.creada_el',
      'o.zona_horaria',
      'o.precio_mensual',
      // `is not null`, no el valor. Ver el comentario de `tieneCredencialDeCrm`.
      eb('c.crm_token_cifrado', 'is not', null).as('tiene_credencial'),
      eb
        .selectFrom('usuarios')
        .whereRef('usuarios.org_id', '=', 'o.id')
        .select(({ fn }) => fn.countAll<string>().as('n'))
        .as('usuarios'),
    ])
    // La principal primero, después por nombre. Quien administra la plataforma vuelve siempre
    // a la suya, y buscarla en orden alfabético entre veinte es trabajo que no hace falta.
    .orderBy('o.es_principal', 'desc')
    .orderBy('o.nombre', 'asc')
    .execute();

  return filas.map((f) => ({
    id: f.id,
    slug: f.slug,
    nombre: f.nombre,
    activa: f.activa,
    esPrincipal: f.es_principal,
    tieneCredencialDeCrm: Boolean(f.tiene_credencial),
    usuarios: Number(f.usuarios ?? 0),
    zonaHoraria: f.zona_horaria,
    precioMensual: f.precio_mensual,
    creadaEl: f.creada_el,
  }));
}
