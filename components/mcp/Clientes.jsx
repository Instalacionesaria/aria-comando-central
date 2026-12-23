'use client';

/* «Clientes» del panel de ARIA MCP (el nivel 3, 2026-12-23): las cuentas de los clientes de la empresa, cómo va su
 * Welcome y «Entrar». La del comprador aparece sola cuando abre el enlace de su ficha y elige su contraseña. Al entrar se
 * ve el panel de ese cliente, el mismo que ve él; se vuelve con el botón de la barra. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { entrarAlCliente } from '../../lib/panelMcp/entrar.ts';

const WELCOME = {
  sin_welcome: null,
  sin_empezar: { clase: 'warn', texto: 'Welcome sin empezar' },
  en_curso: { clase: 'dev', texto: 'Welcome a medias' },
  enviado: { clase: 'ok', texto: 'Welcome enviado' },
  reabierto: { clase: 'warn', texto: 'Welcome reabierto' },
};

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor.';
}

function dia(valor) {
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es', { dateStyle: 'medium' });
}

export default function Clientes() {
  const [clientes, setClientes] = useState(null);
  const [causa, setCausa] = useState(null);
  const [yendo, setYendo] = useState(null);
  const [aviso, setAviso] = useState(null);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir('/api/panel-mcp/clientes');
      if (!vigente) return;
      if (r.tipo === 'datos') setClientes(r.datos.clientes ?? []);
      else setCausa(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, []);

  const entrar = useCallback(async (id) => {
    setYendo(id);
    setAviso(null);
    const error = await entrarAlCliente(id);
    if (error) {
      setYendo(null);
      setAviso(error);
    }
  }, []);

  return (
    <div className="card mcp-tarjeta">
      {causa || aviso ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {causa ?? aviso}
          </div>
        </div>
      ) : null}
      {clientes === null ? (
        causa ? null : (
          <div className="card-body">
            <p className="aj-ayuda">Cargando…</p>
          </div>
        )
      ) : clientes.length === 0 ? (
        <div className="card-body">
          <p className="aj-ayuda">
            Todavía no tienes clientes aquí. Cada uno aparece solo cuando abre el enlace de su ficha de cliente y elige su contraseña.
          </p>
        </div>
      ) : (
        <ul className="rows mcp-filas mcp-personas">
          {clientes.map((c) => {
            const w = WELCOME[c.welcome];
            return (
              <li className="row-i mcp-fila" key={c.id}>
                <span className="mcp-persona">
                  <span className="rn">{c.nombre}</span>
                  <span className="mcp-persona-datos">
                    {c.activadoEl ? `Entró por primera vez el ${dia(c.activadoEl)}` : 'Cuenta creada por la empresa'}
                    {c.enviadoEl ? ` · Welcome enviado el ${dia(c.enviadoEl)}` : ''}
                  </span>
                </span>
                <span className="mcp-persona-acciones">
                  {c.pausado ? <span className="chip warn">Pausado</span> : null}
                  {w ? <span className={`chip ${w.clase}`}>{w.texto}</span> : null}
                  <button type="button" className="fd-btn sec" disabled={yendo !== null} onClick={() => void entrar(c.id)}>
                    {yendo === c.id ? 'Entrando…' : 'Entrar'}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
