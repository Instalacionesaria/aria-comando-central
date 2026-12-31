'use client';

/* La ventana de una ficha guardada. La abren la sección de cada agente (`TrabajoDelAgente.jsx`) y los Welcome enviados
 * (`OnboardingsDeClientes.jsx`). El HTML va en un `iframe` aislado (`sandbox` sin `allow-same-origin`): es contenido que
 * escribió un agente, y no puede tocar la sesión del panel. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { imprimirFicha } from '../../lib/panelMcp/imprimirFicha.ts';
import { motivo } from './actividadComun.js';
import Pedidos from './Pedidos.jsx';
import Ventana from '../Ventana.jsx';

/* Una ficha guardada (la de una corrida, o la ficha 2 de un onboarding), en una ventana. `camino` lo arma quien la abre,
   con un id que vino del servidor. `corrida`: la suya, para copiar sus textos y pedir cambios (`Pedidos.jsx`). */
export default function VentanaDeLaFicha({ camino, titulo, subtitulo, nombreDelArchivo = titulo, corrida = null, alPedir, alCerrar }) {
  const [html, setHtml] = useState(null);
  const [secciones, setSecciones] = useState([]);
  const [causa, setCausa] = useState(null);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [avisoDelPdf, setAvisoDelPdf] = useState(null);

  const descargar = useCallback(async () => {
    setAvisoDelPdf(null);
    setImprimiendo(true);
    try {
      await imprimirFicha(html, nombreDelArchivo);
    } catch {
      setAvisoDelPdf('El navegador no abrió la impresión. Prueba con Chrome o Edge en una computadora.');
    } finally {
      setImprimiendo(false);
    }
  }, [html, nombreDelArchivo]);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir(camino);
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setHtml(r.datos.html);
        setSecciones(r.datos.secciones ?? []);
      } else setCausa(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, [camino]);

  return (
    <Ventana titulo={titulo} subtitulo={subtitulo} clase="mcp-ficha" alCerrar={alCerrar}>
      <div className="aj-cuerpo">
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : html === null ? (
          <p className="aj-ayuda">Cargando la ficha…</p>
        ) : (
          <>
            <div className="mcp-ficha-pdf">
              <button type="button" className="fd-btn" disabled={imprimiendo} onClick={() => void descargar()}>
                {imprimiendo ? 'Preparando…' : 'Descargar PDF'}
              </button>
              <span className="aj-ayuda">En la ventana que se abre, elige «Guardar como PDF» como destino.</span>
            </div>
            {avisoDelPdf ? (
              <div className="fd-aviso mal" role="alert">
                {avisoDelPdf}
              </div>
            ) : null}
            {corrida ? <Pedidos corrida={corrida} html={html} secciones={secciones} alPedir={alPedir} /> : null}
            <iframe className="mcp-ficha-marco" title="La ficha guardada" sandbox="allow-scripts" srcDoc={html} />
          </>
        )}
      </div>
    </Ventana>
  );
}
