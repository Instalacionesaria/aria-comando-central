// Los clientes de una empresa en el panel de ARIA MCP (el nivel 3, 2026-12-23): quiénes son y cómo va su Welcome.
//
// Un cliente es una cuenta de la empresa que no es la suya propia (la cuenta por omisión). La del COMPRADOR nace sola al
// activar su Welcome (`lib/welcome/activar.ts`); otra la puede haber creado la empresa con «Agregar cuenta», y no tiene
// Welcome. Hasta hoy ninguna lista del panel las mostraba: la cuenta existía y no había por dónde entrar.
//
// Las cuentas salen de la sesión (`visibles`), así que nunca hay una de otra empresa. El estado del Welcome se lee de
// negocio con la empresa entera a la vista: el onboarding vive en la cuenta VENDEDORA, no en la del comprador. **Quien
// la llama tiene que haber dejado afuera al cliente final**, que no ve la organización entera (la ruta lo hace antes).
// Nunca las respuestas: sólo si empezó, si lo envió y cuándo.

import { sql } from 'kysely';
import { conIdentidad } from '../datos/capa.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import type { Contexto } from '../autorizacion/sesion.ts';

/** `sin_welcome`: una cuenta que no nació de una compra. */
export type EstadoDelWelcome = 'sin_welcome' | 'sin_empezar' | 'en_curso' | 'enviado' | 'reabierto';

export interface ClienteDelPanel {
  id: string;
  nombre: string;
  pausado: boolean;
  /** Cuándo eligió su contraseña. `null` si no es un comprador. */
  activadoEl: Date | null;
  welcome: EstadoDelWelcome;
  enviadoEl: Date | null;
}

/** Cómo va un Welcome activado: sin empezar, a medias, enviado o reabierto. */
function comoVa(o: { enviado_el: Date | null; reabierto: boolean } | undefined): Exclude<EstadoDelWelcome, 'sin_welcome'> {
  return !o ? 'sin_empezar' : !o.enviado_el ? 'en_curso' : o.reabierto ? 'reabierto' : 'enviado';
}

/**
 * Cómo va el Welcome de cada empresa que le compró a ARIA (152), por empresa; la que no nació de una compra no está. Cruza
 * organizaciones, como la lista que la usa: **quien la llama tiene que haber exigido `organizaciones.listar`**. Las
 * respuestas viven en la cuenta de ARIA, así que se leen con su ámbito. Si volvió a comprar, el del último.
 */
export async function welcomeDeLasEmpresas(): Promise<Map<string, Exclude<EstadoDelWelcome, 'sin_welcome'>>> {
  const vinculos = await conIdentidad((db) =>
    db.selectFrom('empresas_compradoras').select(['org_id', 'org_vendedora_id', 'contacto_id']).orderBy('activado_el').orderBy('contacto_id').execute(),
  );
  const estados = new Map<string, Exclude<EstadoDelWelcome, 'sin_welcome'>>();
  for (const vendedora of new Set(vinculos.map((v) => v.org_vendedora_id))) {
    const suyos = vinculos.filter((v) => v.org_vendedora_id === vendedora);
    const filas = await conOrganizacion({ orgId: vendedora, todaLaOrganizacion: true, cuentas: '*' }, () =>
      datos()
        .selectFrom('onboardings')
        .select(['contacto_id', 'enviado_el', sql<boolean>`(en_ghl->>'reabierto_el') is not null`.as('reabierto')])
        .where('contacto_id', 'in', suyos.map((v) => v.contacto_id))
        .execute(),
    );
    const delLead = new Map(filas.map((o) => [o.contacto_id, o]));
    for (const v of suyos) estados.set(v.org_id, comoVa(delLead.get(v.contacto_id)));
  }
  return estados;
}

export async function clientesDelPanel(contexto: Pick<Contexto, 'orgEfectiva' | 'cuentas'>): Promise<ClienteDelPanel[]> {
  const cuentas = contexto.cuentas.visibles.filter((c) => !c.esPorOmision);
  if (cuentas.length === 0) return [];
  const vinculos = await conIdentidad((db) =>
    db
      .selectFrom('compradores')
      .select(['cuenta_id', 'contacto_id', 'activado_el'])
      .where('org_id', '=', contexto.orgEfectiva)
      .where('cuenta_id', 'in', cuentas.map((c) => c.id))
      .execute(),
  );
  const onboardings =
    vinculos.length === 0
      ? []
      : await conOrganizacion({ orgId: contexto.orgEfectiva, todaLaOrganizacion: true, cuentas: '*' }, () =>
          datos()
            .selectFrom('onboardings')
            .select(['contacto_id', 'enviado_el', sql<boolean>`(en_ghl->>'reabierto_el') is not null`.as('reabierto')])
            .where('contacto_id', 'in', vinculos.map((v) => v.contacto_id))
            .execute(),
        );
  const delLead = new Map(onboardings.map((o) => [o.contacto_id, o]));
  const deLaCuenta = new Map(vinculos.map((v) => [v.cuenta_id, v]));
  return cuentas.map((c) => {
    const v = deLaCuenta.get(c.id);
    const o = v ? delLead.get(v.contacto_id) : undefined;
    return {
      id: c.id,
      nombre: c.nombre,
      pausado: c.estado === 'pausada',
      activadoEl: v?.activado_el ?? null,
      welcome: v ? comoVa(o) : 'sin_welcome',
      enviadoEl: o?.enviado_el ?? null,
    };
  });
}
