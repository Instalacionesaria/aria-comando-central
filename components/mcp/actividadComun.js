// Lo que comparten las piezas de la actividad de los agentes: cómo se dice un fallo, una fecha y el nombre de cada uno.

import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';

export function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor.';
}

export function fecha(valor) {
  if (!valor) return '—';
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

/** «mié 27 ene, 10:00», para una cita. Sin la hora, «mié 27 ene». El año, sólo si no es éste. */
export function diaYHora(valor, conHora = true) {
  if (!valor) return '—';
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return '—';
  const otroAnio = d.getFullYear() !== new Date().getFullYear();
  return d.toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', ...(otroAnio ? { year: 'numeric' } : {}), ...(conHora ? { hour: 'numeric', minute: '2-digit' } : {}) });
}

// Sin el «MCP ·» ni el apellido que llevan en GoHighLevel: «Brief», «Estratega».
export const NOMBRE_DEL_AGENTE = new Map(AGENTES_DEL_CASCARON.map((a) => [a.clave, a.nombreEnGhl.replace(/^MCP · /, '').replace(/ (Agent|ARIA)$/, '')]));
