'use client';

/* El formulario de cliente (2026-12-28): la página `/form-cliente`, dentro del armazón del panel. Lo llena el equipo
 * cuando un lead paga; al enviarlo, la plataforma le pone `compro` en GoHighLevel y arranca el Brief.
 *
 * Lo ven ARIA y la administración de cada empresa. ARIA tiene arriba un menú con dos: «Original» y «Test», que pide lo
 * que en un cliente real sale de la llamada y sirve para mostrar los agentes en vivo. Los dos quedan montados: cambiar de
 * uno a otro no pierde lo escrito.
 *
 * El servidor puede pedir una decisión antes de enviar: cuál de los contactos con ese correo es, o si el Brief tiene que
 * volver a correr porque ya tenía la etiqueta. */

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSesion } from '../../app/sesion-contexto.tsx';
import { pedir } from '../../lib/http/cliente.ts';
import { esElPanelDeUnCliente } from '../../lib/foco.ts';
import { CAMPOS, LARGO_CORTO, LARGO_DEL_PARRAFO } from '../../lib/formCliente/formulario.ts';
import BarraDelPanel from '../mcp/BarraDelPanel.jsx';

/** Un poco más que el `maxDuration` de la ruta (300 s), que habla varias veces con GoHighLevel. */
const ESPERA_MS = 305_000;

const TEXTOS = {
  original: {
    nombre: 'Original',
    titulo: 'El cliente que pagó',
    ayuda: 'Al enviarlo, el lead recibe la etiqueta «compro» en GoHighLevel y arranca el Brief.',
  },
  test: {
    nombre: 'Test',
    titulo: 'Mostrar los agentes en vivo',
    ayuda:
      'No hace falta que haya formulario ni llamada: el Brief investiga con lo que escribas aquí y, al terminar, el Research arranca solo. Usa un correo que no sea de un cliente real, y uno distinto en cada demostración.',
  },
};

function motivo(r) {
  // Un 5xx sin detalle es la plataforma que cortó la función: tampoco se sabe si llegó a poner la etiqueta.
  if (r.tipo === 'rechazado' && (r.detalle || r.estado < 500)) return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó la respuesta. Antes de enviarlo otra vez, mira en Actividad si el Brief ya arrancó.';
}

function fecha(valor) {
  const d = new Date(valor ?? '');
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('es', { dateStyle: 'medium' });
}

function Campo({ c, valor, error, alCambiar }) {
  const id = useId();
  const comunes = {
    id,
    value: valor,
    required: c.obligatorio,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || c.ayuda ? `${id}-nota` : undefined,
    onChange: (e) => alCambiar(c.clave, e.target.value),
  };
  return (
    <div className={c.tipo === 'parrafo' ? 'fd-campo fc-ancho' : 'fd-campo'}>
      <label htmlFor={id}>
        {c.etiqueta}
        {c.obligatorio ? <span aria-hidden="true"> *</span> : <span className="mcp-paso-opcional"> · opcional</span>}
      </label>
      {c.tipo === 'lista' ? (
        <select {...comunes}>
          <option value="">Elige una opción</option>
          {c.opciones.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.nombre}
            </option>
          ))}
        </select>
      ) : c.tipo === 'parrafo' ? (
        <textarea {...comunes} rows={3} maxLength={LARGO_DEL_PARRAFO} placeholder={c.ejemplo} />
      ) : (
        <input
          {...comunes}
          type={c.tipo === 'correo' ? 'email' : c.tipo === 'telefono' ? 'tel' : 'text'}
          autoComplete="off"
          maxLength={LARGO_CORTO}
          placeholder={c.ejemplo}
        />
      )}
      {error ? (
        <p className="ob-error" id={`${id}-nota`}>
          {error}
        </p>
      ) : c.ayuda ? (
        <p className="aj-ayuda" id={`${id}-nota`}>
          {c.ayuda}
        </p>
      ) : null}
    </div>
  );
}

/* Los contactos que ya tienen ese correo: elige una persona, nunca el sistema. */
function Elegir({ candidatos, ocupado, alEnviar, alCancelar }) {
  const [cual, setCual] = useState(candidatos[0].id);
  const titulo = useRef(null);
  const nombre = useId();
  useEffect(() => titulo.current?.focus(), []);
  return (
    <div className="fc-decision">
      <h3 className="fc-decision-titulo" tabIndex={-1} ref={titulo}>
        {candidatos.length === 1 ? 'Ya hay un contacto con ese correo' : `Hay ${candidatos.length} contactos con ese correo`}
      </h3>
      <p className="aj-ayuda">Elige el que tuvo la llamada: el Brief trabaja con lo que ese contacto tenga.</p>
      <fieldset className="mcp-tipos">
        <legend className="para-lectores">El contacto que pagó</legend>
        {candidatos.map((c) => (
          <label className="mcp-tipo" key={c.id}>
            <input type="radio" name={nombre} value={c.id} checked={cual === c.id} onChange={() => setCual(c.id)} />
            <span>
              <b>{c.nombre}</b>
              <span className="aj-ayuda">
                {[c.telefono ?? 'sin teléfono', fecha(c.creadoEl) ? `creado el ${fecha(c.creadoEl)}` : null, c.conLlamada ? 'con su llamada' : c.conFicha ? 'con ficha, sin llamada' : 'sin ficha ni llamada']
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="fd-acciones">
        <button type="button" className="fd-btn" disabled={ocupado} onClick={() => alEnviar(cual)}>
          {ocupado ? 'Enviando…' : 'Es este, enviar'}
        </button>
        <button type="button" className="fd-btn sec" disabled={ocupado} onClick={alCancelar}>
          Cambiar el correo
        </button>
      </div>
    </div>
  );
}

function Formulario({ modo, orgId }) {
  const campos = CAMPOS[modo];
  const vacio = Object.fromEntries(campos.map((c) => [c.clave, '']));
  const [valores, setValores] = useState(vacio);
  const [errores, setErrores] = useState({});
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  // Lo que el servidor preguntó: `{tipo: 'elegir', candidatos}` o `{tipo: 'ya_compro', nombre, contacto}`.
  const [pregunta, setPregunta] = useState(null);
  const [enviado, setEnviado] = useState(null);
  const [enfocar, setEnfocar] = useState(null);
  const forma = useRef(null);
  useEffect(() => {
    // Después de dibujar: mientras se envía, los campos están deshabilitados y no reciben el foco.
    if (enfocar !== null) forma.current?.querySelectorAll('input, select, textarea')[enfocar.indice]?.focus();
  }, [enfocar]);

  const cambiar = useCallback((clave, valor) => {
    setValores((v) => ({ ...v, [clave]: valor }));
    setErrores((e) => ({ ...e, [clave]: undefined }));
    // Con otro dato, lo que se había elegido ya no vale.
    setPregunta(null);
  }, []);

  const enviar = async (contacto = null, repetir = false) => {
    setAviso(null);
    setEnviado(null);
    setOcupado(true);
    const r = await pedir('/api/panel-mcp/form-cliente', { metodo: 'POST', cuerpo: { orgId, modo, respuestas: valores, ...(contacto ? { contacto } : {}), ...(repetir ? { repetir } : {}) }, espera: ESPERA_MS });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      // Lo elegido puede ser justo lo que ya no vale: se vuelve a buscar.
      setPregunta(null);
      setAviso(motivo(r));
      return;
    }
    const d = r.datos;
    if (d.estado === 'invalido') {
      setPregunta(null);
      setErrores(d.errores);
      setAviso('Revisa los datos marcados.');
      setEnfocar({ indice: campos.findIndex((c) => d.errores[c.clave]) });
    } else if (d.estado === 'elegir') setPregunta({ tipo: 'elegir', candidatos: d.candidatos });
    else if (d.estado === 'ya_compro') setPregunta({ tipo: 'ya_compro', nombre: d.nombre, contacto });
    else {
      setPregunta(null);
      setEnviado(d);
      // Si la etiqueta no quedó, lo escrito se conserva para volver a enviarlo.
      if (d.compro) setValores(vacio);
    }
  };

  return (
    <div className="card mcp-tarjeta">
      <form
        ref={forma}
        noValidate
        className="card-body aj-cuerpo"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ocupado && !pregunta) void enviar();
        }}
      >
        {/* Mientras se envía no se escribe: el envío lleva lo que había, y al terminar el formulario se vacía. */}
        <fieldset className="fc-campos" disabled={ocupado}>
          <legend className="para-lectores">{TEXTOS[modo].titulo}</legend>
          {campos.map((c) => (
            <Campo key={c.clave} c={c} valor={valores[c.clave]} error={errores[c.clave]} alCambiar={cambiar} />
          ))}
        </fieldset>
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        {enviado ? (
          <div className={`fd-aviso ${enviado.compro ? 'bien' : 'mal'}`} role={enviado.compro ? 'status' : 'alert'}>
            {/* Un solo hijo: el aviso es `flex`, y el enlace quedaría en su propia columna. */}
            {enviado.compro ? (
              <span>
                {`${enviado.nombre} ya tiene la etiqueta «compro». El Brief arranca en unos segundos${modo === 'test' ? ' y después sigue el Research' : ''}: `}
                <a href="/mcp#actividad">míralo en Actividad</a>.
                {enviado.sinCampo.length > 0 ? ` Se guardó aquí, pero esta subcuenta de GoHighLevel todavía no tiene estos campos: ${enviado.sinCampo.join(', ')}.` : ''}
                {enviado.camposFallaron ? ' GoHighLevel no aceptó los datos del pago en sus campos; quedaron guardados aquí.' : ''}
              </span>
            ) : (
              'GoHighLevel no aceptó la etiqueta «compro», así que el Brief no arrancó. Vuelve a enviarlo.'
            )}
          </div>
        ) : null}
        {pregunta?.tipo === 'elegir' ? (
          <Elegir candidatos={pregunta.candidatos} ocupado={ocupado} alEnviar={(id) => void enviar(id)} alCancelar={() => setPregunta(null)} />
        ) : pregunta?.tipo === 'ya_compro' ? (
          <div className="fc-decision" role="alert">
            <h3 className="fc-decision-titulo">{`${pregunta.nombre} ya tenía la etiqueta «compro»`}</h3>
            <p className="aj-ayuda">Si sigues, el Brief vuelve a correr y reemplaza su ficha de cliente.</p>
            <div className="fd-acciones">
              <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void enviar(pregunta.contacto, true)}>
                {ocupado ? 'Enviando…' : 'Volver a correr el Brief'}
              </button>
              <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => setPregunta(null)}>
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="fd-acciones">
            <button type="submit" className="fd-btn" disabled={ocupado}>
              {ocupado ? 'Enviando…' : 'Enviar'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

export default function FormCliente() {
  const sesion = useSesion();
  const [modo, setModo] = useState('original');
  const ajeno = Boolean(sesion?.cuentas) && esElPanelDeUnCliente(sesion.cuentas);
  useEffect(() => {
    // Un literal, y navegación completa: el proxy vuelve a mirar la sesión.
    if (ajeno) window.location.replace('/mcp');
  }, [ajeno]);
  if (!sesion || ajeno) {
    return (
      <main className="guardia">
        <div className="guardia-caja">
          <p className="guardia-sub">Abriendo tu panel…</p>
        </div>
      </main>
    );
  }
  const modos = sesion.organizacion?.esPrincipal === true ? ['original', 'test'] : ['original'];
  return (
    <div className="mcp-app">
      <BarraDelPanel sesion={sesion} actual="form-cliente" />
      <main className="mcp-main" aria-labelledby="fcTitulo">
        <div className="mcp-contenido">
          <header className={`mcp-cabecera${modos.length > 1 ? '' : ' sin-menu'}`}>
            <span className="mcp-ceja">{sesion.organizacion?.nombre}</span>
            <h1 className="mcp-titulo" id="fcTitulo">
              Form cliente
            </h1>
            <p className="mcp-bajada">Cuando un lead paga, pasa a ser cliente.</p>
            {modos.length > 1 ? (
              <div
                className="mcp-menu"
                role="tablist"
                aria-label="Tipo de formulario"
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                  e.preventDefault();
                  const otro = modo === 'original' ? 'test' : 'original';
                  setModo(otro);
                  e.currentTarget.querySelector(`#fcPestana-${otro}`)?.focus();
                }}
              >
                {modos.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    id={`fcPestana-${m}`}
                    className={m === modo ? 'mcp-menu-pestana on' : 'mcp-menu-pestana'}
                    aria-selected={m === modo}
                    aria-controls={`fcPanel-${m}`}
                    tabIndex={m === modo ? 0 : -1}
                    onClick={() => setModo(m)}
                  >
                    {TEXTOS[m].nombre}
                  </button>
                ))}
              </div>
            ) : null}
          </header>
          {modos.map((m) => (
            <div
              key={m}
              className="mcp-seccion"
              id={`fcPanel-${m}`}
              role={modos.length > 1 ? 'tabpanel' : undefined}
              aria-labelledby={modos.length > 1 ? `fcPestana-${m}` : undefined}
              hidden={m !== modo}
            >
              <section className="fc-bloque">
                <h2 className="mcp-paso-titulo">{TEXTOS[m].titulo}</h2>
                <p className="mcp-paso-ayuda">{TEXTOS[m].ayuda}</p>
                <Formulario modo={m} orgId={sesion.organizacion?.id} />
              </section>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
