// Los clientes de la empresa que se está mirando (el nivel 3), para el menú de clientes de la barra del panel (2026-12-23). Los ven
// ARIA y la empresa; el cliente final no: recibe 403. Entrar a uno es `PATCH /api/auth/cliente`, que ya existía.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { clientesDelPanel, empresasDelPanel } from '../../../../lib/panelMcp/clientes.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (contexto.cuentas.limitado) return rechazo('sin_permiso', 'La lista de clientes la ven ARIA y la empresa.');
  // Con `?avance=empresas`, además, las empresas de ARIA con el suyo y el de sus clientes (Escala › Clientes, 2026-12-31). Cruza
  // organizaciones: pide lo mismo que la lista de empresas, no sólo estar en ARIA.
  const conEmpresas = new URL(peticion.url).searchParams.get('avance') === 'empresas' && contexto.organizacion.esPrincipal && contexto.permisos.has('organizaciones.listar');
  return ok({ clientes: await clientesDelPanel(contexto), ...(conEmpresas ? { empresas: await empresasDelPanel() } : {}) });
}
