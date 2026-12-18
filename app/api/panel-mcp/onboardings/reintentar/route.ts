// «Reintentar» un onboarding en GoHighLevel (panel de ARIA MCP, tanda F4 del nivel 2, 2026-12-17).
//
// Para un onboarding ENVIADO que no quedó escrito en GHL (GHL falló, o la cuenta no tenía token cuando el comprador lo
// mandó): vuelve a escribir los campos y, si todavía no se puso, la etiqueta del Research. Con las respuestas guardadas;
// no le pide nada al comprador. Lo hacen ARIA y la administración de la empresa; el cliente final no.
//
// La ruta comprueba, con el ámbito de la sesión, que el onboarding es de una cuenta que la sesión ve; el trabajo lo hace
// `reintentarElOnboarding` (lib/onboarding/enviar.ts), que lee de identidad el acceso a GHL de esa cuenta.

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion, datos } from '../../../../../lib/datos/contexto.ts';
import { ambitoDe } from '../../../../../lib/autorizacion/ambito.ts';
import { reintentarElOnboarding } from '../../../../../lib/onboarding/enviar.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

/* Escribe en GHL (los campos y la etiqueta, con un reintento). */
export const maxDuration = 120;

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

  // ¿Es un onboarding que la sesión ve? La cuenta sale de la base, dentro del ámbito de la sesión.
  const fila = await conOrganizacion(ambitoDe(contexto, PANTALLA), () =>
    datos().selectFrom('onboardings').select('cuenta_id').where('contacto_id', '=', contactoId).executeTakeFirst(),
  );
  if (!fila) return rechazo('no_encontrado');

  const r = await reintentarElOnboarding(contexto.orgEfectiva, fila.cuenta_id, contactoId);
  if (r.tipo === 'no_existe') return rechazo('no_encontrado');
  if (r.tipo === 'nada_que_reintentar') {
    return ok({ reintentado: false, texto: 'No hay nada que reintentar: ya quedó escrito, o se intentó hace menos de un minuto.' });
  }
  return ok({ reintentado: true, ghl: r.ghl });
}
