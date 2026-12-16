'use client';

/* Las personas de la empresa que se está mirando (panel de ARIA MCP, tanda B, 2026-12-15).
 *
 * Una fila por persona —nombre, correo, qué es y si está activa— y un solo botón, «Gestionar», que abre una ventana con
 * lo que se puede hacer: restablecer la contraseña (la temporal se muestra UNA vez), desactivar o reactivar, y las
 * cuentas de un cliente final. Mismo criterio que la pantalla vieja de Usuarios: una ventana por persona y no cinco
 * botones por fila.
 *
 * Las rutas son las de siempre, que operan sobre la empresa ACTIVA de la sesión (`orgEfectiva`) y hacen cumplir sus
 * reglas en el servidor (sobre uno mismo no, el administrador fundador no se desactiva, la última persona que
 * administra no se desactiva). La pantalla sólo ofrece lo que la sesión puede (`puedeEditarPersonas`,
 * `puedeDesactivarPersonas`) y, si el servidor igual rechaza, muestra su razón. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import Ventana from '../Ventana.jsx';

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor. No se cambió nada.';
}

/** Qué es la persona, en palabras del panel. */
function queEs(p) {
  if (p.limitadoACuentas) return 'Cliente final';
  if (p.roles.includes('superadministrador')) return 'ARIA';
  if (p.roles.includes('administrador')) return 'Administración de la empresa';
  return 'Persona del equipo';
}

export default function Personas({ sesion, vuelta }) {
  const [personas, setPersonas] = useState(null);
  const [causa, setCausa] = useState(null);
  const [gestionando, setGestionando] = useState(null);
  const [propia, setPropia] = useState(0);

  const empresaId = sesion?.organizacion?.id;
  const leer = useCallback(() => setPropia((v) => v + 1), []);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir('/api/usuarios');
      if (!vigente) return;
      if (r.tipo === 'datos') {
        // La plataforma recibe las personas de todas las empresas: el panel muestra sólo las de la que está mirando.
        setPersonas((r.datos.usuarios ?? []).filter((p) => p.organizacion?.id === empresaId));
        setCausa(null);
      } else setCausa(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, [empresaId, vuelta, propia]);

  const cuentasPorId = new Map((sesion?.cuentas?.visibles ?? []).map((c) => [c.id, c.nombre]));
  const persona = personas?.find((p) => p.id === gestionando) ?? null;

  return (
    <div className="card mcp-tarjeta">
      {causa ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        </div>
      ) : personas === null ? (
        <div className="card-body">
          <p className="aj-ayuda">Cargando…</p>
        </div>
      ) : personas.length === 0 ? (
        <div className="card-body">
          <p className="aj-ayuda">Esta empresa todavía no tiene personas. Créalas en el paso 1.</p>
        </div>
      ) : (
        <ul className="rows mcp-filas mcp-personas">
          {personas.map((p) => (
            <li className="row-i mcp-fila" key={p.id}>
              <span className="mcp-persona">
                <span className="rn">{p.nombre}</span>
                <span className="mcp-persona-datos">
                  {p.email ?? 'sin correo'} · {queEs(p)}
                  {p.limitadoACuentas && p.cuentas.length > 0 ? ` · ${p.cuentas.map((c) => cuentasPorId.get(c) ?? 'otra cuenta').join(', ')}` : ''}
                </span>
              </span>
              <span className="mcp-persona-acciones">
                <span className={`chip ${p.activo ? 'ok' : 'warn'}`}>{p.activo ? 'Activa' : 'Desactivada'}</span>
                <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setGestionando(p.id)}>
                  Gestionar
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {persona ? (
        <Gestionar
          persona={persona}
          sesion={sesion}
          alCambiar={leer}
          alCerrar={() => setGestionando(null)}
        />
      ) : null}
    </div>
  );
}

function Gestionar({ persona, sesion, alCambiar, alCerrar }) {
  const [aviso, setAviso] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [temporal, setTemporal] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [cuentas, setCuentas] = useState(() => new Set(persona.cuentas));

  const esUnoMismo = persona.id === sesion?.usuarioId;
  const visibles = sesion?.cuentas?.visibles ?? [];
  const puedeEditar = sesion?.puedeEditarPersonas === true;
  const puedeDesactivar = sesion?.puedeDesactivarPersonas === true && !esUnoMismo && !persona.es_admin_principal;

  const accion = useCallback(
    async (camino, opciones) => {
      setAviso(null);
      setOcupado(true);
      const r = await pedir(camino, opciones);
      setOcupado(false);
      setConfirmando(false);
      if (r.tipo !== 'datos') {
        setAviso({ tipo: 'mal', texto: motivo(r) });
        return null;
      }
      alCambiar();
      return r.datos;
    },
    [alCambiar],
  );

  const restablecer = async () => {
    const d = await accion(`/api/admin/usuarios/${persona.id}/restablecer-password`, { metodo: 'POST' });
    if (d?.temporal) setTemporal(d.temporal);
  };
  const cambiarEstado = async () => {
    const d = await accion(`/api/admin/usuarios/${persona.id}/${persona.activo ? 'desactivar' : 'activar'}`, { metodo: 'POST' });
    if (d) setAviso({ tipo: 'bien', texto: persona.activo ? 'Desactivada: ya no puede entrar.' : 'Activada: ya puede entrar.' });
  };
  const guardarCuentas = async () => {
    if (cuentas.size === 0) {
      setAviso({ tipo: 'mal', texto: 'Un cliente final necesita al menos una cuenta.' });
      return;
    }
    const d = await accion(`/api/admin/usuarios/${persona.id}/cuentas`, { metodo: 'PUT', cuerpo: { cuentas: [...cuentas] } });
    if (d) setAviso({ tipo: 'bien', texto: 'Cuentas guardadas.' });
  };

  if (temporal) {
    return (
      <Ventana
        titulo="Contraseña temporal"
        subtitulo="Se muestra una sola vez: cópiala ahora y pásala por un canal privado."
        cerrablePorFuera={false}
        alCerrar={alCerrar}
      >
        <div className="aj-cuerpo">
          <p className="aj-ayuda">
            Para <b>{persona.email ?? persona.nombre}</b>. La tiene que cambiar al entrar.
          </p>
          <code className="aj-valor">{temporal}</code>
          <div className="fd-acciones">
            <button type="button" className="fd-btn" onClick={alCerrar}>
              Ya la copié
            </button>
          </div>
        </div>
      </Ventana>
    );
  }

  return (
    <Ventana titulo={persona.nombre} subtitulo={`${persona.email ?? 'sin correo'} · ${queEs(persona)}`} alCerrar={alCerrar}>
      <div className="aj-cuerpo">
        {esUnoMismo ? <p className="aj-ayuda">Eres tú: tu contraseña la cambias desde el menú de tu usuario, abajo a la izquierda.</p> : null}

        {puedeEditar && !esUnoMismo ? (
          <section className="mcp-gestion">
            <h3 className="mcp-gestion-titulo">Contraseña</h3>
            <p className="aj-ayuda">Le da una contraseña temporal nueva y cierra sus sesiones abiertas.</p>
            <div className="fd-acciones">
              <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => void restablecer()}>
                Restablecer la contraseña
              </button>
            </div>
          </section>
        ) : null}

        {puedeEditar && persona.limitadoACuentas ? (
          <section className="mcp-gestion">
            <h3 className="mcp-gestion-titulo">Sus cuentas</h3>
            <fieldset className="mcp-tipos">
              <legend className="para-lectores">Cuentas que ve</legend>
              {visibles.map((c) => (
                <label className="mcp-tipo" key={c.id}>
                  <input
                    type="checkbox"
                    checked={cuentas.has(c.id)}
                    onChange={() =>
                      setCuentas((antes) => {
                        const despues = new Set(antes);
                        if (despues.has(c.id)) despues.delete(c.id);
                        else despues.add(c.id);
                        return despues;
                      })
                    }
                  />
                  <span>{c.nombre}</span>
                </label>
              ))}
            </fieldset>
            <div className="fd-acciones">
              <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => void guardarCuentas()}>
                Guardar las cuentas
              </button>
            </div>
          </section>
        ) : null}

        {puedeDesactivar ? (
          <section className="mcp-gestion">
            <h3 className="mcp-gestion-titulo">{persona.activo ? 'Desactivar' : 'Activar'}</h3>
            <p className="aj-ayuda">
              {persona.activo
                ? 'Deja de poder entrar, y las conexiones del ARIA MCP que aprobó dejan de funcionar. Se puede deshacer.'
                : 'Vuelve a poder entrar con su contraseña.'}
            </p>
            <div className="fd-acciones">
              {persona.activo && !confirmando ? (
                <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => setConfirmando(true)}>
                  Desactivar
                </button>
              ) : (
                <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void cambiarEstado()}>
                  {persona.activo ? 'Sí, desactivar' : 'Activar'}
                </button>
              )}
            </div>
          </section>
        ) : null}

        {!esUnoMismo && persona.es_admin_principal ? (
          <p className="aj-ayuda">Es quien fundó la empresa: no se puede desactivar.</p>
        ) : null}

        {aviso ? (
          <div className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
            {aviso.texto}
          </div>
        ) : null}
      </div>
    </Ventana>
  );
}
