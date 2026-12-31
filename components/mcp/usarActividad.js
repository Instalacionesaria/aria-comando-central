'use client';

/* La lectura ÚNICA de lo que hicieron los agentes: corridas, totales, pedidos sin terminar, si cada uno está conectado y
 * los Welcome enviados, y en qué están los documentos hechos para la cuenta que se mira. Se usa una vez, en `PanelMcp.jsx`, y sus datos bajan a la sección de cada agente: si cada sección
 * leyera por su cuenta serían siete lecturas de lo mismo, y `usarReloj` admite una sola tarea por clave (la segunda
 * reemplaza a la primera).
 *
 * `agentes`: si se está mirando la sección de un agente. `clientes`: si se mira Escala › Form de onboarding. Lo que no se
 * mira no se pide, y al volver a una sección se relee. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { usarReloj } from '../../lib/reloj.ts';
import { conPedidos, conVersiones } from '../../lib/panelMcp/embudo.ts';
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
  const [documentos, setDocumentos] = useState(null);
  const [causaDeLosDocumentos, setCausaDeLosDocumentos] = useState(null);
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

  // Los hechos PARA esta cuenta (`DocumentoDelAgente.jsx`).
  const leerDocumentos = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/documentos');
    if (r.tipo === 'datos') {
      setDocumentos(r.datos);
      setCausaDeLosDocumentos(null);
    } else setCausaDeLosDocumentos(motivo(r));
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
    void leerDocumentos();
  }, [agentes, leer, leerDocumentos, leerSituaciones, mirando]);
  useEffect(() => {
    if (!clientes) return;
    void leerOnboardings();
    void leerPendientes();
  }, [clientes, leerOnboardings, leerPendientes]);

  // Reabrir a alguien lo suma a los que faltan.
  const releerClientes = useCallback(() => Promise.all([leerOnboardings(), leerPendientes()]), [leerOnboardings, leerPendientes]);

  // Mientras trabaja un agente al que se le puede pedir algo, la lista se relee sola: lo que entrega sale sin recargar.
  // «Aparece aquí cuando esté listo» tiene que ser cierto sin recargar: lo mismo con un documento de esta cuenta.
  const enCurso = (documentos?.documentos ?? []).some((d) => d.estado === 'trabajando' || d.otraVersion === 'trabajando');
  const trabajando = enCurso || pedidos.length > 0 || (corridas ?? []).some((c) => c.estado === 'abierta' && (conPedidos(c.agente) || conVersiones(c.agente)));
  const releer = useCallback(() => Promise.all([leer(), leerDocumentos()]), [leer, leerDocumentos]);
  usarReloj(agentes && trabajando ? 'actividad-de-los-agentes' : null, releer, CADA_CUANTO_SE_RELEE_MS);

  return { corridas, totales, pedidos, causa, situaciones, leer, documentos, causaDeLosDocumentos, onboardings, deN8n, causaDeLosOnboardings, pendientes, causaDeLosPendientes, releerClientes };
}
