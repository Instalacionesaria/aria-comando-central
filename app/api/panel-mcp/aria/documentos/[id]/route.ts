// Un documento de un agente, en el panel de ARIA (Paso 2): su historia de versiones, y borrarlo.
//
// Borrar no borra nada: el documento deja de entregarse y el agente vuelve a recibir el siguiente (el de la empresa o
// el base de ARIA). La historia queda, y subir otra versión lo devuelve. Sólo ARIA (`mcp.administrar`).

import { exigir } from '../../../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../../../lib/autorizacion/respuesta.ts';
import { SIN_SECCION, esDeLaPrincipal } from '../../../../../../lib/autorizacion/secciones.ts';
import { auditar } from '../../../../../../lib/autenticacion/auditoria.ts';
import { conIdentidad } from '../../../../../../lib/datos/capa.ts';
import { borrarDocumento, versionesDe } from '../../../../../../lib/mcp/documentos.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(peticion: Request, ctx: RouteContext<'/api/panel-mcp/aria/documentos/[id]'>): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.administrar'], SIN_SECCION);
  if (contexto instanceof Response) return contexto;
  if (!esDeLaPrincipal(contexto)) return rechazo('no_encontrado');
  const { id } = await ctx.params;
  if (!UUID.test(id)) return rechazo('no_encontrado');
  const versiones = await conIdentidad((db) => versionesDe(db, id));
  return ok({ versiones });
}

export async function DELETE(peticion: Request, ctx: RouteContext<'/api/panel-mcp/aria/documentos/[id]'>): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.administrar'], SIN_SECCION);
  if (contexto instanceof Response) return contexto;
  if (!esDeLaPrincipal(contexto)) return rechazo('no_encontrado');
  const { id } = await ctx.params;
  if (!UUID.test(id)) return rechazo('no_encontrado');
  return conIdentidad(async (db) => {
    if (!(await borrarDocumento(db, id))) return rechazo('no_encontrado');
    await auditar(db, { accion: 'mcp_documento_cambiado', usuarioId: contexto.usuarioId, orgId: contexto.orgPropia, detalle: { documento: id } });
    return ok({ borrado: true });
  });
}
