'use client';

/* La actividad de los agentes (panel de ARIA MCP, tanda E del nivel 2, 2026-12-16). La ven ARIA y la administración de
 * la empresa; el cliente final no (decisión del usuario).
 *
 *   · `Requisitos`: por cada cuenta, «Revisar» comprueba lo que el snapshot y la integración tienen que traer (los
 *     campos y el cuadrante, el token y el MCP). A pedido, porque la prueba del token llama a GoHighLevel.
 *   · `Corridas`: las últimas corridas de los agentes, con su estado y por qué fallaron, y «Ver ficha», que abre el HTML
 *     que guardó la corrida en una ventana. El HTML va en un `iframe` aislado (`sandbox` sin `allow-same-origin`): es
 *     contenido que escribió un agente, y no puede tocar la sesión del panel. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';
import Ventana from '../Ventana.jsx';

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor.';
}

function fecha(valor) {
  if (!valor) return '—';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

const NOMBRE_DEL_AGENTE = new Map(AGENTES_DEL_CASCARON.map((a) => [a.clave, a.nombreEnGhl.replace(/^MCP · /, '')]));

const ESTADOS = {
  lista: { clase: 'ok', texto: 'Lista' },
  abierta: { clase: 'dev', texto: 'Corriendo' },
  fallida: { clase: 'crit', texto: 'Falló' },
  cancelada: { clase: 'warn', texto: 'Cancelada' },
};

export function Requisitos({ sesion }) {
  const cuentas = sesion?.cuentas?.visibles ?? [];
  const [revisiones, setRevisiones] = useState({});

  const revisar = useCallback(async (cuentaId) => {
    setRevisiones((r) => ({ ...r, [cuentaId]: { cargando: true } }));
    const r = await pedir('/api/panel-mcp/requisitos', { metodo: 'POST', cuerpo: { cuentaId } });
    setRevisiones((antes) => ({
      ...antes,
      [cuentaId]: r.tipo === 'datos' ? { requisitos: r.datos.requisitos } : { causa: motivo(r) },
    }));
  }, []);

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        {cuentas.length === 0 ? <p className="aj-ayuda">No hay cuentas a la vista.</p> : null}
        {cuentas.map((c) => {
          const rev = revisiones[c.id];
          const listos = rev?.requisitos ? rev.requisitos.filter((x) => x.ok).length : null;
          return (
            <div className="mcp-cuenta" key={c.id}>
              <div className="mcp-cuenta-cabeza">
                <span className="mcp-cuenta-nombre">
                  {c.nombre}
                  {c.esPorOmision ? <span className="mcp-cuenta-ceja"> · la empresa</span> : null}
                </span>
                <span className="mcp-agente-resumen">
                  {listos !== null ? (
                    <span className={`chip ${listos === rev.requisitos.length ? 'ok' : 'warn'}`}>
                      {listos} de {rev.requisitos.length} listos
                    </span>
                  ) : null}
                  <button type="button" className="fd-btn sec" disabled={rev?.cargando} onClick={() => void revisar(c.id)}>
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
                    <li key={x.clave} className={x.ok ? 'ok' : 'falta'}>
                      <span className="mcp-requisito-marca" aria-hidden="true">
                        {x.ok ? '✓' : '!'}
                      </span>
                      <span>
                        <b>{x.nombre}</b>
                        <span className="para-lectores">{x.ok ? ': listo.' : ': falta.'}</span> {x.texto}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Corridas({ sesion }) {
  const [corridas, setCorridas] = useState(null);
  const [causa, setCausa] = useState(null);
  const [viendo, setViendo] = useState(null);
  const nombreDeLaCuenta = new Map((sesion?.cuentas?.visibles ?? []).map((c) => [c.id, c.nombre]));
  const variasCuentas = (sesion?.cuentas?.visibles ?? []).length > 1;

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/corridas');
    if (r.tipo === 'datos') {
      setCorridas(r.datos.corridas ?? []);
      setCausa(null);
    } else setCausa(motivo(r));
  }, []);

  useEffect(() => {
    void leer();
  }, [leer]);

  return (
    <div className="card mcp-tarjeta">
      {causa ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        </div>
      ) : corridas === null ? (
        <div className="card-body">
          <p className="aj-ayuda">Cargando…</p>
        </div>
      ) : corridas.length === 0 ? (
        <div className="card-body">
          <p className="aj-ayuda">Todavía no corrió ningún agente.</p>
        </div>
      ) : (
        <ul className="rows mcp-filas mcp-personas">
          {corridas.map((c) => (
            <li className="row-i mcp-fila" key={c.id}>
              <span className="mcp-persona">
                <span className="rn">
                  {NOMBRE_DEL_AGENTE.get(c.agente) ?? c.agente} · {c.lead ?? 'sin lead'}
                </span>
                <span className="mcp-persona-datos">
                  {fecha(c.abiertaEl)}
                  {variasCuentas ? ` · ${nombreDeLaCuenta.get(c.cuentaId) ?? 'otra cuenta'}` : ''}
                  {c.version ? ` · ${c.version}` : ''}
                </span>
                {c.error ? <span className="mcp-persona-datos mcp-error">{c.error}</span> : null}
              </span>
              <span className="mcp-persona-acciones">
                <span className={`chip ${ESTADOS[c.estado]?.clase ?? 'warn'}`}>{ESTADOS[c.estado]?.texto ?? c.estado}</span>
                {c.conFicha ? (
                  <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setViendo(c)}>
                    Ver ficha
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {viendo ? <VentanaDeLaFicha corrida={viendo} alCerrar={() => setViendo(null)} /> : null}
    </div>
  );
}

function VentanaDeLaFicha({ corrida, alCerrar }) {
  const [html, setHtml] = useState(null);
  const [causa, setCausa] = useState(null);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir(`/api/panel-mcp/corridas/${corrida.id}/ficha`);
      if (!vigente) return;
      if (r.tipo === 'datos') setHtml(r.datos.html);
      else setCausa(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, [corrida.id]);

  return (
    <Ventana
      titulo={`${NOMBRE_DEL_AGENTE.get(corrida.agente) ?? corrida.agente} · ${corrida.lead ?? 'sin lead'}`}
      subtitulo={fecha(corrida.abiertaEl)}
      clase="mcp-ficha"
      alCerrar={alCerrar}
    >
      <div className="aj-cuerpo">
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : html === null ? (
          <p className="aj-ayuda">Cargando la ficha…</p>
        ) : (
          <iframe className="mcp-ficha-marco" title="La ficha que guardó el agente" sandbox="allow-scripts" srcDoc={html} />
        )}
      </div>
    </Ventana>
  );
}
