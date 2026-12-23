'use client';

/* Los agentes de la empresa o del cliente (panel de ARIA MCP): sólo el nombre y su estado (activo, con errores,
 * conectado sin actividad, o falta conectar). Sin instrucciones ni corridas. */

import { useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';

const ESTADOS = {
  activo: { clase: 'ok', texto: 'Activo' },
  con_errores: { clase: 'crit', texto: 'Con errores' },
  sin_actividad: { clase: 'dev', texto: 'Conectado, sin actividad' },
  falta_conectar: { clase: 'warn', texto: 'Falta conectar' },
};

export default function Agentes({ alLeer }) {
  const [agentes, setAgentes] = useState(null);
  const [causa, setCausa] = useState(null);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir('/api/panel-mcp/agentes');
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setAgentes(r.datos.agentes ?? []);
        alLeer?.(r.datos.agentes ?? []);
      } else setCausa(r.tipo === 'rechazado' ? (r.detalle ?? `El servidor respondió ${r.estado}.`) : 'No llegó al servidor.');
    })();
    return () => {
      vigente = false;
    };
  }, [alLeer]);

  return (
    <div className="card mcp-tarjeta">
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
              <span className={`chip ${ESTADOS[a.estado]?.clase ?? 'warn'}`}>{ESTADOS[a.estado]?.texto ?? a.estado}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
