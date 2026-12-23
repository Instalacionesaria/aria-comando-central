'use client';

/* La actividad de los agentes (panel de ARIA MCP, tanda E del nivel 2, 2026-12-16). La ven ARIA, la administración de la
 * empresa y, desde el 2026-12-23, el cliente final la de su cuenta (`lib/panelMcp/alcance.ts`).
 *
 *   · `Requisitos`: por cada cuenta, «Revisar» comprueba lo que el snapshot y la integración tienen que traer (los
 *     campos y el cuadrante, el token y el MCP). A pedido, porque la prueba del token llama a GoHighLevel.
 *   · `Corridas`: las últimas corridas de los agentes, con su estado y por qué fallaron, y «Ver ficha», que abre el HTML
 *     que guardó la corrida en una ventana. El HTML va en un `iframe` aislado (`sandbox` sin `allow-same-origin`): es
 *     contenido que escribió un agente, y no puede tocar la sesión del panel.
 *   · `Onboardings` (tanda F4; tanda G): los Welcome que enviaron los compradores, con «Reintentar» (GHL), «Reabrir»
 *     (vuelve a editable, sin volver a disparar el Research) y «Ver ficha 2» (la ficha de cliente 2, en la misma
 *     ventana aislada). */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { cuentasDelPanel } from '../../lib/foco.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';
import { imprimirFicha } from '../../lib/panelMcp/imprimirFicha.ts';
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
  brief: 'Escribe la ficha del cliente',
  research: 'Investiga su mercado',
  estratega: 'Arma la estrategia',
};

const RELATIVO = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

/** «hace 2 horas», «ayer». La fecha exacta está en la lista de abajo. */
export function hace(valor, ahora = Date.now()) {
  const t = new Date(valor).getTime();
  if (Number.isNaN(t)) return '—';
  const min = Math.round((t - ahora) / 60_000);
  if (Math.abs(min) < 1) return 'ahora';
  if (Math.abs(min) < 60) return RELATIVO.format(min, 'minute');
  if (Math.abs(min) < 1440) return RELATIVO.format(Math.round(min / 60), 'hour');
  return RELATIVO.format(Math.round(min / 1440), 'day');
}

const ESTADOS = {
  lista: { clase: 'ok', texto: 'Lista' },
  abierta: { clase: 'dev', texto: 'Corriendo' },
  fallida: { clase: 'crit', texto: 'Falló' },
  cancelada: { clase: 'warn', texto: 'Cancelada' },
};

export function Requisitos({ sesion }) {
  // Las que muestra el panel: las de la empresa sin las de sus compradores (cada uno tiene el suyo), o la del cliente.
  const cuentas = sesion?.cuentas ? cuentasDelPanel(sesion.cuentas) : [];
  const [revisiones, setRevisiones] = useState({});

  const revisar = useCallback(async (cuentaId) => {
    setRevisiones((r) => ({ ...r, [cuentaId]: { cargando: true } }));
    const r = await pedir('/api/panel-mcp/requisitos', { metodo: 'POST', cuerpo: { cuentaId } });
    setRevisiones((antes) => ({
      ...antes,
      [cuentaId]: r.tipo === 'datos' ? { requisitos: r.datos.requisitos } : { causa: motivo(r) },
    }));
  }, []);

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        {cuentas.length === 0 ? <p className="aj-ayuda">No hay cuentas a la vista.</p> : null}
        {cuentas.map((c) => {
          const rev = revisiones[c.id];
          // Lo que se revisa a mano no cuenta: desde aquí no se puede saber si está (tanda F4).
          const comprobables = rev?.requisitos ? rev.requisitos.filter((x) => !x.aMano) : null;
          const listos = comprobables ? comprobables.filter((x) => x.ok).length : null;
          return (
            <div className="mcp-cuenta" key={c.id}>
              <div className="mcp-cuenta-cabeza">
                <span className="mcp-cuenta-nombre">
                  {c.nombre}
                  {c.esPorOmision ? <span className="mcp-cuenta-ceja"> · la empresa</span> : null}
                </span>
                <span className="mcp-agente-resumen">
                  {listos !== null ? (
                    <span className={`chip ${listos === comprobables.length ? 'ok' : 'warn'}`}>
                      {listos} de {comprobables.length} listos
                    </span>
                  ) : null}
                  <button type="button" className="fd-btn sec" disabled={rev?.cargando} onClick={() => void revisar(c.id)}>
                    {rev?.cargando ? 'Revisando…' : rev ? 'Volver a revisar' : 'Revisar'}
                  </button>
                </span>
              </div>
              {rev?.causa ? (
                <div className="fd-aviso mal" role="alert">
                  {rev.causa}
                </div>
              ) : null}
              {rev?.requisitos ? (
                <ul className="mcp-requisitos">
                  {rev.requisitos.map((x) => (
                    <li key={x.clave} className={x.aMano ? 'a-mano' : x.ok ? 'ok' : 'falta'}>
                      <span className="mcp-requisito-marca" aria-hidden="true">
                        {x.aMano ? '?' : x.ok ? '✓' : '!'}
                      </span>
                      <span>
                        <b>{x.nombre}</b>
                        <span className="para-lectores">{x.aMano ? ': revisar a mano.' : x.ok ? ': listo.' : ': falta.'}</span> {x.texto}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* Los 5 agentes en su orden (aunque no tengan corridas) y, al final, cualquier otro que aparezca. La API ya las trae de
   la más nueva a la más vieja, y ese orden se conserva dentro de cada grupo. */
export function gruposDeCorridas(corridas) {
  const grupos = new Map(AGENTES_DEL_CASCARON.map((a) => [a.clave, []]));
  for (const c of corridas) {
    if (!grupos.has(c.agente)) grupos.set(c.agente, []);
    grupos.get(c.agente).push(c);
  }
  return [...grupos].map(([agente, deEse]) => ({ agente, corridas: deEse }));
}

export function Corridas({ sesion }) {
  const [corridas, setCorridas] = useState(null);
  const [causa, setCausa] = useState(null);
  const [viendo, setViendo] = useState(null);
  const [elegida, setElegida] = useState(null);
  const nombreDeLaCuenta = new Map((sesion?.cuentas?.visibles ?? []).map((c) => [c.id, c.nombre]));
  // Las del panel: la de un comprador no cuenta, porque sus corridas están en su propio panel.
  const variasCuentas = sesion?.cuentas ? cuentasDelPanel(sesion.cuentas).length > 1 : false;
  const grupos = gruposDeCorridas(corridas ?? []);
  const abierto = elegida ?? corridas?.[0]?.agente ?? grupos[0].agente;
  const delElegido = grupos.find((g) => g.agente === abierto) ?? grupos[0];

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/corridas');
    if (r.tipo === 'datos') {
      setCorridas(r.datos.corridas ?? []);
      setCausa(null);
    } else setCausa(motivo(r));
  }, []);

  useEffect(() => {
    void leer();
  }, [leer]);

  return (
    <div className="card mcp-tarjeta">
      {causa ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        </div>
      ) : corridas === null ? (
        <div className="card-body">
          <p className="aj-ayuda">Cargando…</p>
        </div>
      ) : (
        /* Los agentes en el orden en que trabajan (2026-12-23; antes, un desplegable por cada uno): su última corrida a la
           vista y, debajo, las del que se elige. Al abrir, el que corrió último. Un agente que no es de los 5 (uno
           retirado) va al final con su clave. */
        <>
          <ol className="mcp-recorrido">
            {grupos.map((g) => {
              const ultima = g.corridas[0] ?? null;
              const fallidas = g.corridas.filter((c) => c.estado === 'fallida').length;
              const elegido = g.agente === abierto;
              return (
                <li key={g.agente} className={ultima ? `con-${ESTADOS[ultima.estado]?.clase ?? 'warn'}` : undefined}>
                  <button
                    type="button"
                    className={elegido ? 'mcp-estacion on' : 'mcp-estacion'}
                    aria-expanded={elegido}
                    aria-controls="mcpCorridasDelAgente"
                    onClick={() => setElegida(g.agente)}
                  >
                    <span className="mcp-estacion-nombre">{NOMBRE_DEL_AGENTE.get(g.agente) ?? g.agente}</span>
                    <span className="mcp-estacion-que">{QUE_HACE[g.agente] ?? 'Agente retirado'}</span>
                    {ultima ? (
                      <span className="mcp-estacion-ultima">
                        <span className={`chip ${ESTADOS[ultima.estado]?.clase ?? 'warn'}`}>{ESTADOS[ultima.estado]?.texto ?? ultima.estado}</span>
                        <span>{ultima.lead ?? 'sin lead'}</span>
                        <span className="mcp-estacion-cuando">{hace(ultima.abiertaEl)}</span>
                      </span>
                    ) : (
                      <span className="mcp-estacion-ultima">
                        <span className="mcp-estacion-cuando">Todavía no corrió</span>
                      </span>
                    )}
                    <span className="mcp-estacion-pie">
                      {g.corridas.length === 1 ? '1 corrida' : `${g.corridas.length} corridas`}
                      {fallidas > 0 ? <span className="mcp-error">{fallidas === 1 ? ' · 1 falló' : ` · ${fallidas} fallaron`}</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="mcp-corridas" id="mcpCorridasDelAgente">
            <h3 className="mcp-corridas-titulo">{`Las corridas de ${NOMBRE_DEL_AGENTE.get(delElegido.agente) ?? delElegido.agente}`}</h3>
            {delElegido.corridas.length === 0 ? (
              <p className="aj-ayuda mcp-grupo-vacio">Todavía no corrió.</p>
            ) : (
              <ul className="rows mcp-filas mcp-personas">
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

/* Los onboardings que enviaron los compradores (tanda F4): el lead, cuándo, qué pasó en GHL y si el Research ya se
   disparó. «Reintentar» vuelve a escribirlo en GHL con las respuestas guardadas, para los que no quedaron escritos.
   Desde la tanda G, el Welcome enviado queda en solo lectura: «Reabrir» lo vuelve editable para el comprador (sin volver
   a disparar el Research), y «Ver ficha 2» abre la ficha de cliente 2 que se armó al enviarlo. */
export function Onboardings({ sesion }) {
  const [lista, setLista] = useState(null);
  const [causa, setCausa] = useState(null);
  const [reintentando, setReintentando] = useState(null);
  const [reabriendo, setReabriendo] = useState(null);
  const [viendo, setViendo] = useState(null);
  const [avisos, setAvisos] = useState({});
  const nombreDeLaCuenta = new Map((sesion?.cuentas?.visibles ?? []).map((c) => [c.id, c.nombre]));
  const variasCuentas = (sesion?.cuentas?.visibles ?? []).length > 1;

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/onboardings');
    if (r.tipo === 'datos') {
      setLista(r.datos.onboardings ?? []);
      setCausa(null);
    } else setCausa(motivo(r));
  }, []);

  useEffect(() => {
    void leer();
  }, [leer]);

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

  return (
    <div className="card mcp-tarjeta">
      {causa ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        </div>
      ) : lista === null ? (
        <div className="card-body">
          <p className="aj-ayuda">Cargando…</p>
        </div>
      ) : lista.length === 0 ? (
        <div className="card-body">
          <p className="aj-ayuda">Ningún comprador envió su onboarding todavía.</p>
        </div>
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
                  <button type="button" className="fd-btn sec" aria-haspopup="dialog" onClick={() => setViendo(o)}>
                    Ver ficha 2
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {viendo ? (
        <VentanaDeLaFicha
          camino={`/api/panel-mcp/onboardings/ficha?contactoId=${encodeURIComponent(viendo.contactoId)}`}
          titulo={`Ficha de cliente 2 · ${viendo.lead ?? 'sin nombre'}`}
          subtitulo={fecha(viendo.enviadoEl)}
          alCerrar={() => setViendo(null)}
        />
      ) : null}
    </div>
  );
}

/** Un poco más que el `maxDuration` de la ruta del reintento (120 s), que escribe en GHL. */
const ESPERA_DEL_REINTENTO_MS = 125_000;

/* Una ficha guardada (la de una corrida, o la ficha 2 de un onboarding), en una ventana. `camino` lo arma quien la abre,
   con un id que vino del servidor. */
function VentanaDeLaFicha({ camino, titulo, subtitulo, nombreDelArchivo = titulo, alCerrar }) {
  const [html, setHtml] = useState(null);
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
      if (r.tipo === 'datos') setHtml(r.datos.html);
      else setCausa(motivo(r));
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
            <iframe className="mcp-ficha-marco" title="La ficha que guardó el agente" sandbox="allow-scripts" srcDoc={html} />
          </>
        )}
      </div>
    </Ventana>
  );
}
