// `POST /api/fathom/webhook` — por donde Fathom avisa que una grabación terminó de procesarse.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ HACE (la 116 y `lib/fathom/guardar.ts` tienen el porqué entero)
//
// Fathom manda UN envío por grabación, con la reunión completa y la transcripción. Esta ruta comprueba que lo mandó
// Fathom, y `guardarReunionDeFathom` decide: si el título es «<nombre> - ARIA» (la plantilla de venta de GHL) es una
// llamada de venta, busca al lead en la subcuenta de ARIA y, si lo encuentra, guarda la llamada y su transcripción
// como datos de ese lead. Todo lo demás queda sólo en `negocio.recepciones_de_fathom`, con su estado y su motivo. Es
// independiente de tl;dv, que sigue igual.
//
// El webhook lo crea en Fathom un admin del plan Team con `triggered_for: shared_team_recordings` e
// `include_transcript: true`, hacia `https://app.ariaia.com/api/fathom/webhook`. Su secreto `whsec_…` va en
// `FATHOM_SECRETO_WEBHOOK` (varios, separados por coma, para rotarlo).
//
// ═══════════════════════════════════════════════════════════════════════════════
// EL ORDEN, DE LO MÁS BARATO A LO MÁS CARO
//
//   1. Sin secreto configurado, sin las tres cabeceras o con el timestamp a más de 5 minutos → 403, sin leer el cuerpo.
//   2. El cuerpo, acotado a 4 MiB (el tope por omisión de 64 KiB rechazaría cualquier llamada de más de veinte
//      minutos; Vercel corta en 4,5 MB igual).
//   3. La firma, con `timingSafeEqual` y el largo comparado antes → 403 sin tocar la base. El agrupador de identidad es
//      de cinco conexiones y lo comparte el login de todos: nada sin firma llega a él.
//   4. Lo ilegible (JSON roto, sin `recording_id`) → 200 con `recibido: false`. Firmado por Fathom y roto se repetiría
//      igual en cada reintento.
//   5. Identidad (sólo lectura) y después negocio (la escritura).
//
// Fathom no deja agregar cabeceras propias, así que no hay «pimienta» como en el aviso del CRM: la firma es el portón.
// Todos los rechazos de autenticación son el mismo `sin_permiso`, y el motivo va sólo al registro.
//
// ═══════════════════════════════════════════════════════════════════════════════
// EL FATHOM DE CADA EMPRESA (la 143, tanda F2 del nivel 2, 2026-12-17)
//
// Con `?empresa=[org]&clave=[…]` la grabación es de esa empresa, no de ARIA:
//
//   0. la `clave` de la dirección se compara ANTES de todo, sin tocar la base (`lib/fathom/deLaEmpresa.ts`): nada sin
//      ella llega al agrupador de identidad, que es la misma regla de siempre;
//   3. la firma se comprueba con el secreto de ESA empresa (lo lee de la base, cifrado), no con el de Vercel;
//   5. el lead se busca en TODAS las cuentas activas de esa empresa (sus clientes; en la base, todas; en GHL, la por
//      omisión primero y con tope), y la recepción, la llamada y la transcripción quedan en la cuenta de SU lead (sin
//      lead, en la por omisión). Su equipo son sus usuarios, el título de venta termina en SU sufijo, y «asistio» se pone
//      en el GHL de la cuenta del lead, con su token. La transacción ve la organización entera (`cuentas: '*'`).
//
// Con `?cuenta=[cuenta]&clave=[…]` la grabación es de UN CLIENTE de una empresa (la 150, 2026-12-23): lo mismo, con el
// secreto, el sufijo y el equipo de esa cuenta, y con el ámbito de esa sola cuenta: el lead se busca y todo se guarda ahí.
//
// Sin `?empresa=` ni `?cuenta=`, todo sigue como en la 116: ARIA no cambia.
//
// ═══════════════════════════════════════════════════════════════════════════════
// 200 SIEMPRE, SALVO QUE NUESTRA BASE NO ESTÉ
//
// Fathom reintenta todo lo que no sea 2xx y no dice cuántas veces; un endpoint que falla seguido puede quedar
// desactivado, y ahí se pierden todas las llamadas que vengan. Así que: `sin_lead`, `no_es_venta` y los demás estados
// son 200. Un error de los DATOS se registra como `error` en otra transacción y también es 200 (si Fathom reintenta, se
// reprocesa). Sólo una falla de conexión de nuestra base es 503, para que el reintento la traiga cuando vuelva.
// ═══════════════════════════════════════════════════════════════════════════════

import { timingSafeEqual } from 'node:crypto';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { conOrganizacion, type Ambito } from '../../../../lib/datos/contexto.ts';
import { leerCuerpoAcotado } from '../../../../lib/http/cuerpoAcotado.ts';
import type { FathomMeeting } from '../../../../lib/analizadores/nucleo/fathom.ts';
import {
  firmaEsperadaDeFathom,
  firmasDeLaCabecera,
  secretosDeFathom,
  timestampVigente,
} from '../../../../lib/fathom/firma.ts';
import {
  MAXIMO_DE_CUENTAS_EN_GHL,
  clavesDeLaDireccion,
  clavesDeLaDireccionDelCliente,
  fathomDeLaEmpresa,
  fathomDelCliente,
  type FathomDeLaEmpresa,
} from '../../../../lib/fathom/deLaEmpresa.ts';

/** Cuánto puede llevar la búsqueda del lead en el GHL de las cuentas de una empresa antes de cortarse (de los 60 s). */
const PLAZO_DE_LA_BUSQUEDA_EN_GHL_MS = 25_000;
import {
  esFallaDeLaBase,
  guardarReunionDeFathom,
  idDeLaGrabacion,
  registrarErrorDeFathom,
  type EntradaDeFathom,
  type MiembroDelEquipo,
} from '../../../../lib/fathom/guardar.ts';
import { ambitoDeUnCliente, porOmisionDe } from '../../../../lib/negocio/ambitoDelCliente.ts';
import { resolverAccesoAGhl } from '../../../../lib/credenciales/resolver.ts';
import {
  anotarResultadoEnGhl,
  etiquetarElLead,
  traerElLeadDeGhl,
  type AccesoListo,
} from '../../../../lib/fathom/ghl.ts';

/**
 * `maxDuration` declarado en la ruta (la 99 prohíbe `functions` en `vercel.json`) y bajo: es una ruta pública, y una
 * pública con 300 s multiplica el agotamiento. Sesenta alcanzan para leer hasta 4 MiB, dos consultas a identidad, una
 * transacción de negocio con tres inserciones y, desde la 123, hasta tres pedidos a GHL (buscar el correo, leer el
 * contacto y poner la etiqueta).
 *
 * Con el Fathom de una empresa (la 143) y varios clientes, la búsqueda del lead en GHL recorre sus cuentas: por eso
 * tiene su propio tope de cuentas y de tiempo (`MAXIMO_DE_CUENTAS_EN_GHL`, `PLAZO_DE_LA_BUSQUEDA_EN_GHL_MS`), dentro
 * de estos sesenta.
 */
export const maxDuration = 60;

/** El tope del cuerpo: una llamada de cuatro horas con transcripción ronda 1 MB. */
const TOPE_DEL_CUERPO_DE_FATHOM = 4 * 1024 * 1024;

/**
 * Comparación en tiempo constante, con el largo mirado antes porque `timingSafeEqual` LANZA con largos distintos (el
 * ejemplo oficial de Fathom no lo mira, y una cabecera basura tiraría la ruta). Se escribe acá y no se importa porque
 * `pruebas/codigo/30-portero.test.ts` exige la llamada literal en cada ruta con secreto propio.
 */
function coincide(dada: Buffer, esperada: Buffer): boolean {
  if (dada.length !== esperada.length) return false;
  return timingSafeEqual(dada, esperada);
}

export async function POST(peticion: Request): Promise<Response> {
  // ── 0 · ¿De una empresa? Su dirección se comprueba sin tocar la base ──
  const url = new URL(peticion.url);
  const empresa = url.searchParams.get('empresa');
  const cliente = url.searchParams.get('cuenta');
  const deFuera = empresa !== null || cliente !== null;
  if (deFuera) {
    const clave = url.searchParams.get('clave') ?? '';
    // Con las dos, ninguna: el panel nunca arma una dirección así.
    const claves =
      empresa !== null && cliente !== null
        ? null
        : empresa !== null
          ? clavesDeLaDireccion(empresa, clave)
          : clavesDeLaDireccionDelCliente(cliente!, clave);
    if (!claves || !coincide(claves.dada, claves.esperada)) {
      console.warn('fathom/webhook: la dirección de empresa no es válida.');
      return rechazo('sin_permiso');
    }
  }

  // ── 1 · El secreto y las cabeceras, sin leer el cuerpo ──
  if (!deFuera && secretosDeFathom().length === 0) {
    console.error('fathom/webhook: FATHOM_SECRETO_WEBHOOK no está definido (o ninguno empieza con whsec_): se rechaza todo.');
    return rechazo('sin_permiso');
  }
  const id = peticion.headers.get('webhook-id') ?? '';
  const timestamp = peticion.headers.get('webhook-timestamp') ?? '';
  const firma = peticion.headers.get('webhook-signature') ?? '';
  if (!id || !timestamp || !firma) {
    console.warn('fathom/webhook: faltan cabeceras de la firma.');
    return rechazo('sin_permiso');
  }
  if (!timestampVigente(timestamp)) {
    console.warn('fathom/webhook: el timestamp de la firma está fuera de los 5 minutos.');
    return rechazo('sin_permiso');
  }

  // ── 2 · El cuerpo, acotado ──
  const leido = await leerCuerpoAcotado(peticion, TOPE_DEL_CUERPO_DE_FATHOM);
  if (!leido.ok) {
    if (leido.porque === 'demasiado_grande') {
      console.warn('fathom/webhook: cuerpo sobre el tope.');
      return rechazo('cuerpo_demasiado_grande');
    }
    console.warn('fathom/webhook: llegó sin cuerpo.');
    return rechazo('sin_permiso');
  }
  const cuerpo = leido.texto;

  // ── 3 · La firma: ARIA, antes de tocar la base; una empresa, con su secreto (su dirección ya se comprobó en el 0) ──
  let deLaEmpresa: FathomDeLaEmpresa | null = null;
  let secretos: string[];
  if (deFuera) {
    try {
      deLaEmpresa = await conIdentidad((db) => (empresa !== null ? fathomDeLaEmpresa(db, empresa) : fathomDelCliente(db, cliente!)));
    } catch (e) {
      if (esFallaDeLaBase(e)) {
        console.error('fathom/webhook: la base no responde; Fathom va a reintentar.');
        return rechazo('base_no_disponible');
      }
      throw e;
    }
    if (!deLaEmpresa) {
      console.warn('fathom/webhook: la empresa (o el cliente) no está activa o no cargó el secreto de su Fathom.');
      return rechazo('sin_permiso');
    }
    secretos = deLaEmpresa.secretos;
  } else {
    secretos = secretosDeFathom();
  }
  const dadas = firmasDeLaCabecera(firma);
  const valida = secretos.some((s) => {
    const esperada = firmaEsperadaDeFathom(s, id, timestamp, cuerpo);
    return dadas.some((d) => coincide(d, esperada));
  });
  if (!valida) {
    console.warn('fathom/webhook: firma inválida.');
    return rechazo('sin_permiso');
  }

  // ── 4 · Lo ilegible no se reintenta ──
  let reunion: FathomMeeting;
  try {
    const dato: unknown = JSON.parse(cuerpo);
    if (typeof dato !== 'object' || dato === null || Array.isArray(dato)) throw new Error('no es un objeto');
    reunion = dato as FathomMeeting;
  } catch {
    console.warn('fathom/webhook: firmado pero no es JSON de una reunión.');
    return ok({ recibido: false, porque: 'ilegible' });
  }
  if (!idDeLaGrabacion(reunion)) {
    console.warn('fathom/webhook: firmado pero sin recording_id válido.');
    return ok({ recibido: false, porque: 'ilegible' });
  }

  // ── 5 · Identidad (sólo lectura) y negocio (la escritura) ──
  //
  // Dos dominios, dos transacciones. La primera sólo LEE (la organización principal y los correos del equipo), así que
  // si la segunda falla no queda nada a medias: identidad no se tocó, y la recepción, la llamada y la transcripción van
  // juntas en la segunda o no va ninguna. Si la segunda falla por los datos, una TERCERA transacción deja la recepción
  // en `error` para que se vea.
  let entrada: EntradaDeFathom;
  try {
    const { orgId, equipo } = deLaEmpresa ?? await conIdentidad(async (db) => {
      const principal = await db
        .selectFrom('organizaciones')
        .select('id')
        .where('es_principal', '=', true)
        .executeTakeFirst();
      if (!principal) throw new Error('fathom/webhook: no hay organización principal');
      const usuarios = await db
        .selectFrom('usuarios')
        .select(['id', 'email'])
        .where('org_id', '=', principal.id)
        .where('email', 'is not', null)
        .execute();
      const miembros: MiembroDelEquipo[] = usuarios.flatMap((u) => (u.email ? [{ id: u.id, email: u.email }] : []));
      return { orgId: principal.id, equipo: miembros };
    });
    // Donde queda una recepción sin lead: la cuenta por omisión de la empresa; en el Fathom de un cliente, la suya.
    const porOmision = deLaEmpresa?.cuentaDelCliente
      ? ambitoDeUnCliente(orgId, deLaEmpresa.cuentaDelCliente)
      : await porOmisionDe(orgId);
    // Las cuentas donde se busca al lead: ARIA, sólo la suya (como siempre); una empresa, todas sus cuentas activas, y
    // la llamada queda en la cuenta de SU lead (decisión del usuario del 2026-12-17). El ámbito de la transacción es
    // entonces la organización entera.
    const cuentas: CuentaDeFathom[] = deLaEmpresa ? deLaEmpresa.cuentas : [{ id: porOmision.cuentas[0], esPorOmision: true }];
    const ambito: Ambito = deLaEmpresa && !deLaEmpresa.cuentaDelCliente ? { orgId, todaLaOrganizacion: true, cuentas: '*' } : porOmision;
    entrada = {
      cuentaId: porOmision.cuentas[0],
      reunion,
      webhookId: id,
      equipo,
      ...(deLaEmpresa ? { sufijo: deLaEmpresa.sufijo, cuentasDelLead: cuentas.map((c) => c.id) } : {}),
      ...(deLaEmpresa?.cuentaDelCliente ? { origen: deLaEmpresa.cuentaDelCliente } : {}),
    };
    // El token de GHL de CADA cuenta, para el paso 6: se pide con el cliente, nunca «la de la empresa» a secas
    // (pruebas/codigo/277). Sólo lectura, salvo la auditoría que el resolver deja si no se descifra.
    const accesos = await conIdentidad(async (db) => {
      const m = new Map<string, Awaited<ReturnType<typeof resolverAccesoAGhl>>>();
      for (const c of cuentas) m.set(c.id, await resolverAccesoAGhl(db, orgId, { id: c.id, esPorOmision: c.esPorOmision }));
      return m;
    });

    try {
      // Con acceso a GHL, la primera pasada deja la cita para después: si ningún correo casa en la base, se buscan en
      // GHL antes (un correo es más seguro que una cita), y la cita entra recién al volver a procesar.
      const conGhl = [...accesos.values()].some((a) => a.tipo === 'listo');
      const primera = { ...entrada, dejarLaCitaParaDespues: conGhl };
      let r = await conOrganizacion(ambito, () => guardarReunionDeFathom(primera));
      // ── 6 · GoHighLevel (la 123): traer al lead que falta y poner la etiqueta ──
      r = await pasoEnGhl(ambito, orgId, cuentas, accesos, entrada, r);
      return ok({ recibido: true, estado: r.estado, ya_estaba: r.yaEstaba });
    } catch (e) {
      if (esFallaDeLaBase(e)) throw e;
      const mensaje = e instanceof Error ? e.message : String(e);
      console.error(`fathom/webhook: la grabación ${String(reunion.recording_id)} falló al guardarse: ${mensaje}`);
      await conOrganizacion(ambito, () => registrarErrorDeFathom(entrada, mensaje));
      return ok({ recibido: true, estado: 'error' });
    }
  } catch (e) {
    if (esFallaDeLaBase(e)) {
      console.error('fathom/webhook: la base no responde; Fathom va a reintentar.');
      return rechazo('base_no_disponible');
    }
    // Sin organización principal o sin su cuenta por omisión: es configuración nuestra, y reintentar no la arregla.
    const mensaje = e instanceof Error ? e.message : String(e);
    console.error(`fathom/webhook: no se pudo procesar la grabación ${String(reunion.recording_id)}: ${mensaje}`);
    return ok({ recibido: false, porque: 'configuracion' });
  }
}

interface CuentaDeFathom {
  id: string;
  esPorOmision: boolean;
}

/**
 * El paso en GoHighLevel. Nunca lanza por GHL: lo que pasa queda en `resultado_en_ghl` y la respuesta sigue siendo 200.
 * Sí deja pasar una falla de NUESTRA base al volver a procesar (la ruta decide qué hacer con ella).
 *
 *   · `sin_lead` (era venta, había correo y ningún contacto casó): busca todos los correos en el GHL de cada cuenta
 *     (ARIA: la suya; una empresa: las suyas, la por omisión primero) y se queda en la primera que lo resuelva. Si
 *     queda UN lead (uno solo en GHL, o uno solo con el nombre del título), lo trae A ESA cuenta. Haya traído o no,
 *     vuelve a procesar la grabación, ahora con la cita permitida.
 *   · `guardada` (y no repetida): le pone «asistio» al contacto en el GHL de SU cuenta.
 */
async function pasoEnGhl(
  ambito: Ambito,
  orgId: string,
  cuentas: readonly CuentaDeFathom[],
  accesos: ReadonlyMap<string, Awaited<ReturnType<typeof resolverAccesoAGhl>>>,
  entrada: EntradaDeFathom,
  r: Awaited<ReturnType<typeof guardarReunionDeFathom>>,
): Promise<Awaited<ReturnType<typeof guardarReunionDeFathom>>> {
  const recordingId = idDeLaGrabacion(entrada.reunion);
  if (r.yaEstaba || !recordingId) return r;
  if (r.estado !== 'sin_lead' && r.estado !== 'guardada') return r;
  const listos = cuentas.flatMap((c) => {
    const a = accesos.get(c.id);
    return a && a.tipo === 'listo' ? [{ cuentaId: c.id, acceso: { token: a.token, locationId: a.locationId } as AccesoListo }] : [];
  });
  if (listos.length === 0) {
    const a = accesos.get(cuentas[0]?.id ?? '');
    await anotarResultadoEnGhl(ambito, recordingId, `sin_acceso: ${a && a.tipo !== 'listo' ? a.que : 'ninguna cuenta con acceso'}`, entrada.origen);
    return r;
  }

  let actual = r;
  if (actual.estado === 'sin_lead' && actual.candidatos.length > 0) {
    const notas: string[] = [];
    // En GHL se busca con tope de cuentas y de tiempo: la ruta tiene `maxDuration` y la recepción ya quedó guardada.
    const enGhl = listos.slice(0, MAXIMO_DE_CUENTAS_EN_GHL);
    const inicio = Date.now();
    let resuelto = false;
    for (const [n, { cuentaId, acceso }] of enGhl.entries()) {
      if (n > 0 && Date.now() - inicio > PLAZO_DE_LA_BUSQUEDA_EN_GHL_MS) {
        notas.push(`busqueda_cortada: ${enGhl.length - n} cuenta(s) sin buscar en GHL por tiempo`);
        break;
      }
      let traido;
      try {
        traido = await traerElLeadDeGhl(acceso, ambitoDeUnCliente(orgId, cuentaId), actual.candidatos, actual.nombreDelTitulo);
      } catch (e) {
        traido = { tipo: 'fallo' as const, texto: e instanceof Error ? e.message : String(e) };
      }
      const prefijo = listos.length > 1 ? `[${cuentaId.slice(0, 8)}] ` : '';
      notas.push(
        prefijo +
          (traido.tipo === 'traido'
            ? `traido_de_ghl: ${traido.correo}`
            : traido.tipo === 'no_esta'
              ? 'no_esta_en_ghl'
              : traido.tipo === 'ambiguo'
                ? `ambiguo_en_ghl: ${traido.texto}`
                : `busqueda_fallo: ${traido.texto}`),
      );
      // Traído o ambiguo cortan (no se adivina entre cuentas). Un FALLO de GHL en una cuenta (un token revocado allá, un
      // 429) no deja sin buscar a los demás clientes: queda anotado y se sigue (revisión del 2026-12-17).
      if (traido.tipo === 'traido' || traido.tipo === 'ambiguo') {
        resuelto = true;
        break;
      }
    }
    if (!resuelto && listos.length > enGhl.length) {
      notas.push(`busqueda_recortada: ${listos.length - enGhl.length} cuenta(s) sin buscar en GHL (tope ${MAXIMO_DE_CUENTAS_EN_GHL})`);
    }
    actual = await conOrganizacion(ambito, () => guardarReunionDeFathom({ ...entrada, reprocesarSinLead: true }));
    await anotarResultadoEnGhl(ambito, recordingId, notas.join(' · '), entrada.origen);
  }

  if (actual.estado === 'guardada' && actual.contactoId) {
    const deSuCuenta = listos.find((l) => l.cuentaId === (actual.cuentaDelLead ?? entrada.cuentaId));
    let texto: string;
    if (!deSuCuenta) {
      texto = 'etiqueta_fallo: la cuenta del lead no tiene acceso a GHL';
    } else {
      try {
        texto = await etiquetarElLead(deSuCuenta.acceso, ambito, actual.contactoId);
      } catch (e) {
        texto = `etiqueta_fallo: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    if (texto.startsWith('etiqueta_fallo')) console.warn(`fathom/webhook: la grabación ${recordingId}: ${texto}`);
    await anotarResultadoEnGhl(ambito, recordingId, texto, entrada.origen);
  }
  return actual;
}
