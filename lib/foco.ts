// El selector de cliente y el rótulo del foco (el nivel 3): cuándo se dibujan y qué dicen.
//
// ═══════════════════════════════════════════════════════════════════════════════
// LA REGLA, EN UN SOLO LUGAR
//
// Una empresa con varios clientes (las cuentas) puede mirar todos o enfocarse en uno, y un cliente final mira los
// suyos. Dos piezas de la pantalla dependen de eso —el selector junto al de la empresa, y el rótulo de la cabecera— y
// las dos leen esta regla, para no decidir cada una por su lado:
//
//   · el selector es un MENÚ con dos clientes o más; con uno solo, un cliente final ve su nombre como texto (es lo
//     que mira), y una empresa no ve nada (no hay entre qué elegir: es lo de siempre), salvo que lo tenga enfocado
//     —los demás se dieron de baja—: entonces el menú, que es la única forma de volver a todos;
//   · el rótulo dice el cliente enfocado en las pantallas del cliente (Leads y Sales, las que el foco filtra), y
//     «Toda la empresa» en las demás: con un cliente enfocado, una pantalla que no lo filtra tiene que decirlo, o el
//     número parece del cliente y es de la empresa.
//
// Puras y sin React: las prueba la 269.
// ═══════════════════════════════════════════════════════════════════════════════

/** Las cuentas de la sesión, como llegan en `GET /api/auth/sesion`. */
export interface CuentasEnLaSesion {
  limitado: boolean;
  activa: string | null;
  visibles: readonly { id: string; nombre: string; estado: 'activa' | 'pausada' }[];
}

export type FormaDelSelector = 'oculto' | 'texto' | 'menu';

export function formaDelSelector(cuentas: CuentasEnLaSesion): FormaDelSelector {
  if (cuentas.visibles.length >= 2) return 'menu';
  if (cuentas.visibles.length === 1 && cuentas.limitado) return 'texto';
  if (cuentas.activa !== null && cuentas.visibles.some((c) => c.id === cuentas.activa)) return 'menu';
  return 'oculto';
}

/** Lo que dice el selector cerrado: el cliente enfocado, o todos. */
export function nombreDelFoco(cuentas: CuentasEnLaSesion): string {
  const enfocado = cuentas.visibles.find((c) => c.id === cuentas.activa);
  if (enfocado) return enfocado.nombre;
  if (cuentas.visibles.length === 1) return cuentas.visibles[0]!.nombre;
  return cuentas.limitado ? 'Todos tus clientes' : 'Todos los clientes';
}

/**
 * El rótulo de la cabecera, o `null` si no hay foco. `deUnCliente` = la pantalla filtra por el cliente enfocado.
 *
 * @param vista la pantalla abierta.
 * @param pantallasDelCliente las que el foco filtra; las manda la sesión (`SECCIONES_DEL_CLIENTE`).
 */
export function rotuloDelFoco(
  cuentas: CuentasEnLaSesion,
  vista: string | null,
  pantallasDelCliente: readonly string[],
): { texto: string; deUnCliente: boolean } | null {
  const enfocado = cuentas.visibles.find((c) => c.id === cuentas.activa);
  if (!enfocado) return null;
  if (vista !== null && pantallasDelCliente.includes(vista)) return { texto: enfocado.nombre, deUnCliente: true };
  // El cliente final sólo llega a sus pantallas: el rótulo de la empresa no es para él.
  return cuentas.limitado ? null : { texto: 'Toda la empresa', deUnCliente: false };
}

// ── El panel de ARIA MCP (2026-12-23) ────────────────────────────────────────
//
// El panel muestra la empresa O un cliente, nunca mezclados: los clientes que compraron tienen su propio panel, y se
// entra a él desde la barra de la izquierda. Las usan la pantalla y las rutas del panel, para que las dos muestren lo mismo.

/** Una cuenta de la sesión, con lo que el panel necesita para separar a la empresa de sus clientes. */
export interface CuentaEnElPanel {
  id: string;
  nombre: string;
  esPorOmision: boolean;
  /** Nació al activar un Welcome (`identidad.compradores`). */
  esDeComprador?: boolean;
}

interface CuentasEnElPanel<C extends CuentaEnElPanel> {
  limitado: boolean;
  activa: string | null;
  visibles: readonly C[];
}

/** El cliente al que ARIA o la empresa ENTRARON, o `null`. Nunca para el cliente final: él está en lo suyo. */
export function clienteQueSeMira<C extends CuentaEnElPanel>(cuentas: CuentasEnElPanel<C>): C | null {
  if (cuentas.limitado || cuentas.activa === null) return null;
  return cuentas.visibles.find((c) => c.id === cuentas.activa && !c.esPorOmision) ?? null;
}

/** ¿Es el panel de un cliente? (El suyo, o el de uno al que se entró.) No tiene clientes, personas ni empresas. */
export function esElPanelDeUnCliente<C extends CuentaEnElPanel>(cuentas: CuentasEnElPanel<C>): boolean {
  return cuentas.limitado || clienteQueSeMira(cuentas) !== null;
}

/** Las cuentas que muestra el panel: las del cliente; las de la empresa, sin las de sus compradores. */
export function cuentasDelPanel<C extends CuentaEnElPanel>(cuentas: CuentasEnElPanel<C>): C[] {
  if (cuentas.limitado) return [...cuentas.visibles];
  const cliente = clienteQueSeMira(cuentas);
  return cliente ? [cliente] : cuentas.visibles.filter((c) => c.esDeComprador !== true);
}

/** ¿Es un cliente final que administra lo suyo? Todas sus cuentas son de cliente; ninguna es la de la empresa. */
export function administraLasSuyas<C extends CuentaEnElPanel>(cuentas: CuentasEnElPanel<C>): boolean {
  return cuentas.limitado && cuentas.visibles.length > 0 && cuentas.visibles.every((c) => !c.esPorOmision);
}
