// El Welcome del comprador, con sesión (tanda G del nivel 2, piezas G2 y G3, 2026-12-18): la API de
// `app.ariaia.com/welcome`.
//
//   GET  → lo que la página necesita: el nombre del lead, el borrador, el prerrelleno de la ficha 1 con los pasos ya
//          confirmados, y si ya lo envió (solo lectura). ARIA y la empresa, cuando entran a un cliente, reciben el de ese
//          cliente con `mirando: true`: la página lo muestra sin poder editarlo;
//   PUT  → guarda el borrador y los pasos confirmados;
//   POST → envía: valida todo, guarda la ficha de cliente 2, escribe los campos en GHL y suma `research-iniciar` (una vez).
//   PATCH → suma a la sesión el Welcome de un enlace de activación cuyo correo ya era usuario (`vincularConSesion`): el
//          cuerpo trae SÓLO el token del enlace, firmado (`leerElToken` compara la firma en tiempo constante). Lo puede
//          hacer un cliente final de la empresa que vendió, con el correo del lead; cualquier otro, no.
//
// Pasa por el portero como cualquier pantalla (`welcome`, con `mcp.usar`, la capacidad del cliente final). El DESTINO —la
// empresa, la cuenta vendedora y el lead— sale SÓLO del vínculo de la sesión (`vinculoDeLaSesion`): el cuerpo trae las
// respuestas y nada más, y un id que mande el navegador no se lee. Sin vínculo es un 404, igual que una empresa o una
// cuenta vendedora que ya no están activas, o un lead borrado: la respuesta no dice cuál.
//
// No abre el contexto acá: lo abre `lib/onboarding/enviar.ts` con el ámbito de la cuenta VENDEDORA, que no es la de la
// sesión (la sesión es la cuenta de nivel 3 del comprador). Lo afirma `pruebas/codigo/10-arquitectura.test.ts`.

import { exigir } from '../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../lib/autorizacion/respuesta.ts';
import { abrirElOnboarding, enviarElOnboarding, guardarElBorrador } from '../../../lib/onboarding/enviar.ts';
import { vinculoDeLaSesion, welcomeDelClienteQueSeMira } from '../../../lib/welcome/vinculo.ts';
import { abrirElPanel, vincularConSesion } from '../../../lib/welcome/activar.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'welcome';

/* Enviar escribe en GHL (los campos y la etiqueta, con un reintento). El navegador espera un poco más que esto. */
export const maxDuration = 120;

/** En BYTES: la base mide en bytes. Las respuestas limpias tienen su propio tope (`TOPE_DE_LAS_RESPUESTAS`). */
const TOPE_DEL_CUERPO = 400_000;

const YA_ENVIADO = 'Ya enviaste tu Welcome y quedó guardado. Si necesitas cambiar algo, pídeselo a quien te vendió: lo reabre.';

async function cuerpoDe(peticion: Request): Promise<{ respuestas: unknown; confirmados: unknown } | Response> {
  const texto = await peticion.text();
  if (Buffer.byteLength(texto, 'utf8') > TOPE_DEL_CUERPO) return rechazo('cuerpo_demasiado_grande');
  try {
    const c = JSON.parse(texto) as { respuestas?: unknown; confirmados?: unknown } | null;
    return { respuestas: c?.respuestas ?? null, confirmados: c?.confirmados ?? null };
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
}

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  // El destino, SÓLO del vínculo de la sesión.
  const propio = await vinculoDeLaSesion(contexto);
  // Sin uno propio, el del cliente al que entraron ARIA o la empresa: para mirarlo, nunca para tocarlo.
  const d = propio ?? (await welcomeDelClienteQueSeMira(contexto));
  if (!d) return rechazo('no_encontrado');
  const abierto = await abrirElOnboarding(d);
  if (!abierto) return rechazo('no_encontrado');
  // Lo envió y su panel sigue cerrado (el envío se cortó entre una base y la otra): se abre acá. La página pide esto apenas
  // termina de enviar, así que casi nunca se nota.
  if (propio && contexto.welcomePendiente && abierto.enviado) await abrirElPanel(propio);
  return ok(propio ? abierto : { ...abierto, mirando: true });
}

export async function PUT(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  // El destino, SÓLO del vínculo de la sesión.
  const d = await vinculoDeLaSesion(contexto);
  if (!d) return rechazo('no_encontrado');
  const c = await cuerpoDe(peticion);
  if (c instanceof Response) return c;
  const r = await guardarElBorrador(d, c.respuestas, c.confirmados);
  if (r === 'no_existe') return rechazo('no_encontrado');
  if (r === 'solo_lectura') return rechazo('solo_lectura', YA_ENVIADO);
  return ok({ guardado: true });
}

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  // El destino, SÓLO del vínculo de la sesión.
  const d = await vinculoDeLaSesion(contexto);
  if (!d) return rechazo('no_encontrado');
  const c = await cuerpoDe(peticion);
  if (c instanceof Response) return c;
  const r = await enviarElOnboarding(d, c.respuestas);
  if (r.tipo === 'no_existe') return rechazo('no_encontrado');
  if (r.tipo === 'solo_lectura') return rechazo('solo_lectura', YA_ENVIADO);
  if (r.tipo === 'muy_seguido') return rechazo('demasiados_intentos', 'Ya lo recibimos hace un momento. Si quieres volver a enviarlo, espera un minuto.');
  // Un 200 y no un 422: lo que falta es una respuesta para la persona, no un rechazo, y `pedir(` sólo trae el cuerpo
  // de las respuestas que salen bien.
  if (r.tipo === 'invalido') return ok({ enviado: false, errores: r.errores });
  // Desde acá usa su panel (159). Si esto falla, sus respuestas ya están guardadas: lo abre el GET de arriba.
  try {
    await abrirElPanel(d);
  } catch {
    /* Ver el GET. */
  }
  // Al comprador no se le dice si GHL falló: sus respuestas quedaron guardadas, y eso lo ve el equipo en el panel.
  return ok({ enviado: true });
}

/** Un token de activación es corto: lo que pase de esto no es un token. */
const TOPE_DEL_VINCULO = 2_000;

export async function PATCH(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const texto = await peticion.text();
  if (Buffer.byteLength(texto, 'utf8') > TOPE_DEL_VINCULO) return rechazo('cuerpo_demasiado_grande');
  let token: unknown;
  try {
    token = (JSON.parse(texto) as { token?: unknown } | null)?.token;
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  if (typeof token !== 'string' || token === '') return rechazo('no_encontrado');
  // El destino sale del TOKEN firmado, y el usuario y su empresa, de la sesión: `vincularConSesion` exige que coincidan.
  const r = await vincularConSesion(token, contexto);
  if (r.tipo === 'invalido') return rechazo('no_encontrado');
  // Un 200 y no un rechazo: son respuestas para la persona (la página las muestra).
  if (r.tipo === 'vinculado') return ok({ vinculado: true, destino: '/welcome' });
  return ok({ vinculado: false, estado: r.tipo });
}
