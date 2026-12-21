// La página de captación de cada cuenta (panel de ARIA MCP, nivel 2, 2026-12-21; migración 147).
//
// GET: la de cada cuenta que la sesión ve. La ve también el cliente final: es una página pública.
// PATCH: la guarda o la borra. Lo hacen ARIA y la administración de la empresa (`cuentas.editar`, como el nombre o la
// zona de la cuenta); el cliente final no. Sólo una cuenta que la sesión ve: la de otra empresa es «no encontrada».
//
// Las cuentas de los compradores (la 145) no salen: no tienen GoHighLevel propio, ni página.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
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
  const cuentas = contexto.cuentas.visibles.filter((c) => !c.esDeComprador);
  const paginas = await conIdentidad((db) => captacionDeLasCuentas(db, contexto.orgEfectiva, cuentas));
  return ok({ paginas, puedeEditar: contexto.permisos.has('cuentas.editar') && !contexto.cuentas.limitado });
}

export async function PATCH(peticion: Request): Promise<Response> {
  // Sólo `cuentas.editar`: el portero pide ALGUNA de la lista, así que `['mcp.usar', 'cuentas.editar']` dejaría pasar a
  // quien sólo usa el panel.
  const contexto = await exigir(peticion, ['cuentas.editar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (contexto.cuentas.limitado) return rechazo('sin_permiso', 'Esto lo hacen ARIA y la administración de la empresa.');

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  if (cuerpo === null || typeof cuerpo !== 'object') return rechazo('peticion_invalida', 'Falta la cuenta.');
  const { cuentaId, enlace } = cuerpo as { cuentaId?: unknown; enlace?: unknown };
  if (typeof cuentaId !== 'string' || !UUID.test(cuentaId)) return rechazo('peticion_invalida', 'Falta la cuenta.');
  if (enlace === undefined) return rechazo('peticion_invalida', 'Falta el enlace.');
  const leido = leerEnlace(enlace);
  if ('error' in leido) return rechazo('peticion_invalida', leido.error);

  const cuenta = contexto.cuentas.visibles.find((c) => c.id === cuentaId);
  if (!cuenta || cuenta.esDeComprador) return rechazo('no_encontrado');

  const guardada = await conIdentidad(async (db) => {
    if (!(await guardarCaptacion(db, contexto.orgEfectiva, cuentaId, leido.enlace))) return false;
    await auditarAdministracion(db, { accion: 'cuenta_editada', actor: contexto.usuarioId, objetivo: cuentaId, orgId: contexto.orgEfectiva });
    return true;
  });
  if (!guardada) return rechazo('no_encontrado');
  return ok({ enlace: leido.enlace });
}
