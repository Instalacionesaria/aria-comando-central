'use client';

/* Las empresas (los clientes de nivel 2) en el panel de ARIA MCP (tanda B, 2026-12-15). Sólo ARIA: crear una, verlas,
 * cambiarles el nombre, la zona horaria o si están activas, y entrar a una para darle sus personas y su integración.
 *
 * Hasta hoy una empresa sólo se podía crear por la API: Ajustes › Empresas está apagado por `SOLO_PANEL_MCP`. Las
 * rutas son las de siempre (`POST /api/admin/organizaciones`, `PATCH /api/admin/organizaciones/[id]`) con sus reglas.
 *
 * La zona horaria es obligatoria acá a propósito: sin ella la empresa queda en UTC y su cuenta la hereda, y las citas
 * de la tarde se corren un día sin ningún error (`lib/negocio/zonas.ts`). */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { ZONAS } from '../../lib/negocio/zonas.ts';
import { entrarAlCliente } from '../../lib/panelMcp/entrar.ts';
import { ESTADO_DEL_WELCOME } from './estadoDelWelcome.js';
import Ventana from '../Ventana.jsx';
import Revision from './Revision.jsx';

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor. No se cambió nada.';
}

/** El identificador corto a partir del nombre: «Clínica Sonrisa» → `clinica-sonrisa`. */
export function slugDe(nombre) {
  return nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** Pasa la sesión a la empresa y vuelve a cargar el panel en la sección pedida; con `''`, en la inicial. */
export async function entrarA(orgId, seccion) {
  const r = await pedir('/api/auth/sesion', { metodo: 'PATCH', cuerpo: { orgId } });
  if (r.tipo !== 'datos') return motivo(r);
  window.location.hash = seccion;
  window.location.reload();
  return null;
}

export function AltaDeEmpresa({ alCrear }) {
  const [nombre, setNombre] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTocado, setSlugTocado] = useState(false);
  const [zona, setZona] = useState('America/Lima');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [creada, setCreada] = useState(null);

  // El identificador que se ENVÍA es el que se MUESTRA (en la pantalla vieja, mandar el estado vacío daba slug_invalido).
  const elSlug = slugTocado ? slug : slugDe(nombre);

  const crear = useCallback(async () => {
    setAviso(null);
    if (!nombre.trim()) {
      setAviso('Escribe el nombre de la empresa.');
      return;
    }
    setOcupado(true);
    const r = await pedir('/api/admin/organizaciones', {
      metodo: 'POST',
      cuerpo: { nombre: nombre.trim(), slug: elSlug.trim(), zonaHoraria: zona },
    });
    setOcupado(false);
    if (r.tipo !== 'datos' || r.datos?.creada === false) {
      setAviso(motivo(r));
      return;
    }
    setCreada({ id: r.datos.id, nombre: nombre.trim() });
    setNombre('');
    setSlug('');
    setSlugTocado(false);
    alCrear?.();
  }, [alCrear, elSlug, nombre, zona]);

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        <div className="aj-fila">
          <div className="fd-campo">
            <label htmlFor="empNombre">Nombre</label>
            <input id="empNombre" type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </div>
          <div className="fd-campo">
            <label htmlFor="empSlug">Identificador corto</label>
            <input
              id="empSlug"
              type="text"
              value={elSlug}
              onChange={(e) => {
                setSlugTocado(true);
                setSlug(e.target.value);
              }}
            />
          </div>
        </div>
        <div className="fd-campo">
          <label htmlFor="empZona">Zona horaria</label>
          <select id="empZona" value={zona} onChange={(e) => setZona(e.target.value)}>
            {ZONAS.map((z) => (
              <option key={z.valor} value={z.valor}>
                {z.nombre}
              </option>
            ))}
          </select>
        </div>
        <p className="aj-ayuda">El identificador va en minúsculas, con números y guiones. La zona es la de sus citas.</p>
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        {creada ? (
          <div className="fd-aviso bien" role="status">
            «{creada.nombre}» creada. Entra a ella para darle sus personas y cargar su integración de GoHighLevel.{' '}
            <button
              type="button"
              className="fd-btn sec"
              onClick={async () => {
                const error = await entrarA(creada.id, 'personas');
                if (error) setAviso(error);
              }}
            >
              Entrar a {creada.nombre}
            </button>
          </div>
        ) : null}
        <div className="fd-acciones">
          <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void crear()}>
            {ocupado ? 'Creando…' : 'Crear la empresa'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ListaDeEmpresas({ sesion, vuelta }) {
  const [empresas, setEmpresas] = useState(null);
  const [causa, setCausa] = useState(null);
  const [editando, setEditando] = useState(null);
  const [revisando, setRevisando] = useState(null);
  const [propia, setPropia] = useState(0);
  const [aviso, setAviso] = useState(null);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir('/api/admin/organizaciones');
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setEmpresas(r.datos.organizaciones ?? []);
        setCausa(null);
      } else setCausa(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, [vuelta, propia]);

  const empresa = empresas?.find((e) => e.id === editando) ?? null;
  const actual = sesion?.organizacion?.id;

  return (
    <div className="card mcp-tarjeta">
      {causa ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        </div>
      ) : empresas === null ? (
        <div className="card-body">
          <p className="aj-ayuda">Cargando…</p>
        </div>
      ) : (
        <ul className="rows mcp-filas mcp-personas">
          {empresas.map((e) => (
            <li className="row-i mcp-fila" key={e.id}>
              <span className="mcp-persona">
                <span className="rn">{e.nombre}</span>
                {/* Sólo lo que distingue a una de otra (2026-12-23): si no está conectada, nada. El identificador y la zona
                    horaria están en «Editar», y lo que le falta, en «Revisar». */}
                {e.tieneCredencialDeCrm ? <span className="mcp-empresa-conectada">GoHighLevel conectado</span> : null}
                {/* Sólo las que le compraron a ARIA por el Welcome (2026-12-26): si lo empezó, lo terminó o falta. */}
                {ESTADO_DEL_WELCOME[e.welcome] ? <span className="mcp-persona-datos">{ESTADO_DEL_WELCOME[e.welcome]}</span> : null}
                {/* Sus clientes (el nivel 3, 2026-12-23): se entra a ellos desde acá, sin pasar por la empresa. */}
                {e.activa && e.clientes?.length ? (
                  <span className="mcp-clientes-de">
                    <span className="mcp-persona-datos">{e.clientes.length === 1 ? '1 cliente:' : `${e.clientes.length} clientes:`}</span>
                    {e.clientes.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="mcp-cliente-de"
                        title={`Entrar a ${c.nombre}`}
                        onClick={async () => {
                          const error = await entrarAlCliente(c.id, e.id === actual ? null : e.id);
                          if (error) setAviso(error);
                        }}
                      >
                        <span className="para-lectores">Entrar a </span>
                        {c.nombre}
                      </button>
                    ))}
                  </span>
                ) : null}
              </span>
              <span className="mcp-persona-acciones">
                {!e.activa ? <span className="chip warn">Desactivada</span> : null}
                {e.id === actual ? (
                  <span className="chip dev">La estás mirando</span>
                ) : e.activa ? (
                  <button
                    type="button"
                    className="fd-btn sec"
                    onClick={async () => {
                      const error = await entrarA(e.id, 'personas');
                      if (error) setAviso(error);
                    }}
                  >
                    Entrar
                  </button>
                ) : null}
                {/* Si tiene todo conectado, sin entrar a ella (2026-12-23). */}
                {e.activa ? (
                  <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setRevisando(e)}>
                    Revisar
                  </button>
                ) : null}
                {sesion?.puedeEditarEmpresas ? (
                  <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setEditando(e.id)}>
                    Editar
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {aviso ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        </div>
      ) : null}
      {revisando ? (
        <Revision
          titulo={revisando.nombre}
          // La de la empresa no trae su id en la lista: la ruta la busca cuando no se le manda ninguna.
          cuentas={[{ id: 'empresa', nombre: revisando.nombre, esPorOmision: true }, ...(revisando.clientes ?? [])]}
          revisar={(cuenta) =>
            pedir(`/api/admin/organizaciones/${revisando.id}/revisar`, { metodo: 'POST', cuerpo: cuenta.esPorOmision ? {} : { cuentaId: cuenta.id } })
          }
          alCerrar={() => setRevisando(null)}
        />
      ) : null}
      {empresa ? (
        <EditarEmpresa
          empresa={empresa}
          alGuardar={() => setPropia((v) => v + 1)}
          alCerrar={() => setEditando(null)}
        />
      ) : null}
    </div>
  );
}

function EditarEmpresa({ empresa, alGuardar, alCerrar }) {
  const [nombre, setNombre] = useState(empresa.nombre);
  const [zona, setZona] = useState(empresa.zonaHoraria ?? 'UTC');
  const [activa, setActiva] = useState(empresa.activa);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  const guardar = useCallback(async () => {
    const cuerpo = {};
    if (nombre.trim() !== empresa.nombre) cuerpo.nombre = nombre.trim();
    if (zona !== empresa.zonaHoraria) cuerpo.zonaHoraria = zona;
    if (activa !== empresa.activa) cuerpo.activa = activa;
    if (Object.keys(cuerpo).length === 0) {
      alCerrar();
      return;
    }
    setOcupado(true);
    setAviso(null);
    const r = await pedir(`/api/admin/organizaciones/${empresa.id}`, { metodo: 'PATCH', cuerpo });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      setAviso(motivo(r));
      return;
    }
    alGuardar();
    alCerrar();
  }, [activa, alCerrar, alGuardar, empresa, nombre, zona]);

  return (
    <Ventana titulo={empresa.nombre} subtitulo={empresa.slug} alCerrar={alCerrar}>
      <div className="aj-cuerpo">
        <div className="fd-campo">
          <label htmlFor="edEmpNombre">Nombre</label>
          <input id="edEmpNombre" type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </div>
        <div className="fd-campo">
          <label htmlFor="edEmpZona">Zona horaria</label>
          <select id="edEmpZona" value={zona} onChange={(e) => setZona(e.target.value)}>
            {ZONAS.map((z) => (
              <option key={z.valor} value={z.valor}>
                {z.nombre}
              </option>
            ))}
          </select>
        </div>
        {empresa.esPrincipal ? null : (
          <label className="mcp-tipo">
            <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} />
            <span>
              <b>Activa</b>
              <span className="aj-ayuda">Desactivada, nadie de la empresa puede entrar y sus agentes dejan de funcionar.</span>
            </span>
          </label>
        )}
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        <div className="fd-acciones">
          <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void guardar()}>
            {ocupado ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </Ventana>
  );
}
