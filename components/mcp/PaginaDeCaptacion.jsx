'use client';

/* Los enlaces públicos de cada cuenta (panel de ARIA MCP): la página de captación (147) y, en la de la empresa, el calendario del
 * Welcome (156), donde su cliente agenda la llamada de inicio.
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

/** Lo que se guarda de cada cuenta. `campo` es el nombre que espera la ruta. */
const LA_PAGINA = {
  campo: 'enlace',
  titulo: 'Página de captación',
  ayuda: 'Donde llegan tus leads: el formulario y el calendario para agendar la llamada de venta.',
  rotulo: 'Enlace de la página',
  falta: 'Falta cargarla',
};
const EL_CALENDARIO = {
  campo: 'calendario',
  titulo: 'Calendario del Welcome',
  ayuda: 'Donde tu cliente agenda su llamada de inicio. Lo ve al terminar su Welcome, y deja de verlo cuando agenda.',
  rotulo: 'Enlace del calendario',
  falta: 'Falta cargarlo',
};

function EnlaceDeLaCuenta({ cuentaId, que, valor: guardado, puedeEditar, alGuardar }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(guardado ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const reloj = useRef(null);
  useEffect(() => () => clearTimeout(reloj.current), []);
  const id = `${que.campo}-${cuentaId}`;

  const copiar = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(guardado);
      clearTimeout(reloj.current);
      setCopiado(true);
      reloj.current = setTimeout(() => setCopiado(false), 2000);
    } catch {
      setAviso({ tipo: 'falta', texto: 'El navegador no dejó copiar. Abre el enlace y copia la dirección desde ahí.' });
    }
  }, [guardado]);

  const guardar = useCallback(
    async (enlace) => {
      setAviso(null);
      setOcupado(true);
      const r = await pedir('/api/panel-mcp/captacion', { metodo: 'PATCH', cuerpo: { cuentaId, [que.campo]: enlace } });
      setOcupado(false);
      if (r.tipo !== 'datos') {
        setAviso({ tipo: 'mal', texto: motivo(r) });
        return;
      }
      setValor(r.datos.enlace ?? '');
      setEditando(false);
      setAviso({ tipo: 'bien', texto: r.datos.enlace ? 'Guardado.' : 'Quitado.' });
      alGuardar();
    },
    [alGuardar, cuentaId, que.campo],
  );

  return (
    <div className="mcp-enlace-de-la-cuenta">
      <div className="mcp-cuenta-cabeza">
        <span className="mcp-conexion-nombre">{que.titulo}</span>
        <span className={`chip ${guardado ? 'ok' : 'warn'}`}>{guardado ? 'Cargado' : que.falta}</span>
      </div>
      <p className="aj-ayuda">{que.ayuda}</p>
      {guardado ? (
        <div className="aj-fila mcp-captacion-enlace">
          <a href={guardado} target="_blank" rel="noopener noreferrer">
            {guardado}
          </a>
          <button type="button" className="fd-btn sec" onClick={() => void copiar()}>
            {copiado ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      ) : null}
      {aviso ? (
        <div className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
          {aviso.texto}
        </div>
      ) : null}
      {!puedeEditar ? null : editando ? (
        <form
          className="mcp-editar"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar(valor);
          }}
        >
          <div className="fd-campo">
            <label htmlFor={id}>{que.rotulo}</label>
            <input id={id} type="text" inputMode="url" autoComplete="off" maxLength={500} placeholder="https://" value={valor} onChange={(e) => setValor(e.target.value)} />
          </div>
          <div className="fd-acciones">
            <button type="submit" className="fd-btn" disabled={ocupado}>
              {ocupado ? 'Guardando…' : 'Guardar'}
            </button>
            {guardado ? (
              <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => void guardar(null)}>
                Quitar
              </button>
            ) : null}
            <button
              type="button"
              className="fd-btn sec"
              disabled={ocupado}
              onClick={() => {
                setValor(guardado ?? '');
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
            aria-label={`${guardado ? 'Cambiar' : 'Cargar'}: ${que.titulo}`}
            onClick={() => {
              setAviso(null);
              setValor(guardado ?? ''); // otra persona lo pudo cambiar mientras tanto
              setEditando(true);
            }}
          >
            {guardado ? 'Cambiar' : 'Cargar'}
          </button>
        </div>
      )}
    </div>
  );
}

function FilaDeCaptacion({ pagina, puedeEditar, alGuardar }) {
  return (
    <div className="mcp-cuenta">
      <span className="mcp-cuenta-nombre">
        {pagina.nombre}
        {pagina.esPorOmision ? <span className="mcp-cuenta-ceja"> · la empresa</span> : null}
      </span>
      <EnlaceDeLaCuenta cuentaId={pagina.cuentaId} que={LA_PAGINA} valor={pagina.enlace} puedeEditar={puedeEditar} alGuardar={alGuardar} />
      {pagina.conCalendario ? <EnlaceDeLaCuenta cuentaId={pagina.cuentaId} que={EL_CALENDARIO} valor={pagina.calendario} puedeEditar={puedeEditar} alGuardar={alGuardar} /> : null}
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
        {datos && !datos.puedeEditar ? <p className="aj-ayuda">Los cargan ARIA o la administración de tu empresa.</p> : null}
        {datos && datos.paginas.length === 0 ? <p className="aj-ayuda">No hay cuentas que mostrar.</p> : null}
        {(datos?.paginas ?? []).map((p) => (
          <FilaDeCaptacion key={p.cuentaId} pagina={p} puedeEditar={p.puedeEditar} alGuardar={leer} />
        ))}
      </div>
    </div>
  );
}
