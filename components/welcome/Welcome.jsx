'use client';

/* El Welcome del comprador (tanda G del nivel 2, 2026-12-18): la página `/welcome`, dentro del armazón del panel. A la
 * izquierda la barra compartida (`BarraDelPanel.jsx`), con «Welcome» marcada; a la derecha el formulario de las 52
 * preguntas (`FormularioDeOnboarding.jsx`), que pide todo a `/api/welcome`. */

import { useSesion } from '../../app/sesion-contexto.tsx';
import BarraDelPanel from '../mcp/BarraDelPanel.jsx';
import FormularioDeOnboarding from '../onboarding/FormularioDeOnboarding.jsx';

export default function Welcome() {
  const sesion = useSesion();
  return (
    <div className="mcp-app">
      <BarraDelPanel sesion={sesion} actual="welcome" />
      <main className="mcp-main ob-en-panel" aria-labelledby="obTitulo">
        <FormularioDeOnboarding />
      </main>
    </div>
  );
}
