'use client';

/* Un paso de una sección del panel de ARIA MCP (2026-12-10): el número, el título, una línea que dice para qué sirve
 * y, debajo, su tarjeta. Las secciones se leen de arriba abajo como un paso a paso.
 *
 * Con `alAlternar` se puede cerrar (2026-12-23): la cabecera es un botón con el estado a la derecha, y cerrado quedan sólo
 * el título y el estado. Su contenido sigue MONTADO (`hidden`): cerrar no pierde un formulario a medio llenar. */

import { useId } from 'react';

export default function Paso({ numero, titulo, ayuda, opcional = false, estado = null, abierto = true, alAlternar = null, children }) {
  const id = useId();
  const listo = estado?.listo === true;
  const marca = (
    <span className={listo ? 'mcp-paso-n listo' : 'mcp-paso-n'} aria-hidden="true">
      {listo ? '✓' : numero}
    </span>
  );
  const nombre = (
    <>
      <span className="para-lectores">Paso {numero}: </span>
      {titulo}
      {opcional ? <span className="mcp-paso-opcional"> · opcional</span> : null}
    </>
  );

  if (!alAlternar) {
    return (
      <section className="mcp-paso" aria-labelledby={id}>
        <div className="mcp-paso-cabeza">
          {marca}
          <div className="mcp-paso-texto">
            <h2 className="mcp-paso-titulo" id={id}>
              {nombre}
            </h2>
            {ayuda ? <p className="mcp-paso-ayuda">{ayuda}</p> : null}
          </div>
        </div>
        <div className="mcp-paso-cuerpo">{children}</div>
      </section>
    );
  }

  return (
    <section className={abierto ? 'mcp-paso plegable abierto' : 'mcp-paso plegable'} aria-labelledby={id}>
      <h2 className="mcp-paso-titulo">
        <button type="button" className="mcp-paso-boton" aria-expanded={abierto} aria-controls={`${id}-cuerpo`} onClick={alAlternar}>
          {marca}
          <span className="mcp-paso-nombre" id={id}>
            {nombre}
          </span>
          {estado ? (
            <span className={`chip ${estado.listo === true ? 'ok' : estado.listo === false ? 'warn' : 'dev'}`}>{estado.texto}</span>
          ) : null}
          <span className="mcp-paso-flecha" aria-hidden="true">
            ›
          </span>
        </button>
      </h2>
      <div className="mcp-paso-cuerpo" id={`${id}-cuerpo`} hidden={!abierto}>
        {ayuda ? <p className="mcp-paso-ayuda">{ayuda}</p> : null}
        {children}
      </div>
    </section>
  );
}
