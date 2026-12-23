'use client';

/* El alta de una persona desde el panel de ARIA MCP (F0): lo esencial de administración que el equipo de ARIA
 * necesita mientras las pantallas viejas están apagadas. Desde la tanda B (2026-12-15) la usa también la
 * administración de la empresa (`puedeCrearPersonas`), que sólo puede dar de alta clientes finales: el servidor sólo
 * le deja otorgar el rol usuario (`lib/autorizacion/delegacion.ts`), así que el tipo «Administración de la empresa»
 * se le esconde en vez de ofrecerle un 403.
 *
 * Va a la ruta de siempre, `POST /api/admin/usuarios`, con sus barreras de siempre (capacidad, delegación, frontera
 * del cliente final). La persona entra en la empresa que la sesión está mirando —se cambia con el selector de la
 * barra— con una contraseña temporal que se muestra UNA vez y que tiene que cambiar al entrar.
 *
 *   · la administración de la empresa (nivel 2): el rol administrador, sin recorte de pestañas;
 *   · un cliente final (nivel 3): el rol usuario, limitado a las cuentas que se marquen, con la pestaña de ARIA MCP. */

import { useCallback, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import Ventana from '../Ventana.jsx';

const TIPOS = {
  empresa: {
    nombre: 'Administración de la empresa',
    ayuda: 'Ve y administra toda la empresa: sus cuentas, su integración y sus agentes.',
    rol: 'administrador',
  },
  cliente: {
    nombre: 'Cliente final',
    ayuda: 'Ve sólo las cuentas que marques y conecta lo suyo: su GoHighLevel, su Fathom y sus agentes. En la cuenta de la empresa sólo mira. No crea personas ni cuentas.',
    rol: 'usuario',
  },
};

export default function AltaDePersona({ sesion, alCrear }) {
  const deLaPlataforma = sesion?.puedeCambiarDeEmpresa === true;
  const tipos = Object.entries(TIPOS).filter(([clave]) => deLaPlataforma || clave !== 'empresa');
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [tipo, setTipo] = useState(deLaPlataforma ? 'empresa' : 'cliente');
  const [cuentas, setCuentas] = useState(() => new Set());
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [temporal, setTemporal] = useState(null);

  const visibles = sesion?.cuentas?.visibles ?? [];
  const empresa = sesion?.organizacion;

  const alternar = useCallback((id) => {
    setCuentas((antes) => {
      const despues = new Set(antes);
      if (despues.has(id)) despues.delete(id);
      else despues.add(id);
      return despues;
    });
  }, []);

  const crear = useCallback(async () => {
    setAviso(null);
    if (!nombre.trim() || !email.trim()) {
      setAviso('Escribe el nombre y el correo.');
      return;
    }
    const elegido = TIPOS[tipo];
    const cuerpo = { nombre: nombre.trim(), email: email.trim(), orgId: empresa?.id, rol: elegido.rol };
    if (tipo === 'cliente') {
      if (cuentas.size === 0) {
        setAviso('Marca al menos una cuenta para el cliente final.');
        return;
      }
      cuerpo.cuentas = [...cuentas];
      cuerpo.secciones = ['mcp'];
    }
    setOcupado(true);
    const r = await pedir('/api/admin/usuarios', { metodo: 'POST', cuerpo });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      setAviso(r.tipo === 'rechazado' ? (r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`) : 'No llegó al servidor. No se creó nada.');
      return;
    }
    setTemporal({ email: cuerpo.email, clave: r.datos.temporal });
    setNombre('');
    setEmail('');
    setCuentas(new Set());
    alCrear?.();
  }, [alCrear, cuentas, email, empresa, nombre, tipo]);

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        <p className="aj-ayuda">
          Entra en <b>{empresa?.nombre ?? 'la empresa que estás mirando'}</b>.
        </p>
        <div className="aj-fila">
          <div className="fd-campo">
            <label htmlFor="altaNombre">Nombre</label>
            <input id="altaNombre" type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </div>
          <div className="fd-campo">
            <label htmlFor="altaEmail">Correo</label>
            <input id="altaEmail" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>
        <fieldset className="mcp-tipos">
          <legend>Qué es</legend>
          {tipos.map(([clave, t]) => (
            <label className="mcp-tipo" key={clave}>
              <input type="radio" name="altaTipo" value={clave} checked={tipo === clave} onChange={() => setTipo(clave)} />
              <span>
                <b>{t.nombre}</b>
                <span className="aj-ayuda">{t.ayuda}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {tipo === 'cliente' ? (
          <fieldset className="mcp-tipos">
            <legend>Sus cuentas</legend>
            {visibles.length === 0 ? <p className="aj-ayuda">Esta empresa no tiene cuentas.</p> : null}
            {visibles.map((c) => (
              <label className="mcp-tipo" key={c.id}>
                <input type="checkbox" checked={cuentas.has(c.id)} onChange={() => alternar(c.id)} />
                <span>{c.nombre}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        <div className="fd-acciones">
          <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void crear()}>
            {ocupado ? 'Creando…' : 'Crear'}
          </button>
        </div>
      </div>

      {temporal ? (
        <Ventana
          titulo="Contraseña temporal"
          subtitulo="Se muestra una sola vez: cópiala ahora y pásala por un canal privado."
          cerrablePorFuera={false}
          alCerrar={() => setTemporal(null)}
        >
          <div className="aj-cuerpo">
            <p className="aj-ayuda">
              Para <b>{temporal.email}</b>. La tiene que cambiar al entrar por primera vez.
            </p>
            <code className="aj-valor">{temporal.clave}</code>
            <div className="fd-acciones">
              <button type="button" className="fd-btn" onClick={() => setTemporal(null)}>
                Ya la copié
              </button>
            </div>
          </div>
        </Ventana>
      ) : null}
    </div>
  );
}
