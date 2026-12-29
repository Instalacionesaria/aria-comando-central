// ¿El comprador ya agendó su llamada de inicio? (156, 2026-12-29)
//
// ═══════════════════════════════════════════════════════════════════════════════
// Terminado el Welcome se le muestra el calendario de la empresa que le vendió, y desde que agenda ya no: no tiene que poder
// agendar dos veces (pedido del usuario). Se sabe de tres formas, y con una alcanza:
//
//   · el calendario de GoHighLevel avisa a la página cuando la cita quedó (`msgsndr-booking-complete`, medido el 2026-12-29);
//   · el comprador dice que ya la agendó: pudo hacerlo en otra pestaña, o en un calendario que no es de GoHighLevel;
//   · su contacto tiene una cita en ESE calendario. Es lo único que se puede comprobar, y sólo si el calendario es de la
//     subcuenta conectada: el enlace puede ser de otra.
//
// Los dos primeros los dice el navegador, y no se verifican a propósito: lo único que logra quien mienta es dejar de ver SU
// calendario, y su empresa se lo devuelve con «Permitir otra cita» (`permitirOtraCita`).
// ═══════════════════════════════════════════════════════════════════════════════

import { conIdentidad } from '../datos/capa.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { resolverAccesoAGhl } from '../credenciales/resolver.ts';
import { citasDelContacto, estaCancelada, listarCalendarios } from '../ghl/calendarios.ts';
import { conTope } from '../ghl/conTope.ts';
import { ambitoDeUnCliente } from '../negocio/ambitoDelCliente.ts';
import { vigente } from './enviar.ts';
import type { DestinoDelOnboarding } from './token.ts';

export interface LectoresDeLaAgenda {
  calendarios: typeof listarCalendarios;
  citas: typeof citasDelContacto;
}
const LOS_DE_GHL: LectoresDeLaAgenda = { calendarios: listarCalendarios, citas: citasDelContacto };

/** Lo que se espera a GoHighLevel: el comprador está mirando la pantalla. */
const TOPE_MS = 8_000;
const UN_DIA_MS = 86_400_000;

/** El calendario de la subcuenta al que lleva el enlace, por su id (`…/widget/booking/[id]`) o su nombre corto
 *  (`…/widget/bookings/[nombre]`). `null` si no es de esa subcuenta. Puro. */
export function calendarioDelEnlace(enlace: string, calendarios: readonly { id: string; slug?: string | null }[]): string | null {
  let ultimo: string;
  try {
    ultimo = decodeURIComponent(new URL(enlace).pathname.split('/').filter(Boolean).at(-1) ?? '');
  } catch {
    return null;
  }
  if (ultimo === '') return null;
  return calendarios.find((c) => c.id === ultimo || c.slug === ultimo)?.id ?? null;
}

/**
 * Si ya agendó, y lo anota. `dice`: lo dijo el calendario o el comprador, y vale aunque mientras tanto su empresa haya reabierto
 * el Welcome o quitado el calendario: la cita quedó. `null` si no hay Welcome. Uno sin enviar todavía no agenda.
 */
export async function agendo(destino: DestinoDelOnboarding, dice: boolean, ghl: LectoresDeLaAgenda = LOS_DE_GHL, ahora: Date = new Date()): Promise<boolean | null> {
  const v = await vigente(destino);
  if (!v) return null;
  const { d } = v;
  const ambito = ambitoDeUnCliente(d.orgId, d.cuentaId);
  const f = await conOrganizacion(ambito, () =>
    datos()
      .selectFrom('onboardings as o')
      .innerJoin('contactos as k', 'k.id', 'o.contacto_id')
      .select(['o.enviado_el', 'o.agendado_el', 'o.en_ghl', 'k.ghl_contact_id'])
      .where('o.contacto_id', '=', d.contactoId)
      .executeTakeFirst(),
  );
  if (!f) return null;
  if (f.agendado_el) return true;
  if (!f.enviado_el) return false;
  if (!dice) {
    if (f.en_ghl?.reabierto_el || !v.calendario) return false;
    if (!(await tieneSuCita(d, v.esPorOmision, v.calendario, f.ghl_contact_id, f.enviado_el, ghl))) return false;
  }
  await conOrganizacion(ambito, () =>
    datos().updateTable('onboardings').set({ agendado_el: ahora } as never).where('contacto_id', '=', d.contactoId).where('agendado_el', 'is', null).execute(),
  );
  return true;
}

/** Su empresa le devuelve el calendario: canceló, o lo marcó sin querer. Dentro del ámbito de la sesión. Si su cita sigue en pie,
 *  al entrar se vuelve a ver (`tieneSuCita`) y no se le muestra. */
export async function permitirOtraCita(contactoId: string): Promise<boolean> {
  const f = await datos()
    .updateTable('onboardings')
    .set({ agendado_el: null } as never)
    .where('contacto_id', '=', contactoId)
    .where('agendado_el', 'is not', null)
    .returning('contacto_id')
    .executeTakeFirst();
  return Boolean(f);
}

/** Una cita sin cancelar de su contacto en ese calendario, para después de que envió. Si no se puede saber, `false`. */
async function tieneSuCita(d: DestinoDelOnboarding, esPorOmision: boolean, enlace: string, ghlContactId: string, enviadoEl: Date, ghl: LectoresDeLaAgenda): Promise<boolean> {
  const acceso = await conIdentidad((db) => resolverAccesoAGhl(db, d.orgId, { id: d.cuentaId, esPorOmision }));
  if (acceso.tipo !== 'listo') return false;
  const cals = await conTope(ghl.calendarios(acceso), TOPE_MS);
  if (cals.tipo !== 'datos') return false;
  const elId = calendarioDelEnlace(enlace, cals.datos);
  if (elId === null) return false;
  const citas = await conTope(ghl.citas(acceso, ghlContactId), TOPE_MS);
  if (citas.tipo !== 'datos') return false;
  // Las de una compra anterior no: tienen que ser para después. El día de margen es porque esta lista da la hora sin zona.
  const desde = enviadoEl.getTime() - UN_DIA_MS;
  return citas.datos.some(
    (c) => c.calendarioId === elId && !c.borrada && !estaCancelada(c.estado) && c.inicioEl !== null && c.inicioEl.getTime() >= desde,
  );
}
