// Enviar el formulario de cliente (2026-12-28): el lead pagó, y el Brief tiene que arrancar.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ HACE, EN ORDEN
//
//   1 · Encuentra al lead en GoHighLevel por su correo. Si hay alguno, NO elige: lo elige quien llena el formulario,
//       aunque sea uno solo. Hay correos repetidos, y `compro` en el contacto equivocado hace correr al Brief sin su
//       llamada. Si no hay ninguno, lo crea.
//   2 · Lo trae a la base: el Brief abre su corrida sobre un lead que ya está.
//   3 · Guarda el envío (153) antes de tocar las etiquetas: el Brief del modo `test` lo lee al abrir su corrida.
//   4 · Escribe los campos del pago que esa subcuenta tenga. Que falten no detiene nada: quedan en la base.
//   5 · Pone la etiqueta `compro`, que en GoHighLevel dispara al Brief. Si ya la tenía, primero la quita (con el visto
//       bueno de quien envía): ponerla de nuevo no dispara nada. El `test` lleva además la etiqueta `test`, antes, para
//       que un workflow o un informe pueda distinguirlo. Si no se la pudo quitar, no se la pone: GoHighLevel diría que sí
//       y el Brief no arrancaría.
//
// Quien paga de verdad después de un test deja de ser una demostración: se le quitan `test` y `research-iniciar`. Con esa
// última puesta, enviar su Welcome no volvería a disparar al Research.
//
// Es de la empresa y no de un cliente final: siempre su cuenta por omisión.
// ═══════════════════════════════════════════════════════════════════════════════

import { sql } from 'kysely';
import { conIdentidad } from '../datos/capa.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { resolverAccesoAGhl } from '../credenciales/resolver.ts';
import {
  contactoPorId,
  contactosPorCorreo,
  crearContacto,
  escribirCamposDelContacto,
  nombreDe,
  ponerEtiquetas,
  quitarEtiquetas,
  type FalloDeGhl,
} from '../ghl/cliente.ts';
import { ambitoDeUnCliente } from '../negocio/ambitoDelCliente.ts';
import { refrescarUnContacto } from '../negocio/sincronizar.ts';
import { ETIQUETA_DEL_RESEARCH } from '../onboarding/enviar.ts';
import { camposDelPago, type Modo, type Respuestas } from './formulario.ts';

/** La etiqueta que en GoHighLevel dispara al Brief. */
export const ETIQUETA_DE_COMPRA = 'compro';
/** La que marca a los contactos de una demostración. */
export const ETIQUETA_DEL_TEST = 'test';

/** Cuánto tiene que pasar entre dos envíos del mismo cliente: un doble clic no son dos compras. */
export const ESPERA_ENTRE_ENVIOS_S = 60;

/** Lo que habla con GHL, inyectable para probar sin red. */
export interface GhlDelFormulario {
  porCorreo: typeof contactosPorCorreo;
  porId: typeof contactoPorId;
  crear: typeof crearContacto;
  traer: typeof refrescarUnContacto;
  escribir: typeof escribirCamposDelContacto;
  poner: typeof ponerEtiquetas;
  quitar: typeof quitarEtiquetas;
}

export const GHL_REAL: GhlDelFormulario = {
  porCorreo: contactosPorCorreo,
  porId: contactoPorId,
  crear: crearContacto,
  traer: refrescarUnContacto,
  escribir: escribirCamposDelContacto,
  poner: ponerEtiquetas,
  quitar: quitarEtiquetas,
};

/** Cuánto se espera a GHL en cada llamada. `pedirExterno` espera 240 s, y una sola colgada se llevaría la petición entera
 *  sin reintento y sin anotar qué pasó, quizá con `compro` ya quitada. */
export const TOPE_DE_GHL_MS = 15_000;

/** La llamada, o un `sin_respuesta` al llegar al tope. No la cancela: si GHL la completa después, el envío siguiente lo ve. */
export async function conTope<T>(llamada: Promise<T>, tope = TOPE_DE_GHL_MS): Promise<T | { tipo: 'fallo'; fallo: FalloDeGhl }> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const vencida = new Promise<{ tipo: 'fallo'; fallo: FalloDeGhl }>((listo) => {
    reloj = setTimeout(() => listo({ tipo: 'fallo', fallo: { tipo: 'sin_respuesta', causa: `GoHighLevel no respondió en ${tope / 1000} s` } }), tope);
  });
  try {
    return await Promise.race([llamada, vencida]);
  } finally {
    clearTimeout(reloj);
  }
}

/** Un contacto con ese correo, para que quien llena el formulario elija. */
export interface Candidato {
  id: string;
  nombre: string;
  telefono: string | null;
  creadoEl: string | null;
  /** Si el Sales Coach ya leyó su llamada, o el Sales Assistant dejó su ficha: con eso trabaja el Brief. */
  conLlamada: boolean;
  conFicha: boolean;
}

export type ResultadoDelFormulario =
  | { tipo: 'sin_cuenta' }
  | { tipo: 'sin_test' }
  | { tipo: 'sin_acceso' }
  | { tipo: 'elegir'; candidatos: Candidato[] }
  | { tipo: 'no_es_ese' }
  | { tipo: 'repetido' }
  | { tipo: 'sin_nombre' }
  | { tipo: 'ya_compro'; nombre: string }
  | { tipo: 'muy_seguido' }
  | { tipo: 'crm'; fallo: FalloDeGhl['tipo'] }
  | { tipo: 'enviado'; id: string; nombre: string; compro: boolean; sinCampo: string[]; camposFallaron: boolean };

export interface PedidoDelFormulario {
  orgId: string;
  usuarioId: string;
  modo: Modo;
  /** Ya validadas (`leerElFormulario`). */
  respuestas: Respuestas;
  /** El contacto elegido entre los candidatos. */
  ghlContactId: string | null;
  /** Ya tenía `compro` y quien envía quiere que el Brief vuelva a correr. */
  repetir: boolean;
}

/** Los candidatos con lo que ya dejaron los agentes, primero los que tienen llamada. */
async function candidatos(orgId: string, cuentaId: string, contactos: Awaited<ReturnType<typeof contactosPorCorreo>> & { tipo: 'datos' }): Promise<Candidato[]> {
  const ids = contactos.datos.map((c) => c.id);
  const filas = await conOrganizacion(ambitoDeUnCliente(orgId, cuentaId), () =>
    datos()
      .selectFrom('contactos as k')
      .leftJoin('respuestas_de_los_agentes as r', (j) => j.onRef('r.contacto_id', '=', 'k.id').onRef('r.org_id', '=', 'k.org_id'))
      .select([
        'k.ghl_contact_id',
        sql<boolean>`(r.sales_coach_ficha_de_lead_2 is not null)`.as('con_llamada'),
        sql<boolean>`(r.sales_assistant_ficha_de_lead_1 is not null)`.as('con_ficha'),
      ])
      .where('k.ghl_contact_id', 'in', ids)
      .execute(),
  );
  const suyo = new Map(filas.map((f) => [f.ghl_contact_id, f]));
  return contactos.datos
    .map((c) => ({
      id: c.id,
      nombre: nombreDe(c) ?? 'sin nombre',
      telefono: c.phone ?? null,
      creadoEl: c.dateAdded ?? null,
      conLlamada: suyo.get(c.id)?.con_llamada ?? false,
      conFicha: suyo.get(c.id)?.con_ficha ?? false,
    }))
    .sort((a, b) => Number(b.conLlamada) - Number(a.conLlamada) || Number(b.conFicha) - Number(a.conFicha));
}

export async function enviarElFormulario(p: PedidoDelFormulario, ghl: GhlDelFormulario = GHL_REAL, ahora: Date = new Date()): Promise<ResultadoDelFormulario> {
  // La cuenta de la empresa: activa, de una empresa activa.
  const cuenta = await conIdentidad((db) =>
    db
      .selectFrom('cuentas as cu')
      .innerJoin('organizaciones as o', 'o.id', 'cu.org_id')
      .select(['cu.id', 'o.es_principal'])
      .where('cu.org_id', '=', p.orgId)
      .where('cu.es_por_omision', '=', true)
      .where('cu.estado', '=', 'activa')
      .where('o.activa', '=', true)
      .executeTakeFirst(),
  );
  if (!cuenta) return { tipo: 'sin_cuenta' };
  if (p.modo === 'test' && !cuenta.es_principal) return { tipo: 'sin_test' };
  const acceso = await conIdentidad((db) => resolverAccesoAGhl(db, p.orgId, { id: cuenta.id, esPorOmision: true }));
  if (acceso.tipo !== 'listo') return { tipo: 'sin_acceso' };
  const llave = { token: acceso.token, locationId: acceso.locationId };
  const ambito = ambitoDeUnCliente(p.orgId, cuenta.id);
  const correo = p.respuestas.correo!;

  // 1 · El lead.
  let ghlContactId = p.ghlContactId;
  if (ghlContactId !== null) {
    // El id viene del navegador: tiene que ser un contacto de esta subcuenta y con ESE correo.
    const c = await conTope(ghl.porId(llave, ghlContactId));
    if (c.tipo === 'fallo') return { tipo: 'crm', fallo: c.fallo.tipo };
    if (!c.datos || c.datos.email?.trim().toLowerCase() !== correo) return { tipo: 'no_es_ese' };
    if (c.datos.locationId !== undefined && c.datos.locationId !== llave.locationId) return { tipo: 'no_es_ese' };
  } else {
    const encontrados = await conTope(ghl.porCorreo(llave, correo));
    if (encontrados.tipo === 'fallo') return { tipo: 'crm', fallo: encontrados.fallo.tipo };
    if (encontrados.datos.length > 0) return { tipo: 'elegir', candidatos: await candidatos(p.orgId, cuenta.id, encontrados) };
    const nuevo = await conTope(ghl.crear(llave, { nombre: p.respuestas.nombre!, correo, telefono: p.respuestas.telefono! }));
    if (nuevo.tipo === 'repetido') {
      // ¿Lo repetido es el correo? Otra persona lo pudo enviar recién: entonces es ese contacto, no «el teléfono de otro».
      const ahoraSi = await conTope(ghl.porCorreo(llave, correo));
      if (ahoraSi.tipo === 'datos' && ahoraSi.datos.length > 0) return { tipo: 'elegir', candidatos: await candidatos(p.orgId, cuenta.id, ahoraSi) };
      return { tipo: 'repetido' };
    }
    if (nuevo.tipo === 'fallo') return { tipo: 'crm', fallo: nuevo.fallo.tipo };
    ghlContactId = nuevo.datos.id;
  }
  const elId = ghlContactId;

  // 2 · A la base, con sus etiquetas de ahora.
  const traido = await conOrganizacion(ambito, () => ghl.traer(llave, elId));
  if (traido.tipo === 'fallo') return { tipo: 'crm', fallo: traido.fallo.tipo };
  const lead = await conOrganizacion(ambito, () =>
    datos().selectFrom('contactos').select(['id', 'nombre', 'etiquetas']).where('ghl_contact_id', '=', elId).executeTakeFirst(),
  );
  // La sincronización saltea a un contacto sin nombre: no está en la base y el Brief no podría abrir su corrida.
  if (!lead) return traido.tipo === 'salteado' ? { tipo: 'sin_nombre' } : { tipo: 'crm', fallo: 'rechazado' };
  const yaTenia = (lead.etiquetas ?? []).includes(ETIQUETA_DE_COMPRA);
  if (yaTenia && !p.repetir) return { tipo: 'ya_compro', nombre: lead.nombre };

  // 3 · El envío. El candado hace que dos a la vez no pasen los dos; uno cuya etiqueta falló no bloquea al siguiente.
  const limite = new Date(ahora.getTime() - ESPERA_ENTRE_ENVIOS_S * 1000);
  const guardado = await conOrganizacion(ambito, async () => {
    await sql`select pg_advisory_xact_lock(hashtext('form-cliente'), hashtext(${lead.id}))`.execute(datos());
    const reciente = await datos()
      .selectFrom('formularios_de_cliente')
      .select('id')
      .where('contacto_id', '=', lead.id)
      .where('enviado_el', '>', limite)
      .where(sql<boolean>`(formularios_de_cliente.en_ghl ->> 'compro') is distinct from 'fallo'`)
      .executeTakeFirst();
    if (reciente) return null;
    const antesFueTest = await datos().selectFrom('formularios_de_cliente').select('id').where('contacto_id', '=', lead.id).where('modo', '=', 'test').executeTakeFirst();
    const envio = await datos()
      .insertInto('formularios_de_cliente')
      .values({
        cuenta_id: cuenta.id,
        contacto_id: lead.id,
        modo: p.modo,
        respuestas: JSON.stringify(p.respuestas),
        enviado_por: p.usuarioId,
        enviado_el: ahora,
      } as never)
      .returning('id')
      .executeTakeFirstOrThrow();
    return { id: envio.id, antesFueTest: Boolean(antesFueTest) };
  });
  if (!guardado) return { tipo: 'muy_seguido' };

  // 4 · Los campos del pago.
  let sinCampo: string[] = [];
  let camposFallo: FalloDeGhl | null = null;
  if (p.modo === 'original') {
    const campos = await conOrganizacion(ambito, () =>
      datos().selectFrom('campos_del_crm').select(['campo_id', 'clave', 'nombre']).where('cuenta_id', '=', cuenta.id).orderBy('visto_el', 'desc').execute(),
    );
    const armado = camposDelPago(p.respuestas, campos);
    sinCampo = armado.sinCampo;
    const r = await conTope(ghl.escribir(llave, elId, armado.campos));
    if (r.tipo === 'fallo') camposFallo = r.fallo;
  }

  // 5 · Las etiquetas.
  const conReintento = async <T>(accion: () => Promise<T>) => {
    const r = await conTope(accion());
    return (r as { tipo?: string }).tipo === 'fallo' ? conTope(accion()) : r;
  };
  let testFallo: FalloDeGhl | null = null;
  if (p.modo === 'test') {
    const r = await conReintento(() => ghl.poner(llave, elId, [ETIQUETA_DEL_TEST]));
    if (r.tipo === 'fallo') testFallo = r.fallo;
  } else if (guardado.antesFueTest) {
    const sobran = [ETIQUETA_DEL_TEST, ETIQUETA_DEL_RESEARCH].filter((e) => (lead.etiquetas ?? []).includes(e));
    if (sobran.length > 0) {
      const r = await conReintento(() => ghl.quitar(llave, elId, sobran));
      if (r.tipo === 'fallo') testFallo = r.fallo;
    }
  }
  const quitada = yaTenia ? await conReintento(() => ghl.quitar(llave, elId, [ETIQUETA_DE_COMPRA])) : null;
  const compro = quitada?.tipo === 'fallo' ? quitada : await conReintento(() => ghl.poner(llave, elId, [ETIQUETA_DE_COMPRA]));

  await conOrganizacion(ambito, () =>
    datos()
      .updateTable('formularios_de_cliente')
      .set({
        en_ghl: JSON.stringify({
          compro: compro.tipo === 'datos' ? 'puesta' : 'fallo',
          ...(compro.tipo === 'fallo' ? { compro_fallo: compro.fallo } : {}),
          ...(sinCampo.length > 0 ? { sin_campo: sinCampo } : {}),
          ...(camposFallo ? { campos_fallo: camposFallo } : {}),
          ...(testFallo ? { test_fallo: testFallo } : {}),
        }),
        compro_el: compro.tipo === 'datos' ? ahora : null,
      } as never)
      .where('id', '=', guardado.id)
      .execute(),
  );
  return { tipo: 'enviado', id: guardado.id, nombre: lead.nombre, compro: compro.tipo === 'datos', sinCampo, camposFallaron: camposFallo !== null };
}
