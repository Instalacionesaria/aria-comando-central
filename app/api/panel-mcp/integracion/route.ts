// La integración de GoHighLevel y el Fathom de las cuentas del panel de ARIA MCP (F0, 2026-12-01).
//
//   GET → el estado, nunca el token ni su vista previa, de las cuentas que muestra el panel (`cuentasDelPanel`): las de
//         la empresa, o la del cliente (la suya, o la de uno al que se entró);
//   PUT → carga la de una cuenta de CLIENTE (2026-12-23): su token, su subcuenta y su Fathom. La puede cargar el cliente
//         final, y ARIA o la empresa cuando entran a él (`lib/panelMcp/alcance.ts`). Con qué condiciones se vincula la
//         subcuenta está en `lib/panelMcp/integracionDelCliente.ts`. La de la empresa sigue en `/api/admin/credenciales`.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { autorDelCambio } from '../../../../lib/autorizacion/sesion.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { cuentasDelPanel, esElPanelDeUnCliente } from '../../../../lib/foco.ts';
import { cuentaDelPanel, puedeCargarLaIntegracion } from '../../../../lib/panelMcp/alcance.ts';
import { fathomDeLosClientes, fathomDelPanel, integracionDeLasCuentas } from '../../../../lib/panelMcp/integracion.ts';
import { guardarLaIntegracionDelCliente, leerLosCambios } from '../../../../lib/panelMcp/integracionDelCliente.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

export async function GET(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  const cuentas = cuentasDelPanel(contexto.cuentas);
  const puede = (c: { esPorOmision: boolean }) => puedeCargarLaIntegracion(contexto, c);
  const deUnCliente = esElPanelDeUnCliente(contexto.cuentas);
  const { integraciones, fathom, fathomDeClientes } = await conIdentidad(async (db) => ({
    integraciones: (await integracionDeLasCuentas(db, contexto.orgEfectiva, cuentas)).map((i) => ({ ...i, puedeEditar: puede(i) })),
    // El Fathom de la empresa (la 143). `null` para ARIA, que tiene el suyo en Vercel, y en el panel de un cliente.
    // La dirección lleva la clave que deja pasar al webhook: nunca a quien no la carga.
    fathom: cuentas.some((c) => c.esPorOmision)
      ? await fathomDelPanel(db, contexto.orgEfectiva, contexto.permisos.has('credenciales.editar') && !contexto.cuentas.limitado)
      : null,
    // El de cada cliente (la 150), en SU panel. En el de la empresa no: ahí manda el de la empresa.
    fathomDeClientes: deUnCliente ? await fathomDeLosClientes(db, contexto.orgEfectiva, cuentas, puede) : [],
  }));
  return ok({ integraciones, fathom, fathomDeClientes, puedeEditar: cuentas.some(puede) });
}

export async function PUT(peticion: Request): Promise<Response> {
  // Sólo `mcp.usar`: el cliente final no tiene `credenciales.editar`. Quién carga QUÉ cuenta se mira abajo.
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  if (cuerpo === null || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return rechazo('peticion_invalida', 'Faltan los campos.');
  const c = cuerpo as Record<string, unknown>;
  const cuenta = typeof c.cuentaId === 'string' ? cuentaDelPanel(contexto, c.cuentaId) : null;
  if (!cuenta) return rechazo('no_encontrado');
  if (!puedeCargarLaIntegracion(contexto, cuenta)) return rechazo('sin_permiso', 'La integración de esta cuenta la carga su empresa.');
  if (cuenta.esPorOmision) return rechazo('cliente_principal', 'La integración de la empresa se carga con sus credenciales.');

  const leido = leerLosCambios(c);
  if ('error' in leido) return rechazo('peticion_invalida', leido.error);
  const r = await guardarLaIntegracionDelCliente(
    {
      orgId: contexto.orgEfectiva,
      usuarioId: contexto.usuarioId,
      autor: autorDelCambio(contexto),
      puedeVincular: contexto.permisos.has('cuentas.vincular'),
    },
    cuenta.id,
    leido.cambios,
  );
  if (r.tipo === 'guardado') return ok({ guardado: true });
  if (r.tipo === 'sin_probar') return rechazo('peticion_invalida', r.texto);
  return rechazo(r.tipo);
}
