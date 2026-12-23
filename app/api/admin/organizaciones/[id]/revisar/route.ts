// «Revisar» de la lista de empresas (2026-12-23): si una empresa, o un cliente suyo, tiene todo conectado, sin entrar a
// ella. Sólo la plataforma: `organizaciones.listar`, la misma capacidad que muestra la lista. No escribe nada.
//
// La empresa sale de la dirección y la cuenta se busca DENTRO de ella; lo de negocio se lee con el ámbito de esa sola
// cuenta. Qué se comprueba es lo mismo que en el panel de la empresa (`lib/panelMcp/requisitos.ts`).

import { exigir } from '../../../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../../../lib/datos/capa.ts';
import { conOrganizacion } from '../../../../../../lib/datos/contexto.ts';
import { ambitoDeUnCliente } from '../../../../../../lib/negocio/ambitoDelCliente.ts';
import { loDeLaCuenta } from '../../../../../../lib/panelMcp/actividad.ts';
import { requisitosDeLaCuenta } from '../../../../../../lib/panelMcp/requisitos.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'empresas';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sin `cuentaId`, la de la empresa. */
export async function POST(peticion: Request, ctx: RouteContext<'/api/admin/organizaciones/[id]/revisar'>): Promise<Response> {
  const contexto = await exigir(peticion, ['organizaciones.listar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (!contexto.esRolDePlataforma) return rechazo('sin_permiso');
  const { id: orgId } = await ctx.params;
  if (!UUID.test(orgId)) return rechazo('no_encontrado');

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  const cuentaId = (cuerpo as { cuentaId?: unknown } | null)?.cuentaId ?? null;
  if (cuentaId !== null && (typeof cuentaId !== 'string' || !UUID.test(cuentaId))) return rechazo('no_encontrado');

  const fila = await conIdentidad((db) =>
    db
      .selectFrom('cuentas')
      .select(['id', 'nombre', 'es_por_omision'])
      .where('org_id', '=', orgId)
      .where('estado', '<>', 'baja')
      .$if(cuentaId === null, (q) => q.where('es_por_omision', '=', true))
      .$if(cuentaId !== null, (q) => q.where('id', '=', cuentaId as string))
      .executeTakeFirst(),
  );
  if (!fila) return rechazo('no_encontrado');
  const cuenta = { id: fila.id, nombre: fila.nombre, esPorOmision: fila.es_por_omision };
  const negocio = await conOrganizacion(ambitoDeUnCliente(orgId, cuenta.id), () =>
    cuenta.esPorOmision ? loDeLaCuenta(cuenta.id) : loDeLaCuenta(cuenta.id, cuenta.id),
  );
  return ok({ cuentaId: cuenta.id, requisitos: await requisitosDeLaCuenta(orgId, cuenta, negocio, !cuenta.esPorOmision) });
}
