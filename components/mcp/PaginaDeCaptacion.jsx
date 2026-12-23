'use client';

/* La página de captación de cada cuenta (panel de ARIA MCP, nivel 2, 2026-12-21; migración 147).
 *
 * El flujo principal empieza en una página pública: el formulario del lead y el calendario para agendar (la de ARIA es
 * accelerator.ariaia.com). Cada cuenta guarda aquí la suya, para saber cuál es la que ven sus clientes. Todos la ven;
 * la cargan ARIA, la administración de la empresa y, desde el 2026-12-23, el cliente final la de su cuenta. Sólo `https://`. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No se pudo contactar al servidor. No se guardó nada.';
}

function FilaDeCaptacion({ pagina, puedeEditar, alGuardar }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(pagina.enlace ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const reloj = useRef(null);
  useEffect(() => () => clearTimeout(reloj.current), []);
  const id = `captacion-${pagina.cuentaId}`;

  const copiar = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(pagina.enlace);
      clearTimeout(reloj.current);
      setCopiado(true);
      reloj.current = setTimeout(() => setCopiado(false), 2000);
    } catch {
      setAviso({ tipo: 'falta', texto: 'El navegador no dejó copiar. Abre la página y copia la dirección desde ahí.' });
    }
  }, [pagina.enlace]);

  const guardar = useCallback(
    async (enlace) => {
      setAviso(null);
      setOcupado(true);
      const r = await pedir('/api/panel-mcp/captacion', { metodo: 'PATCH', cuerpo: { cuentaId: pagina.cuentaId, enlace } });
      setOcupado(false);
      if (r.tipo !== 'datos') {
        setAviso({ tipo: 'mal', texto: motivo(r) });
        return;
      }
      setValor(r.datos.enlace ?? '');
      setEditando(false);
      setAviso({ tipo: 'bien', texto: r.datos.enlace ? 'Guardada.' : 'Quitada.' });
      alGuardar();
    },
    [alGuardar, pagina.cuentaId],
  );

  return (
    <div className="mcp-cuenta">
      <div className="mcp-cuenta-cabeza">
        <span className="mcp-cuenta-nombre">
          {pagina.nombre}
          {pagina.esPorOmision ? <span className="mcp-cuenta-ceja"> · la empresa</span> : null}
        </span>
        <span className={`chip ${pagina.enlace ? 'ok' : 'warn'}`}>{pagina.enlace ? 'Cargada' : 'Falta cargarla'}</span>
      </div>
      {pagina.enlace ? (
        <div className="aj-fila mcp-captacion-enlace">
          <a href={pagina.enlace} target="_blank" rel="noopener noreferrer">
            {pagina.enlace}
          </a>
          <button type="button" className="fd-btn sec" onClick={() => void copiar()}>
            {copiado ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      ) : (
        <p className="aj-ayuda">Todavía no está cargada.</p>
      )}
      {aviso ? (
        <div className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
          {aviso.texto}
        </div>
      ) : null}
      {puedeEditar ? (
        editando ? (
          <form
            className="mcp-editar"
            onSubmit={(e) => {
              e.preventDefault();
              void guardar(valor);
            }}
          >
            <div className="fd-campo">
              <label htmlFor={id}>Enlace de la página</label>
              <input
                id={id}
                type="text"
                inputMode="url"
                autoComplete="off"
                maxLength={500}
                placeholder="https://"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
              />
            </div>
            <div className="fd-acciones">
              <button type="submit" className="fd-btn" disabled={ocupado}>
                {ocupado ? 'Guardando…' : 'Guardar'}
              </button>
              {pagina.enlace ? (
                <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => void guardar(null)}>
                  Quitar
                </button>
              ) : null}
              <button
                type="button"
                className="fd-btn sec"
                disabled={ocupado}
                onClick={() => {
                  setValor(pagina.enlace ?? '');
                  setEditando(false);
                }}
              >
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <div className="aj-fila">
            <button
              type="button"
              className="fd-btn sec"
              onClick={() => {
                setAviso(null);
                setEditando(true);
              }}
            >
              {pagina.enlace ? 'Cambiar' : 'Cargar el enlace'}
            </button>
          </div>
        )
      ) : null}
    </div>
  );
}

export default function PaginaDeCaptacion({ alLeer }) {
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/captacion');
    if (r.tipo === 'datos') {
      setDatos(r.datos);
      setCausa(null);
      alLeer?.(r.datos);
    } else setCausa(motivo(r));
  }, [alLeer]);

  useEffect(() => {
    void leer();
  }, [leer]);

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : null}
        {datos === null && !causa ? <p className="aj-ayuda">Cargando…</p> : null}
        {datos && !datos.puedeEditar ? <p className="aj-ayuda">La cargan ARIA o la administración de tu empresa.</p> : null}
        {datos && datos.paginas.length === 0 ? <p className="aj-ayuda">No hay cuentas que mostrar.</p> : null}
        {(datos?.paginas ?? []).map((p) => (
          <FilaDeCaptacion key={p.cuentaId} pagina={p} puedeEditar={p.puedeEditar} alGuardar={leer} />
        ))}
      </div>
    </div>
  );
}
