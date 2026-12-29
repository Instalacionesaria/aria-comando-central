// La llamada de inicio del comprador (156): ¿ya la agendó? La página lo pregunta antes de mostrarle el calendario, y lo avisa
// cuando termina de agendar (`agendo: true`). Desde ahí no se le vuelve a mostrar.
//
// Como `app/api/welcome/route.ts`: pasa por el portero, el destino sale SÓLO del vínculo de la sesión, y el contexto lo abre
// `lib/onboarding/agenda.ts` con la cuenta VENDEDORA. Quien entró a mirar a un cliente no lo puede marcar: no tiene vínculo.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { agendo } from '../../../../lib/onboarding/agenda.ts';
import { vinculoDeLaSesion } from '../../../../lib/welcome/vinculo.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'welcome';

export const maxDuration = 60;

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const d = await vinculoDeLaSesion(contexto);
  if (!d) return rechazo('no_encontrado');
  let dice = false;
  try {
    dice = ((await peticion.json()) as { agendo?: unknown } | null)?.agendo === true;
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  const r = await agendo(d, dice);
  return r === null ? rechazo('no_encontrado') : ok({ agendado: r });
}
