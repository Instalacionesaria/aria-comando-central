'use client';

/* El documento que un agente hizo PARA la cuenta que se mira (rediseño, V4 y V5, 2026-12-31): su Research, su Estrategia, su
 * embudo o sus anuncios, en pestañas. Lo ven el propio cliente, y ARIA y la empresa al entrar a su cuenta.
 *
 * SÓLO LECTURA: sin pedir cambios, reintentar ni descartar. Lo pide quien vendió, desde su cuenta. El servidor ya cortó lo
 * interno (`lib/panelMcp/pestanas.ts`), así que tampoco puede salir en el PDF.
 *
 * `estado` lo lee `usarActividad` para los cuatro; acá se pide el contenido, y otra vez cuando sale una versión nueva. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { imprimirFicha } from '../../lib/panelMcp/imprimirFicha.ts';
import { documentoDe, nombreDeLaPestana } from '../../lib/panelMcp/pestanas.ts';
import { NOMBRE_DEL_AGENTE, motivo } from './actividadComun.js';
import LoQueSeCopia from './LoQueSeCopia.jsx';
import MarcoDelDocumento from './MarcoDelDocumento.jsx';
import { usarTema } from './usarTema.js';

/** Cuándo arranca cada uno: uno detrás del otro, sin que nadie apruebe. */
const CUANDO_EMPIEZA = {
  research: 'Research empieza cuando se envía el formulario de inicio.',
  estratega: 'Estratega empieza cuando Research termina.',
  funnel_builder: 'Funnel Builder empieza cuando la estrategia está lista.',
  copywriter: 'Copywriter empieza cuando el embudo está listo.',
};

export default function DocumentoDelAgente({ agente, estado, deOtro, deQuien }) {
  const nombre = NOMBRE_DEL_AGENTE.get(agente) ?? agente;
  const [documento, setDocumento] = useState(null);
  const [causa, setCausa] = useState(null);
  const [abierta, setAbierta] = useState(null);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [noImprimio, setNoImprimio] = useState(false);
  const tema = usarTema();
  const listo = estado.estado === 'listo';

  useEffect(() => {
    if (!listo) return undefined;
    let vigente = true;
    void (async () => {
      const r = await pedir(`/api/panel-mcp/documentos?agente=${encodeURIComponent(agente)}`);
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setDocumento(r.datos);
        setCausa(null);
      } else setCausa(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, [agente, listo, estado.hechoEl]);

  const descargar = useCallback(async () => {
    setNoImprimio(false);
    setImprimiendo(true);
    try {
      await imprimirFicha(documentoDe(documento.cabeza, documento.pestanas.map((p) => p.cuerpo)), `${nombre} · ${deQuien}`);
    } catch {
      setNoImprimio(true);
    } finally {
      setImprimiendo(false);
    }
  }, [deQuien, documento, nombre]);

  if (!listo) {
    return (
      <div className="mcp-documento-espera" role="status">
        {estado.estado === 'trabajando'
          ? `${nombre} está trabajando en esto. Aparece aquí cuando esté listo.`
          : estado.estado === 'fallo'
            ? `${nombre} no pudo terminar. ${deOtro ? 'El motivo está en la cuenta de quien le vendió, en la sección de este agente.' : 'Avísale a quien te vendió para que lo vuelva a correr.'}`
            : CUANDO_EMPIEZA[agente]}
      </div>
    );
  }
  if (causa) {
    return (
      <div className="fd-aviso mal" role="alert">
        {causa}
      </div>
    );
  }
  if (documento === null) return <p className="aj-ayuda">Cargando…</p>;
  if (documento.pestanas.length === 0) {
    return <div className="mcp-documento-espera">Este documento es de una versión anterior y no se puede mostrar aquí. {deOtro ? 'Está completo en la cuenta de quien le vendió.' : 'Pídeselo a quien te vendió.'}</div>;
  }
  const pestana = documento.pestanas.find((p) => p.clave === abierta) ?? documento.pestanas[0];
  const fecha = new Date(documento.hechoEl).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <section className="mcp-documento-del-agente" aria-label={`Lo que hizo ${nombre}`}>
      <div className="mcp-documento-cabeza">
        <p>
          Hecho por {nombre} · {fecha}
        </p>
        <button type="button" className="fd-btn sec" disabled={imprimiendo} title="En la ventana que se abre, elige «Guardar como PDF» como destino." onClick={() => void descargar()}>
          {imprimiendo ? 'Preparando…' : 'Descargar PDF'}
        </button>
      </div>
      {noImprimio ? (
        <div className="fd-aviso mal" role="alert">
          El navegador no abrió la impresión. Prueba con Chrome o Edge en una computadora.
        </div>
      ) : null}
      {estado.otraVersion ? (
        <div className="fd-aviso falta" role="status">
          {estado.otraVersion === 'trabajando' ? `${nombre} está haciendo otra versión. Mientras tanto, aquí sigue la actual.` : 'La última versión que se pidió no pudo terminar. Sigue valiendo la anterior.'}
        </div>
      ) : null}
      {documento.pestanas.length > 1 ? (
        <div className="mcp-pastillas" role="group" aria-label="Partes del documento">
          {documento.pestanas.map((p) => (
            <button key={p.clave} type="button" className="mcp-pastilla" aria-pressed={p === pestana} onClick={() => setAbierta(p.clave)}>
              {nombreDeLaPestana(p, deOtro)}
            </button>
          ))}
        </div>
      ) : null}
      <LoQueSeCopia key={pestana.clave} html={pestana.cuerpo} />
      <MarcoDelDocumento titulo={`${nombre}: ${nombreDeLaPestana(pestana, deOtro)}`} html={documentoDe(documento.cabeza, [pestana.cuerpo], tema)} />
    </section>
  );
}
