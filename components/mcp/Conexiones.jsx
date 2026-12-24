'use client';

/* La conexión del ARIA MCP de cada cuenta (panel `/mcp`): si está viva, qué agentes la usan, con qué persona se conectó (o
 * «ARIA», si la conectó el equipo a nombre del cliente), cuándo se usó por última vez, y «Desconectar».
 *
 * Desde el 2026-12-23 va DENTRO de su cuenta, en el paso de la integración (`Integracion.jsx`): antes era un paso aparte.
 * `usarConexiones` las lee una vez para todas las cuentas; `ConexionDeLaCuenta` dibuja las de una.
 *
 * Dice el estado REAL (tanda D, 2026-12-16): viva, cortada (y por qué) o vencida, con la misma regla que el MCP aplica en
 * cada llamada; el último error si lo hubo, y si quedó reemplazada por una más nueva de la misma cuenta.
 *
 * DESCONECTAR deja sin trabajar a todos los agentes de la cuenta en su llamada siguiente, y volver exige repetir la
 * conexión en GoHighLevel. Por eso se confirma en una ventana, con una casilla: un clic de más no alcanza. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';
import Ventana from '../Ventana.jsx';

const ESTADOS = {
  viva: { clase: 'ok', texto: 'Conectado' },
  cortada: { clase: 'crit', texto: 'Cortado' },
  vencida: { clase: 'warn', texto: 'Vencido' },
};

const NOMBRE_DEL_AGENTE = new Map(AGENTES_DEL_CASCARON.map((a) => [a.clave, a.nombreEnGhl.replace(/^MCP · /, '')]));

function fecha(valor) {
  if (!valor) return 'nunca';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

function motivo(r) {
  return r.tipo === 'rechazado' ? (r.detalle ?? `El servidor respondió ${r.estado}.`) : 'No llegó al servidor.';
}

/** Las conexiones de las cuentas del panel: `{ conexiones, causa, leer }`. `conexiones` es `null` hasta que llegan. */
export function usarConexiones(alLeer) {
  const [conexiones, setConexiones] = useState(null);
  const [causa, setCausa] = useState(null);
  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/conexiones');
    if (r.tipo === 'datos') {
      setConexiones(r.datos.conexiones ?? []);
      setCausa(null);
      alLeer?.(r.datos.conexiones ?? []);
    } else setCausa(motivo(r));
  }, [alLeer]);
  useEffect(() => {
    void leer();
  }, [leer]);
  return { conexiones, causa, leer };
}

/** @param conexiones las de ESTA cuenta, o `null` si todavía no llegaron. */
export function ConexionDeLaCuenta({ cuenta, conexiones, alDesconectar }) {
  const [porDesconectar, setPorDesconectar] = useState(null);
  if (conexiones === null) return null;

  return (
    <div className="mcp-conexion">
      {conexiones.length === 0 ? (
        <div className="mcp-cuenta-cabeza">
          <span className="mcp-conexion-nombre">ARIA MCP</span>
          <span className="mcp-persona-datos">Todavía sin conectar: se hace en el paso 4.</span>
        </div>
      ) : null}
      {conexiones.map((c) => (
        <div className="mcp-conexion-una" key={c.id}>
          <div className="mcp-cuenta-cabeza">
            <span className="mcp-conexion-nombre">ARIA MCP</span>
            <span className="mcp-agente-resumen">
              {c.reemplazada ? <span className="chip warn">Reemplazada</span> : null}
              <span className={`chip ${ESTADOS[c.estado]?.clase ?? 'warn'}`}>{ESTADOS[c.estado]?.texto ?? c.estado}</span>
            </span>
          </div>
          {c.motivo ? <div className={`fd-aviso ${c.estado === 'cortada' ? 'mal' : 'falta'}`}>{c.motivo}</div> : null}
          {c.reemplazada ? (
            <p className="aj-ayuda">Hay una conexión más nueva en esta cuenta y ésta no se usó desde entonces: puedes desconectarla.</p>
          ) : null}
          <dl className="mcp-datos">
            <dt>Agentes</dt>
            <dd>{c.agentes?.length ? c.agentes.map((a) => NOMBRE_DEL_AGENTE.get(a) ?? a).join(' · ') : 'ninguno en 30 días'}</dd>
            <dt>Conectó</dt>
            <dd>{c.porLaPlataforma ? 'ARIA, a tu nombre' : c.persona}</dd>
            <dt>Desde</dt>
            <dd>{c.cliente}</dd>
            <dt>Conectada</dt>
            <dd>{fecha(c.creadaEl)}</dd>
            <dt>Último uso</dt>
            <dd>{fecha(c.ultimoUsoEl)}</dd>
            {c.ultimoError ? (
              <>
                <dt>Último error</dt>
                <dd>
                  {c.ultimoError.herramienta}
                  {c.ultimoError.codigo ? ` · ${c.ultimoError.codigo}` : ''} · {fecha(c.ultimoError.el)}
                </dd>
              </>
            ) : null}
          </dl>
          <button type="button" className="mcp-desconectar" aria-haspopup="dialog" onClick={() => setPorDesconectar(c)}>
            Desconectar el ARIA MCP
          </button>
        </div>
      ))}
      {porDesconectar ? (
        <Desconectar
          cuenta={cuenta}
          conexion={porDesconectar}
          alCerrar={() => setPorDesconectar(null)}
          alDesconectar={() => {
            setPorDesconectar(null);
            alDesconectar();
          }}
        />
      ) : null}
    </div>
  );
}

function Desconectar({ cuenta, conexion, alCerrar, alDesconectar }) {
  const [entendido, setEntendido] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [causa, setCausa] = useState(null);

  const desconectar = useCallback(async () => {
    setOcupado(true);
    setCausa(null);
    const r = await pedir(`/api/panel-mcp/conexiones/${conexion.id}`, { metodo: 'DELETE' });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      setCausa(motivo(r));
      return;
    }
    alDesconectar();
  }, [alDesconectar, conexion.id]);

  return (
    <Ventana titulo="Desconectar el ARIA MCP" subtitulo={cuenta} alCerrar={alCerrar}>
      <div className="aj-cuerpo">
        {conexion.reemplazada ? (
          <p className="aj-ayuda">Es una conexión vieja que ya no se usa. La más nueva de esta cuenta sigue conectada.</p>
        ) : (
          <>
            <p className="aj-ayuda">
              <b>Todos los agentes de {cuenta} dejan de trabajar</b>: no van a poder leer a los leads ni guardar sus fichas. Lo que ya
              guardaron no se borra.
            </p>
            <p className="aj-ayuda">Para volver a conectarlos hay que repetir el paso 4 en GoHighLevel.</p>
          </>
        )}
        <label className="mcp-tipo">
          <input type="checkbox" checked={entendido} onChange={(e) => setEntendido(e.target.checked)} />
          <span>{conexion.reemplazada ? 'Quiero quitar la conexión vieja' : 'Entiendo que los agentes se detienen'}</span>
        </label>
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : null}
        <div className="fd-acciones">
          <button type="button" className="fd-btn" disabled={ocupado} onClick={alCerrar}>
            Dejarlo conectado
          </button>
          <button type="button" className="fd-btn sec aj-peligro" disabled={!entendido || ocupado} onClick={() => void desconectar()}>
            {ocupado ? 'Desconectando…' : 'Desconectar'}
          </button>
        </div>
      </div>
    </Ventana>
  );
}
