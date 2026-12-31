// La sesión, la entrada y la cuenta propia. Todo inventado.
//
// Para ver cada paso de la entrada, cualquier correo y una de estas contraseñas:
//   error · bloqueada · vencida · intentos → los rechazos;  temporal → cambiar la contraseña;
//   codigo → verificar el segundo factor;  alta → configurarlo;  cualquier otra → entra.
// El código 000000 se rechaza; uno como ABCDE-12345 cuenta como código de respaldo.
//
// El ingreso a medias vive en `p.sesion.ingreso` = { estado, fallos, inscribiendo } y sólo cuenta en la pantalla de entrada.

import { ORG, CUENTA, CUENTA_DE, USUARIO, esCliente, ok, rechazo } from './comun.js';
import { faltaEnviarElWelcome, organizaciones } from './personas.js';

const MINIMO = 9; // el de lib/autenticacion/politica.ts

const con = (estado, cuerpo) => ({ estado, cuerpo });

const cuenta = (c, esPorOmision, esDeComprador = false) => ({ ...c, estado: 'activa', esPorOmision, esDeComprador });

/** Las cuentas de cada empresa: primero la suya y después las de sus clientes. */
const CUENTAS = {
  [ORG.principal.id]: [cuenta(CUENTA.principal, true)],
  [ORG.clinica.id]: [cuenta(CUENTA.clinica, true), cuenta(CUENTA.norte, false, true), cuenta(CUENTA.lago, false, true), cuenta(CUENTA.cumbre, false, true), cuenta(CUENTA.brisa, false, true), { ...cuenta(CUENTA.vega, false, true), estado: 'pausada' }],
  [ORG.estudio.id]: [cuenta(CUENTA.estudio, true)],
};

/** Las empresas que compraron por el Welcome: tienen uno propio, que ven ellas y la plataforma al entrar. */
const CON_WELCOME_PROPIO = new Set([ORG.clinica.id, ORG.estudio.id]);

const seccion = (clave, nombre) => ({ clave, nombre });
const DEL_CLIENTE = [seccion('mcp', 'ARIA MCP'), seccion('welcome', 'Welcome')];
const DE_LA_EMPRESA = [
  seccion('usuarios', 'Usuarios'),
  seccion('clientes', 'Clientes'),
  seccion('credenciales', 'Ajustes'),
  ...DEL_CLIENTE,
];
const DE_LA_PLATAFORMA = [seccion('empresas', 'Empresas'), ...DE_LA_EMPRESA];

/** Lo que puede cada persona. La plataforma, todo. */
const PUEDE = {
  empresa: ['conexiones', 'clientes', 'editarClientes', 'verPersonas', 'crearPersonas', 'editarPersonas', 'desactivarPersonas'],
};
const SECCIONES = { aria: DE_LA_PLATAFORMA, empresa: DE_LA_EMPRESA };

/** Sólo la plataforma cambia de empresa; las demás personas están siempre en la suya. */
const orgDe = (p) => (p.persona === 'aria' ? p.sesion.orgId ?? ORG.principal.id : ORG.clinica.id);

const nombreDe = (org) => organizaciones.find((o) => o.id === org)?.nombre ?? 'Empresa nueva';

function visiblesDe(p) {
  const org = orgDe(p);
  // Una empresa creada durante la visita no está en la lista: nace con su cuenta y sin clientes.
  const todas = CUENTAS[org] ?? [cuenta({ id: org, nombre: nombreDe(org) }, true)];
  return esCliente(p) ? todas.filter((c) => c.id === CUENTA_DE[p.persona].id) : todas;
}

function sesionCompleta(p, estado) {
  const org = orgDe(p);
  const visibles = visiblesDe(p);
  const activa = visibles.find((c) => c.id === p.sesion.cuentaId) ?? null;
  const puede = (que) => p.persona === 'aria' || (PUEDE[p.persona] ?? []).includes(que);
  const deLaPlataforma = p.persona === 'aria';
  const limitado = esCliente(p);
  const enUnCliente = activa !== null && !activa.esPorOmision;
  return {
    autenticado: true,
    estado,
    usuarioId: USUARIO[p.persona].id,
    organizacion: {
      id: org,
      nombre: nombreDe(org),
      activa: true,
      zonaHoraria: org === ORG.estudio.id ? 'America/Bogota' : 'America/Lima',
      esPrincipal: org === ORG.principal.id,
    },
    permisos: [],
    secciones: SECCIONES[p.persona] ?? DEL_CLIENTE,
    // Las pantallas de hoy no dibujan el menú por departamentos.
    menu: [],
    arranque: null,
    navegacion: { inicio: null, departamentos: [], engranaje: [] },
    restringido: limitado,
    usuarioNombre: USUARIO[p.persona].nombre,
    tema: p.sesion.tema ?? 'oscuro',
    puedeCambiarDeEmpresa: deLaPlataforma,
    puedeConfigurarComisiones: puede('conexiones'),
    puedeBorrarPersonas: puede('borrarPersonas'),
    mirandoOtraOrganizacion: deLaPlataforma && org !== ORG.principal.id,
    cuentas: { limitado, activa: activa?.id ?? null, visibles },
    pantallasDelCliente: ['contacts', 'sales', 'mcp', 'welcome'],
    puedeCrearClientes: puede('clientes'),
    puedeEditarClientes: puede('editarClientes'),
    puedeVincularClientes: puede('vincularClientes'),
    puedeAdministrarElMcp: puede('administrarElMcp'),
    puedeVerPersonas: puede('verPersonas'),
    puedeCrearPersonas: puede('crearPersonas'),
    puedeEditarPersonas: puede('editarPersonas'),
    puedeDesactivarPersonas: puede('desactivarPersonas'),
    puedeCrearEmpresas: puede('crearEmpresas'),
    puedeEditarEmpresas: puede('editarEmpresas'),
    tieneWelcome: limitado || (enUnCliente ? activa.esDeComprador : CON_WELCOME_PROPIO.has(org)),
    // Compró y todavía no lo envió: la guarda lo lleva a `/welcome`, sin menú.
    welcomePendiente: faltaEnviarElWelcome(p),
  };
}

const RECHAZOS_DEL_INGRESO = {
  error: () => rechazo(401, 'credenciales_invalidas', 'Credenciales inválidas.'),
  bloqueada: () => rechazo(429, 'cuenta_bloqueada', 'Espera unos minutos.'),
  intentos: () => rechazo(429, 'demasiados_intentos'),
  vencida: () =>
    rechazo(403, 'temporal_vencida', 'Tu contraseña temporal venció. Pide una nueva a quien administra tu empresa.'),
};
const ESTADO_DEL_INGRESO = { temporal: 'debe_cambiar_password', codigo: 'pendiente_2fo', alta: 'debe_configurar_2fo' };

const codigoMalo = () => rechazo(401, 'credenciales_invalidas', 'El código no es válido.');
const esCodigo = (codigo) => /^\d{6}$/.test(codigo) && codigo !== '000000';
const limpio = (p) => String(p.cuerpo?.codigo ?? '').replace(/\s/g, '');

export default {
  'GET /api/auth/sesion': (p) => {
    if (p.sesion.entrada) {
      return ok(p.sesion.ingreso ? sesionCompleta(p, p.sesion.ingreso.estado) : { autenticado: false });
    }
    // Ya está adentro: la próxima vez que se mire la entrada, empieza de cero.
    delete p.sesion.ingreso;
    return ok(sesionCompleta(p, 'activa'));
  },

  'DELETE /api/auth/sesion': (p) => {
    delete p.sesion.ingreso;
    return ok({ cerrada: true });
  },

  // Cambiar de empresa. `null` = volver a la propia.
  'PATCH /api/auth/sesion': (p) => {
    if (p.persona !== 'aria') return rechazo(403, 'sin_permiso');
    const orgId = p.cuerpo?.orgId;
    if (orgId !== null && typeof orgId !== 'string') return con(400, { cambiada: false, motivo: 'org_id_invalido' });
    p.sesion.orgId = orgId ?? ORG.principal.id;
    p.sesion.cuentaId = null;
    return ok({ cambiada: true, orgActiva: orgId });
  },

  // Cambiar la propia contraseña: desde el menú de la cuenta y desde la entrada.
  'POST /api/auth/sesion': (p) => {
    const { actual, nueva } = p.cuerpo ?? {};
    if (typeof actual !== 'string' || typeof nueva !== 'string') return con(400, { cambiada: false, motivo: 'cuerpo_invalido' });
    if (nueva.length < MINIMO) return con(400, { cambiada: false, motivo: 'demasiado_corta' });
    if (actual === 'error') return rechazo(401, 'credenciales_invalidas');
    if (p.sesion.ingreso) p.sesion.ingreso.estado = 'activa';
    return ok({ cambiada: true });
  },

  // El modo claro u oscuro. El motor lo conserva al cambiar de pantalla.
  'PUT /api/auth/tema': (p) => {
    const tema = p.cuerpo?.tema;
    if (tema !== 'claro' && tema !== 'oscuro') return con(400, { guardado: false, motivo: 'tema_invalido' });
    p.sesion.tema = tema;
    return ok({ guardado: true, tema });
  },

  // Entrar a un cliente. `null` = volver a la empresa.
  'PATCH /api/auth/cliente': (p) => {
    const cuentaId = p.cuerpo?.cuentaId;
    if (cuentaId !== null && typeof cuentaId !== 'string') return rechazo(400, 'peticion_invalida', 'Falta el cliente.');
    if (cuentaId !== null && !visiblesDe(p).some((c) => c.id === cuentaId)) return rechazo(404, 'no_encontrado');
    p.sesion.cuentaId = cuentaId;
    return ok({ cambiada: true, cuentaId });
  },

  'POST /api/auth/login': (p) => {
    const { email, password } = p.cuerpo ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') return RECHAZOS_DEL_INGRESO.error();
    if (Object.hasOwn(RECHAZOS_DEL_INGRESO, password)) return RECHAZOS_DEL_INGRESO[password]();
    const estado = Object.hasOwn(ESTADO_DEL_INGRESO, password) ? ESTADO_DEL_INGRESO[password] : 'activa';
    p.sesion.ingreso = { estado, fallos: 0, inscribiendo: false };
    return ok({ autenticado: true, estado });
  },

  'POST /api/auth/2fo/configurar': (p) => {
    if (p.sesion.ingreso?.estado !== 'debe_configurar_2fo') {
      return rechazo(
        409,
        'segundo_factor_ya_configurado',
        'Tu segundo factor ya está configurado: no se puede reemplazar desde una sesión abierta.',
      );
    }
    p.sesion.ingreso.inscribiendo = true;
    return ok({ secreto: 'DEMODEMODEMODEMODEMODEMODEMODEMO', emisor: 'ARIA Comando Central', cuenta: USUARIO[p.persona].id });
  },

  'POST /api/auth/2fo/confirmar': (p) => {
    if (!p.sesion.ingreso?.inscribiendo) return con(409, { confirmado: false, motivo: 'sin_alta_empezada' });
    if (!esCodigo(limpio(p))) return codigoMalo();
    p.sesion.ingreso.inscribiendo = false;
    p.sesion.ingreso.estado = 'activa';
    const respaldos = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `DEMO${n}-0000${n}`);
    return ok({ confirmado: true, estado: 'activa', respaldos });
  },

  'POST /api/auth/2fo/verificar': (p) => {
    const ingreso = p.sesion.ingreso;
    if (ingreso?.estado !== 'pendiente_2fo') return con(409, { verificado: false, motivo: 'sin_factor_confirmado' });
    const porRespaldo = /^[0-9A-Z]{5}-[0-9A-Z]{5}$/i.test(limpio(p));
    if (!porRespaldo && !esCodigo(limpio(p))) {
      ingreso.fallos += 1;
      if (ingreso.fallos < 3) return codigoMalo();
      delete p.sesion.ingreso;
      return rechazo(401, 'sin_sesion', 'Demasiados códigos incorrectos. Vuelve a iniciar sesión.');
    }
    ingreso.estado = 'activa';
    return ok({ verificado: true, estado: 'activa', porRespaldo });
  },
};
