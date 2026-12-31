// La activación del Welcome de un comprador (tanda G del nivel 2, 2026-12-18): la API de la página pública
// `app.ariaia.com/welcome/activar/[token]`, el enlace que el Brief pone en la ficha de cliente 1.
//
//   GET  → el estado del enlace: inválido (404), nuevo (el nombre y el correo del lead, y la empresa que le vendió) o
//          ya activado;
//   POST → la primera vez: crea su cuenta de nivel 3, su usuario y el vínculo con el lead, y ABRE LA SESIÓN como el
//          login (la misma cookie). Responde el destino, `/welcome`.
//
// No hay sesión: es la puerta por la que el comprador consigue la suya. Su autenticación es el TOKEN del enlace, el de
// F1 (`lib/onboarding/token.ts`), firmado con una clave derivada de la maestra: la firma se compara acá con
// `timingSafeEqual`, con las longitudes antes, y un token inventado o cambiado es un 404 antes de tocar la base. Todo lo
// demás está en `lib/welcome/activar.ts`, que abre el contexto de la empresa del token para leer al lead.
//
// El POST crea una sesión, así que verifica el origen, como el login (`verificarOrigen`): sin eso, otra página podría
// activar el enlace de alguien con una contraseña que eligió ella.
//
// ADR-0407: nada de esta ruta registra el cuerpo. La contraseña sólo pasa por `hashear`.

import { timingSafeEqual } from 'node:crypto';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { verificarOrigen } from '../../../../../lib/autorizacion/portero.ts';
import { serializarCookieSesion } from '../../../../../lib/autorizacion/cookie.ts';
import { direccionDeOrigen } from '../../../../../lib/autenticacion/direccion.ts';
import { firmasDelToken } from '../../../../../lib/onboarding/token.ts';
import { DESTINO_DEL_WELCOME, activar, estadoDeLaActivacion } from '../../../../../lib/welcome/activar.ts';

/** En BYTES. Un correo, dos contraseñas y nada más. */
const TOPE_DEL_CUERPO = 4_000;

/** El segmento de la ruta. Escrito a mano y no con `RouteContext`: así no depende de los tipos que genera `next`. */
type ContextoDelToken = { params: Promise<{ token: string }> };

/** El portón: la firma del token, comparada en tiempo constante. */
function tokenValido(token: string): boolean {
  const f = firmasDelToken(token);
  if (!f || f.esperada.length !== f.dada.length) return false;
  return timingSafeEqual(f.esperada, f.dada);
}

export async function GET(_peticion: Request, ctx: ContextoDelToken): Promise<Response> {
  const { token } = await ctx.params;
  if (!tokenValido(token)) return rechazo('no_encontrado');
  const estado = await estadoDeLaActivacion(token);
  if (estado.tipo === 'invalido') return rechazo('no_encontrado');
  if (estado.tipo === 'ya_activado') return ok({ estado: 'ya_activado', destino: DESTINO_DEL_WELCOME });
  return ok({ estado: 'nuevo', nombre: estado.nombre, correo: estado.correo, empresa: estado.empresa });
}

export async function POST(peticion: Request, ctx: ContextoDelToken): Promise<Response> {
  const origenMal = verificarOrigen(peticion);
  if (origenMal) return origenMal;
  const { token } = await ctx.params;
  if (!tokenValido(token)) return rechazo('no_encontrado');

  const texto = await peticion.text();
  if (Buffer.byteLength(texto, 'utf8') > TOPE_DEL_CUERPO) return rechazo('cuerpo_demasiado_grande');
  let cuerpo: { correo?: unknown; contrasena?: unknown; repetida?: unknown; tema?: unknown } | null;
  try {
    cuerpo = JSON.parse(texto) as typeof cuerpo;
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }

  const r = await activar(
    token,
    { correo: cuerpo?.correo, contrasena: cuerpo?.contrasena, repetida: cuerpo?.repetida, tema: cuerpo?.tema },
    { ip: direccionDeOrigen(peticion), userAgent: peticion.headers.get('user-agent') },
  );
  switch (r.tipo) {
    case 'invalido':
      return rechazo('no_encontrado');
    case 'demasiados_intentos':
      return rechazo('demasiados_intentos', 'Hubo demasiados intentos con este enlace. Espera unos minutos y vuelve a intentarlo.');
    // Un 200 y no un rechazo: son respuestas para la persona (la página las muestra), y `pedir(` sólo trae el cuerpo de
    // las respuestas que salen bien.
    case 'ya_activado':
      return ok({ activado: false, estado: 'ya_activado', destino: DESTINO_DEL_WELCOME });
    case 'ya_tiene_usuario':
      return ok({ activado: false, estado: 'ya_tiene_usuario' });
    case 'correo_invalido':
      return ok({ activado: false, estado: 'correo_invalido', motivo: 'Escribe un correo válido.' });
    case 'contrasena_invalida':
      return ok({ activado: false, estado: 'contrasena_invalida', motivo: r.motivo });
    case 'activado': {
      const respuesta = ok({ activado: true, estado: r.estado, destino: DESTINO_DEL_WELCOME });
      // La misma cookie que el login, serializada a mano con sus atributos (`lib/autorizacion/cookie.ts`).
      respuesta.headers.append('set-cookie', serializarCookieSesion(r.tokenDeSesion));
      return respuesta;
    }
  }
}
