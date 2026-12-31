'use client';

/* Un lead por dentro (rediseño, V7, 2026-12-31): quién es, lo que respondió y todo lo que pasó con él, en orden, con el
 * documento de cada agente. Sin «volver a intentar» para Sales Assistant ni Sales Coach: no existe, y el dueño no lo quiso. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { CUADRANTES } from '../../lib/negocio/cuadrantesDelIcp.ts';
import { minutosDe } from '../../lib/panelMcp/embudo.ts';
import { NOMBRE_DEL_AGENTE, diaYHora, fecha, motivo } from './actividadComun.js';
import Calificacion from './Calificacion.jsx';
import VentanaDeLaFicha from './VentanaDeLaFicha.jsx';

const ROTULO = new Map(CUADRANTES.map((c) => [c.clave, c.rotulo]));
const COMO_FUE = { lista: 'terminó', abierta: 'está trabajando', fallida: 'no pudo', cancelada: 'se canceló' };

/** Qué se dice de cada paso. */
function titulo(p) {
  switch (p.tipo) {
    case 'llego':
      return 'Llegó';
    case 'calificacion':
      return `${p.cuadrante ? `Quedó en ${ROTULO.get(p.cuadrante) ?? p.cuadrante}` : 'Se quedó sin calificación'}${p.aMasTardar ? ' (a más tardar)' : ''}`;
    case 'cita':
      return `Reservó una cita para el ${diaYHora(p.para)}${p.cancelada ? ' · cancelada' : ''}`;
    case 'corrida':
      return `${NOMBRE_DEL_AGENTE.get(p.agente) ?? p.agente} ${COMO_FUE[p.estado] ?? p.estado}`;
    case 'llamada':
      return 'Tuvo la llamada de venta';
    case 'pago':
      return 'Pagó';
    default:
      return p.que === 'agendado' ? 'Agendó su llamada de inicio' : 'Envió su formulario de inicio';
  }
}

export default function FichaDelLead({ id, alVolver }) {
  const [h, setH] = useState(null);
  const [causa, setCausa] = useState(null);
  const [viendo, setViendo] = useState(null);
  const encabezado = useRef(null);

  const leer = useCallback(async () => {
    const r = await pedir(`/api/panel-mcp/leads/${encodeURIComponent(id)}`);
    if (r.tipo === 'datos') {
      setH(r.datos);
      setCausa(null);
    } else setCausa(r.tipo === 'rechazado' && r.estado === 404 ? 'Este lead ya no está en la cuenta.' : motivo(r));
  }, [id]);
  useEffect(() => {
    void leer();
  }, [leer]);
  useEffect(() => {
    encabezado.current?.focus();
  }, [h === null]);

  return (
    <div className="mcp-lead">
      <button type="button" className="mcp-volver" onClick={alVolver}>
        ← Todos los leads
      </button>
      {causa ? (
        <div className="fd-aviso mal" role="alert">
          {causa}
        </div>
      ) : h === null ? (
        <p className="aj-ayuda" ref={encabezado} tabIndex={-1}>
          Cargando…
        </p>
      ) : (
        <>
          <header className="mcp-lead-cabeza">
            <h2 ref={encabezado} tabIndex={-1}>
              {h.lead.nombre ?? 'sin nombre'}
            </h2>
            <Calificacion cual={h.lead.calificacion} />
            <p>{[h.lead.telefono, h.lead.correo, h.lead.borradoEnElCrm ? 'borrado en GoHighLevel' : null].filter(Boolean).join(' · ') || 'Sin teléfono ni correo.'}</p>
          </header>
          <section className="mcp-bloque">
            <h3>Qué pasó</h3>
            <ol className="mcp-flujo-pasos">
              {h.pasos.map((p, i) => (
                <li key={`${p.tipo}-${p.id ?? i}`}>
                  <span className="mcp-lead-paso">
                    <b>{titulo(p)}</b>
                    <span>{fecha(p.el)}</span>
                    {p.error ? <span className="mcp-error">{p.error}</span> : null}
                  </span>
                  {p.conFicha ? (
                    <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setViendo(p)}>
                      Ver documento
                    </button>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
          {h.respuestas.length > 0 ? (
            <section className="mcp-bloque">
              <h3>Lo que respondió</h3>
              <dl className="mcp-lead-respuestas">
                {h.respuestas.map((r) => (
                  <div key={r.pregunta}>
                    <dt>{r.pregunta}</dt>
                    <dd>{r.valor}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
        </>
      )}
      {viendo ? (
        <VentanaDeLaFicha
          camino={`/api/panel-mcp/corridas/${viendo.id}/ficha`}
          corrida={viendo}
          enCurso={(h?.pasos ?? []).some((p) => p.tipo === 'corrida' && p.agente === viendo.agente && p.estado === 'abierta' && Date.now() - Date.parse(p.el) < minutosDe(p.agente) * 60_000)}
          alPedir={leer}
          titulo={`${NOMBRE_DEL_AGENTE.get(viendo.agente) ?? viendo.agente} · ${h?.lead.nombre ?? 'sin nombre'}`}
          subtitulo={fecha(viendo.el)}
          // La del Brief se le manda al cliente: el archivo no lleva el nombre del agente.
          nombreDelArchivo={viendo.agente === 'brief' && h?.lead.nombre ? `Ficha de cliente · ${h.lead.nombre}` : undefined}
          alCerrar={() => setViendo(null)}
        />
      ) : null}
    </div>
  );
}
