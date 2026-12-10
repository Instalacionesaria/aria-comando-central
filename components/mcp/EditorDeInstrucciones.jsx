'use client';

/* Las instrucciones y skills de los agentes (panel de ARIA MCP, Paso 2). Sólo para ARIA.
 *
 * Es la sección «Instrucciones y skills» del panel, en cuatro pasos (2026-12-10): para quién, subir, adaptar con IA y
 * revisar y publicar. La cuenta del paso 1 vale para los otros tres.
 *
 * Cada agente del snapshot es un cascarón que pide sus instrucciones al ARIA MCP. Acá se suben, cambian, borran y
 * restauran esos `.md`, sin tocar código ni redesplegar:
 *   · el BASE de ARIA vale para todos los clientes;
 *   · el de una EMPRESA (la que se mira, se cambia con el selector de la barra) o el de una de sus CUENTAS lo reemplaza
 *     para ellas. Al agente le llega el más específico.
 *
 * «Adaptar con IA» (Paso 3) toma el BASE, prepara las preguntas para el cliente y, con sus respuestas, reescribe sólo los
 * bloques adaptables. Queda como BORRADOR de la empresa o de la cuenta: el agente no lo recibe hasta que se publica.
 *
 * El texto se muestra siempre como texto plano: un `.md` con HTML adentro nunca se dibuja. */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import Paso from './Paso.jsx';

const ALCANCES = { base: 'Base de ARIA', organizacion: 'Esta empresa', cuenta: 'Esta cuenta' };
/* La ruta del adaptador declara `maxDuration = 300`: el navegador tiene que esperar al menos eso. */
const ESPERA_DEL_ADAPTADOR = 300_000;
const TIPOS = { instrucciones: 'Instrucciones', skill: 'Skill', guia_de_entrevista: 'Guía de la entrevista' };

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó la respuesta del servidor: puede que se haya guardado igual. Vuelve a cargar y revisa antes de repetirlo.';
}

function fecha(valor) {
  if (!valor) return '—';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function EditorDeInstrucciones({ alAvisar }) {
  const [cuentaId, setCuentaId] = useState('');
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);
  const [abierto, setAbierto] = useState(null);
  const [vuelta, setVuelta] = useState(0);
  // Mientras el adaptador prepara o genera, la cuenta de arriba no se cambia: lo que vuelva es de la cuenta del clic.
  const [adaptando, setAdaptando] = useState(false);

  // Volver a leer la lista (después de subir, generar, publicar, restaurar o borrar).
  const leer = useCallback(() => setVuelta((v) => v + 1), []);

  useEffect(() => {
    // Si se cambia de cuenta antes de que llegue la respuesta, la vieja se descarta: no pinta los documentos de otra.
    let vigente = true;
    void (async () => {
      const r = await pedir(`/api/panel-mcp/aria/documentos${cuentaId ? `?cuentaId=${cuentaId}` : ''}`);
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setDatos(r.datos);
        setCausa(null);
      } else {
        // Una recarga fallida deja lo último bueno: el selector de cuentas, la subida y lo que se está adaptando siguen
        // montados. Los documentos sólo se muestran si son de la cuenta elegida (`alDia`, abajo).
        setCausa(motivo(r));
      }
    })();
    return () => {
      vigente = false;
    };
  }, [cuentaId, vuelta]);

  // Los documentos que hay son de la cuenta elegida: si la última lectura falló al cambiar de cuenta, no.
  const alDia = datos !== null && (datos.cuentaId ?? '') === cuentaId;

  const porAgente = useMemo(() => {
    const mapa = new Map();
    for (const d of alDia ? datos.documentos : []) {
      if (!mapa.has(d.agente)) mapa.set(d.agente, []);
      mapa.get(d.agente).push(d);
    }
    return mapa;
  }, [alDia, datos]);

  const empresa = datos?.empresa?.nombre ?? 'la empresa';

  return (
    <>
      <Paso
        numero={1}
        titulo="Elige para quién"
        ayuda="El base de ARIA vale para todos los clientes. Una empresa, o una de sus cuentas, puede tener su propia versión: al agente le llega la más específica."
      >
        <div className="card mcp-tarjeta">
          <div className="card-body aj-cuerpo">
            <dl className="mcp-datos">
              <dt>Empresa</dt>
              <dd>{datos ? empresa : '…'}</dd>
            </dl>
            <p className="aj-ayuda">Para trabajar con otra empresa, cámbiala en la barra de la izquierda.</p>
            <div className="fd-campo">
              <label htmlFor="mcpCuenta">Cuenta (opcional)</label>
              <select id="mcpCuenta" value={cuentaId} disabled={adaptando} onChange={(e) => setCuentaId(e.target.value)}>
                <option value="">Ninguna: el base y la empresa</option>
                {(datos?.cuentas ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
            {causa ? (
              <div className="fd-aviso mal" role="alert">
                {causa}{' '}
                <button type="button" className="fd-btn sec" onClick={leer}>
                  Volver a cargar
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </Paso>

      <Paso numero={2} titulo="Sube el .md" ayuda="Las instrucciones de un agente, una de sus skills o la guía de la entrevista. El agente lo recibe en su próxima corrida.">
        {datos ? <Subida datos={datos} alDia={alDia} cuentaId={cuentaId} alSubir={leer} alAvisar={alAvisar} /> : <p className="aj-ayuda">Cargando…</p>}
      </Paso>

      <Paso
        numero={3}
        titulo="Adapta para un cliente con IA"
        opcional
        ayuda="Toma el base y reescribe sólo sus bloques adaptables con lo que responde el cliente. Queda como borrador hasta que lo publicas en el paso 4."
      >
        {datos ? <Adaptar datos={datos} cuentaId={cuentaId} alGenerar={leer} alTrabajar={setAdaptando} alAvisar={alAvisar} /> : <p className="aj-ayuda">Cargando…</p>}
      </Paso>

      <Paso
        numero={4}
        titulo="Revisa y publica"
        ayuda="Lo que tiene cada agente. Abre un documento para ver su texto, publicar un borrador o volver a una versión anterior."
      >
        <div className="card mcp-tarjeta">
          <div className="card-body aj-cuerpo">
            {datos === null ? <p className="aj-ayuda">Cargando…</p> : null}
            {datos && !alDia && !causa ? <p className="aj-ayuda">Cargando los documentos de esta cuenta…</p> : null}
            {(alDia ? datos.agentes : []).map((a) => (
              <div className="mcp-cuenta" key={a.clave}>
                <div className="mcp-cuenta-cabeza">
                  <span className="mcp-cuenta-nombre">{a.nombre}</span>
                  <span className="hint">{(porAgente.get(a.clave) ?? []).length || 'sin documentos'}</span>
                </div>
                {(porAgente.get(a.clave) ?? []).map((d) => (
                  <Documento key={d.id} doc={d} abierto={abierto === d.id} alAbrir={() => setAbierto(abierto === d.id ? null : d.id)} alCambiar={leer} />
                ))}
              </div>
            ))}
          </div>
        </div>
      </Paso>
    </>
  );
}

/** El nombre de una skill a partir del archivo: `Ficha-de-Cliente ARIA.md` → `ficha-de-cliente-aria`. */
export function nombreDelArchivo(archivo) {
  return archivo
    .replace(/\.(md|markdown|txt)$/i, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+$/, '')
    .slice(0, 80);
}

function Subida({ datos, alDia, cuentaId, alSubir, alAvisar }) {
  const [agente, setAgente] = useState(datos.agentes[0]?.clave ?? '');
  const [tipo, setTipo] = useState('instrucciones');
  const [nombre, setNombre] = useState('');
  const [alcance, setAlcance] = useState('base');
  const [archivo, setArchivo] = useState(null);
  const [nota, setNota] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  // El panel repite el aviso fuera de la sección si llega mientras está en otra pestaña (la sección sigue montada).
  useEffect(() => {
    if (aviso) alAvisar?.(aviso);
  }, [alAvisar, aviso]);
  const [vueltaDelArchivo, setVueltaDelArchivo] = useState(0);
  // El nombre de una skill sale del archivo mientras nadie lo escriba a mano.
  const [nombreAMano, setNombreAMano] = useState(false);

  useEffect(() => {
    if (tipo === 'skill' && archivo && !nombreAMano) setNombre(nombreDelArchivo(archivo.name));
  }, [archivo, nombreAMano, tipo]);

  /* Si se quita la cuenta del paso 1, «Para quién» se queda en «cuenta» A PROPÓSITO: `subir` lo frena con un aviso.
     Pasarlo solo a otro destino mandaría el archivo a la empresa o al base de todos sin que nadie lo eligiera. */

  const nombreFinal = tipo === 'instrucciones' ? 'instrucciones' : tipo === 'guia_de_entrevista' ? 'guia' : nombre.trim().toLowerCase();
  const nombreDelAgente = datos.agentes.find((a) => a.clave === agente)?.nombre ?? agente;
  const nombreDeLaCuenta = datos.cuentas?.find((c) => c.id === cuentaId)?.nombre ?? 'la cuenta';
  const paraQuien = alcance === 'base' ? 'todos los clientes (base de ARIA)' : alcance === 'organizacion' ? (datos.empresa?.nombre ?? 'la empresa') : nombreDeLaCuenta;

  const subir = useCallback(async () => {
    setAviso(null);
    if (!archivo) {
      setAviso({ tipo: 'mal', texto: 'Elige el archivo .md.' });
      return;
    }
    if (alcance === 'cuenta' && !cuentaId) {
      setAviso({ tipo: 'mal', texto: 'Elige la cuenta en el paso 1 para subirle su versión.' });
      return;
    }
    if (tipo === 'skill' && !nombreFinal) {
      setAviso({ tipo: 'mal', texto: 'Escribe el nombre de la skill, como lo citan las instrucciones.' });
      return;
    }
    // La versión esperada sale de la lista: si no es la de la cuenta elegida, se subiría contra otra.
    if (!alDia) {
      setAviso({ tipo: 'mal', texto: 'La lista no es de la cuenta elegida: vuelve a cargarla antes de subir.' });
      return;
    }
    const contenido = await archivo.text();
    // Las instrucciones y la guía tienen nombre fijo (`nombreFinal`, arriba); una skill, el que citan las instrucciones.
    // La versión vigente del MISMO documento (mismo agente, tipo, nombre y alcance), para no pisar otra subida.
    const mismo = (datos.documentos ?? []).find(
      (d) => d.agente === agente && d.tipo === tipo && d.nombre === nombreFinal && d.alcance === alcance && (alcance !== 'cuenta' || d.cuentaId === cuentaId),
    );
    setOcupado(true);
    const r = await pedir('/api/panel-mcp/aria/documentos', {
      metodo: 'POST',
      cuerpo: {
        agente,
        tipo,
        nombre: nombreFinal,
        alcance,
        // La empresa que muestra esta pestaña: si en otra se cambió, el servidor no escribe en la nueva.
        orgId: datos.empresa?.id,
        cuentaId: alcance === 'cuenta' ? cuentaId : undefined,
        contenido,
        versionEsperada: mismo?.ultima ?? null,
        nota: nota || undefined,
      },
    });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      setAviso({ tipo: 'mal', texto: motivo(r) });
      return;
    }
    setAviso({ tipo: 'bien', texto: `Subido: ${nombreDelAgente} · ${TIPOS[tipo]}${tipo === 'skill' ? ` ${nombreFinal}` : ''}, versión ${r.datos.version}. El agente la recibe en su próxima corrida.` });
    setArchivo(null);
    setVueltaDelArchivo((v) => v + 1);
    setNota('');
    setNombre('');
    setNombreAMano(false);
    alSubir();
  }, [agente, alDia, alcance, alSubir, archivo, cuentaId, datos, nombreDelAgente, nombreFinal, nota, tipo]);

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        <div className="aj-fila">
          <div className="fd-campo">
            <label htmlFor="mcpAgente">Agente</label>
            <select id="mcpAgente" value={agente} onChange={(e) => setAgente(e.target.value)}>
              {datos.agentes.map((a) => (
                <option key={a.clave} value={a.clave}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="fd-campo">
            <label htmlFor="mcpTipo">Qué es</label>
            <select id="mcpTipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              {Object.entries(TIPOS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="fd-campo">
            <label htmlFor="mcpAlcance">Para quién</label>
            <select id="mcpAlcance" value={alcance} onChange={(e) => setAlcance(e.target.value)}>
              <option value="base">Base de ARIA (todos)</option>
              <option value="organizacion">{datos.empresa?.nombre ?? 'Esta empresa'}</option>
              <option value="cuenta" disabled={!cuentaId}>
                {cuentaId ? nombreDeLaCuenta : 'Una cuenta (elígela en el paso 1)'}
              </option>
            </select>
          </div>
        </div>
        <div className="aj-fila">
          <div className="fd-campo">
            <label htmlFor="mcpArchivo">Archivo</label>
            <input key={vueltaDelArchivo} id="mcpArchivo" type="file" accept=".md,text/markdown,text/plain" onChange={(e) => {
                const elegido = e.target.files?.[0] ?? null;
                setArchivo(elegido);
                // Un archivo nuevo vuelve a proponer su nombre.
                if (elegido) setNombreAMano(false);
              }}
            />
          </div>
          {tipo === 'skill' ? (
            <div className="fd-campo">
              <label htmlFor="mcpNombre">Nombre de la skill (como lo citan las instrucciones)</label>
              <input
                id="mcpNombre"
                value={nombre}
                placeholder="sale del nombre del archivo"
                onChange={(e) => {
                  setNombre(e.target.value);
                  // Vaciarlo también es escribirlo a mano: no se vuelve a llenar solo.
                  setNombreAMano(true);
                }}
              />
            </div>
          ) : null}
          <div className="fd-campo">
            <label htmlFor="mcpNota">Nota (opcional)</label>
            <input id="mcpNota" value={nota} maxLength={500} placeholder="Qué cambió" onChange={(e) => setNota(e.target.value)} />
          </div>
        </div>
        {archivo ? (
          <p className="aj-ayuda mcp-resumen">
            Se guarda como <b>{nombreDelAgente}</b> · <b>{TIPOS[tipo]}</b>
            {tipo === 'skill' ? (
              <>
                {' '}
                <b>{nombreFinal || '(falta el nombre)'}</b>
              </>
            ) : null}{' '}
            · para <b>{paraQuien}</b>.
          </p>
        ) : null}
        {aviso ? (
          <div className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
            {aviso.texto}
          </div>
        ) : null}
        <div className="fd-acciones">
          <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void subir()}>
            {ocupado ? 'Subiendo…' : 'Subir'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Documento({ doc, abierto, alAbrir, alCambiar }) {
  const [versiones, setVersiones] = useState(null);
  const [texto, setTexto] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    // Una respuesta vieja (de antes de publicar o restaurar) no pisa la nueva.
    let vigente = true;
    void (async () => {
      const r = await pedir(`/api/panel-mcp/aria/documentos/${doc.id}`);
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setVersiones(r.datos.versiones);
        setAviso(null);
      } else setAviso(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, [abierto, doc.id, doc.version, doc.ultima, doc.borrado]);

  /** Una acción que escribe: una a la vez, y sin el aviso de la anterior. */
  const accion = useCallback(
    async (camino, metodo) => {
      setAviso(null);
      setOcupado(true);
      const r = await pedir(camino, { metodo });
      setOcupado(false);
      setConfirmando(false);
      if (r.tipo !== 'datos') setAviso(motivo(r));
      else alCambiar();
    },
    [alCambiar],
  );

  const ver = useCallback(async (versionId) => {
    const r = await pedir(`/api/panel-mcp/aria/versiones/${versionId}`);
    if (r.tipo === 'datos') setTexto({ numero: r.datos.numero, contenido: r.datos.contenido, partes: r.datos.partes, nombre: r.datos.nombre });
    else setAviso(motivo(r));
  }, []);

  const restaurarVersion = (versionId) => accion(`/api/panel-mcp/aria/versiones/${versionId}`, 'POST');
  const publicar = (versionId) => accion(`/api/panel-mcp/aria/versiones/${versionId}`, 'PATCH');
  const borrar = () => accion(`/api/panel-mcp/aria/documentos/${doc.id}`, 'DELETE');

  const descargar = useCallback(() => {
    if (!texto) return;
    const url = URL.createObjectURL(new Blob([texto.contenido], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.agente}-${doc.nombre}-v${texto.numero}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [doc.agente, doc.nombre, texto]);

  return (
    <div className="mcp-documento">
      <div className="mcp-cuenta-cabeza">
        <button type="button" className="mcp-documento-titulo" aria-expanded={abierto} onClick={alAbrir}>
          {TIPOS[doc.tipo] ?? doc.tipo}
          {doc.tipo !== 'instrucciones' ? ` · ${doc.nombre}` : ''}
        </button>
        <span className={`chip ${doc.borrado ? 'warn' : doc.alcance === 'base' ? 'dev' : 'ok'}`}>
          {doc.borrado ? 'borrado' : ALCANCES[doc.alcance]}
        </span>
        {doc.hayBorrador ? <span className="chip warn">borrador sin publicar</span> : null}
      </div>
      <dl className="mcp-datos">
        <dt>Versión</dt>
        <dd>{doc.version ?? '—'}</dd>
        <dt>Tamaño</dt>
        <dd>{doc.bytes ? `${Math.round(doc.bytes / 102.4) / 10} KB · ${doc.partes} parte(s)` : '—'}</dd>
        <dt>Actualizado</dt>
        <dd>{fecha(doc.actualizadoEl)}</dd>
      </dl>
      {aviso ? (
        <div className="fd-aviso mal" role="alert">
          {aviso}
        </div>
      ) : null}
      {abierto ? (
        <div className="mcp-editar">
          {versiones === null ? <p className="aj-ayuda">Cargando la historia…</p> : null}
          <ul className="mcp-versiones">
            {(versiones ?? []).map((v) => (
              <li key={v.id}>
                <span>
                  v{v.numero} · {fecha(v.creada_el)} · {v.autor ?? '—'} · {v.origen}
                  {v.estado === 'borrador' ? ' · borrador' : ''}
                  {v.nota ? ` · ${v.nota}` : ''}
                </span>
                <span className="aj-fila">
                  <button type="button" className="fd-btn sec" onClick={() => void ver(v.id)}>
                    Ver
                  </button>
                  {v.estado === 'borrador' && v.numero === doc.ultima ? (
                    <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void publicar(v.id)}>
                      Publicar
                    </button>
                  ) : null}
                  {/* Restaurar crea una versión publicada nueva con este texto; sobre un documento borrado, lo recupera. */}
                  {v.numero !== doc.version || doc.borrado ? (
                    <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => void restaurarVersion(v.id)}>
                      {doc.borrado && v.numero === doc.version ? 'Recuperar' : 'Restaurar'}
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          {texto ? (
            <>
              <p className="aj-ayuda">
                Versión {texto.numero}: el agente la recibe en {texto.partes.length} parte(s).
              </p>
              <pre className="mcp-texto">{texto.contenido}</pre>
              <div className="aj-fila">
                <button type="button" className="fd-btn sec" onClick={descargar}>
                  Descargar
                </button>
              </div>
            </>
          ) : null}
          <div className="aj-fila">
            {confirmando ? (
              <>
                <span className="aj-ayuda">
                  El agente vuelve a recibir el siguiente ({doc.alcance === 'base' ? 'ninguno: se queda sin instrucciones' : 'el de la empresa o el base'}). ¿Borrar?
                </span>
                <button type="button" className="fd-btn sec aj-peligro" disabled={ocupado} onClick={() => void borrar()}>
                  Sí, borrar
                </button>
                <button type="button" className="fd-btn sec" onClick={() => setConfirmando(false)}>
                  Cancelar
                </button>
              </>
            ) : doc.borrado ? null : (
              <button type="button" className="fd-btn sec aj-peligro" onClick={() => setConfirmando(true)}>
                Borrar
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Adaptar({ datos, cuentaId, alGenerar, alTrabajar, alAvisar }) {
  const [agente, setAgente] = useState(datos.agentes.find((a) => a.clave !== 'adaptador')?.clave ?? '');
  const [tipo, setTipo] = useState('instrucciones');
  const [nombre, setNombre] = useState('');
  const [alcance, setAlcance] = useState('organizacion');
  const [preparado, setPreparado] = useState(null);
  const [respuestas, setRespuestas] = useState({});
  const [ocupado, setOcupado] = useState(null);
  const [aviso, setAviso] = useState(null);
  // El panel repite el aviso fuera de la sección si llega mientras está en otra pestaña (la sección sigue montada).
  useEffect(() => {
    if (aviso) alAvisar?.(aviso);
  }, [alAvisar, aviso]);

  // El padre desactiva el selector de cuenta mientras haya un pedido en vuelo.
  useEffect(() => {
    alTrabajar(ocupado !== null);
    return () => alTrabajar(false);
  }, [alTrabajar, ocupado]);

  // Lo preparado para UNA cuenta deja de valer si se mira otra; lo de la empresa sigue. Sin cuenta, no hay «esta cuenta».
  useEffect(() => {
    setPreparado((p) => (p?.pedido.alcance === 'cuenta' && p.pedido.cuentaId !== cuentaId ? null : p));
    if (!cuentaId) setAlcance((a) => (a === 'cuenta' ? 'organizacion' : a));
  }, [cuentaId]);

  const pedido = useCallback(
    () => ({
      agente,
      tipo,
      nombre: tipo === 'instrucciones' ? 'instrucciones' : nombre.trim().toLowerCase(),
      alcance,
      orgId: datos.empresa?.id,
      cuentaId: alcance === 'cuenta' ? cuentaId : undefined,
    }),
    [agente, alcance, cuentaId, datos.empresa?.id, nombre, tipo],
  );

  const preguntar = useCallback(async () => {
    setAviso(null);
    if (alcance === 'cuenta' && !cuentaId) {
      setAviso({ tipo: 'mal', texto: 'Elige la cuenta en el paso 1 para adaptarle su versión.' });
      return;
    }
    setOcupado('preguntas');
    const r = await pedir('/api/panel-mcp/aria/adaptar', { metodo: 'POST', cuerpo: { paso: 'preguntas', ...pedido() }, espera: ESPERA_DEL_ADAPTADOR });
    setOcupado(null);
    if (r.tipo !== 'datos') {
      setAviso({ tipo: 'mal', texto: motivo(r) });
      return;
    }
    // Lo preparado lleva el destino con que se preparó: generar va a ESE destino, no al que esté elegido después.
    setPreparado({ ...r.datos, pedido: pedido() });
    setRespuestas({});
  }, [alcance, cuentaId, pedido]);

  const generar = useCallback(async () => {
    setAviso(null);
    setOcupado('generar');
    if (!preparado) return;
    const r = await pedir('/api/panel-mcp/aria/adaptar', {
      metodo: 'POST',
      cuerpo: {
        paso: 'generar',
        ...preparado.pedido,
        baseVersionId: preparado.base.versionId,
        deducido: preparado.deducido,
        // Cada respuesta con su pregunta: la generación es otra llamada al modelo, que no vio las preguntas.
        respuestas: preparado.preguntas.map((p) => ({ id: p.id, bloque: p.bloque, pregunta: p.pregunta, respuesta: respuestas[p.id] ?? '' })),
      },
      espera: ESPERA_DEL_ADAPTADOR,
    });
    setOcupado(null);
    if (r.tipo !== 'datos') {
      setAviso({ tipo: 'mal', texto: motivo(r) });
      return;
    }
    setAviso({ tipo: 'bien', texto: `Borrador v${r.datos.version} listo. Ábrelo en el paso 4, revísalo y publícalo: hasta entonces el agente no lo recibe.` });
    setPreparado(null);
    alGenerar();
  }, [alGenerar, preparado, respuestas]);

  /** Cambiar el destino descarta las preguntas: eran para otro documento. */
  const cambiarDestino = (fijar) => (e) => {
    fijar(e.target.value);
    setPreparado(null);
  };

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        <p className="aj-ayuda">
          Primero prepara las preguntas para la llamada con el cliente. Con sus respuestas, genera el borrador.
        </p>
        <div className="aj-fila">
          <div className="fd-campo">
            <label htmlFor="mcpAdAgente">Agente</label>
            <select id="mcpAdAgente" value={agente} disabled={ocupado !== null} onChange={cambiarDestino(setAgente)}>
              {datos.agentes
                .filter((a) => a.clave !== 'adaptador')
                .map((a) => (
                  <option key={a.clave} value={a.clave}>
                    {a.nombre}
                  </option>
                ))}
            </select>
          </div>
          <div className="fd-campo">
            <label htmlFor="mcpAdTipo">Qué</label>
            <select id="mcpAdTipo" value={tipo} disabled={ocupado !== null} onChange={cambiarDestino(setTipo)}>
              <option value="instrucciones">Instrucciones</option>
              <option value="skill">Skill</option>
            </select>
          </div>
          {tipo === 'skill' ? (
            <div className="fd-campo">
              <label htmlFor="mcpAdNombre">Nombre de la skill</label>
              <input id="mcpAdNombre" value={nombre} disabled={ocupado !== null} onChange={cambiarDestino(setNombre)} />
            </div>
          ) : null}
          <div className="fd-campo">
            <label htmlFor="mcpAdAlcance">Para quién</label>
            <select id="mcpAdAlcance" value={alcance} disabled={ocupado !== null} onChange={cambiarDestino(setAlcance)}>
              <option value="organizacion">{datos.empresa?.nombre ?? 'Esta empresa'}</option>
              <option value="cuenta" disabled={!cuentaId}>
                {cuentaId ? (datos.cuentas?.find((c) => c.id === cuentaId)?.nombre ?? 'La cuenta del paso 1') : 'Una cuenta (elígela en el paso 1)'}
              </option>
            </select>
          </div>
        </div>
        {preparado ? (
          <div className="mcp-adaptar">
            <p className="aj-ayuda">
              Para {preparado.pedido.agente} · {preparado.pedido.tipo === 'skill' ? `skill ${preparado.pedido.nombre}` : 'instrucciones'} ·{' '}
              {preparado.pedido.alcance === 'cuenta' ? 'la cuenta elegida' : (datos.empresa?.nombre ?? 'la empresa')} · base v{preparado.base.numero} · bloques:{' '}
              {preparado.bloques.join(', ')}
              {preparado.conGhl ? ' · leyó los campos de su GoHighLevel' : ' · sin GoHighLevel conectado'}
              {preparado.conGuia ? '' : ' · SIN la guía de la entrevista (súbela como Guía de la entrevista del agente Adaptador)'}
            </p>
            {preparado.deducido.length > 0 ? (
              <>
                <p className="aj-ayuda">Lo que ya dedujo (corrígelo en las respuestas si está mal):</p>
                <ul className="mcp-preguntas">
                  {preparado.deducido.map((d, i) => (
                    <li key={i}>
                      <b>{d.dato}</b>: {d.valor} <span className="aj-ayuda">({d.fuente})</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {preparado.preguntas.length === 0 ? <p className="aj-ayuda">No le falta nada: puedes generar.</p> : null}
            {preparado.preguntas.map((p) => (
              <div className="fd-campo" key={p.id}>
                <label htmlFor={`mcpAd-${p.id}`}>{p.pregunta}</label>
                <span className="aj-ayuda">{p.por_que}</span>
                <textarea
                  id={`mcpAd-${p.id}`}
                  rows={2}
                  maxLength={4000}
                  value={respuestas[p.id] ?? ''}
                  onChange={(e) => setRespuestas({ ...respuestas, [p.id]: e.target.value })}
                />
              </div>
            ))}
          </div>
        ) : null}
        {aviso ? (
          <div className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
            {aviso.texto}
          </div>
        ) : null}
        <div className="fd-acciones">
          <button type="button" className={`fd-btn${preparado ? ' sec' : ''}`} disabled={ocupado !== null} onClick={() => void preguntar()}>
            {ocupado === 'preguntas' ? 'Preparando…' : preparado ? 'Volver a preparar' : 'Preparar preguntas'}
          </button>
          {preparado ? (
            <button type="button" className="fd-btn" disabled={ocupado !== null} onClick={() => void generar()}>
              {ocupado === 'generar' ? 'Generando… (puede tardar un par de minutos)' : 'Generar borrador'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
