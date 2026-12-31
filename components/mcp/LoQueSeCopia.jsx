'use client';

/* Un botón por cada texto que se copia de un documento: los prompts, el guion y los anuncios. Salen de los `<pre data-copiar>`:
 * se leen con `DOMParser`, que no ejecuta nada, y se copian tal cual. Los usan la ventana de quien vendió (`Pedidos.jsx`) y el
 * documento del cliente (`DocumentoDelAgente.jsx`). */

import { useCallback, useMemo, useState } from 'react';
import { unirLoQueSeCopia } from '../../lib/panelMcp/embudo.ts';

function copiablesDe(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return unirLoQueSeCopia([...doc.querySelectorAll('pre[data-copiar]')].map((p) => ({ nombre: p.getAttribute('data-copiar') ?? '', texto: p.textContent ?? '' })));
}

export default function LoQueSeCopia({ html }) {
  const textos = useMemo(() => copiablesDe(html), [html]);
  const [copiado, setCopiado] = useState(null);
  const [noCopio, setNoCopio] = useState(false);

  const copiar = useCallback(async (t) => {
    try {
      await navigator.clipboard.writeText(t.texto);
      setCopiado(t.nombre);
      setNoCopio(false);
    } catch {
      setCopiado(null);
      setNoCopio(true);
    }
  }, []);

  if (textos.length === 0) return null;
  return (
    <>
      <div className="mcp-pedidos-fila" role="group" aria-label="Copiar los textos">
        {textos.map((t) => (
          <button key={t.nombre} type="button" className="fd-btn sec" onClick={() => void copiar(t)}>
            {copiado === t.nombre ? `Copiado: ${t.nombre}` : `Copiar ${t.nombre.charAt(0).toLowerCase()}${t.nombre.slice(1)}`}
          </button>
        ))}
      </div>
      {noCopio ? (
        <div className="fd-aviso mal" role="alert">
          El navegador no dejó copiar. Selecciona el texto en el documento y cópialo a mano.
        </div>
      ) : null}
      <span className="mcp-solo-lector" role="status">
        {copiado ? `Copiado: ${copiado}` : ''}
      </span>
    </>
  );
}
