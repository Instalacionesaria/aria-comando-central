// El onboarding del comprador de una empresa, de punta a punta (tanda F del nivel 2, 2026-12-17).
//
//   · `abrirElOnboarding`: lo que la página necesita para mostrarse (el nombre del lead, el borrador, si ya lo envió).
//   · `guardarElBorrador`: las respuestas a medias, para retomarlas.
//   · `enviarElOnboarding`: valida TODOS los pasos, guarda las respuestas y la ficha de cliente 2 en la base, escribe los
//     campos del contacto en la subcuenta de esa empresa y SUMA `research-iniciar`.
//
// ── EL ORDEN DE ENVIAR, Y POR QUÉ ────────────────────────────────────────────
//
// La etiqueta dispara al Research en GHL, y el Research lee la ficha con `leer_ficha_de_cliente_2`, que la busca en
// `negocio.onboardings`. Por eso primero se guarda en la base y recién después se escribe en GHL: al revés, el Research
// podría arrancar sin la ficha (le pasó a ARIA con el n8n, que ponía la etiqueta antes de escribir el html).
//
// ── LO QUE FRENA EL ABUSO DE UN ENLACE PÚBLICO ───────────────────────────────
//
//   · sólo empresas y cuentas ACTIVAS, y nunca la principal (ARIA tiene welcome): la misma condición que el MCP;
//   · un envío por contacto por `ESPERA_ENTRE_ENVIOS_S`: la toma es atómica (el upsert sólo pisa si el anterior es viejo),
//     así que un bucle de POST no se convierte en un bucle de llamadas a GHL con la credencial de la empresa;
//   · la etiqueta se pone UNA vez: un reenvío corrige las respuestas y los campos, pero no vuelve a disparar el Research.
//
// ── LOS DOS DOMINIOS (ADR-0209) ──────────────────────────────────────────────
//
// De identidad sólo se LEE (que la empresa y la cuenta sigan activas, y su acceso a GHL). La escritura de la base es una
// sola, en negocio, antes de GHL. Si GHL falla después, las respuestas y la ficha ya quedaron: el resultado se anota en
// `en_ghl`, y reenviar el formulario lo vuelve a intentar. No hay nada a medias que deshacer.

import { sql } from 'kysely';
import { conIdentidad } from '../datos/capa.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { resolverAccesoAGhl } from '../credenciales/resolver.ts';
import { escribirCamposDelContacto, ponerEtiquetas } from '../ghl/cliente.ts';
import { ambitoDeUnCliente } from '../negocio/ambitoDelCliente.ts';
import { camposParaGhl, fichaDeCliente2, limpiar, validar, type CampoDeLaCuenta, type Respuestas } from './respuestas.ts';
import { leerElToken, type DestinoDelOnboarding } from './token.ts';

/** La etiqueta que dispara al Research en GHL. */
export const ETIQUETA_DEL_RESEARCH = 'research-iniciar';

/** Cuánto tiene que pasar entre dos envíos del mismo onboarding. */
export const ESPERA_ENTRE_ENVIOS_S = 60;

/** El tope de las respuestas guardadas, en bytes. El `check` de la 142 es 200000 sobre `jsonb::text`, que suma un
 *  espacio después de cada `:` y `,`: este tope deja ese margen. */
export const TOPE_DE_LAS_RESPUESTAS = 190_000;

export interface OnboardingAbierto {
  nombreDelLead: string | null;
  respuestas: Respuestas;
  enviado: boolean;
}

/** El destino del token si su empresa y su cuenta siguen activas y no es la principal; si no, `null` (un 404). */
async function destinoVigente(token: string): Promise<{ d: DestinoDelOnboarding; esPorOmision: boolean } | null> {
  const d = leerElToken(token);
  if (!d) return null;
  return vigente(d);
}

/** La misma condición que el MCP: empresa activa (y no la principal) y cuenta activa. */
async function vigente(d: DestinoDelOnboarding): Promise<{ d: DestinoDelOnboarding; esPorOmision: boolean } | null> {
  const fila = await conIdentidad((db) =>
    db
      .selectFrom('cuentas as cu')
      .innerJoin('organizaciones as o', 'o.id', 'cu.org_id')
      .select(['cu.es_por_omision'])
      .where('cu.id', '=', d.cuentaId)
      .where('cu.org_id', '=', d.orgId)
      .where('cu.estado', '=', 'activa')
      .where('o.activa', '=', true)
      .where('o.es_principal', '=', false)
      .executeTakeFirst(),
  );
  return fila ? { d, esPorOmision: fila.es_por_omision } : null;
}

/** Lo que necesita la página, o `null` si el token no vale o el lead ya no existe. */
export async function abrirElOnboarding(token: string): Promise<OnboardingAbierto | null> {
  const v = await destinoVigente(token);
  if (!v) return null;
  const { d } = v;
  return conOrganizacion(ambitoDeUnCliente(d.orgId, d.cuentaId), async () => {
    const lead = await datos()
      .selectFrom('contactos')
      .select(['nombre', 'email'])
      .where('id', '=', d.contactoId)
      .executeTakeFirst();
    if (!lead) return null;
    const fila = await datos()
      .selectFrom('onboardings')
      .select(['respuestas', 'enviado_el'])
      .where('contacto_id', '=', d.contactoId)
      .executeTakeFirst();
    // Lo que ya se sabe del lead se ofrece de entrada: no se le vuelve a preguntar su nombre ni su correo.
    const base: Respuestas = {};
    if (lead.nombre) base.nombre = lead.nombre;
    if (lead.email) base.email = lead.email;
    return {
      nombreDelLead: lead.nombre,
      respuestas: { ...base, ...((fila?.respuestas as Respuestas | undefined) ?? {}) },
      enviado: Boolean(fila?.enviado_el),
    };
  });
}

function bytes(r: Respuestas): number {
  return Buffer.byteLength(JSON.stringify(r), 'utf8');
}

/** Guarda el borrador. `false` si el token no vale o el lead ya no existe. */
export async function guardarElBorrador(token: string, crudas: unknown): Promise<boolean> {
  const v = await destinoVigente(token);
  if (!v) return false;
  const { d } = v;
  const respuestas = limpiar(crudas);
  if (bytes(respuestas) > TOPE_DE_LAS_RESPUESTAS) return true; // demasiado largo: no se guarda, y el envío lo dirá.
  return conOrganizacion(ambitoDeUnCliente(d.orgId, d.cuentaId), async () => {
    const lead = await datos().selectFrom('contactos').select('id').where('id', '=', d.contactoId).executeTakeFirst();
    if (!lead) return false;
    const ahora = new Date();
    await datos()
      .insertInto('onboardings')
      .values({
        // La organización la pone el inyector; la cuenta no tiene valor por omisión y va explícita.
        cuenta_id: d.cuentaId,
        contacto_id: d.contactoId,
        respuestas: JSON.stringify(respuestas),
        borrador_el: ahora,
      } as never)
      .onConflict((oc) =>
        // Un borrador no pisa un envío: después de enviar, la página ya no guarda borradores (y si llegara uno, no
        // cambia lo enviado).
        oc.columns(['org_id', 'cuenta_id', 'contacto_id']).doUpdateSet({
          respuestas: sql`case when onboardings.enviado_el is null then excluded.respuestas else onboardings.respuestas end`,
          borrador_el: sql`case when onboardings.enviado_el is null then excluded.borrador_el else onboardings.borrador_el end`,
          actualizado_el: ahora,
        } as never),
      )
      .execute();
    return true;
  });
}

export type ResultadoDelEnvio =
  | { tipo: 'no_existe' }
  | { tipo: 'invalido'; errores: Record<string, string> }
  | { tipo: 'muy_seguido' }
  | { tipo: 'enviado'; ghl: 'escrito' | 'sin_acceso' | 'fallo'; sinCampo: string[] };

/** Lo que habla con GHL, inyectable para probar sin red. */
export interface EscritoresDeGhl {
  escribir: typeof escribirCamposDelContacto;
  etiquetar: typeof ponerEtiquetas;
}

interface EnGhl {
  resultado?: string;
  etiqueta?: 'puesta' | 'ya_estaba' | 'fallo';
  /** Un reenvío que no quedó escrito: su reintento tiene que vaciar en GHL lo que el comprador borró. */
  vaciar_pendiente?: boolean;
}

export async function enviarElOnboarding(
  token: string,
  crudas: unknown,
  ghl: EscritoresDeGhl = { escribir: escribirCamposDelContacto, etiquetar: ponerEtiquetas },
  ahora: Date = new Date(),
): Promise<ResultadoDelEnvio> {
  const v = await destinoVigente(token);
  if (!v) return { tipo: 'no_existe' };
  const { d, esPorOmision } = v;
  const respuestas = limpiar(crudas);
  const errores = validar(respuestas, crudas);
  if (bytes(respuestas) > TOPE_DE_LAS_RESPUESTAS) errores._formulario = 'Tus respuestas son demasiado largas: acórtalas un poco.';
  if (Object.keys(errores).length > 0) return { tipo: 'invalido', errores };

  // 1 · La base primero: las respuestas y la ficha de cliente 2. La toma es atómica: si el envío anterior fue hace menos
  //     de `ESPERA_ENTRE_ENVIOS_S`, el upsert no pisa nada y no se devuelve fila.
  const empresa = typeof respuestas.empresa === 'string' ? respuestas.empresa : 'el negocio';
  const ficha = fichaDeCliente2(respuestas, empresa, ahora);
  const ambito = ambitoDeUnCliente(d.orgId, d.cuentaId);
  const limite = new Date(ahora.getTime() - ESPERA_ENTRE_ENVIOS_S * 1000);
  const tomado = await conOrganizacion(ambito, async () => {
    const lead = await datos().selectFrom('contactos').select(['id', 'ghl_contact_id']).where('id', '=', d.contactoId).executeTakeFirst();
    if (!lead) return 'no_existe' as const;
    const antes = await datos().selectFrom('onboardings').select(['enviado_el', 'en_ghl']).where('contacto_id', '=', d.contactoId).executeTakeFirst();
    const fila = await datos()
      .insertInto('onboardings')
      .values({
        cuenta_id: d.cuentaId,
        contacto_id: d.contactoId,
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
            actualizado_el: ahora,
          } as never)
          .where(sql<boolean>`(onboardings.en_ghl_el is null or onboardings.en_ghl_el < ${limite})`),
      )
      .returning('contacto_id')
      .executeTakeFirst();
    if (!fila) return 'muy_seguido' as const;
    return { ghlContactId: lead.ghl_contact_id, reenvio: Boolean(antes?.enviado_el), antes: (antes?.en_ghl ?? null) as EnGhl | null };
  });
  if (tomado === 'no_existe') return { tipo: 'no_existe' };
  if (tomado === 'muy_seguido') return { tipo: 'muy_seguido' };
  const { ghlContactId, reenvio, antes } = tomado;

  const r = await pasoEnGhl({ d, esPorOmision, respuestas, ghlContactId, vaciar: reenvio, antes, ghl, ahora });
  return { tipo: 'enviado', ghl: r.resultado, sinCampo: r.sinCampo };
}

interface PasoEnGhl {
  d: DestinoDelOnboarding;
  esPorOmision: boolean;
  respuestas: Respuestas;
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
  const { d, esPorOmision, respuestas, ghlContactId, vaciar: reenvio, antes, ghl, ahora } = p;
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
    const armado = camposParaGhl(respuestas, campos, { locationId: acceso.locationId, orgId: d.orgId, ahora }, reenvio);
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
    };
  } else {
    detalle = {
      motivo: acceso.tipo !== 'listo' ? acceso.que : 'sin_contacto_en_ghl',
      ...(antes?.etiqueta === 'puesta' ? { etiqueta: 'puesta' } : {}),
    };
  }

  // 4 · Lo que pasó con GHL, para el panel.
  await conOrganizacion(ambito, () =>
    datos()
      .updateTable('onboardings')
      .set({
        en_ghl: JSON.stringify({ resultado, ...detalle, ...(reenvio && resultado !== 'escrito' ? { vaciar_pendiente: true } : {}) }),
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
 * `ESPERA_ENTRE_ENVIOS_S`, no hace nada (un doble clic no son dos escrituras).
 */
export async function reintentarElOnboarding(
  orgId: string,
  cuentaId: string,
  contactoId: string,
  ghl: EscritoresDeGhl = { escribir: escribirCamposDelContacto, etiquetar: ponerEtiquetas },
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
      .returning(['respuestas', 'en_ghl'])
      .executeTakeFirst();
    if (!fila) return null;
    const lead = await datos().selectFrom('contactos').select('ghl_contact_id').where('id', '=', contactoId).executeTakeFirst();
    return { respuestas: fila.respuestas as Respuestas, antes: (fila.en_ghl ?? null) as EnGhl | null, ghlContactId: lead?.ghl_contact_id ?? null };
  });
  if (!tomado) return { tipo: 'nada_que_reintentar' };
  // Si lo que falló fue un reenvío, el reintento también vacía lo que el comprador borró.
  const vaciar = tomado.antes?.vaciar_pendiente === true;
  const r = await pasoEnGhl({ d, esPorOmision, respuestas: tomado.respuestas, ghlContactId: tomado.ghlContactId, vaciar, antes: tomado.antes, ghl, ahora });
  return { tipo: 'reintentado', ghl: r.resultado };
}
