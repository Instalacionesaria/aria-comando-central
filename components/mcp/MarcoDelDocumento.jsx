'use client';

/* Un documento de un agente, dibujado dentro de la página del panel (rediseño, V4, 2026-12-31): del alto de su contenido, sin
 * una segunda barra de desplazamiento.
 *
 * LO ESCRIBIÓ UN AGENTE, así que va en un marco aislado. Lleva `allow-same-origin` para poder medirle el alto, y por eso NUNCA
 * `allow-scripts`: nada de lo que traiga se ejecuta. Los dos juntos le darían la sesión de quien lo mira (prueba 532; es el mismo
 * trato que el marco que se imprime, `lib/panelMcp/imprimirFicha.ts`). `allow-popups` es para que una fuente abra afuera. */

import { useCallback, useEffect, useRef, useState } from 'react';

/** Mientras carga, y si el navegador no deja medir. */
const ALTO_INICIAL = 420;

export default function MarcoDelDocumento({ titulo, html }) {
  const marco = useRef(null);
  const mirando = useRef(null);
  const [alto, setAlto] = useState(ALTO_INICIAL);

  const medir = useCallback(() => {
    mirando.current?.disconnect();
    const doc = marco.current?.contentDocument;
    if (!doc?.body) return;
    // El borde del marco también cuenta en su alto: sin sumarlo, aparece una barra de desplazamiento adentro.
    const borde = marco.current.offsetHeight - marco.current.clientHeight;
    const poner = () => setAlto(Math.max(120, Math.ceil(doc.body.getBoundingClientRect().height) + borde));
    poner();
    // Un desplegable que se abre, o la letra que termina de cargar, cambian el alto.
    mirando.current = new ResizeObserver(poner);
    mirando.current.observe(doc.body);
  }, []);
  useEffect(() => () => mirando.current?.disconnect(), []);

  return <iframe className="mcp-documento-marco" title={titulo} ref={marco} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={html} style={{ height: alto }} onLoad={medir} />;
}
