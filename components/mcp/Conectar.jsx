'use client';

/* La URL del servidor ARIA MCP y la guía para conectarlo en GoHighLevel (panel de ARIA MCP, F0).
 *
 * La URL sale del navegador y no de una variable del servidor, como las del aviso del CRM (`AvisoDelCrm.jsx`): es el
 * dominio por el que quien mira llegó hasta acá, el que de verdad funciona.
 *
 * En F0 el servidor todavía no existe (llega con el Paso 1), y la tarjeta lo dice: mostrar la guía sin avisarlo
 * dejaría a alguien configurando una URL que no responde. */

import { useCallback, useState } from 'react';

function urlDelServidor() {
  return typeof window === 'undefined' ? '' : `${window.location.origin}/api/mcp`;
}

export default function Conectar() {
  const [copiado, setCopiado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const url = urlDelServidor();

  const copiar = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setAviso('El navegador no dejó copiar. La dirección está arriba: selecciónala y cópiala.');
    }
  }, [url]);

  return (
    <section className="card mcp-tarjeta" aria-labelledby="mcpConectar">
      <div className="card-head" id="mcpConectar">
        Conectar ARIA MCP en GoHighLevel
        <span className="chip warn mcp-chip-derecha">próximamente</span>
      </div>
      <div className="card-body aj-cuerpo">
        <div className="fd-aviso falta" role="status">
          Estamos terminando el servidor. La dirección de abajo todavía no responde: te avisaremos cuando la conexión
          esté lista.
        </div>
        <div className="mcp-url">
          <code className="aj-valor">{url}</code>
          <button type="button" className="fd-btn sec" onClick={() => void copiar()}>
            {copiado ? 'Copiada' : 'Copiar'}
          </button>
        </div>
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        <ol className="mcp-pasos">
          <li>En GoHighLevel, abre <b>Agent Studio</b> y entra al agente que quieres conectar.</li>
          <li>
            En <b>Apps</b>, pulsa <b>+ Add custom MCP</b>.
          </li>
          <li>
            En <b>Name</b> escribe «ARIA MCP» y en <b>MCP server URL</b> pega la dirección de arriba.
          </li>
          <li>
            Abre <b>Advanced</b> y elige el método <b>OAuth</b>.
          </li>
          <li>
            Pulsa <b>Add MCP</b> e inicia sesión con tu usuario de Comando Central. Elige la subcuenta y aprueba.
          </li>
        </ol>
      </div>
    </section>
  );
}
