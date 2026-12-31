'use client';

/* Lo que hizo un agente (rediseño, 2026-12-30; antes, una estación de la pestaña «Actividad»): si está conectado, cuántas
 * veces corrió, lo que se le pidió y no terminó, y sus últimas corridas con su estado, el motivo si falló y «Ver ficha».
 *
 * La ven ARIA, la administración de la empresa y el cliente final sobre los leads de su cuenta (`veLaActividad`,
 * `lib/panelMcp/alcance.ts`). Los datos llegan de `usarActividad`, que los lee una vez para todos. */

import { useState } from 'react';
import { cuentasDelPanel } from '../../lib/foco.ts';
import { minutosDe } from '../../lib/panelMcp/embudo.ts';
import { NOMBRE_DEL_AGENTE, fecha } from './actividadComun.js';
import { PedidosSinTerminar } from './Pedidos.jsx';
import VentanaDeLaFicha from './VentanaDeLaFicha.jsx';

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

/** Si el agente está conectado y responde (`GET /api/panel-mcp/agentes`). El rojo es SÓLO para uno desconectado (pedido del
 *  usuario, 2026-12-28): una corrida que falló no apaga al agente, y se ve en su lista. */
const SITUACION = {
  activo: { clase: 'ok', texto: 'Activo' },
  con_errores: { clase: 'warn', texto: 'Con errores' },
  sin_actividad: { clase: 'dev', texto: 'Conectado' },
  falta_conectar: { clase: 'crit', texto: 'Desconectado' },
};

const ESTADOS = {
  lista: { clase: 'ok', texto: 'Lista' },
  abierta: { clase: 'dev', texto: 'Corriendo' },
  fallida: { clase: 'crit', texto: 'Falló' },
  cancelada: { clase: 'warn', texto: 'Cancelada' },
};

const MILES = new Intl.NumberFormat('es-PE');

export default function TrabajoDelAgente({ agente, sesion, actividad }) {
  const { corridas, totales, pedidos, situaciones, causa, leer } = actividad;
  const [viendo, setViendo] = useState(null);
  const nombreDeLaCuenta = new Map((sesion?.cuentas?.visibles ?? []).map((c) => [c.id, c.nombre]));
  // Las del panel: la de un comprador no cuenta, porque sus corridas están en su propio panel.
  const variasCuentas = sesion?.cuentas ? cuentasDelPanel(sesion.cuentas).length > 1 : false;
  const nombre = NOMBRE_DEL_AGENTE.get(agente) ?? agente;
  const suyas = (corridas ?? []).filter((c) => c.agente === agente);
  const cuenta = totales.get(agente) ?? { total: suyas.length, fallidas: 0 };
  /** Si ya trabaja, o está por arrancar, para ese lead. No cuentan una corrida abierta que pasó su tiempo (se cortó) ni un pedido
   *  que nadie tomó en 5 minutos: el servidor ya acepta otro (`lib/mcp/pedidos.ts`). */
  const enCursoPara = (contactoId) =>
    pedidos.some((p) => p.agente === agente && p.contactoId === contactoId && p.estado === 'esperando' && Date.now() - Date.parse(p.pedidoEl) < 5 * 60_000) ||
    suyas.some((c) => c.contactoId === contactoId && c.estado === 'abierta' && Date.now() - Date.parse(c.abiertaEl) < minutosDe(agente) * 60_000);
  const situacion = SITUACION[situaciones.get(agente)] ?? null;

  return (
    <div className="card mcp-tarjeta">
      <div className="mcp-trabajo-cabeza">
        <span className="mcp-trabajo-que">{QUE_HACE[agente]}</span>
        {situacion ? <span className={`mcp-situacion ${situacion.clase}`}>{situacion.texto}</span> : null}
        <span className="mcp-trabajo-cuenta">
          {corridas === null ? (causa ? 'No se pudo leer' : '') : cuenta.total === 1 ? '1 corrida' : `${MILES.format(cuenta.total)} corridas`}
          {cuenta.fallidas > 0 ? (cuenta.fallidas === 1 ? ' · 1 falló' : ` · ${MILES.format(cuenta.fallidas)} fallaron`) : null}
        </span>
        {situacion?.clase === 'crit' ? (
          <span className="aj-ayuda mcp-trabajo-ayuda">
            Todavía no está conectado: hazlo en <a href="#ajustes/conexiones">Conexiones</a>, paso 3.
          </span>
        ) : situacion?.clase === 'warn' ? (
          <span className="aj-ayuda mcp-trabajo-ayuda">Está conectado, pero sus últimos pedidos dieron error. Avisa a ARIA.</span>
        ) : null}
      </div>
      {causa ? (
        <div className="card-body">
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        </div>
      ) : null}
      {/* Lo que se le pidió y no terminó (155): el agente no arrancó, o falló. */}
      <PedidosSinTerminar pedidos={pedidos} agente={agente} fecha={fecha} cuentaDe={(id) => (variasCuentas ? (nombreDeLaCuenta.get(id) ?? 'otra cuenta') : null)} alPedir={leer} />
      {corridas === null ? (
        causa ? null : <p className="aj-ayuda mcp-grupo-vacio">Cargando…</p>
      ) : suyas.length === 0 ? (
        <p className="aj-ayuda mcp-grupo-vacio">Todavía no corrió.</p>
      ) : (
        <ul className="rows mcp-filas mcp-personas" aria-label={`Las corridas de ${nombre}`}>
          {cuenta.total > suyas.length ? (
            <li className="row-i mcp-fila">
              <span className="aj-ayuda">{`Las últimas ${suyas.length}.`}</span>
            </li>
          ) : null}
          {suyas.map((c) => (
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
      {viendo ? (
        <VentanaDeLaFicha
          camino={`/api/panel-mcp/corridas/${viendo.id}/ficha`}
          // La de la lista, que se relee: si mientras tanto salió una versión nueva, ésta deja de ser la vigente.
          corrida={(corridas ?? []).find((c) => c.id === viendo.id) ?? viendo}
          enCurso={enCursoPara(viendo.contactoId)}
          alPedir={leer}
          titulo={`${nombre} · ${viendo.lead ?? 'sin lead'}`}
          subtitulo={fecha(viendo.abiertaEl)}
          // La del Brief se le manda al cliente: el archivo no lleva el nombre del agente.
          nombreDelArchivo={viendo.agente === 'brief' && viendo.lead ? `Ficha de cliente · ${viendo.lead}` : undefined}
          alCerrar={() => setViendo(null)}
        />
      ) : null}
    </div>
  );
}
