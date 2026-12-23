'use client';

/* Las conexiones del ARIA MCP (panel `/mcp`, Paso 1): qué subcuentas de GoHighLevel están conectadas, con qué persona
 * (o «ARIA», si la conectó el equipo a nombre del cliente), cuándo se usaron por última vez, y «Desconectar».
 * Desconectar corta al agente en su llamada siguiente: pide confirmación.
 *
 * Desde la tanda D (2026-12-16) dice el estado REAL: viva, cortada (y por qué) o vencida, con la misma regla que el MCP
 * aplica en cada llamada; qué agentes la usan (en GoHighLevel una conexión sirve a todos los agentes de la subcuenta),
 * el último error si lo hubo, y si quedó reemplazada por una más nueva de la misma cuenta. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';

const ESTADOS = {
  viva: { clase: 'ok', texto: 'Viva' },
  cortada: { clase: 'crit', texto: 'Cortada' },
  vencida: { clase: 'warn', texto: 'Vencida' },
};

const NOMBRE_DEL_AGENTE = new Map(AGENTES_DEL_CASCARON.map((a) => [a.clave, a.nombreEnGhl.replace(/^MCP · /, '')]));

function fecha(valor) {
  if (!valor) return 'nunca';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function Conexiones({ alLeer }) {
  const [conexiones, setConexiones] = useState(null);
  const [causa, setCausa] = useState(null);
  const [confirmando, setConfirmando] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/conexiones');
    if (r.tipo === 'datos') {
      setConexiones(r.datos.conexiones ?? []);
      setCausa(null);
      alLeer?.(r.datos.conexiones ?? []);
    } else setCausa(r.tipo === 'rechazado' ? (r.detalle ?? `El servidor respondió ${r.estado}.`) : 'No llegó al servidor.');
  }, [alLeer]);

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
    <div className="card mcp-tarjeta">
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
              <span className="mcp-agente-resumen">
                {c.reemplazada ? <span className="chip warn">Reemplazada</span> : null}
                <span className={`chip ${ESTADOS[c.estado]?.clase ?? 'warn'}`}>{ESTADOS[c.estado]?.texto ?? c.estado}</span>
              </span>
            </div>
            {c.motivo ? (
              <div className={`fd-aviso ${c.estado === 'cortada' ? 'mal' : 'falta'}`}>{c.motivo}</div>
            ) : null}
            {c.reemplazada ? (
              <p className="aj-ayuda">Hay una conexión más nueva en esta cuenta y ésta no se usó desde entonces: puedes desconectarla.</p>
            ) : null}
            <dl className="mcp-datos">
              <dt>Subcuenta</dt>
              <dd>{c.subcuenta ?? 'sin vincular'}</dd>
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
    </div>
  );
}
