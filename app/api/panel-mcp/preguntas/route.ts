// Las preguntas del Welcome de la empresa (panel de ARIA MCP, nivel 2, 2026-12-22; migración 149).
//
// GET: lo que la empresa ajustó de las 50 preguntas de su plantilla. Lo ven ARIA y la empresa; el cliente final no: es la configuración
//      de su formulario, no el suyo.
// PUT: reemplaza los ajustes. Con `cuentas.editar`, como la página de captación. Siempre los de la empresa que la sesión
//      está mirando: el cuerpo no trae ningún id.
//
// La principal es «no encontrada»: el Welcome de ARIA es otro (`lib/panelMcp/preguntas.ts`).

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { auditarAdministracion } from '../../../../lib/autenticacion/auditoria.ts';
import { plantillaDe } from '../../../../lib/onboarding/plantillas.ts';
import { validarAjustes } from '../../../../lib/onboarding/preguntasDeLaEmpresa.ts';
import { guardarPreguntas, preguntasDeLaOrganizacion } from '../../../../lib/panelMcp/preguntas.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

/** En bytes: las 50 con su texto más largo entran de sobra. */
const TOPE_DEL_CUERPO = 60_000;

const SOLO_LA_EMPRESA = 'Esto lo hacen ARIA y la administración de la empresa.';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (contexto.cuentas.limitado) return rechazo('sin_permiso', SOLO_LA_EMPRESA);
  const ajustes = await conIdentidad((db) => preguntasDeLaOrganizacion(db, contexto.orgEfectiva));
  if (!ajustes) return rechazo('no_encontrado');
  return ok({ ajustes, puedeEditar: contexto.permisos.has('cuentas.editar') });
}

export async function PUT(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['cuentas.editar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (contexto.cuentas.limitado) return rechazo('sin_permiso', SOLO_LA_EMPRESA);

  const texto = await peticion.text();
  if (Buffer.byteLength(texto, 'utf8') > TOPE_DEL_CUERPO) return rechazo('cuerpo_demasiado_grande');
  let cuerpo: { ajustes?: unknown } | null;
  try {
    cuerpo = JSON.parse(texto) as { ajustes?: unknown } | null;
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  const leido = validarAjustes(cuerpo?.ajustes, plantillaDe(false));
  if ('error' in leido) return rechazo('peticion_invalida', leido.error);

  const guardado = await conIdentidad(async (db) => {
    if (!(await guardarPreguntas(db, contexto.orgEfectiva, leido.ajustes))) return false;
    await auditarAdministracion(db, { accion: 'organizacion_editada', actor: contexto.usuarioId, objetivo: contexto.orgEfectiva, orgId: contexto.orgEfectiva });
    return true;
  });
  if (!guardado) return rechazo('no_encontrado');
  return ok({ ajustes: leido.ajustes });
}
