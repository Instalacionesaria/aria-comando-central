// El formulario de cliente (2026-12-28): lo llena el equipo cuando un lead paga. Pone `compro` y arranca al Brief.
//
// POST {orgId, modo, respuestas, contacto?, repetir?}. `orgId` es la empresa que mostraba la página: la que se está mirando
// vive en la sesión y se cambia desde otra pestaña, y el cliente de una no puede terminar en la subcuenta de otra. Puede responder que falta una decisión en vez de enviar:
//   · `elegir`    — ya hay contactos con ese correo: se vuelve a mandar con `contacto`;
//   · `ya_compro` — ese contacto ya tenía la etiqueta: se vuelve a mandar con `repetir: true`.
//
// Es de ARIA y de la administración de cada empresa, sobre SU cuenta: el cliente final no, y tampoco se envía mirando a
// uno. El modo `test` es sólo de ARIA (lo decide `lib/formCliente/enviar.ts`). El correo viaja en el cuerpo, no en la URL.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { esElPanelDeUnCliente } from '../../../../lib/foco.ts';
import { enviarElFormulario } from '../../../../lib/formCliente/enviar.ts';
import { leerElFormulario, MODOS, type Modo } from '../../../../lib/formCliente/formulario.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

/* Busca, crea, escribe y etiqueta en GHL, con reintentos. */
export const maxDuration = 300;

const TOPE_DEL_CUERPO = 40_000;

/** Un id de contacto de GHL con forma de serlo: nada que no la tenga viaja a GHL. */
const ID_DE_GHL = /^[A-Za-z0-9]{10,40}$/;

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (esElPanelDeUnCliente(contexto.cuentas)) return rechazo('sin_permiso', 'El formulario de cliente es de la empresa.');

  const texto = await peticion.text();
  if (Buffer.byteLength(texto, 'utf8') > TOPE_DEL_CUERPO) return rechazo('cuerpo_demasiado_grande');
  let cuerpo: { orgId?: unknown; modo?: unknown; respuestas?: unknown; contacto?: unknown; repetir?: unknown } | null;
  try {
    cuerpo = JSON.parse(texto) as typeof cuerpo;
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  if (cuerpo?.orgId !== contexto.orgEfectiva) {
    return rechazo('peticion_invalida', 'La empresa que estás mirando cambió en otra pestaña. Recarga la página antes de enviar. No se envió nada.');
  }
  const modo = cuerpo.modo;
  if (!MODOS.includes(modo as Modo)) return rechazo('peticion_invalida', 'Falta el tipo de formulario.');
  const contacto = cuerpo.contacto ?? null;
  if (contacto !== null && (typeof contacto !== 'string' || !ID_DE_GHL.test(contacto))) return rechazo('peticion_invalida', 'Ese contacto no es válido.');
  const { respuestas, errores } = leerElFormulario(modo as Modo, cuerpo.respuestas);
  if (Object.keys(errores).length > 0) return ok({ estado: 'invalido', errores });

  const r = await enviarElFormulario({
    orgId: contexto.orgEfectiva,
    usuarioId: contexto.usuarioId,
    modo: modo as Modo,
    respuestas,
    ghlContactId: contacto,
    repetir: cuerpo.repetir === true,
  });
  switch (r.tipo) {
    case 'sin_cuenta':
      return rechazo('no_encontrado');
    case 'sin_test':
      return rechazo('sin_permiso', 'El formulario de prueba es de ARIA.');
    case 'sin_acceso':
      return rechazo('peticion_invalida', 'Esta empresa todavía no tiene GoHighLevel conectado: carga su token en Conexiones e integraciones.');
    case 'elegir':
      return ok({ estado: 'elegir', candidatos: r.candidatos });
    case 'no_es_ese':
      return rechazo('peticion_invalida', 'Ese contacto ya no tiene ese correo en GoHighLevel. Envía otra vez para volver a buscarlo.');
    case 'repetido':
      return rechazo('peticion_invalida', 'GoHighLevel no deja crear otro contacto con ese teléfono: ya es de otro lead. Usa el correo con que está ese lead, o corrige el teléfono.');
    case 'sin_nombre':
      return rechazo('peticion_invalida', 'Ese contacto no tiene nombre en GoHighLevel, y sin nombre los agentes no lo pueden abrir. Ponle su nombre ahí y vuelve a enviarlo.');
    case 'ya_compro':
      return ok({ estado: 'ya_compro', nombre: r.nombre });
    case 'muy_seguido':
      return rechazo('peticion_invalida', 'Ese cliente se envió hace menos de un minuto. No se envió de nuevo.');
    case 'crm':
      return rechazo(
        'peticion_invalida',
        r.fallo === 'no_autorizado'
          ? 'GoHighLevel rechazó el token de esta empresa. Revísalo en Conexiones e integraciones.'
          : 'GoHighLevel no respondió bien. No se puso la etiqueta: vuelve a intentarlo.',
      );
    case 'enviado':
      return ok({ estado: 'enviado', nombre: r.nombre, compro: r.compro, sinCampo: r.sinCampo, camposFallaron: r.camposFallaron });
  }
}
