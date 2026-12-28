// Arrancar a un agente de GoHighLevel: poner en el lead la etiqueta que lo dispara (2026-12-28).
//
// GoHighLevel sólo avisa cuando una etiqueta SE AGREGA: si quedó puesta de antes, ponerla otra vez no dispara nada. Por eso
// primero se quita y, sin eso, no se sigue. Se insiste: un corte o un 429 pasajero no corta la cadena.

import { conIdentidad } from '../datos/capa.ts';
import { resolverAccesoAGhl } from '../credenciales/resolver.ts';
import { ponerEtiquetas, quitarEtiquetas } from './cliente.ts';
import { conTope } from './conTope.ts';

/** Cuánto se espera antes de cada nuevo intento. */
export const PAUSAS_MS: readonly number[] = [1_000, 4_000];

export interface EtiquetasDeGhl {
  poner: typeof ponerEtiquetas;
  quitar: typeof quitarEtiquetas;
}
export const LAS_DE_GHL: EtiquetasDeGhl = { poner: ponerEtiquetas, quitar: quitarEtiquetas };

/** `true` si GoHighLevel aceptó la etiqueta. El acceso es el de la cuenta del lead. */
export async function dispararConEtiqueta(
  destino: { orgId: string; cuentaId: string; ghlContactId: string },
  etiqueta: string,
  ghl: EtiquetasDeGhl = LAS_DE_GHL,
  pausas: readonly number[] = PAUSAS_MS,
): Promise<boolean> {
  const acceso = await conIdentidad(async (db) => {
    const cuenta = await db.selectFrom('cuentas').select('es_por_omision').where('org_id', '=', destino.orgId).where('id', '=', destino.cuentaId).executeTakeFirst();
    return cuenta ? resolverAccesoAGhl(db, destino.orgId, { id: destino.cuentaId, esPorOmision: cuenta.es_por_omision }) : null;
  });
  if (acceso?.tipo !== 'listo') return false;
  const llave = { token: acceso.token };
  for (const pausa of [0, ...pausas]) {
    if (pausa > 0) await new Promise((listo) => setTimeout(listo, pausa));
    if ((await conTope(ghl.quitar(llave, destino.ghlContactId, [etiqueta]))).tipo === 'fallo') continue;
    if ((await conTope(ghl.poner(llave, destino.ghlContactId, [etiqueta]))).tipo === 'datos') return true;
  }
  return false;
}
