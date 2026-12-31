// Pedirle algo al Funnel Builder o al Copywriter desde Actividad (2026-12-28): cambios en una pieza, anuncios nuevos, o
// volver a arrancar (o descartar) un pedido que no llegó a terminar. Lo hace quien ve la actividad: ARIA, la empresa y, en su panel, el
// cliente final sobre los leads de su cuenta. Y otra versión del Research o de la Estrategia (2026-12-31): el lead que es un
// comprador vive en la cuenta de quien le vendió, así que el comprador no la puede pedir sobre lo que le hicieron a él. El trabajo es de `pedir` (`lib/mcp/pedidos.ts`), con el ámbito de la sesión.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ambitoDe } from '../../../../lib/autorizacion/ambito.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { pedir } from '../../../../lib/mcp/pedidos.ts';
import { veLaActividad } from '../../../../lib/panelMcp/alcance.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

/* Pone la etiqueta en GHL, con reintentos. */
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIPOS = ['cambios', 'anuncios_nuevos', 'version', 'reintentar', 'descartar'] as const;
const LARGO_DE_LA_NOTA = 2_000;

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (!veLaActividad(contexto)) return rechazo('sin_permiso', 'Esto lo hacen ARIA y la administración de la empresa.');

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  const c = (typeof cuerpo === 'object' && cuerpo !== null ? cuerpo : {}) as Record<string, unknown>;
  const tipo = TIPOS.find((t) => t === c.tipo);
  if (!tipo || typeof c.agente !== 'string' || typeof c.contactoId !== 'string' || !UUID.test(c.contactoId)) return rechazo('peticion_invalida', 'Falta qué pedir.');
  const secciones = c.secciones === undefined ? [] : c.secciones;
  if (!Array.isArray(secciones) || secciones.length > 12 || secciones.some((s) => typeof s !== 'string')) return rechazo('peticion_invalida', 'Elige qué quieres que cambie.');
  if (c.nota !== undefined && c.nota !== null && typeof c.nota !== 'string') return rechazo('peticion_invalida', 'La nota tiene que ser texto.');
  const nota = typeof c.nota === 'string' ? c.nota.trim() : '';
  if (nota.length > LARGO_DE_LA_NOTA) return rechazo('peticion_invalida', `La nota pasa de ${LARGO_DE_LA_NOTA} caracteres.`);

  const r = await pedir(ambitoDe(contexto, PANTALLA), {
    contactoId: c.contactoId, agente: c.agente, tipo, secciones: secciones as string[], nota: nota === '' ? null : nota, usuarioId: contexto.usuarioId,
  });
  if (r.tipo === 'no_existe') return rechazo('no_encontrado');
  if (r.tipo === 'invalido') return rechazo('peticion_invalida', r.detalle);
  if (r.tipo === 'trabajando' && r.quien) {
    return ok({ pedido: false, texto: `${r.quien === 'research' ? 'Research' : 'Estratega'} está trabajando en este cliente, y los dos no se rehacen a la vez. Espera a que termine y vuelve a pedirlo.` });
  }
  if (r.tipo === 'trabajando') return ok({ pedido: false, texto: 'El agente está trabajando en este cliente. Espera a que termine y vuelve a pedirlo.' });
  if (r.tipo === 'en_camino' && tipo === 'descartar') return ok({ pedido: false, texto: 'El agente ya está por arrancar y no se puede frenar. Si en 5 minutos no empezó, descártalo.' });
  if (r.tipo === 'en_camino') return ok({ pedido: false, texto: 'Ya hay un pedido esperando a que el agente arranque. Cuando termine, manda éste.' });
  if (r.tipo === 'descartado') return ok({ pedido: false, descartado: true, texto: 'Descartado.' });
  return ok({ pedido: true, etiqueta: r.etiqueta });
}
