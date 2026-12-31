// Datos de ejemplo de «Conexiones e integraciones» y de la pantalla «Conectar ARIA MCP». TODO ES INVENTADO.
//
// Para ver más estados:
//   · un token con la palabra «mal» deja la prueba rechazada; uno con «lento», sin respuesta;
//   · la subcuenta «ocupada» ya la usa otra empresa;
//   · el pedido de conexión «vencido» no abre.

import { CUENTA, CUENTA_DE, ORG, USUARIO, esCliente, hace, id, ok, rechazo } from './comun.js';

const AGENTES = [
  ['sales_assistant', 'Sales Assistant'],
  ['sales_coach', 'Sales Coach'],
  ['brief', 'Brief Agent'],
  ['research', 'Research'],
  ['estratega', 'Estratega'],
  ['funnel_builder', 'Funnel Builder'],
  ['copywriter', 'Copywriter'],
];
const TODOS = AGENTES.map(([clave]) => clave);

const TEXTO = {
  activa: null,
  ausente: 'Falta conectar esta integración',
  vencida: 'La conexión venció. Hay que volver a autorizarla',
  revocada: 'El acceso fue revocado desde el panel del servicio',
  ilegible: 'La credencial está cargada pero el servidor no puede leerla. Hay que volver a cargarla.',
};

// ─── El estado, que cambia durante la visita ─────────────────────────────────

/** Una cuenta con todo por conectar; `datos` pone lo que ya tiene. */
const nueva = (orgId, cuenta, datos = {}) => ({
  ...cuenta,
  orgId,
  esPorOmision: false,
  token: 'ausente',
  prueba: 'ok',
  subcuenta: null,
  aviso: false,
  pagina: null,
  // El de la llamada de inicio: sólo la cuenta de la empresa lo tiene.
  calendario: null,
  fathom: 'ausente',
  sufijo: null,
  // Lo que cuenta «Revisar».
  campos: 0,
  faltan: ['Objetivo principal', 'Ingresos mensuales', 'Horario de atención'],
  cuadrante: 0,
  llamadas: 0,
  onboardings: 0,
  sinEscribir: 0,
  ...datos,
});

const cuentas = [
  nueva(ORG.principal.id, CUENTA.principal, {
    esPorOmision: true, token: 'activa', subcuenta: 'demoPlataforma01', aviso: true, pagina: 'https://agenda.plataforma.example/', calendario: 'https://agenda.plataforma.example/llamada-de-inicio',
    campos: 148, faltan: [], cuadrante: 212, onboardings: 6,
  }),
  nueva(ORG.clinica.id, CUENTA.clinica, {
    esPorOmision: true, token: 'activa', subcuenta: 'demoHorizonte02', pagina: 'https://citas.horizonte.example/primera-consulta',
    campos: 96, faltan: ['Horario de atención'], cuadrante: 37, onboardings: 4, sinEscribir: 1,
  }),
  nueva(ORG.clinica.id, CUENTA.norte, {
    token: 'vencida', subcuenta: 'demoNorte03', fathom: 'activa', sufijo: 'NORTE',
    pagina: 'https://www.norte.example/agenda-tu-evaluacion-inicial/consultorio-norte?origen=campania-de-primavera&formulario=completo',
    campos: 88, faltan: [], cuadrante: 9, llamadas: 3,
  }),
  nueva(ORG.clinica.id, CUENTA.lago),
  nueva(ORG.estudio.id, CUENTA.estudio, { esPorOmision: true, token: 'revocada', subcuenta: 'demoMarea05', aviso: true, fathom: 'ilegible', sufijo: 'MAREA', campos: 54 }),
];

/** `fallaEn`: el agente cuya última llamada falló. No viaja. */
const conexion = (n, cuenta, datos) => ({
  id: id(n),
  cuentaId: cuenta.id,
  persona: 'ARIA',
  porLaPlataforma: true,
  cliente: 'GoHighLevel',
  creadaEl: hace(20),
  ultimoUsoEl: null,
  estado: 'viva',
  motivo: null,
  agentes: [],
  ultimoError: null,
  reemplazada: false,
  fallaEn: null,
  ...datos,
});

const VENCIO = 'Sus tokens vencieron sin uso. Vuelve a conectar el ARIA MCP desde GoHighLevel.';
let conexiones = [
  conexion(3001, CUENTA.principal, { persona: USUARIO.aria.nombre, porLaPlataforma: false, creadaEl: hace(12), ultimoUsoEl: hace(0, 1), agentes: TODOS }),
  conexion(3002, CUENTA.principal, { persona: USUARIO.aria.nombre, porLaPlataforma: false, creadaEl: hace(64), ultimoUsoEl: hace(41), estado: 'vencida', motivo: VENCIO, reemplazada: true }),
  conexion(3003, CUENTA.clinica, {
    creadaEl: hace(9), ultimoUsoEl: hace(0, 3), agentes: ['brief', 'sales_assistant', 'sales_coach'], fallaEn: 'sales_coach',
    ultimoError: { herramienta: 'abrir_corrida', codigo: 'contacto_no_encontrado', el: hace(0, 3) },
  }),
  conexion(3004, CUENTA.norte, {
    persona: 'Inés Robles', porLaPlataforma: false, creadaEl: hace(33), ultimoUsoEl: hace(6), estado: 'cortada', agentes: ['sales_assistant', 'research'],
    motivo: 'Inés Robles, que la aprobó, está desactivada. Vuelve a conectar con otra persona.',
  }),
  conexion(3005, CUENTA.estudio, { creadaEl: hace(75), estado: 'vencida', motivo: VENCIO }),
];
let siguiente = 3100;

// ─── Qué cuentas se ven y quién puede ────────────────────────────────────────

/** La cuenta guardada; una que nació durante la visita entra vacía. */
function cuentaDe(orgId, cuentaId, nombre, esPorOmision) {
  let c = cuentas.find((x) => x.orgId === orgId && (cuentaId ? x.id === cuentaId : x.esPorOmision));
  if (!c) cuentas.push((c = nueva(orgId, { id: cuentaId ?? orgId, nombre }, { esPorOmision })));
  return c;
}

/** La cuenta que muestra el panel: la del cliente que se mira, o la de la empresa. */
function delPanel(p) {
  const { persona, sesion } = p;
  if (esCliente(p)) return cuentaDe(ORG.clinica.id, CUENTA_DE[persona].id, CUENTA_DE[persona].nombre, false);
  return sesion.cuentaId ? cuentaDe(sesion.orgId, sesion.cuentaId, 'Cliente nuevo', false) : cuentaDe(sesion.orgId, null, 'Empresa nueva', true);
}
const laPedida = (p) => {
  const c = delPanel(p);
  return p.cuerpo?.cuentaId === c.id ? c : null;
};
const vivasDe = (c) => conexiones.filter((x) => x.cuentaId === c.id && x.estado === 'viva');

const NO_ESTA = () => rechazo(404, 'no_encontrado');
const SIN_PERMISO = () => rechazo(403, 'sin_permiso');
const MAL = (detalle) => rechazo(400, 'peticion_invalida', detalle);
const DEL_PRINCIPAL = 'Las credenciales del cliente principal son las de la empresa.';

// ─── Guardar ─────────────────────────────────────────────────────────────────

/** Guarda token, subcuenta y Fathom. Devuelve el rechazo, o `null` si quedó guardado. */
function guardar(c, cuerpo = {}, conPrueba = false) {
  const campos = ['crmToken', 'crmCuentaId', 'fathomSecreto', 'fathomSufijo'].filter((k) => cuerpo[k] !== undefined);
  if (campos.length === 0) return MAL('No vino ningún campo conocido. Nada se guardó.');
  for (const k of campos) if (cuerpo[k] !== null && !String(cuerpo[k]).trim()) return MAL(`El campo ${k} llegó vacío. Para quitarlo, null.`);
  const { crmToken, crmCuentaId, fathomSecreto, fathomSufijo } = cuerpo;
  if (crmCuentaId && !/^[A-Za-z0-9_-]{1,100}$/.test(crmCuentaId)) return MAL('Esa subcuenta no tiene forma de location ID de GoHighLevel.');
  if (fathomSecreto && !/whsec_\S/.test(fathomSecreto)) return MAL('El secreto de Fathom empieza con whsec_: cópialo entero desde Fathom.');
  if (fathomSufijo && (fathomSufijo.length > 40 || !/\p{L}/u.test(fathomSufijo))) {
    return MAL('El sufijo es lo que va después del guion en el título (por ejemplo ARIA): hasta 40 caracteres, con letras.');
  }
  if (crmCuentaId === 'ocupada') return rechazo(409, 'subcuenta_en_uso');
  const prueba = /mal/i.test(crmToken ?? '') ? 'rechazado' : /lento/i.test(crmToken ?? '') ? 'sin_respuesta' : 'ok';
  if (conPrueba && crmCuentaId && crmCuentaId !== c.subcuenta) {
    if (!crmToken && c.token === 'ausente') return MAL('Para vincular la subcuenta, pega también su token: con él se comprueba que es tuya.');
    if (prueba === 'rechazado') return MAL('GoHighLevel rechazó ese token para esa subcuenta: es de otra subcuenta, o está mal copiado. No se guardó nada.');
    if (prueba === 'sin_respuesta') return MAL('GoHighLevel no respondió ahora, y sin su respuesta no se puede comprobar la subcuenta. No se guardó nada: vuelve a intentarlo en un momento.');
  }
  if (crmToken !== undefined) Object.assign(c, { token: crmToken ? 'activa' : 'ausente', prueba });
  if (crmCuentaId !== undefined) c.subcuenta = crmCuentaId;
  if (fathomSecreto !== undefined) c.fathom = fathomSecreto ? 'activa' : 'ausente';
  if (fathomSufijo !== undefined) c.sufijo = fathomSufijo;
  return null;
}

/** Lo que se ve de una credencial: el estado, nunca el valor. */
const visible = (estado) => ({
  cargado: estado !== 'ausente',
  estado,
  texto: TEXTO[estado],
  vistaPrevia: estado === 'ausente' || estado === 'ilegible' ? null : '••••demo',
  origen: 'organizacion',
});

const comunes = (c) => ({
  crm: visible(c.token), meta: visible('ausente'), metaCuentaId: null, crmCuentaId: c.subcuenta, crmCalendarioId: null,
  crmDominioReservas: null, crmAgenteUsuarioId: null, avisoSecretoConfigurado: c.aviso, actualizadoEl: hace(2),
});
const deLaEmpresa = (c) => ({
  orgId: c.orgId, activa: true, ...comunes(c), ia: visible('ausente'), pagos: visible('ausente'), tldv: visible('ausente'),
  fathom: visible(c.fathom), fathomSufijo: c.sufijo, pagosComercioId: null,
});
const delCliente = (c) => ({ cuentaId: c.id, esPorOmision: c.esPorOmision, ...comunes(c) });

/** El secreto del aviso, que se muestra una vez. En «Estudio Marea» se ve el aviso de que falta la variable del servidor. */
function generarAviso(c, vista) {
  c.aviso = true;
  const lista = c.id !== CUENTA.estudio.id;
  return ok({ ...vista(c), avisoCabecera: `${lista ? 'demo-cabecera' : 'FALTA_LA_PIMIENTA'}.demo-secreto-del-aviso`, avisoPimientaConfigurada: lista });
}

const laEmpresa = (p) => cuentaDe(p.sesion.orgId, null, 'Empresa nueva', true);
/** Las rutas de administración de una cuenta: con permiso y dentro de la empresa que se mira. */
function administrada(p, seguir) {
  if (esCliente(p)) return SIN_PERMISO();
  const c = cuentas.find((x) => x.id === p.partes.id && x.orgId === p.sesion.orgId);
  return c ? seguir(c) : NO_ESTA();
}

// ─── Las pruebas y la revisión ───────────────────────────────────────────────

function probar(c) {
  const falta = { ausente: 'No hay token cargado.', vencida: 'El token está vencido: vuelve a cargarlo.', revocada: 'El token fue revocado: vuelve a cargarlo.' }[c.token];
  if (falta) return { resultado: 'falta', texto: falta };
  if (!c.subcuenta) return { resultado: 'falta', texto: 'Falta la subcuenta (location).' };
  return {
    ok: { resultado: 'ok', texto: `GoHighLevel respondió: subcuenta «${c.nombre}».` },
    rechazado: { resultado: 'rechazado', texto: 'GoHighLevel rechazó el token para esta subcuenta: es de otra subcuenta, de agencia, o está mal copiado. Vuelve a cargarlo.' },
    sin_respuesta: { resultado: 'sin_respuesta', texto: 'GoHighLevel no respondió ahora. Vuelve a probar en un momento: no es un problema del token.' },
  }[c.prueba];
}

/** Lo mismo desde la lista de empresas: una sola respuesta para la misma cuenta. */
export function revisionDe(orgId, cuentaId) {
  const c = cuentaDe(orgId, cuentaId, 'Cuenta nueva', cuentaId === null);
  return { cuentaId: c.id, requisitos: requisitosDe(c) };
}

function requisitosDe(c) {
  const lista = [];
  const poner = (clave, nombre, bien, texto, aMano) => lista.push({ clave, nombre, ok: bien, texto, ...(aMano ? { aMano: true } : {}) });
  const conFathom = c.orgId !== ORG.principal.id;
  const suyas = conexiones.filter((x) => x.cuentaId === c.id);
  const [viva] = vivasDe(c);
  const prueba = probar(c);

  poner('campos', 'Catálogo de campos de la subcuenta', c.campos > 0, c.campos > 0 ? `Leído: ${c.campos} campos.` : 'Todavía no se leyó. Llega con la primera sincronización, una vez cargado el token.');
  poner('formulario', 'Campos del formulario y del setter', c.faltan.length === 0, c.faltan.length === 0 ? 'Están los 12.' : `Faltan ${c.faltan.length} de 12: ${c.faltan.join(', ')}. Sin ellos, el Sales Assistant no tiene qué leer del lead.`);
  poner('cuadrante', 'Leads con cuadrante', c.cuadrante > 0, c.cuadrante > 0 ? `${c.cuadrante} en los últimos 30 días.` : 'Ningún lead con cuadrante en 30 días: revisa el workflow que califica (el «calificador» del snapshot).');
  poner('token', 'Token de GoHighLevel', prueba.resultado === 'ok', {
    ok: `Abre la subcuenta «${c.nombre}».`,
    falta: 'Falta cargar el token o la subcuenta (paso 1 de Conexiones).',
    rechazado: 'GoHighLevel rechazó el token para esta subcuenta. Vuelve a cargarlo (paso 1 de Conexiones).',
    sin_respuesta: 'GoHighLevel no respondió ahora. Vuelve a revisar en un momento.',
  }[prueba.resultado]);
  poner('mcp', 'Conexión del ARIA MCP', Boolean(viva), viva
    ? `Viva${viva.agentes.length ? `, la usan ${viva.agentes.length} agente(s)` : ''}.`
    : suyas.length ? `Hay ${suyas.length} conexión(es), ninguna viva: mira el paso 1 de Conexiones.` : 'Ninguna: conecta el ARIA MCP en tus agentes (paso 3 de Conexiones).');
  if (conFathom) {
    poner('fathom', c.esPorOmision ? 'Fathom de la empresa' : 'Fathom', c.fathom === 'activa' && c.llamadas > 0, c.fathom !== 'activa'
      ? 'Falta cargar el secreto de su webhook (Conexiones › Fathom y Apify).'
      : c.llamadas ? `${c.llamadas} llamada(s) de venta guardadas en 30 días.` : 'Conectado, pero no llegó ninguna grabación en 30 días.');
  }
  if (c.esPorOmision) {
    poner('onboarding', 'Onboarding de los compradores', c.onboardings > 0 && c.sinEscribir === 0, c.onboardings === 0
      ? 'Ningún comprador lo llenó todavía. El enlace lo pone el Brief en la ficha de cliente.'
      : c.sinEscribir
        ? `${c.onboardings} enviado(s); ${c.sinEscribir} no quedaron escritos en GoHighLevel: míralos en Escala › Form de onboarding y reinténtalos.`
        : `${c.onboardings} enviado(s), todos escritos en GoHighLevel.`);
  } else {
    poner('research', 'El arranque del Research', false, 'Se hace a mano: cuando esté la ficha del Brief, agrega la etiqueta research-iniciar al contacto en GoHighLevel. El Estratega arranca solo después.', true);
  }
  if (conFathom) poner('apps', 'Las apps de cada agente en GoHighLevel', false, 'Se revisa a mano: en cada agente, el ARIA MCP conectado; en el Research, también la app de Apify con su token.', true);
  return lista;
}

/** El enlace de la página, normalizado, o `{ error }`. */
function leerEnlace(valor) {
  const limpio = (valor ?? '').trim();
  if (!limpio) return { enlace: null };
  if (/\s/.test(limpio)) return { error: 'El enlace no puede tener espacios.' };
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(limpio) ? limpio : `https://${limpio}`);
    if (url.protocol !== 'https:') return { error: 'El enlace tiene que empezar con https://.' };
    if (url.hostname.includes('.')) return { enlace: url.toString() };
  } catch {
    // Cae en el mismo mensaje.
  }
  return { error: 'Eso no parece un enlace. Pega la dirección completa de la página.' };
}

// ─── Las rutas ───────────────────────────────────────────────────────────────

export default {
  'GET /api/panel-mcp/agentes': (p) => {
    const vivas = vivasDe(delPanel(p));
    const estado = (clave) => {
      if (vivas.length === 0) return 'falta_conectar';
      if (vivas.some((x) => x.fallaEn === clave)) return 'con_errores';
      return vivas.some((x) => x.agentes.includes(clave)) ? 'activo' : 'sin_actividad';
    };
    return ok({ agentes: AGENTES.map(([clave, nombre]) => ({ clave, nombre, estado: estado(clave) })) });
  },

  'POST /api/panel-mcp/requisitos': (p) => {
    const c = laPedida(p);
    return c ? ok({ cuentaId: c.id, requisitos: requisitosDe(c) }) : NO_ESTA();
  },

  'GET /api/panel-mcp/integracion': (p) => {
    const c = delPanel(p);
    const fathom = (parametro, valor) => ({ estado: c.fathom, sufijo: c.sufijo, direccion: `https://app.example/webhook-de-ejemplo?${parametro}=${valor}&clave=demo` });
    return ok({
      integraciones: [{ cuentaId: c.id, nombre: c.nombre, esPorOmision: c.esPorOmision, estado: c.token, texto: TEXTO[c.token], subcuenta: c.subcuenta, avisoDelCrm: c.aviso, puedeEditar: true }],
      fathom: c.esPorOmision && c.orgId !== ORG.principal.id ? fathom('empresa', c.orgId) : null,
      fathomDeClientes: c.esPorOmision ? [] : [{ cuentaId: c.id, nombre: c.nombre, ...fathom('cuenta', c.id) }],
      puedeEditar: true,
    });
  },
  'PUT /api/panel-mcp/integracion': (p) => {
    const c = laPedida(p);
    if (!c) return NO_ESTA();
    if (c.esPorOmision) return rechazo(409, 'cliente_principal', 'La integración de la empresa se carga con sus credenciales.');
    return guardar(c, p.cuerpo, p.persona !== 'aria') ?? ok({ guardado: true });
  },
  'POST /api/panel-mcp/integracion/probar': (p) => {
    const c = laPedida(p);
    return c ? ok(probar(c)) : NO_ESTA();
  },

  'GET /api/panel-mcp/conexiones': (p) => {
    const c = delPanel(p);
    const suyas = conexiones.filter((x) => x.cuentaId === c.id);
    return ok({ conexiones: suyas.map(({ fallaEn, ...x }) => ({ ...x, cuenta: c.nombre, subcuenta: c.subcuenta })) });
  },
  'DELETE /api/panel-mcp/conexiones/[id]': (p) => {
    const c = delPanel(p);
    if (!conexiones.some((x) => x.id === p.partes.id && x.cuentaId === c.id)) return NO_ESTA();
    conexiones = conexiones.filter((x) => x.id !== p.partes.id);
    return ok({ desconectada: true });
  },

  'GET /api/panel-mcp/captacion': (p) => {
    const c = delPanel(p);
    return ok({ paginas: [{ cuentaId: c.id, nombre: c.nombre, esPorOmision: c.esPorOmision, enlace: c.pagina, conCalendario: c.esPorOmision, calendario: c.calendario, puedeEditar: true }], puedeEditar: true });
  },
  'PATCH /api/panel-mcp/captacion': (p) => {
    const que = p.cuerpo?.calendario === undefined ? 'enlace' : 'calendario';
    const leido = leerEnlace(p.cuerpo?.[que]);
    if (leido.error) return MAL(leido.error);
    const c = laPedida(p);
    if (!c) return NO_ESTA();
    c[que === 'calendario' ? 'calendario' : 'pagina'] = leido.enlace;
    return ok({ enlace: leido.enlace });
  },

  // Las credenciales de la empresa: el cliente final no las ve.
  'GET /api/admin/credenciales': (p) => (esCliente(p) ? SIN_PERMISO() : ok(deLaEmpresa(laEmpresa(p)))),
  'PUT /api/admin/credenciales': (p) => {
    if (esCliente(p)) return SIN_PERMISO();
    const c = laEmpresa(p);
    return guardar(c, p.cuerpo) ?? ok(deLaEmpresa(c));
  },
  'POST /api/admin/credenciales': (p) => (esCliente(p) ? SIN_PERMISO() : generarAviso(laEmpresa(p), deLaEmpresa)),

  'GET /api/admin/cuentas/[id]/conexion': (p) => administrada(p, (c) => ok(delCliente(c))),
  'PUT /api/admin/cuentas/[id]/conexion': (p) =>
    administrada(p, (c) => (c.esPorOmision ? rechazo(409, 'cliente_principal', DEL_PRINCIPAL) : (guardar(c, { crmToken: p.cuerpo?.crmToken }) ?? ok(delCliente(c))))),
  'POST /api/admin/cuentas/[id]/conexion': (p) =>
    administrada(p, (c) => (c.esPorOmision ? rechazo(409, 'cliente_principal', DEL_PRINCIPAL) : generarAviso(c, delCliente))),
  'PATCH /api/admin/cuentas/[id]/vinculo': (p) => {
    if (p.persona !== 'aria') return SIN_PERMISO();
    const c = cuentas.find((x) => x.id === p.partes.id && x.orgId === (p.cuerpo?.orgId ?? p.sesion.orgId));
    if (!c) return NO_ESTA();
    if (c.esPorOmision) return rechazo(409, 'cliente_principal', DEL_PRINCIPAL);
    const { crmCuentaId, esPrueba } = p.cuerpo ?? {};
    if (crmCuentaId === undefined) return esPrueba === undefined ? MAL('No hay ningún cambio que guardar.') : ok({ vinculado: true });
    return guardar(c, { crmCuentaId }) ?? ok({ vinculado: true, aviso: 'Si este cliente tenía algo elegido de su subcuenta anterior, revísalo en su Conexión.' });
  },

  // La pantalla que abre GoHighLevel al conectar. A la administración de una empresa le pide el segundo factor.
  'GET /api/oauth/pedido/[id]': (p) => {
    if (p.partes.id === 'vencido') return rechazo(404, 'no_encontrado', 'El pedido de conexión venció o ya se usó. Vuelve a conectar desde GoHighLevel.');
    const c = delPanel(p);
    const org = Object.values(ORG).find((o) => o.id === c.orgId);
    return ok({
      cliente: 'GoHighLevel',
      retorno: 'crm.example',
      cuentas: c.subcuenta ? [{ id: c.id, nombre: c.nombre, subcuenta: c.subcuenta }] : [],
      pideCodigo: p.persona === 'empresa',
      empresa: org?.nombre ?? c.nombre,
      aNombreDelCliente: p.persona === 'aria' && c.orgId !== ORG.principal.id,
    });
  },
  'POST /api/oauth/aprobar': (p) => {
    const { pedido, codigo } = p.cuerpo ?? {};
    if (!pedido || !p.cuerpo.cuentaId) return MAL('Falta el pedido o la cuenta.');
    const c = laPedida(p);
    if (!c?.subcuenta) return rechazo(404, 'no_encontrado', 'Esa cuenta no la puedes conectar: no es tuya o no tiene su subcuenta de GoHighLevel.');
    if (p.persona === 'empresa' && !/^\d{6}$/.test((codigo ?? '').replace(/\s/g, ''))) return rechazo(401, 'credenciales_invalidas', 'El código del segundo factor no es válido.');
    const deAria = p.persona === 'aria' && c.orgId !== ORG.principal.id;
    for (const x of conexiones) if (x.cuentaId === c.id) x.reemplazada = true;
    conexiones.unshift(conexion(siguiente++, c, { persona: deAria ? 'ARIA' : USUARIO[p.persona].nombre, porLaPlataforma: deAria, creadaEl: hace(0) }));
    return ok({ url: 'https://crm.example/volver' });
  },
};
