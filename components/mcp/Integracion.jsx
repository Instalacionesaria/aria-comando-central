'use client';

/* La integración privada de GoHighLevel de cada cuenta (panel de ARIA MCP, F0).
 *
 * Todos ven el ESTADO: si el token está cargado, la subcuenta (location) y el aviso del CRM. Cargar o cambiar es de
 * quien tiene `credenciales.editar` —ARIA y la administración de cada agencia— y, en su cuenta, del cliente final
 * (2026-12-23). Lo dice el servidor (`puedeEditar`).
 *
 * Las escrituras van a las rutas de siempre, con sus reglas de siempre:
 *   · la cuenta por omisión (la de la empresa) usa `/api/admin/credenciales` (token y subcuenta);
 *   · un cliente usa `PUT /api/panel-mcp/integracion` (token y subcuenta, que se comprueba con el token) y, para el
 *     secreto del aviso, `/api/admin/cuentas/[id]/conexion`: es opcional y no se le ofrece al cliente final. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import AvisoDelCrm from '../ajustes/AvisoDelCrm.jsx';
import Ventana from '../Ventana.jsx';
import { ConexionDeLaCuenta, usarConexiones } from './Conexiones.jsx';
import { esElPanelDeUnCliente } from '../../lib/foco.ts';
import { ZONAS } from '../../lib/negocio/zonas.ts';

const ESTADOS = {
  activa: { clase: 'ok', texto: 'Conectada' },
  ausente: { clase: 'warn', texto: 'Falta conectar' },
  vencida: { clase: 'crit', texto: 'Vencida' },
  revocada: { clase: 'crit', texto: 'Revocada' },
  ilegible: { clase: 'crit', texto: 'Hay que volver a cargarla' },
};

const CLASE_DE_LA_PRUEBA = { ok: 'bien', rechazado: 'mal', falta: 'falta', sin_respuesta: 'falta', probando: 'falta' };

function BotonProbar({ cuentaId, prueba, alProbar }) {
  return (
    <button type="button" className="fd-btn sec" disabled={prueba?.resultado === 'probando'} onClick={() => void alProbar(cuentaId)}>
      {prueba?.resultado === 'probando' ? 'Probando…' : 'Probar con GoHighLevel'}
    </button>
  );
}

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó la respuesta del servidor. Recarga la página para ver si se guardó.';
}

export default function Integracion({ sesion, alLeer, alLeerConexiones }) {
  // La conexión del ARIA MCP de cada cuenta va con ella (2026-12-23).
  const { conexiones, causa: causaDeLasConexiones, leer: leerConexiones } = usarConexiones(alLeerConexiones);
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);
  const [editando, setEditando] = useState(null);
  const [agregando, setAgregando] = useState(false);

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/integracion');
    if (r.tipo === 'datos') {
      setDatos(r.datos);
      setCausa(null);
      alLeer?.(r.datos);
    } else setCausa(motivo(r));
  }, [alLeer]);

  useEffect(() => {
    void leer();
  }, [leer]);

  /* «Conectada» sólo dice que hay un token guardado. Probar le pregunta a GoHighLevel si ese token abre esa subcuenta
     (tanda C, 2026-12-16): se corre sola después de guardar, y con el botón. */
  const [pruebas, setPruebas] = useState({});
  const probar = useCallback(async (cuentaId) => {
    setPruebas((p) => ({ ...p, [cuentaId]: { resultado: 'probando', texto: 'Probando con GoHighLevel…' } }));
    const r = await pedir('/api/panel-mcp/integracion/probar', { metodo: 'POST', cuerpo: { cuentaId } });
    setPruebas((p) => ({
      ...p,
      [cuentaId]: r.tipo === 'datos' ? r.datos : { resultado: 'sin_respuesta', texto: motivo(r) },
    }));
  }, []);

  const integraciones = datos?.integraciones ?? [];

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : null}
        {causaDeLasConexiones ? (
          <div className="fd-aviso mal" role="alert">
            {`No se pudo leer la conexión del ARIA MCP: ${causaDeLasConexiones}`}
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
                {/* El aviso de contactos (el workflow «ghl → supabase» del snapshot) entra con la cabecera compartida y
                    se rutea por la subcuenta: no necesita el secreto. El secreto es sólo para los demás avisos. */}
                <dt>Aviso de contactos</dt>
                <dd>{i.subcuenta ? 'con la cabecera compartida' : 'falta vincular la subcuenta'}</dd>
                <dt>Avisos al instante</dt>
                <dd>{i.avisoDelCrm ? 'secreto configurado' : 'opcional · sin configurar'}</dd>
              </dl>
              {i.texto ? <p className="aj-ayuda">{i.texto}</p> : null}
              {pruebas[i.cuentaId] ? (
                <div
                  className={`fd-aviso ${CLASE_DE_LA_PRUEBA[pruebas[i.cuentaId].resultado] ?? 'falta'}`}
                  role={pruebas[i.cuentaId].resultado === 'rechazado' ? 'alert' : 'status'}
                >
                  {pruebas[i.cuentaId].texto}
                </div>
              ) : null}
              {i.puedeEditar ? (
                editando === i.cuentaId ? (
                  <EditarIntegracion
                    cuenta={i}
                    sesion={sesion}
                    alTerminar={() => {
                      setEditando(null);
                      void leer();
                    }}
                    alGuardar={() => {
                      void leer();
                      void probar(i.cuentaId);
                    }}
                  />
                ) : (
                  <div className="aj-fila">
                    <button type="button" className="fd-btn sec" onClick={() => setEditando(i.cuentaId)}>
                      Editar
                    </button>
                    <BotonProbar cuentaId={i.cuentaId} prueba={pruebas[i.cuentaId]} alProbar={probar} />
                  </div>
                )
              ) : (
                <div className="aj-fila">
                  <BotonProbar cuentaId={i.cuentaId} prueba={pruebas[i.cuentaId]} alProbar={probar} />
                </div>
              )}
              <ConexionDeLaCuenta
                cuenta={i.nombre}
                conexiones={conexiones ? conexiones.filter((c) => c.cuentaId === i.cuentaId) : null}
                alDesconectar={() => void leerConexiones()}
              />
            </div>
          );
        })}
        {datos && sesion?.puedeCrearClientes === true && !esElPanelDeUnCliente(sesion.cuentas) ? (
          <div className="aj-fila">
            <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setAgregando(true)}>
              Agregar cuenta
            </button>
          </div>
        ) : null}
      </div>
      {agregando ? <AgregarCuenta sesion={sesion} alCerrar={() => setAgregando(false)} /> : null}
    </div>
  );
}

/* Una cuenta nueva: la subcuenta de GoHighLevel de un cliente de la agencia (tanda B, 2026-12-15). Va a la ruta de
   siempre, `POST /api/admin/cuentas`. Después de crearla se recarga el panel: la lista de cuentas de la sesión (la del
   alta de personas y la de /conectar) sale de la sesión, y sin recargar no la incluiría. Su subcuenta (location) se
   vincula después con «Editar», junto con su token. */
function AgregarCuenta({ sesion, alCerrar }) {
  const [nombre, setNombre] = useState('');
  const [zona, setZona] = useState(sesion?.organizacion?.zonaHoraria && sesion.organizacion.zonaHoraria !== 'UTC' ? sesion.organizacion.zonaHoraria : 'America/Lima');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  const crear = useCallback(async () => {
    setAviso(null);
    if (!nombre.trim()) {
      setAviso('Escribe el nombre de la cuenta.');
      return;
    }
    setOcupado(true);
    const r = await pedir('/api/admin/cuentas', { metodo: 'POST', cuerpo: { nombre: nombre.trim(), zonaHoraria: zona } });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      setAviso(motivo(r));
      return;
    }
    window.location.reload();
  }, [nombre, zona]);

  return (
    <Ventana titulo="Agregar cuenta" subtitulo={`La subcuenta de GoHighLevel de un cliente de ${sesion?.organizacion?.nombre ?? 'la empresa'}.`} alCerrar={alCerrar}>
      <div className="aj-cuerpo">
        <div className="fd-campo">
          <label htmlFor="cuentaNombre">Nombre</label>
          <input id="cuentaNombre" type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </div>
        <div className="fd-campo">
          <label htmlFor="cuentaZona">Zona horaria</label>
          <select id="cuentaZona" value={zona} onChange={(e) => setZona(e.target.value)}>
            {ZONAS.map((z) => (
              <option key={z.valor} value={z.valor}>
                {z.nombre}
              </option>
            ))}
          </select>
        </div>
        <p className="aj-ayuda">
          Después, con «Editar», cárgale su token y su subcuenta.
        </p>
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        <div className="fd-acciones">
          <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void crear()}>
            {ocupado ? 'Creando…' : 'Crear la cuenta'}
          </button>
        </div>
      </div>
    </Ventana>
  );
}

/** Guardar la subcuenta de un cliente le pregunta a GoHighLevel si el token la abre: tarda más que lo de siempre. */
const ESPERA_DE_LA_PRUEBA_MS = 65_000;

function EditarIntegracion({ cuenta, sesion, alTerminar, alGuardar }) {
  const [token, setToken] = useState('');
  const [subcuenta, setSubcuenta] = useState(cuenta.subcuenta ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  /* El secreto del aviso (opcional) se genera en la ruta de las credenciales de la cuenta. */
  const rutaDelAviso = cuenta.esPorOmision ? '/api/admin/credenciales' : `/api/admin/cuentas/${cuenta.cuentaId}/conexion`;

  const guardar = useCallback(async () => {
    setOcupado(true);
    setAviso(null);
    const nuevoToken = token.trim();
    const nuevaSubcuenta = subcuenta.trim();
    const cambiaSubcuenta = nuevaSubcuenta !== (cuenta.subcuenta ?? '');

    const cuerpo = {};
    if (nuevoToken) cuerpo.crmToken = nuevoToken;
    if (cambiaSubcuenta) cuerpo.crmCuentaId = nuevaSubcuenta || null;
    if (Object.keys(cuerpo).length > 0) {
      const r = cuenta.esPorOmision
        ? await pedir('/api/admin/credenciales', { metodo: 'PUT', cuerpo })
        : await pedir('/api/panel-mcp/integracion', { metodo: 'PUT', cuerpo: { cuentaId: cuenta.cuentaId, ...cuerpo }, espera: ESPERA_DE_LA_PRUEBA_MS });
      if (r.tipo !== 'datos') {
        setOcupado(false);
        setAviso({ tipo: 'mal', texto: motivo(r) });
        return;
      }
    }
    setOcupado(false);
    setToken('');
    setAviso({ tipo: 'bien', texto: 'Guardado.' });
    alGuardar();
  }, [alGuardar, cuenta, subcuenta, token]);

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
      {sesion?.cuentas?.limitado ? null : <AvisoDelCrm configurado={cuenta.avisoDelCrm} alGenerar={alGuardar} ruta={rutaDelAviso} />}
    </div>
  );
}
