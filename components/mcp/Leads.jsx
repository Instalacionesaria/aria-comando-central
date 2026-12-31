'use client';

/* Ventas › Leads (rediseño, V7, 2026-12-31): todos los leads de la cuenta, con su calificación, sus documentos y su cita. Al
 * tocar uno se abre su historia (`FichaDelLead.jsx`), acá mismo, y al volver la lista está como se dejó.
 *
 * Filtra, busca y pagina el SERVIDOR (`POST /api/panel-mcp/leads`): ARIA recibe miles por mes. Cada pedido lleva su turno: la
 * respuesta de una búsqueda vieja que llega tarde se descarta.
 *
 * La calificación la pone un flujo de GoHighLevel, no un agente: por eso esto es una lista y no una mascota. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { cuentasDelPanel } from '../../lib/foco.ts';
import { CUADRANTES } from '../../lib/negocio/cuadrantesDelIcp.ts';
import { diaYHora, motivo } from './actividadComun.js';
import Calificacion from './Calificacion.jsx';
import FichaDelLead from './FichaDelLead.jsx';
import VentanaDeLaFicha from './VentanaDeLaFicha.jsx';

const FILTROS = [
  { clave: 'con_cita', nombre: 'Con cita' },
  { clave: 'cita_hoy', nombre: 'Cita hoy' },
  { clave: 'llamada_hecha', nombre: 'Llamada hecha' },
  { clave: 'sin_cita', nombre: 'Sin cita' },
  { clave: 'todos', nombre: 'Todos' },
];
const ESPERA_AL_ESCRIBIR_MS = 300;
const MILES = new Intl.NumberFormat('es-PE');

export default function Leads({ sesion, visible }) {
  const [filtro, setFiltro] = useState({ cita: 'con_cita', calificacion: '', texto: '' });
  const [escrito, setEscrito] = useState('');
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);
  const [sumando, setSumando] = useState(false);
  const [abierto, setAbierto] = useState(null);
  const [viendo, setViendo] = useState(null);
  const turno = useRef(0);
  const lista = useRef(null);
  const variasCuentas = sesion?.cuentas ? cuentasDelPanel(sesion.cuentas).length > 1 : false;
  const nombreDeLaCuenta = new Map((sesion?.cuentas?.visibles ?? []).map((c) => [c.id, c.nombre]));

  const leer = useCallback(
    async (cursor = null) => {
      const mio = (turno.current += 1);
      if (cursor) setSumando(true);
      const { cita, calificacion, texto } = filtro;
      const r = await pedir('/api/panel-mcp/leads', { metodo: 'POST', cuerpo: { cita, ...(calificacion ? { calificacion } : {}), ...(texto ? { texto } : {}), ...(cursor ? { cursor } : {}) } });
      if (mio !== turno.current) return;
      setSumando(false);
      if (r.tipo !== 'datos') {
        setCausa(motivo(r));
        return;
      }
      setCausa(null);
      // `de`: con qué filtro se pidió. El cursor de uno no sirve para otro.
      setDatos((antes) => (cursor && antes ? { ...r.datos, de: filtro, conteos: antes.conteos, leads: [...antes.leads, ...r.datos.leads] } : { ...r.datos, de: filtro }));
    },
    [filtro],
  );
  useEffect(() => {
    if (visible) void leer();
  }, [leer, visible]);

  // Buscar mira a todos: con «Con cita» puesto, no encontrar a alguien se leería como que no existe.
  useEffect(() => {
    const texto = escrito.trim();
    if (texto === filtro.texto) return undefined;
    const t = setTimeout(() => setFiltro((f) => ({ ...f, texto, cita: texto ? 'todos' : f.cita })), ESPERA_AL_ESCRIBIR_MS);
    return () => clearTimeout(t);
  }, [escrito, filtro.texto]);

  const volver = useCallback(() => {
    const id = abierto;
    setAbierto(null);
    // El foco vuelve a la fila de donde salió.
    requestAnimationFrame(() => lista.current?.querySelector(`[data-lead="${id}"]`)?.focus());
  }, [abierto]);

  const c = datos?.conteos;
  const cuantos = c ? (filtro.calificacion ? c[filtro.calificacion] : c.todas) : null;
  return (
    <>
      {abierto ? <FichaDelLead id={abierto} alVolver={volver} /> : null}
      <div className="mcp-leads" hidden={abierto !== null} ref={lista}>
        <div className="mcp-leads-buscar">
          <input type="search" value={escrito} maxLength={80} placeholder="Buscar por nombre, correo o teléfono" aria-label="Buscar un lead" onChange={(e) => setEscrito(e.target.value)} />
          <select
            aria-label="Calificación"
            value={filtro.calificacion}
            // A quien no tiene clasificación casi nunca se le agendó: con «Con cita» la lista saldría vacía.
            onChange={(e) => setFiltro((f) => ({ ...f, calificacion: e.target.value, cita: e.target.value === 'sin_clasificar' ? 'todos' : f.cita }))}
          >
            <option value="">{`Calificación: todas${c ? ` · ${MILES.format(c.todas)}` : ''}`}</option>
            {[...CUADRANTES.slice(1), CUADRANTES[0]].map((q) => (
              <option key={q.clave} value={q.clave}>{`${q.rotulo}${c ? ` · ${MILES.format(c[q.clave])}` : ''}`}</option>
            ))}
          </select>
        </div>
        <div className="mcp-pastillas mcp-leads-filtros" role="group" aria-label="Qué leads ver">
          {FILTROS.map((f) => (
            <button key={f.clave} type="button" className="mcp-pastilla" aria-pressed={filtro.cita === f.clave} onClick={() => setFiltro((x) => ({ ...x, cita: f.clave }))}>
              {f.nombre}
            </button>
          ))}
        </div>
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : null}
        {datos === null ? (
          causa ? null : <p className="aj-ayuda">Cargando…</p>
        ) : datos.leads.length === 0 ? (
          <p className="mcp-leads-vacio" role="status">
            {datos.hayLeads ? 'Ningún lead con ese filtro.' : 'Todavía no llegan leads.'}
          </p>
        ) : (
          <>
            <ul className="mcp-tabla" aria-label="Leads">
              <li className="mcp-tabla-cabeza" aria-hidden="true">
                <span>Lead</span>
                <span>Califica</span>
                <span>Documentos</span>
                <span>Cita</span>
              </li>
              {datos.leads.map((x) => (
                <li key={x.id}>
                  <span className="mcp-tabla-lead">
                    <button type="button" data-lead={x.id} onClick={() => setAbierto(x.id)}>
                      {x.nombre ?? 'sin nombre'}
                    </button>
                    {variasCuentas ? <span>{nombreDeLaCuenta.get(x.cuentaId) ?? 'otra cuenta'}</span> : null}
                    {x.borradoEnElCrm ? <span>borrado en GoHighLevel</span> : null}
                  </span>
                  <span>
                    <Calificacion cual={x.calificacion} />
                  </span>
                  <span className="mcp-tabla-documentos">
                    <Documento nombre="Ficha" d={x.ficha} alVer={() => setViendo({ ...x.ficha, titulo: `Sales Assistant · ${x.nombre ?? 'sin nombre'}` })} />
                    <Documento nombre="Análisis" d={x.analisis} alVer={() => setViendo({ ...x.analisis, titulo: `Sales Coach · ${x.nombre ?? 'sin nombre'}` })} />
                    {!x.ficha && !x.analisis ? <span aria-label="Sin documentos">—</span> : null}
                  </span>
                  <span className="mcp-tabla-cita">{x.cita ? diaYHora(x.cita.el) : `Llegó el ${diaYHora(x.llegoEl, false)}`}</span>
                </li>
              ))}
            </ul>
            <p className="mcp-leads-pie" role="status">
              {cuantos === null ? '' : `${MILES.format(datos.leads.length)} de ${MILES.format(cuantos)}`}
              {datos.siguiente && datos.de === filtro ? (
                <button type="button" className="fd-btn sec" disabled={sumando} onClick={() => void leer(datos.siguiente)}>
                  {sumando ? 'Cargando…' : 'Mostrar más'}
                </button>
              ) : null}
            </p>
          </>
        )}
      </div>
      {viendo ? <VentanaDeLaFicha camino={`/api/panel-mcp/corridas/${viendo.corridaId}/ficha`} titulo={viendo.titulo} alCerrar={() => setViendo(null)} /> : null}
    </>
  );
}

/** Lo que hizo un agente con este lead: se abre, está en camino, o no pudo. */
function Documento({ nombre, d, alVer }) {
  if (!d) return null;
  if (d.conFicha) {
    return (
      <button type="button" className="mcp-tabla-documento" aria-haspopup="dialog" onClick={alVer}>
        {nombre}
      </button>
    );
  }
  return d.estado === 'abierta' ? <span>{nombre}: en curso</span> : <span className="mcp-no-pudo">{nombre}: no pudo</span>;
}
