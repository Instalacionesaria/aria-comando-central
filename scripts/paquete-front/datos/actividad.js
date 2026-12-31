// Actividad de los agentes, clientes de la barra, e instrucciones y skills. Todo inventado.
import { CUENTA, ORG, USUARIO, hace, id, ok, rechazo } from './comun.js';
import { organizaciones } from './personas.js';

const O = { p: ORG.principal.id, c: ORG.clinica.id };
const C = { p: CUENTA.principal.id, c: CUENTA.clinica.id, n: CUENTA.norte.id, l: CUENTA.lago.id };
const creado = (cuerpo) => ({ ...ok(cuerpo), estado: 201 });
const sinPermiso = (detalle) => rechazo(403, 'sin_permiso', detalle);
const esCliente = (p) => p.persona === 'comprador';

// ── Las fichas ──
const TITULOS = { sales_assistant: 'Preparación de la llamada', sales_coach: 'Lectura de la llamada', brief: 'Ficha de cliente 1', research: 'Investigación de mercado', estratega: 'Estrategia', ficha_2: 'Ficha de cliente 2' };
const limpio = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const ficha = (agente, lead) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${TITULOS[agente]}</title><style>
@page{size:A4;margin:16mm}body{margin:0;padding:32px;font:15px/1.55 system-ui,sans-serif;color:#1d2433;background:#fff}
header{border-bottom:3px solid #3b5bdb;padding-bottom:14px;margin-bottom:22px}small{color:#667;text-transform:uppercase;letter-spacing:.08em}
h1{margin:4px 0;font-size:26px}h2{font-size:17px;margin:24px 0 6px}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.g div{background:#f3f5fb;border-radius:10px;padding:12px}.g b{display:block;font-size:20px}</style></head><body>
<header><small>${TITULOS[agente]}</small><h1>${limpio(lead ?? 'Sin lead')}</h1>Documento de ejemplo con datos inventados.</header>
<div class="g"><div><b>12</b>consultas al mes</div><div><b>3</b>servicios</div><div><b>45 %</b>por recomendación</div></div>
<h2>Resumen</h2><p>Un negocio de servicios que atiende con cita y quiere llenar los días de menor demanda. Hoy responde los mensajes a mano y pierde parte de los que llegan fuera de horario.</p>
<h2>Lo que le preocupa</h2><ul><li>No sabe qué anuncio trae a sus mejores clientes.</li><li>El seguimiento depende de una sola persona.</li><li>Los precios se explican tarde.</li></ul>
<h2>Siguiente paso</h2><p>Ordenar la agenda, medir las respuestas y probar un mensaje nuevo durante dos semanas.</p></body></html>`;

// ── Las corridas ──
const V = 'instrucciones@v4';
let n = 0;
const corrida = (org, cuentaId, agente, estado, lead, dias, horas, error = null, conFicha = estado === 'lista', version = V) => ({
  org, id: id(4000 + ++n), cuentaId, agente, estado, lead, abiertaEl: hace(dias, horas), terminadaEl: estado === 'abierta' ? null : hace(dias, horas - 0.1), error, version, conFicha,
});
const LARGO = 'El agente no pudo leer la página del negocio: la dirección respondió con un error después de tres intentos y la búsqueda tampoco devolvió resultados. La corrida se cerró sin guardar la ficha; revisa la dirección cargada en el lead y vuelve a poner la etiqueta para repetirla.';
const CORRIDAS = [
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
  corrida(O.p, C.p, 'estratega', 'lista', 'Olga Santamaría', 8, 2),
  corrida(O.c, C.c, 'sales_assistant', 'lista', 'Ciro Valdeón', 0, 4),
  corrida(O.c, C.c, 'sales_assistant', 'fallida', 'Nuria Campos', 1, 0, 'La conexión con la subcuenta se cortó.'),
  corrida(O.c, C.c, 'sales_coach', 'lista', 'Lucía Ferrer', 6, 0, null, false),
  corrida(O.c, C.c, 'brief', 'lista', 'Lucía Ferrer', 5, 6),
  corrida(O.c, C.c, 'brief', 'cancelada', 'Andrés Molina', 7, 0, 'Se quitó la etiqueta mientras corría.'),
  corrida(O.c, C.c, 'research', 'abierta', 'Lucía Ferrer', 0, 0.5),
  corrida(O.c, C.n, 'sales_assistant', 'abierta', 'Paula Rey', 0, 0.3),
  corrida(O.c, C.n, 'sales_assistant', 'lista', 'Hugo Serrano', 1, 3),
  corrida(O.c, C.n, 'sales_coach', 'lista', 'Hugo Serrano', 1, 1),
  corrida(O.c, C.n, 'brief', 'fallida', 'Hugo Serrano', 0, 20, 'Faltan datos del formulario para escribir la ficha.'),
  corrida(O.c, C.l, 'sales_assistant', 'lista', 'Elisa Fuentes', 4, 0),
];
/** Las que hubo además de las listadas: [total, fallidas]. */
const DE_ANTES = { [C.p]: { sales_assistant: [1284, 37], sales_coach: [212, 0], brief: [46, 1] }, [C.c]: { sales_assistant: [63, 2] } };

/** Las del panel que se mira: las de un cliente, o las de la empresa sin las de sus compradores. */
const cuentaDelPanel = (p) => {
  if (p.sesion.cuentaId) return p.sesion.cuentaId;
  if (esCliente(p)) return C.n;
  return { [O.p]: C.p, [O.c]: C.c }[p.sesion.orgId] ?? null;
};

// ── Los Welcome enviados (la ficha de cliente 2) ──
const onboarding = (num, org, cuentaId, lead, dias, resultado, researchDisparado, motivo = null, reabierto = false, cliente = null) => ({
  org, cliente, contactoId: id(num), cuentaId, lead, enviadoEl: hace(dias, 2), resultado, researchDisparado, motivo, reabierto,
});
const ONBOARDINGS = [
  onboarding(5001, O.p, C.p, 'Tomás Rivas', 1, 'escrito', true),
  onboarding(5002, O.p, C.p, 'Centro de Rehabilitación y Bienestar Integral Los Almendros', 2, 'fallo', false, 'GHL rechazó los campos'),
  onboarding(5003, O.p, C.p, 'Olga Santamaría', 9, 'escrito', true, null, true),
  onboarding(5004, O.p, C.p, null, 12, null, false),
  onboarding(5011, O.c, C.c, 'Nicolás Peña', 1, 'escrito', true, null, false, C.l),
  onboarding(5012, O.c, C.c, 'Andrés Molina', 3, 'sin_acceso', false, 'La cuenta no tiene token cargado'),
  onboarding(5013, O.c, C.c, 'Rosa Quintero', 6, 'fallo', false, 'GHL no puso la etiqueta'),
  onboarding(5014, O.c, C.c, 'Emilio Prats', 10, 'escrito', true, null, true, id(107)),
];
const DE_N8N = [
  { id: id(5101), lead: 'Gabriel Montes', negocio: 'Taller Montes', hechaEl: hace(40) },
  { id: id(5102), lead: null, negocio: null, hechaEl: null },
];
const onboardingDe = (p, contactoId) => ONBOARDINGS.find((o) => o.org === p.sesion.orgId && o.contactoId === contactoId);

// ── Los clientes de la empresa: uno por cada estado del Welcome ──
const cliente = (cuentaId, nombre, welcome, enviado = null, pausado = false) => ({
  id: cuentaId, nombre, pausado, activadoEl: welcome === 'sin_welcome' ? null : hace(14), welcome, enviadoEl: enviado === null ? null : hace(enviado, 2),
});
const CLIENTES = [
  cliente(C.n, CUENTA.norte.nombre, 'en_curso'),
  cliente(C.l, CUENTA.lago.nombre, 'enviado', 1),
  cliente(CUENTA.cumbre.id, CUENTA.cumbre.nombre, 'sin_empezar'),
  cliente(CUENTA.brisa.id, CUENTA.brisa.nombre, 'reabierto', 10),
];

// ── Las instrucciones y skills ──
const AGENTES = [['sales_assistant', 'Sales Assistant'], ['sales_coach', 'Sales Coach'], ['brief', 'Brief Agent'], ['research', 'Research'], ['estratega', 'Estratega'], ['adaptador', 'Adaptador (la guía de la entrevista)']].map(([clave, nombre]) => ({ clave, nombre }));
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
    return ok({ corridas: suyas.map(({ org, ...c }) => c), totales });
  },
  'GET /api/panel-mcp/corridas/[id]/ficha': (p) => {
    const c = CORRIDAS.find((x) => x.id === p.partes.id && x.conFicha);
    return c ? ok({ html: ficha(c.agente, c.lead) }) : rechazo(404, 'no_encontrado');
  },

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
    return f ? ok({ html: ficha('ficha_2', f.lead) }) : rechazo(404, 'no_encontrado');
  },
  'POST /api/panel-mcp/onboardings/reabrir': (p) => {
    if (esCliente(p)) return sinPermiso('Esto lo hacen ARIA y la administración de la empresa.');
    const o = onboardingDe(p, p.cuerpo?.contactoId);
    if (!o || o.reabierto) return ok({ reabierto: false, texto: 'No hay nada que reabrir: todavía no lo envió, o ya está reabierto.' });
    o.reabierto = true;
    const suyo = CLIENTES.find((c) => c.id === o.cliente);
    if (suyo) suyo.welcome = 'reabierto';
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
    return ok({ clientes: p.sesion.orgId === O.c ? CLIENTES.map((c) => ({ ...c })) : [] });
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
