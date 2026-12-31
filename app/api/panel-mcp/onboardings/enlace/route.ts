// El enlace del Welcome de UN comprador que todavía no lo llenó, para volver a mandárselo (rediseño, V10, 2026-12-31).
//
// Es una llave: quien lo abre primero elige la contraseña. Se arma al pedirlo, para ARIA y la administración de la empresa, y
// sólo si ese lead está pendiente (la misma condición que la lista, comprobada acá). Uno que no lo está, uno de otra empresa y
// uno que no existe son el mismo 404.

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { ambitoDe } from '../../../../../lib/autorizacion/ambito.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../../lib/datos/contexto.ts';
import { esElPanelDeUnCliente } from '../../../../../lib/foco.ts';
import { origenPublico } from '../../../../../lib/mcp/oauth.ts';
import { enlaceDeActivacion } from '../../../../../lib/onboarding/enlaceDelExpediente.ts';
import { vigente } from '../../../../../lib/onboarding/enviar.ts';
import { DIAS_DE_VIGENCIA } from '../../../../../lib/onboarding/token.ts';
import { compradoresActivados, pendientesDelWelcome } from '../../../../../lib/panelMcp/pendientesDelWelcome.ts';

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
  const cuentaId = contexto.cuentas.visibles.find((c) => c.esPorOmision)?.id;
  if (!cuentaId || esElPanelDeUnCliente(contexto.cuentas)) return rechazo('no_encontrado');

  const activados = await compradoresActivados(contexto.orgEfectiva);
  const [suyo] = await conOrganizacion(ambitoDe(contexto, PANTALLA), () => pendientesDelWelcome({ cuentaId, esAria: contexto.organizacion.esPrincipal, activados }, contactoId));
  const d = { orgId: contexto.orgEfectiva, cuentaId, contactoId };
  // La misma condición con que se abre: un enlace que no va a abrir no se le manda a nadie.
  if (!suyo || !(await vigente(d))) return rechazo('no_encontrado');
  if (suyo.estado !== 'sin_activar') return ok({ enlace: `${origenPublico()}/welcome`, venceEl: null, activado: true });
  return ok({ enlace: enlaceDeActivacion(d), venceEl: new Date(Date.now() + DIAS_DE_VIGENCIA * 86_400_000), activado: false });
}
