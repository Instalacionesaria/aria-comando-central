// FATHOM Y GOHIGHLEVEL · después de recibir una grabación (la 123; decisiones del usuario del 2026-11-24).
//
// ═══════════════════════════════════════════════════════════════════════════════
// LAS DOS COSAS QUE HACE
//
//   1. TRAER AL LEAD QUE FALTA. Si el correo del lead no está todavía en nuestra base (la llamada quedó «sin_lead»),
//      busca en GHL todos los correos candidatos. Si GHL tiene uno solo, o varios y uno solo se llama como el título,
//      ése se trae a negocio.contactos con `refrescarUnContacto` (la misma lectura que usa la ficha), y la ruta vuelve a
//      procesar la grabación: ahora el lead ya está y la llamada se guarda. Si no queda uno, no se trae nada.
//   2. PONER LA ETIQUETA. Cuando la transcripción quedó guardada, le pone al contacto, en GHL, la etiqueta «asistio»,
//      para que el equipo sepa desde GHL que ese lead tiene su transcripción en Supabase. `ponerEtiquetas` SUMA: no
//      borra las que el contacto ya tiene.
//
// Sólo para la subcuenta de ARIA, con su token de la Private Integration (`resolverAccesoAGhl`, lo pide la ruta).
// Nada de esto puede tumbar el webhook: la transcripción ya está guardada. Cada resultado se anota en
// `recepciones_de_fathom.resultado_en_ghl` y la ruta responde 200 igual.
//
// ── LA ETIQUETA TIENE QUE EXISTIR EN LA SUBCUENTA ───────────────────────────
//
// GHL acepta con un 200 una etiqueta que la subcuenta no tiene y no hace nada (lo dice `ponerEtiquetas`). «asistio» la
// creó el equipo en la subcuenta de ARIA; si algún día se renombra allá, hay que cambiarla acá.
// ═══════════════════════════════════════════════════════════════════════════════

import { conOrganizacion, datos } from '../datos/contexto.ts';
import { contactoPorCorreo, nombreDe, ponerEtiquetas, type FalloDeGhl } from '../ghl/cliente.ts';
import { mismoNombre } from './clasificar.ts';
import { ORIGEN_DE_LA_EMPRESA } from './guardar.ts';
import type { Ambito } from '../datos/contexto.ts';
import type { AmbitoDeUnCliente } from '../negocio/ambitoDelCliente.ts';
import { refrescarUnContacto } from '../negocio/sincronizar.ts';

/** La etiqueta que dice «este contacto tiene su transcripción de Fathom en Supabase». Es la etapa estándar «Asistió». */
export const ETIQUETA_DE_LA_TRANSCRIPCION = 'asistio';

export interface AccesoListo {
  token: string;
  locationId: string;
}

/** Un fallo de GHL en una línea, sin el token. */
export function textoDelFallo(f: FalloDeGhl): string {
  if (f.tipo === 'sin_respuesta') return `GHL no respondió (${f.causa})`;
  if (f.tipo === 'no_autorizado') return `GHL rechazó el token (${f.estado})`;
  if (f.tipo === 'demasiadas_peticiones') return `GHL pidió esperar (${f.estado})`;
  return `GHL respondió ${f.estado} (${f.codigo})`;
}

export type LeadTraido =
  | { tipo: 'traido'; correo: string; ghlContactId: string }
  | { tipo: 'no_esta' }
  | { tipo: 'ambiguo'; texto: string }
  | { tipo: 'fallo'; texto: string };

/** Cuántos correos se preguntan a GHL como mucho (uno por pedido). Una reunión de venta tiene dos o tres. */
const MAXIMO_DE_CORREOS = 5;

/**
 * Busca en GHL, por correo, TODOS los candidatos (hasta `MAXIMO_DE_CORREOS`) y trae a negocio.contactos al lead, sólo si
 * queda UNO (decisión del usuario del 2026-12-03: no adivinar):
 *
 *   · ninguno en GHL → `no_esta`;
 *   · uno → ése;
 *   · varios → el único que se llama como el título («{{contact.name}} - ARIA», `mismoNombre`); si no queda uno →
 *     `ambiguo`, y no se trae nada.
 *
 * Un fallo de GHL corta la búsqueda: no se sigue probando correos con un GHL que no responde.
 */
export async function traerElLeadDeGhl(
  acceso: AccesoListo,
  ambito: AmbitoDeUnCliente,
  candidatos: readonly string[],
  nombreDelTitulo: string | null,
): Promise<LeadTraido> {
  const encontrados: { correo: string; id: string; nombre: string | null }[] = [];
  for (const correo of candidatos.slice(0, MAXIMO_DE_CORREOS)) {
    const r = await contactoPorCorreo(acceso, correo);
    if (r.tipo === 'fallo') return { tipo: 'fallo', texto: textoDelFallo(r.fallo) };
    const contacto = r.datos;
    const id = contacto?.id;
    if (!contacto || !id || encontrados.some((e) => e.id === id)) continue;
    encontrados.push({ correo, id, nombre: nombreDe(contacto) });
  }
  if (encontrados.length === 0) return { tipo: 'no_esta' };

  let elegido = encontrados[0];
  if (encontrados.length > 1) {
    const porNombre = encontrados.filter((e) => mismoNombre(e.nombre, nombreDelTitulo));
    if (porNombre.length !== 1) {
      const delTitulo = nombreDelTitulo ? `«${nombreDelTitulo}»` : '(el título no trae nombre)';
      const quienes = encontrados.map((e) => `${e.nombre ?? 'sin nombre'} <${e.correo}>`).join(', ');
      return {
        tipo: 'ambiguo',
        texto: `${encontrados.length} contactos en GHL (${quienes}) y ${porNombre.length === 0 ? 'ninguno' : porNombre.length} se llama como el título ${delTitulo}`,
      };
    }
    elegido = porNombre[0];
  }
  if (!elegido) return { tipo: 'no_esta' };
  const { id, correo } = elegido;

  const refresco = await conOrganizacion(ambito, () => refrescarUnContacto(acceso, id));
  if (refresco.tipo === 'listo') return { tipo: 'traido', correo, ghlContactId: id };
  if (refresco.tipo === 'fallo') return { tipo: 'fallo', texto: textoDelFallo(refresco.fallo) };
  if (refresco.tipo === 'salteado') return { tipo: 'fallo', texto: `GHL lo tiene pero no se pudo guardar: ${refresco.motivo}` };
  // 'no_esta_en_el_crm': lo borraron entre la búsqueda y la lectura.
  return { tipo: 'no_esta' };
}

/** Le pone «asistio» en GHL al contacto de la base. Devuelve lo que se anota en la recepción. */
export async function etiquetarElLead(acceso: AccesoListo, ambito: Ambito, contactoId: string): Promise<string> {
  const fila = await conOrganizacion(ambito, () =>
    datos().selectFrom('contactos').select('ghl_contact_id').where('id', '=', contactoId).executeTakeFirst(),
  );
  if (!fila?.ghl_contact_id) return 'etiqueta_fallo: el contacto no tiene id de GHL';
  const r = await ponerEtiquetas(acceso, fila.ghl_contact_id, [ETIQUETA_DE_LA_TRANSCRIPCION]);
  return r.tipo === 'datos' ? `etiqueta_puesta: ${ETIQUETA_DE_LA_TRANSCRIPCION}` : `etiqueta_fallo: ${textoDelFallo(r.fallo)}`;
}

/** Anota en la recepción lo que pasó en GHL (se suma a lo que ya decía, separado por « · »). */
export async function anotarResultadoEnGhl(ambito: Ambito, recordingId: string, texto: string, origen: string = ORIGEN_DE_LA_EMPRESA): Promise<void> {
  await conOrganizacion(ambito, async () => {
    const previa = await datos()
      .selectFrom('recepciones_de_fathom')
      .select(['id', 'resultado_en_ghl'])
      .where('recording_id', '=', recordingId)
      .where('origen', '=', origen)
      .executeTakeFirst();
    if (!previa) return;
    const nuevo = [previa.resultado_en_ghl, texto].filter(Boolean).join(' · ').slice(0, 1000);
    await datos().updateTable('recepciones_de_fathom').set({ resultado_en_ghl: nuevo }).where('id', '=', previa.id).execute();
  });
}
