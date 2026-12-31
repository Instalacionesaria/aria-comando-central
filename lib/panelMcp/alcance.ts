// Qué cuentas muestra el panel de ARIA MCP, y qué puede hacer en ellas quien las mira (el nivel 3, 2026-12-23).
//
// ═══════════════════════════════════════════════════════════════════════════════
// LA DECISIÓN DEL USUARIO (2026-12-23)
//
// El cliente final (nivel 3) tiene el MISMO panel que una empresa (nivel 2) sobre SU cuenta: carga su token, su
// subcuenta, su Fathom y su página, conecta el ARIA MCP y ve sus corridas. Lo que no hace es crear personas ni empresas.
// Hasta entonces sólo miraba.
//
// «Su cuenta» es una cuenta de cliente, nunca la de la empresa: una persona limitada a la cuenta por omisión (alguien de
// la empresa con el acceso recortado) sigue mirando sin tocar, porque ésa es la integración de la empresa.
//
// Qué cuentas se muestran lo dice `lib/foco.ts` (`cuentasDelPanel`), que también usa la pantalla. Acá, lo que decide el
// servidor. La capacidad `mcp.usar` la pide el portero; estas funciones miran el resto.
// ═══════════════════════════════════════════════════════════════════════════════

import type { Contexto, CuentaDeLaSesion } from '../autorizacion/sesion.ts';
import { administraLasSuyas, cuentasDelPanel, esElPanelDeUnCliente } from '../foco.ts';

type Sesion = Pick<Contexto, 'cuentas' | 'permisos'>;

/** La cuenta pedida, sólo si es una de las que muestra el panel de esta sesión. */
export function cuentaDelPanel(contexto: Pick<Contexto, 'cuentas'>, id: string): CuentaDeLaSesion | null {
  return cuentasDelPanel(contexto.cuentas).find((c) => c.id === id) ?? null;
}

/** ¿Puede cargar la integración de esta cuenta (token, subcuenta, Fathom)? */
export function puedeCargarLaIntegracion(contexto: Sesion, cuenta: { esPorOmision: boolean }): boolean {
  return contexto.cuentas.limitado ? !cuenta.esPorOmision : contexto.permisos.has('credenciales.editar');
}

/** ¿Puede cambiar los datos de esta cuenta (su página de captación)? */
export function puedeEditarLaCuenta(contexto: Sesion, cuenta: { esPorOmision: boolean }): boolean {
  return contexto.cuentas.limitado ? !cuenta.esPorOmision : contexto.permisos.has('cuentas.editar');
}

/** ¿Ve la actividad de los agentes? La base igual le muestra sólo las cuentas de su ámbito. */
export function veLaActividad(contexto: Pick<Contexto, 'cuentas'>): boolean {
  return !contexto.cuentas.limitado || administraLasSuyas(contexto.cuentas);
}

/** Las cuentas que el panel de una empresa deja afuera: las de sus compradores, que tienen el suyo. Dentro de uno, ninguna: el
 *  ámbito ya es sólo el de él. */
export function cuentasDeSusCompradores(contexto: Pick<Contexto, 'cuentas'>): string[] {
  return esElPanelDeUnCliente(contexto.cuentas) ? [] : contexto.cuentas.visibles.filter((c) => c.esDeComprador).map((c) => c.id);
}
