// La lista de leads del panel (rediseño, V7, 2026-12-31): filtrada, buscada y paginada en el servidor. La ven los mismos que
// ven la actividad de los agentes: ARIA, la administración de la empresa y el cliente final sobre su cuenta.
//
// Es POST aunque sólo lee: lo que se busca es el nombre, el correo o el teléfono de una persona, y no tiene que quedar en la
// dirección ni en los registros.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ambitoDe, zonaDe } from '../../../../lib/autorizacion/ambito.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../lib/datos/contexto.ts';
import { CUADRANTES } from '../../../../lib/negocio/cuadrantesDelIcp.ts';
import { cuentasDeSusCompradores, veLaActividad } from '../../../../lib/panelMcp/alcance.ts';
import { FILTROS_DE_CITA, LARGO_DE_LA_BUSQUEDA, cursorValido, leadsDelPanel, type FiltroDeLeads } from '../../../../lib/panelMcp/leads.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

function leerElFiltro(cuerpo: unknown): FiltroDeLeads | null {
  if (cuerpo === null || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return null;
  const { texto, calificacion, cita = 'con_cita', cursor } = cuerpo as Record<string, unknown>;
  const laCita = FILTROS_DE_CITA.find((x) => x === cita);
  const laCalificacion = CUADRANTES.find((c) => c.clave === calificacion)?.clave;
  if (!laCita || (calificacion !== undefined && !laCalificacion)) return null;
  if (texto !== undefined && (typeof texto !== 'string' || texto.length > LARGO_DE_LA_BUSQUEDA)) return null;
  if (cursor !== undefined && (typeof cursor !== 'string' || !cursorValido(cursor))) return null;
  return { texto: texto?.trim() || undefined, calificacion: laCalificacion, cita: laCita, cursor };
}

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (!veLaActividad(contexto)) return rechazo('sin_permiso', 'Los leads los ven ARIA y la administración de la empresa.');
  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  const filtro = leerElFiltro(cuerpo);
  if (!filtro) return rechazo('peticion_invalida', 'Ese filtro no existe.');
  const zonas = Object.fromEntries(contexto.cuentas.visibles.map((c) => [c.id, c.zonaHoraria]));
  return ok(await conOrganizacion(ambitoDe(contexto, PANTALLA), () => leadsDelPanel(filtro, cuentasDeSusCompradores(contexto), zonas, zonaDe(contexto, PANTALLA))));
}
