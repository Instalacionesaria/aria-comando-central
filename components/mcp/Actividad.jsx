'use client';

/* La actividad de los agentes (panel de ARIA MCP, tanda E del nivel 2, 2026-12-16). La ven ARIA, la administración de la
 * empresa y, desde el 2026-12-23, el cliente final la de su cuenta (`lib/panelMcp/alcance.ts`).
 *
 *   · `Corridas`: las últimas corridas de los agentes, con su estado y por qué fallaron, y «Ver ficha», que abre el HTML
 *     que guardó la corrida en una ventana. El HTML va en un `iframe` aislado (`sandbox` sin `allow-same-origin`): es
 *     contenido que escribió un agente, y no puede tocar la sesión del panel.
 *   · La ficha de cliente 2 (2026-12-26, pedido del usuario): una estación más del recorrido, entre el Brief y el Research,
 *     marcada como «Automática» porque no la escribe un agente sino la plataforma cuando el comprador envía su Welcome.
 *     Debajo salen los Welcome enviados (tanda F4; tanda G), que hasta entonces iban en una sección «Onboardings» aparte:
 *     «Ver ficha», «Reintentar» (GHL) y «Reabrir» (vuelve a editable, sin volver a disparar el Research). */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { cuentasDelPanel } from '../../lib/foco.ts';
import { usarReloj } from '../../lib/reloj.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';
import { imprimirFicha } from '../../lib/panelMcp/imprimirFicha.ts';
import { conPedidos } from '../../lib/panelMcp/embudo.ts';
import { FICHA_2, estacionInicial, estacionesDelRecorrido } from '../../lib/panelMcp/recorrido.ts';
import Pedidos, { PedidosSinTerminar } from './Pedidos.jsx';
import Ventana from '../Ventana.jsx';

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor.';
}

function fecha(valor) {
  if (!valor) return '—';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

// Sin el «MCP ·» ni el apellido que llevan en GoHighLevel: «Brief», «Estratega».
const NOMBRE_DEL_AGENTE = new Map(AGENTES_DEL_CASCARON.map((a) => [a.clave, a.nombreEnGhl.replace(/^MCP · /, '').replace(/ (Agent|ARIA)$/, '')]));

/** Qué hace cada uno, en una línea: lo entiende quien no conoce los nombres. */
const QUE_HACE = {
  sales_assistant: 'Prepara la llamada',
  sales_coach: 'Lee la llamada de venta',
  brief: 'Escribe la ficha de cliente 1',
  research: 'Investiga su mercado',
  estratega: 'Arma la estrategia',
  funnel_builder: 'Deja listo el embudo',
  copywriter: 'Escribe el guion y los anuncios',
};

/** Si el agente está conectado y responde (`GET /api/panel-mcp/agentes`). El rojo es SÓLO para uno desconectado, en el texto y
 *  en el punto de la línea (pedido del usuario, 2026-12-28): una corrida que falló no apaga al agente, y se ve en su lista. */
const SITUACION = {
  activo: { clase: 'ok', texto: 'Activo' },
  con_errores: { clase: 'warn', texto: 'Con errores' },
  sin_actividad: { clase: 'dev', texto: 'Conectado' },
  falta_conectar: { clase: 'crit', texto: 'Desconectado' },
};

/** Cuántos onboardings trae la API como mucho (`TOPE_DE_ONBOARDINGS`, `lib/panelMcp/actividad.ts`): desde ahí, «50+». */
const TOPE_DE_LA_LISTA = 50;

/** Cada cuánto se relee la lista mientras hay un pedido en curso. */
const CADA_CUANTO_SE_RELEE_MS = 45_000;

const MILES = new Intl.NumberFormat('es-PE');

const ESTADOS = {
  lista: { clase: 'ok', texto: 'Lista' },
  abierta: { clase: 'dev', texto: 'Corriendo' },
  fallida: { clase: 'crit', texto: 'Falló' },
  cancelada: { clase: 'warn', texto: 'Cancelada' },
};

/** `visible`: si su pestaña es la abierta (queda montada aunque no se vea). `conFicha2`: si acá hay compradores que llenan el Welcome (ARIA y las empresas; en el panel de un cliente, no). */
export function Corridas({ sesion, conFicha2 = false, visible = true }) {
  const [corridas, setCorridas] = useState(null);
  const [totales, setTotales] = useState(() => new Map());
  const [pedidos, setPedidos] = useState([]);
  const [onboardings, setOnboardings] = useState(null);
  const [deN8n, setDeN8n] = useState([]);
  const [causaDeLosOnboardings, setCausaDeLosOnboardings] = useState(null);
  const [causa, setCausa] = useState(null);
  const [viendo, setViendo] = useState(null);
  const [elegida, setElegida] = useState(null);
  const [situaciones, setSituaciones] = useState(() => new Map());
  const nombreDeLaCuenta = new Map((sesion?.cuentas?.visibles ?? []).map((c) => [c.id, c.nombre]));
  // Las del panel: la de un comprador no cuenta, porque sus corridas están en su propio panel.
  const variasCuentas = sesion?.cuentas ? cuentasDelPanel(sesion.cuentas).length > 1 : false;
  const grupos = estacionesDelRecorrido(corridas ?? [], conFicha2);
  const abierto = elegida ?? estacionInicial(corridas ?? [], conFicha2 ? (onboardings ?? []) : []);
  const delElegido = grupos.find((g) => g.agente === abierto) ?? grupos[0];

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/corridas');
    if (r.tipo === 'datos') {
      setCorridas(r.datos.corridas ?? []);
      setTotales(new Map((r.datos.totales ?? []).map((t) => [t.agente, t])));
      setPedidos(r.datos.pedidos ?? []);
      setCausa(null);
    } else setCausa(motivo(r));
  }, []);

  // Al entrar y cada vez que se vuelve a la pestaña.
  useEffect(() => {
    if (visible) void leer();
  }, [leer, visible]);

  // Mientras trabaja un agente al que se le puede pedir algo, la lista se relee sola: lo que entrega sale sin recargar.
  const trabajando = pedidos.length > 0 || (corridas ?? []).some((c) => c.estado === 'abierta' && conPedidos(c.agente));
  usarReloj(visible && trabajando ? 'actividad-de-los-agentes' : null, leer, CADA_CUANTO_SE_RELEE_MS);

  const leerOnboardings = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/onboardings');
    if (r.tipo === 'datos') {
      setOnboardings(r.datos.onboardings ?? []);
      setDeN8n(r.datos.deN8n ?? []);
      setCausaDeLosOnboardings(null);
    } else setCausaDeLosOnboardings(motivo(r));
  }, []);

  useEffect(() => {
    if (conFicha2) void leerOnboardings();
  }, [conFicha2, leerOnboardings]);

  // Si no llega, el recorrido se ve igual, sin esa línea. Se relee al volver a la pestaña: el rojo sale de acá, y la
  // conexión se corta o se arma desde Conexiones.
  useEffect(() => {
    if (!visible) return undefined;
    let vigente = true;
    void (async () => {
      const r = await pedir('/api/panel-mcp/agentes');
      if (vigente && r.tipo === 'datos') setSituaciones(new Map((r.datos.agentes ?? []).map((a) => [a.clave, a.estado])));
    })();
    return () => {
      vigente = false;
    };
  }, [visible]);

  return (
    <div className="card mcp-tarjeta">
      {/* Si una de las dos listas no llega, la otra se sigue usando. */}
      {causa ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        </div>
      ) : null}
      {(corridas === null && !causa) || (conFicha2 && onboardings === null && !causaDeLosOnboardings) ? (
        // Las dos listas juntas: si la segunda llegara después, la estación abierta saltaría sola.
        <div className="card-body">
          <p className="aj-ayuda">Cargando…</p>
        </div>
      ) : (
        /* Los agentes en el orden en que trabajan (2026-12-23; antes, un desplegable por cada uno): cómo está, qué hace y
           cuántas corridas tuvo; debajo, las del que se elige. Al abrir, el que corrió último. */
        <>
          <ol className="mcp-recorrido">
            {grupos.map((g) => {
              if (g.agente === FICHA_2) {
                return (
                  <EstacionDeLaFicha2
                    key={FICHA_2}
                    cuantas={onboardings === null ? null : onboardings.length + deN8n.length}
                    hayMas={(onboardings ?? []).length >= TOPE_DE_LA_LISTA}
                    elegido={abierto === FICHA_2}
                    alElegir={() => setElegida(FICHA_2)}
                  />
                );
              }
              const cuenta = totales.get(g.agente) ?? { total: g.corridas.length, fallidas: 0 };
              const elegido = g.agente === abierto;
              const situacion = SITUACION[situaciones.get(g.agente)] ?? null;
              return (
                <li key={g.agente} className={situacion ? `con-${situacion.clase}` : undefined}>
                  <button
                    type="button"
                    className={elegido ? 'mcp-estacion on' : 'mcp-estacion'}
                    aria-expanded={elegido}
                    aria-controls="mcpCorridasDelAgente"
                    onClick={() => setElegida(g.agente)}
                  >
                    <span className="mcp-estacion-nombre">{NOMBRE_DEL_AGENTE.get(g.agente) ?? g.agente}</span>
                    {situacion ? <span className={`mcp-situacion ${situacion.clase}`}>{situacion.texto}</span> : null}
                    <span className="mcp-estacion-que">{QUE_HACE[g.agente] ?? 'Agente retirado'}</span>
                    <span className="mcp-estacion-pie">
                      {corridas === null ? 'No se pudo leer' : cuenta.total === 1 ? '1 corrida' : `${MILES.format(cuenta.total)} corridas`}
                      {cuenta.fallidas > 0 ? (cuenta.fallidas === 1 ? ' · 1 falló' : ` · ${MILES.format(cuenta.fallidas)} fallaron`) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="mcp-corridas" id="mcpCorridasDelAgente">
            <h3 className="mcp-corridas-titulo">
              {delElegido.agente === FICHA_2 ? 'Las fichas de cliente 2' : `Las corridas de ${NOMBRE_DEL_AGENTE.get(delElegido.agente) ?? delElegido.agente}`}
            </h3>
            {/* Siempre montada: un «Reintentar» tarda hasta dos minutos, y mirar otra estación no pierde su aviso. */}
            {conFicha2 ? (
              <div hidden={delElegido.agente !== FICHA_2}>
                <Onboardings sesion={sesion} deN8n={deN8n} lista={onboardings} causa={causaDeLosOnboardings} leer={leerOnboardings} />
              </div>
            ) : null}
            {/* Lo que se le pidió y no terminó (155): el agente no arrancó, o falló. */}
            <PedidosSinTerminar pedidos={pedidos} agente={delElegido.agente} fecha={fecha} cuentaDe={(id) => (variasCuentas ? (nombreDeLaCuenta.get(id) ?? 'otra cuenta') : null)} alPedir={leer} />
            {delElegido.agente === FICHA_2 ? null : delElegido.corridas.length === 0 ? (
              <p className="aj-ayuda mcp-grupo-vacio">{corridas === null ? 'No se pudo leer.' : 'Todavía no corrió.'}</p>
            ) : (
              <ul className="rows mcp-filas mcp-personas">
                {(totales.get(delElegido.agente)?.total ?? 0) > delElegido.corridas.length ? (
                  <li className="row-i mcp-fila">
                    <span className="aj-ayuda">{`Las últimas ${delElegido.corridas.length}.`}</span>
                  </li>
                ) : null}
                {delElegido.corridas.map((c) => (
                  <li className="row-i mcp-fila" key={c.id}>
                    <span className="mcp-persona">
                      <span className="rn">{c.lead ?? 'sin lead'}</span>
                      <span className="mcp-persona-datos">
                        {fecha(c.abiertaEl)}
                        {variasCuentas ? ` · ${nombreDeLaCuenta.get(c.cuentaId) ?? 'otra cuenta'}` : ''}
                        {c.version ? ` · ${c.version}` : ''}
                      </span>
                      {c.error ? <span className="mcp-persona-datos mcp-error">{c.error}</span> : null}
                    </span>
                    <span className="mcp-persona-acciones">
                      <span className={`chip ${ESTADOS[c.estado]?.clase ?? 'warn'}`}>{ESTADOS[c.estado]?.texto ?? c.estado}</span>
                      {c.conFicha ? (
                        <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setViendo(c)}>
                          Ver ficha
                        </button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
      {viendo ? (
        <VentanaDeLaFicha
          camino={`/api/panel-mcp/corridas/${viendo.id}/ficha`}
          // La de la lista, que se relee: si mientras tanto salió una versión nueva, ésta deja de ser la vigente.
          corrida={(corridas ?? []).find((c) => c.id === viendo.id) ?? viendo}
          alPedir={leer}
          titulo={`${NOMBRE_DEL_AGENTE.get(viendo.agente) ?? viendo.agente} · ${viendo.lead ?? 'sin lead'}`}
          subtitulo={fecha(viendo.abiertaEl)}
          // La del Brief se le manda al cliente: el archivo no lleva el nombre del agente.
          nombreDelArchivo={viendo.agente === 'brief' && viendo.lead ? `Ficha de cliente · ${viendo.lead}` : undefined}
          alCerrar={() => setViendo(null)}
        />
      ) : null}
    </div>
  );
}

const RESULTADOS_EN_GHL = {
  escrito: { clase: 'ok', texto: 'Escrito en GHL' },
  fallo: { clase: 'crit', texto: 'GHL falló' },
  sin_acceso: { clase: 'warn', texto: 'Sin acceso a GHL' },
};

/* La estación de la ficha de cliente 2: la misma tarjeta que la de un agente, con el borde punteado y «Automática» donde
   iría su conexión. `cuantas`: las de la plataforma y las que hizo n8n; `null` si no se pudieron leer. */
function EstacionDeLaFicha2({ cuantas, hayMas, elegido, alElegir }) {
  return (
    <li className="con-ok">
      <button
        type="button"
        className={elegido ? 'mcp-estacion especial on' : 'mcp-estacion especial'}
        aria-expanded={elegido}
        aria-controls="mcpCorridasDelAgente"
        onClick={alElegir}
      >
        <span className="mcp-estacion-nombre">Ficha de cliente 2</span>
        <span className="mcp-situacion especial">Automática</span>
        <span className="mcp-estacion-que">La arma la plataforma con el Welcome</span>
        <span className="mcp-estacion-pie">{cuantas === null ? 'No se pudo leer' : cuantas === 1 ? '1 ficha' : `${cuantas}${hayMas ? '+' : ''} fichas`}</span>
      </button>
    </li>
  );
}

/* Los Welcome que enviaron los compradores (tanda F4): el lead, cuándo, qué pasó en GHL y si el Research ya se disparó.
   «Reintentar» vuelve a escribirlo en GHL con las respuestas guardadas, para los que no quedaron escritos. Desde la
   tanda G, el Welcome enviado queda en solo lectura: «Reabrir» lo vuelve editable para el comprador (sin volver a
   disparar el Research), y «Ver ficha» abre la ficha de cliente 2 que se armó al enviarlo. La lista la lee `Corridas`,
   que también la necesita para la estación. `deN8n`: las que hizo n8n antes de que la armara la plataforma (sólo ARIA);
   ésas nada más se ven. */
function Onboardings({ sesion, lista, deN8n, causa, leer }) {
  const [reintentando, setReintentando] = useState(null);
  const [reabriendo, setReabriendo] = useState(null);
  const [viendo, setViendo] = useState(null);
  const [avisos, setAvisos] = useState({});
  const nombreDeLaCuenta = new Map((sesion?.cuentas?.visibles ?? []).map((c) => [c.id, c.nombre]));
  const variasCuentas = (sesion?.cuentas?.visibles ?? []).length > 1;

  const reintentar = useCallback(
    async (contactoId) => {
      setReintentando(contactoId);
      const r = await pedir('/api/panel-mcp/onboardings/reintentar', { metodo: 'POST', cuerpo: { contactoId }, espera: ESPERA_DEL_REINTENTO_MS });
      setReintentando(null);
      setAvisos((a) => ({
        ...a,
        [contactoId]:
          r.tipo !== 'datos'
            ? { tipo: 'mal', texto: motivo(r) }
            : r.datos.reintentado
              ? r.datos.ghl === 'escrito'
                ? { tipo: 'bien', texto: 'Quedó escrito en GHL.' }
                : r.datos.ghl === 'sin_acceso'
                  ? { tipo: 'mal', texto: 'Sigue sin acceso a GHL: revisa el token de la cuenta, o que el lead esté en su subcuenta.' }
                  : { tipo: 'mal', texto: 'GHL volvió a fallar: el motivo queda en la fila.' }
              : { tipo: 'falta', texto: r.datos.texto },
      }));
      void leer();
    },
    [leer],
  );

  const reabrir = useCallback(
    async (contactoId) => {
      setReabriendo(contactoId);
      const r = await pedir('/api/panel-mcp/onboardings/reabrir', { metodo: 'POST', cuerpo: { contactoId } });
      setReabriendo(null);
      setAvisos((a) => ({
        ...a,
        [contactoId]:
          r.tipo !== 'datos'
            ? { tipo: 'mal', texto: motivo(r) }
            : r.datos.reabierto
              ? { tipo: 'bien', texto: 'Reabierto: el comprador ya puede corregirlo en su Welcome. Al reenviarlo no se vuelve a disparar el Research.' }
              : { tipo: 'falta', texto: r.datos.texto },
      }));
      void leer();
    },
    [leer],
  );

  const permitirOtraCita = useCallback(
    async (contactoId) => {
      setReabriendo(contactoId);
      const r = await pedir('/api/panel-mcp/onboardings/reabrir', { metodo: 'POST', cuerpo: { contactoId, agenda: true } });
      setReabriendo(null);
      setAvisos((a) => ({ ...a, [contactoId]: r.tipo !== 'datos' ? { tipo: 'mal', texto: motivo(r) } : { tipo: r.datos.permitido ? 'bien' : 'falta', texto: r.datos.texto } }));
      void leer();
    },
    [leer],
  );

  return (
    <>
      <p className="aj-ayuda mcp-grupo-vacio">
        Se arma sola cuando el comprador envía su Welcome, y de ahí arranca el Research. «Reabrir» le deja corregir sus respuestas, sin repetir el Research.
      </p>
      {causa ? (
        <div className="fd-aviso mal mcp-aviso-de-la-lista" role="alert">
          {causa}
        </div>
      ) : lista === null ? (
        <p className="aj-ayuda mcp-grupo-vacio">Cargando…</p>
      ) : lista.length === 0 && deN8n.length === 0 ? (
        <p className="aj-ayuda mcp-grupo-vacio">Ningún comprador envió su Welcome todavía.</p>
      ) : (
        <ul className="rows mcp-filas mcp-personas">
          {lista.map((o) => {
            const r = RESULTADOS_EN_GHL[o.resultado] ?? { clase: 'warn', texto: 'Sin intentar' };
            const aviso = avisos[o.contactoId];
            return (
              <li className="row-i mcp-fila" key={o.contactoId}>
                <span className="mcp-persona">
                  <span className="rn">{o.lead ?? 'sin nombre'}</span>
                  <span className="mcp-persona-datos">
                    {fecha(o.enviadoEl)}
                    {variasCuentas ? ` · ${nombreDeLaCuenta.get(o.cuentaId) ?? 'otra cuenta'}` : ''}
                    {o.researchDisparado ? ' · Research disparado' : ' · Research sin disparar'}
                    {o.agendado ? ' · Llamada agendada' : ''}
                  </span>
                  {o.motivo ? <span className="mcp-persona-datos mcp-error">{o.motivo}</span> : null}
                  {aviso ? (
                    <span className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
                      {aviso.texto}
                    </span>
                  ) : null}
                </span>
                <span className="mcp-persona-acciones">
                  <span className={`chip ${r.clase}`}>{r.texto}</span>
                  {o.reabierto ? <span className="chip warn">Reabierto</span> : null}
                  {/* También reabierto: «Reintentar» escribe lo ENVIADO; el borrador de la reapertura va aparte. */}
                  {o.resultado !== 'escrito' ? (
                    <button type="button" className="fd-btn sec" disabled={reintentando === o.contactoId} onClick={() => void reintentar(o.contactoId)}>
                      {reintentando === o.contactoId ? 'Reintentando…' : 'Reintentar'}
                    </button>
                  ) : null}
                  {!o.reabierto ? (
                    <button type="button" className="fd-btn sec" disabled={reabriendo === o.contactoId} onClick={() => void reabrir(o.contactoId)}>
                      {reabriendo === o.contactoId ? 'Reabriendo…' : 'Reabrir'}
                    </button>
                  ) : null}
                  {o.agendado ? (
                    <button type="button" className="fd-btn sec" disabled={reabriendo === o.contactoId} onClick={() => void permitirOtraCita(o.contactoId)}>
                      Permitir otra cita
                    </button>
                  ) : null}
                  <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setViendo(o)}>
                    Ver ficha
                  </button>
                </span>
              </li>
            );
          })}
          {deN8n.map((f) => (
            <li className="row-i mcp-fila" key={f.id}>
              <span className="mcp-persona">
                <span className="rn">{f.lead ?? 'sin nombre'}</span>
                <span className="mcp-persona-datos">
                  {fecha(f.hechaEl)}
                  {f.negocio ? ` · ${f.negocio}` : ''}
                </span>
              </span>
              <span className="mcp-persona-acciones">
                <span className="chip">Hecha con n8n</span>
                <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setViendo({ ...f, enviadoEl: f.hechaEl, deN8n: true })}>
                  Ver ficha
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {viendo ? (
        <VentanaDeLaFicha
          camino={viendo.deN8n ? `/api/panel-mcp/onboardings/ficha?n8n=${encodeURIComponent(viendo.id)}` : `/api/panel-mcp/onboardings/ficha?contactoId=${encodeURIComponent(viendo.contactoId)}`}
          titulo={`Ficha de cliente 2 · ${viendo.lead ?? 'sin nombre'}`}
          subtitulo={fecha(viendo.enviadoEl)}
          alCerrar={() => setViendo(null)}
        />
      ) : null}
    </>
  );
}

/** Un poco más que el `maxDuration` de la ruta del reintento (120 s), que escribe en GHL. */
const ESPERA_DEL_REINTENTO_MS = 125_000;

/* Una ficha guardada (la de una corrida, o la ficha 2 de un onboarding), en una ventana. `camino` lo arma quien la abre,
   con un id que vino del servidor. `corrida`: la suya, para copiar sus textos y pedir cambios (`Pedidos.jsx`). */
function VentanaDeLaFicha({ camino, titulo, subtitulo, nombreDelArchivo = titulo, corrida = null, alPedir, alCerrar }) {
  const [html, setHtml] = useState(null);
  const [secciones, setSecciones] = useState([]);
  const [causa, setCausa] = useState(null);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [avisoDelPdf, setAvisoDelPdf] = useState(null);

  const descargar = useCallback(async () => {
    setAvisoDelPdf(null);
    setImprimiendo(true);
    try {
      await imprimirFicha(html, nombreDelArchivo);
    } catch {
      setAvisoDelPdf('El navegador no abrió la impresión. Prueba con Chrome o Edge en una computadora.');
    } finally {
      setImprimiendo(false);
    }
  }, [html, nombreDelArchivo]);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const r = await pedir(camino);
      if (!vigente) return;
      if (r.tipo === 'datos') {
        setHtml(r.datos.html);
        setSecciones(r.datos.secciones ?? []);
      } else setCausa(motivo(r));
    })();
    return () => {
      vigente = false;
    };
  }, [camino]);

  return (
    <Ventana titulo={titulo} subtitulo={subtitulo} clase="mcp-ficha" alCerrar={alCerrar}>
      <div className="aj-cuerpo">
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : html === null ? (
          <p className="aj-ayuda">Cargando la ficha…</p>
        ) : (
          <>
            <div className="mcp-ficha-pdf">
              <button type="button" className="fd-btn" disabled={imprimiendo} onClick={() => void descargar()}>
                {imprimiendo ? 'Preparando…' : 'Descargar PDF'}
              </button>
              <span className="aj-ayuda">En la ventana que se abre, elige «Guardar como PDF» como destino.</span>
            </div>
            {avisoDelPdf ? (
              <div className="fd-aviso mal" role="alert">
                {avisoDelPdf}
              </div>
            ) : null}
            {corrida ? <Pedidos corrida={corrida} html={html} secciones={secciones} alPedir={alPedir} /> : null}
            <iframe className="mcp-ficha-marco" title="La ficha guardada" sandbox="allow-scripts" srcDoc={html} />
          </>
        )}
      </div>
    </Ventana>
  );
}
