'use client';

/* Los agentes de la empresa o del cliente (panel de ARIA MCP, F0): sólo el nombre y si están listos. Sin
 * instrucciones ni corridas. En F0 todos dicen «falta conectar»: el servidor llega con el Paso 1. */

import { useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';

const TEXTO_DEL_ESTADO = { falta_conectar: 'Falta conectar' };

export default function Agentes() {
  const [agentes, setAgentes] = useState(null);
  const [causa, setCausa] = useState(null);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir('/api/panel-mcp/agentes');
      if (!vigente) return;
      if (r.tipo === 'datos') setAgentes(r.datos.agentes ?? []);
      else setCausa(r.tipo === 'rechazado' ? (r.detalle ?? `El servidor respondió ${r.estado}.`) : 'No llegó al servidor.');
    })();
    return () => {
      vigente = false;
    };
  }, []);

  return (
    <section className="card mcp-tarjeta" aria-labelledby="mcpAgentes">
      <div className="card-head" id="mcpAgentes">
        Agentes
        {agentes ? <span className="hint">{agentes.length}</span> : null}
      </div>
      {causa ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        </div>
      ) : agentes === null ? (
        <div className="card-body">
          <p className="aj-ayuda">Cargando…</p>
        </div>
      ) : (
        <ul className="rows mcp-filas">
          {agentes.map((a) => (
            <li className="row-i mcp-fila" key={a.clave}>
              <span className="rn">{a.nombre}</span>
              <span className="chip warn">{TEXTO_DEL_ESTADO[a.estado] ?? a.estado}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
