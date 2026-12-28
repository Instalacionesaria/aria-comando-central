// El frente de la aplicación: qué pantalla se ve después de entrar (ARIA MCP, F0, 2026-12-01).
//
// ═══════════════════════════════════════════════════════════════════════════════
// EL PRODUCTO AHORA ES ARIA MCP
//
// Desde F0 el login lleva SIEMPRE a `/mcp`, y las pantallas viejas (el centro de mando de `/`, `/brand`, la vuelta de
// Meta) quedan apagadas para todos, también por la URL directa: el proxy las manda a `/mcp`. No se borra nada: volver
// a como estaba es poner `SOLO_PANEL_MCP` en `false` y redesplegar.
//
// Lo que NO apaga este interruptor, a propósito:
//   · las rutas de `/api`: el `matcher` del proxy las excluye, así que el cron, los webhooks, la ingesta y el login
//     siguen igual. Los datos de las pantallas viejas siguen protegidos por el portero y por la base, como siempre;
//   · las páginas públicas (`caminosPublicos.ts`) y la entrada: el proxy las deja pasar antes de mirar esto.
//
// Es un módulo puro, sin imports, por la misma razón que `caminosPublicos.ts`: lo usa el proxy (que no debe arrastrar
// la capa de datos) y lo prueban las pruebas de código sin Next.
// ═══════════════════════════════════════════════════════════════════════════════

/** El interruptor. `true` = sólo se ve `/mcp`; `false` = la aplicación vuelve a ser la de antes. */
export const SOLO_PANEL_MCP: boolean = true;

/**
 * La sección del panel (`secciones.ts`). A quien tiene pestañas recortadas hay que concedérsela, como cualquier otra: el
 * alcance falla CERRADO (cero filas son cero pestañas, `pruebas/base/31-alcance.test.ts`). El alta del panel la
 * concede, y a quienes ya existían se la da la fase `conceder-mcp` (`db/arranque/012_la_pestana_de_aria_mcp.sql`).
 */
export const SECCION_MCP = 'mcp';

/** La única pantalla de la aplicación mientras el interruptor esté prendido. */
export const CAMINO_MCP = '/mcp';

/**
 * El Welcome del comprador (tanda G del nivel 2): las 52 preguntas que responde después de pagar, con su sesión. Es del
 * panel: la activación lleva ahí, y el comprador (el cliente final de nivel 3) no ve otra cosa por ahora. Su activación,
 * `/welcome/activar/[token]`, es pública (`caminosPublicos.ts`) y el proxy la deja pasar antes de mirar esto.
 */
export const CAMINO_WELCOME = '/welcome';

/** El formulario de cliente (2026-12-28): lo llena el equipo cuando un lead paga, y pone `compro`. Pide sesión. */
export const CAMINO_FORM_CLIENTE = '/form-cliente';

/**
 * La pantalla donde una persona aprueba la conexión de una subcuenta de GoHighLevel al ARIA MCP (Paso 1). Es del panel:
 * GoHighLevel la abre en medio del login, y si el interruptor la apagara la conexión no se podría aprobar nunca.
 */
export const CAMINO_CONECTAR = '/conectar';

/** Si un camino es del panel (`/mcp`, `/conectar`, `/welcome` o `/form-cliente`, o algo debajo), nunca un nombre que sólo empieza igual
 *  (`/mcpx`, `/welcomex`). */
export function esDelPanel(camino: string): boolean {
  return [CAMINO_MCP, CAMINO_CONECTAR, CAMINO_WELCOME, CAMINO_FORM_CLIENTE].some((c) => camino === c || camino.startsWith(`${c}/`));
}

/**
 * Si el proxy tiene que mandar este camino a `/mcp`. Se pregunta DESPUÉS de dejar pasar las páginas públicas y la
 * entrada: acá sólo llegan las páginas que piden sesión.
 */
export function pantallaApagada(camino: string): boolean {
  return SOLO_PANEL_MCP && !esDelPanel(camino);
}

/**
 * A dónde va la persona después de entrar, a partir del destino ya validado por `destinoSeguro` (un camino del mismo
 * origen, o `/`). Con el interruptor prendido, todo lo que no sea el panel va al panel; así no hay un salto de más por
 * el proxy.
 */
export function destinoTrasEntrar(validado: string): string {
  const camino = validado.split(/[?#]/, 1)[0] ?? '';
  return pantallaApagada(camino) ? CAMINO_MCP : validado;
}
