'use client';

/* La ventana de una ficha guardada. La abren la sección de cada agente (`TrabajoDelAgente.jsx`) y los Welcome enviados
 * (`OnboardingsDeClientes.jsx`). Un documento por secciones sale en las mismas pestañas que ve el cliente, más «Interno» y
 * «Documento completo» (2026-12-31); copiar, pedir y el PDF son siempre del completo. El HTML va en un `iframe` aislado (`sandbox` sin `allow-same-origin`): es contenido que
 * escribió un agente, y no puede tocar la sesión del panel. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { imprimirFicha } from '../../lib/panelMcp/imprimirFicha.ts';
import { conVersiones } from '../../lib/panelMcp/embudo.ts';
import { documentoDe, nombreDeLaPestana } from '../../lib/panelMcp/pestanas.ts';
import { motivo } from './actividadComun.js';
import OtraVersion from './OtraVersion.jsx';
import Pedidos from './Pedidos.jsx';
import Ventana from '../Ventana.jsx';
import { usarTema } from './usarTema.js';

/** La última pestaña: el documento como lo guardó el agente. */
const COMPLETO = 'completo';

/* Una ficha guardada (la de una corrida, o la ficha 2 de un onboarding), en una ventana. `camino` lo arma quien la abre,
   con un id que vino del servidor. `corrida`: la suya, para copiar sus textos y pedir cambios (`Pedidos.jsx`), u otra versión
   (`OtraVersion.jsx`); `enCurso`, si ese agente ya está trabajando para ese lead. */
export default function VentanaDeLaFicha({ camino, titulo, subtitulo, nombreDelArchivo = titulo, corrida = null, enCurso = false, alPedir, alCerrar }) {
  const [html, setHtml] = useState(null);
  const [secciones, setSecciones] = useState([]);
  const [partido, setPartido] = useState({ cabeza: '', pestanas: [] });
  const [abierta, setAbierta] = useState(null);
  const tema = usarTema();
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
        setPartido({ cabeza: r.datos.cabeza ?? '', pestanas: r.datos.pestanas ?? [] });
      } else setCausa(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, [camino]);

  const pestanas = partido.pestanas;
  const pestana = abierta === COMPLETO ? null : (pestanas.find((p) => p.clave === abierta) ?? pestanas[0] ?? null);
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
            {corrida && conVersiones(corrida.agente) ? <OtraVersion corrida={corrida} enCurso={enCurso} alPedir={alPedir} /> : null}
            {corrida ? <Pedidos corrida={corrida} html={html} secciones={secciones} alPedir={alPedir} /> : null}
            {pestanas.length > 0 ? (
              <div className="mcp-pastillas mcp-ficha-pestanas" role="group" aria-label="Partes del documento">
                {[...pestanas, { clave: COMPLETO, nombre: 'Documento completo' }].map((p) => (
                  <button key={p.clave} type="button" className="mcp-pastilla" aria-pressed={pestana ? p === pestana : p.clave === COMPLETO} onClick={() => setAbierta(p.clave)}>
                    {nombreDeLaPestana(p, true)}
                  </button>
                ))}
              </div>
            ) : null}
            <iframe className="mcp-ficha-marco" title={pestana ? nombreDeLaPestana(pestana, true) : 'La ficha guardada'} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcDoc={pestana ? documentoDe(partido.cabeza, [pestana.cuerpo], tema) : html} />
          </>
        )}
      </div>
    </Ventana>
  );
}
