// Las instrucciones y skills de los agentes, en el panel de ARIA (Paso 2): la lista y la subida de un `.md`.
//
// Sólo ARIA (`mcp.administrar`, que en el catálogo tiene sólo el superadministrador, y desde la plataforma): el
// método de ARIA no lo ve ningún cliente. La empresa que se mira es la de la sesión (se cambia con el selector de la
// barra); se puede subir el BASE (para todos), el de esa EMPRESA o el de una de sus CUENTAS. Sin tocar código ni
// redesplegar: la versión nueva es la que recibe el agente en su próxima corrida.

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { SIN_SECCION, esDeLaPrincipal } from '../../../../../lib/autorizacion/secciones.ts';
import { auditar } from '../../../../../lib/autenticacion/auditoria.ts';
import { conIdentidad } from '../../../../../lib/datos/capa.ts';
import { documentosDelPanel, subirVersion, type TipoDeDocumento } from '../../../../../lib/mcp/documentos.ts';
import { agentesConDocumentos } from '../../../../../lib/mcp/panelDeDocumentos.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.administrar'], SIN_SECCION);
  if (contexto instanceof Response) return contexto;
  if (!esDeLaPrincipal(contexto)) return rechazo('no_encontrado');
  const cuenta = new URL(peticion.url).searchParams.get('cuentaId');
  const cuentaId = cuenta && UUID.test(cuenta) && contexto.cuentas.visibles.some((c) => c.id === cuenta) ? cuenta : null;
  const r = await conIdentidad(async (db) => ({
    agentes: await agentesConDocumentos(db),
    documentos: await documentosDelPanel(db, { orgId: contexto.orgEfectiva, cuentaId }),
  }));
  return ok({
    ...r,
    empresa: { id: contexto.orgEfectiva, nombre: contexto.organizacion.nombre },
    cuentas: contexto.cuentas.visibles.map((c) => ({ id: c.id, nombre: c.nombre, esPorOmision: c.esPorOmision })),
    cuentaId,
  });
}

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.administrar'], SIN_SECCION);
  if (contexto instanceof Response) return contexto;
  if (!esDeLaPrincipal(contexto)) return rechazo('no_encontrado');
  let c: Record<string, unknown>;
  try {
    c = (await peticion.json()) as Record<string, unknown>;
  } catch {
    return rechazo('peticion_invalida');
  }
  const alcance = c.alcance;
  if (alcance !== 'base' && alcance !== 'organizacion' && alcance !== 'cuenta') return rechazo('peticion_invalida', 'Falta el alcance.');
  // La sesión es una para todas las pestañas: si se cambió de empresa en otra, ésta todavía muestra la vieja. Lo de una
  // empresa o una cuenta se escribe sólo si la pantalla dice la misma que la sesión.
  if (alcance !== 'base' && c.orgId !== contexto.orgEfectiva) {
    return rechazo('version_desactualizada', 'La empresa que estás mirando cambió en otra pestaña: vuelve a cargar esta antes de seguir.');
  }
  let cuentaId: string | null = null;
  if (alcance === 'cuenta') {
    if (typeof c.cuentaId !== 'string' || !contexto.cuentas.visibles.some((x) => x.id === c.cuentaId)) {
      return rechazo('no_encontrado', 'Esa cuenta no es de la empresa que estás mirando.');
    }
    cuentaId = c.cuentaId;
  }
  if (typeof c.agente !== 'string' || typeof c.tipo !== 'string' || typeof c.nombre !== 'string' || typeof c.contenido !== 'string') {
    return rechazo('peticion_invalida', 'Faltan el agente, el tipo, el nombre o el contenido.');
  }
  const versionEsperada = c.versionEsperada === null || c.versionEsperada === undefined ? null : Number(c.versionEsperada);
  if (versionEsperada !== null && !Number.isInteger(versionEsperada)) return rechazo('peticion_invalida');
  return conIdentidad(async (db) => {
    const r = await subirVersion(db, {
      agente: c.agente as string,
      tipo: c.tipo as TipoDeDocumento,
      nombre: (c.nombre as string).trim().toLowerCase(),
      orgId: alcance === 'base' ? null : contexto.orgEfectiva,
      cuentaId,
      contenido: c.contenido as string,
      versionEsperada,
      // La FK de la versión es a la persona: la de ARIA, que es quien sube, aunque mire otra empresa.
      autor: contexto.usuarioId,
      nota: typeof c.nota === 'string' ? c.nota : null,
    });
    if (r.tipo === 'invalido') return rechazo('peticion_invalida', r.motivo);
    if (r.tipo === 'conflicto') {
      return rechazo('version_desactualizada', `Alguien subió otra versión mientras tanto (la vigente es la ${r.vigente}). Vuelve a cargar y revisa.`);
    }
    await auditar(db, {
      accion: 'mcp_documento_cambiado',
      usuarioId: contexto.usuarioId,
      orgId: contexto.orgPropia,
      detalle: { documento: r.documentoId },
    });
    return ok({ documentoId: r.documentoId, version: r.version }, 201);
  });
}
