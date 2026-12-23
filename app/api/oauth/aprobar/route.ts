// La aprobación de una conexión del ARIA MCP (Paso 1): la persona, con su sesión, elige la cuenta y aprueba. Devuelve
// a dónde mandar el navegador: el retorno de GoHighLevel con el código de un solo uso.
//
// Pasa por el portero, así que hereda el chequeo de `Origin`: un sitio ajeno no puede aprobar por la persona. Si la
// persona tiene el segundo factor, lo pide otra vez (aprobar da acceso a los datos de sus leads); quien no lo tiene
// aprueba con su sesión. La cuenta tiene que ser una de las que ve, activa y con su subcuenta de GoHighLevel.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
// Las mismas cuentas que muestra el panel: con un cliente abierto, sólo la suya (2026-12-23).
import { cuentasDelPanel } from '../../../../lib/foco.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { auditar } from '../../../../lib/autenticacion/auditoria.ts';
import { codigoValido } from '../../../../lib/autenticacion/totp.ts';
import { descifrar } from '../../../../lib/credenciales/cifrado.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { aprobarPedido, cuentasConectables, secretoDelSegundoFactor } from '../../../../lib/mcp/autorizacion.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  let cuerpo: { pedido?: unknown; cuentaId?: unknown; codigo?: unknown };
  try {
    cuerpo = (await peticion.json()) as typeof cuerpo;
  } catch {
    return rechazo('peticion_invalida');
  }
  const { pedido, cuentaId, codigo } = cuerpo ?? {};
  if (typeof pedido !== 'string' || !UUID.test(pedido) || typeof cuentaId !== 'string' || !UUID.test(cuentaId)) {
    return rechazo('peticion_invalida', 'Falta el pedido o la cuenta.');
  }

  return conIdentidad(async (db) => {
    const cuentas = await cuentasConectables(db, contexto.orgEfectiva, cuentasDelPanel(contexto.cuentas));
    if (!cuentas.some((c) => c.id === cuentaId)) {
      return rechazo('no_encontrado', 'Esa cuenta no la puedes conectar: no es tuya o no tiene su subcuenta de GoHighLevel.');
    }
    const secreto = await secretoDelSegundoFactor(db, contexto.usuarioId);
    if (secreto !== null && (typeof codigo !== 'string' || !codigoValido(descifrar(secreto), codigo.replace(/\s/g, '')))) {
      await auditar(db, { accion: 'segundo_factor_fallido', usuarioId: contexto.usuarioId, orgId: contexto.orgPropia });
      return rechazo('credenciales_invalidas', 'El código del segundo factor no es válido.');
    }
    const aprobado = await aprobarPedido(db, {
      pedidoId: pedido,
      usuarioId: contexto.usuarioId,
      orgId: contexto.orgEfectiva,
      cuentaId,
    });
    if (!aprobado) return rechazo('no_encontrado', 'El pedido de conexión venció o ya se usó. Vuelve a conectar desde GoHighLevel.');
    await auditar(db, {
      accion: 'mcp_conexion_aprobada',
      usuarioId: contexto.usuarioId,
      orgId: contexto.orgEfectiva,
      detalle: { conexion: pedido },
    });
    return ok({ url: aprobado.url });
  });
}
