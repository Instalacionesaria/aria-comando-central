'use client';

/* El onboarding del comprador de una empresa (tanda F del nivel 2, 2026-12-17): la página pública
 * `app.ariaia.com/onboarding/[token]`. Las mismas 52 preguntas de welcome.ariaia.com en sus 5 pasos
 * (`lib/onboarding/formulario.ts`), sin sesión: el token del enlace dice de quién es.
 *
 *   · al cambiar de paso guarda el borrador (PUT), para retomarlo;
 *   · «Enviar» manda todo (POST): el servidor valida las obligatorias de TODOS los pasos y, si falta algo, la página
 *     salta al primer paso con un error;
 *   · después de enviar muestra el agradecimiento. Volver a abrir el enlace lo dice («ya lo enviaste») y deja corregir.
 *
 * Tiene su propio lienzo con desplazamiento (`.ob-lienzo`): el armazón global deja el `body` con `overflow: hidden`
 * (`app/aios.css`), y una página de flujo normal quedaría cortada en el alto de la ventana. */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { PASOS_DEL_ONBOARDING } from '../../lib/onboarding/formulario.ts';

/** Lo que espera el navegador al enviar: un poco más que el `maxDuration` de la ruta (120 s), que escribe en GHL. */
const ESPERA_DEL_ENVIO_MS = 125_000;

function visible(p, r) {
  if (!p.visibleSi) return true;
  const actual = typeof r[p.visibleSi.clave] === 'string' ? r[p.visibleSi.clave] : '';
  return p.visibleSi.es ? actual === p.visibleSi.valor : actual !== p.visibleSi.valor;
}

/** Una llamada a la API del onboarding, por el cliente HTTP del proyecto. Todas esperan lo del envío: abrir y guardar
 *  terminan mucho antes, y así ninguna abandona antes del tope de la ruta (prueba 133). */
function llamar(metodo, token, respuestas) {
  return pedir(`/api/onboarding/${encodeURIComponent(token)}`, {
    metodo,
    cuerpo: respuestas === undefined ? undefined : { respuestas },
    espera: ESPERA_DEL_ENVIO_MS,
  });
}

/** El texto para la persona según lo que pasó: rechazo de este enlace, error nuestro o sin conexión. */
function textoDelFallo(r) {
  if (r.tipo === 'rechazado' && r.estado === 404) return 'Este enlace ya no está disponible. Pide uno nuevo a quien te lo mandó.';
  if (r.tipo === 'rechazado' && r.estado === 429) return r.detalle ?? 'Espera un momento y vuelve a intentarlo.';
  if (r.tipo === 'rechazado') return 'Hubo un error de nuestro lado. Tus respuestas siguen aquí: vuelve a intentarlo en unos minutos.';
  return 'No pudimos conectarnos. Revisa tu conexión y vuelve a intentarlo: tus respuestas siguen aquí.';
}

function Lienzo({ children }) {
  return (
    <div className="ob-lienzo">
      <main className="ob-pagina">{children}</main>
    </div>
  );
}

export default function FormularioDeOnboarding({ token }) {
  const [cargado, setCargado] = useState(null);
  const [respuestas, setRespuestas] = useState({});
  const [paso, setPaso] = useState(0);
  const [errores, setErrores] = useState({});
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);
  const [aviso, setAviso] = useState(null);
  const arriba = useRef(null);
  const tituloDelPaso = useRef(null);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await llamar('GET', token);
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setCargado(r.datos);
        setRespuestas(r.datos.respuestas ?? {});
      } else if (r.tipo === 'rechazado' && r.estado === 404) setCargado({ error: 'no_existe' });
      else setCargado({ error: r.tipo === 'rechazado' ? 'nuestro' : 'sin_red' });
    })();
    return () => {
      vigente = false;
    };
  }, [token]);

  const poner = useCallback((clave, valor) => {
    setRespuestas((antes) => ({ ...antes, [clave]: valor }));
    setErrores((antes) => {
      if (!antes[clave]) return antes;
      const { [clave]: _, ...resto } = antes;
      return resto;
    });
  }, []);

  /** Lleva la vista al título del paso y le pasa el foco, para que el lector de pantalla anuncie el paso nuevo. */
  const mostrarElPaso = useCallback(() => {
    requestAnimationFrame(() => {
      arriba.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      tituloDelPaso.current?.focus({ preventScroll: true });
    });
  }, []);

  const irA = useCallback(
    (n) => {
      setPaso(n);
      mostrarElPaso();
      // El borrador, al cambiar de paso. Mejor esfuerzo: si falla, el formulario sigue en pantalla.
      void llamar('PUT', token, respuestas);
    },
    [mostrarElPaso, respuestas, token],
  );

  const enviar = useCallback(async () => {
    setEnviando(true);
    setAviso(null);
    const r = await llamar('POST', token, respuestas);
    setEnviando(false);
    if (r.tipo === 'datos' && r.datos?.enviado) {
      setListo(true);
      return;
    }
    if (r.tipo === 'datos' && r.datos?.errores) {
      const errs = r.datos.errores;
      setErrores(errs);
      const primero = PASOS_DEL_ONBOARDING.findIndex((p) => p.preguntas.some((q) => errs[q.clave]));
      if (primero >= 0) setPaso(primero);
      setAviso(errs._formulario ?? 'Faltan algunas respuestas o hay alguna por corregir: están marcadas en rojo.');
      mostrarElPaso();
      return;
    }
    setAviso(textoDelFallo(r));
  }, [mostrarElPaso, respuestas, token]);

  const actual = PASOS_DEL_ONBOARDING[paso];
  const preguntas = useMemo(() => actual.preguntas.filter((p) => visible(p, respuestas)), [actual, respuestas]);

  if (cargado === null) {
    return (
      <Lienzo>
        <p className="aj-ayuda" role="status">
          Cargando…
        </p>
      </Lienzo>
    );
  }
  if (cargado.error) {
    return (
      <Lienzo>
        <div className="ob-tarjeta">
          <h1 className="ob-titulo">{cargado.error === 'no_existe' ? 'Este enlace no está disponible' : 'No pudimos abrir tu formulario'}</h1>
          <p className="aj-ayuda">
            {cargado.error === 'no_existe'
              ? 'Revisa que el enlace esté completo, o pide uno nuevo a quien te lo mandó.'
              : cargado.error === 'nuestro'
                ? 'Hubo un error de nuestro lado. Vuelve a cargar la página en unos minutos.'
                : 'No pudimos conectarnos. Revisa tu conexión y vuelve a cargar la página.'}
          </p>
        </div>
      </Lienzo>
    );
  }
  if (listo) {
    return (
      <Lienzo>
        <div className="ob-tarjeta" role="status">
          <h1 className="ob-titulo">¡Gracias! Recibimos tu información.</h1>
          <p className="aj-ayuda">Con esto preparamos el análisis de tu negocio y de tu mercado antes de la próxima llamada.</p>
        </div>
      </Lienzo>
    );
  }

  return (
    <Lienzo>
      <header className="ob-cabeza" ref={arriba}>
        <p className="ob-ceja">ONBOARDING</p>
        <h1 className="ob-titulo">{cargado.nombreDelLead ? `${cargado.nombreDelLead}, preparemos tu kickoff` : 'Preparemos tu kickoff'}</h1>
        <p className="aj-ayuda">
          Completa este formulario antes de tu llamada de inicio. Con esto llegamos con todo el contexto y medimos tu avance desde
          el primer mes.
        </p>
        {cargado.enviado ? (
          <div className="fd-aviso bien" role="status">
            Ya lo enviaste. Si corriges algo y lo vuelves a enviar, queda la última versión.
          </div>
        ) : null}
      </header>

      <nav className="ob-pasos" aria-label="Pasos del formulario">
        {PASOS_DEL_ONBOARDING.map((p, i) => (
          <button
            key={p.titulo}
            type="button"
            className={`ob-paso${i === paso ? ' activo' : ''}`}
            aria-current={i === paso ? 'step' : undefined}
            onClick={() => irA(i)}
          >
            <span className="ob-paso-n">{i + 1}</span> {p.titulo}
          </button>
        ))}
      </nav>

      <section className="ob-tarjeta" aria-labelledby="obPaso">
        <h2 className="ob-subtitulo" id="obPaso" tabIndex={-1} ref={tituloDelPaso}>
          {`Paso ${paso + 1} de ${PASOS_DEL_ONBOARDING.length}: ${actual.titulo}`}
        </h2>
        {actual.subtitulo ? <p className="aj-ayuda">{actual.subtitulo}</p> : null}
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        {preguntas.map((p) => (
          <Pregunta key={p.clave} p={p} valor={respuestas[p.clave]} error={errores[p.clave]} poner={poner} respuestas={respuestas} />
        ))}
        <div className="fd-acciones ob-acciones">
          {paso > 0 ? (
            <button type="button" className="fd-btn sec" onClick={() => irA(paso - 1)}>
              Atrás
            </button>
          ) : null}
          {paso < PASOS_DEL_ONBOARDING.length - 1 ? (
            <button type="button" className="fd-btn" onClick={() => irA(paso + 1)}>
              Siguiente
            </button>
          ) : (
            <button type="button" className="fd-btn" disabled={enviando} onClick={() => void enviar()}>
              {enviando ? 'Enviando…' : 'Enviar'}
            </button>
          )}
        </div>
      </section>
    </Lienzo>
  );
}

function Pregunta({ p, valor, error, poner, respuestas }) {
  const id = `ob-${p.clave}`;
  const idError = `${id}-error`;
  const idAyuda = `${id}-ayuda`;
  const moneda = typeof respuestas.brief_moneda === 'string' && /^[A-Z]{3}$/.test(respuestas.brief_moneda) ? respuestas.brief_moneda : 'tu moneda';
  const etiqueta = p.etiqueta.replace('{moneda}', moneda);
  const describe = [p.ayuda ? idAyuda : null, error ? idError : null].filter(Boolean).join(' ') || undefined;
  const titulo = (
    <>
      <span className="ob-numero">{p.numero}.</span> {etiqueta}
      {p.obligatoria ? (
        <span className="ob-obligatoria" aria-hidden="true">
          {' '}
          *
        </span>
      ) : null}
    </>
  );
  const ayuda = p.ayuda ? (
    <p className="aj-ayuda" id={idAyuda}>
      {p.ayuda}
    </p>
  ) : null;
  const falta = error ? (
    <p className="ob-error" id={idError}>
      {error}
    </p>
  ) : null;

  if (p.tipo === 'opcion' || p.tipo === 'multiple') {
    const varias = p.tipo === 'multiple';
    const elegidas = varias ? (Array.isArray(valor) ? valor : []) : [];
    const texto = typeof valor === 'string' ? valor : '';
    const esOtro = !varias && p.otroAbreTexto && texto !== '' && !(p.opciones ?? []).includes(texto);
    return (
      <fieldset
        className={`ob-pregunta mcp-tipos${error ? ' con-error' : ''}`}
        aria-describedby={describe}
        aria-invalid={error ? true : undefined}
        aria-required={p.obligatoria && !varias ? true : undefined}
      >
        <legend>{titulo}</legend>
        {ayuda}
        <div className="ob-opciones">
          {(p.opciones ?? []).map((op) => {
            const esLaOtra = p.otroAbreTexto && /^Otr[oa]$/.test(op);
            const marcada = varias ? elegidas.includes(op) : esLaOtra ? esOtro || texto === op : texto === op;
            return (
              <label className={`mcp-tipo ob-opcion${marcada ? ' marcada' : ''}`} key={op}>
                <input
                  type={varias ? 'checkbox' : 'radio'}
                  name={id}
                  value={op}
                  checked={marcada}
                  onChange={() => {
                    if (varias) poner(p.clave, marcada ? elegidas.filter((x) => x !== op) : [...elegidas, op]);
                    else if (esLaOtra) poner(p.clave, p.clave === 'brief_moneda' ? 'Otra' : 'Otro: ');
                    else poner(p.clave, op);
                  }}
                />
                <span>{op}</span>
              </label>
            );
          })}
        </div>
        {!varias && p.otroAbreTexto && (esOtro || /^Otr[oa]$/.test(texto)) ? (
          <div className="fd-campo">
            {p.clave === 'brief_moneda' ? (
              <input
                className="ob-otro"
                type="text"
                maxLength={3}
                autoCapitalize="characters"
                placeholder="Código de 3 letras, por ejemplo ARS"
                aria-label="Código de tu moneda"
                value={texto === 'Otra' ? '' : texto}
                onChange={(e) => poner(p.clave, e.target.value.toUpperCase().replace(/[^A-Z]/g, '') || 'Otra')}
              />
            ) : (
              <input
                className="ob-otro"
                type="text"
                placeholder="Especifica…"
                aria-label={`${etiqueta}: otro`}
                value={texto.replace(/^Otro:\s*/, '')}
                onChange={(e) => poner(p.clave, `Otro: ${e.target.value}`)}
              />
            )}
          </div>
        ) : null}
        {falta}
      </fieldset>
    );
  }

  // Los números van como texto con teclado numérico: `type="number"` lee «12.000» como doce y descarta «12,000» sin
  // avisar. El servidor entiende los separadores de miles de la región (`normalizarNumero`).
  const comun = {
    id,
    value: typeof valor === 'string' ? valor : '',
    placeholder: p.placeholder ?? undefined,
    'aria-invalid': error ? true : undefined,
    'aria-required': p.obligatoria ? true : undefined,
    'aria-describedby': describe,
    onChange: (e) => poner(p.clave, e.target.value),
  };
  return (
    <div className={`fd-campo ob-pregunta${error ? ' con-error' : ''}`}>
      <label htmlFor={id}>{titulo}</label>
      {ayuda}
      {p.tipo === 'texto_largo' ? (
        <textarea rows={3} {...comun} />
      ) : (
        <input
          type={p.tipo === 'email' ? 'email' : p.tipo === 'telefono' ? 'tel' : 'text'}
          inputMode={p.tipo === 'numero' ? 'decimal' : undefined}
          autoComplete={p.clave === 'email' ? 'email' : p.clave === 'telefono' ? 'tel' : p.clave === 'nombre' ? 'name' : undefined}
          {...comun}
        />
      )}
      {falta}
    </div>
  );
}
