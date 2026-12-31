// «Ir a mi CRM»: a qué subcuenta de GoHighLevel lleva (rediseño, 2026-12-30).
//
// Sale de `GET /api/panel-mcp/integracion`, que ya trae la subcuenta de cada cuenta que muestra el panel. Se elige la
// propia: la de la empresa o, en el panel de un cliente, la suya. Con varias y ninguna propia no se adivina: se manda a
// Conexiones, donde se ven todas.

export interface SubcuentaDelPanel {
  esPorOmision: boolean;
  subcuenta: string | null;
}

export type EnlaceDelCrm = { tipo: 'abrir'; href: string } | { tipo: 'conectar' };

/** El id que da GoHighLevel: letras y números. Lo que no tenga esa forma no arma una dirección. */
const SUBCUENTA = /^[A-Za-z0-9]{10,40}$/;

export function crmDelPanel(cuentas: readonly SubcuentaDelPanel[]): EnlaceDelCrm {
  const suya = cuentas.find((c) => c.esPorOmision) ?? (cuentas.length === 1 ? cuentas[0] : undefined);
  const id = suya?.subcuenta ?? '';
  return SUBCUENTA.test(id) ? { tipo: 'abrir', href: `https://app.gohighlevel.com/v2/location/${id}/dashboard` } : { tipo: 'conectar' };
}
