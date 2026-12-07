// Una versión de un documento de un agente, en el panel de ARIA (Paso 2): su texto, y restaurarla.
//
// El texto viaja como un campo JSON y la pantalla lo muestra como texto plano: un `.md` con HTML adentro nunca se
// dibuja. Restaurar es subir una versión nueva con el texto de ésta (la historia no se reescribe). Publicar un borrador
// (el de la IA, Paso 3) es lo único que cambia una versión: su estado. Sólo ARIA.

import { exigir } from '../../../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../../../lib/autorizacion/respuesta.ts';
import { SIN_SECCION, esDeLaPrincipal } from '../../../../../../lib/autorizacion/secciones.ts';
import { auditar } from '../../../../../../lib/autenticacion/auditoria.ts';
import { conIdentidad } from '../../../../../../lib/datos/capa.ts';
import { contenidoDe, partir, publicarBorrador, quitarMarcadores, restaurar } from '../../../../../../lib/mcp/documentos.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(peticion: Request, ctx: RouteContext<'/api/panel-mcp/aria/versiones/[id]'>): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.administrar'], SIN_SECCION);
  if (contexto instanceof Response) return contexto;
  if (!esDeLaPrincipal(contexto)) return rechazo('no_encontrado');
  const { id } = await ctx.params;
  if (!UUID.test(id)) return rechazo('no_encontrado');
  const v = await conIdentidad((db) => contenidoDe(db, id));
  if (!v) return rechazo('no_encontrado');
  // Cuánto mide cada parte de lo que recibe el agente, para ver si un documento se parte demasiado.
  const partes = partir(quitarMarcadores(v.contenido)).map((p) => p.length);
  return ok({ ...v, partes });
}

export async function POST(peticion: Request, ctx: RouteContext<'/api/panel-mcp/aria/versiones/[id]'>): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.administrar'], SIN_SECCION);
  if (contexto instanceof Response) return contexto;
  if (!esDeLaPrincipal(contexto)) return rechazo('no_encontrado');
  const { id } = await ctx.params;
  if (!UUID.test(id)) return rechazo('no_encontrado');
  return conIdentidad(async (db) => {
    const r = await restaurar(db, id, contexto.usuarioId);
    if (r.tipo === 'invalido') return rechazo('no_encontrado', r.motivo);
    if (r.tipo === 'conflicto') return rechazo('version_desactualizada');
    await auditar(db, { accion: 'mcp_documento_cambiado', usuarioId: contexto.usuarioId, orgId: contexto.orgPropia, detalle: { documento: r.documentoId } });
    return ok({ documentoId: r.documentoId, version: r.version });
  });
}

/** Publicar un borrador: desde ahí es lo que recibe el agente. */
export async function PATCH(peticion: Request, ctx: RouteContext<'/api/panel-mcp/aria/versiones/[id]'>): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.administrar'], SIN_SECCION);
  if (contexto instanceof Response) return contexto;
  if (!esDeLaPrincipal(contexto)) return rechazo('no_encontrado');
  const { id } = await ctx.params;
  if (!UUID.test(id)) return rechazo('no_encontrado');
  return conIdentidad(async (db) => {
    const r = await publicarBorrador(db, id);
    if (r.tipo === 'invalido') return rechazo('peticion_invalida', r.motivo);
    if (r.tipo === 'conflicto') {
      return rechazo('version_desactualizada', `Hay una versión más nueva (la ${r.vigente}): publicar este borrador no cambiaría lo que recibe el agente.`);
    }
    await auditar(db, { accion: 'mcp_documento_cambiado', usuarioId: contexto.usuarioId, orgId: contexto.orgPropia, detalle: { documento: r.documentoId } });
    return ok({ documentoId: r.documentoId, version: r.version });
  });
}
