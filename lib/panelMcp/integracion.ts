// La integración de GoHighLevel de cada cuenta, como la ve el panel de ARIA MCP (F0, 2026-12-01).
//
// El panel muestra, cuenta por cuenta, si la integración privada de GoHighLevel está lista, si tiene la subcuenta
// (location) vinculada y si el aviso del CRM tiene su secreto. Sólo el ESTADO: ni la vista previa del token (los
// últimos cuatro caracteres) ni nada que sirva para reconstruirlo. Lo ve también el cliente final, que no carga nada:
// la integración la cargan ARIA o su agencia.
//
// Recibe la `Trx` de identidad, como `resolverCredenciales`: las credenciales sólo las lee `app_identidad`.

import type { Trx } from '../datos/capa.ts';
import { resolverCredenciales, resolverCredencialesDelCliente, type CredencialVisible } from '../credenciales/resolver.ts';
import { direccionDelWebhookDeFathom } from '../fathom/deLaEmpresa.ts';

/** Una cuenta que la sesión ve (`CuentaDeLaSesion`), lo justo para buscar su integración. */
export interface CuentaDelPanel {
  id: string;
  nombre: string;
  esPorOmision: boolean;
}

/** El estado de la integración de GoHighLevel de una cuenta. Nunca el token. */
export interface IntegracionDeLaCuenta {
  cuentaId: string;
  nombre: string;
  esPorOmision: boolean;
  /** `activa`, `ausente`, `vencida`, `revocada` o `ilegible`. */
  estado: CredencialVisible['estado'];
  /** El texto de interfaz del estado, o `null` cuando está activa. */
  texto: string | null;
  /** La subcuenta (location) de GoHighLevel. No es secreto: identifica la cuenta ajena. */
  subcuenta: string | null;
  /** Si el aviso del CRM tiene su secreto cargado. Un booleano, nunca el hash. */
  avisoDelCrm: boolean;
}

/**
 * La integración de cada cuenta, en el orden en que llegan. La cuenta por omisión (la de la empresa) usa las
 * credenciales de la empresa; las demás, las suyas. Una cuenta que no es de la organización no aparece.
 */
export async function integracionDeLasCuentas(
  db: Trx,
  orgId: string,
  cuentas: readonly CuentaDelPanel[],
): Promise<IntegracionDeLaCuenta[]> {
  const lista: IntegracionDeLaCuenta[] = [];
  // En serie: es una sola transacción, y una conexión no corre dos consultas a la vez.
  for (const cuenta of cuentas) {
    if (cuenta.esPorOmision) {
      const deLaEmpresa = await resolverCredenciales(db, orgId);
      lista.push({
        cuentaId: cuenta.id,
        nombre: cuenta.nombre,
        esPorOmision: true,
        estado: deLaEmpresa.crm.estado,
        texto: deLaEmpresa.crm.texto,
        subcuenta: deLaEmpresa.crmCuentaId,
        avisoDelCrm: deLaEmpresa.avisoSecretoConfigurado,
      });
      continue;
    }
    const delCliente = await resolverCredencialesDelCliente(db, orgId, cuenta.id);
    if (delCliente === null) continue;
    lista.push({
      cuentaId: cuenta.id,
      nombre: cuenta.nombre,
      esPorOmision: false,
      estado: delCliente.crm.estado,
      texto: delCliente.crm.texto,
      subcuenta: delCliente.crmCuentaId,
      avisoDelCrm: delCliente.avisoSecretoConfigurado,
    });
  }
  return lista;
}

/** El Fathom de la empresa como lo ve el panel (la 143). Nunca el secreto. */
export interface FathomDelPanel {
  /** `activa` (cargado), `ausente` o `ilegible`. */
  estado: CredencialVisible['estado'];
  /** El sufijo del título de venta. `null` = «ARIA». */
  sufijo: string | null;
  /** La dirección para pegar en Fathom. Sólo para quien puede editar: lleva la clave de la dirección. */
  direccion: string | null;
}

/**
 * El Fathom de la empresa, o `null` si es la principal: ARIA tiene el suyo en Vercel y no se carga desde el panel. La
 * dirección sólo va a quien carga credenciales; el cliente final ve el estado.
 */
export async function fathomDelPanel(db: Trx, orgId: string, puedeEditar: boolean): Promise<FathomDelPanel | null> {
  const org = await db.selectFrom('organizaciones').select('es_principal').where('id', '=', orgId).executeTakeFirst();
  if (!org || org.es_principal) return null;
  const c = await resolverCredenciales(db, orgId);
  return {
    estado: c.fathom.estado,
    sufijo: c.fathomSufijo,
    direccion: puedeEditar ? direccionDelWebhookDeFathom(orgId) : null,
  };
}
