'use client';

/* Los Welcome que enviaron los clientes, en Escala › Form de onboarding › Tus clientes (hasta el 2026-12-30, la estación
 * «Ficha de cliente 2» de Actividad): la ficha la arma la plataforma, no un agente. Queda montada aunque se mire otra
 * sección: «Reintentar» tarda hasta dos minutos y su aviso no se pierde. */

import { useCallback, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { fecha, motivo } from './actividadComun.js';
import VentanaDeLaFicha from './VentanaDeLaFicha.jsx';

const RESULTADOS_EN_GHL = {
  escrito: { clase: 'ok', texto: 'Escrito en GHL' },
  fallo: { clase: 'crit', texto: 'GHL falló' },
  sin_acceso: { clase: 'warn', texto: 'Sin acceso a GHL' },
};

/** Un poco más que el `maxDuration` de la ruta del reintento (120 s), que escribe en GHL. */
const ESPERA_DEL_REINTENTO_MS = 125_000;

/* Los Welcome que enviaron los compradores (tanda F4): el lead, cuándo, qué pasó en GHL y si el Research ya se disparó.
   «Reintentar» vuelve a escribirlo en GHL con las respuestas guardadas, para los que no quedaron escritos. Desde la
   tanda G, el Welcome enviado queda en solo lectura: «Reabrir» lo vuelve editable para el comprador (sin volver a
   disparar el Research), y «Ver ficha» abre la ficha de cliente 2 que se armó al enviarlo. La lista la lee `usarActividad`. `deN8n`: las que hizo n8n antes de que la armara la plataforma (sólo ARIA);
   ésas nada más se ven. */
export default function OnboardingsDeClientes({ sesion, lista, deN8n, causa, leer }) {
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
