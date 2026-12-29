'use client';

/* «Conexiones e integraciones» (sacado de `PanelMcp.jsx` el 2026-12-23): los 5 pasos para que los agentes de una cuenta
 * trabajen, con el avance arriba.
 *
 * Al abrir, los pasos listos quedan cerrados y se abre el primero que falta. Se decide UNA vez, cuando llegó todo: un paso
 * que queda listo mientras se trabaja en él no se cierra solo, porque se llevaría el aviso de «Guardado». Cada tarjeta lee
 * lo suyo como siempre y lo pasa con `alLeer` (`lib/panelMcp/avance.ts`). Los agentes, que se ven en Actividad, los lee acá:
 * que el cascarón esté pegado sólo se sabe por ellos. */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { administraLasSuyas, cuentasDelPanel } from '../../lib/foco.ts';
import { pedir } from '../../lib/http/cliente.ts';
import { avanceDeConexiones } from '../../lib/panelMcp/avance.ts';
import Cascarones from './Cascarones.jsx';
import Conectar from './Conectar.jsx';
import HerramientasDeLosAgentes from './HerramientasDeLosAgentes.jsx';
import Integracion from './Integracion.jsx';
import PaginaDeCaptacion from './PaginaDeCaptacion.jsx';
import Paso from './Paso.jsx';
import Revision from './Revision.jsx';

const TITULOS = {
  integracion: 'Integración privada de GoHighLevel',
  cascaron: 'Crea cada agente y pega su cascarón',
  mcp: 'Conecta el ARIA MCP en tu agente',
  herramientas: 'Fathom y Apify',
  pagina: 'Tu página y tu calendario',
};
const CLAVES = Object.keys(TITULOS);
/** La cuenta de un cliente final no le da un Welcome a nadie: no lleva calendario. */
const SOLO_LA_PAGINA = 'Tu página de captación';

/** Revisa una de las cuentas de este panel. */
const revisarLaCuenta = (cuenta) => pedir('/api/panel-mcp/requisitos', { metodo: 'POST', cuerpo: { cuentaId: cuenta.id } });

export default function PasosDeConexion({ sesion }) {
  const [leido, setLeido] = useState({});
  const [abiertos, setAbiertos] = useState(null);
  const [revisando, setRevisando] = useState(false);
  // La misma condición que la ruta (`veLaActividad`): alguien limitado a la cuenta de la empresa no la revisa.
  // ARIA la tiene en la lista de empresas, y no se repite acá.
  const enEmpresas = sesion?.puedeCambiarDeEmpresa === true && sesion?.puedeCrearEmpresas === true;
  const puedeRevisar = !enEmpresas && Boolean(sesion?.cuentas) && (!sesion.cuentas.limitado || administraLasSuyas(sesion.cuentas));

  const guardar = useCallback((clave, datos) => setLeido((antes) => ({ ...antes, [clave]: datos })), []);
  const alLeerCaptacion = useCallback((d) => guardar('captacion', d), [guardar]);
  const alLeerIntegracion = useCallback((d) => guardar('integracion', d), [guardar]);
  const alLeerConexiones = useCallback((d) => guardar('conexiones', d), [guardar]);
  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir('/api/panel-mcp/agentes');
      if (vigente && r.tipo === 'datos') guardar('agentes', r.datos.agentes ?? []);
    })();
    return () => {
      vigente = false;
    };
  }, [guardar]);

  const avance = useMemo(() => avanceDeConexiones(leido), [leido]);
  const siguiente = avance?.find((p) => p.listo === false) ?? null;
  useEffect(() => {
    // `antes ?? …`: si la persona ya abrió o cerró alguno mientras cargaba, manda lo suyo.
    if (avance) setAbiertos((antes) => antes ?? new Set(siguiente ? [siguiente.clave] : []));
  }, [avance, siguiente]);

  const alternar = useCallback((clave) => {
    setAbiertos((antes) => {
      const nuevo = new Set(antes ?? []);
      if (!nuevo.delete(clave)) nuevo.add(clave);
      return nuevo;
    });
  }, []);

  const cuentan = avance?.filter((p) => p.listo !== null) ?? [];
  const listos = cuentan.filter((p) => p.listo).length;
  const todosAbiertos = abiertos?.size === CLAVES.length;

  const conCalendario = !leido.captacion || leido.captacion.paginas.some((p) => p.conCalendario);
  const tituloDe = (clave) => (clave === 'pagina' && !conCalendario ? SOLO_LA_PAGINA : TITULOS[clave]);

  const paso = (clave, ayuda, contenido) => (
    <Paso
      numero={CLAVES.indexOf(clave) + 1}
      titulo={tituloDe(clave)}
      ayuda={ayuda}
      estado={avance?.find((p) => p.clave === clave) ?? null}
      abierto={abiertos?.has(clave) ?? false}
      alAlternar={() => alternar(clave)}
    >
      {contenido}
    </Paso>
  );

  return (
    <>
      <div className="mcp-avance">
        <div className="mcp-avance-texto" role="status">
          {avance ? (
            <>
              <strong>
                {listos} de {cuentan.length} listos
              </strong>
              <span>{siguiente ? `Sigue: ${tituloDe(siguiente.clave)}` : 'Todo conectado. Tus agentes ya pueden trabajar.'}</span>
            </>
          ) : (
            <span>Revisando qué está conectado…</span>
          )}
        </div>
        <div className="mcp-avance-acciones">
          <button type="button" className="mcp-avance-todos" onClick={() => setAbiertos(new Set(todosAbiertos ? [] : CLAVES))}>
            {todosAbiertos ? 'Cerrar todos' : 'Abrir todos'}
          </button>
          {puedeRevisar ? (
            <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setRevisando(true)}>
              Revisar
            </button>
          ) : null}
        </div>
        <div className="mcp-avance-barra" aria-hidden="true">
          {(avance ?? CLAVES).map((p, i) => (
            <i key={CLAVES[i]} className={p.listo === true ? 'listo' : p.clave && p.clave === siguiente?.clave ? 'sigue' : undefined} />
          ))}
        </div>
      </div>

      {paso(
        'integracion',
        'El token y la subcuenta de cada cuenta, y si sus agentes ya están conectados. Sin la subcuenta vinculada no se puede conectar el ARIA MCP.',
        <Integracion sesion={sesion} alLeer={alLeerIntegracion} alLeerConexiones={alLeerConexiones} />,
      )}
      {paso('cascaron', 'El texto que va en las instrucciones de cada agente de GoHighLevel. Si alguien lo cambió, vuelve a copiarlo de aquí.', <Cascarones />)}
      {paso('mcp', 'Copia la dirección y sigue los pasos dentro de GoHighLevel.', <Conectar />)}
      {paso(
        'herramientas',
        'Lo que tu empresa conecta con sus propias cuentas: Fathom graba las llamadas de venta que lee el Sales Coach, y Apify deja investigar a los agentes.',
        <HerramientasDeLosAgentes alLeer={alLeerIntegracion} />,
      )}
      {paso(
        'pagina',
        conCalendario
          ? 'Los enlaces que ve la gente: la página donde llegan tus leads y el calendario donde tus clientes agendan su llamada de inicio. Los armas en tu subcuenta de GoHighLevel y aquí guardas la dirección.'
          : 'La página pública donde llegan tus leads. La armas en tu subcuenta de GoHighLevel y aquí guardas la dirección.',
        <PaginaDeCaptacion alLeer={alLeerCaptacion} />,
      )}
      {revisando ? (
        <Revision titulo={sesion?.organizacion?.nombre} cuentas={cuentasDelPanel(sesion.cuentas)} revisar={revisarLaCuenta} alCerrar={() => setRevisando(false)} />
      ) : null}
    </>
  );
}
