'use client';

/* El editor de las preguntas del Welcome (panel de ARIA MCP, nivel 2, 2026-12-22; migración 149).
 *
 * La empresa decide qué le pregunta a su comprador: oculta las que no usa y dice con sus palabras las que quiera. No
 * borra ninguna, ni cambia sus opciones: la ficha de cliente 2 y los agentes siguen leyendo lo mismo. La pregunta
 * original queda siempre a la vista mientras se edita, para que el texto nuevo pregunte lo mismo.
 *
 * Los cambios se juntan y se guardan de una vez. Valen para quien abra su Welcome desde ahí: lo ya enviado no cambia. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { pasosDe } from '../../lib/onboarding/plantillas.ts';
import { etiquetaEditable, LARGO_DE_LA_ETIQUETA, problemaDeLaEtiqueta, siempreVisibles } from '../../lib/onboarding/preguntasDeLaEmpresa.ts';

/** Este editor es de las empresas: sus compradores responden la plantilla de negocios. */
const PASOS = pasosDe('negocios');
const FIJAS = siempreVisibles('negocios');
const TOTAL = PASOS.reduce((n, p) => n + p.preguntas.length, 0);

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No se pudo contactar al servidor. No se guardó nada.';
}

/** Cuántas preguntas difieren entre lo guardado y lo que está en pantalla. */
function cuantosCambios(antes, ahora) {
  const claves = new Set([...Object.keys(antes), ...Object.keys(ahora)]);
  return [...claves].filter((c) => Boolean(antes[c]?.oculta) !== Boolean(ahora[c]?.oculta) || (antes[c]?.etiqueta ?? '') !== (ahora[c]?.etiqueta ?? '')).length;
}

function FilaDePregunta({ p, ajuste, puedeEditar, alCambiar }) {
  const original = etiquetaEditable(p);
  const texto = ajuste?.etiqueta ?? original;
  const oculta = ajuste?.oculta === true;
  const fija = FIJAS.includes(p.clave);
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(texto);
  // El texto con que se abrió el editor, para «Cancelar».
  const [alAbrir, setAlAbrir] = useState(undefined);
  const problema = editando ? problemaDeLaEtiqueta(valor) : null;
  const id = `preg-${p.clave}`;

  // Cada cambio válido cuenta enseguida: «Guardar» nunca deja afuera un texto que se ve en la pantalla.
  const escribir = (nuevo) => {
    setValor(nuevo);
    if (problemaDeLaEtiqueta(nuevo) !== null) return;
    const limpio = nuevo.replace(/\s+/g, ' ').trim();
    alCambiar(p.clave, { ...ajuste, etiqueta: limpio === original ? undefined : limpio });
  };

  return (
    <li className={`mcp-pregunta${oculta ? ' oculta' : ''}`}>
      <div className="mcp-pregunta-fila">
        <label className="mcp-pregunta-ver">
          <input
            type="checkbox"
            checked={!oculta}
            disabled={!puedeEditar || fija}
            onChange={(e) => alCambiar(p.clave, { ...ajuste, oculta: e.target.checked ? undefined : true })}
          />
          <span>
            <span className="mcp-pregunta-texto">{texto}</span>
            {ajuste?.etiqueta ? <span className="mcp-pregunta-original">Original: {original}</span> : null}
          </span>
        </label>
        <span className="mcp-pregunta-lado">
          {oculta ? <span className="chip">Oculta</span> : fija ? <span className="chip">Siempre va</span> : p.obligatoria ? <span className="chip">Obligatoria</span> : null}
          {puedeEditar && !editando && !oculta ? (
            <button
              type="button"
              className="fd-btn sec"
              aria-label={`Cambiar el texto de «${texto}»`}
              onClick={() => {
                setValor(texto);
                setAlAbrir(ajuste?.etiqueta);
                setEditando(true);
              }}
            >
              Cambiar texto
            </button>
          ) : null}
        </span>
      </div>
      {editando && !oculta ? (
        <form
          className="mcp-editar"
          onSubmit={(e) => {
            e.preventDefault();
            if (problema === null) setEditando(false);
          }}
        >
          <div className="fd-campo">
            <label htmlFor={id}>Cómo la quieres preguntar</label>
            <input
              id={id}
              type="text"
              autoComplete="off"
              autoFocus
              maxLength={LARGO_DE_LA_ETIQUETA}
              value={valor}
              aria-invalid={problema ? true : undefined}
              aria-describedby={`${id}-ayuda`}
              onChange={(e) => escribir(e.target.value)}
            />
            <p className="aj-ayuda" id={`${id}-ayuda`}>
              La original es «{original}». Cambia las palabras, no lo que pregunta: los agentes van a leer la respuesta como si fuera la
              original.{p.opciones ? ' Las opciones para elegir no cambian.' : ''}
              {/\{moneda\}/.test(p.etiqueta) ? ' La moneda se agrega sola al final.' : ''}
            </p>
            {problema ? (
              <p className="ob-error" role="alert">
                {problema}
              </p>
            ) : null}
          </div>
          <div className="fd-acciones">
            <button type="submit" className="fd-btn" disabled={problema !== null}>
              Listo
            </button>
            {ajuste?.etiqueta ? (
              <button
                type="button"
                className="fd-btn sec"
                onClick={() => {
                  alCambiar(p.clave, { ...ajuste, etiqueta: undefined });
                  setEditando(false);
                }}
              >
                Volver a la original
              </button>
            ) : null}
            <button
              type="button"
              className="fd-btn sec"
              onClick={() => {
                alCambiar(p.clave, { ...ajuste, etiqueta: alAbrir });
                setEditando(false);
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

export default function PreguntasDelWelcome() {
  const [guardados, setGuardados] = useState(null);
  const [ajustes, setAjustes] = useState({});
  const [puedeEditar, setPuedeEditar] = useState(false);
  const [causa, setCausa] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/preguntas');
    if (r.tipo === 'datos') {
      setGuardados(r.datos.ajustes);
      setAjustes(r.datos.ajustes);
      setPuedeEditar(r.datos.puedeEditar === true);
      setCausa(null);
    } else setCausa(motivo(r));
  }, []);

  useEffect(() => {
    void leer();
  }, [leer]);

  const alCambiar = useCallback((clave, ajuste) => {
    setAviso(null);
    setAjustes((antes) => {
      const { [clave]: _, ...resto } = antes;
      const limpio = { ...(ajuste.oculta ? { oculta: true } : {}), ...(ajuste.etiqueta ? { etiqueta: ajuste.etiqueta } : {}) };
      return Object.keys(limpio).length > 0 ? { ...resto, [clave]: limpio } : resto;
    });
  }, []);

  const guardar = useCallback(async () => {
    setOcupado(true);
    setAviso(null);
    const r = await pedir('/api/panel-mcp/preguntas', { metodo: 'PUT', cuerpo: { ajustes } });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      setAviso({ tipo: 'mal', texto: motivo(r) });
      return;
    }
    setGuardados(r.datos.ajustes);
    setAjustes(r.datos.ajustes);
    setAviso({ tipo: 'bien', texto: 'Guardado. Lo ve quien abra su Welcome desde ahora; lo que ya te enviaron no cambia.' });
  }, [ajustes]);

  if (causa || guardados === null) {
    return (
      <div className="card mcp-tarjeta">
        <div className="card-body aj-cuerpo">
          {causa ? (
            <div className="fd-aviso mal" role="alert">
              {causa}
            </div>
          ) : (
            <p className="aj-ayuda">Cargando…</p>
          )}
        </div>
      </div>
    );
  }

  const ocultas = Object.values(ajustes).filter((a) => a.oculta).length;
  const cambios = cuantosCambios(guardados, ajustes);

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        <p className="aj-ayuda">
          Tu cliente ve <strong>{TOTAL - ocultas}</strong> de {TOTAL} preguntas. Desmarca las que no uses: dejan de aparecer y de ser
          obligatorias, y las vuelves a mostrar cuando quieras.
        </p>
        {puedeEditar ? null : <p className="aj-ayuda">Las cambian ARIA o la administración de tu empresa.</p>}
        {PASOS.map((paso, i) => {
          const visibles = paso.preguntas.filter((p) => !ajustes[p.clave]?.oculta).length;
          return (
            <details className="mcp-preguntas-paso" key={paso.titulo}>
              <summary>
                <span>
                  {i + 1}. {paso.titulo}
                </span>
                <span className="chip">
                  {visibles} de {paso.preguntas.length}
                </span>
              </summary>
              <ul className="mcp-preguntas">
                {paso.preguntas.map((p) => (
                  <FilaDePregunta key={p.clave} p={p} ajuste={ajustes[p.clave]} puedeEditar={puedeEditar} alCambiar={alCambiar} />
                ))}
              </ul>
            </details>
          );
        })}
        {aviso ? (
          <div className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
            {aviso.texto}
          </div>
        ) : null}
        {puedeEditar ? (
          <div className="fd-acciones mcp-preguntas-guardar">
            <span className="aj-ayuda" role="status">
              {cambios === 0 ? 'Sin cambios por guardar.' : cambios === 1 ? '1 cambio sin guardar.' : `${cambios} cambios sin guardar.`}
            </span>
            {cambios > 0 ? (
              <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => setAjustes(guardados)}>
                Descartar
              </button>
            ) : null}
            <button type="button" className="fd-btn" disabled={ocupado || cambios === 0} onClick={() => void guardar()}>
              {ocupado ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
