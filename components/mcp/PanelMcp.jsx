'use client';

/* El panel de ARIA MCP (F0, 2026-12-01).
 *
 * Una barra a la izquierda con UNA pestaña —ARIA MCP— y, a la derecha, lo que la persona necesita para tener sus
 * agentes de GoHighLevel conectados: la URL y la guía, sus conexiones, la integración de GoHighLevel y sus agentes.
 * El equipo de ARIA (los roles de plataforma) suma el selector de empresa y el alta de personas.
 *
 * Tiene su propio armazón (`.mcp-app`, `app/mcp.css`) y no el del centro de mando: no usa `lib/aios/shell.js`, la
 * navegación por departamentos ni la barra vieja, que siguen intactas detrás del interruptor. */

import { useSesion } from '../../app/sesion-contexto.tsx';
import MenuDeUsuario from '../MenuDeUsuario.jsx';
import SelectorDeEmpresa from '../SelectorDeEmpresa.jsx';
import Conectar from './Conectar.jsx';
import Conexiones from './Conexiones.jsx';
import Integracion from './Integracion.jsx';
import Agentes from './Agentes.jsx';
import AltaDePersona from './AltaDePersona.jsx';
import EditorDeInstrucciones from './EditorDeInstrucciones.jsx';

export default function PanelMcp() {
  const sesion = useSesion();
  const esDeLaPlataforma = sesion?.puedeCambiarDeEmpresa === true;

  return (
    <div className="mcp-app">
      <nav className="nav mcp-nav" aria-label="Principal">
        <div className="nb-cabeza">
          <img className="nb-logo" src="/brand/assets/logos/aria-wordmark-dark.svg" alt="ARIA" />
        </div>
        {esDeLaPlataforma ? (
          <div className="mcp-empresa">
            <SelectorDeEmpresa sesion={sesion} />
          </div>
        ) : null}
        <div className="mcp-pestanas">
          <span className="nb-rotulo">PANEL</span>
          <button type="button" className="nb-cabecera abierta mcp-pestana" aria-current="page">
            <svg className="nb-ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12h4M15 12h4M9 8v8M15 8v8M9 12h6" />
            </svg>
            <span className="n">ARIA MCP</span>
          </button>
        </div>
        <div className="nav-foot">
          <MenuDeUsuario sesion={sesion} engranaje={[]} alIrALaSeccion={() => {}} />
        </div>
      </nav>

      <main className="mcp-main" aria-labelledby="mcpTitulo">
        <div className="mcp-contenido">
          <header className="mcp-cabecera">
            <span className="mcp-ceja">{sesion?.organizacion?.nombre ?? ''}</span>
            <h1 className="mcp-titulo" id="mcpTitulo">
              ARIA MCP
            </h1>
            <p className="mcp-bajada">
              Conecta tus agentes de GoHighLevel con ARIA. Desde aquí ves la conexión, la integración de GoHighLevel y
              los agentes de tu empresa.
            </p>
          </header>

          <Conectar />
          <Conexiones />
          <Integracion sesion={sesion} />
          <Agentes />
          {esDeLaPlataforma ? <AltaDePersona sesion={sesion} /> : null}
          {sesion?.puedeAdministrarElMcp ? <EditorDeInstrucciones /> : null}
        </div>
      </main>
    </div>
  );
}
