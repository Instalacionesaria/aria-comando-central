// Interpretar un aviso de GoHighLevel, ya autenticado y ya guardado crudo.
//
// ═══════════════════════════════════════════════════════════════════════════════
// LO QUE ESTE ARCHIVO TIENE QUE RESOLVER, Y ES LO QUE SE PIDIÓ
//
// *«que cuando llegue, el sistema sepa que este contacto que tiene mensaje entrante esté en qué parte
// del pipeline, o sea que llegue de forma adecuada, y lo principal es si va a setter o si va a closer,
// o si ni siquiera aparece en ninguno, con las etiquetas»*.
//
// La buena noticia es que eso **ya está resuelto y compartido**: `refrescarUnContacto` pregunta el
// contacto a GoHighLevel, lee sus etiquetas y decide el territorio recorriendo `ETIQUETAS`, que es la
// MISMA lista y el MISMO orden de precedencia que usa la sincronización completa. Devuelve
// `'closer'`, `'setter'` o `null` — y ese `null` es exactamente «no aparece en ninguno».
//
// Este archivo no reimplementa nada de eso. Si lo hiciera, habría dos lugares decidiendo el
// territorio, y el síntoma de que divergieran sería un contacto que aparece en las dos pestañas o en
// ninguna. El comentario que lo dice está en `lib/negocio/sincronizar.ts`, y es la razón por la que
// acá solo se llama.
//
// ═══════════════════════════════════════════════════════════════════════════════
// EL MENSAJE ENTRA COMO FABRICADO, Y POR ESO LA REGLA DEL GEMELO SE HIZO PRIMERO
//
// La acción Webhook estándar de GoHighLevel **no manda el identificador del mensaje** (medido en la
// plataforma anterior). Así que el aviso escribe su fila con un identificador FABRICADO y marcado
// `id_fabricado: true`.
//
// Sin la regla del gemelo, cuando el sondeo trajera después ese mismo mensaje con su identificador
// real quedarían **dos filas para un mensaje** — el mismo defecto que el chat ya tenía con los
// mensajes propios, multiplicado por cada mensaje entrante. Con la regla, el real reemplaza al
// fabricado y hereda su atribución. Ver `lib/negocio/mensajes.ts`.
//
// El identificador fabricado es DETERMINÍSTICO —un hash del contacto, la hora y el texto— y no
// aleatorio: GoHighLevel admite entregas duplicadas, y con un valor aleatorio dos entregas del mismo
// evento serían dos filas. Con el determinístico, el `unique (org_id, ghl_mensaje_id)` las une.
//
// ═══════════════════════════════════════════════════════════════════════════════
// LO QUE NO HACE, Y CONVIENE QUE ESTÉ ESCRITO
//
//   · **No toca la marca de agua** ni pasa por `conElPulso`. Las dos cosas serían un error concreto:
//     el antirrebote significa «no correr», y para un aviso eso es descartar un cuerpo que YA llegó;
//     y `marca_el` se escribe con `greatest(...)`, así que empujarla declararía ingerido todo lo
//     anterior y saltearía en silencio las conversaciones que el sondeo no alcanzó.
//   · **No fija `mensajes_desde_el`** (`fijarPiso: false`). Trae UN mensaje, así que afirmar «desde
//     acá la conversación está completa» sería falso, y esa columna se escribe una vez y para siempre.
//   · **La hora de la cita NO sale del cuerpo del webhook**: ahí viene sin zona. Desde la 140, si el
//     aviso trae `calendar.appointmentId`, se lee esa cita en GHL por su id y se guarda con el MISMO
//     escritor del barrido (`guardarLaCitaDelAviso`, `lib/negocio/citas.ts`): no es un segundo criterio
//     de cancelación, es el mismo, en segundos en vez de a los 10 minutos.
// ═══════════════════════════════════════════════════════════════════════════════

import { createHash } from 'node:crypto';
import type { AccesoAGhl } from '../credenciales/resolver.ts';
import {
  contactIdDelCuerpo,
  esDelPipelineMaestro,
  esEventoConocido,
  loQueDiceLaOportunidad,
  textoDelMensaje,
} from '../ghl/avisos.ts';
import { conOrganizacion, datos, type Ambito } from '../datos/contexto.ts';
import { ambitoDeUnCliente, porOmisionDe, type AmbitoDeUnCliente } from './ambitoDelCliente.ts';
import { registrarCambioDelCrm, type ResultadoDelCambio } from './etapaDelCrm.ts';
import { traducirConMotivo } from './idiomaComun.ts';
import { escribirMensajes } from './mensajes.ts';
import { refrescarUnContacto } from './sincronizar.ts';
import { citaDelAviso, guardarLaCitaDelAviso } from './citas.ts';
import { citaPorId } from '../ghl/calendarios.ts';

/** Lo que pasó con un aviso. Viaja a la respuesta y al registro, nunca al cliente con detalle. */
export type Interpretado =
  /**
   * Se interpretó. `territorio` es dónde quedó el contacto: `null` = en ninguna pestaña. `historia` = qué se registró de
   * un aviso de oportunidad.
   */
  | {
      tipo: 'listo';
      evento: string;
      territorio: 'closer' | 'setter' | null;
      mensaje: boolean;
      historia?: ResultadoDelCambio;
    }
  /** El `?evento=` no es de los nuestros, o falta. Se guardó y NO se interpretó. */
  | { tipo: 'desconocido'; evento: string | null }
  /** El cuerpo no trae contacto en ninguna de sus tres formas. */
  | { tipo: 'sin_contacto' }
  /** GoHighLevel no devolvió ese contacto: puede estar borrado allá. */
  | { tipo: 'no_esta_en_el_crm' }
  /** Un aviso de oportunidad sin la etapa (o la Salida) que su evento promete: ni en la URL ni en el cuerpo. */
  | { tipo: 'sin_dato'; que: 'etapa' | 'salida' }
  /** La etapa o la Salida llegó y el idioma común no la traduce: quedó contada en `valores_sin_mapear`. */
  | { tipo: 'sin_mapear'; que: 'etapa' | 'salida'; valor: string };

/** El aviso ya guardado en la cuarentena: lo que hace deterministas los eventos de una oportunidad. */
export interface AvisoGuardado {
  /** `negocio.avisos_del_crm.id`: una reentrega del mismo aviso cae en la MISMA fila. */
  readonly id: string;
  /** Cuándo llegó por primera vez. Es la hora del cambio: el cuerpo nativo no trae una medida. */
  readonly recibidoEl: Date;
  /** Los parámetros de la URL: `&etapa=` y `&salida=` viajan ahí. */
  readonly parametros: URLSearchParams;
}

/** ¿Es un aviso de la oportunidad (la etapa del Pipeline Maestro o su Salida)? */
function esDeOportunidad(evento: string): evento is 'oportunidad.etapa' | 'oportunidad.salida' {
  return evento === 'oportunidad.etapa' || evento === 'oportunidad.salida';
}

/**
 * El cliente del aviso. La ruta ya pasa el ámbito de UN cliente; con un `orgId` suelto (las pruebas de antes del nivel
 * 3) es el cliente por omisión. La etapa se escribe en un cliente, nunca «en la organización».
 */
async function clienteDelAviso(donde: string | Ambito): Promise<AmbitoDeUnCliente> {
  if (typeof donde === 'string') return porOmisionDe(donde);
  if (donde.todaLaOrganizacion && donde.cuentas !== '*' && donde.cuentas.length === 1) {
    return ambitoDeUnCliente(donde.orgId, donde.cuentas[0]!);
  }
  throw new Error('interpretarAviso: un aviso de oportunidad va en el ámbito de un solo cliente');
}

/**
 * La hora del MENSAJE, o la de llegada del aviso.
 *
 * ── `date_created` ES UNA TRAMPA, Y ESTÁ MEDIDA ─────────────────────────────
 *
 * En el payload del webhook estándar de GoHighLevel ese campo es la fecha en que se creó **el
 * contacto**, no el mensaje. Encontrado con webhooks reales el 2026-08-04 en la plataforma anterior:
 * llegaba idéntico en los tres webhooks de la prueba, **fechando mensajes de hoy veinte horas en el
 * pasado** y desordenando el chat.
 *
 * Y no da ningún error: el mensaje entra, se guarda, y aparece más arriba de lo que debería. Por eso
 * este archivo NO lo lee, y por eso este comentario existe — para que nadie lo agregue «porque parece
 * la fecha».
 *
 * `ocurridoEl` y `timestamp` sí son de contrato: los mandaría un workflow con cuerpo JSON editable.
 * Sin ellos, la hora de llegada es una aproximación honesta — el aviso llega segundos después.
 */
function horaDelMensaje(cuerpo: Record<string, unknown>, ahora: Date): Date {
  const declarada = cuerpo.ocurridoEl ?? cuerpo.timestamp;
  if (typeof declarada !== 'string' && typeof declarada !== 'number') return ahora;
  const ms = Date.parse(String(declarada));
  return Number.isNaN(ms) ? ahora : new Date(ms);
}

/**
 * Un identificador de mensaje DETERMINÍSTICO, para cuando el proveedor no manda el suyo.
 *
 * Determinístico y no aleatorio porque GoHighLevel admite entregas duplicadas: con un valor al azar,
 * dos entregas del mismo evento serían dos filas en el chat. Con esto, la segunda choca contra
 * `unique (org_id, ghl_mensaje_id)` y no entra.
 *
 * El prefijo `aviso:` no se usa para decidir nada —para eso está `id_fabricado`— pero hace que una
 * fila se pueda ubicar de un vistazo cuando alguien mira la tabla a mano.
 */
function idDelMensaje(contactId: string, cuando: Date, texto: string): string {
  const huella = createHash('sha256')
    .update(`${contactId}|${cuando.toISOString()}|${texto}`)
    .digest('hex')
    .slice(0, 32);
  return `aviso:${huella}`;
}

/**
 * Interpretar el aviso. **Corre fuera de un contexto de organización: lo abren las funciones que llama.**
 *
 * @param cuerpo El cuerpo ya parseado. Si no era JSON, quien llama no debe llegar acá: guarda la fila
 *   con `atribucion: 'ilegible'` y no interpreta, porque un cuerpo ilegible es la única evidencia de
 *   que el proveedor cambió de forma y descartarlo la pierde.
 */
/**
 * El lector del contacto, INYECTABLE.
 *
 * ── POR QUÉ ES UNA COSTURA Y NO UNA LLAMADA DIRECTA ────────────────────
 *
 * `refrescarUnContacto` habla con GoHighLevel. Sin esta costura, **la parte que importa de este
 * archivo no se puede probar**: en una base de pruebas no hay token del CRM, así que toda llamada
 * falla y el camino de interpretación —el territorio, el mensaje, el gemelo— nunca se ejecuta.
 *
 * Y eso ya pasó acá: las primeras pruebas de la ruta pasaban en verde **por el motivo equivocado**,
 * porque `procesado` era siempre falso por falta de credencial y no porque la validación funcionara.
 * Una prueba que pasa por la razón equivocada es peor que ninguna.
 *
 * Es el mismo patrón que `barrerCitas` ya usa con sus `lectores`, y por el mismo motivo.
 */
export type LectorDeContacto = typeof refrescarUnContacto;

export async function interpretarAviso(
  /* El cliente al que entró el aviso (el nivel 3): su contacto y sus mensajes. La ruta pasa su ámbito; las pruebas
     de antes, la organización, que con un solo cliente es lo mismo. */
  orgId: string | Ambito,
  acceso: AccesoAGhl & { tipo: 'listo' },
  evento: string | null,
  cuerpo: Record<string, unknown>,
  leerContacto: LectorDeContacto = refrescarUnContacto,
  /* La fila de la cuarentena. Los avisos de oportunidad la necesitan: su id y su hora hacen deterministas los eventos,
     y sus parámetros traen la etapa o la Salida fija de la rama. */
  aviso?: AvisoGuardado,
  // El lector de la cita del aviso (140), inyectable por lo mismo que `leerContacto`: sin él no se prueba sin red.
  leerCita: typeof citaPorId = citaPorId,
): Promise<Interpretado> {
  /* Un evento que no conocemos NO es un error: es un workflow nuevo, o la trampa de la URL sin
     `?evento=`. La fila queda guardada y sin procesar, y el monitor la cuenta — que es lo que
     distingue «no llega nada» de «llega y se descarta», dos investigaciones distintas. */
  if (!esEventoConocido(evento)) return { tipo: 'desconocido', evento };

  const contactId = contactIdDelCuerpo(cuerpo);
  if (contactId === null) return { tipo: 'sin_contacto' };

  // Un aviso de oportunidad se lee y se escribe en su cliente: su contacto, su etapa y su traducción son de él.
  const deOportunidad = esDeOportunidad(evento);
  const cliente = deOportunidad ? await clienteDelAviso(orgId) : null;
  if (cliente !== null) orgId = cliente;
  if (cliente !== null && !aviso) {
    throw new Error('interpretarAviso: un aviso de oportunidad necesita su fila de la cuarentena');
  }

  /* ── EL CONTACTO Y SU TERRITORIO, QUE ES EL CORAZÓN DE ESTO ───────────────
   *
   * Se refresca cuando NO está en la caché, y ahí está la decisión de costo.
   *
   * La plataforma anterior llamaba a `asegurarContacto` en **todos** los eventos de mensaje, o sea
   * una llamada al CRM por mensaje. Acá el caso normal —un contacto que ya conocemos— cuesta **cero
   * llamadas**: el cuerpo del aviso trae el texto, y el territorio ya lo sabemos porque el cron lo
   * releyó hace como mucho diez minutos.
   *
   * Y para un contacto NUEVO sí se llama, que es el caso que importa: es la «red de seguridad del
   * alta» de la referencia. Sin ella, un lead que escribe antes de que el cron lo traiga entra al
   * sistema sin territorio, no aparece en ninguna pestaña, y su mensaje se pierde porque la marca de
   * agua pasa sobre las conversaciones de contactos desconocidos.
   *
   * Los eventos de CONTACTO y de CITA siempre refrescan: su único punto es que las etiquetas
   * cambiaron, así que leer la caché sería leer justo lo viejo.
   *
   * Los de OPORTUNIDAD se tratan como los de mensaje: un contacto conocido cuesta cero llamadas (su etapa no está en
   * el contacto de GoHighLevel, así que releerlo no aporta nada), y uno desconocido, una. */
  const esDeMensaje = evento === 'mensaje.entrante' || evento === 'mensaje.saliente';
  const usaLaCache = esDeMensaje || deOportunidad;
  const yaEsta = await conOrganizacion(orgId, async () =>
    datos()
      .selectFrom('contactos')
      .select(['id', 'territorio'])
      .where('ghl_contact_id', '=', contactId)
      .executeTakeFirst(),
  );

  let territorio: 'closer' | 'setter' | null = (yaEsta?.territorio ?? null) as
    | 'closer'
    | 'setter'
    | null;
  let contactoId = yaEsta?.id ?? null;

  if (!usaLaCache || contactoId === null) {
    const r = await conOrganizacion(orgId, () => leerContacto(acceso, contactId));
    if (r.tipo === 'no_esta_en_el_crm') return { tipo: 'no_esta_en_el_crm' };
    if (r.tipo === 'fallo') throw new Error(`el CRM respondió ${r.fallo.tipo}`);
    if (r.tipo === 'salteado') throw new Error(`el contacto se salteó: ${r.motivo}`);
    territorio = r.territorio;

    // Y se vuelve a leer para tener su identificador nuestro: `refrescarUnContacto` lo crea si no
    // estaba, y sin el identificador no se le puede colgar el mensaje.
    const ahora = await conOrganizacion(orgId, async () =>
      datos()
        .selectFrom('contactos')
        .select('id')
        .where('ghl_contact_id', '=', contactId)
        .executeTakeFirst(),
    );
    contactoId = ahora?.id ?? null;
    if (contactoId === null) return { tipo: 'no_esta_en_el_crm' };
  }

  if (cliente !== null && aviso) {
    return registrarLaOportunidad(cliente, evento as 'oportunidad.etapa' | 'oportunidad.salida', cuerpo, contactoId, territorio, aviso);
  }

  /* ── LA CITA, SI EL AVISO TRAE UNA (140) ──────────────────────────────────
   *
   * El aviso de «cita agendada» trae `calendar.appointmentId`. Se lee la cita en GHL por su id —con su hora exacta— y
   * se guarda con el escritor del barrido: es el mismo criterio, sólo que en segundos y no a los 10 minutos. Mejor
   * esfuerzo: si GHL no responde, el barrido la trae igual, y el aviso del contacto no se pierde por eso. */
  const laCita = citaDelAviso(cuerpo);
  if (laCita !== null && !esDeMensaje) {
    try {
      await guardarLaCitaDelAviso(await clienteDelAviso(orgId), acceso, contactoId, contactId, laCita, leerCita);
    } catch (e) {
      console.error('[aviso] no se pudo traer la cita del aviso', e);
    }
  }

  if (!esDeMensaje) return { tipo: 'listo', evento, territorio, mensaje: false };

  /* ── EL MENSAJE ────────────────────────────────────────────────────────────
   *
   * Entra por `escribirMensajes`, que es EL único escritor, con `id_fabricado: true` porque el
   * proveedor no manda su identificador. Cuando el sondeo traiga el mismo mensaje con el real, la
   * regla del gemelo reemplaza esta fila en vez de duplicarla. */
  const ahora = new Date();
  const cuando = horaDelMensaje(cuerpo, ahora);
  const texto = textoDelMensaje(cuerpo);
  const entrante = evento === 'mensaje.entrante';

  await escribirMensajes(
    orgId,
    [
      {
        ghl_mensaje_id: idDelMensaje(contactId, cuando, texto),
        // El aviso no trae identificador de conversación de forma fiable, y el campo admite nulo. La
        // ingesta lo completa cuando trae el mensaje real.
        ghl_conversacion_id:
          typeof cuerpo.conversationId === 'string' ? cuerpo.conversationId : null,
        contacto_id: contactoId,
        // El canal no viene en el payload nativo de forma fiable. Nulo y no `'WhatsApp'` inventado:
        // el disparador del workflow filtra por canal, pero eso lo sabe GoHighLevel, no nosotros.
        canal: null,
        /* ── Y EL CANAL DE VERDAD TAMBIÉN QUEDA NULO, CON UNA CONSECUENCIA ──
         *
         * Es el mismo hecho que la línea de arriba: el aviso no lo dice. Y acá el nulo tiene un
         * efecto que conviene tener escrito: `mensajesDeLaFicha` MUESTRA las filas sin canal —son
         * las 5.123 anteriores a la migración 040— así que un mensaje que entre por acá se dibuja
         * en el chat sin que nadie haya comprobado por dónde vino.
         *
         * Eso es correcto hoy y hay que saber por qué: **quien decide el canal es el workflow del
         * CRM**, que se configura para disparar sobre WhatsApp. Si algún día se configura sobre
         * correo, entrarían correos por esta puerta y el filtro no los vería.
         *
         * La alternativa —escribir `TYPE_WHATSAPP` acá— sería peor: afirmaría un canal que este
         * payload no trae, y el día que el workflow cambie, la columna mentiría en vez de callar. */
        tipo_ghl: null,
        direccion: entrante ? 'entrante' : 'saliente',
        cuerpo: texto,
        /* Un ENTRANTE es del contacto y no hay ambigüedad: es el único autor que el aviso puede
           afirmar sin depender de campos que su payload no manda.
           Un SALIENTE se atribuye al agente, que es la misma regla asimétrica de la ingesta y por el
           mismo motivo: si lo hubiera escrito una persona de esta plataforma, la fila ya existe con
           su nombre — y la regla del gemelo hace que este aviso la respete en vez de pisarla. */
        autor: entrante ? 'contacto' : 'agente',
        enviado_el: cuando,
        // Nace sin estado de entrega. El aviso no lo trae, y ponerle «entregado» sería el defecto
        // original que el chat ya pagó una vez.
        estado_entrega: null,
        estado_entrega_familia: 'en_curso',
        estado_entrega_revisado_el: null,
        estado_entrega_el: null,
        // FABRICADO. Es lo que le dice a la regla del gemelo que esta fila cede ante la real.
        id_fabricado: true,
        // Primera vez que este valor del `check` de `013:113-115` se escribe. Estuvo declarado desde
        // el primer día sin un solo escritor.
        origen: 'aviso',
      },
    ],
    { fijarPiso: false },
  );

  return { tipo: 'listo', evento, territorio, mensaje: true };
}

/**
 * Un aviso de oportunidad: la etapa del Pipeline Maestro (`oportunidad.etapa`) o su Salida (`oportunidad.salida`).
 *
 * Lee lo que dice el aviso (la constante de la URL gana si es una clave válida; si no, el cuerpo), lo traduce al
 * idioma común y lo registra con `registrarCambioDelCrm`, el único escritor. Lo que se traduce se registra aunque lo
 * otro no: un `&etapa=` bueno con un `&salida=` mal escrito deja la etapa y anota la Salida como sin mapear.
 *
 * El aviso es la hora del cambio (`recibido_el` de su fila, la primera vez que llegó) y la base del id del hecho
 * (`aviso:<id de la fila>`): una reentrega cae en la misma fila y no duplica ningún evento.
 */
async function registrarLaOportunidad(
  cliente: AmbitoDeUnCliente,
  evento: 'oportunidad.etapa' | 'oportunidad.salida',
  cuerpo: Record<string, unknown>,
  contactoId: string,
  territorio: 'closer' | 'setter' | null,
  aviso: AvisoGuardado,
): Promise<Interpretado> {
  const dice = loQueDiceLaOportunidad(aviso.parametros, cuerpo);
  // Del cuerpo, la coincidencia directa sólo vale para el Pipeline Maestro; la constante de la URL la ponen sus ramas.
  const delMaestro = esDelPipelineMaestro(dice.pipeline);
  const sinMapear: { que: 'etapa' | 'salida'; valor: string }[] = [];

  let etapa: string | undefined;
  if (dice.etapa !== null) {
    const t = await traducirConMotivo(cliente, {
      tipo: 'etapa_del_pipeline',
      campo: dice.etapa.deLaUrl ? '' : (dice.pipeline ?? ''),
      valor: dice.etapa.valor,
      catalogo: 'etapas',
      directo: dice.etapa.deLaUrl || delMaestro,
    });
    if (t.tipo === 'traducido') etapa = t.clave;
    else if (t.tipo === 'sin_mapear') sinMapear.push({ que: 'etapa', valor: dice.etapa.valor });
  }

  let salida: string | null | undefined;
  if (dice.salida !== null) {
    if (dice.salida.valor === null) {
      salida = null;
    } else {
      const t = await traducirConMotivo(cliente, {
        tipo: 'salida_de_oportunidad',
        campo: '',
        valor: dice.salida.valor,
        catalogo: 'salidas',
        directo: dice.salida.deLaUrl || delMaestro,
      });
      if (t.tipo === 'traducido') salida = t.clave;
      else if (t.tipo === 'sin_mapear') sinMapear.push({ que: 'salida', valor: dice.salida.valor });
    }
  }

  let historia: ResultadoDelCambio | undefined;
  if (etapa !== undefined || salida !== undefined) {
    historia = await registrarCambioDelCrm(cliente, {
      contactoId,
      ...(etapa !== undefined ? { etapa } : {}),
      ...(salida !== undefined ? { salida } : {}),
      oportunidadId: dice.oportunidadId,
      pipelineId: dice.pipelineId,
      ocurrioEl: aviso.recibidoEl,
      idExterno: `aviso:${aviso.id}`,
      via: 'aviso',
      origen: {
        ...(dice.etapa !== null ? { etapa: dice.etapa.valor } : {}),
        ...(dice.salida !== null && dice.salida.valor !== null ? { salida: dice.salida.valor } : {}),
      },
    });
  }

  // Lo que el evento promete y no vino por ningún lado es lo primero que hay que mirar: la URL de la rama.
  const principal = evento === 'oportunidad.etapa' ? 'etapa' : 'salida';
  if (dice[principal] === null) return { tipo: 'sin_dato', que: principal };
  const primero = sinMapear.find((s) => s.que === principal) ?? sinMapear[0];
  if (primero) return { tipo: 'sin_mapear', que: primero.que, valor: primero.valor };
  return { tipo: 'listo', evento, territorio, mensaje: false, ...(historia ? { historia } : {}) };
}
