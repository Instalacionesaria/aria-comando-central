'use client';

/* Los clientes en la barra del panel (el nivel 3, 2026-12-23): entrar a uno, cambiar de uno a otro y volver a la empresa.
 *
 * La cuenta de un cliente vive dentro de una empresa, y hasta hoy ningún control del panel la mostraba. Va debajo del
 * selector de empresa, con la misma píldora, y sólo para ARIA y la empresa: el cliente final está siempre en lo suyo.
 * Con un cliente abierto, la píldora va en el tono de atención, como «mirando otra organización», y debajo está la
 * SALIDA, siempre a la vista: un estado sin salida es un defecto (`SelectorDeEmpresa.jsx`).
 *
 * Debajo de cada nombre, cómo va su Welcome (`GET /api/panel-mcp/clientes`), que se pide al ABRIR el menú. Si no llega, el
 * menú funciona igual: los nombres salen de la sesión. Hubo una pestaña «Clientes» con lo mismo y se quitó por repetida. */

import { useCallback, useRef, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { usarCierreDeMenu } from '../../lib/menu.ts';
import { clienteQueSeMira } from '../../lib/foco.ts';
import { entrarAlCliente, volverALaEmpresa } from '../../lib/panelMcp/entrar.ts';

const WELCOME = {
  sin_empezar: 'Welcome sin empezar',
  en_curso: 'Welcome a medias',
  enviado: 'Welcome enviado',
  reabierto: 'Welcome reabierto',
};

export default function ClienteEnLaBarra({ sesion }) {
  const [abierto, setAbierto] = useState(false);
  const [causa, setCausa] = useState(null);
  const [yendo, setYendo] = useState(false);
  const [estados, setEstados] = useState(null);
  const caja = useRef(null);
  const disparador = useRef(null);
  const cerrar = useCallback(() => {
    setAbierto(false);
    if (caja.current?.querySelector('.menu-pop')?.contains(document.activeElement)) disparador.current?.focus();
  }, []);
  usarCierreDeMenu(abierto, caja, cerrar);

  const ir = useCallback(async (accion) => {
    setYendo(true);
    setCausa(null);
    const error = await accion();
    // Si salió bien, la página ya está navegando: el botón sigue ocupado hasta que se va.
    if (error) {
      setYendo(false);
      setCausa(error);
    }
  }, []);

  const leerLosEstados = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/clientes');
    if (r.tipo === 'datos') setEstados(new Map((r.datos.clientes ?? []).map((c) => [c.id, c])));
  }, []);

  const cuentas = sesion?.cuentas;
  if (!cuentas || cuentas.limitado) return null;
  const clientes = cuentas.visibles.filter((c) => !c.esPorOmision);
  const mirando = clienteQueSeMira(cuentas);
  if (clientes.length === 0) return null;
  const empresa = sesion?.organizacion?.nombre ?? 'la empresa';

  return (
    <div className="mcp-empresa mcp-cliente">
      <div className={`menu-wrap acct-wrap${abierto ? ' open' : ''}`} ref={caja}>
        <button
          className={mirando ? 'acct mirando' : 'acct'}
          title={mirando ? `Estás en el cliente: ${mirando.nombre}` : `Clientes de ${empresa}`}
          type="button"
          ref={disparador}
          aria-haspopup="menu"
          aria-expanded={abierto}
          onClick={(e) => {
            e.stopPropagation();
            setAbierto((v) => !v);
            if (!estados) void leerLosEstados();
          }}
        >
          <span className="acct-name">
            {mirando ? (
              <>
                <span className="nb-cliente-ceja">Cliente · </span>
                {mirando.nombre}
              </>
            ) : (
              `Clientes (${clientes.length})`
            )}
          </span>
          <span className="acct-chev" aria-hidden="true">
            ⇅
          </span>
        </button>
        <div className="menu-pop" role="menu" aria-label="Entrar a un cliente">
          <div className="mp-head">
            <span>
              <b>Entrar a un cliente</b>
              <em>Los clientes de {empresa}</em>
            </span>
          </div>
          <div className="mp-sep" />
          {clientes.map((c) => {
            const aqui = c.id === mirando?.id;
            const suyo = estados?.get(c.id);
            const detalle = [WELCOME[suyo?.welcome], suyo?.pausado ? 'pausado' : null].filter(Boolean).join(' · ');
            return (
              <button
                key={c.id}
                type="button"
                className="mp-item"
                role="menuitem"
                disabled={aqui || yendo}
                onClick={() => void ir(() => entrarAlCliente(c.id))}
                style={aqui ? { color: 'var(--accent)' } : undefined}
              >
                {c.nombre}
                {aqui ? ' · acá estás' : ''}
                {detalle ? <span className="mp-sub">{detalle}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
      {mirando ? (
        <button type="button" className="mcp-volver" disabled={yendo} onClick={() => void ir(volverALaEmpresa)}>
          ← Volver a {empresa}
        </button>
      ) : null}
      {causa ? (
        <p className="mcp-cliente-causa" role="alert">
          {causa}
        </p>
      ) : null}
    </div>
  );
}
