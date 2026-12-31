// Ventas › Leads: la lista y la historia de cada uno. Todo inventado, y armado con una cuenta fija: siempre salen los mismos.
//
// Los que ya nombran las corridas de los agentes son las mismas personas aquí. Una empresa sin leads: «Estudio Marea».
import { CALIFICADOS, LOS_CUATRO } from '../../../lib/negocio/cuadrantesDelIcp.ts';
import { CORRIDAS, cuentaDelPanel, esLaVigente, seRehace } from './actividad.js';
import { CUENTA, hace, idDelLead, ok, rechazo } from './comun.js';

const POR_PAGINA = 50;
const NOMBRES = ['Amalia', 'Baltasar', 'Celia', 'Darío', 'Elvira', 'Fabián', 'Gloria', 'Homero', 'Ivana', 'Joel', 'Karina', 'Leandro', 'Mirta'];
const APELLIDOS = ['Aldana', 'Bermejo', 'Cordero', 'Dávalos', 'Espino', 'Fonseca', 'Galarza', 'Huerta', 'Ibarra', 'Jurado', 'Lozano'];
/** Cuántos hay en cada cuenta, además de los que nombran las corridas. */
const CUANTOS = { [CUENTA.principal.id]: 130, [CUENTA.clinica.id]: 34, [CUENTA.norte.id]: 12, [CUENTA.lago.id]: 3 };
const PREGUNTAS = [
  ['¿Qué te gustaría lograr?', ['Llenar los días de menor demanda', 'Dejar de depender de las recomendaciones', 'Ordenar el seguimiento']],
  ['¿Cuánto facturas al mes?', ['Menos de 5.000', 'De 5.000 a 15.000', 'Más de 15.000']],
  ['¿Cuándo quieres empezar?', ['Esta semana', 'Este mes', 'Todavía estoy mirando']],
];

function lead(cuentaId, nombre, i) {
  const calificacion = [...LOS_CUATRO, null, 'prioriza', 'valida'][i % 7];
  // Dos de cada tres tienen cita: unas por venir y otras que ya pasaron. La primera de cada cuenta es dentro de un rato.
  const conCita = i % 3 !== 2;
  const cita = conCita ? { el: i === 0 ? hace(0, -1) : hace(((i * 5) % 31) - 12, (i % 9) - 4), zonaDelLead: 'America/Lima' } : null;
  const llegoEl = hace(14 + (i % 40), i % 24);
  return {
    id: idDelLead(cuentaId, nombre), cuentaId, nombre: i % 41 === 40 ? null : nombre, calificacion, llegoEl, cita, borradoEnElCrm: i % 29 === 28,
    telefono: i % 11 === 10 ? null : `+51 900 000 ${String(300 + (i % 600))}`,
    correo: i % 13 === 12 ? null : `${nombre.split(' ')[0].normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase()}.${i + 1}@leads.example`,
    respuestas: calificacion ? PREGUNTAS.map(([pregunta, opciones], k) => ({ pregunta, valor: opciones[(i + k) % 3] })) : [],
    pago: i % 17 === 3,
  };
}
const LEADS = Object.entries(CUANTOS).flatMap(([cuentaId, cuantos]) => {
  const deLasCorridas = [...new Set(CORRIDAS.filter((c) => c.cuentaId === cuentaId && c.lead).map((c) => c.lead))];
  const otros = Array.from({ length: cuantos }, (_, i) => `${NOMBRES[i % NOMBRES.length]} ${APELLIDOS[(i * 3) % APELLIDOS.length]}`);
  return [...deLasCorridas, ...otros].map((nombre, i) => lead(cuentaId, nombre, i));
});

const suyasDe = (l) => CORRIDAS.filter((c) => c.contactoId === l.id).sort((a, b) => (a.abiertaEl < b.abiertaEl ? 1 : -1));
const documento = (l, agente) => {
  // La última que dejó documento; sin ninguna, la última.
  const suyas = suyasDe(l).filter((x) => x.agente === agente);
  const c = suyas.find((x) => x.conFicha) ?? suyas[0];
  return c ? { corridaId: c.id, estado: c.estado, conFicha: c.conFicha } : null;
};
const llamadaHecha = (l) => suyasDe(l).some((c) => c.agente === 'sales_coach' && c.estado === 'lista');
const plano = (t) => (t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const esHoy = (el) => new Date(el).toDateString() === new Date().toDateString();

/** Las mismas reglas que `lib/panelMcp/leads.ts`: buscando, o pidiendo a los que no tienen clasificación, no se recorta a nadie. */
function pasa(l, { texto, cita }, calificacion) {
  const sinClasificar = calificacion === 'sin_clasificar';
  if (calificacion && (sinClasificar ? l.calificacion !== null : l.calificacion !== calificacion)) return false;
  switch (cita) {
    case 'con_cita': return l.cita !== null;
    case 'cita_hoy': return l.cita !== null && esHoy(l.cita.el);
    case 'llamada_hecha': return llamadaHecha(l);
    case 'sin_cita': return l.cita === null && (sinClasificar || CALIFICADOS.includes(l.calificacion));
    default: return sinClasificar || Boolean(texto) || l.calificacion !== null || l.cita !== null || suyasDe(l).length > 0;
  }
}
function casa(l, texto) {
  if (!texto) return true;
  const digitos = /^[\d\s()+.-]+$/.test(texto) ? texto.replace(/\D/g, '') : '';
  return plano(l.nombre).includes(plano(texto)) || plano(l.correo).includes(plano(texto)) || (digitos.length >= 3 && (l.telefono ?? '').replace(/\D/g, '').includes(digitos));
}
/** Con un filtro de cita, primero las que vienen y después las que ya fueron; sin él, el que llegó último arriba. */
function ordenar(lista, cita) {
  const ahora = new Date().toISOString();
  const porLlegada = (a, b) => (a.llegoEl < b.llegoEl ? 1 : -1);
  if (cita === 'todos' || cita === 'sin_cita') return lista.sort(porLlegada);
  const grupo = (l) => (!l.cita ? 2 : l.cita.el >= ahora ? 0 : 1);
  return lista.sort((a, b) => grupo(a) - grupo(b) || (!a.cita ? porLlegada(a, b) : grupo(a) === 0 ? (a.cita.el < b.cita.el ? -1 : 1) : a.cita.el < b.cita.el ? 1 : -1));
}

function pasosDe(l) {
  const pasos = [{ tipo: 'llego', el: l.llegoEl }];
  if (l.calificacion) pasos.push({ tipo: 'calificacion', el: hace(13), cuadrante: l.calificacion, aMasTardar: false });
  if (l.cita) {
    if (l.pago) pasos.push({ tipo: 'cita', el: hace(13, -1), para: hace(12, 5), cancelada: true });
    pasos.push({ tipo: 'cita', el: hace(13, -3), para: l.cita.el, cancelada: false });
  }
  for (const c of suyasDe(l)) {
    pasos.push({ tipo: 'corrida', el: c.abiertaEl, id: c.id, agente: c.agente, estado: c.estado, error: c.error, version: c.version, conFicha: c.conFicha, contactoId: l.id, vigente: esLaVigente(c), admiteVersion: seRehace(c) });
    if (c.agente === 'sales_coach') pasos.push({ tipo: 'llamada', el: new Date(Date.parse(c.abiertaEl) - 3600000).toISOString() });
    if (c.agente === 'brief') pasos.push({ tipo: 'pago', el: new Date(Date.parse(c.abiertaEl) - 600000).toISOString() });
    if (c.agente === 'research') pasos.push({ tipo: 'welcome', que: 'enviado', el: new Date(Date.parse(c.abiertaEl) - 300000).toISOString() });
  }
  return pasos.sort((a, b) => (a.el < b.el ? -1 : 1));
}

export default {
  'POST /api/panel-mcp/leads': (p) => {
    const { cita = 'con_cita', calificacion, texto, cursor } = p.cuerpo ?? {};
    const deLaCuenta = LEADS.filter((l) => l.cuentaId === cuentaDelPanel(p));
    const buscados = deLaCuenta.filter((l) => casa(l, texto));
    const cuantos = (clave) => buscados.filter((l) => pasa(l, { texto, cita }, clave)).length;
    const desde = Number(cursor ?? 0);
    const lista = ordenar(buscados.filter((l) => pasa(l, { texto, cita }, calificacion)), cita);
    return ok({
      leads: lista.slice(desde, desde + POR_PAGINA).map(({ telefono, correo, respuestas, pago, ...l }) => ({ ...l, ficha: documento(l, 'sales_assistant'), analisis: documento(l, 'sales_coach') })),
      siguiente: lista.length > desde + POR_PAGINA ? String(desde + POR_PAGINA) : null,
      conteos: cursor ? null : { todas: cuantos(undefined), ...Object.fromEntries([...LOS_CUATRO, 'sin_clasificar'].map((c) => [c, cuantos(c)])) },
      hayLeads: deLaCuenta.length > 0,
    });
  },
  'GET /api/panel-mcp/leads/[id]': (p) => {
    const l = LEADS.find((x) => x.id === p.partes.id && x.cuentaId === cuentaDelPanel(p));
    if (!l) return rechazo(404, 'no_encontrado');
    const { id, cuentaId, nombre, calificacion, borradoEnElCrm, telefono, correo, respuestas } = l;
    return ok({ lead: { id, cuentaId, nombre, calificacion, borradoEnElCrm, telefono, correo }, respuestas, pasos: pasosDe(l) });
  },
};
