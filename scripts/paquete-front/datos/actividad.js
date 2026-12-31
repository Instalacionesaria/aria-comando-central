// Lo que hizo cada agente, lo que se le pidió, los Welcome de los clientes, y las instrucciones y skills. Todo inventado.
import { conPedidos, conVersiones } from '../../../lib/panelMcp/embudo.ts';
import { CUENTA, CUENTA_DE, ORG, USUARIO, esCliente, hace, id, idDelLead, ok, rechazo } from './comun.js';
import { avanceDe, fichaDe } from './documentos.js';
import { CLIENTES, comoVa, organizaciones, welcomeDe } from './personas.js';

const O = { p: ORG.principal.id, c: ORG.clinica.id };
const C = { p: CUENTA.principal.id, c: CUENTA.clinica.id, n: CUENTA.norte.id, l: CUENTA.lago.id };
const creado = (cuerpo) => ({ ...ok(cuerpo), estado: 201 });
const sinPermiso = (detalle) => rechazo(403, 'sin_permiso', detalle);

// ── Las corridas ──
const V = 'instrucciones@v4';
let n = 0;
const corrida = (org, cuentaId, agente, estado, lead, dias, horas, error = null, conFicha = estado === 'lista', version = V) => ({
  org, id: id(4000 + ++n), cuentaId, agente, estado, lead, contactoId: lead && idDelLead(cuentaId, lead), abiertaEl: hace(dias, horas), terminadaEl: estado === 'abierta' ? null : hace(dias, horas - 0.1), error, version, conFicha,
});
const LARGO = 'El agente no pudo leer la página del negocio: la dirección respondió con un error después de tres intentos y la búsqueda tampoco devolvió resultados. La corrida se cerró sin guardar la ficha; revisa la dirección cargada en el lead y vuelve a poner la etiqueta para repetirla.';
export const CORRIDAS = [
  corrida(O.p, C.p, 'sales_assistant', 'abierta', 'Marina Solís', 0, 0.2),
  corrida(O.p, C.p, 'sales_assistant', 'lista', 'Bruno Alcázar', 0, 3),
  corrida(O.p, C.p, 'sales_assistant', 'fallida', 'Centro de Rehabilitación y Bienestar Integral Los Almendros', 1, 2, LARGO),
  corrida(O.p, C.p, 'sales_assistant', 'cancelada', null, 2, 5, 'La cita se canceló antes de empezar.', false, null),
  corrida(O.p, C.p, 'sales_assistant', 'lista', 'Irene Vidal', 3, 1),
  corrida(O.p, C.p, 'sales_coach', 'lista', 'Bruno Alcázar', 0, 2),
  corrida(O.p, C.p, 'sales_coach', 'fallida', 'Irene Vidal', 2, 1, 'La llamada no tiene transcripción.'),
  corrida(O.p, C.p, 'brief', 'lista', 'Tomás Rivas', 5, 0),
  corrida(O.p, C.p, 'research', 'abierta', 'Tomás Rivas', 0, 1),
  corrida(O.p, C.p, 'research', 'lista', 'Olga Santamaría', 8, 4, null, true, 'instrucciones-organizacion@v2'),
  corrida(O.p, C.p, 'research', 'lista', 'Fermín Duarte', 11, 3),
  corrida(O.p, C.p, 'estratega', 'lista', 'Olga Santamaría', 8, 2),
  corrida(O.p, C.p, 'estratega', 'lista', 'Olga Santamaría', 7, 4),
  corrida(O.p, C.p, 'funnel_builder', 'lista', 'Olga Santamaría', 7, 3),
  corrida(O.p, C.p, 'copywriter', 'lista', 'Olga Santamaría', 7, 2),
  corrida(O.p, C.p, 'copywriter', 'fallida', 'Irene Vidal', 1, 4, 'Faltó el guion del VSL.'),
  corrida(O.c, C.c, 'sales_assistant', 'lista', 'Ciro Valdeón', 0, 4),
  corrida(O.c, C.c, 'sales_assistant', 'fallida', 'Nuria Campos', 1, 0, 'La conexión con la subcuenta se cortó.'),
  corrida(O.c, C.c, 'sales_coach', 'lista', 'Lucía Ferrer', 15, 0),
  corrida(O.c, C.c, 'brief', 'lista', 'Lucía Ferrer', 14, 6),
  corrida(O.c, C.c, 'brief', 'cancelada', 'Andrés Molina', 7, 0, 'Se quitó la etiqueta mientras corría.'),
  corrida(O.c, C.c, 'research', 'abierta', 'Andrés Molina', 0, 0.5),
  corrida(O.c, C.c, 'research', 'lista', 'Lucía Ferrer', 12, 5),
  corrida(O.c, C.c, 'research', 'lista', 'Nicolás Peña', 1, 0),
  corrida(O.c, C.c, 'estratega', 'lista', 'Lucía Ferrer', 12, 3),
  corrida(O.c, C.c, 'estratega', 'fallida', 'Nicolás Peña', 0, 22, 'El Research no trae la sección de precios.'),
  corrida(O.c, C.c, 'funnel_builder', 'lista', 'Lucía Ferrer', 11, 4),
  corrida(O.c, C.c, 'funnel_builder', 'abierta', 'Emilio Prats', 0, 0.2),
  corrida(O.c, C.c, 'copywriter', 'lista', 'Lucía Ferrer', 11, 2),
  corrida(O.c, C.n, 'sales_assistant', 'abierta', 'Paula Rey', 0, 0.3),
  corrida(O.c, C.n, 'sales_assistant', 'lista', 'Hugo Serrano', 1, 3),
  corrida(O.c, C.n, 'sales_coach', 'lista', 'Hugo Serrano', 1, 1),
  corrida(O.c, C.n, 'brief', 'fallida', 'Hugo Serrano', 0, 20, 'Faltan datos del formulario para escribir la ficha.'),
  corrida(O.c, C.l, 'sales_assistant', 'lista', 'Elisa Fuentes', 4, 0),
];
/** Salió del formulario de research.ariaia.com y no de una compra: no se rehace desde el panel. */
const DEL_FORMULARIO = 'Fermín Duarte';
/** La última que entregó cada agente para un lead es la vigente: sobre ésa se piden cambios. */
export const esLaVigente = (c) =>
  c.conFicha && !CORRIDAS.some((x) => x.id !== c.id && x.conFicha && x.agente === c.agente && x.contactoId === c.contactoId && x.abiertaEl > c.abiertaEl);
/** Si se le puede pedir otra versión entera. */
export const seRehace = (c) => esLaVigente(c) && conVersiones(c.agente) !== null && c.lead !== DEL_FORMULARIO;
/** Las que hubo además de las listadas: [total, fallidas]. */
const DE_ANTES = { [C.p]: { sales_assistant: [1284, 37], sales_coach: [212, 0], brief: [46, 1] }, [C.c]: { sales_assistant: [63, 2] } };

/** Las del panel que se mira: las de un cliente, o las de la empresa sin las de sus compradores. */
export const cuentaDelPanel = (p) => {
  if (p.sesion.cuentaId) return p.sesion.cuentaId;
  if (esCliente(p)) return CUENTA_DE[p.persona].id;
  return { [O.p]: C.p, [O.c]: C.c }[p.sesion.orgId] ?? null;
};

// ── Lo que se le pidió a un agente y no terminó ──
const pedido = (cuentaId, agente, lead, tipo, estado, dias, horas) => ({ id: id(4500 + ++n), cuentaId, contactoId: idDelLead(cuentaId, lead), lead, agente, tipo, pedidoEl: hace(dias, horas), estado });
let pedidos = [
  pedido(C.p, 'funnel_builder', 'Tomás Rivas', 'siguiente', 'esperando', 0, 2),
  pedido(C.p, 'copywriter', 'Irene Vidal', 'siguiente', 'fallo', 1, 4),
  pedido(C.p, 'estratega', 'Bruno Alcázar', 'version', 'sin_etiqueta', 0, 5),
  pedido(C.c, 'estratega', 'Nicolás Peña', 'version', 'fallo', 0, 22),
];
const trabajando = (agente, contactoId) => CORRIDAS.some((c) => c.agente === agente && c.contactoId === contactoId && c.estado === 'abierta');

function pedirle(p) {
  const { agente, contactoId, tipo, secciones = [], nota } = p.cuerpo ?? {};
  const cuentaId = cuentaDelPanel(p);
  const suyas = CORRIDAS.filter((c) => c.cuentaId === cuentaId && c.contactoId === contactoId);
  const pendiente = pedidos.find((x) => x.cuentaId === cuentaId && x.agente === agente && x.contactoId === contactoId);
  if (suyas.length === 0 && !pendiente) return rechazo(404, 'no_encontrado');
  if (!conPedidos(agente) && !conVersiones(agente)) return rechazo(400, 'peticion_invalida', 'Falta qué pedir.');
  const descartar = () => { pedidos = pedidos.filter((x) => x !== pendiente); };
  if (tipo === 'descartar') {
    descartar();
    return ok({ pedido: false, descartado: true, texto: 'Descartado.' });
  }
  if (tipo === 'reintentar' && !pendiente) return rechazo(400, 'peticion_invalida', 'No hay nada que reintentar: el último pedido ya terminó.');
  if (tipo === 'cambios' && secciones.length === 0) return rechazo(400, 'peticion_invalida', 'Elige qué quieres que cambie.');
  if ((tipo === 'cambios' || tipo === 'version') && !nota?.trim()) return rechazo(400, 'peticion_invalida', 'Escribe qué quieres que cambie.');
  if (trabajando(agente, contactoId)) return ok({ pedido: false, texto: 'El agente está trabajando en este cliente. Espera a que termine y vuelve a pedirlo.' });
  const otro = { research: 'estratega', estratega: 'research' }[agente];
  if (otro && trabajando(otro, contactoId)) {
    return ok({ pedido: false, texto: `${otro === 'research' ? 'Research' : 'Estratega'} está trabajando en este cliente, y los dos no se rehacen a la vez. Espera a que termine y vuelve a pedirlo.` });
  }
  // El que GoHighLevel no aceptó vuelve a quedar igual: es el caso en que hay que revisar el token.
  if (pendiente?.estado === 'sin_etiqueta') return ok({ pedido: true, etiqueta: false });
  descartar();
  CORRIDAS.push(corrida(p.sesion.orgId, cuentaId, agente, 'abierta', (suyas[0] ?? pendiente).lead, 0, 0));
  return ok({ pedido: true, etiqueta: true });
}

// ── Los Welcome enviados (la ficha de cliente 2) ──
const onboarding = (num, org, cuentaId, lead, dias, resultado, researchDisparado, motivo = null, { reabierto = false, agendado = false, cliente = null } = {}) => ({
  org, cliente, contactoId: id(num), cuentaId, lead, enviadoEl: hace(dias, 2), resultado, researchDisparado, motivo, reabierto, agendado,
});
const ONBOARDINGS = [
  onboarding(5001, O.p, C.p, 'Tomás Rivas', 1, 'escrito', true, null, { agendado: true }),
  onboarding(5002, O.p, C.p, 'Centro de Rehabilitación y Bienestar Integral Los Almendros', 2, 'fallo', false, 'GHL rechazó los campos'),
  onboarding(5003, O.p, C.p, 'Marta Quiroga', 9, 'escrito', true, null, { reabierto: true }),
  onboarding(5004, O.p, C.p, null, 12, null, false),
  onboarding(5011, O.c, C.c, 'Nicolás Peña', 1, 'escrito', true, null, { cliente: C.l }),
  onboarding(5012, O.c, C.c, 'Andrés Molina', 3, 'sin_acceso', false, 'La cuenta no tiene token cargado'),
  onboarding(5013, O.c, C.c, 'Rosa Quintero', 6, 'fallo', false, 'GHL no puso la etiqueta'),
  onboarding(5014, O.c, C.c, 'Emilio Prats', 10, 'escrito', true, null, { reabierto: true, cliente: CUENTA.brisa.id }),
  onboarding(5015, O.c, C.c, 'Lucía Ferrer', 13, 'escrito', true, null, { agendado: true, cliente: C.n }),
];
/** Los que compraron y no lo enviaron. A éstos se suman los reabiertos. */
const pendiente = (num, org, cuentaId, lead, dias, estado) => ({ org, contactoId: id(num), cuentaId, lead, desde: hace(dias), estado });
const PENDIENTES = [
  pendiente(5021, O.p, C.p, 'Marina Solís', 0, 'sin_activar'),
  pendiente(5022, O.p, C.p, 'Bruno Alcázar', 4, 'en_curso'),
  pendiente(5031, O.c, C.c, 'Paula Herrera', 1, 'sin_activar'),
  pendiente(5032, O.c, C.c, 'Irma Vega', 3, 'sin_empezar'),
  pendiente(5033, O.c, C.c, USUARIO.nuevo.nombre, 5, 'en_curso'),
];
const pendientesDe = (p) => (p.sesion.cuentaId ? [] : [
  ...PENDIENTES.filter((x) => x.org === p.sesion.orgId),
  ...ONBOARDINGS.filter((o) => o.org === p.sesion.orgId && o.reabierto).map((o) => ({ org: o.org, contactoId: o.contactoId, cuentaId: o.cuentaId, lead: o.lead, desde: o.enviadoEl, estado: 'reabierto' })),
].sort((a, b) => (a.desde < b.desde ? 1 : -1)));

const DE_N8N = [
  { id: id(5101), lead: 'Gabriel Montes', negocio: 'Taller Montes', hechaEl: hace(40) },
  { id: id(5102), lead: null, negocio: null, hechaEl: null },
];
const onboardingDe = (p, contactoId) => ONBOARDINGS.find((o) => o.org === p.sesion.orgId && o.contactoId === contactoId);

// ── Los clientes de la empresa, con lo que ya tienen listo ──
const ENVIADO_HACE = { [C.n]: 13, [C.l]: 1, [CUENTA.brisa.id]: 10 };
const clientesDeLaClinica = () => CLIENTES.map((c) => {
  const w = welcomeDe(c.id);
  return { id: c.id, nombre: c.nombre, pausado: c.id === CUENTA.vega.id, activadoEl: hace(14), welcome: comoVa(w) ?? 'sin_welcome', enviadoEl: w?.enviado ? hace(ENVIADO_HACE[c.id] ?? 0, 2) : null, avance: avanceDe(c.id) };
});

// ── Las instrucciones y skills ──
const AGENTES = [['sales_assistant', 'Sales Assistant'], ['sales_coach', 'Sales Coach'], ['brief', 'Brief Agent'], ['research', 'Research'], ['estratega', 'Estratega'], ['funnel_builder', 'Funnel Builder'], ['copywriter', 'Copywriter'], ['adaptador', 'Adaptador (la guía de la entrevista)']].map(([clave, nombre]) => ({ clave, nombre }));
const MD = (titulo) => `# ${titulo}\n\nTexto de ejemplo: aquí van las instrucciones del agente.\n\n## Qué hace\n\n- Lee los datos del lead.\n- Escribe un resumen corto.\n\n## Cómo responde\n\nEn español, con frases breves y sin inventar datos.\n`;
const TOPE = 15000;
const partesDe = (t) => Array.from({ length: Math.ceil(t.length / TOPE) || 1 }, (_, i) => Math.min(TOPE, t.length - i * TOPE));
const bytesDe = (t) => new TextEncoder().encode(t).length;
let v = 0;
const version = (numero, contenido, dias, extra = {}) => ({ id: id(7000 + ++v), numero, contenido, origen: 'subida', estado: 'publicada', nota: null, creada_el: hace(dias), autor: USUARIO.aria.nombre, ...extra });
let d = 0;
const documento = (agente, tipo, nombre, versiones, { orgId = null, cuentaId = null, borrado = false } = {}) => ({ id: id(6000 + ++d), agente, tipo, nombre, orgId, cuentaId, borrado, versiones });
const instrucciones = (agente, versiones, donde) => documento(agente, 'instrucciones', 'instrucciones', versiones, donde);
const DOCUMENTOS = [
  instrucciones('sales_assistant', [
    version(3, MD('Preparar la llamada'), 2, { nota: 'Resumen más corto' }),
    version(2, MD('Preparar la llamada (anterior)'), 20, { origen: 'restauracion', autor: null }),
    version(1, MD('Preparar la llamada (primera)'), 45),
  ]),
  instrucciones('sales_assistant', [
    version(2, MD('Preparar la llamada de la clínica (propuesta)'), 0, { estado: 'borrador', origen: 'ia', nota: 'Adaptado con IA desde la base v3. Cambia el saludo y las preguntas iniciales.' }),
    version(1, MD('Preparar la llamada de la clínica'), 15),
  ], { orgId: O.c }),
  documento('sales_assistant', 'skill', 'ficha-del-lead', [version(1, MD('Ficha del lead'), 30)]),
  instrucciones('sales_coach', [version(1, MD('Leer la llamada'), 28)]),
  documento('sales_coach', 'skill', 'preguntas-viejas', [version(2, MD('Preguntas viejas'), 60), version(1, MD('Preguntas viejas (primera)'), 80)], { borrado: true }),
  instrucciones('brief', [version(4, MD('Escribir la ficha de cliente'), 5), version(3, MD('Escribir la ficha de cliente (anterior)'), 25)]),
  documento('brief', 'skill', 'estilo-de-la-ficha', [version(1, MD('Estilo de la ficha'), 0, { estado: 'borrador', origen: 'ia', nota: 'Primera propuesta' })]),
  instrucciones('brief', [version(1, MD('Ficha de cliente del Consultorio Norte'), 4)], { orgId: O.c, cuentaId: C.n }),
  instrucciones('research', [version(2, MD('Investigar el mercado').repeat(75), 9)]),
];
const alcanceDe = (doc) => (doc.cuentaId ? 'cuenta' : doc.orgId ? 'organizacion' : 'base');
const delPanel = ({ versiones, ...doc }) => {
  const vigente = versiones.find((x) => x.estado === 'publicada');
  return {
    ...doc, alcance: alcanceDe(doc), version: vigente?.numero ?? null, ultima: versiones[0]?.numero ?? null, hayBorrador: versiones[0]?.estado === 'borrador',
    bytes: vigente ? bytesDe(vigente.contenido) : null, partes: vigente ? partesDe(vigente.contenido).length : null, actualizadoEl: vigente?.creada_el ?? null,
  };
};
const cuentasDe = (orgId) => {
  const una = (c, esPorOmision = false) => ({ id: c.id, nombre: c.nombre, esPorOmision });
  if (orgId === O.p) return [una(CUENTA.principal, true)];
  if (orgId === O.c) return [una(CUENTA.clinica, true), ...CLIENTES.map((c) => una(c))];
  return orgId === ORG.estudio.id ? [una(CUENTA.estudio, true)] : [];
};
const nombreDeLaEmpresa = (orgId) => organizaciones.find((o) => o.id === orgId)?.nombre ?? 'Empresa nueva';
const agregar = (doc, contenido, extra) => {
  const numero = (doc.versiones[0]?.numero ?? 0) + 1;
  doc.versiones.unshift(version(numero, contenido, 0, extra));
  if (doc.versiones[0].estado === 'publicada') doc.borrado = false;
  return { documentoId: doc.id, version: numero };
};
const buscarVersion = (versionId) => {
  for (const doc of DOCUMENTOS) {
    const ver = doc.versiones.find((x) => x.id === versionId);
    if (ver) return { doc, ver };
  }
  return null;
};
/** Las rutas de instrucciones son sólo de la plataforma. */
const soloAria = (fn) => (p) => (p.persona === 'aria' ? fn(p) : sinPermiso());
const conVersion = (fn) => soloAria((p) => {
  const r = buscarVersion(p.partes.id);
  return r ? fn(r) : rechazo(404, 'no_encontrado');
});

export default {
  'GET /api/panel-mcp/corridas': (p) => {
    const cuentaId = cuentaDelPanel(p);
    const suyas = CORRIDAS.filter((c) => c.cuentaId === cuentaId).sort((a, b) => (a.abiertaEl < b.abiertaEl ? 1 : -1));
    const totales = [...new Set(suyas.map((c) => c.agente))].map((agente) => {
      const [total, fallidas] = DE_ANTES[cuentaId]?.[agente] ?? [0, 0];
      const deEse = suyas.filter((c) => c.agente === agente);
      return { agente, total: total + deEse.length, fallidas: fallidas + deEse.filter((c) => c.estado === 'fallida').length };
    });
    const corridas = suyas.map(({ org, ...c }) => ({ ...c, vigente: esLaVigente(c), admiteVersion: seRehace(c) }));
    return ok({ corridas, totales, pedidos: pedidos.filter((x) => x.cuentaId === cuentaId) });
  },
  'GET /api/panel-mcp/corridas/[id]/ficha': (p) => {
    const c = CORRIDAS.find((x) => x.id === p.partes.id && x.conFicha);
    return c ? ok(fichaDe(c.agente, c.lead)) : rechazo(404, 'no_encontrado');
  },
  'POST /api/panel-mcp/pedidos': pedirle,

  'GET /api/panel-mcp/onboardings': (p) => {
    if (esCliente(p)) return sinPermiso('Los onboardings los ven ARIA y la administración de la empresa.');
    return ok({
      onboardings: ONBOARDINGS.filter((o) => o.org === p.sesion.orgId).map(({ org, cliente: _, ...o }) => o),
      deN8n: p.sesion.orgId === O.p ? DE_N8N : [],
    });
  },
  'GET /api/panel-mcp/onboardings/ficha': (p) => {
    if (esCliente(p)) return sinPermiso('Las fichas las ven ARIA y la administración de la empresa.');
    const { n8n, contactoId } = p.consulta ?? {};
    const f = n8n ? DE_N8N.find((x) => x.id === n8n) : onboardingDe(p, contactoId);
    return f ? ok({ html: fichaDe('ficha_2', f.lead).html }) : rechazo(404, 'no_encontrado');
  },
  'GET /api/panel-mcp/onboardings/pendientes': (p) =>
    esCliente(p) ? sinPermiso('Esto lo ven ARIA y la administración de la empresa.') : ok({ pendientes: pendientesDe(p).map(({ org, ...x }) => x) }),
  // Quien ya activó recibe la dirección de su Welcome; los demás, el enlace para elegir su contraseña.
  'POST /api/panel-mcp/onboardings/enlace': (p) => {
    if (esCliente(p)) return sinPermiso('Esto lo hacen ARIA y la administración de la empresa.');
    const x = pendientesDe(p).find((y) => y.contactoId === p.cuerpo?.contactoId);
    if (!x) return rechazo(404, 'no_encontrado');
    return x.estado === 'sin_activar'
      ? ok({ enlace: 'https://app.example/welcome/activar/demo', venceEl: hace(-30), activado: false })
      : ok({ enlace: 'https://app.example/welcome', venceEl: null, activado: true });
  },
  'POST /api/panel-mcp/onboardings/reabrir': (p) => {
    if (esCliente(p)) return sinPermiso('Esto lo hacen ARIA y la administración de la empresa.');
    const o = onboardingDe(p, p.cuerpo?.contactoId);
    if (p.cuerpo?.agenda === true) {
      const habia = o?.agendado === true;
      if (habia) o.agendado = false;
      return ok({ permitido: habia, texto: habia ? 'Listo: si su cita ya no está en pie, vuelve a ver el calendario en su Welcome.' : 'No había una llamada agendada.' });
    }
    if (!o || o.reabierto) return ok({ reabierto: false, texto: 'No hay nada que reabrir: todavía no lo envió, o ya está reabierto.' });
    o.reabierto = true;
    const suyo = welcomeDe(o.cliente);
    if (suyo) suyo.reabierto = true;
    return ok({ reabierto: true });
  },
  // Cada fila responde distinto: sin acceso sigue igual; sin intentar avisa que hay que esperar; la que falló se escribe,
  // salvo la de «Rosa Quintero», que vuelve a fallar.
  'POST /api/panel-mcp/onboardings/reintentar': (p) => {
    if (esCliente(p)) return sinPermiso('Esto lo hacen ARIA y la administración de la empresa.');
    const o = onboardingDe(p, p.cuerpo?.contactoId);
    if (!o) return rechazo(404, 'no_encontrado');
    if (o.resultado === 'escrito' || o.resultado === null) {
      return ok({ reintentado: false, texto: 'No hay nada que reintentar: ya quedó escrito, o se intentó hace menos de un minuto.' });
    }
    if (o.resultado === 'fallo' && o.contactoId !== id(5013)) Object.assign(o, { resultado: 'escrito', motivo: null, researchDisparado: true });
    return ok({ reintentado: true, ghl: o.resultado });
  },

  'GET /api/panel-mcp/clientes': (p) => {
    if (esCliente(p)) return sinPermiso('La lista de clientes la ven ARIA y la empresa.');
    const empresas = () => organizaciones.filter((o) => !o.esPrincipal).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map((o) => ({
      orgId: o.id, nombre: o.nombre, activa: o.activa, avance: avanceDe(o.id),
      clientes: o.id === O.c ? clientesDeLaClinica().map((c) => ({ cuentaId: c.id, nombre: c.nombre, pausado: c.pausado, avance: c.avance })) : [],
    }));
    return ok({ clientes: p.sesion.orgId === O.c ? clientesDeLaClinica() : [], ...(p.persona === 'aria' && p.sesion.orgId === O.p && p.consulta?.avance === 'empresas' ? { empresas: empresas() } : {}) });
  },

  'GET /api/panel-mcp/aria/documentos': soloAria((p) => {
    const { orgId } = p.sesion;
    const cuentas = cuentasDe(orgId);
    const cuentaId = cuentas.find((c) => c.id === p.consulta?.cuentaId)?.id ?? null;
    return ok({
      agentes: AGENTES,
      documentos: DOCUMENTOS.filter((x) => !x.orgId || (x.orgId === orgId && (!x.cuentaId || x.cuentaId === cuentaId))).map(delPanel),
      empresa: { id: orgId, nombre: nombreDeLaEmpresa(orgId) },
      cuentas,
      cuentaId,
    });
  }),
  'POST /api/panel-mcp/aria/documentos': soloAria((p) => {
    const { agente, tipo, nombre, alcance, contenido, versionEsperada = null, nota } = p.cuerpo ?? {};
    if (!agente || !tipo || !nombre || typeof contenido !== 'string') return rechazo(400, 'peticion_invalida', 'Faltan el agente, el tipo, el nombre o el contenido.');
    if (!contenido.trim()) return rechazo(400, 'peticion_invalida', 'El archivo está vacío.');
    const orgId = alcance === 'base' ? null : p.sesion.orgId;
    const cuentaId = alcance === 'cuenta' ? p.cuerpo.cuentaId : null;
    let doc = DOCUMENTOS.find((x) => x.agente === agente && x.tipo === tipo && x.nombre === nombre && x.orgId === orgId && x.cuentaId === cuentaId);
    const vigente = doc?.versiones[0]?.numero ?? null;
    if (vigente !== versionEsperada) {
      return rechazo(409, 'version_desactualizada', `Alguien subió otra versión mientras tanto (la vigente es la ${vigente}). Vuelve a cargar y revisa.`);
    }
    if (!doc) DOCUMENTOS.push((doc = documento(agente, tipo, nombre, [], { orgId, cuentaId })));
    return creado(agregar(doc, contenido, { nota: nota ?? null }));
  }),
  'GET /api/panel-mcp/aria/documentos/[id]': soloAria((p) => {
    const doc = DOCUMENTOS.find((x) => x.id === p.partes.id);
    return ok({ versiones: (doc?.versiones ?? []).map(({ contenido, ...x }) => ({ ...x, bytes: bytesDe(contenido) })) });
  }),
  'DELETE /api/panel-mcp/aria/documentos/[id]': soloAria((p) => {
    const doc = DOCUMENTOS.find((x) => x.id === p.partes.id && !x.borrado);
    if (!doc) return rechazo(404, 'no_encontrado');
    doc.borrado = true;
    return ok({ borrado: true });
  }),

  'GET /api/panel-mcp/aria/versiones/[id]': conVersion(({ doc, ver }) =>
    ok({ id: ver.id, numero: ver.numero, contenido: ver.contenido, estado: ver.estado, documento_id: doc.id, agente: doc.agente, tipo: doc.tipo, nombre: doc.nombre, partes: partesDe(ver.contenido) })),
  'POST /api/panel-mcp/aria/versiones/[id]': conVersion(({ doc, ver }) => ok(agregar(doc, ver.contenido, { origen: 'restauracion' }))),
  'PATCH /api/panel-mcp/aria/versiones/[id]': conVersion(({ doc, ver }) => {
    if (ver.estado !== 'borrador') return rechazo(400, 'peticion_invalida', 'Esa versión ya está publicada.');
    if (doc.versiones[0] !== ver) return rechazo(409, 'version_desactualizada', `Hay una versión más nueva (la ${doc.versiones[0].numero}): publicar este borrador no cambiaría lo que recibe el agente.`);
    ver.estado = 'publicada';
    doc.borrado = false;
    return ok({ documentoId: doc.id, version: ver.numero });
  }),
};
