'use client';

/* El Welcome del comprador de una empresa (tanda F del nivel 2, 2026-12-17; desde la tanda G, 2026-12-18, dentro de la
 * plataforma con sesión, en `/welcome`). Las preguntas de su plantilla, por pasos
 * (`lib/onboarding/plantillas.ts`: las de ARIA o las de negocios), menos las que su empresa ocultó y con las palabras que haya elegido: los pasos ya
 * armados llegan del servidor (149). De quién es lo decide el servidor con el vínculo de la sesión: la página no manda
 * ningún id, sólo las respuestas.
 *
 *   · PRERRELLENO: lo que ya se sabe del comprador (la ficha 1 del Brief y su contacto) llega aparte del borrador y se
 *     muestra marcado, «de tu llamada, confírmalo»; lo que el Brief dedujo sin que el comprador lo dijera con esas
 *     palabras, «lo dedujimos, confírmalo». No se avanza de paso sin confirmar lo prerrellenado de ese paso
 *     («Confirmo lo de este paso»); cambiar un dato marcado también lo confirma. Lo que no se confirmó no se guarda en el
 *     borrador: si el comprador cierra la página, vuelve a aparecer marcado;
 *   · al cambiar de paso guarda el borrador (PUT) con los pasos confirmados, para retomarlo;
 *   · «Enviar» manda todo (POST): el servidor valida las obligatorias de TODOS los pasos y, si falta algo, la página
 *     salta al primer paso con un error;
 *   · SOLO LECTURA: enviado, se muestra lo respondido sin poder editarlo. Su empresa lo puede reabrir desde el panel.
 *
 *   · LA AGENDA: enviado, si quien vendió cargó su calendario de inicio (156), se muestra primero, para agendar la llamada ahí
 *     mismo. Cuando agenda deja de mostrarse, y no vuelve: no se agenda dos veces (`lib/onboarding/agenda.ts`);
 *
 *   · MIRANDO: ARIA o la empresa entraron a este cliente (`cliente`, su nombre). Se muestra lo que respondió hasta ahora, y
 *     lo que falta confirmar marcado, sin poder tocar nada; el servidor tampoco les acepta guardar ni enviar.
 *
 * Se dibuja dentro del `main` del panel (`components/welcome/Welcome.jsx`), que es el que se desplaza. */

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

/** El número de cada pregunta EN PANTALLA: corrido por todos los pasos y sin contar las que su condición oculta (así no salta
 *  del 41 al 45 por las que sólo salen según el nicho). Es sólo el rótulo: nada se guarda por número. */
function numerosEnPantalla(pasos, respuestas) {
  return new Map(pasos.flatMap((p) => p.preguntas.filter((q) => visible(q, respuestas))).map((q, i) => [q.clave, i + 1]));
}

/** Una llamada a la API del Welcome, por el cliente HTTP del proyecto. Todas esperan lo del envío: abrir y guardar
 *  terminan mucho antes, y así ninguna abandona antes del tope de la ruta (prueba 133). */
function llamar(metodo, cuerpo) {
  return pedir('/api/welcome', { metodo, cuerpo, espera: ESPERA_DEL_ENVIO_MS });
}

/** El texto para la persona según lo que pasó. */
function textoDelFallo(r) {
  if (r.tipo === 'rechazado' && r.estado === 404) return 'Tu Welcome ya no está disponible. Escríbele a quien te vendió.';
  if (r.tipo === 'rechazado' && (r.estado === 429 || r.estado === 409)) return r.detalle ?? 'Espera un momento y vuelve a intentarlo.';
  if (r.tipo === 'rechazado') return 'Hubo un error de nuestro lado. Tus respuestas siguen aquí: vuelve a intentarlo en unos minutos.';
  return 'No pudimos conectarnos. Revisa tu conexión y vuelve a intentarlo: tus respuestas siguen aquí.';
}

/** Las claves marcadas (sin confirmar) de un paso, entre sus preguntas visibles. */
function marcadasDelPaso(pasos, i, pendientes, respuestas) {
  return pasos[i].preguntas.filter((q) => pendientes.has(q.clave) && visible(q, respuestas)).map((q) => q.clave);
}

/** El texto de una respuesta para leer (la solo lectura). */
function textoDeLaRespuesta(p, valor, moneda) {
  if (Array.isArray(valor)) return valor.length > 0 ? valor.join(', ') : null;
  if (typeof valor !== 'string' || valor.trim() === '') return null;
  return p.tipo === 'numero' && moneda && /\{moneda\}/.test(p.etiqueta) ? `${valor} ${moneda}` : valor;
}

export default function FormularioDeOnboarding({ cliente = null, reabreEn = 'la empresa', abrePanel = false }) {
  const [cargado, setCargado] = useState(null);
  const [respuestas, setRespuestas] = useState({});
  const [pendientes, setPendientes] = useState(() => new Set());
  const [deducidas, setDeducidas] = useState(() => new Set());
  const [conPrerrelleno, setConPrerrelleno] = useState(() => new Set());
  const [confirmadosAntes, setConfirmadosAntes] = useState([]);
  const [paso, setPaso] = useState(0);
  const [errores, setErrores] = useState({});
  const [enviando, setEnviando] = useState(false);
  const [recienEnviado, setRecienEnviado] = useState(false);
  const pasos = cargado?.pasos ?? PASOS_DEL_ONBOARDING;
  const [aviso, setAviso] = useState(null);
  const arriba = useRef(null);
  const tituloDelPaso = useRef(null);

  const cargar = useCallback(async () => {
    const r = await llamar('GET');
    if (r.tipo === 'datos') {
      const d = r.datos;
      const prerelleno = d.prerelleno ?? {};
      setCargado(d);
      // El borrador manda: el servidor ya dejó en el prerrelleno sólo lo que el borrador no tiene.
      setRespuestas({ ...prerelleno, ...(d.respuestas ?? {}) });
      setPendientes(new Set(Object.keys(prerelleno)));
      setDeducidas(new Set(Array.isArray(d.deducidas) ? d.deducidas : []));
      setConPrerrelleno(
        new Set((d.pasos ?? PASOS_DEL_ONBOARDING).map((p, i) => (p.preguntas.some((q) => q.clave in prerelleno) ? i : -1)).filter((i) => i >= 0)),
      );
      setConfirmadosAntes(Array.isArray(d.confirmados) ? d.confirmados : []);
    } else if (r.tipo === 'rechazado' && r.estado === 404) setCargado({ error: 'no_existe' });
    else setCargado({ error: r.tipo === 'rechazado' ? 'nuestro' : 'sin_red' });
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const poner = useCallback((clave, valor) => {
    setRespuestas((antes) => ({ ...antes, [clave]: valor }));
    // Cambiar un dato marcado es confirmarlo: ya es la respuesta del comprador.
    setPendientes((antes) => {
      if (!antes.has(clave)) return antes;
      const nuevo = new Set(antes);
      nuevo.delete(clave);
      return nuevo;
    });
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

  /** Lo que se guarda: sin lo que todavía no se confirmó, y con los pasos ya confirmados (los de antes y los de ahora). */
  const loQueSeGuarda = useCallback(() => {
    const propias = Object.fromEntries(Object.entries(respuestas).filter(([clave]) => !pendientes.has(clave)));
    const ahora = [...conPrerrelleno].filter((i) => marcadasDelPaso(pasos, i, pendientes, respuestas).length === 0);
    return { respuestas: propias, confirmados: [...new Set([...confirmadosAntes, ...ahora])].sort((a, b) => a - b) };
  }, [confirmadosAntes, conPrerrelleno, pasos, pendientes, respuestas]);

  /** El primer paso anterior a `hasta` con algo marcado sin confirmar, o -1. */
  const primeroSinConfirmar = useCallback(
    (hasta) => {
      for (let i = 0; i < hasta; i += 1) if (marcadasDelPaso(pasos, i, pendientes, respuestas).length > 0) return i;
      return -1;
    },
    [pasos, pendientes, respuestas],
  );

  const pedirConfirmacion = useCallback(
    (i) => {
      setPaso(i);
      setAviso('Revisa lo marcado en este paso y confírmalo (o corrígelo) para seguir.');
      mostrarElPaso();
    },
    [mostrarElPaso],
  );

  const irA = useCallback(
    (n) => {
      // Hacia adelante, no sin confirmar lo prerrellenado de los pasos que quedan atrás.
      if (n > paso) {
        const falta = primeroSinConfirmar(n);
        if (falta >= 0) {
          pedirConfirmacion(falta);
          return;
        }
      }
      setAviso(null);
      setPaso(n);
      mostrarElPaso();
      // El borrador, al cambiar de paso. Mejor esfuerzo: si falla, el formulario sigue en pantalla.
      void llamar('PUT', loQueSeGuarda());
    },
    [loQueSeGuarda, mostrarElPaso, paso, pedirConfirmacion, primeroSinConfirmar],
  );

  const confirmarElPaso = useCallback(() => {
    const claves = marcadasDelPaso(pasos, paso, pendientes, respuestas);
    setPendientes((antes) => {
      const nuevo = new Set(antes);
      for (const c of claves) nuevo.delete(c);
      return nuevo;
    });
    setAviso(null);
  }, [paso, pasos, pendientes, respuestas]);

  const enviar = useCallback(async () => {
    const falta = primeroSinConfirmar(pasos.length);
    if (falta >= 0) {
      pedirConfirmacion(falta);
      return;
    }
    setEnviando(true);
    setAviso(null);
    const r = await llamar('POST', { respuestas });
    setEnviando(false);
    if (r.tipo === 'datos' && r.datos?.enviado) {
      setRecienEnviado(true);
      await cargar();
      mostrarElPaso();
      return;
    }
    if (r.tipo === 'datos' && r.datos?.errores) {
      const errs = r.datos.errores;
      setErrores(errs);
      const aLaVista = pasos.flatMap((p) => p.preguntas.filter((q) => visible(q, respuestas)).map((q) => q.clave));
      const primero = pasos.findIndex((p) => p.preguntas.some((q) => errs[q.clave] && aLaVista.includes(q.clave)));
      if (primero >= 0) setPaso(primero);
      // Falta una que esta página no muestra: las preguntas cambiaron mientras la tenía abierta. Aunque también falten otras:
      // marcarlas en rojo no alcanza para enviarlo.
      if (Object.keys(errs).some((c) => c !== '_formulario' && !aLaVista.includes(c))) {
        setAviso('Tu equipo cambió las preguntas mientras lo llenabas. Vuelve a cargar la página: tus respuestas guardadas siguen ahí.');
        mostrarElPaso();
        return;
      }
      setAviso(errs._formulario ?? 'Faltan algunas respuestas o hay alguna por corregir: están marcadas en rojo.');
      mostrarElPaso();
      return;
    }
    // Ya estaba enviado (otra pestaña, o lo envió hace un momento): se muestra como quedó.
    if (r.tipo === 'rechazado' && r.codigo === 'solo_lectura') {
      await cargar();
      return;
    }
    setAviso(textoDelFallo(r));
  }, [cargar, mostrarElPaso, pasos, pedirConfirmacion, primeroSinConfirmar, respuestas]);

  const actual = pasos[paso];
  const preguntas = useMemo(() => actual.preguntas.filter((p) => visible(p, respuestas)), [actual, respuestas]);
  const numeros = useMemo(() => numerosEnPantalla(pasos, respuestas), [pasos, respuestas]);
  const marcadasAqui = marcadasDelPaso(pasos, paso, pendientes, respuestas);
  const deducidasAqui = marcadasAqui.filter((c) => deducidas.has(c)).length;

  if (cargado === null) {
    return (
      <div className="ob-pagina">
        <p className="aj-ayuda" role="status">
          Cargando…
        </p>
      </div>
    );
  }
  if (cargado.error) {
    return (
      <div className="ob-pagina">
        <div className="ob-tarjeta">
          <h1 className="ob-titulo" id="obTitulo">
            {cliente ? `No pudimos abrir el Welcome de ${cliente}` : cargado.error === 'no_existe' ? 'No encontramos tu Welcome' : 'No pudimos abrir tu Welcome'}
          </h1>
          <p className="aj-ayuda">
            {cargado.error === 'no_existe' && cliente
              ? 'La cuenta que le vendió ya no está activa, o el lead se borró.'
              : cargado.error === 'no_existe'
              ? 'Tu Welcome se abre con el enlace que te mandaron después de tu compra. Si ya lo usaste y no aparece, escríbele a quien te vendió.'
              : cargado.error === 'nuestro'
                ? 'Hubo un error de nuestro lado. Vuelve a cargar la página en unos minutos.'
                : 'No pudimos conectarnos. Revisa tu conexión y vuelve a cargar la página.'}
          </p>
        </div>
      </div>
    );
  }

  const titulo = cargado.nombreDelLead ? `${cargado.nombreDelLead}, preparemos tu kickoff` : 'Preparemos tu kickoff';

  if (cargado.mirando) {
    return (
      <div className="ob-pagina">
        <header className="ob-cabeza">
          <p className="ob-ceja">WELCOME</p>
          <h1 className="ob-titulo" id="obTitulo">
            {`El Welcome de ${cliente ?? cargado.nombreDelLead ?? 'tu cliente'}`}
          </h1>
          <div className={`fd-aviso ${cargado.soloLectura ? 'bien' : 'falta'}`} role="status">
            {cargado.soloLectura
              ? `Ya lo envió${cargado.agendado ? ' y agendó su llamada de inicio' : ''}. Esto es lo que respondió; si hay que corregir algo, vuelve a ${reabreEn} y reábrelo en Escala › Form de onboarding.`
              : cargado.enviado
                ? 'Lo reabriste y todavía no lo volvió a enviar. Esto es lo que lleva: sólo tu cliente puede cambiarlo.'
                : 'Todavía no lo envía. Esto es lo que lleva: sólo tu cliente puede responderlo.'}
          </div>
        </header>
        <RespuestasEnviadas pasos={pasos} respuestas={respuestas} pendientes={pendientes} />
      </div>
    );
  }

  if (cargado.soloLectura) {
    return (
      <div className="ob-pagina">
        <header className="ob-cabeza" ref={arriba}>
          <p className="ob-ceja">WELCOME</p>
          <h1 className="ob-titulo" id="obTitulo" tabIndex={-1} ref={tituloDelPaso}>
            {recienEnviado ? '¡Gracias! Recibimos tu información.' : titulo}
          </h1>
          <div className="fd-aviso bien" role="status">
            {recienEnviado
              ? 'Con esto preparamos el análisis de tu negocio y de tu mercado antes de la próxima llamada. Esto es lo que nos enviaste.'
              : 'Ya enviaste tu Welcome. Esto es lo que nos enviaste; si necesitas cambiar algo, pídeselo a quien te vendió y lo reabre.'}
          </div>
        </header>
        <AgendaDeLaKickoff direccion={cargado.agenda ?? null} agendado={cargado.agendado === true} />
        {abrePanel ? (
          // Recién enviado: su panel ya está abierto (159). Un enlace con carga completa: la sesión de esta página es la de antes.
          <div className="ob-tarjeta ob-abre-panel">
            <p>Tu panel ya está abierto. Ahí aparece todo lo que construimos con tus respuestas, a medida que está listo.</p>
            <a className="fd-btn" href="/mcp">
              Abrir mi panel
            </a>
          </div>
        ) : null}
        <RespuestasEnviadas pasos={pasos} respuestas={cargado.respuestas ?? {}} />
      </div>
    );
  }

  return (
    <div className="ob-pagina">
      <header className="ob-cabeza" ref={arriba}>
        <p className="ob-ceja">WELCOME</p>
        <h1 className="ob-titulo" id="obTitulo">
          {titulo}
        </h1>
        <p className="aj-ayuda">
          Completa este formulario antes de tu llamada de inicio. Con esto llegamos con todo el contexto y medimos tu avance desde
          el primer mes.
        </p>
        {cargado.enviado ? (
          <div className="fd-aviso bien" role="status">
            Tu equipo reabrió tu Welcome: corrige lo que necesites y vuelve a enviarlo. Queda la última versión.
          </div>
        ) : null}
        {pendientes.size > 0 ? (
          <p className="aj-ayuda">
            Ya completamos algunas respuestas con lo que conversamos en tu llamada: están marcadas{' '}
            <span className="ob-de-tu-llamada">de tu llamada</span>
            {[...pendientes].some((c) => deducidas.has(c)) ? (
              <>
                {' '}
                o <span className="ob-de-tu-llamada ob-deducida">lo dedujimos</span> (no lo dijiste así: míralas con más cuidado)
              </>
            ) : null}
            . Revísalas y confírmalas en cada paso.
          </p>
        ) : null}
      </header>

      <nav className="ob-pasos" aria-label="Pasos del formulario">
        {pasos.map((p, i) => (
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
          {`Paso ${paso + 1} de ${pasos.length}: ${actual.titulo}`}
        </h2>
        {actual.subtitulo ? <p className="aj-ayuda">{actual.subtitulo}</p> : null}
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        {preguntas.map((p) => (
          <Pregunta
            key={p.clave}
            p={p}
            numero={numeros.get(p.clave)}
            valor={respuestas[p.clave]}
            error={errores[p.clave]}
            poner={poner}
            respuestas={respuestas}
            porConfirmar={pendientes.has(p.clave)}
            deducida={deducidas.has(p.clave)}
          />
        ))}
        {marcadasAqui.length > 0 ? (
          <div className="ob-confirmar" role="group" aria-label="Confirmar lo de tu llamada">
            <p className="aj-ayuda">
              {marcadasAqui.length === 1
                ? 'Hay 1 respuesta ya completada en este paso. Si está bien, confírmala; si no, corrígela.'
                : `Hay ${marcadasAqui.length} respuestas ya completadas en este paso. Si están bien, confírmalas; si no, corrígelas.`}
              {deducidasAqui > 0
                ? ` ${deducidasAqui === 1 ? '1 la dedujimos' : `${deducidasAqui} las dedujimos`} nosotros: revísala${deducidasAqui === 1 ? '' : 's'} bien.`
                : ''}
            </p>
            <button type="button" className="fd-btn sec" onClick={confirmarElPaso}>
              Confirmo lo de este paso
            </button>
          </div>
        ) : null}
        <div className="fd-acciones ob-acciones">
          {paso > 0 ? (
            <button type="button" className="fd-btn sec" onClick={() => irA(paso - 1)}>
              Atrás
            </button>
          ) : null}
          {paso < pasos.length - 1 ? (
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
    </div>
  );
}

/** Lo que manda el calendario de GoHighLevel a la página que lo contiene cuando la cita quedó (medido el 2026-12-29). */
const AVISO_DE_AGENDADO = 'msgsndr-booking-complete';

/** El calendario de la llamada de inicio, hasta que agenda. El enlace va siempre: un bloqueador puede dejar el recuadro en
 *  blanco. */
function AgendaDeLaKickoff({ direccion, agendado }) {
  const [estado, setEstado] = useState(agendado ? 'agendado' : 'comprobando');
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState(false);
  const [seguro, setSeguro] = useState(false);
  const marco = useRef(null);
  const titulo = useRef(null);

  const avisar = useCallback(async (agendo) => {
    const r = await pedir('/api/welcome/agenda', { metodo: 'POST', cuerpo: { agendo }, espera: ESPERA_DEL_ENVIO_MS });
    return r.tipo === 'datos' ? r.datos.agendado === true : null;
  }, []);

  // Pudo agendar en otra pestaña, o antes de que le reabrieran el Welcome: se mira antes de mostrarle el calendario. Si no se puede saber, se muestra.
  useEffect(() => {
    if (!direccion || estado !== 'comprobando') return undefined;
    let vigente = true;
    void (async () => {
      const ya = await avisar(false);
      if (vigente) setEstado(ya ? 'agendado' : 'agendar');
    })();
    return () => {
      vigente = false;
    };
  }, [avisar, direccion, estado]);

  const quedo = useCallback(async () => {
    setGuardando(true);
    setFallo(false);
    // Un corte acá le volvería a mostrar el calendario la próxima vez: se insiste una.
    const ya = (await avisar(true)) ?? (await avisar(true));
    setGuardando(false);
    if (ya) {
      setEstado('agendado');
      requestAnimationFrame(() => titulo.current?.focus());
    } else setFallo(true);
  }, [avisar]);

  useEffect(() => {
    if (!direccion || estado !== 'agendar') return undefined;
    const alAvisar = (e) => {
      // Sólo de SU calendario: cualquier página puede mandar un mensaje.
      if (e.source !== marco.current?.contentWindow || !Array.isArray(e.data) || e.data[0] !== AVISO_DE_AGENDADO) return;
      void quedo();
    };
    // Al volver de otra pestaña: pudo agendar ahí. Sin sacar el calendario mientras se mira.
    const alVolver = () => {
      if (document.visibilityState !== 'visible') return;
      void avisar(false).then((ya) => {
        if (ya) setEstado('agendado');
      });
    };
    window.addEventListener('message', alAvisar);
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.removeEventListener('message', alAvisar);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [avisar, direccion, estado, quedo]);

  if (estado === 'agendado') {
    return (
      <section className="ob-tarjeta" aria-labelledby="obAgenda">
        <h2 className="ob-subtitulo" id="obAgenda" tabIndex={-1} ref={titulo}>
          Tu llamada de inicio ya está agendada
        </h2>
        <p className="aj-ayuda">La fecha y el enlace te llegan en la confirmación. Si necesitas cambiarla, hazlo desde ahí o escríbele a tu equipo.</p>
      </section>
    );
  }
  if (!direccion) return null;
  return (
    <section className="ob-tarjeta" aria-labelledby="obAgenda">
      <h2 className="ob-subtitulo" id="obAgenda">
        Agenda tu llamada de inicio
      </h2>
      {estado === 'comprobando' ? (
        <p className="aj-ayuda" role="status">
          Preparando el calendario…
        </p>
      ) : (
        <>
          <p className="aj-ayuda">
            Elige el día y la hora de tu primera llamada con el equipo. Usa el mismo correo de tu Welcome. Si el calendario no aparece,{' '}
            <a href={direccion} target="_blank" rel="noopener noreferrer">
              ábrelo en otra pestaña
            </a>
            .
          </p>
          {fallo ? (
            <div className="fd-aviso mal" role="alert">
              No pudimos guardar que ya agendaste. Tu cita quedó: vuelve a pulsar «Ya la agendé» en un momento.
            </div>
          ) : null}
          <iframe ref={marco} className="ob-agenda" src={direccion} title="Calendario para agendar tu llamada de inicio" loading="lazy" />
          <div className="aj-fila">
            {/* Con confirmación: sin querer, se quedaría sin calendario y sin cita. */}
            <span className="aj-ayuda">{seguro ? '¿Ya te llegó la confirmación de tu cita? Después no podrás agendar desde aquí.' : '¿La agendaste en otra pestaña?'}</span>
            {seguro ? (
              <>
                <button type="button" className="fd-btn" disabled={guardando} onClick={() => void quedo()}>
                  {guardando ? 'Guardando…' : 'Sí, ya la agendé'}
                </button>
                <button type="button" className="fd-btn sec" disabled={guardando} onClick={() => setSeguro(false)}>
                  Todavía no
                </button>
              </>
            ) : (
              <button type="button" className="fd-btn sec" onClick={() => setSeguro(true)}>
                Ya la agendé
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Lo enviado, para leer: cada paso con sus preguntas visibles y su respuesta (o «Sin respuesta»). */
function RespuestasEnviadas({ pasos, respuestas, pendientes = new Set() }) {
  const moneda = typeof respuestas.brief_moneda === 'string' && /^[A-Z]{3}$/.test(respuestas.brief_moneda) ? respuestas.brief_moneda : null;
  const numeros = numerosEnPantalla(pasos, respuestas);
  return pasos.map((paso, i) => (
    <section className="ob-tarjeta" key={paso.titulo} aria-labelledby={`obLeido-${i}`}>
      <h2 className="ob-subtitulo" id={`obLeido-${i}`}>
        {`${i + 1}. ${paso.titulo}`}
      </h2>
      <dl className="ob-leido">
        {paso.preguntas
          .filter((p) => visible(p, respuestas))
          .map((p) => {
            const texto = textoDeLaRespuesta(p, respuestas[p.clave], moneda);
            return (
              <div className="ob-leido-fila" key={p.clave}>
                <dt>
                  <span className="ob-numero">{numeros.get(p.clave)}.</span> {p.etiqueta.replace('{moneda}', moneda ?? 'tu moneda')}
                </dt>
                <dd className={texto === null ? 'sin-respuesta' : undefined}>
                  {texto ?? 'Sin respuesta'}
                  {texto !== null && pendientes.has(p.clave) ? <span className="ob-de-tu-llamada">por confirmar</span> : null}
                </dd>
              </div>
            );
          })}
      </dl>
    </section>
  ));
}

function Pregunta({ p, numero, valor, error, poner, respuestas, porConfirmar, deducida }) {
  const id = `ob-${p.clave}`;
  const idError = `${id}-error`;
  const idAyuda = `${id}-ayuda`;
  const moneda = typeof respuestas.brief_moneda === 'string' && /^[A-Z]{3}$/.test(respuestas.brief_moneda) ? respuestas.brief_moneda : 'tu moneda';
  const etiqueta = p.etiqueta.replace('{moneda}', moneda);
  const describe = [p.ayuda ? idAyuda : null, error ? idError : null].filter(Boolean).join(' ') || undefined;
  // La marca va dentro del rótulo: el lector de pantalla la lee con el nombre de la pregunta.
  const marca = porConfirmar ? (
    <span className={`ob-de-tu-llamada${deducida ? ' ob-deducida' : ''}`}>{deducida ? 'lo dedujimos, confírmalo' : 'de tu llamada, confírmalo'}</span>
  ) : null;
  const titulo = (
    <>
      <span className="ob-numero">{numero}.</span> {etiqueta}
      {p.obligatoria ? (
        <span className="ob-obligatoria" aria-hidden="true">
          {' '}
          *
        </span>
      ) : null}{' '}
      {marca}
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
  const marcada = porConfirmar ? ' ob-prerellenada' : '';

  if (p.tipo === 'opcion' || p.tipo === 'multiple') {
    const varias = p.tipo === 'multiple';
    const elegidas = varias ? (Array.isArray(valor) ? valor : []) : [];
    const texto = typeof valor === 'string' ? valor : '';
    const esOtro = !varias && p.otroAbreTexto && texto !== '' && !(p.opciones ?? []).includes(texto);
    return (
      <fieldset
        className={`ob-pregunta mcp-tipos${error ? ' con-error' : ''}${marcada}`}
        aria-describedby={describe}
        aria-invalid={error ? true : undefined}
        aria-required={p.obligatoria && !varias ? true : undefined}
      >
        <legend>{titulo}</legend>
        {ayuda}
        <div className="ob-opciones">
          {(p.opciones ?? []).map((op) => {
            const esLaOtra = p.otroAbreTexto && /^Otr[oa]$/.test(op);
            const elegida = varias ? elegidas.includes(op) : esLaOtra ? esOtro || texto === op : texto === op;
            return (
              <label className={`mcp-tipo ob-opcion${elegida ? ' marcada' : ''}`} key={op}>
                <input
                  type={varias ? 'checkbox' : 'radio'}
                  name={id}
                  value={op}
                  checked={elegida}
                  onChange={() => {
                    if (varias) poner(p.clave, elegida ? elegidas.filter((x) => x !== op) : [...elegidas, op]);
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
    <div className={`fd-campo ob-pregunta${error ? ' con-error' : ''}${marcada}`}>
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
