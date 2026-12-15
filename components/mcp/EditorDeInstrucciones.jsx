'use client';

/* Las instrucciones y skills de los agentes (panel de ARIA MCP, Paso 2). Sólo para ARIA.
 *
 * Es la sección «Instrucciones y skills» del panel, en dos pasos (2026-12-11): subir el `.md` y revisar y publicar.
 * «Para quién» de la subida (el base, la empresa o una de sus cuentas) es también lo que muestra la lista del paso 2.
 *
 * Cada agente del snapshot es un cascarón que pide sus instrucciones al ARIA MCP. Acá se suben, cambian, borran y
 * restauran esos `.md`, sin tocar código ni redesplegar:
 *   · el BASE de ARIA vale para todos los clientes;
 *   · el de una EMPRESA (la que se mira, se cambia con el selector de la barra) o el de una de sus CUENTAS lo reemplaza
 *     para ellas. Al agente le llega el más específico.
 *
 * «Adaptar con IA» (Paso 3) queda fuera de la pantalla por ahora (2026-12-11): su ruta sigue en el servidor
 * (`/api/panel-mcp/aria/adaptar`) y su formulario está en la historia de git (e7cb0db). Por eso tampoco se ofrecen el
 * agente Adaptador ni la «Guía de la entrevista».
 *
 * El texto se muestra siempre como texto plano: un `.md` con HTML adentro nunca se dibuja. */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import Paso from './Paso.jsx';

const ALCANCES = { base: 'Base General', organizacion: 'Esta empresa', cuenta: 'Esta cuenta' };
const TIPOS = { instrucciones: 'Instrucciones', skill: 'Skill', guia_de_entrevista: 'Guía de la entrevista' };
/* Lo que se sube desde la pantalla mientras el adaptador está apagado: sin la guía de la entrevista. */
const TIPOS_DE_SUBIDA = ['instrucciones', 'skill'];
/* El agente de la guía de la entrevista: no se ofrece ni se lista mientras el adaptador está apagado. */
const AGENTES_OCULTOS = new Set(['adaptador']);

/** «Para quién», en un solo valor: `base`, `organizacion` o `cuenta:[id]`. */
function destinoDe(valor) {
  if (valor.startsWith('cuenta:')) return { alcance: 'cuenta', cuentaId: valor.slice('cuenta:'.length) };
  return { alcance: valor === 'organizacion' ? 'organizacion' : 'base', cuentaId: '' };
}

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
  const [destino, setDestino] = useState('base');
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);
  const [abierto, setAbierto] = useState(null);
  const [agentesAbiertos, setAgentesAbiertos] = useState(() => new Set());
  const [vuelta, setVuelta] = useState(0);

  const alternarAgente = useCallback((clave) => {
    setAgentesAbiertos((antes) => {
      const despues = new Set(antes);
      if (despues.has(clave)) despues.delete(clave);
      else despues.add(clave);
      return despues;
    });
  }, []);

  const { alcance, cuentaId } = destinoDe(destino);

  // Volver a leer la lista (después de subir, publicar, restaurar o borrar).
  const leer = useCallback(() => setVuelta((v) => v + 1), []);

  // Después de subir, el agente del documento se abre: si no, la subida «desaparece» dentro de un desplegable cerrado.
  const alSubir = useCallback(
    (clave) => {
      setAgentesAbiertos((antes) => (antes.has(clave) ? antes : new Set(antes).add(clave)));
      leer();
    },
    [leer],
  );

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
        // Una recarga fallida deja lo último bueno: la subida sigue montada. Los documentos sólo se muestran si son de
        // la cuenta elegida (`alDia`, abajo).
        setCausa(motivo(r));
      }
    })();
    return () => {
      vigente = false;
    };
  }, [cuentaId, vuelta]);

  // Los documentos que hay son de la cuenta elegida: si la última lectura falló al cambiar de cuenta, no.
  const alDia = datos !== null && (datos.cuentaId ?? '') === cuentaId;

  const agentes = useMemo(() => (datos?.agentes ?? []).filter((a) => !AGENTES_OCULTOS.has(a.clave)), [datos]);

  const porAgente = useMemo(() => {
    const mapa = new Map();
    for (const d of alDia ? datos.documentos : []) {
      if (!mapa.has(d.agente)) mapa.set(d.agente, []);
      mapa.get(d.agente).push(d);
    }
    return mapa;
  }, [alDia, datos]);

  const empresa = datos?.empresa?.nombre ?? 'la empresa';
  const cuenta = datos?.cuentas?.find((c) => c.id === cuentaId)?.nombre ?? 'la cuenta';
  const queSeVe = cuentaId ? `la Base General, lo de la empresa ${empresa} y lo de la cuenta ${cuenta}` : `la Base General y lo de la empresa ${empresa}`;

  return (
    <>
      <Paso
        numero={1}
        titulo="Sube el .md"
        ayuda="Las instrucciones de un agente o una de sus skills. La Base General vale para todos los clientes; la empresa, o una de sus cuentas, puede tener su propia versión, y al agente le llega la más específica. Para otra empresa, cámbiala en la barra de la izquierda."
      >
        {datos ? (
          <Subida datos={datos} agentes={agentes} destino={destino} alCambiarDestino={setDestino} alDia={alDia} fallo={causa !== null} alSubir={alSubir} alAvisar={alAvisar} />
        ) : (
          <p className="aj-ayuda">Cargando…</p>
        )}
      </Paso>

      <Paso
        numero={2}
        titulo="Revisa y publica"
        ayuda="Lo que tiene cada agente. Abre un agente para ver sus documentos, y un documento para ver su texto, publicar un borrador o volver a una versión anterior."
      >
        <div className="card mcp-tarjeta">
          <div className="card-body aj-cuerpo">
            {causa ? (
              <div className="fd-aviso mal" role="alert">
                {causa}{' '}
                <button type="button" className="fd-btn sec" onClick={leer}>
                  Volver a cargar
                </button>
              </div>
            ) : null}
            {datos === null && !causa ? <p className="aj-ayuda">Cargando…</p> : null}
            {datos && !alDia && !causa ? <p className="aj-ayuda">Cargando los documentos de {cuentaId ? cuenta : 'la Base General y la empresa'}…</p> : null}
            {alDia ? <p className="aj-ayuda">Se ve {queSeVe}: lo cambia «Para quién», en el paso 1.</p> : null}
            {(alDia ? agentes : []).map((a) => {
              /* Cada agente es un desplegable, cerrado al entrar (2026-12-15): con todos abiertos la lista era muy larga
                 (el Estratega solo tiene 7 documentos). Abierto se ve igual que antes. La cabecera dice cuántos tiene y
                 si alguno espera publicarse, para no tener que abrirlos todos para enterarse. */
              const docs = porAgente.get(a.clave) ?? [];
              const desplegado = agentesAbiertos.has(a.clave);
              const borradores = docs.filter((d) => d.hayBorrador).length;
              // Los borrados se listan (para recuperarlos) pero al agente no le llegan: se cuentan aparte.
              const borrados = docs.filter((d) => d.borrado).length;
              const vigentes = docs.length - borrados;
              const idDeLaLista = `mcpDocumentos-${a.clave}`;
              return (
                <div className="mcp-cuenta" key={a.clave}>
                  <button
                    type="button"
                    className="mcp-cuenta-cabeza mcp-agente-boton"
                    aria-expanded={desplegado}
                    aria-controls={idDeLaLista}
                    onClick={() => alternarAgente(a.clave)}
                  >
                    <span className="mcp-cuenta-nombre">
                      <span className="mcp-agente-flecha" aria-hidden="true">
                        ▸
                      </span>
                      {a.nombre}
                    </span>
                    <span className="mcp-agente-resumen">
                      {borradores > 0 ? <span className="chip warn">{borradores === 1 ? '1 borrador' : `${borradores} borradores`}</span> : null}
                      {borrados > 0 ? <span className="chip warn">{borrados === 1 ? '1 borrado' : `${borrados} borrados`}</span> : null}
                      <span className="hint">{vigentes === 0 ? 'sin documentos' : vigentes === 1 ? '1 documento' : `${vigentes} documentos`}</span>
                    </span>
                  </button>
                  {desplegado ? (
                    <div className="mcp-agente-documentos" id={idDeLaLista}>
                      {docs.length === 0 ? <p className="aj-ayuda">Este agente no tiene documentos aquí. Súbelos en el paso 1.</p> : null}
                      {docs.map((d) => (
                        <Documento key={d.id} doc={d} abierto={abierto === d.id} alAbrir={() => setAbierto(abierto === d.id ? null : d.id)} alCambiar={leer} />
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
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

function Subida({ datos, agentes, destino, alCambiarDestino, alDia, fallo, alSubir, alAvisar }) {
  const [agente, setAgente] = useState(agentes[0]?.clave ?? '');
  const [tipo, setTipo] = useState('instrucciones');
  const [nombre, setNombre] = useState('');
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

  const { alcance, cuentaId } = destinoDe(destino);
  const nombreFinal = tipo === 'instrucciones' ? 'instrucciones' : nombre.trim().toLowerCase();
  const nombreDelAgente = agentes.find((a) => a.clave === agente)?.nombre ?? agente;
  const nombreDeLaCuenta = datos.cuentas?.find((c) => c.id === cuentaId)?.nombre ?? 'la cuenta';
  const paraQuien = alcance === 'base' ? 'todos los clientes (Base General)' : alcance === 'organizacion' ? `todas las empresas de ${datos.empresa?.nombre ?? ''}`.trim() : nombreDeLaCuenta;

  const subir = useCallback(async () => {
    setAviso(null);
    if (!agente) {
      setAviso({ tipo: 'mal', texto: 'Elige el agente.' });
      return;
    }
    if (!archivo) {
      setAviso({ tipo: 'mal', texto: 'Elige el archivo .md.' });
      return;
    }
    if (tipo === 'skill' && !nombreFinal) {
      setAviso({ tipo: 'mal', texto: 'Escribe el nombre de la skill, como lo citan las instrucciones.' });
      return;
    }
    // La versión esperada sale de la lista: si todavía no es la de la cuenta elegida, se subiría contra otra.
    if (!alDia) {
      setAviso({
        tipo: 'mal',
        texto: fallo
          ? 'No se pudo leer la lista de documentos: pulsa «Volver a cargar» en el paso 2 y vuelve a subir.'
          : 'Todavía se está cargando la lista de «Para quién»: espera un momento y vuelve a subir.',
      });
      return;
    }
    const contenido = await archivo.text();
    // Las instrucciones tienen nombre fijo (`nombreFinal`, arriba); una skill, el que citan las instrucciones.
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
    alSubir(agente);
  }, [agente, alDia, alcance, alSubir, archivo, cuentaId, datos, fallo, nombreDelAgente, nombreFinal, nota, tipo]);

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        <div className="aj-fila">
          <div className="fd-campo">
            <label htmlFor="mcpAgente">Agente</label>
            <select id="mcpAgente" value={agente} onChange={(e) => setAgente(e.target.value)}>
              {agentes.map((a) => (
                <option key={a.clave} value={a.clave}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="fd-campo">
            <label htmlFor="mcpTipo">Qué es</label>
            <select id="mcpTipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              {TIPOS_DE_SUBIDA.map((k) => (
                <option key={k} value={k}>
                  {TIPOS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="fd-campo">
            <label htmlFor="mcpAlcance">Para quién</label>
            <select id="mcpAlcance" value={destino} onChange={(e) => alCambiarDestino(e.target.value)}>
              <option value="base">Base General (todos los clientes)</option>
              {/* La cuenta elegida ya no está en la empresa (se borró, o se cambió de empresa en otra pestaña): se dice, y
                  no se pasa sola a otro destino. Subir queda frenado hasta elegir uno. */}
              {cuentaId && !(datos.cuentas ?? []).some((c) => c.id === cuentaId) ? (
                <option value={destino} disabled>
                  La cuenta elegida ya no está
                </option>
              ) : null}
              <option value="organizacion">Todas las empresas de {datos.empresa?.nombre ?? ''}</option>
              {(datos.cuentas ?? []).length > 0 ? (
                <optgroup label={`Una cuenta de ${datos.empresa?.nombre ?? 'la empresa'}`}>
                  {datos.cuentas.map((c) => (
                    <option key={c.id} value={`cuenta:${c.id}`}>
                      {c.nombre}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </div>
        </div>
        <div className="aj-fila">
          <div className="fd-campo">
            <label htmlFor="mcpArchivo">Archivo</label>
            <input
              key={vueltaDelArchivo}
              id="mcpArchivo"
              type="file"
              accept=".md,text/markdown,text/plain"
              onChange={(e) => {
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
                  El agente vuelve a recibir el siguiente ({doc.alcance === 'base' ? 'ninguno: se queda sin instrucciones' : 'el de la empresa o la Base General'}). ¿Borrar?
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
