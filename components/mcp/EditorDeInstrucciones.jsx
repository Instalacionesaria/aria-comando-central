'use client';

/* Las instrucciones y skills de los agentes (panel de ARIA MCP, Paso 2). Sólo para ARIA.
 *
 * Cada agente del snapshot es un cascarón que pide sus instrucciones al ARIA MCP. Acá se suben, cambian, borran y
 * restauran esos `.md`, sin tocar código ni redesplegar:
 *   · el BASE de ARIA vale para todos los clientes;
 *   · el de una EMPRESA (la que se mira, se cambia con el selector de la barra) o el de una de sus CUENTAS lo reemplaza
 *     para ellas. Al agente le llega el más específico.
 *
 * El texto se muestra siempre como texto plano: un `.md` con HTML adentro nunca se dibuja. */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';

const ALCANCES = { base: 'Base de ARIA', organizacion: 'Esta empresa', cuenta: 'Esta cuenta' };
const TIPOS = { instrucciones: 'Instrucciones', skill: 'Skill', guia_de_entrevista: 'Guía de la entrevista' };

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor. No se guardó nada.';
}

function fecha(valor) {
  if (!valor) return '—';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function EditorDeInstrucciones() {
  const [cuentaId, setCuentaId] = useState('');
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);
  const [abierto, setAbierto] = useState(null);

  const leer = useCallback(async () => {
    const r = await pedir(`/api/panel-mcp/aria/documentos${cuentaId ? `?cuentaId=${cuentaId}` : ''}`);
    if (r.tipo === 'datos') {
      setDatos(r.datos);
      setCausa(null);
    } else setCausa(motivo(r));
  }, [cuentaId]);

  useEffect(() => {
    void leer();
  }, [leer]);

  const porAgente = useMemo(() => {
    const mapa = new Map();
    for (const d of datos?.documentos ?? []) {
      if (!mapa.has(d.agente)) mapa.set(d.agente, []);
      mapa.get(d.agente).push(d);
    }
    return mapa;
  }, [datos]);

  return (
    <section className="card mcp-tarjeta" aria-labelledby="mcpInstrucciones">
      <div className="card-head" id="mcpInstrucciones">
        Instrucciones y skills de los agentes
        <span className="hint">sólo ARIA</span>
      </div>
      <div className="card-body aj-cuerpo">
        <p className="aj-ayuda">
          Lo que recibe cada agente al pedir sus instrucciones. El base vale para todos; el de{' '}
          <b>{datos?.empresa?.nombre ?? 'la empresa'}</b> o el de una de sus cuentas lo reemplaza para ellos. Cambia de
          empresa con el selector de la barra.
        </p>
        <div className="fd-campo">
          <label htmlFor="mcpCuenta">Cuenta que miras</label>
          <select id="mcpCuenta" value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
            <option value="">Sólo el base y la empresa</option>
            {(datos?.cuentas ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : null}
        {datos ? <Subida datos={datos} cuentaId={cuentaId} alSubir={leer} /> : <p className="aj-ayuda">Cargando…</p>}
        {(datos?.agentes ?? []).map((a) => (
          <div className="mcp-cuenta" key={a.clave}>
            <div className="mcp-cuenta-cabeza">
              <span className="mcp-cuenta-nombre">{a.nombre}</span>
              <span className="mcp-cuenta-ceja">{a.clave}</span>
            </div>
            {(porAgente.get(a.clave) ?? []).length === 0 ? <p className="aj-ayuda">Sin documentos todavía.</p> : null}
            {(porAgente.get(a.clave) ?? []).map((d) => (
              <Documento key={d.id} doc={d} abierto={abierto === d.id} alAbrir={() => setAbierto(abierto === d.id ? null : d.id)} alCambiar={leer} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function Subida({ datos, cuentaId, alSubir }) {
  const [agente, setAgente] = useState(datos.agentes[0]?.clave ?? '');
  const [tipo, setTipo] = useState('instrucciones');
  const [nombre, setNombre] = useState('');
  const [alcance, setAlcance] = useState('base');
  const [archivo, setArchivo] = useState(null);
  const [nota, setNota] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  const subir = useCallback(async () => {
    setAviso(null);
    if (!archivo) {
      setAviso({ tipo: 'mal', texto: 'Elige el archivo .md.' });
      return;
    }
    if (alcance === 'cuenta' && !cuentaId) {
      setAviso({ tipo: 'mal', texto: 'Elige arriba la cuenta para subirle su versión.' });
      return;
    }
    const contenido = await archivo.text();
    const nombreFinal = tipo === 'instrucciones' ? 'instrucciones' : nombre.trim().toLowerCase();
    // La versión vigente del MISMO documento (mismo agente, tipo, nombre y alcance), para no pisar otra subida.
    const mismo = (datos.documentos ?? []).find(
      (d) => d.agente === agente && d.tipo === tipo && d.nombre === nombreFinal && d.alcance === alcance && (alcance !== 'cuenta' || d.cuentaId === cuentaId),
    );
    setOcupado(true);
    const r = await pedir('/api/panel-mcp/aria/documentos', {
      metodo: 'POST',
      cuerpo: { agente, tipo, nombre: nombreFinal, alcance, cuentaId: alcance === 'cuenta' ? cuentaId : undefined, contenido, versionEsperada: mismo?.version ?? null, nota: nota || undefined },
    });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      setAviso({ tipo: 'mal', texto: motivo(r) });
      return;
    }
    setAviso({ tipo: 'bien', texto: `Subido: versión ${r.datos.version}. El agente la recibe en su próxima corrida.` });
    setArchivo(null);
    setNota('');
    alSubir();
  }, [agente, alcance, alSubir, archivo, cuentaId, datos, nombre, nota, tipo]);

  return (
    <fieldset className="mcp-tipos">
      <legend>Subir un .md</legend>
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
        {tipo !== 'instrucciones' ? (
          <div className="fd-campo">
            <label htmlFor="mcpNombre">Nombre (como lo citan las instrucciones)</label>
            <input id="mcpNombre" value={nombre} placeholder="ficha-del-lead" onChange={(e) => setNombre(e.target.value)} />
          </div>
        ) : null}
        <div className="fd-campo">
          <label htmlFor="mcpAlcance">Para quién</label>
          <select id="mcpAlcance" value={alcance} onChange={(e) => setAlcance(e.target.value)}>
            <option value="base">Base de ARIA (todos)</option>
            <option value="organizacion">{datos.empresa?.nombre ?? 'Esta empresa'}</option>
            <option value="cuenta" disabled={!cuentaId}>
              La cuenta elegida arriba
            </option>
          </select>
        </div>
      </div>
      <div className="aj-fila">
        <div className="fd-campo">
          <label htmlFor="mcpArchivo">Archivo</label>
          <input id="mcpArchivo" type="file" accept=".md,text/markdown,text/plain" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
        </div>
        <div className="fd-campo">
          <label htmlFor="mcpNota">Nota (opcional)</label>
          <input id="mcpNota" value={nota} maxLength={500} placeholder="Qué cambió" onChange={(e) => setNota(e.target.value)} />
        </div>
      </div>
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
    </fieldset>
  );
}

function Documento({ doc, abierto, alAbrir, alCambiar }) {
  const [versiones, setVersiones] = useState(null);
  const [texto, setTexto] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    void (async () => {
      const r = await pedir(`/api/panel-mcp/aria/documentos/${doc.id}`);
      if (r.tipo === 'datos') setVersiones(r.datos.versiones);
      else setAviso(motivo(r));
    })();
  }, [abierto, doc.id, doc.version]);

  const ver = useCallback(async (versionId) => {
    const r = await pedir(`/api/panel-mcp/aria/versiones/${versionId}`);
    if (r.tipo === 'datos') setTexto({ numero: r.datos.numero, contenido: r.datos.contenido, partes: r.datos.partes, nombre: r.datos.nombre });
    else setAviso(motivo(r));
  }, []);

  const restaurarVersion = useCallback(
    async (versionId) => {
      const r = await pedir(`/api/panel-mcp/aria/versiones/${versionId}`, { metodo: 'POST' });
      if (r.tipo !== 'datos') setAviso(motivo(r));
      else alCambiar();
    },
    [alCambiar],
  );

  const borrar = useCallback(async () => {
    const r = await pedir(`/api/panel-mcp/aria/documentos/${doc.id}`, { metodo: 'DELETE' });
    setConfirmando(false);
    if (r.tipo !== 'datos') setAviso(motivo(r));
    else alCambiar();
  }, [alCambiar, doc.id]);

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
                  {v.numero !== doc.version ? (
                    <button type="button" className="fd-btn sec" onClick={() => void restaurarVersion(v.id)}>
                      Restaurar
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
                <button type="button" className="fd-btn sec aj-peligro" onClick={() => void borrar()}>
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
