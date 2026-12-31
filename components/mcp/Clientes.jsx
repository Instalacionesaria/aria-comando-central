'use client';

/* Escala › Clientes (rediseño, V9, 2026-12-31): cada cliente con lo que ya tiene listo. Tocar el nombre entra a su cuenta.
 *
 * Una empresa ve a sus clientes. ARIA, en su cuenta, ve a sus empresas y debajo a los clientes de cada una; crearlas, editarlas
 * y revisarlas sigue en Ajustes › Empresas. El avance lo arma el servidor (`lib/panelMcp/avanceDelCliente.ts`). */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { entrarAlCliente } from '../../lib/panelMcp/entrar.ts';
import { motivo } from './actividadComun.js';
import { entrarA } from './EmpresasDelPanel.jsx';

const NOMBRE = { welcome: 'Onboarding', research: 'Research', estrategia: 'Estrategia', embudo: 'Embudo', anuncios: 'Anuncios' };
const ESTADO = {
  listo: { marca: '✓', texto: 'listo' },
  trabajando: { marca: '…', texto: 'en curso' },
  fallo: { marca: '!', texto: 'no pudo' },
  falta: { marca: '', texto: 'falta' },
};

/** «jose» encuentra a «José», como en Leads. */
const sinTildes = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export default function Clientes({ sesion, visible }) {
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);
  const [yendo, setYendo] = useState(false);
  const [buscado, setBuscado] = useState('');
  const deAria = sesion?.organizacion?.esPrincipal === true && sesion?.puedeCambiarDeEmpresa === true;

  useEffect(() => {
    if (!visible) return undefined;
    let vigente = true;
    void (async () => {
      const r = await pedir(`/api/panel-mcp/clientes${deAria ? '?avance=empresas' : ''}`);
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setDatos(r.datos);
        setCausa(null);
      } else setCausa(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, [deAria, visible]);

  const ir = useCallback(async (accion) => {
    setYendo(true);
    setCausa(null);
    // Si salió bien, la página ya está navegando: los botones siguen ocupados hasta que se va.
    const error = await accion();
    if (error) {
      setYendo(false);
      setCausa(error);
    }
  }, []);

  const q = sinTildes(buscado.trim());
  const casa = (nombre) => sinTildes(nombre).includes(q);
  const clientes = (datos?.clientes ?? []).filter((c) => casa(c.nombre));
  // Una empresa también sale si el que se busca es un cliente suyo.
  const empresas = (datos?.empresas ?? []).filter((e) => casa(e.nombre) || e.clientes.some((c) => casa(c.nombre)));
  const hay = (datos?.clientes.length ?? 0) + (datos?.empresas?.length ?? 0);

  return (
    <div className="mcp-leads">
      {hay > 5 ? (
        <div className="mcp-leads-buscar">
          <input type="search" value={buscado} placeholder="Buscar por nombre" aria-label="Buscar un cliente" onChange={(e) => setBuscado(e.target.value)} />
        </div>
      ) : null}
      {causa ? (
        <div className="fd-aviso mal" role="alert">
          {causa}
        </div>
      ) : null}
      {datos === null ? (
        causa ? null : <p className="aj-ayuda">Cargando…</p>
      ) : hay === 0 ? (
        <p className="mcp-leads-vacio">Todavía no tienes clientes. Cuando un lead paga, llena Form cliente y aparece aquí al activar su acceso.</p>
      ) : empresas.length + clientes.length === 0 ? (
        <p className="mcp-leads-vacio" role="status">
          Ningún cliente con ese nombre.
        </p>
      ) : (
        <ul className="mcp-clientes-lista">
          {empresas.map((e) => (
            <li key={e.orgId}>
              <Fila nombre={e.nombre} avance={e.avance} nota={e.activa ? null : 'Desactivada'} yendo={yendo || !e.activa} alEntrar={() => void ir(() => entrarA(e.orgId, ''))} />
              {e.activa && e.clientes.length > 0 ? (
                <ul>
                  {e.clientes.map((c) => (
                    <li key={c.cuentaId}>
                      <Fila nombre={c.nombre} avance={c.avance} nota={c.pausado ? 'Pausado' : null} yendo={yendo} alEntrar={() => void ir(() => entrarAlCliente(c.cuentaId, e.orgId))} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
          {clientes.map((c) => (
            <li key={c.id}>
              <Fila nombre={c.nombre} avance={c.avance} nota={c.pausado ? 'Pausado' : null} yendo={yendo} alEntrar={() => void ir(() => entrarAlCliente(c.id))} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Fila({ nombre, avance, nota, yendo, alEntrar }) {
  return (
    <div className="mcp-cliente-fila">
      <button type="button" className="mcp-cliente-nombre" disabled={yendo} title={`Entrar a la cuenta de ${nombre}`} onClick={alEntrar}>
        {nombre}
      </button>
      {nota ? <span className="chip warn">{nota}</span> : null}
      {avance ? (
        <ul className="mcp-avance-del-cliente">
          {avance.map((p) => (
            <li key={p.clave} className={p.estado}>
              <span aria-hidden="true">{ESTADO[p.estado].marca}</span>
              {NOMBRE[p.clave]}
              <span className="para-lectores">: {ESTADO[p.estado].texto}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="mcp-cliente-sin">Se creó a mano: sus agentes no trabajaron para él.</span>
      )}
    </div>
  );
}
