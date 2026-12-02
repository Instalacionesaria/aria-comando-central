// El estado de la integración de GoHighLevel de las cuentas que ve la persona (panel de ARIA MCP, F0, 2026-12-01).
//
// Sólo el estado, nunca el token ni su vista previa: lo ve también el cliente final, que no carga nada. Cargar o
// cambiar la integración sigue en las rutas de siempre (`/api/admin/credenciales` y `/api/admin/cuentas/[id]/…`),
// con `credenciales.editar`: la tienen ARIA y la administración de cada agencia, no el cliente final.
//
// Qué cuentas: todas las que la sesión ve. El cliente final ve sólo las suyas (`usuarios_cuentas`); la empresa, todas
// las de su organización. El foco en un cliente de las pantallas viejas no aplica: el panel no tiene cómo quitarlo.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { integracionDeLasCuentas } from '../../../../lib/panelMcp/integracion.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const integraciones = await conIdentidad((db) =>
    integracionDeLasCuentas(db, contexto.orgEfectiva, contexto.cuentas.visibles),
  );
  return ok({ integraciones, puedeEditar: contexto.permisos.has('credenciales.editar') });
}
