// Los enlaces públicos de cada cuenta (panel de ARIA MCP): su página de captación (147) y el calendario del Welcome (156).
//
// GET: la de cada cuenta que la sesión ve. La ve también el cliente final: es una página pública.
// PATCH: guarda o borra uno (`enlace` o `calendario`). Lo hacen ARIA y la administración de la empresa (`cuentas.editar`, como el nombre o la
// zona de la cuenta); el cliente final no. Sólo una cuenta que la sesión ve: la de otra empresa es «no encontrada».
//
// Las cuentas de los compradores (la 145) no salen en el panel de la empresa: cada una tiene el suyo (2026-12-23).

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { cuentasDelPanel } from '../../../../lib/foco.ts';
import { cuentaDelPanel, puedeEditarLaCuenta } from '../../../../lib/panelMcp/alcance.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { auditarAdministracion } from '../../../../lib/autenticacion/auditoria.ts';
import { captacionDeLasCuentas, guardarCaptacion, leerEnlace } from '../../../../lib/panelMcp/captacion.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const cuentas = cuentasDelPanel(contexto.cuentas);
  const paginas = await conIdentidad((db) => captacionDeLasCuentas(db, contexto.orgEfectiva, cuentas));
  const puede = (c: { esPorOmision: boolean }) => puedeEditarLaCuenta(contexto, c);
  return ok({ paginas: paginas.map((p) => ({ ...p, puedeEditar: puede(p) })), puedeEditar: cuentas.some(puede) });
}

export async function PATCH(peticion: Request): Promise<Response> {
  // Sólo `mcp.usar`: el cliente final cambia la página de SU cuenta y no tiene `cuentas.editar`. A todos los demás se les
  // exige abajo, con la cuenta a la vista (`puedeEditarLaCuenta`).
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  if (cuerpo === null || typeof cuerpo !== 'object') return rechazo('peticion_invalida', 'Falta la cuenta.');
  const { cuentaId, enlace, calendario } = cuerpo as { cuentaId?: unknown; enlace?: unknown; calendario?: unknown };
  if (typeof cuentaId !== 'string' || !UUID.test(cuentaId)) return rechazo('peticion_invalida', 'Falta la cuenta.');
  if ((enlace === undefined) === (calendario === undefined)) return rechazo('peticion_invalida', 'Falta el enlace.');
  const que = calendario === undefined ? 'enlace' : 'calendario';
  const leido = leerEnlace(que === 'calendario' ? calendario : enlace);
  if ('error' in leido) return rechazo('peticion_invalida', leido.error);

  const cuenta = cuentaDelPanel(contexto, cuentaId);
  if (!cuenta) return rechazo('no_encontrado');
  if (!puedeEditarLaCuenta(contexto, cuenta)) return rechazo('sin_permiso', 'Esto lo hacen ARIA y la administración de la empresa.');

  const guardada = await conIdentidad(async (db) => {
    if (!(await guardarCaptacion(db, contexto.orgEfectiva, cuentaId, que, leido.enlace))) return false;
    await auditarAdministracion(db, { accion: 'cuenta_editada', actor: contexto.usuarioId, objetivo: cuentaId, orgId: contexto.orgEfectiva });
    return true;
  });
  if (!guardada) return rechazo('no_encontrado');
  return ok({ enlace: leido.enlace });
}
