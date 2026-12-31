// Datos de ejemplo: personas, empresas, preguntas del Welcome, form cliente, Welcome y su activación. Todo inventado.
import { pasosDeLaEmpresa } from '../../../lib/onboarding/preguntasDeLaEmpresa.ts';
import { ORG, CUENTA, CUENTA_DE, USUARIO, esCliente, id, hace, ok, rechazo } from './comun.js';
import { revisionDe } from './conexiones.js';

const SIN_PERMISO = () => rechazo(403, 'sin_permiso');
const NO_ESTA = () => rechazo(404, 'no_encontrado');
const MAL = (detalle) => rechazo(400, 'peticion_invalida', detalle);
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const CLIENTES = [CUENTA.norte, CUENTA.lago, CUENTA.cumbre, CUENTA.brisa, CUENTA.vega];
let siguiente = 900;

// ── Empresas ──
/** Con nombre propio para que la sesión pueda reconocer una empresa creada durante la visita. */
export const organizaciones = [
  empresa(ORG.principal, 'plataforma-demo', { esPrincipal: true, tieneCredencialDeCrm: true, creadaEl: hace(400) }),
  empresa(ORG.clinica, 'clinica-horizonte', { tieneCredencialDeCrm: true, precioMensual: '490.00', creadaEl: hace(120) }),
  empresa(ORG.estudio, 'estudio-marea', { zonaHoraria: 'America/Bogota', creadaEl: hace(20) }),
  empresa({ id: id(4), nombre: 'Inmobiliaria Puerta del Valle y Asociados del Litoral Norte' }, 'puerta-del-valle', { activa: false, zonaHoraria: 'America/Santiago', creadaEl: hace(210) }),
];

function empresa({ id: suId, nombre }, slug, extra = {}) {
  return { id: suId, slug, nombre, activa: true, esPrincipal: false, tieneCredencialDeCrm: false, zonaHoraria: 'America/Lima', precioMensual: null, creadaEl: hace(0), ...extra };
}
const laEmpresa = (orgId) => organizaciones.find((o) => o.id === orgId);

// ── Personas ──
const persona = (quien, orgId, rol, extra = {}) => ({
  id: quien.id, nombre: quien.nombre, email: quien.email ?? null, activo: true, es_admin_principal: false,
  roles: [rol], secciones: rol === 'usuario' ? ['mcp'] : [], limitadoACuentas: false, cuentas: [], orgId, ...extra,
});
const nueva = (n, nombre, email) => ({ id: id(n), nombre, email });
const cliente = (cuentas, extra) => ({ limitadoACuentas: true, secciones: ['mcp', 'welcome'], cuentas: cuentas.map((c) => c.id), ...extra });
const personas = [
  persona(USUARIO.aria, ORG.principal.id, 'superadministrador', { es_admin_principal: true }),
  persona(nueva(210, 'Bruno Salas', 'bruno@plataforma.example'), ORG.principal.id, 'superadministrador'),
  persona(nueva(211, 'Inés Robles', 'ines@plataforma.example'), ORG.principal.id, 'usuario', { activo: false }),
  persona(USUARIO.empresa, ORG.clinica.id, 'administrador', { es_admin_principal: true }),
  persona(nueva(212, 'Camila Duarte', 'camila@horizonte.example'), ORG.clinica.id, 'administrador'),
  persona(nueva(213, 'Maximiliano Fernández de la Torre y Villanueva', 'maximiliano.fernandez.delatorre@horizonte.example'), ORG.clinica.id, 'usuario'),
  persona(nueva(214, 'Recepción', null), ORG.clinica.id, 'usuario', { activo: false }),
  persona(USUARIO.comprador, ORG.clinica.id, 'usuario', cliente([CUENTA.norte])),
  persona(nueva(215, 'Nicolás Peña', 'nicolas@lago.example'), ORG.clinica.id, 'usuario', cliente([CUENTA.norte, CUENTA.lago])),
  persona(nueva(216, 'Sofía Lerma', 'sofia@lago.example'), ORG.clinica.id, 'usuario', cliente([CUENTA.lago], { activo: false })),
  persona(USUARIO.nuevo, ORG.clinica.id, 'usuario', cliente([CUENTA.cumbre])),
  persona(nueva(217, 'Marta Quiroga', 'marta@marea.example'), ORG.estudio.id, 'administrador', { es_admin_principal: true }),
];
const administra = (x) => x.roles.some((r) => r !== 'usuario');

/** Corre `hacer` con la persona de la ruta, dentro de la empresa que se mira. */
const conPersona = (hacer) => (p) => {
  if (esCliente(p)) return SIN_PERMISO();
  const x = personas.find((y) => y.id === p.partes?.id && y.orgId === p.sesion.orgId);
  return x ? hacer(x, p) : NO_ESTA();
};
const esUnoMismo = (x, p) => x.id === USUARIO[p.persona].id;

// ── Preguntas del Welcome, por empresa ──
const ajustes = {
  [ORG.clinica.id]: {
    brief_resenas_google: { oculta: true },
    brief_horas_semana: { oculta: true },
    brief_antiguedad: { etiqueta: '¿Desde cuándo atiendes al público?' },
    brief_capacidad: { etiqueta: '¿Cuántos pacientes nuevos puedes recibir cada mes sin descuidar a los que ya tienes?' },
  },
};
const conPreguntas = (hacer) => (p) => {
  if (esCliente(p)) return rechazo(403, 'sin_permiso', 'Esto lo hacen ARIA y la administración de la empresa.');
  return laEmpresa(p.sesion.orgId)?.esPrincipal !== false ? NO_ESTA() : hacer(p);
};

// ── Form cliente ──
const OBLIGATORIOS = {
  original: ['nombre', 'correo', 'telefono', 'metodo_de_pago'],
  test: ['nombre', 'correo', 'telefono', 'negocio', 'instagram_o_web', 'pais_y_ciudad', 'que_vende', 'a_quien'],
};
const lead = (n, nombre, telefono, dias, conLlamada, conFicha, extra = {}) => ({ id: `demoContacto0${n}`, nombre, telefono, creadoEl: hace(dias), conLlamada, conFicha, compro: false, enviado: 0, ...extra });
const leads = {
  'andrea@leads.example': [
    lead(1, 'Andrea Molina', '+51900000101', 12, true, true),
    lead(2, 'Andrea M.', null, 45, false, true),
    lead(3, 'Consultora Molina y Compañía · contacto de facturación', '+51900000103', 160, false, false),
  ],
  'diego@leads.example': [lead(4, 'Diego Paredes', '+51900000104', 8, true, true, { compro: true })],
  'elena@leads.example': [lead(5, 'Elena Vidal', '+51900000105', 3, true, true, { falla: true })],
};
const telefonoLimpio = (crudo) => {
  const t = crudo.replace(/[\s().-]/g, '').replace(/^00/, '+');
  if (/^9\d{8}$/.test(t)) return `+51${t}`;
  return /^\+[1-9]\d{7,14}$/.test(t) ? t : null;
};

function enviarForm(p) {
  const { cuerpo, sesion } = p;
  if (esCliente(p) || CLIENTES.some((c) => c.id === sesion.cuentaId)) return rechazo(403, 'sin_permiso', 'El formulario de cliente es de la empresa.');
  if (cuerpo?.orgId !== sesion.orgId) return MAL('La empresa que estás mirando cambió en otra pestaña. Recarga la página antes de enviar. No se envió nada.');
  const { modo } = cuerpo;
  if (!OBLIGATORIOS[modo]) return MAL('Falta el tipo de formulario.');
  const r = Object.fromEntries(Object.entries(cuerpo.respuestas ?? {}).map(([k, v]) => [k, String(v ?? '').trim()]));
  const errores = {};
  for (const c of OBLIGATORIOS[modo]) if (!r[c]) errores[c] = 'Falta este dato.';
  if (r.correo && !CORREO.test(r.correo)) errores.correo = 'Revisa el correo.';
  if (r.telefono && !telefonoLimpio(r.telefono)) errores.telefono = 'Escríbelo con el código del país, por ejemplo +51 912 345 678.';
  if (Object.keys(errores).length > 0) return ok({ estado: 'invalido', errores });
  const o = laEmpresa(sesion.orgId);
  if (modo === 'test' && !o?.esPrincipal) return rechazo(403, 'sin_permiso', 'El formulario de prueba es de ARIA.');
  if (!o?.tieneCredencialDeCrm) return MAL('Esta empresa todavía no tiene GoHighLevel conectado: carga su token en Conexiones e integraciones.');

  const correo = r.correo.toLowerCase();
  let suyo;
  if (cuerpo.contacto) {
    suyo = (leads[correo] ?? []).find((l) => l.id === cuerpo.contacto);
    if (!suyo) return MAL('Ese contacto ya no tiene ese correo en GoHighLevel. Envía otra vez para volver a buscarlo.');
  } else if (leads[correo]) {
    return ok({ estado: 'elegir', candidatos: leads[correo].map(({ compro, enviado, falla, ...c }) => c) });
  } else {
    suyo = { ...lead(0, r.nombre, telefonoLimpio(r.telefono), 0, false, false), id: `demoContacto${(siguiente += 1)}` };
    leads[correo] = [suyo];
  }
  if (suyo.compro && cuerpo.repetir !== true) return ok({ estado: 'ya_compro', nombre: suyo.nombre });
  if (Date.now() - suyo.enviado < 60000) return MAL('Ese cliente se envió hace menos de un minuto. No se envió de nuevo.');
  if (suyo.falla) {
    // Falla una sola vez: al volver a enviarlo, sale bien.
    suyo.falla = false;
    return ok({ estado: 'enviado', nombre: suyo.nombre, compro: false, sinCampo: [], camposFallaron: false });
  }
  suyo.compro = true;
  suyo.enviado = Date.now();
  // La subcuenta de la clínica no tiene dos de los campos del pago.
  const faltan = modo === 'original' && !o.esPrincipal ? [['tiempo_del_programa', 'Tiempo del programa'], ['politica_de_pagos', 'Política de pagos']] : [];
  return ok({ estado: 'enviado', nombre: suyo.nombre, compro: true, sinCampo: faltan.filter(([c]) => r[c]).map(([, n]) => n), camposFallaron: false });
}

// ── Welcome ──
//
// La clínica le compró a ARIA y respondió la plantilla original; sus clientes responden la de negocios, con las preguntas que
// ella ajustó.
const DE_TODOS = (nombre, negocio, email) => ({
  nombre, empresa: negocio, email, telefono: '+51 900 000 201', pais_ciudad: 'Lima, Perú', sitio_web: 'https://negocio.example',
  brief_rubro: 'Salud y clínicas', brief_que_vendes: 'Tratamientos de fisioterapia para adultos que pasan muchas horas sentados. En ocho semanas vuelven a moverse sin dolor.',
  brief_servicios: 'Plan de ocho semanas – 900 – 16 sesiones – 12 clientes\nEvaluación inicial – 60 – 1 sesión – 30 clientes',
  brief_como_compra: 'Después de una cita, llamada o visita', brief_antiguedad: '1 a 3 años', brief_donde_clientes: ['Mi ciudad', 'Mi país'],
  brief_moneda: 'PEN', brief_facturacion_actual: '28000', brief_modelo_cobro: 'Por sesión o por consulta', brief_ticket_entrada: '900',
  brief_canales: ['Boca a boca o referidos', 'Publicidad pagada'], brief_quien_responde: 'Alguien de mi equipo', brief_tiempo_respuesta: 'El mismo día',
  brief_leads_mes: '80', brief_clientes_nuevos_mes: '12', brief_crm: 'Excel o Google Sheets', brief_meta_facturacion: '60000',
  brief_obstaculo: 'Respondemos tarde los mensajes y muchos interesados ya eligieron otro lugar.',
  mercado_pais: 'Perú', mercado_ciudad: 'Lima, Arequipa',
});
const original = (nombre, negocio, email, extra = {}) => ({ ...DE_TODOS(nombre, negocio, email), nicho_modo: 'Sí, tengo uno', nicho_detalle: 'Empresas con personal de oficina', oferta_tipo: 'Otro servicio', ...extra });
const deNegocios = (nombre, negocio, email, extra = {}) => ({
  ...DE_TODOS(nombre, negocio, email), nicho_detalle: 'Adultos de 30 a 55 años que trabajan sentados y ya probaron con ejercicios por su cuenta.', brief_tipo_cliente: 'A personas',
  brief_diferencia: 'Damos el diagnóstico el mismo día y un plan por escrito.', brief_competidores: 'Centro Alivio y Movimiento Sur', brief_servicio_estrella: 'Plan de ocho semanas', brief_precio_estrella: '900', ...extra,
});
// Lo que ya se sabe del comprador por su llamada: sale marcado hasta que lo confirma.
const PRERRELLENO = {
  nombre: USUARIO.nuevo.nombre, empresa: CUENTA.cumbre.nombre, email: USUARIO.nuevo.email, telefono: '+51 900 000 202', pais_ciudad: 'Lima, Perú',
  brief_rubro: 'Educación', brief_que_vendes: 'Talleres de carpintería para adultos que quieren hacer sus propios muebles sin experiencia previa.', brief_como_compra: 'Después de una cita, llamada o visita', brief_donde_clientes: ['Mi ciudad'],
  brief_moneda: 'PEN', brief_facturacion_actual: '15000', brief_leads_mes: '40', brief_obstaculo: 'Falta de tiempo para responder a todos los interesados.', mercado_pais: 'Perú',
};
const DEDUCIDAS = ['brief_rubro', 'brief_facturacion_actual', 'mercado_pais'];
// Un calendario de mentira: la página lo muestra en un recuadro.
const AGENDA = `data:text/html;charset=utf-8,${encodeURIComponent('<body style="font:16px sans-serif;display:grid;place-items:center;height:90vh;margin:0;color:#555">Aquí va el calendario de la agenda</body>')}`;

const welcome = (nombreDelLead, respuestas, enviado, extra = {}) => ({ nombreDelLead, respuestas, enviado, reabierto: false, confirmados: [], prerelleno: {}, agenda: AGENDA, agendado: false, plantilla: 'negocios', ...extra });
const DE_ARIA = { plantilla: 'original' };
/** Por cuenta de cliente o, para quien le compró a ARIA, por empresa. */
const welcomes = {
  [ORG.clinica.id]: welcome(USUARIO.empresa.nombre, original(USUARIO.empresa.nombre, ORG.clinica.nombre, USUARIO.empresa.email), true, DE_ARIA),
  [ORG.estudio.id]: welcome('Marta Quiroga', original('Marta Quiroga', ORG.estudio.nombre, 'marta@marea.example', { brief_rubro: 'Otro: Estudio de fotografía', nicho_detalle: undefined }), true, { ...DE_ARIA, reabierto: true }),
  [CUENTA.norte.id]: welcome(USUARIO.comprador.nombre, deNegocios(USUARIO.comprador.nombre, CUENTA.norte.nombre, USUARIO.comprador.email), true, { agendado: true }),
  [CUENTA.lago.id]: welcome('Nicolás Peña', deNegocios('Nicolás Peña', CUENTA.lago.nombre, 'nicolas@lago.example', { brief_rubro: 'Educación' }), true),
  [CUENTA.cumbre.id]: welcome(USUARIO.nuevo.nombre, { brief_antiguedad: '1 a 3 años' }, false, { prerelleno: PRERRELLENO }),
  [CUENTA.brisa.id]: welcome('Emilio Prats', deNegocios('Emilio Prats', CUENTA.brisa.nombre, 'emilio@brisa.example', { brief_rubro: 'Educación' }), true, { reabierto: true }),
  [CUENTA.vega.id]: welcome('Irma Vega', {}, false),
};
export const welcomeDe = (clave) => welcomes[clave] ?? null;
export const comoVa = (w) => (!w ? null : w.enviado ? (w.reabierto ? 'reabierto' : 'enviado') : Object.keys(w.respuestas).length > 0 ? 'en_curso' : 'sin_empezar');

/** El comprador que se mira: el propio, o el de quien se entró a mirar. `null` si esa cuenta no nació de una compra. */
export function compradorQueSeMira(p) {
  const { persona: quien, sesion } = p;
  const cuentaId = esCliente(p) ? CUENTA_DE[quien].id : CLIENTES.find((c) => c.id === sesion.cuentaId)?.id;
  const clave = cuentaId ?? sesion.orgId;
  return welcomes[clave] ? { clave, propio: esCliente(p) || (quien === 'empresa' && !cuentaId) } : null;
}
/** Compró y todavía no lo envió: su panel está cerrado. */
export const faltaEnviarElWelcome = (p) => esCliente(p) && !welcomes[CUENTA_DE[p.persona].id].enviado;

const preguntasDe = (w) => pasosDeLaEmpresa(w.plantilla === 'negocios' ? (ajustes[ORG.clinica.id] ?? {}) : {}, w.enviado && !w.reabierto ? w.respuestas : {}, w.plantilla);
const seVe = (q, r) => !q.visibleSi || ((r[q.visibleSi.clave] ?? '') === q.visibleSi.valor) === q.visibleSi.es;
const YA_ENVIADO = 'Ya enviaste tu Welcome y quedó guardado. Si necesitas cambiar algo, pídeselo a quien te vendió: lo reabre.';
const conElPropio = (hacer) => (p) => {
  const suyo = compradorQueSeMira(p);
  if (!suyo?.propio) return NO_ESTA();
  const w = welcomes[suyo.clave];
  return w.enviado && !w.reabierto ? rechazo(409, 'solo_lectura', YA_ENVIADO) : hacer(w, p.cuerpo ?? {});
};

// ── Activación ── Además de «demo» y «vencido»: «sin-correo», «activado» y «en-uso» (el correo ya es de un usuario).
const ENLACES = { demo: USUARIO.nuevo.email, 'sin-correo': null, 'en-uso': USUARIO.comprador.email, activado: 'activado' };
const conEnlace = (hacer) => (p) => (Object.hasOwn(ENLACES, p.partes?.token ?? '') ? hacer(p.partes.token, p.cuerpo ?? {}, p) : NO_ESTA());
const DESTINO = '/welcome';

export default {
  'GET /api/usuarios': (p) => {
    if (esCliente(p)) return SIN_PERMISO();
    const todasLasEmpresas = p.persona === 'aria';
    const usuarios = organizaciones
      .filter((o) => todasLasEmpresas || o.id === p.sesion.orgId)
      .flatMap((o) =>
        personas
          .filter((x) => x.orgId === o.id)
          .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
          .map(({ orgId, ...x }) => ({ ...x, organizacion: { id: o.id, nombre: o.nombre, esPrincipal: o.esPrincipal } })),
      );
    return ok({ todasLasEmpresas, usuarios });
  },

  'POST /api/admin/usuarios': (p) => {
    const { persona: quien, sesion, cuerpo } = p;
    if (esCliente(p)) return SIN_PERMISO();
    const { nombre, email, rol = null, cuentas, secciones = [], orgId = sesion.orgId } = cuerpo ?? {};
    if (!nombre?.trim()) return MAL('La persona necesita un nombre.');
    if (!CORREO.test(email ?? '')) return MAL('Ese correo no tiene forma de correo.');
    if (cuentas && cuentas.length === 0) return MAL('Los clientes de un cliente final van como una lista no vacía de identificadores.');
    if (quien === 'empresa' && rol !== 'usuario') return SIN_PERMISO();
    if (personas.some((x) => x.email?.toLowerCase() === email.toLowerCase())) return rechazo(409, 'email_duplicado');
    const x = persona(nueva((siguiente += 1), nombre.trim(), email), orgId, rol ?? 'usuario', { secciones, limitadoACuentas: Boolean(cuentas), cuentas: cuentas ?? [] });
    personas.push(x);
    return ok({ creado: true, id: x.id, temporal: 'DemoTemporal01', seMuestraUnaVez: true, rol, secciones, cuentas: x.cuentas });
  },

  'POST /api/admin/usuarios/[id]/restablecer-password': conPersona((x, p) =>
    esUnoMismo(x, p) ? rechazo(409, 'sobre_si_mismo') : ok({ restablecida: true, temporal: 'DemoTemporal02', seMuestraUnaVez: true, sesionesCerradas: 1 }),
  ),
  'POST /api/admin/usuarios/[id]/activar': conPersona((x) => {
    x.activo = true;
    return ok({ activado: true });
  }),
  'POST /api/admin/usuarios/[id]/desactivar': conPersona((x, p) => {
    if (esUnoMismo(x, p)) return rechazo(409, 'sobre_si_mismo');
    if (administra(x) && !personas.some((y) => y !== x && y.orgId === x.orgId && y.activo && administra(y))) return rechazo(409, 'ultimo_administrador');
    x.activo = false;
    return ok({ desactivado: true, sesionesInvalidadas: true });
  }),
  'PUT /api/admin/usuarios/[id]/cuentas': conPersona((x, p) => {
    const cuentas = [...new Set(p.cuerpo?.cuentas ?? [])];
    if (cuentas.length === 0) return MAL('Un cliente final sin ningún cliente no ve nada y no tiene cómo arreglarlo. Para sacarle el acceso, desactívalo.');
    if (!x.limitadoACuentas) return MAL('Esta persona no es un cliente final: ve todos los clientes de su empresa.');
    x.cuentas = cuentas;
    return ok({ cuentas });
  }),

  'GET /api/admin/organizaciones': (p) => {
    if (p.persona !== 'aria') return SIN_PERMISO();
    const orden = [...organizaciones].sort((a, b) => Number(b.esPrincipal) - Number(a.esPrincipal) || a.nombre.localeCompare(b.nombre, 'es'));
    return ok({
      organizaciones: orden.map((o) => ({
        ...o,
        usuarios: personas.filter((x) => x.orgId === o.id).length,
        clientes: o.id === ORG.clinica.id ? CLIENTES.map((c) => ({ ...c })) : [],
        welcome: comoVa(welcomes[o.id]),
      })),
    });
  },
  'POST /api/admin/organizaciones': (p) => {
    if (p.persona !== 'aria') return SIN_PERMISO();
    const { nombre, slug, zonaHoraria } = p.cuerpo ?? {};
    if (!nombre?.trim()) return MAL('La empresa necesita un nombre.');
    if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/.test(slug ?? '')) return MAL('El identificador corto no sirve: minúsculas, números y guiones, entre 3 y 40 caracteres.');
    if (organizaciones.some((o) => o.slug === slug)) return rechazo(409, 'slug_duplicado', 'Ya existe una empresa con ese identificador corto.');
    const o = empresa({ id: id((siguiente += 1)), nombre: nombre.trim() }, slug, { zonaHoraria: zonaHoraria ?? 'UTC' });
    organizaciones.push(o);
    return ok({ creada: true, id: o.id, slug, opera: false, credenciales: [], motivo: 'sin_credenciales', detalle: 'La organización se creó y NO opera todavía: hay que cargar sus credenciales.' });
  },
  'PATCH /api/admin/organizaciones/[id]': (p) => {
    if (p.persona !== 'aria') return SIN_PERMISO();
    const o = laEmpresa(p.partes?.id);
    if (!o) return NO_ESTA();
    const { nombre, zonaHoraria, activa } = p.cuerpo ?? {};
    if (nombre !== undefined && !nombre.trim()) return MAL('La empresa necesita un nombre.');
    if (nombre !== undefined) o.nombre = nombre.trim();
    if (zonaHoraria !== undefined) o.zonaHoraria = zonaHoraria;
    if (activa !== undefined) o.activa = activa;
    return ok({ editado: true });
  },
  'POST /api/admin/organizaciones/[id]/revisar': (p) => {
    if (p.persona !== 'aria') return SIN_PERMISO();
    const o = laEmpresa(p.partes?.id);
    const cuentaId = p.cuerpo?.cuentaId ?? null;
    const cuenta = cuentaId && o?.id === ORG.clinica.id ? CLIENTES.find((c) => c.id === cuentaId) : null;
    if (!o || (cuentaId && !cuenta)) return NO_ESTA();
    return ok(revisionDe(o.id, cuentaId));
  },

  'GET /api/panel-mcp/preguntas': conPreguntas((p) => ok({ ajustes: ajustes[p.sesion.orgId] ?? {}, puedeEditar: true })),
  'PUT /api/panel-mcp/preguntas': conPreguntas((p) => {
    if (!p.cuerpo?.ajustes) return MAL('Faltan los ajustes.');
    ajustes[p.sesion.orgId] = p.cuerpo.ajustes;
    return ok({ ajustes: p.cuerpo.ajustes });
  }),

  'POST /api/panel-mcp/form-cliente': enviarForm,

  'GET /api/welcome': (p) => {
    const suyo = compradorQueSeMira(p);
    if (!suyo) return NO_ESTA();
    const w = welcomes[suyo.clave];
    const pasos = preguntasDe(w);
    const prerelleno = {};
    pasos.forEach((paso, i) => {
      if (w.enviado || w.confirmados.includes(i)) return;
      for (const { clave } of paso.preguntas) if (w.prerelleno[clave] !== undefined && w.respuestas[clave] === undefined) prerelleno[clave] = w.prerelleno[clave];
    });
    return ok({
      nombreDelLead: w.nombreDelLead, pasos, respuestas: { ...w.respuestas }, prerelleno, deducidas: DEDUCIDAS.filter((c) => c in prerelleno), confirmados: [...w.confirmados],
      enviado: w.enviado, soloLectura: w.enviado && !w.reabierto, agenda: w.agendado ? null : w.agenda, agendado: w.agendado, ...(suyo.propio ? {} : { mirando: true }),
    });
  },
  'PUT /api/welcome': conElPropio((w, c) => {
    w.respuestas = { ...c.respuestas };
    w.confirmados = c.confirmados ?? [];
    return ok({ guardado: true });
  }),
  'POST /api/welcome': conElPropio((w, c) => {
    const r = c.respuestas ?? {};
    const errores = {};
    for (const q of preguntasDe(w).flatMap((paso) => paso.preguntas).filter((x) => seVe(x, r))) {
      const valor = String(r[q.clave] ?? '').trim();
      if (q.obligatoria && !valor) errores[q.clave] = 'Esta pregunta es obligatoria.';
      else if (q.tipo === 'numero' && valor && !/^[\d.,\s]+$/.test(valor)) errores[q.clave] = 'Escribe sólo el número, sin símbolos ni letras (por ejemplo 12000).';
    }
    if (!r.brief_moneda || r.brief_moneda === 'Otra') errores.brief_moneda = 'Elige tu moneda o escribe su código de 3 letras (por ejemplo ARS).';
    if (r.email && !CORREO.test(r.email)) errores.email = 'Ingresa un email válido.';
    if (Object.keys(errores).length > 0) return ok({ enviado: false, errores });
    Object.assign(w, { respuestas: { ...r }, enviado: true, reabierto: false });
    return ok({ enviado: true });
  }),
  // ¿Ya agendó su llamada de inicio? Con `agendo: true` lo dice él.
  'POST /api/welcome/agenda': (p) => {
    const suyo = compradorQueSeMira(p);
    if (!suyo?.propio) return NO_ESTA();
    const w = welcomes[suyo.clave];
    if (p.cuerpo?.agendo === true && w.enviado) w.agendado = true;
    return ok({ agendado: w.agendado });
  },
  'PATCH /api/welcome': (p) => {
    const token = p.cuerpo?.token;
    if (!Object.hasOwn(ENLACES, token ?? '')) return NO_ESTA();
    if (token === 'activado') return ok({ vinculado: false, estado: 'ya_activado' });
    if (!esCliente(p)) return ok({ vinculado: false, estado: 'no_permitido' });
    return token === 'demo' ? ok({ vinculado: false, estado: 'otro_correo' }) : ok({ vinculado: true, destino: DESTINO });
  },

  'GET /api/welcome/activar/[token]': conEnlace((token) =>
    token === 'activado' ? ok({ estado: 'ya_activado', destino: DESTINO }) : ok({ estado: 'nuevo', nombre: token === 'en-uso' ? USUARIO.comprador.nombre : USUARIO.nuevo.nombre, correo: ENLACES[token], empresa: ORG.clinica.nombre }),
  ),
  'POST /api/welcome/activar/[token]': conEnlace((token, { correo, contrasena, repetida, tema }, p) => {
    const mal = (motivo) => ok({ activado: false, estado: 'contrasena_invalida', motivo });
    if (!contrasena || !repetida) return mal('Escribe tu contraseña dos veces.');
    if (contrasena !== repetida) return mal('Las dos contraseñas no coinciden.');
    if (contrasena.length < 9) return mal('La contraseña nueva necesita al menos 9 caracteres.');
    if (token === 'activado') return ok({ activado: false, estado: 'ya_activado', destino: DESTINO });
    if (token === 'en-uso') return ok({ activado: false, estado: 'ya_tiene_usuario' });
    if (!CORREO.test(ENLACES[token] ?? correo ?? '')) return ok({ activado: false, estado: 'correo_invalido', motivo: 'Escribe un correo válido.' });
    // El modo que eligió en la bienvenida se guarda con su cuenta.
    if (tema) p.sesion.tema = tema;
    return ok({ activado: true, estado: 'activa', destino: DESTINO });
  }),
};
