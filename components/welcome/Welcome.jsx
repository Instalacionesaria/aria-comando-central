'use client';

/* El Welcome del comprador (tanda G del nivel 2, 2026-12-18): la página `/welcome`, dentro del armazón del panel. A la
 * izquierda la barra compartida (`BarraDelPanel.jsx`), con «Welcome» marcada; a la derecha el formulario de las 52
 * preguntas (`FormularioDeOnboarding.jsx`), que pide todo a `/api/welcome`.
 *
 * También la abren ARIA y la empresa cuando entran a un cliente (2026-12-23): lo ven sin poder editarlo. Si no están en
 * ningún cliente (acaban de cambiar de empresa desde acá), no hay Welcome que mostrar: van a su panel. */

import { useEffect } from 'react';
import { useSesion } from '../../app/sesion-contexto.tsx';
import { clienteQueSeMira } from '../../lib/foco.ts';
import BarraDelPanel from '../mcp/BarraDelPanel.jsx';
import FormularioDeOnboarding from '../onboarding/FormularioDeOnboarding.jsx';

export default function Welcome() {
  const sesion = useSesion();
  const cliente = sesion?.cuentas ? clienteQueSeMira(sesion.cuentas) : null;
  const sinWelcome = Boolean(sesion) && sesion.cuentas?.limitado !== true && cliente?.esDeComprador !== true;
  useEffect(() => {
    // Un literal, y navegación completa: el proxy vuelve a mirar la sesión.
    if (sinWelcome) window.location.replace('/mcp');
  }, [sinWelcome]);
  if (sinWelcome) {
    return (
      <main className="guardia">
        <div className="guardia-caja">
          <p className="guardia-sub">Abriendo tu panel…</p>
        </div>
      </main>
    );
  }
  return (
    <div className="mcp-app">
      <BarraDelPanel sesion={sesion} actual="welcome" />
      <main className="mcp-main ob-en-panel" aria-labelledby="obTitulo">
        <FormularioDeOnboarding cliente={cliente?.nombre ?? null} />
      </main>
    </div>
  );
}
