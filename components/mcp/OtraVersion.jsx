'use client';

/* Pedir otra versión del Research o de la Estrategia (rediseño, V6, 2026-12-31), dentro de la ficha que se abre en la sección
 * del agente: una nota, sin elegir piezas, porque se rehace el documento entero.
 *
 * La pide quien vendió. El comprador ve lo suyo en `DocumentoDelAgente.jsx`, que no monta esto; y aunque lo intentara, el lead
 * que es él está en la cuenta de quien le vendió (`lib/mcp/pedidos.ts`). */

import { useCallback, useEffect, useRef, useState } from 'react';
import { mandarPedido } from './Pedidos.jsx';

const LARGO_DE_LA_NOTA = 2_000;
/** Los tiempos, medidos en producción el 2026-12-31: el Research, 13 minutos y hasta 28; la Estrategia, 4. */
const DE_CADA_UNO = {
  research: {
    tarda: 'Vuelve a investigar: suele tardar entre 10 y 30 minutos.',
    // Rehacer uno no rehace a los que se hicieron con él (decisión del usuario, 2026-12-30).
    despues: 'La estrategia, la landing y los anuncios no cambian solos: si quieres que usen lo nuevo, pide después otra versión de cada uno.',
    ejemplo: 'Ej. Investiga sólo clínicas dentales de Lima y suma más precios de la competencia.',
  },
  estratega: {
    tarda: 'Se escribe entera otra vez: suele tardar unos 5 minutos.',
    despues: 'La landing y los anuncios no cambian solos: si quieres que usen lo nuevo, pide después cambios en cada uno.',
    ejemplo: 'Ej. Baja el precio de entrada y cambia el nombre del mecanismo.',
  },
};

export default function OtraVersion({ corrida, enCurso, alPedir }) {
  const elAviso = useRef(null);
  const [abierto, setAbierto] = useState(false);
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const textos = DE_CADA_UNO[corrida.agente];

  // El botón que se pulsó desaparece al enviarlo: el foco va al aviso.
  useEffect(() => {
    if (aviso) elAviso.current?.focus();
  }, [aviso]);

  const mandar = useCallback(async () => {
    if (enviando) return;
    setEnviando(true);
    setAviso(null);
    const a = await mandarPedido({ contactoId: corrida.contactoId, agente: corrida.agente, tipo: 'version', nota });
    setEnviando(false);
    setAviso(a);
    if (a.tipo === 'bien') {
      setAbierto(false);
      setNota('');
    }
    alPedir?.();
  }, [alPedir, corrida, enviando, nota]);

  if (!corrida.contactoId) return null;
  const pidio = aviso?.tipo === 'bien';
  return (
    <div className="mcp-pedidos">
      {!corrida.vigente ? (
        <p className="aj-ayuda">Hay una versión más nueva de este documento: otra se pide sobre ésa.</p>
      ) : !corrida.admiteVersion ? (
        <p className="aj-ayuda">Este documento salió del formulario de research.ariaia.com: no se rehace desde aquí.</p>
      ) : enCurso && !pidio ? (
        <p className="aj-ayuda" role="status">
          Ya se está haciendo otra versión. Mientras tanto, aquí sigue la actual.
        </p>
      ) : pidio ? null : (
        <div className="mcp-pedidos-fila">
          <button
            type="button"
            className="fd-btn"
            aria-expanded={abierto}
            onClick={() => {
              setAbierto((x) => !x);
              setAviso(null);
            }}
          >
            Pedir otra versión
          </button>
        </div>
      )}
      {abierto && corrida.admiteVersion && !enCurso ? (
        <fieldset className="mcp-pedido">
          <legend className="mcp-solo-lector">Pedir otra versión</legend>
          <label className="mcp-pedido-nota">
            <span>¿Qué quieres que cambie?</span>
            <textarea rows={3} maxLength={LARGO_DE_LA_NOTA} value={nota} onChange={(e) => setNota(e.target.value)} placeholder={textos.ejemplo} />
          </label>
          <p className="aj-ayuda">
            {textos.tarda} Mientras tanto, aquí sigue la actual. {textos.despues}
          </p>
          <div className="mcp-pedidos-fila">
            <button type="button" className="fd-btn" disabled={nota.trim() === ''} aria-disabled={enviando} onClick={() => void mandar()}>
              {enviando ? 'Enviando…' : 'Enviar al agente'}
            </button>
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
