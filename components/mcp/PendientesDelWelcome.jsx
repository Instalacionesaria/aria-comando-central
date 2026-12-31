'use client';

/* Quién compró y todavía no llenó su Form de onboarding, con «Copiar enlace» (rediseño, V10, 2026-12-31). El enlace se pide al
 * tocar el botón y no viene en la lista: es una llave, y quien la abre primero elige la contraseña. */

import { useCallback, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { diaYHora, motivo } from './actividadComun.js';

const EN_QUE_QUEDO = {
  sin_activar: 'Todavía no abrió su enlace',
  sin_empezar: 'Entró, pero no empezó',
  en_curso: 'Lo dejó a medias',
  reabierto: 'Reabierto: falta que lo vuelva a enviar',
};

export default function PendientesDelWelcome({ lista, causa }) {
  const [ocupado, setOcupado] = useState(null);
  const [avisos, setAvisos] = useState({});

  const copiar = useCallback(async (p) => {
    setOcupado(p.contactoId);
    const r = await pedir('/api/panel-mcp/onboardings/enlace', { metodo: 'POST', cuerpo: { contactoId: p.contactoId } });
    let aviso;
    if (r.tipo !== 'datos') {
      aviso = { tipo: 'mal', texto: r.tipo === 'rechazado' && r.estado === 404 ? 'Ya no está pendiente: vuelve a abrir esta página.' : motivo(r) };
    } else {
      const queEs = r.datos.activado
        ? 'Ya tiene su contraseña: con esta dirección entra y sigue donde quedó.'
        : `Vence el ${diaYHora(r.datos.venceEl, false)}. Mándaselo sólo a esa persona: quien lo abre primero elige la contraseña.`;
      try {
        await navigator.clipboard.writeText(r.datos.enlace);
        aviso = { tipo: 'bien', texto: `Copiado. ${queEs}` };
      } catch {
        // El navegador no deja escribir en el portapapeles: se muestra para copiarlo a mano.
        aviso = { tipo: 'falta', texto: `Cópialo a mano. ${queEs}`, enlace: r.datos.enlace };
      }
    }
    setOcupado(null);
    setAvisos((a) => ({ ...a, [p.contactoId]: aviso }));
  }, []);

  if (causa) {
    return (
      <div className="fd-aviso mal" role="alert">
        {causa}
      </div>
    );
  }
  if (lista === null) return <p className="aj-ayuda">Cargando…</p>;
  if (lista.length === 0) return <p className="mcp-leads-vacio">Nadie: todos los que compraron ya lo enviaron.</p>;
  return (
    <div className="card mcp-tarjeta">
      <ul className="rows mcp-filas mcp-personas">
        {lista.map((p) => {
          const aviso = avisos[p.contactoId];
          return (
            <li className="row-i mcp-fila" key={p.contactoId}>
              <span className="mcp-persona">
                <span className="rn">{p.lead ?? 'sin nombre'}</span>
                <span className="mcp-persona-datos">
                  {EN_QUE_QUEDO[p.estado]} · desde el {diaYHora(p.desde, false)}
                </span>
                {aviso ? (
                  <span className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
                    {aviso.texto}
                    {aviso.enlace ? <input className="mcp-enlace-a-mano" readOnly value={aviso.enlace} aria-label="El enlace" onFocus={(e) => e.target.select()} /> : null}
                  </span>
                ) : null}
              </span>
              <span className="mcp-persona-acciones">
                <button type="button" className="fd-btn sec" disabled={ocupado === p.contactoId} onClick={() => void copiar(p)}>
                  {ocupado === p.contactoId ? 'Un momento…' : 'Copiar enlace'}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
