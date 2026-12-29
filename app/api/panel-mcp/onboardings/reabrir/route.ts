// «Reabrir» el Welcome de un comprador (panel de ARIA MCP, tanda G del nivel 2, 2026-12-18).
//
// Enviado, el Welcome queda en solo lectura. Si el comprador necesita corregir algo, su empresa lo reabre desde
// Actividad › Ficha de cliente 2: vuelve a editable hasta el próximo envío. NO vuelve a poner `research-iniciar` (el reenvío
// tampoco: la etiqueta va una sola vez) y no toca la ficha 2, que el Research y el Estratega siguen leyendo. Lo hacen
// ARIA y la administración de la empresa; el cliente final no.
//
// Con `agenda: true` no reabre: le deja agendar otra vez su llamada de inicio (156), si la canceló o la marcó sin querer.
//
// La ruta abre el ámbito de la sesión, así que sólo alcanza un onboarding de una cuenta que la sesión ve: el de otra
// empresa, o el de otro cliente fuera del foco, es «nada que reabrir».

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../../lib/datos/contexto.ts';
import { ambitoDe } from '../../../../../lib/autorizacion/ambito.ts';
import { permitirOtraCita } from '../../../../../lib/onboarding/agenda.ts';
import { reabrirElOnboarding } from '../../../../../lib/onboarding/enviar.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (contexto.cuentas.limitado) return rechazo('sin_permiso', 'Esto lo hacen ARIA y la administración de la empresa.');

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  const contactoId = (cuerpo as { contactoId?: unknown } | null)?.contactoId;
  if (typeof contactoId !== 'string' || !UUID.test(contactoId)) return rechazo('peticion_invalida', 'Falta el lead.');

  if ((cuerpo as { agenda?: unknown } | null)?.agenda === true) {
    const listo = await conOrganizacion(ambitoDe(contexto, PANTALLA), () => permitirOtraCita(contactoId));
    return ok({ permitido: listo, texto: listo ? 'Listo: si su cita ya no está en pie, vuelve a ver el calendario en su Welcome.' : 'No había una llamada agendada.' });
  }

  const r = await conOrganizacion(ambitoDe(contexto, PANTALLA), () => reabrirElOnboarding(contactoId));
  if (r === 'nada_que_reabrir') {
    return ok({ reabierto: false, texto: 'No hay nada que reabrir: todavía no lo envió, o ya está reabierto.' });
  }
  return ok({ reabierto: true });
}
