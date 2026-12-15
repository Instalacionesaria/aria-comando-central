'use client';

/* Los cascarones de los agentes (panel de ARIA MCP, 2026-12-15): una fila de botones, uno por agente, y cada uno abre
 * una ventana con el texto que se pega en GoHighLevel como instrucciones del agente, un botón para copiarlo y lo demás
 * que hay que configurar (nombre, disparador y apps).
 *
 * Sirve para armar un agente nuevo y para VOLVER AL ORIGINAL si alguien editó el de GoHighLevel. Por eso el texto sale
 * del código (`lib/mcp/cascaron.ts`) y no se puede editar desde acá. Lo ven todos los que ven el panel. */

import { useCallback, useEffect, useRef, useState } from 'react';
import Ventana from '../Ventana.jsx';
import { AGENTES_DEL_CASCARON, cascaronDe } from '../../lib/mcp/cascaron.ts';

export default function Cascarones() {
  const [abierto, setAbierto] = useState(null);
  const agente = AGENTES_DEL_CASCARON.find((a) => a.clave === abierto) ?? null;

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        <p className="aj-ayuda">
          En GoHighLevel, crea un agente por cada uno (el nombre del botón es el sugerido) y pega su cascarón en sus instrucciones.
        </p>
        <div className="mcp-cascarones">
          {AGENTES_DEL_CASCARON.map((a) => (
            <button type="button" key={a.clave} className="fd-btn sec" aria-haspopup="dialog" onClick={() => setAbierto(a.clave)}>
              {a.nombreEnGhl}
            </button>
          ))}
        </div>
      </div>
      {agente ? <VentanaDelCascaron agente={agente} alCerrar={() => setAbierto(null)} /> : null}
    </div>
  );
}

function VentanaDelCascaron({ agente, alCerrar }) {
  const texto = cascaronDe(agente.clave);
  const [copiado, setCopiado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const reloj = useRef(null);
  const bloque = useRef(null);
  useEffect(() => () => clearTimeout(reloj.current), []);

  const copiar = useCallback(async () => {
    let listo = false;
    try {
      await navigator.clipboard.writeText(texto);
      listo = true;
    } catch {
      /* Medido el 2026-12-15: hay navegadores (y paneles embebidos) que niegan el permiso de escribir en el
         portapapeles. Entonces se selecciona el bloque y se copia la selección, que no pide permiso; si tampoco se
         puede, el texto queda seleccionado para que la persona lo copie con el teclado. */
      const pre = bloque.current;
      const seleccion = typeof window === 'undefined' ? null : window.getSelection();
      if (pre && seleccion) {
        seleccion.selectAllChildren(pre);
        try {
          listo = document.execCommand('copy');
        } catch {
          listo = false;
        }
      }
    }
    clearTimeout(reloj.current);
    if (listo) {
      setAviso(null);
      setCopiado(true);
      reloj.current = setTimeout(() => setCopiado(false), 2000);
    } else {
      setCopiado(false);
      setAviso('El navegador no dejó copiar. El texto quedó seleccionado: cópialo con Ctrl+C (o Cmd+C).');
    }
  }, [texto]);

  return (
    <Ventana titulo={agente.nombreEnGhl} subtitulo={`Cascarón del agente · clave ${agente.clave}`} clase="mcp-cascaron" alCerrar={alCerrar}>
      <div className="aj-cuerpo">
        <dl className="mcp-cascaron-datos">
          <dt>Nombre sugerido en GoHighLevel</dt>
          <dd>{agente.nombreEnGhl}</dd>
          <dt>Disparador</dt>
          <dd>{agente.disparador}</dd>
          <dt>Apps</dt>
          <dd>{['ARIA MCP', ...agente.apps].join(' · ')}</dd>
        </dl>
        <pre ref={bloque} className="mcp-texto" tabIndex={0} aria-label={`Cascarón de ${agente.nombreEnGhl}`}>
          {texto}
        </pre>
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        <div className="fd-acciones">
          <button type="button" className="fd-btn" onClick={() => void copiar()}>
            {copiado ? 'Copiado' : 'Copiar el cascarón'}
          </button>
        </div>
        <p className="para-lectores" role="status">
          {copiado ? 'Cascarón copiado' : ''}
        </p>
      </div>
    </Ventana>
  );
}
