'use client';

/* Lo que se hace con lo que entregan el Funnel Builder y el Copywriter (2026-12-28, pedido del usuario), dentro de su ficha en
 * Actividad: copiar cada texto con un clic, pedir cambios en una pieza y pedir anuncios nuevos.
 *
 * Los textos salen de los `<pre data-copiar>` del documento: se leen con `DOMParser`, que no ejecuta nada, y se copian tal cual.
 * Pedir pone la etiqueta del agente en GoHighLevel (`/api/panel-mcp/pedidos`): el resultado aparece como una corrida más. */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { conPedidos, piezasDe, unirLoQueSeCopia } from '../../lib/panelMcp/embudo.ts';

/** Un poco más que el `maxDuration` de la ruta (120 s), que escribe en GHL con reintentos. */
const ESPERA_DEL_PEDIDO_MS = 125_000;
const LARGO_DE_LA_NOTA = 2_000;

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor. Antes de repetirlo, mira en la sección del agente si ya arrancó.';
}

/** Manda un pedido y devuelve el aviso para la persona. */
export async function mandarPedido(cuerpo) {
  const r = await pedir('/api/panel-mcp/pedidos', { metodo: 'POST', cuerpo, espera: ESPERA_DEL_PEDIDO_MS });
  if (r.tipo !== 'datos') return { tipo: 'mal', texto: motivo(r) };
  if (!r.datos.pedido) return { tipo: 'falta', texto: r.datos.texto };
  return r.datos.etiqueta
    ? { tipo: 'bien', texto: 'Pedido. El agente ya arranca: en unos minutos sale su corrida nueva en esta sección.' }
    : { tipo: 'mal', texto: 'El pedido quedó guardado, pero GoHighLevel no aceptó la etiqueta. Revisa el token de la cuenta y pulsa «Reintentar» en la sección del agente.' };
}

function copiablesDe(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return unirLoQueSeCopia([...doc.querySelectorAll('pre[data-copiar]')].map((p) => ({ nombre: p.getAttribute('data-copiar') ?? '', texto: p.textContent ?? '' })));
}

export default function Pedidos({ corrida, html, secciones, alPedir }) {
  const textos = useMemo(() => copiablesDe(html), [html]);
  const [copiado, setCopiado] = useState(null);
  const [noCopio, setNoCopio] = useState(false);
  const elAviso = useRef(null);
  const [abierto, setAbierto] = useState(null); // 'cambios' | 'anuncios_nuevos' | null
  const [elegidas, setElegidas] = useState([]);
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const piezas = piezasDe(corrida.agente, secciones);

  const copiar = useCallback(async (t) => {
    try {
      await navigator.clipboard.writeText(t.texto);
      setCopiado(t.nombre);
      setNoCopio(false);
    } catch {
      setCopiado(null);
      setNoCopio(true);
    }
  }, []);

  // El formulario se va al enviarlo, con el foco adentro: sin esto Escape y el tabulador de la ventana dejan de andar.
  useEffect(() => {
    if (aviso) elAviso.current?.focus();
  }, [aviso]);

  const mandar = useCallback(async () => {
    if (enviando) return;
    setEnviando(true);
    setAviso(null);
    const a = await mandarPedido({ contactoId: corrida.contactoId, agente: corrida.agente, tipo: abierto, secciones: abierto === 'cambios' ? elegidas : [], nota });
    setEnviando(false);
    setAviso(a);
    if (a.tipo === 'bien') {
      setAbierto(null);
      setElegidas([]);
      setNota('');
    }
    alPedir?.();
  }, [abierto, alPedir, corrida, elegidas, enviando, nota]);

  if (!conPedidos(corrida.agente)) return null;
  const abrir = (cual) => {
    setAbierto((a) => (a === cual ? null : cual));
    setAviso(null);
  };
  // El formulario va también dentro de los agentes y de la landing: cambiarlo solo los deja con las preguntas viejas.
  const quedanViejas = abierto === 'cambios' && elegidas.includes('formulario') ? piezas.filter((p) => !elegidas.includes(p.clave)) : [];
  const falta = abierto === 'cambios' && (elegidas.length === 0 || nota.trim() === '');

  return (
    <div className="mcp-pedidos">
      {textos.length > 0 ? (
        <div className="mcp-pedidos-fila" role="group" aria-label="Copiar los textos">
          {textos.map((t) => (
            <button key={t.nombre} type="button" className="fd-btn sec" onClick={() => void copiar(t)}>
              {copiado === t.nombre ? `Copiado: ${t.nombre}` : `Copiar ${t.nombre.charAt(0).toLowerCase()}${t.nombre.slice(1)}`}
            </button>
          ))}
        </div>
      ) : null}
      {noCopio ? (
        <div className="fd-aviso mal" role="alert">
          El navegador no dejó copiar. Selecciona el texto en la ficha y cópialo a mano.
        </div>
      ) : null}
      <span className="mcp-solo-lector" role="status">
        {copiado ? `Copiado: ${copiado}` : ''}
      </span>
      {corrida.vigente && corrida.contactoId && piezas.length > 0 ? (
        <div className="mcp-pedidos-fila">
          <button type="button" className="fd-btn" aria-expanded={abierto === 'cambios'} onClick={() => abrir('cambios')}>
            Pedir cambios
          </button>
          {corrida.agente === 'copywriter' ? (
            <button type="button" className="fd-btn" aria-expanded={abierto === 'anuncios_nuevos'} onClick={() => abrir('anuncios_nuevos')}>
              Pedir anuncios nuevos
            </button>
          ) : null}
        </div>
      ) : corrida.contactoId && !corrida.vigente ? (
        <p className="aj-ayuda">Hay una versión más nueva de este documento: los cambios se piden sobre ésa.</p>
      ) : null}
      {abierto ? (
        <fieldset className="mcp-pedido">
          <legend className="mcp-solo-lector">{abierto === 'cambios' ? 'Pedir cambios' : 'Pedir anuncios nuevos'}</legend>
          {abierto === 'cambios' ? (
            <div className="mcp-pedidos-fila" role="group" aria-label="Qué quieres que cambie">
              {piezas.map((p) => (
                <label key={p.clave} className="mcp-pedido-pieza">
                  <input
                    type="checkbox"
                    checked={elegidas.includes(p.clave)}
                    onChange={(e) => setElegidas((x) => (e.target.checked ? [...x, p.clave] : x.filter((c) => c !== p.clave)))}
                  />
                  {p.nombre}
                </label>
              ))}
            </div>
          ) : null}
          {quedanViejas.length > 0 ? (
            <p className="aj-ayuda">
              Las preguntas del formulario también están en {quedanViejas.map((p) => p.nombre.toLowerCase()).join(', ')}. Si las cambias, márcalos también.
            </p>
          ) : null}
          <label className="mcp-pedido-nota">
            <span>{abierto === 'cambios' ? 'Qué hay que cambiar' : 'Qué quieres probar (opcional)'}</span>
            <textarea
              rows={3}
              maxLength={LARGO_DE_LA_NOTA}
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder={abierto === 'cambios' ? 'Ej. Trátalo de usted y no menciones el precio.' : 'Ej. Tres reels sobre el tiempo que pierde respondiendo mensajes.'}
            />
          </label>
          <div className="mcp-pedidos-fila">
            <button type="button" className="fd-btn" disabled={falta} aria-disabled={enviando} onClick={() => void mandar()}>
              {enviando ? 'Enviando…' : 'Enviar al agente'}
            </button>
            <span className="aj-ayuda">{abierto === 'cambios' ? 'Rehace sólo lo que marques. Lo demás queda igual.' : 'Se suman a los que ya hay, en una ronda nueva.'}</span>
          </div>
        </fieldset>
      ) : null}
      {aviso ? (
        <div ref={elAviso} tabIndex={-1} className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
          {aviso.texto}
        </div>
      ) : null}
    </div>
  );
}

const QUE_PASO = {
  sin_etiqueta: 'GoHighLevel no aceptó la etiqueta.',
  esperando: 'La etiqueta está puesta, pero el agente todavía no arrancó. Si pasan más de 5 minutos, revisa que esté creado y activo en GoHighLevel.',
  fallo: 'El agente arrancó y no terminó.',
};
const QUE_SE_PIDIO = { siguiente: 'Primera entrega', cambios: 'Cambios', anuncios_nuevos: 'Anuncios nuevos' };

/** Los pedidos de un agente que no terminaron, con «Reintentar» y «Descartar». Queda montada aunque se mire otra estación:
 *  reintentar tarda, y su aviso no se pierde. `cuentaDe`: el nombre de la cuenta, si el panel muestra varias. */
export function PedidosSinTerminar({ pedidos, agente, fecha, cuentaDe, alPedir }) {
  const [ocupado, setOcupado] = useState(null);
  // Cada aviso vale mientras el pedido siga en el estado en que quedó: si después falla, se dice eso.
  const [avisos, setAvisos] = useState({});
  const hacer = async (p, tipo) => {
    setOcupado(p.id);
    const a = await mandarPedido({ contactoId: p.contactoId, agente: p.agente, tipo });
    setOcupado(null);
    setAvisos((x) => ({ ...x, [p.id]: { ...a, estado: a.tipo === 'bien' ? 'esperando' : p.estado } }));
    alPedir();
  };
  const suyos = pedidos.filter((p) => p.agente === agente);
  if (suyos.length === 0) return null;
  return (
    <ul className="rows mcp-filas mcp-personas" aria-label="Pedidos sin terminar">
      {suyos.map((p) => {
        const aviso = avisos[p.id]?.estado === p.estado ? avisos[p.id] : null;
        const cuenta = cuentaDe(p.cuentaId);
        return (
          <li className="row-i mcp-fila" key={p.id}>
            <span className="mcp-persona">
              <span className="rn">{p.lead ?? 'sin nombre'}</span>
              <span className="mcp-persona-datos">
                {QUE_SE_PIDIO[p.tipo] ?? 'Pedido'} · {fecha(p.pedidoEl)}
                {cuenta ? ` · ${cuenta}` : ''}
              </span>
              {aviso ? (
                <span className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
                  {aviso.texto}
                </span>
              ) : (
                <span className="mcp-persona-datos">{QUE_PASO[p.estado]}</span>
              )}
            </span>
            <span className="mcp-persona-acciones">
              <span className="chip warn">Sin terminar</span>
              <button type="button" className="fd-btn sec" disabled={ocupado === p.id} onClick={() => void hacer(p, 'reintentar')}>
                {ocupado === p.id ? 'Un momento…' : 'Reintentar'}
              </button>
              <button type="button" className="fd-btn sec" disabled={ocupado === p.id} onClick={() => void hacer(p, 'descartar')}>
                Descartar
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
