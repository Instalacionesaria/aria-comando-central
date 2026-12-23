'use client';

/* «¿Está todo listo?»: la ventana del botón «Revisar» (2026-12-23; antes era una sección de Actividad). La abren la lista
 * de empresas de ARIA y «Conexiones e integraciones» de cada panel.
 *
 * Revisa sola la primera cuenta al abrir, que es la que se pidió; las demás (los clientes de la empresa), con su botón:
 * cada revisión le pregunta a GoHighLevel si el token abre la subcuenta. `revisar(cuenta)` la pone quien abre la ventana,
 * con SU ruta, y devuelve la respuesta de `pedir()`. */

import { useCallback, useEffect, useRef, useState } from 'react';
import Ventana from '../Ventana.jsx';

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor.';
}

export default function Revision({ titulo, cuentas, revisar, alCerrar }) {
  const [revisiones, setRevisiones] = useState({});
  const correr = useCallback(
    async (cuenta) => {
      setRevisiones((r) => ({ ...r, [cuenta.id]: { cargando: true } }));
      const r = await revisar(cuenta);
      setRevisiones((antes) => ({
        ...antes,
        [cuenta.id]: r.tipo === 'datos' ? { requisitos: r.datos.requisitos } : { causa: motivo(r) },
      }));
    },
    [revisar],
  );
  const primera = useRef(cuentas[0]);
  useEffect(() => {
    if (primera.current) void correr(primera.current);
    // Sólo al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Ventana titulo="¿Está todo listo?" subtitulo={titulo} clase="mcp-revision" alCerrar={alCerrar}>
      <div className="aj-cuerpo">
        {cuentas.map((c) => {
          const rev = revisiones[c.id];
          // Lo que se revisa a mano no cuenta: desde aquí no se puede saber si está (tanda F4).
          const comprobables = rev?.requisitos ? rev.requisitos.filter((x) => !x.aMano) : null;
          const listos = comprobables ? comprobables.filter((x) => x.ok).length : null;
          return (
            <div className="mcp-cuenta" key={c.id}>
              <div className="mcp-cuenta-cabeza">
                <span className="mcp-cuenta-nombre">
                  {c.nombre}
                  <span className="mcp-cuenta-ceja">{c.esPorOmision ? ' · la empresa' : ' · cliente'}</span>
                </span>
                <span className="mcp-agente-resumen">
                  {listos !== null ? (
                    <span className={`chip ${listos === comprobables.length ? 'ok' : 'warn'}`}>
                      {listos} de {comprobables.length} listos
                    </span>
                  ) : null}
                  <button type="button" className="fd-btn sec" disabled={rev?.cargando} onClick={() => void correr(c)}>
                    {rev?.cargando ? 'Revisando…' : rev ? 'Volver a revisar' : 'Revisar'}
                  </button>
                </span>
              </div>
              {rev?.causa ? (
                <div className="fd-aviso mal" role="alert">
                  {rev.causa}
                </div>
              ) : null}
              {rev?.requisitos ? (
                <ul className="mcp-requisitos">
                  {rev.requisitos.map((x) => (
                    <li key={x.clave} className={x.aMano ? 'a-mano' : x.ok ? 'ok' : 'falta'}>
                      <span className="mcp-requisito-marca" aria-hidden="true">
                        {x.aMano ? '?' : x.ok ? '✓' : '!'}
                      </span>
                      <span>
                        <b>{x.nombre}</b>
                        <span className="para-lectores">{x.aMano ? ': revisar a mano.' : x.ok ? ': listo.' : ': falta.'}</span> {x.texto}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      </div>
    </Ventana>
  );
}
