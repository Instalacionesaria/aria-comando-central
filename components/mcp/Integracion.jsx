'use client';

/* La integración privada de GoHighLevel de cada cuenta (panel de ARIA MCP, F0).
 *
 * Todos ven el ESTADO: si el token está cargado, la subcuenta (location) y el aviso del CRM. Cargar o cambiar es de
 * quien tiene `credenciales.editar` —ARIA y la administración de cada agencia—; el cliente final sólo mira.
 *
 * Las escrituras van a las rutas de siempre, con sus reglas de siempre:
 *   · la cuenta por omisión (la de la empresa) usa `/api/admin/credenciales` (token y subcuenta);
 *   · un cliente usa `/api/admin/cuentas/[id]/conexion` (token y secreto del aviso) y, sólo la plataforma,
 *     `/api/admin/cuentas/[id]/vinculo` (la subcuenta). */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import AvisoDelCrm from '../ajustes/AvisoDelCrm.jsx';

const ESTADOS = {
  activa: { clase: 'ok', texto: 'Conectada' },
  ausente: { clase: 'warn', texto: 'Falta conectar' },
  vencida: { clase: 'crit', texto: 'Vencida' },
  revocada: { clase: 'crit', texto: 'Revocada' },
  ilegible: { clase: 'crit', texto: 'Hay que volver a cargarla' },
};

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No se pudo contactar al servidor. No se guardó nada.';
}

export default function Integracion({ sesion }) {
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);
  const [editando, setEditando] = useState(null);

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/integracion');
    if (r.tipo === 'datos') {
      setDatos(r.datos);
      setCausa(null);
    } else setCausa(motivo(r));
  }, []);

  useEffect(() => {
    void leer();
  }, [leer]);

  const integraciones = datos?.integraciones ?? [];

  return (
    <section className="card mcp-tarjeta" aria-labelledby="mcpIntegracion">
      <div className="card-head" id="mcpIntegracion">
        Integración privada de GoHighLevel
        {datos ? <span className="hint">{integraciones.length}</span> : null}
      </div>
      <div className="card-body aj-cuerpo">
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : null}
        {datos === null && !causa ? <p className="aj-ayuda">Cargando…</p> : null}
        {datos && !datos.puedeEditar ? (
          <p className="aj-ayuda">La integración la cargan ARIA o tu agencia. Aquí ves si está lista.</p>
        ) : null}
        {integraciones.map((i) => {
          const estado = ESTADOS[i.estado] ?? { clase: 'crit', texto: i.estado };
          return (
            <div className="mcp-cuenta" key={i.cuentaId}>
              <div className="mcp-cuenta-cabeza">
                <span className="mcp-cuenta-nombre">
                  {i.nombre}
                  {i.esPorOmision ? <span className="mcp-cuenta-ceja"> · la empresa</span> : null}
                </span>
                <span className={`chip ${estado.clase}`}>{estado.texto}</span>
              </div>
              <dl className="mcp-datos">
                <dt>Subcuenta</dt>
                <dd>{i.subcuenta ?? 'sin vincular'}</dd>
                <dt>Aviso del CRM</dt>
                <dd>{i.avisoDelCrm ? 'secreto configurado' : 'sin configurar'}</dd>
              </dl>
              {i.texto ? <p className="aj-ayuda">{i.texto}</p> : null}
              {datos.puedeEditar ? (
                editando === i.cuentaId ? (
                  <EditarIntegracion
                    cuenta={i}
                    sesion={sesion}
                    alTerminar={() => {
                      setEditando(null);
                      void leer();
                    }}
                    alGuardar={() => void leer()}
                  />
                ) : (
                  <div className="aj-fila">
                    <button type="button" className="fd-btn sec" onClick={() => setEditando(i.cuentaId)}>
                      Editar
                    </button>
                  </div>
                )
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function EditarIntegracion({ cuenta, sesion, alTerminar, alGuardar }) {
  const [token, setToken] = useState('');
  const [subcuenta, setSubcuenta] = useState(cuenta.subcuenta ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  /* La subcuenta de un cliente la vincula sólo la plataforma (`cuentas.vincular`); la de la empresa, quien carga
     sus credenciales. */
  const puedeSubcuenta = cuenta.esPorOmision || sesion?.puedeVincularClientes === true;
  const rutaDelToken = cuenta.esPorOmision ? '/api/admin/credenciales' : `/api/admin/cuentas/${cuenta.cuentaId}/conexion`;

  const guardar = useCallback(async () => {
    setOcupado(true);
    setAviso(null);
    const nuevoToken = token.trim();
    const nuevaSubcuenta = subcuenta.trim();
    const cambiaSubcuenta = puedeSubcuenta && nuevaSubcuenta !== (cuenta.subcuenta ?? '');

    if (cuenta.esPorOmision) {
      const cuerpo = {};
      if (nuevoToken) cuerpo.crmToken = nuevoToken;
      if (cambiaSubcuenta) cuerpo.crmCuentaId = nuevaSubcuenta || null;
      if (Object.keys(cuerpo).length > 0) {
        const r = await pedir(rutaDelToken, { metodo: 'PUT', cuerpo });
        if (r.tipo !== 'datos') {
          setOcupado(false);
          setAviso({ tipo: 'mal', texto: motivo(r) });
          return;
        }
      }
    } else {
      if (nuevoToken) {
        const r = await pedir(rutaDelToken, { metodo: 'PUT', cuerpo: { crmToken: nuevoToken } });
        if (r.tipo !== 'datos') {
          setOcupado(false);
          setAviso({ tipo: 'mal', texto: motivo(r) });
          return;
        }
      }
      if (cambiaSubcuenta) {
        const r = await pedir(`/api/admin/cuentas/${cuenta.cuentaId}/vinculo`, {
          metodo: 'PATCH',
          cuerpo: { orgId: sesion?.organizacion?.id, crmCuentaId: nuevaSubcuenta || null },
        });
        if (r.tipo !== 'datos') {
          setOcupado(false);
          setAviso({ tipo: 'mal', texto: motivo(r) });
          return;
        }
      }
    }
    setOcupado(false);
    setToken('');
    setAviso({ tipo: 'bien', texto: 'Guardado.' });
    alGuardar();
  }, [alGuardar, cuenta, puedeSubcuenta, rutaDelToken, sesion, subcuenta, token]);

  return (
    <div className="mcp-editar">
      <div className="aj-fila">
        <div className="fd-campo">
          <label htmlFor={`token-${cuenta.cuentaId}`}>Token de la integración privada</label>
          <input
            id={`token-${cuenta.cuentaId}`}
            type="password"
            autoComplete="off"
            placeholder={cuenta.estado === 'activa' ? 'Déjalo vacío para no cambiarlo' : 'pit-…'}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </div>
        {puedeSubcuenta ? (
          <div className="fd-campo">
            <label htmlFor={`subcuenta-${cuenta.cuentaId}`}>Subcuenta (location ID)</label>
            <input
              id={`subcuenta-${cuenta.cuentaId}`}
              type="text"
              autoComplete="off"
              value={subcuenta}
              onChange={(e) => setSubcuenta(e.target.value)}
            />
          </div>
        ) : null}
      </div>
      {aviso ? (
        <div className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
          {aviso.texto}
        </div>
      ) : null}
      <div className="fd-acciones">
        <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void guardar()}>
          {ocupado ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" className="fd-btn sec" disabled={ocupado} onClick={alTerminar}>
          Cerrar
        </button>
      </div>
      <AvisoDelCrm configurado={cuenta.avisoDelCrm} alGenerar={alGuardar} ruta={rutaDelToken} />
    </div>
  );
}
