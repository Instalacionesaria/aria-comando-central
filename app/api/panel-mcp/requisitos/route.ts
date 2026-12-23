// «¿Está todo listo?» para una cuenta (panel de ARIA MCP, tanda E del nivel 2, 2026-12-16): lo que el snapshot y la
// integración tienen que traer, comprobado con lo que ya llegó a la base. Decisión del usuario: los campos y el
// cuadrante, y el token y el MCP.
//
// Se corre a pedido (botón «Revisar»), no al cargar el panel: la prueba del token es una llamada a GoHighLevel por
// cuenta, y una agencia con muchas cuentas no tiene por qué pagarlas en cada carga. No escribe nada. Qué se comprueba está
// en `lib/panelMcp/requisitos.ts`.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { esElPanelDeUnCliente } from '../../../../lib/foco.ts';
import { cuentaDelPanel, veLaActividad } from '../../../../lib/panelMcp/alcance.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { conOrganizacion } from '../../../../lib/datos/contexto.ts';
import { ambitoDe } from '../../../../lib/autorizacion/ambito.ts';
import { loDeLaCuenta } from '../../../../lib/panelMcp/actividad.ts';
import { requisitosDeLaCuenta } from '../../../../lib/panelMcp/requisitos.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (!veLaActividad(contexto)) return rechazo('sin_permiso', 'Esta revisión la hacen ARIA y la administración de la empresa.');

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  const cuentaId = (cuerpo as { cuentaId?: unknown } | null)?.cuentaId;
  if (typeof cuentaId !== 'string' || !UUID.test(cuentaId)) return rechazo('peticion_invalida', 'Falta la cuenta.');
  const cuenta = cuentaDelPanel(contexto, cuentaId);
  if (!cuenta) return rechazo('no_encontrado');

  // `loDeLaCuenta` filtra por esa cuenta, que ya se comprobó entre las que la sesión ve.
  const negocio = await conOrganizacion(ambitoDe(contexto, PANTALLA), () =>
    cuenta.esPorOmision ? loDeLaCuenta(cuenta.id) : loDeLaCuenta(cuenta.id, cuenta.id),
  );
  const requisitos = await requisitosDeLaCuenta(contexto.orgEfectiva, cuenta, negocio, esElPanelDeUnCliente(contexto.cuentas));
  return ok({ cuentaId: cuenta.id, requisitos });
}
