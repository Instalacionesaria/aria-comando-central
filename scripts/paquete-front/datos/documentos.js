// Los documentos que hacen los agentes: los de cada comprador y las fichas que se abren desde una corrida. Todo inventado.
//
// Para ver cada caso entra a la cuenta de un cliente desde la clínica: Consultorio Norte tiene los cuatro; Academia del Lago, uno
// que no pudo; Escuela Brisa, uno viejo que ya no se muestra y otro en camino; Nutrición Vega, ninguno.
import { cabezaDe, conPestanas, pestanasDe } from '../../../lib/panelMcp/pestanas.ts';
import { CUENTA, ORG, hace, ok, rechazo } from './comun.js';
import { compradorQueSeMira, welcomeDe } from './personas.js';

const TITULOS = {
  sales_assistant: 'Preparación de la llamada', sales_coach: 'Lectura de la llamada', brief: 'Ficha de cliente 1', ficha_2: 'Ficha de cliente 2',
  research: 'Investigación de mercado', estratega: 'Estrategia', funnel_builder: 'Embudo', copywriter: 'Guion y anuncios',
};
const limpio = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const CABEZA = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Documento de ejemplo</title><style>
@page{size:A4;margin:16mm}:root{--t:#1d2433;--s:#5b6478;--f:#fff;--c:#f3f5fb;--l:#dfe4ef;--a:#3b5bdb}
@media (prefers-color-scheme: dark){:root{--t:#e8ecf5;--s:#9aa5bd;--f:#0b0f17;--c:#141b28;--l:#243049;--a:#8fb4ff}}
body{margin:0;padding:28px 32px;font:15px/1.6 system-ui,sans-serif;color:var(--t);background:var(--f)}
header{border-bottom:3px solid var(--a);padding-bottom:14px}small,.kicker{color:var(--s);text-transform:uppercase;letter-spacing:.08em;font-size:12px}
h1{margin:4px 0;font-size:26px}h2{font-size:19px;margin:0 0 8px}h3{font-size:16px;margin:18px 0 4px}section{padding:20px 0;border-bottom:1px solid var(--l)}
table{width:100%;border-collapse:collapse;margin:12px 0}td,th{text-align:left;padding:8px 10px;border-bottom:1px solid var(--l)}
.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:12px 0}.g div{background:var(--c);border-radius:10px;padding:12px}.g b{display:block;font-size:20px}
pre{white-space:pre-wrap;background:var(--c);border-radius:10px;padding:14px;font:13px/1.55 ui-monospace,monospace}</style></head><body>`;
const NUMEROS = '<div class="g"><div><b>12</b>consultas al mes</div><div><b>3</b>servicios</div><div><b>45 %</b>por recomendación</div></div>';
const lista = (...x) => `<ul>${x.map((y) => `<li>${y}</li>`).join('')}</ul>`;
/** Un texto para copiar: el panel le pone su botón. */
const copiable = (nombre, texto) => `<h3>${nombre}</h3><pre data-copiar="${nombre}">${texto}</pre>`;
const anuncios = (ronda, tema) => copiable(`Anuncio ${ronda}.1`, `Gancho: ${tema}\nDesarrollo: cuenta un día normal y qué cambia con el plan.\nCierre: agenda tu evaluación en el enlace.`) + copiable(`Anuncio ${ronda}.2`, 'Gancho: tres señales de que conviene pedir ayuda.\nDesarrollo: una por escena, con texto en pantalla.\nCierre: escríbenos y te decimos por dónde empezar.');

/** Las secciones de cada agente, con los identificadores que reparte `lib/panelMcp/pestanas.ts`. */
const SECCIONES = {
  research: [
    ['resumen', `<p>Un mercado de barrio con demanda estable y poca respuesta rápida: quien contesta primero se queda con la cita.</p>${NUMEROS}`],
    ['a_quien', '<p>Adultos de 30 a 55 años que trabajan sentados y buscan una solución cerca de su casa o de su oficina.</p>'],
    ['dolores', lista('No saben a quién creerle: todos prometen lo mismo.', 'Ya probaron algo que no funcionó.', 'No encuentran horario fuera del trabajo.')],
    ['segmentos', '<table><tr><th>Segmento</th><th>Tamaño</th><th>Qué busca</th></tr><tr><td>Oficinistas</td><td>Grande</td><td>Rapidez</td></tr><tr><td>Deportistas</td><td>Mediano</td><td>Volver a competir</td></tr></table>'],
    ['quien_lo_resuelve', '<table><tr><th>Quién</th><th>Qué ofrece</th><th>Dónde falla</th></tr><tr><td>Centro Alivio</td><td>Sesiones sueltas</td><td>Tarda un día en responder</td></tr><tr><td>Movimiento Sur</td><td>Plan mensual</td><td>No muestra precios</td></tr></table>'],
    ['precio', '<p>Los planes parecidos van de 600 a 1.200. Hay lugar para uno de 900 con seguimiento incluido.</p>'],
    ['conclusiones', '<p>Para quien vende: conviene abrir la llamada preguntando qué probó antes.</p>'],
    ['fuentes', lista('Búsqueda de ejemplo 1', 'Búsqueda de ejemplo 2')],
  ],
  estratega: [
    ['inicio', '<h2>Vuelve a moverte sin dolor en ocho semanas</h2><p>Un plan con fecha de inicio, seguimiento y un resultado que se puede medir.</p>'],
    ['clienta_ideal', '<p>Trabaja sentada ocho horas, tiene poco tiempo y quiere que le digan exactamente qué hacer.</p>'],
    ['dolores', lista('El dolor vuelve cada semana.', 'Siente que nadie le explica qué tiene.')],
    ['big_idea', '<p>No es falta de ejercicio: es falta de un orden.</p>'],
    ['formula', '<p>Evaluación, plan escrito y control cada dos semanas.</p>'],
    ['valor', NUMEROS],
    ['precio', '<p>900 el plan completo, o tres pagos de 320.</p>'],
    ['garantia', '<p>Si en cuatro semanas no hay avance, seguimos sin costo.</p>'],
    ['mecanismo', '<p>El método de las tres etapas: calmar, corregir y sostener.</p>'],
    ['auditoria', '<p>Hoy responde a mano y pierde a quienes escriben fuera de horario.</p>'],
    ['process_map', lista('Llega un interesado', 'Responde el agente', 'Agenda su evaluación', 'Empieza el plan')],
    ['decisiones', lista('Un solo servicio en los anuncios', 'Precio a la vista en la página')],
  ],
  funnel_builder: [
    ['resumen', '<h2>Cómo instalarlo</h2><p>Crea la página con el primer texto, pega los dos agentes y copia las preguntas en tu formulario.</p>'],
    ['formulario', copiable('Formulario', '1. ¿Qué te gustaría resolver?\n2. ¿Hace cuánto te pasa?\n3. ¿Cuándo quieres empezar?')],
    ['agente_chat', copiable('Agente de chat', 'Eres la recepción del consultorio. Saluda, pregunta qué necesita la persona y ofrece dos horarios.')],
    ['agente_voz', copiable('Agente de voz', 'Llama para confirmar la cita. Habla despacio y, si no puede, ofrece otro día.')],
    ['landing', copiable('Prompt de la landing', 'Crea una página de una sola columna para un consultorio de barrio.\nTítulo: Vuelve a moverte sin dolor en ocho semanas.\nSecciones: el problema, el plan, preguntas y agenda.')],
  ],
  copywriter: [
    ['guion_vsl', copiable('Guion del VSL', 'Si pasas el día sentado, esto es para ti.\nEn los próximos tres minutos te muestro por qué el dolor vuelve y qué hacer en qué orden.\nAl final puedes agendar tu evaluación.')],
    ['anuncios_1', anuncios(1, 'el dolor que vuelve cada lunes')],
    ['anuncios_2', anuncios(2, 'lo que nadie te explica en la primera consulta')],
  ],
};

/** La ficha de una corrida, con la forma de `GET /api/panel-mcp/corridas/[id]/ficha`. */
export function fichaDe(agente, lead) {
  const encabezado = `<header><small>${TITULOS[agente]}</small><h1>${limpio(lead ?? 'Sin lead')}</h1>Documento de ejemplo con datos inventados.</header>`;
  const partes = (SECCIONES[agente] ?? []).map(([suId, html]) => ({ id: suId, html }));
  const cuerpo = partes.length > 0
    ? partes.map((s) => `<section>${s.html}</section>`).join('')
    : `<section>${NUMEROS}<h2>Resumen</h2><p>Un negocio de servicios que atiende con cita y quiere llenar los días de menor demanda.</p><h3>Lo que le preocupa</h3>${lista('No sabe qué anuncio trae a sus mejores clientes.', 'El seguimiento depende de una sola persona.')}<h3>Siguiente paso</h3><p>Ordenar la agenda y probar un mensaje nuevo durante dos semanas.</p></section>`;
  const html = `${CABEZA}${encabezado}${cuerpo}</body></html>`;
  const pestanas = conPestanas(agente) ? pestanasDe(agente, partes, { conInternas: true }) : [];
  return { html, secciones: partes.map((s) => s.id), cabeza: pestanas.length > 0 ? cabezaDe(html) : '', pestanas };
}

// ── Los que se hicieron para cada comprador ──
const AGENTES = ['research', 'estratega', 'funnel_builder', 'copywriter'];
const listo = (dias, extra = {}) => ({ estado: 'listo', hechoEl: hace(dias), otraVersion: null, ...extra });
const sin = (estado) => ({ estado, hechoEl: null, otraVersion: null });
const DE = {
  [ORG.clinica.id]: [listo(30), listo(29, { otraVersion: 'trabajando' }), listo(29), listo(28, { otraVersion: 'fallo' })],
  [ORG.estudio.id]: [listo(9), listo(9), sin('trabajando'), sin('sin_empezar')],
  [CUENTA.norte.id]: [listo(12), listo(12), listo(11), listo(11)],
  [CUENTA.lago.id]: [listo(1), sin('fallo'), sin('sin_empezar'), sin('sin_empezar')],
  [CUENTA.cumbre.id]: [sin('sin_empezar'), sin('sin_empezar'), sin('sin_empezar'), sin('sin_empezar')],
  [CUENTA.brisa.id]: [listo(60, { viejo: true }), listo(9), sin('trabajando'), sin('sin_empezar')],
};
/** El Research arranca al enviar el Welcome. */
const suyos = (clave) => {
  const d = DE[clave] ?? AGENTES.map(() => sin('sin_empezar'));
  return welcomeDe(clave)?.enviado && d[0].estado === 'sin_empezar' ? [sin('trabajando'), ...d.slice(1)] : d;
};

/** Qué tiene listo un comprador, en los cinco pasos de Escala › Clientes. `null` si no nació de una compra. */
export function avanceDe(clave) {
  const w = welcomeDe(clave);
  if (!w) return null;
  const delWelcome = w.enviado ? 'listo' : Object.keys(w.respuestas).length > 0 ? 'trabajando' : 'falta';
  const estados = suyos(clave).map((d) => (d.estado === 'sin_empezar' ? 'falta' : d.estado));
  return ['welcome', 'research', 'estrategia', 'embudo', 'anuncios'].map((paso, i) => ({ clave: paso, estado: [delWelcome, ...estados][i] }));
}

export default {
  'GET /api/panel-mcp/documentos': (p) => {
    const suyo = compradorQueSeMira(p);
    const agente = p.consulta?.agente;
    if (agente === undefined) {
      return ok({ naceDeUnaCompra: suyo !== null, documentos: suyo ? suyos(suyo.clave).map(({ viejo, ...d }, i) => ({ agente: AGENTES[i], ...d })) : [] });
    }
    const d = suyo ? suyos(suyo.clave)[AGENTES.indexOf(agente)] : null;
    if (d?.estado !== 'listo') return rechazo(404, 'no_encontrado');
    const partes = SECCIONES[agente].map(([suId, html]) => ({ id: suId, html }));
    return ok({ agente, hechoEl: d.hechoEl, cabeza: CABEZA, pestanas: d.viejo ? [] : pestanasDe(agente, partes) });
  },
};
