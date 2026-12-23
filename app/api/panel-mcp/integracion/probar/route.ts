// Probar la integración de GoHighLevel de una cuenta (panel de ARIA MCP, tanda C, 2026-12-16).
//
// El estado «Conectada» del paso 1 sale de que haya un token guardado, sin preguntarle nada a GoHighLevel. Esta ruta
// le pregunta: lee la subcuenta con el token guardado (`probarLaSubcuenta`) y dice si abrió, si GoHighLevel lo
// rechazó o si no respondió. El panel la llama sola después de guardar, y con el botón «Probar».
//
// No escribe nada: ni el estado de la credencial ni la auditoría. Es una pregunta, y el token nunca viaja al navegador.
// La cuenta tiene que ser una de las que ve la sesión, como en la lectura del estado.

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { cuentaDelPanel } from '../../../../../lib/panelMcp/alcance.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../../lib/datos/capa.ts';
import { resolverAccesoAGhl } from '../../../../../lib/credenciales/resolver.ts';
import { probarLaSubcuenta } from '../../../../../lib/ghl/cliente.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FALTA: Record<string, string> = {
  sin_token: 'No hay token cargado.',
  token_vencido: 'El token está vencido: vuelve a cargarlo.',
  token_revocado: 'El token fue revocado: vuelve a cargarlo.',
  token_ilegible: 'El token guardado no se puede leer: vuelve a cargarlo.',
  sin_subcuenta: 'Falta la subcuenta (location).',
};

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  const cuentaId = (cuerpo as { cuentaId?: unknown } | null)?.cuentaId;
  if (typeof cuentaId !== 'string' || !UUID.test(cuentaId)) return rechazo('peticion_invalida', 'Falta la cuenta.');
  const cuenta = cuentaDelPanel(contexto, cuentaId);
  if (!cuenta) return rechazo('no_encontrado');

  const acceso = await conIdentidad((db) =>
    resolverAccesoAGhl(db, contexto.orgEfectiva, { id: cuenta.id, esPorOmision: cuenta.esPorOmision }),
  );
  if (acceso.tipo !== 'listo') {
    return ok({ resultado: 'falta', texto: FALTA[acceso.que] ?? 'Falta cargar la integración.' });
  }

  const r = await probarLaSubcuenta({ token: acceso.token, locationId: acceso.locationId });
  if (r.tipo === 'datos') {
    return ok({
      resultado: 'ok',
      texto: r.datos.nombre ? `GoHighLevel respondió: subcuenta «${r.datos.nombre}».` : 'GoHighLevel respondió: el token abre la subcuenta.',
    });
  }
  const f = r.fallo;
  if (f.tipo === 'no_autorizado') {
    return ok({
      resultado: 'rechazado',
      texto: 'GoHighLevel rechazó el token para esta subcuenta: es de otra subcuenta, de agencia, o está mal copiado. Vuelve a cargarlo.',
    });
  }
  if (f.tipo === 'rechazado' && (f.estado === 400 || f.estado === 404 || f.estado === 422)) {
    return ok({ resultado: 'rechazado', texto: 'GoHighLevel no encontró esa subcuenta: revisa la location.' });
  }
  return ok({
    resultado: 'sin_respuesta',
    texto: 'GoHighLevel no respondió ahora. Vuelve a probar en un momento: no es un problema del token.',
  });
}
