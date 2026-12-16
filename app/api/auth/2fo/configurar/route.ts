// ADR-0301 — Toda operación llama al portero.
// ADR-0413 — Un usuario con un rol que exige segundo factor no obtiene sesión habilitada.
//
// Empieza el alta del segundo factor: devuelve el secreto para inscribir el dispositivo.
//
// Pide `NINGUNA` capacidad: es la salida de un estado, y si exigiera una capacidad quien no la
// tenga queda encerrado.
//
// ═══════════════════════════════════════════════════════════════════════════════
// UN FACTOR YA CONFIRMADO NO SE PISA (2026-12-16)
//
// Este comentario decía «solo alcanzable desde `debe_configurar_2fo`», y era falso: en `ESTADOS`
// una sesión `activa` vale `null`, que habilita TODA ruta (`lib/autorizacion/estados.ts`). Así
// que una sesión ya entrada podía llamar acá y el `upsert` dejaba `confirmado_el` en nulo: el
// segundo factor quedaba borrado sin pedir el código vigente, y aprobar una conexión del ARIA MCP
// —que lo pide si está confirmado— dejaba de pedirlo. Con una cookie robada alcanzaba.
//
// Ahora, si ya hay un factor confirmado, se rechaza. Rehacer un alta a medias (sin confirmar)
// sigue permitido: es el caso de quien perdió el teléfono a mitad de camino.
//
// ═══════════════════════════════════════════════════════════════════════════════
// EL SECRETO SE DEVUELVE UNA VEZ, Y SE GUARDA CIFRADO
//
// La respuesta de este endpoint es el único momento en que el secreto existe en claro fuera del
// dispositivo de la persona. Se guarda cifrado con la clave maestra (`08` § 10) y **no hay
// ninguna operación que lo vuelva a devolver**.
//
// Y `confirmado_el` queda en nulo: hasta que no se pruebe un código, este alta no cuenta. Es lo
// que hace que un alta abandonada no deje la cuenta en `pendiente_2fo` para siempre.
// ═══════════════════════════════════════════════════════════════════════════════

import { exigir, NINGUNA } from '../../../../../lib/autorizacion/portero.ts';
import { SIN_SECCION } from '../../../../../lib/autorizacion/secciones.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../../lib/datos/capa.ts';
import { cifrar } from '../../../../../lib/credenciales/cifrado.ts';
import { secretoNuevo } from '../../../../../lib/autenticacion/totp.ts';

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, NINGUNA, SIN_SECCION);
  if (contexto instanceof Response) return contexto;

  const secreto = secretoNuevo();

  const yaConfirmado = await conIdentidad(async (db) => {
    const previo = await db
      .selectFrom('usuarios_segundo_factor')
      .select('confirmado_el')
      .where('usuario_id', '=', contexto.usuarioId)
      .executeTakeFirst();
    if (previo?.confirmado_el) return true;

    // `on conflict` porque volver a empezar el alta es legítimo: alguien que perdió el
    // teléfono a mitad de camino tiene que poder rehacerlo. Lo que NO se puede es rehacerla
    // cuando ya está confirmada: lo corta el `select` de arriba y, por si se confirma entre
    // medio, el `where` del `on conflict`, que no toca una fila confirmada.
    const escritas = await db
      .insertInto('usuarios_segundo_factor')
      .values({
        usuario_id: contexto.usuarioId,
        secreto_cifrado: cifrar(secreto),
        confirmado_el: null,
      })
      .onConflict((oc) =>
        oc
          .column('usuario_id')
          .doUpdateSet({
            secreto_cifrado: cifrar(secreto),
            confirmado_el: null,
          })
          .where('usuarios_segundo_factor.confirmado_el', 'is', null),
      )
      .executeTakeFirst()
      .then((r) => r.numInsertedOrUpdatedRows ?? 0n);
    return escritas === 0n;
  });
  if (yaConfirmado) {
    return rechazo(
      'segundo_factor_ya_configurado',
      'Tu segundo factor ya está configurado: no se puede reemplazar desde una sesión abierta.',
    );
  }

  // El secreto en claro, una vez. `emisor` y `cuenta` son para armar el código QR del lado del
  // cliente; el servidor no genera imágenes.
  return ok({ secreto, emisor: 'ARIA Comando Central', cuenta: contexto.usuarioId });
}
