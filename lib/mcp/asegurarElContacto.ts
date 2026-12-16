// El lead tiene que estar en la base antes de abrir su corrida (tanda E del nivel 2, 2026-12-16).
//
// En el flujo normal el lead llega a Supabase por el aviso «Contact Created» segundos después de llenar el formulario,
// y la cita después. Pero si esa subcuenta no tiene el aviso, o pasó el tope de 120 avisos por hora, la cita puede
// disparar al Sales Assistant antes de que el lead esté: `abrir_corrida` devolvía `contacto_en_la_base`, las
// instrucciones mandaban a fallar con `sin_contacto`, y la ficha 1 no se hacía nunca (el disparo no se repite).
//
// Ahora, antes de abrir la corrida, el servidor mira si el lead está en la cuenta de la conexión y, si no, lo trae de
// GoHighLevel en ese momento con el lector de siempre (`refrescarUnContacto`, el mismo del aviso y del cron), que lo
// crea con su territorio, sus campos y sus inputs. Mejor esfuerzo: si GHL no responde, la corrida sigue como antes y
// sus instrucciones deciden.

import { conIdentidad } from '../datos/capa.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { resolverAccesoAGhl } from '../credenciales/resolver.ts';
import { ambitoDeUnCliente } from '../negocio/ambitoDelCliente.ts';
import { refrescarUnContacto } from '../negocio/sincronizar.ts';
import type { InquilinoDelMcp } from './inquilino.ts';

export type ContactoAsegurado = 'ya_estaba' | 'traido' | 'no_esta_en_el_crm' | 'sin_acceso' | 'fallo';

/** Un id de contacto de GHL con forma de serlo: nada que no la tenga viaja a GHL. */
const ID_DE_GHL = /^[A-Za-z0-9]{10,40}$/;

export async function asegurarElContacto(
  inquilino: Pick<InquilinoDelMcp, 'orgId' | 'cuentaId'>,
  ghlContactId: string,
  leer: typeof refrescarUnContacto = refrescarUnContacto,
): Promise<ContactoAsegurado> {
  if (!ID_DE_GHL.test(ghlContactId)) return 'fallo';
  const ambito = ambitoDeUnCliente(inquilino.orgId, inquilino.cuentaId);
  const estaba = await conOrganizacion(ambito, async () =>
    datos().selectFrom('contactos').select('id').where('ghl_contact_id', '=', ghlContactId).executeTakeFirst(),
  );
  if (estaba) return 'ya_estaba';

  const acceso = await conIdentidad(async (db) => {
    const cuenta = await db
      .selectFrom('cuentas')
      .select('es_por_omision')
      .where('org_id', '=', inquilino.orgId)
      .where('id', '=', inquilino.cuentaId)
      .executeTakeFirst();
    if (!cuenta) return null;
    return resolverAccesoAGhl(db, inquilino.orgId, { id: inquilino.cuentaId, esPorOmision: cuenta.es_por_omision });
  });
  if (!acceso || acceso.tipo !== 'listo') return 'sin_acceso';

  const r = await conOrganizacion(ambito, () => leer({ token: acceso.token, locationId: acceso.locationId }, ghlContactId));
  if (r.tipo === 'no_esta_en_el_crm') return 'no_esta_en_el_crm';
  if (r.tipo === 'fallo' || r.tipo === 'salteado') return 'fallo';
  return 'traido';
}
