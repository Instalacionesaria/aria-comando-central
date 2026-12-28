// Un tope a cada llamada a GoHighLevel.

import type { FalloDeGhl } from './cliente.ts';

/** Cuánto se espera a GHL en cada llamada. `pedirExterno` espera 240 s, y una sola colgada se llevaría la petición entera
 *  sin reintento y sin anotar qué pasó, quizá con `compro` ya quitada. */
export const TOPE_DE_GHL_MS = 15_000;

/** La llamada, o un `sin_respuesta` al llegar al tope. No la cancela: si GHL la completa después, el envío siguiente lo ve. */
export async function conTope<T>(llamada: Promise<T>, tope = TOPE_DE_GHL_MS): Promise<T | { tipo: 'fallo'; fallo: FalloDeGhl }> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const vencida = new Promise<{ tipo: 'fallo'; fallo: FalloDeGhl }>((listo) => {
    reloj = setTimeout(() => listo({ tipo: 'fallo', fallo: { tipo: 'sin_respuesta', causa: `GoHighLevel no respondió en ${tope / 1000} s` } }), tope);
  });
  try {
    return await Promise.race([llamada, vencida]);
  } finally {
    clearTimeout(reloj);
  }
}
