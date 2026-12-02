'use client';

/* Las conexiones del ARIA MCP (panel `/mcp`, Paso 1): qué subcuentas de GoHighLevel están conectadas, con qué persona
 * (o «ARIA», si la conectó el equipo a nombre del cliente), cuándo se usaron por última vez, y «Desconectar».
 * Desconectar corta al agente en su llamada siguiente: pide confirmación. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';

function fecha(valor) {
  if (!valor) return 'nunca';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function Conexiones() {
  const [conexiones, setConexiones] = useState(null);
  const [causa, setCausa] = useState(null);
  const [confirmando, setConfirmando] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/conexiones');
    if (r.tipo === 'datos') {
      setConexiones(r.datos.conexiones ?? []);
      setCausa(null);
    } else setCausa(r.tipo === 'rechazado' ? (r.detalle ?? `El servidor respondió ${r.estado}.`) : 'No llegó al servidor.');
  }, []);

  useEffect(() => {
    void leer();
  }, [leer]);

  const desconectar = useCallback(
    async (id) => {
      setOcupado(true);
      const r = await pedir(`/api/panel-mcp/conexiones/${id}`, { metodo: 'DELETE' });
      setOcupado(false);
      setConfirmando(null);
      if (r.tipo !== 'datos') {
        setCausa(r.tipo === 'rechazado' ? (r.detalle ?? `El servidor respondió ${r.estado}.`) : 'No llegó al servidor. No se desconectó nada.');
        return;
      }
      void leer();
    },
    [leer],
  );

  return (
    <section className="card mcp-tarjeta" aria-labelledby="mcpConexiones">
      <div className="card-head" id="mcpConexiones">
        Conexiones
        <span className="hint">{conexiones ? conexiones.length : ''}</span>
      </div>
      <div className="card-body aj-cuerpo">
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : null}
        {conexiones === null && !causa ? <p className="aj-ayuda">Cargando…</p> : null}
        {conexiones && conexiones.length === 0 ? (
          <div className="aj-valor vacio">
            Todavía no hay conexiones. Aparecerán aquí cuando un agente de GoHighLevel se conecte con tu usuario.
          </div>
        ) : null}
        {(conexiones ?? []).map((c) => (
          <div className="mcp-cuenta" key={c.id}>
            <div className="mcp-cuenta-cabeza">
              <span className="mcp-cuenta-nombre">{c.cuenta}</span>
              <span className={`chip ${c.ultimoUsoEl ? 'ok' : 'warn'}`}>{c.ultimoUsoEl ? 'en uso' : 'sin uso todavía'}</span>
            </div>
            <dl className="mcp-datos">
              <dt>Conectó</dt>
              <dd>{c.porLaPlataforma ? 'ARIA, a tu nombre' : c.persona}</dd>
              <dt>Desde</dt>
              <dd>{c.cliente}</dd>
              <dt>Conectada</dt>
              <dd>{fecha(c.creadaEl)}</dd>
              <dt>Último uso</dt>
              <dd>{fecha(c.ultimoUsoEl)}</dd>
            </dl>
            <div className="aj-fila">
              {confirmando === c.id ? (
                <>
                  <span className="aj-ayuda">El agente deja de poder leer y guardar. ¿Desconectar?</span>
                  <button type="button" className="fd-btn sec aj-peligro" disabled={ocupado} onClick={() => void desconectar(c.id)}>
                    {ocupado ? 'Desconectando…' : 'Sí, desconectar'}
                  </button>
                  <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => setConfirmando(null)}>
                    Cancelar
                  </button>
                </>
              ) : (
                <button type="button" className="fd-btn sec" onClick={() => setConfirmando(c.id)}>
                  Desconectar
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
