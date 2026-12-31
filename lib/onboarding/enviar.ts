// El onboarding del comprador de una empresa, de punta a punta (tanda F del nivel 2, 2026-12-17; desde la tanda G,
// 2026-12-18, el Welcome con sesión de `app.ariaia.com/welcome`).
//
//   · `abrirElOnboarding`: lo que la página necesita para mostrarse (el nombre del lead, el borrador, el prerrelleno de
//     la ficha 1 con los pasos ya confirmados, y si ya lo envió y queda en solo lectura).
//   · `guardarElBorrador`: las respuestas a medias y los pasos confirmados, para retomarlos.
//   · `enviarElOnboarding`: valida TODOS los pasos, guarda las respuestas y la ficha de cliente 2 en la base, escribe los
//     campos del contacto en la subcuenta de esa empresa y SUMA `research-iniciar`. Después queda en solo lectura.
//   · `reabrirElOnboarding`: «Reabrir» del panel: vuelve a editable un Welcome enviado, sin volver a disparar el Research.
//
// ── DE QUIÉN ES: EL DESTINO ──────────────────────────────────────────────────
//
// Todas reciben el DESTINO (la empresa, la cuenta vendedora y el lead). Desde la tanda G no sale de un token: lo saca la
// ruta del vínculo de la sesión (`lib/welcome/vinculo.ts`, `identidad.compradores`), nunca de algo que mande el
// navegador. Acá se vuelve a mirar que la empresa y la cuenta sigan activas (`vigente`).
//
// Desde el 2026-12-26 también es el de los compradores de ARIA (152), sin welcome.ariaia.com ni n8n: el mismo camino, con
// la cuenta de ARIA como vendedora.
//
// ── EL ORDEN DE ENVIAR, Y POR QUÉ ────────────────────────────────────────────
//
// La etiqueta dispara al Research en GHL, y el Research lee la ficha con `leer_ficha_de_cliente_2`, que la busca en
// `negocio.onboardings`. Por eso primero se guarda en la base y recién después se escribe en GHL: al revés, el Research
// podría arrancar sin la ficha (le pasó a ARIA con el n8n, que ponía la etiqueta antes de escribir el html).
//
// ── LO QUE FRENA EL ABUSO ────────────────────────────────────────────────────
//
//   · sólo empresas y cuentas ACTIVAS: la misma condición que el MCP;
//   · un envío por contacto por `ESPERA_ENTRE_ENVIOS_S`: la toma es atómica (el upsert sólo pisa si el anterior es viejo),
//     así que un bucle de POST no se convierte en un bucle de llamadas a GHL con la credencial de la empresa;
//   · la etiqueta se pone UNA vez: un reenvío (después de «Reabrir») corrige las respuestas y los campos, pero no vuelve a
//     disparar el Research.
//
// ── LA SOLO LECTURA Y «REABRIR» (tanda G) ────────────────────────────────────
//
// Enviado, el Welcome queda en solo lectura: ni el borrador ni un reenvío lo cambian (la condición va dentro del upsert,
// atómica). «Reabrir» anota `reabierto_el` en `en_ghl` —sin migración: es lo que el panel ya lee de cada envío— y deja
// la ficha 2 y `enviado_el` como estaban, así que el Research y el Estratega siguen leyendo la ficha mientras el
// comprador corrige. El próximo envío borra la marca y vuelve a solo lectura.
//
// Mientras está reabierto, el borrador del comprador NO pisa lo enviado: va aparte, en `en_ghl.borrador_reabierto`, y
// `respuestas` sigue siendo lo que envió (lo mismo que dicen la ficha 2 y lo escrito en GHL). Así, si el comprador
// corrige a medias y nunca reenvía, nada queda a medias, y «Reintentar» sigue sirviendo: escribe en GHL lo ENVIADO,
// nunca el borrador. El reenvío borra las dos marcas.
//
// ── LAS PREGUNTAS QUE LA EMPRESA AJUSTÓ (149) ────────────────────────────────
//
// `vigente` trae los ajustes de la empresa (`preguntasDeLaEmpresa.ts`): la página recibe los pasos ya armados, y guardar y
// enviar no aceptan ni exigen una oculta. Si el comprador ya había ENVIADO una respuesta y la empresa oculta esa pregunta
// después, el reenvío la conserva: nadie le pidió borrarla.
//
// ── LOS DOS DOMINIOS (ADR-0209) ──────────────────────────────────────────────
//
// De identidad sólo se LEE (que la empresa y la cuenta sigan activas, y su acceso a GHL). La escritura de la base es una
// sola, en negocio, antes de GHL. Si GHL falla después, las respuestas y la ficha ya quedaron: el resultado se anota en
// `en_ghl`, y «Reintentar» del panel lo vuelve a intentar. No hay nada a medias que deshacer.

import { sql } from 'kysely';
import { conIdentidad } from '../datos/capa.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { resolverAccesoAGhl } from '../credenciales/resolver.ts';
import { escribirCamposDelContacto, ponerEtiquetas, quitarEtiquetas } from '../ghl/cliente.ts';
import { ambitoDeUnCliente } from '../negocio/ambitoDelCliente.ts';
import { minutosDe } from '../panelMcp/embudo.ts';
import type { Paso } from './formulario.ts';
import { pasosDe, plantillaDe, plantillaGuardada, type Plantilla } from './plantillas.ts';
import { leerAjustes, ocultasDe, pasosDeLaEmpresa, type AjustesDelWelcome } from './preguntasDeLaEmpresa.ts';
import { leerPrerrelleno } from './prerellenoDelLead.ts';
import { fichaDeCliente2PorReglas } from './fichaDeCliente2.ts';
import { camposParaGhl, limpiar, validar, type CampoDeLaCuenta, type Respuestas } from './respuestas.ts';
import type { DestinoDelOnboarding } from './token.ts';

/** La etiqueta que dispara al Research en GHL. */
export const ETIQUETA_DEL_RESEARCH = 'research-iniciar';

/** Cuánto tiene que pasar entre dos envíos del mismo onboarding. */
export const ESPERA_ENTRE_ENVIOS_S = 60;

/** El tope de las respuestas guardadas, en bytes. El `check` de la 142 es 200000 sobre `jsonb::text`, que suma un
 *  espacio después de cada `:` y `,`: este tope deja ese margen. */
export const TOPE_DE_LAS_RESPUESTAS = 190_000;

/** Dónde guarda el borrador los pasos que el comprador ya confirmó. No es una pregunta: `limpiar()` lo descarta, así
 *  que nunca llega a lo enviado, a la ficha ni a GHL. */
export const CLAVE_DE_LOS_CONFIRMADOS = '_confirmados';

/** La marca de «Reabrir», dentro de `en_ghl`. */
const REABIERTO = 'reabierto_el';

/** El borrador del comprador mientras está reabierto, dentro de `en_ghl`: aparte de lo enviado, que no se pisa. */
export const BORRADOR_REABIERTO = 'borrador_reabierto';

export interface OnboardingAbierto {
  nombreDelLead: string | null;
  /** Los pasos con las preguntas de esta empresa: sin las que ocultó y con sus palabras. */
  pasos: Paso[];
  /** El borrador (o lo enviado): lo del comprador. Manda sobre el prerrelleno. */
  respuestas: Respuestas;
  /** Lo de la ficha 1 y del contacto que el borrador todavía no tiene, en los pasos sin confirmar. Vacío si ya se envió
   *  alguna vez: lo que está ahí ya lo respondió el comprador. */
  prerelleno: Respuestas;
  /** Las claves de `prerelleno` que el Brief dedujo: la página las marca aparte. */
  deducidas: string[];
  /** Los pasos (su índice en la plantilla) cuyo prerrelleno el comprador ya confirmó. */
  confirmados: number[];
  /** Se envió alguna vez. */
  enviado: boolean;
  /** Enviado y no reabierto: la página lo muestra sin poder editarlo, y guardar o enviar se rechaza. */
  soloLectura: boolean;
  /** El calendario de la llamada de inicio de quien le vendió (156), para mostrarlo al terminar. `null` si no cargó uno, o si
   *  ya agendó. */
  agenda: string | null;
  agendado: boolean;
}

/** La misma condición que el MCP: empresa activa y cuenta activa. También la usa `lib/welcome`, que con `esPrincipal`
 *  decide qué nace: una cuenta de nivel 3, o la empresa de quien le compró a ARIA.
 *  `empresa` es el nombre de la empresa que le vendió: la marca de la ficha de cliente 2. `plantilla`, la que le toca a un
 *  Welcome nuevo suyo; `ajustesDe`, lo que la empresa cambió, leído contra la plantilla de cada fila. */
export async function vigente(
  d: DestinoDelOnboarding,
): Promise<{ d: DestinoDelOnboarding; esPorOmision: boolean; esPrincipal: boolean; empresa: string; plantilla: Plantilla; ajustesDe: (p: Plantilla) => AjustesDelWelcome; calendario: string | null } | null> {
  const fila = await conIdentidad((db) =>
    db
      .selectFrom('cuentas as cu')
      .innerJoin('organizaciones as o', 'o.id', 'cu.org_id')
      .select(['cu.es_por_omision', 'cu.calendario_del_welcome', 'o.nombre', 'o.es_principal', 'o.preguntas_del_welcome'])
      .where('cu.id', '=', d.cuentaId)
      .where('cu.org_id', '=', d.orgId)
      .where('cu.estado', '=', 'activa')
      .where('o.activa', '=', true)
      // Sólo la cuenta de la EMPRESA le da un Welcome a sus compradores. La de un cliente (nivel 3) es la final: activarlo
      // crearía personas y cuentas debajo de ella (decisión del usuario del 2026-12-23).
      .where('cu.es_por_omision', '=', true)
      .executeTakeFirst(),
  );
  return fila ? { d, esPorOmision: fila.es_por_omision, esPrincipal: fila.es_principal, empresa: fila.nombre, plantilla: plantillaDe(fila.es_principal), ajustesDe: (p) => leerAjustes(fila.preguntas_del_welcome, p), calendario: fila.calendario_del_welcome } : null;
}

function estaReabierto(enGhl: unknown): boolean {
  return Boolean(enGhl && typeof enGhl === 'object' && (enGhl as Record<string, unknown>)[REABIERTO]);
}

/** El borrador de la reapertura, si el comprador ya guardó alguno. */
function borradorReabierto(enGhl: unknown): Record<string, unknown> | undefined {
  if (!enGhl || typeof enGhl !== 'object') return undefined;
  const b = (enGhl as Record<string, unknown>)[BORRADOR_REABIERTO];
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : undefined;
}

/** Los pasos confirmados como los guarda el borrador: índices válidos, sin repetir, en orden. */
export function pasosConfirmados(crudos: unknown, plantilla: Plantilla): number[] {
  if (!Array.isArray(crudos)) return [];
  const validos = crudos.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < pasosDe(plantilla).length);
  return [...new Set(validos)].sort((a, b) => a - b);
}

/** El paso de una clave (su índice en la plantilla), o `undefined`. */
function pasoDeLaClave(clave: string, plantilla: Plantilla): number | undefined {
  const i = pasosDe(plantilla).findIndex((p) => p.preguntas.some((q) => q.clave === clave));
  return i >= 0 ? i : undefined;
}

/** Lo que el lead respondió, el borrador separado de sus pasos confirmados. */
function delBorrador(guardadas: unknown, plantilla: Plantilla): { respuestas: Respuestas; confirmados: number[] } {
  const g = guardadas && typeof guardadas === 'object' && !Array.isArray(guardadas) ? (guardadas as Record<string, unknown>) : {};
  const { [CLAVE_DE_LOS_CONFIRMADOS]: crudos, ...resto } = g;
  return { respuestas: resto as Respuestas, confirmados: pasosConfirmados(crudos, plantilla) };
}

/** Con qué plantilla va este Welcome: la de su fila, o la que le toca si todavía no empezó. Dentro del ámbito de la cuenta. */
async function plantillaDelWelcome(contactoId: string, siNo: Plantilla): Promise<Plantilla> {
  const f = await datos().selectFrom('onboardings').select('plantilla').where('contacto_id', '=', contactoId).executeTakeFirst();
  return plantillaGuardada(f?.plantilla, siNo);
}

/** Lo que la página necesita, o `null` si la empresa o la cuenta ya no están activas, o el lead ya no existe. */
export async function abrirElOnboarding(destino: DestinoDelOnboarding): Promise<OnboardingAbierto | null> {
  const v = await vigente(destino);
  if (!v) return null;
  const { d } = v;
  return conOrganizacion(ambitoDeUnCliente(d.orgId, d.cuentaId), async () => {
    const lead = await datos()
      .selectFrom('contactos')
      .select(['nombre'])
      .where('id', '=', d.contactoId)
      .executeTakeFirst();
    if (!lead) return null;
    const fila = await datos()
      .selectFrom('onboardings')
      .select(['respuestas', 'enviado_el', 'en_ghl', 'agendado_el', 'plantilla'])
      .where('contacto_id', '=', d.contactoId)
      .executeTakeFirst();
    const plantilla = plantillaGuardada(fila?.plantilla, v.plantilla);
    const ajustes = v.ajustesDe(plantilla);
    const ocultas = ocultasDe(ajustes);
    const enviado = Boolean(fila?.enviado_el);
    const reabierto = enviado && estaReabierto(fila?.en_ghl);
    const soloLectura = enviado && !reabierto;
    // Reabierto, lo que el comprador ve es su borrador de la reapertura si ya guardó uno; si no, lo que envió.
    const { respuestas, confirmados } = delBorrador((reabierto ? borradorReabierto(fila?.en_ghl) : undefined) ?? fila?.respuestas, plantilla);
    // Lo que ya se sabe del lead se ofrece de entrada, marcado para confirmar: no se le vuelve a preguntar. El borrador
    // manda (lo que el comprador ya escribió no se pisa), y un paso confirmado no se vuelve a ofrecer (si borró un dato
    // prerrellenado, fue a propósito). Si ya lo envió alguna vez, nada: lo enviado es lo suyo.
    // Una oculta no se ofrece ni se devuelve, salvo en la solo lectura, que muestra todo lo que envió.
    if (!soloLectura) for (const clave of ocultas) delete respuestas[clave];
    const prerelleno: Respuestas = {};
    let deducidas: string[] = [];
    if (!enviado) {
      const todo = await leerPrerrelleno(datos(), d, plantilla);
      for (const [clave, valor] of Object.entries(todo.respuestas)) {
        const paso = pasoDeLaClave(clave, plantilla);
        if (paso === undefined || ocultas.includes(clave) || confirmados.includes(paso) || respuestas[clave] !== undefined) continue;
        prerelleno[clave] = valor;
      }
      deducidas = todo.deducidas.filter((c) => prerelleno[c] !== undefined);
    }
    return {
      nombreDelLead: lead.nombre,
      pasos: pasosDeLaEmpresa(ajustes, soloLectura ? respuestas : {}, plantilla),
      respuestas,
      prerelleno,
      deducidas,
      confirmados,
      enviado,
      soloLectura,
      agenda: fila?.agendado_el ? null : v.calendario,
      agendado: Boolean(fila?.agendado_el),
    };
  });
}

function bytes(r: unknown): number {
  return Buffer.byteLength(JSON.stringify(r), 'utf8');
}

export type ResultadoDelBorrador = 'guardado' | 'no_existe' | 'solo_lectura';

/** Guarda el borrador y los pasos confirmados. */
export async function guardarElBorrador(destino: DestinoDelOnboarding, crudas: unknown, confirmadosCrudos?: unknown): Promise<ResultadoDelBorrador> {
  const v = await vigente(destino);
  if (!v) return 'no_existe';
  const { d } = v;
  return conOrganizacion(ambitoDeUnCliente(d.orgId, d.cuentaId), async () => {
    const lead = await datos().selectFrom('contactos').select('id').where('id', '=', d.contactoId).executeTakeFirst();
    if (!lead) return 'no_existe';
    const antes = await datos().selectFrom('onboardings').select(['enviado_el', 'en_ghl', 'plantilla']).where('contacto_id', '=', d.contactoId).executeTakeFirst();
    const plantilla = plantillaGuardada(antes?.plantilla, v.plantilla);
    const respuestas = limpiar(crudas, ocultasDe(v.ajustesDe(plantilla)), plantilla);
    const confirmados = pasosConfirmados(confirmadosCrudos, plantilla);
    if (antes?.enviado_el && !estaReabierto(antes.en_ghl)) return 'solo_lectura';
    // Los pasos confirmados sólo antes del primer envío: después ya no hay prerrelleno.
    const guardadas: Record<string, unknown> = antes?.enviado_el || confirmados.length === 0 ? respuestas : { ...respuestas, [CLAVE_DE_LOS_CONFIRMADOS]: confirmados };
    if (bytes(guardadas) > TOPE_DE_LAS_RESPUESTAS) return 'guardado'; // demasiado largo: no se guarda, y el envío lo dirá.
    const ahora = new Date();
    if (antes?.enviado_el) {
      // Reabierto: el borrador va APARTE, en `en_ghl`, y lo enviado no se toca (ver el encabezado). La condición va en el
      // `where`, atómica: si el comprador acaba de reenviar (la marca ya no está), no se escribe nada.
      const fila = await datos()
        .updateTable('onboardings')
        .set({
          en_ghl: sql`onboardings.en_ghl || jsonb_build_object(${BORRADOR_REABIERTO}::text, ${JSON.stringify(guardadas)}::jsonb)`,
          borrador_el: ahora,
          actualizado_el: ahora,
        } as never)
        .where('contacto_id', '=', d.contactoId)
        .where('enviado_el', 'is not', null)
        .where(sql<boolean>`((onboardings.en_ghl ->> 'reabierto_el') is not null)`)
        .returning('contacto_id')
        .executeTakeFirst();
      return fila ? 'guardado' : 'solo_lectura';
    }
    await datos()
      .insertInto('onboardings')
      .values({
        // La organización la pone el inyector; la cuenta no tiene valor por omisión y va explícita.
        cuenta_id: d.cuentaId,
        contacto_id: d.contactoId,
        plantilla,
        respuestas: JSON.stringify(guardadas),
        borrador_el: ahora,
      } as never)
      .onConflict((oc) =>
        // Un borrador no pisa un envío, NUNCA (reabierto, el borrador va aparte: arriba). La condición va acá y no sólo
        // arriba: es atómica con la escritura (un envío que llega entre la lectura y esto no se pisa).
        oc.columns(['org_id', 'cuenta_id', 'contacto_id']).doUpdateSet({
          respuestas: sql`case when onboardings.enviado_el is null then excluded.respuestas else onboardings.respuestas end`,
          borrador_el: sql`case when onboardings.enviado_el is null then excluded.borrador_el else onboardings.borrador_el end`,
          actualizado_el: ahora,
        } as never),
      )
      .execute();
    return 'guardado';
  });
}

export type ResultadoDelEnvio =
  | { tipo: 'no_existe' }
  | { tipo: 'invalido'; errores: Record<string, string> }
  | { tipo: 'muy_seguido' }
  | { tipo: 'solo_lectura' }
  | { tipo: 'enviado'; ghl: 'escrito' | 'sin_acceso' | 'fallo'; sinCampo: string[] };

/** Lo que habla con GHL, inyectable para probar sin red. */
export interface EscritoresDeGhl {
  escribir: typeof escribirCamposDelContacto;
  etiquetar: typeof ponerEtiquetas;
}

/**
 * La etiqueta se quita antes de ponerla: GoHighLevel sólo avisa cuando se AGREGA. Pudo quedar puesta de otra versión del Research
 * pedida antes de que el cliente llenara su Welcome (160), y entonces su Research no arrancaría nunca y sin aviso.
 *
 * Si no se pudo quitar, se pone IGUAL: casi nunca estaba puesta, y dejar de ponerla frenaría a un cliente que hoy arranca.
 */
const etiquetarDeNuevo: typeof ponerEtiquetas = async (...a) => {
  if ((await quitarEtiquetas(...a)).tipo === 'fallo') await quitarEtiquetas(...a);
  return ponerEtiquetas(...a);
};
const LOS_DE_GHL: EscritoresDeGhl = { escribir: escribirCamposDelContacto, etiquetar: etiquetarDeNuevo };

interface EnGhl {
  resultado?: string;
  etiqueta?: 'puesta' | 'ya_estaba' | 'fallo';
  /** Cuándo se puso de verdad: un reenvío cambia `enviado_el` y no dispara nada (lo mira `lib/mcp/pedidos.ts`). */
  etiqueta_el?: string;
  /** Un reenvío que no quedó escrito: su reintento tiene que vaciar en GHL lo que el comprador borró. */
  vaciar_pendiente?: boolean;
  /** «Reabrir» del panel: el Welcome vuelve a editable hasta el próximo envío. */
  reabierto_el?: string;
  /** El borrador del comprador mientras está reabierto (lo enviado sigue en `respuestas`). */
  borrador_reabierto?: Record<string, unknown>;
}

export async function enviarElOnboarding(
  destino: DestinoDelOnboarding,
  crudas: unknown,
  ghl: EscritoresDeGhl = LOS_DE_GHL,
  ahora: Date = new Date(),
): Promise<ResultadoDelEnvio> {
  const v = await vigente(destino);
  if (!v) return { tipo: 'no_existe' };
  const { d, esPorOmision, empresa: empresaVendedora } = v;
  const ambito = ambitoDeUnCliente(d.orgId, d.cuentaId);
  const plantilla = await conOrganizacion(ambito, () => plantillaDelWelcome(d.contactoId, v.plantilla));
  const ocultas = ocultasDe(v.ajustesDe(plantilla));
  const respondidas = limpiar(crudas, ocultas, plantilla);
  const errores = validar(respondidas, crudas, ocultas, plantilla);
  if (bytes(respondidas) > TOPE_DE_LAS_RESPUESTAS) errores._formulario = 'Tus respuestas son demasiado largas: acórtalas un poco.';
  if (Object.keys(errores).length > 0) return { tipo: 'invalido', errores };

  // 1 · La base primero: las respuestas y la ficha de cliente 2. La toma es atómica: si el envío anterior fue hace menos
  //     de `ESPERA_ENTRE_ENVIOS_S`, o ya se envió y nadie lo reabrió, el upsert no pisa nada y no se devuelve fila.
  //     La ficha 2 sale por reglas (G4, sin IA), con la marca de la empresa que le vendió, no la de ARIA.
  const limite = new Date(ahora.getTime() - ESPERA_ENTRE_ENVIOS_S * 1000);
  const tomado = await conOrganizacion(ambito, async () => {
    const lead = await datos().selectFrom('contactos').select(['id', 'ghl_contact_id']).where('id', '=', d.contactoId).executeTakeFirst();
    if (!lead) return 'no_existe' as const;
    const antes = await datos().selectFrom('onboardings').select(['respuestas', 'enviado_el', 'en_ghl']).where('contacto_id', '=', d.contactoId).executeTakeFirst();
    if (antes?.enviado_el && !estaReabierto(antes.en_ghl)) return 'solo_lectura' as const;
    // Lo que ya había enviado en una pregunta que la empresa ocultó después se conserva.
    const enviadas = antes?.enviado_el ? limpiar(antes.respuestas, [], plantilla) : {};
    const conservadas = Object.fromEntries(ocultas.filter((c) => enviadas[c] !== undefined).map((c) => [c, enviadas[c]!]));
    const respuestas = limpiar({ ...conservadas, ...respondidas }, [], plantilla);
    const ficha = fichaDeCliente2PorReglas({ respuestas, empresaVendedora, fecha: ahora, ocultas, plantilla });
    const fila = await datos()
      .insertInto('onboardings')
      .values({
        cuenta_id: d.cuentaId,
        contacto_id: d.contactoId,
        plantilla,
        respuestas: JSON.stringify(respuestas),
        ficha_html: ficha,
        enviado_el: ahora,
        en_ghl_el: ahora,
      } as never)
      .onConflict((oc) =>
        oc
          .columns(['org_id', 'cuenta_id', 'contacto_id'])
          .doUpdateSet({
            respuestas: JSON.stringify(respuestas),
            ficha_html: ficha,
            enviado_el: ahora,
            en_ghl_el: ahora,
            // Enviado otra vez: vuelve a solo lectura, y el borrador de la reapertura ya es lo enviado.
            en_ghl: sql`onboardings.en_ghl - 'reabierto_el' - 'borrador_reabierto'`,
            actualizado_el: ahora,
          } as never)
          // Cada condición entre paréntesis: Kysely no los pone alrededor de un `sql` crudo, y sin ellos un `or` se
          // comería la otra condición.
          .where(sql<boolean>`(onboardings.en_ghl_el is null or onboardings.en_ghl_el < ${limite})`)
          .where(sql<boolean>`(onboardings.enviado_el is null or (onboardings.en_ghl ->> 'reabierto_el') is not null)`),
      )
      .returning('contacto_id')
      .executeTakeFirst();
    if (!fila) return 'muy_seguido' as const;
    return { respuestas, ghlContactId: lead.ghl_contact_id, reenvio: Boolean(antes?.enviado_el), antes: (antes?.en_ghl ?? null) as EnGhl | null };
  });
  if (tomado === 'no_existe') return { tipo: 'no_existe' };
  if (tomado === 'solo_lectura') return { tipo: 'solo_lectura' };
  if (tomado === 'muy_seguido') return { tipo: 'muy_seguido' };
  const { respuestas, ghlContactId, reenvio, antes } = tomado;

  const r = await pasoEnGhl({ d, esPorOmision, respuestas, plantilla, ocultas, ghlContactId, vaciar: reenvio, antes, ghl, ahora });
  return { tipo: 'enviado', ghl: r.resultado, sinCampo: r.sinCampo };
}

export type ResultadoDeReabrir = 'reabierto' | 'nada_que_reabrir';

/**
 * «Reabrir» del panel (tanda G): un Welcome ENVIADO vuelve a editable hasta el próximo envío. No toca la ficha 2 ni
 * `enviado_el` (el Research y el Estratega la siguen leyendo), ni la etiqueta: el reenvío no vuelve a disparar el
 * Research (`pasoEnGhl` mira `etiqueta: 'puesta'`). Se llama DENTRO del ámbito de la sesión que lo pide, que ya decidió
 * que ese onboarding es de una cuenta que ve. Uno ya reabierto, o sin enviar, no cambia. No toca
 * `agendado_el` (156): corregir una respuesta no es volver a agendar.
 */
export async function reabrirElOnboarding(contactoId: string, ahora: Date = new Date()): Promise<ResultadoDeReabrir> {
  const fila = await datos()
    .updateTable('onboardings')
    .set({
      en_ghl: sql`onboardings.en_ghl || jsonb_build_object('reabierto_el', ${ahora.toISOString()}::text)`,
      actualizado_el: ahora,
    } as never)
    .where('contacto_id', '=', contactoId)
    .where('enviado_el', 'is not', null)
    .where(sql<boolean>`((onboardings.en_ghl ->> 'reabierto_el') is null)`)
    .returning('contacto_id')
    .executeTakeFirst();
  return fila ? 'reabierto' : 'nada_que_reabrir';
}

interface PasoEnGhl {
  d: DestinoDelOnboarding;
  esPorOmision: boolean;
  respuestas: Respuestas;
  plantilla: Plantilla;
  /** Las que la empresa ocultó: sus campos en GHL no se vacían. */
  ocultas: readonly string[];
  ghlContactId: string | null;
  /** Un reenvío: lo que ya no tiene respuesta se vacía en GHL. */
  vaciar: boolean;
  /** Lo que pasó con GHL antes (para no volver a poner la etiqueta). */
  antes: EnGhl | null;
  ghl: EscritoresDeGhl;
  ahora: Date;
}

/** Escribe los campos y suma la etiqueta en la subcuenta, y anota el resultado en `en_ghl`. Lo usan enviar y reintentar. */
async function pasoEnGhl(p: PasoEnGhl): Promise<{ resultado: 'escrito' | 'sin_acceso' | 'fallo'; sinCampo: string[] }> {
  const { d, esPorOmision, respuestas, plantilla, ocultas, ghlContactId, vaciar: reenvio, antes, ghl, ahora } = p;
  const ambito = ambitoDeUnCliente(d.orgId, d.cuentaId);
  // 2 · Lo que hace falta para GHL: los campos de la cuenta (por fieldKey; si hay dos con la misma clave —uno borrado en
  //     GHL y vuelto a crear—, el visto más recientemente) y el acceso.
  const campos = await conOrganizacion(ambito, async () => {
    const filas = await datos()
      .selectFrom('campos_del_crm')
      .select(['campo_id', 'clave', 'tipo'])
      .where('cuenta_id', '=', d.cuentaId)
      .orderBy('visto_el', 'desc')
      .execute();
    const mapa = new Map<string, CampoDeLaCuenta>();
    for (const f of filas) {
      const clave = (f.clave ?? '').replace(/^contact\./, '');
      if (clave && !mapa.has(clave)) mapa.set(clave, { campoId: f.campo_id, tipo: f.tipo ?? 'TEXT' });
    }
    return mapa;
  });
  const acceso = await conIdentidad((db) => resolverAccesoAGhl(db, d.orgId, { id: d.cuentaId, esPorOmision }));

  let resultado: 'escrito' | 'sin_acceso' | 'fallo' = 'sin_acceso';
  let sinCampo: string[] = [];
  let detalle: Record<string, unknown> = {};
  if (acceso.tipo === 'listo' && ghlContactId) {
    const armado = camposParaGhl(respuestas, campos, { locationId: acceso.locationId, orgId: d.orgId, ahora }, reenvio, ocultas, plantilla);
    sinCampo = armado.sinCampo;
    // 3 · Los campos, y DESPUÉS la etiqueta: la etiqueta dispara al Research, que ya encuentra la ficha en la base.
    //     La etiqueta va aunque los campos fallen: el Research lee la ficha de la base, no los campos de GHL, y un campo
    //     rechazado no tiene que dejar al cliente sin su Research (decisión del nivel 2: ningún agente se detiene).
    //     Va UNA vez: si un envío anterior ya la puso, un reenvío no vuelve a disparar el Research.
    const escrito = await ghl.escribir({ token: acceso.token }, ghlContactId, armado.campos);
    let etiqueta: 'puesta' | 'ya_estaba' | 'fallo' = 'ya_estaba';
    let etiquetaFallo: unknown = null;
    if (antes?.etiqueta !== 'puesta') {
      let r = await ghl.etiquetar({ token: acceso.token }, ghlContactId, [ETIQUETA_DEL_RESEARCH]);
      // Un reintento: un corte o un 429 pasajero no tiene que dejar al cliente sin su Research.
      if (r.tipo === 'fallo') r = await ghl.etiquetar({ token: acceso.token }, ghlContactId, [ETIQUETA_DEL_RESEARCH]);
      etiqueta = r.tipo === 'datos' ? 'puesta' : 'fallo';
      etiquetaFallo = r.tipo === 'fallo' ? r.fallo : null;
    }
    resultado = escrito.tipo === 'datos' && etiqueta !== 'fallo' ? 'escrito' : 'fallo';
    detalle = {
      campos: armado.campos.length,
      sin_campo: sinCampo,
      campos_fallo: escrito.tipo === 'fallo' ? escrito.fallo : null,
      // `puesta` se conserva entre envíos: es lo que dice que el Research ya se disparó.
      etiqueta: etiqueta === 'ya_estaba' ? 'puesta' : etiqueta,
      etiqueta_fallo: etiquetaFallo,
      ...(etiqueta === 'puesta' ? { etiqueta_el: ahora.toISOString() } : antes?.etiqueta_el ? { etiqueta_el: antes.etiqueta_el } : {}),
    };
  } else {
    detalle = {
      motivo: acceso.tipo !== 'listo' ? acceso.que : 'sin_contacto_en_ghl',
      ...(antes?.etiqueta === 'puesta' ? { etiqueta: 'puesta', ...(antes.etiqueta_el ? { etiqueta_el: antes.etiqueta_el } : {}) } : {}),
    };
  }

  // 4 · Lo que pasó con GHL, para el panel. Si está reabierto, la marca y el borrador del comprador se conservan.
  const nuevo = JSON.stringify({ resultado, ...detalle, ...(reenvio && resultado !== 'escrito' ? { vaciar_pendiente: true } : {}) });
  await conOrganizacion(ambito, () =>
    datos()
      .updateTable('onboardings')
      .set({
        en_ghl: sql`${nuevo}::jsonb
          || case when (onboardings.en_ghl ->> 'reabierto_el') is not null then jsonb_build_object('reabierto_el', onboardings.en_ghl -> 'reabierto_el') else '{}'::jsonb end
          || case when (onboardings.en_ghl ->> 'reabierto_el') is not null and (onboardings.en_ghl -> 'borrador_reabierto') is not null
                  then jsonb_build_object('borrador_reabierto', onboardings.en_ghl -> 'borrador_reabierto') else '{}'::jsonb end`,
        en_ghl_el: ahora,
      } as never)
      .where('contacto_id', '=', d.contactoId)
      .execute(),
  );
  return { resultado, sinCampo };
}

export type ResultadoDelReintento =
  | { tipo: 'no_existe' }
  | { tipo: 'nada_que_reintentar' }
  | { tipo: 'reintentado'; ghl: 'escrito' | 'sin_acceso' | 'fallo' };

/**
 * «Reintentar» del panel (tanda F4): vuelve a escribir en GHL un onboarding ENVIADO cuyo resultado no fue `escrito` (GHL
 * falló, o la cuenta no tenía acceso cuando el comprador lo envió). Usa las respuestas guardadas, no pide nada al
 * comprador, y la etiqueta sigue yendo una sola vez. La toma es la misma del envío: si hubo uno hace menos de
 * `ESPERA_ENTRE_ENVIOS_S`, no hace nada (un doble clic no son dos escrituras). Uno REABIERTO también se reintenta: su
 * `respuestas` sigue siendo lo que envió (el borrador de la reapertura va aparte), y la marca se conserva.
 */
export async function reintentarElOnboarding(
  orgId: string,
  cuentaId: string,
  contactoId: string,
  ghl: EscritoresDeGhl = LOS_DE_GHL,
  ahora: Date = new Date(),
): Promise<ResultadoDelReintento> {
  const v = await vigente({ orgId, cuentaId, contactoId });
  if (!v) return { tipo: 'no_existe' };
  const { d, esPorOmision } = v;
  const limite = new Date(ahora.getTime() - ESPERA_ENTRE_ENVIOS_S * 1000);
  const tomado = await conOrganizacion(ambitoDeUnCliente(orgId, cuentaId), async () => {
    const fila = await datos()
      .updateTable('onboardings')
      .set({ en_ghl_el: ahora } as never)
      .where('contacto_id', '=', contactoId)
      .where('enviado_el', 'is not', null)
      .where(sql<boolean>`coalesce(onboardings.en_ghl->>'resultado', '') <> 'escrito'`)
      // Entre paréntesis: Kysely no los pone alrededor de un `sql` crudo, y sin ellos el `or` se comería el resto de las
      // condiciones (la del contacto incluida) y la toma alcanzaría a todos los onboardings de la cuenta.
      .where(sql<boolean>`(onboardings.en_ghl_el is null or onboardings.en_ghl_el < ${limite})`)
      .returning(['respuestas', 'en_ghl', 'plantilla'])
      .executeTakeFirst();
    if (!fila) return null;
    // Mientras GoHighLevel fallaba, alguien pudo poner la etiqueta a mano. Con su Research ya hecho desde este envío, ponerla otra
    // vez lo reharía, y a la Estrategia con él: sólo se escriben los campos.
    const yaCorrio = await sql<{ el: Date }>`
      select c.abierta_el as el from negocio.corridas_de_agente c
        join negocio.onboardings o on o.org_id = c.org_id and o.cuenta_id = c.cuenta_id and o.contacto_id = c.contacto_id
       where c.cuenta_id = ${cuentaId}::uuid and c.contacto_id = ${contactoId}::uuid and c.agente = 'research' and c.sujeto_clave = 'contacto:' || c.contacto_id
         and c.abierta_el >= o.enviado_el
         and (c.estado = 'lista' or (c.estado = 'abierta' and c.abierta_el > now() - make_interval(mins => ${minutosDe('research')})))
       order by c.abierta_el limit 1`.execute(datos());
    const desde = yaCorrio.rows[0]?.el;
    const lead = await datos().selectFrom('contactos').select('ghl_contact_id').where('id', '=', contactoId).executeTakeFirst();
    return { respuestas: fila.respuestas as Respuestas, plantilla: plantillaGuardada(fila.plantilla, v.plantilla), antes: (desde ? { ...fila.en_ghl, etiqueta: 'puesta', etiqueta_el: desde.toISOString() } : (fila.en_ghl ?? null)) as EnGhl | null, ghlContactId: lead?.ghl_contact_id ?? null };
  });
  if (!tomado) return { tipo: 'nada_que_reintentar' };
  // Si lo que falló fue un reenvío, el reintento también vacía lo que el comprador borró.
  const vaciar = tomado.antes?.vaciar_pendiente === true;
  const r = await pasoEnGhl({ d, esPorOmision, respuestas: tomado.respuestas, plantilla: tomado.plantilla, ocultas: ocultasDe(v.ajustesDe(tomado.plantilla)), ghlContactId: tomado.ghlContactId, vaciar, antes: tomado.antes, ghl, ahora });
  return { tipo: 'reintentado', ghl: r.resultado };
}
