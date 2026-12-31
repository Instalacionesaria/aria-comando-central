'use client';

/* Los accesos de afuera del panel: «Ir a mi CRM» y «Academia». Los dibuja la barra y, en el teléfono, el menú de la persona.
 *
 * El CRM se pide una vez por carga. Si no llega, no se ofrece: decir «Conectar mi CRM» sin saberlo mandaría a reconectar a
 * quien ya lo tiene. La Academia es de ARIA: la ven ARIA y las empresas, no el cliente final de otro. */

import { useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { clienteQueSeMira, esElPanelDeUnCliente } from '../../lib/foco.ts';
import { crmDelPanel } from '../../lib/panelMcp/enlaceDelCrm.ts';

const ACADEMIA = 'https://founders.ariaia.com/';

/** ¿Se le ofrece la Academia? */
export function veLaAcademia(sesion) {
  return Boolean(sesion?.cuentas) && !esElPanelDeUnCliente(sesion.cuentas);
}

/** `ofrece`: si la sesión tiene panel (quien sólo tiene su Welcome, no). */
export function usarEnlaces(sesion, ofrece) {
  const [crm, setCrm] = useState(null);
  useEffect(() => {
    if (!ofrece) return undefined;
    let vigente = true;
    void (async () => {
      const r = await pedir('/api/panel-mcp/integracion');
      if (vigente && r.tipo === 'datos') setCrm(crmDelPanel(r.datos.integraciones ?? []));
    })();
    return () => {
      vigente = false;
    };
  }, [ofrece]);

  if (!ofrece) return [];
  const de = sesion?.cuentas && clienteQueSeMira(sesion.cuentas) ? 'su' : 'mi';
  const lista = [];
  if (crm?.tipo === 'abrir') lista.push({ clave: 'crm', nombre: `Ir a ${de} CRM`, href: crm.href, afuera: true });
  if (crm?.tipo === 'conectar') lista.push({ clave: 'crm', nombre: `Conectar ${de} CRM`, href: '/mcp#ajustes/conexiones', afuera: false });
  if (veLaAcademia(sesion)) lista.push({ clave: 'academia', nombre: 'Academia', href: ACADEMIA, afuera: true });
  return lista;
}
