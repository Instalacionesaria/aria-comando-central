'use client';

/* La aprobación de una conexión del ARIA MCP (Paso 1).
 *
 * GoHighLevel abre esto en medio de su login. La persona ve QUIÉN pide (el nombre que dice el cliente, que no está
 * verificado, y el anfitrión al que vuelve el código, que sí), elige la cuenta —la subcuenta de GoHighLevel cuyos
 * datos va a leer y escribir el agente— y aprueba. Si tiene el segundo factor, lo escribe. El equipo de ARIA puede
 * cambiar de empresa con el selector para conectar a nombre de un cliente.
 *
 * Al aprobar, el navegador va al retorno de GoHighLevel con el código: una navegación completa, no un enrutado. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { useSesion } from '../../app/sesion-contexto.tsx';
import { clienteQueSeMira } from '../../lib/foco.ts';
import SelectorDeEmpresa from '../SelectorDeEmpresa.jsx';

export default function ConectarPedido({ pedido }) {
  const sesion = useSesion();
  // El cliente al que ARIA o la empresa entraron: se conecta la suya. Sin ninguno, las de la empresa (2026-12-23).
  const cliente = sesion?.cuentas ? clienteQueSeMira(sesion.cuentas) : null;
  const conClientes = !cliente && sesion?.cuentas?.limitado === false && sesion.cuentas.visibles.some((c) => c.esDeComprador === true);
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);
  const [cuenta, setCuenta] = useState(null);
  const [codigo, setCodigo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir(`/api/oauth/pedido/${encodeURIComponent(pedido)}`);
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setDatos(r.datos);
        if (r.datos.cuentas?.length === 1) setCuenta(r.datos.cuentas[0].id);
      } else setCausa(r.tipo === 'rechazado' ? (r.detalle ?? 'El pedido de conexión no es válido.') : 'No llegó al servidor.');
    })();
    return () => {
      vigente = false;
    };
  }, [pedido]);

  const aprobar = useCallback(async () => {
    if (!cuenta) {
      setAviso('Elige la cuenta que vas a conectar.');
      return;
    }
    setOcupado(true);
    setAviso(null);
    const r = await pedir('/api/oauth/aprobar', { metodo: 'POST', cuerpo: { pedido, cuentaId: cuenta, codigo: codigo || undefined } });
    if (r.tipo !== 'datos') {
      setOcupado(false);
      setAviso(r.tipo === 'rechazado' ? (r.detalle ?? `El servidor respondió ${r.estado}.`) : 'No llegó al servidor. No se aprobó nada.');
      return;
    }
    window.location.assign(r.datos.url);
  }, [codigo, cuenta, pedido]);

  return (
    <main className="mcp-conectar">
      <div className="card mcp-conectar-caja">
        <div className="card-head">
          <img className="nb-logo" src="/brand/assets/logos/aria-wordmark-dark.svg" alt="ARIA" />
          <span className="hint">Conectar ARIA MCP</span>
        </div>
        <div className="card-body aj-cuerpo">
          {causa ? (
            <div className="fd-aviso mal" role="alert">
              {causa}
            </div>
          ) : datos === null ? (
            <p className="aj-ayuda">Cargando…</p>
          ) : (
            <>
              <p className="mcp-bajada">
                <b>{datos.cliente}</b> <span className="aj-ayuda">(nombre no verificado)</span> quiere usar ARIA MCP con tu
                usuario. Volverá a <b>{datos.retorno}</b>.
              </p>
              <p className="aj-ayuda">
                El agente va a leer y guardar los datos de los leads de la cuenta que elijas, y nada más. Puedes
                desconectarla cuando quieras desde el panel ARIA MCP.
              </p>
              {sesion?.puedeCambiarDeEmpresa ? (
                <div className="mcp-empresa">
                  <SelectorDeEmpresa sesion={sesion} />
                  {datos.aNombreDelCliente ? (
                    <p className="aj-ayuda">Conectas a nombre de {datos.empresa}: el cliente lo verá como «conectado por ARIA».</p>
                  ) : null}
                </div>
              ) : null}
              <fieldset className="mcp-tipos">
                <legend>Cuenta de {cliente ? cliente.nombre : datos.empresa}</legend>
                {datos.cuentas.length === 0 ? (
                  <p className="aj-ayuda">
                    Ninguna cuenta tiene su subcuenta de GoHighLevel vinculada. Vincúlala primero en el panel{' '}
                    <a className="mcp-enlace" href="/mcp">
                      ARIA MCP
                    </a>{' '}
                    (paso 2 de Conexiones) y vuelve a conectar desde GoHighLevel.
                  </p>
                ) : null}
                {conClientes ? (
                  <p className="aj-ayuda">
                    Para conectar la de un cliente, entra primero a ese cliente en el panel ARIA MCP y vuelve a conectar desde GoHighLevel.
                  </p>
                ) : null}
                {datos.cuentas.map((c) => (
                  <label className="mcp-tipo" key={c.id}>
                    <input type="radio" name="cuenta" checked={cuenta === c.id} onChange={() => setCuenta(c.id)} />
                    <span>
                      <b>{c.nombre}</b>
                      <span className="aj-ayuda">Subcuenta {c.subcuenta}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {datos.pideCodigo ? (
                <div className="fd-campo">
                  <label htmlFor="conectarCodigo">Código del segundo factor</label>
                  <input
                    id="conectarCodigo"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value)}
                  />
                </div>
              ) : null}
              {aviso ? (
                <div className="fd-aviso mal" role="alert">
                  {aviso}
                </div>
              ) : null}
              <div className="fd-acciones">
                <button type="button" className="fd-btn" disabled={ocupado || datos.cuentas.length === 0} onClick={() => void aprobar()}>
                  {ocupado ? 'Aprobando…' : 'Aprobar'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
