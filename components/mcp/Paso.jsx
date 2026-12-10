'use client';

/* Un paso de una sección del panel de ARIA MCP (2026-12-10): el número, el título, una línea que dice para qué sirve
 * y, debajo, su tarjeta. Las secciones se leen de arriba abajo como un paso a paso. */

import { useId } from 'react';

export default function Paso({ numero, titulo, ayuda, opcional = false, children }) {
  const id = useId();
  return (
    <section className="mcp-paso" aria-labelledby={id}>
      <div className="mcp-paso-cabeza">
        <span className="mcp-paso-n" aria-hidden="true">
          {numero}
        </span>
        <div className="mcp-paso-texto">
          <h2 className="mcp-paso-titulo" id={id}>
            <span className="para-lectores">Paso {numero}: </span>
            {titulo}
            {opcional ? <span className="mcp-paso-opcional"> · opcional</span> : null}
          </h2>
          {ayuda ? <p className="mcp-paso-ayuda">{ayuda}</p> : null}
        </div>
      </div>
      <div className="mcp-paso-cuerpo">{children}</div>
    </section>
  );
}
