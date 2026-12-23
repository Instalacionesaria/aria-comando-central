// Desconectar una subcuenta del ARIA MCP desde el panel (Paso 1). La conexión queda revocada y sus tokens se borran:
// el agente de GoHighLevel recibe un 401 en la llamada siguiente. Sólo de las cuentas que ve la sesión; una ajena es
// 404, igual que una que no existe.

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { cuentasDelPanel } from '../../../../../lib/foco.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { auditar } from '../../../../../lib/autenticacion/auditoria.ts';
import { autorDelCambio } from '../../../../../lib/autorizacion/sesion.ts';
import { conIdentidad } from '../../../../../lib/datos/capa.ts';
import { revocarConexion } from '../../../../../lib/mcp/autorizacion.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(peticion: Request, ctx: RouteContext<'/api/panel-mcp/conexiones/[id]'>): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return rechazo('no_encontrado');
  return conIdentidad(async (db) => {
    const cortada = await revocarConexion(db, {
      orgId: contexto.orgEfectiva,
      cuentaIds: cuentasDelPanel(contexto.cuentas).map((c) => c.id),
      conexionId: id,
      revocadaPor: autorDelCambio(contexto),
    });
    if (!cortada) return rechazo('no_encontrado');
    await auditar(db, {
      accion: 'mcp_conexion_revocada',
      usuarioId: contexto.usuarioId,
      orgId: contexto.orgEfectiva,
      detalle: { conexion: id },
    });
    return ok({ desconectada: true });
  });
}
