'use client';

/* La lectura ÚNICA de lo que hicieron los agentes: corridas, totales, pedidos sin terminar, si cada uno está conectado y
 * los Welcome enviados. Se usa una vez, en `PanelMcp.jsx`, y sus datos bajan a la sección de cada agente: si cada sección
 * leyera por su cuenta serían siete lecturas de lo mismo, y `usarReloj` admite una sola tarea por clave (la segunda
 * reemplaza a la primera).
 *
 * `agentes`: si se está mirando la sección de un agente. `clientes`: si se mira Escala › Form de onboarding. Lo que no se
 * mira no se pide, y al volver a una sección se relee. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { usarReloj } from '../../lib/reloj.ts';
import { conPedidos } from '../../lib/panelMcp/embudo.ts';
import { motivo } from './actividadComun.js';

/** Cada cuánto se relee la lista mientras hay un pedido en curso. */
const CADA_CUANTO_SE_RELEE_MS = 45_000;

export function usarActividad({ agentes, clientes, mirando }) {
  const [corridas, setCorridas] = useState(null);
  const [totales, setTotales] = useState(() => new Map());
  const [pedidos, setPedidos] = useState([]);
  const [causa, setCausa] = useState(null);
  const [situaciones, setSituaciones] = useState(() => new Map());
  const [onboardings, setOnboardings] = useState(null);
  const [deN8n, setDeN8n] = useState([]);
  const [causaDeLosOnboardings, setCausaDeLosOnboardings] = useState(null);
  const [pendientes, setPendientes] = useState(null);
  const [causaDeLosPendientes, setCausaDeLosPendientes] = useState(null);

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/corridas');
    if (r.tipo === 'datos') {
      setCorridas(r.datos.corridas ?? []);
      setTotales(new Map((r.datos.totales ?? []).map((t) => [t.agente, t])));
      setPedidos(r.datos.pedidos ?? []);
      setCausa(null);
    } else setCausa(motivo(r));
  }, []);

  // Si no llega, la sección se ve igual, sin esa línea. El rojo sale de acá, y la conexión se corta o se arma en Ajustes.
  const leerSituaciones = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/agentes');
    if (r.tipo === 'datos') setSituaciones(new Map((r.datos.agentes ?? []).map((a) => [a.clave, a.estado])));
  }, []);

  const leerOnboardings = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/onboardings');
    if (r.tipo === 'datos') {
      setOnboardings(r.datos.onboardings ?? []);
      setDeN8n(r.datos.deN8n ?? []);
      setCausaDeLosOnboardings(null);
    } else setCausaDeLosOnboardings(motivo(r));
  }, []);

  // Aparte de los enviados: si una lista falla, la otra se sigue usando.
  const leerPendientes = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/onboardings/pendientes');
    if (r.tipo === 'datos') {
      setPendientes(r.datos.pendientes ?? []);
      setCausaDeLosPendientes(null);
    } else setCausaDeLosPendientes(motivo(r));
  }, []);

  // `mirando`: la sección abierta. Al pasar de un agente a otro se relee, como antes al volver a la pestaña.
  useEffect(() => {
    if (!agentes) return;
    void leer();
    void leerSituaciones();
  }, [agentes, leer, leerSituaciones, mirando]);
  useEffect(() => {
    if (!clientes) return;
    void leerOnboardings();
    void leerPendientes();
  }, [clientes, leerOnboardings, leerPendientes]);

  // Reabrir a alguien lo suma a los que faltan.
  const releerClientes = useCallback(() => Promise.all([leerOnboardings(), leerPendientes()]), [leerOnboardings, leerPendientes]);

  // Mientras trabaja un agente al que se le puede pedir algo, la lista se relee sola: lo que entrega sale sin recargar.
  const trabajando = pedidos.length > 0 || (corridas ?? []).some((c) => c.estado === 'abierta' && conPedidos(c.agente));
  usarReloj(agentes && trabajando ? 'actividad-de-los-agentes' : null, leer, CADA_CUANTO_SE_RELEE_MS);

  return { corridas, totales, pedidos, causa, situaciones, leer, onboardings, deN8n, causaDeLosOnboardings, pendientes, causaDeLosPendientes, releerClientes };
}
