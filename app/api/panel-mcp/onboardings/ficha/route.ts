// «Ver ficha» de la ficha de cliente 2, de un onboarding enviado (panel de ARIA MCP, tanda G del nivel 2, 2026-12-18): el HTML de la ficha de
// cliente 2 que se armó al enviar, para verlo en una ventana como «Ver ficha» de las corridas. Sólo de una cuenta que la
// sesión ve (el ámbito de la sesión), y no para el cliente final, como la lista de onboardings.

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../../lib/datos/contexto.ts';
import { ambitoDe } from '../../../../../lib/autorizacion/ambito.ts';
import { fichaDelOnboarding } from '../../../../../lib/panelMcp/actividad.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (contexto.cuentas.limitado) return rechazo('sin_permiso', 'Las fichas las ven ARIA y la administración de la empresa.');
  const contactoId = new URL(peticion.url).searchParams.get('contactoId') ?? '';
  if (!UUID.test(contactoId)) return rechazo('no_encontrado');
  const html = await conOrganizacion(ambitoDe(contexto, PANTALLA), () => fichaDelOnboarding(contactoId));
  if (html === null) return rechazo('no_encontrado');
  return ok({ html });
}
