// El onboarding del comprador de una empresa (tanda F del nivel 2, 2026-12-17): la API de la página pública
// `app.ariaia.com/onboarding/[token]`.
//
//   GET  → lo que la página necesita: el nombre del lead, el borrador y si ya lo envió;
//   PUT  → guarda el borrador;
//   POST → envía: valida todo, guarda la ficha de cliente 2, escribe los campos en GHL y suma `research-iniciar`.
//
// No hay sesión: lo abre el comprador desde el enlace que le manda el Brief. Su autenticación es el TOKEN, firmado con
// una clave derivada de la maestra (`lib/onboarding/token.ts`): lleva la empresa, la cuenta y el contacto, y la firma se
// compara acá con `timingSafeEqual` antes de tocar nada. Un token inventado o cambiado es un 404, igual que uno de un
// lead que ya no existe: la respuesta no dice cuál de los dos.

import { timingSafeEqual } from 'node:crypto';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { firmasDelToken } from '../../../../lib/onboarding/token.ts';
import { abrirElOnboarding, enviarElOnboarding, guardarElBorrador } from '../../../../lib/onboarding/enviar.ts';

/** En BYTES: la base mide en bytes. Las respuestas limpias tienen su propio tope (`TOPE_DE_LAS_RESPUESTAS`). */
const TOPE_DEL_CUERPO = 400_000;

/* Enviar escribe en GHL (los campos y la etiqueta, con un reintento). El navegador espera un poco más que esto. */
export const maxDuration = 120;

/** El segmento de la ruta. Escrito a mano y no con `RouteContext`: así no depende de los tipos que genera `next`. */
type ContextoDelToken = { params: Promise<{ token: string }> };

/** El portón: la firma del token, comparada en tiempo constante. */
function tokenValido(token: string): boolean {
  const f = firmasDelToken(token);
  if (!f || f.esperada.length !== f.dada.length) return false;
  return timingSafeEqual(f.esperada, f.dada);
}

async function cuerpoDe(peticion: Request): Promise<{ respuestas: unknown } | Response> {
  const texto = await peticion.text();
  if (Buffer.byteLength(texto, 'utf8') > TOPE_DEL_CUERPO) return rechazo('cuerpo_demasiado_grande');
  try {
    const c = JSON.parse(texto) as { respuestas?: unknown } | null;
    return { respuestas: c?.respuestas ?? null };
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
}

export async function GET(_peticion: Request, ctx: ContextoDelToken): Promise<Response> {
  const { token } = await ctx.params;
  if (!tokenValido(token)) return rechazo('no_encontrado');
  const abierto = await abrirElOnboarding(token);
  if (!abierto) return rechazo('no_encontrado');
  return ok(abierto);
}

export async function PUT(peticion: Request, ctx: ContextoDelToken): Promise<Response> {
  const { token } = await ctx.params;
  if (!tokenValido(token)) return rechazo('no_encontrado');
  const c = await cuerpoDe(peticion);
  if (c instanceof Response) return c;
  if (!(await guardarElBorrador(token, c.respuestas))) return rechazo('no_encontrado');
  return ok({ guardado: true });
}

export async function POST(peticion: Request, ctx: ContextoDelToken): Promise<Response> {
  const { token } = await ctx.params;
  if (!tokenValido(token)) return rechazo('no_encontrado');
  const c = await cuerpoDe(peticion);
  if (c instanceof Response) return c;
  const r = await enviarElOnboarding(token, c.respuestas);
  if (r.tipo === 'no_existe') return rechazo('no_encontrado');
  if (r.tipo === 'muy_seguido') return rechazo('demasiados_intentos', 'Ya lo recibimos hace un momento. Si quieres volver a enviarlo, espera un minuto.');
  // Un 200 y no un 422: lo que falta es una respuesta para la persona, no un rechazo, y `pedir(` sólo trae el cuerpo
  // de las respuestas que salen bien.
  if (r.tipo === 'invalido') return ok({ enviado: false, errores: r.errores });
  // Al comprador no se le dice si GHL falló: sus respuestas quedaron guardadas, y eso lo ve el equipo en el panel.
  return ok({ enviado: true });
}
