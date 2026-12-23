// Lo que muestra la pantalla `/conectar/<id>` del ARIA MCP (Paso 1): quién pide la conexión, a dónde vuelve, qué
// cuentas puede conectar la persona y si le va a pedir el código del segundo factor. Con sesión: es la persona
// que aprueba. Las cuentas son las que ve su sesión, activas y con su subcuenta de GoHighLevel vinculada; para el
// equipo de ARIA, las de la empresa que está mirando (se cambia con el selector).

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
// Las mismas cuentas que muestra el panel: con un cliente abierto, sólo la suya (2026-12-23).
import { cuentasDelPanel } from '../../../../../lib/foco.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../../lib/datos/capa.ts';
import { cuentasConectables, leerPedido, secretoDelSegundoFactor } from '../../../../../lib/mcp/autorizacion.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(peticion: Request, ctx: RouteContext<'/api/oauth/pedido/[id]'>): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return rechazo('no_encontrado');
  const r = await conIdentidad(async (db) => {
    const pedido = await leerPedido(db, id);
    if (!pedido) return null;
    return {
      ...pedido,
      cuentas: await cuentasConectables(db, contexto.orgEfectiva, cuentasDelPanel(contexto.cuentas)),
      pideCodigo: (await secretoDelSegundoFactor(db, contexto.usuarioId)) !== null,
    };
  });
  if (!r) return rechazo('no_encontrado', 'El pedido de conexión venció o ya se usó. Vuelve a conectar desde GoHighLevel.');
  return ok({ ...r, empresa: contexto.organizacion.nombre, aNombreDelCliente: contexto.mirandoOtraOrganizacion });
}
