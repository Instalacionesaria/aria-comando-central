// Lo que comparten los datos de ejemplo del paquete del front: quiénes son y en qué empresa están.
//
// TODO ES INVENTADO. Este archivo viaja a personas de fuera del repositorio: nada de nombres, correos, identificadores,
// enlaces ni claves de verdad. Los correos usan `.example`, que no existe, y las claves dicen «demo».

/** Desde quién se mira la aplicación. El selector de arriba del HTML elige una. */
export const PERSONAS = {
  aria: 'Equipo de la plataforma',
  empresa: 'Administrador de una empresa',
  comprador: 'Cliente final',
  nuevo: 'Cliente sin su Welcome',
};

export const ORG = {
  principal: { id: '00000000-0000-4000-8000-000000000001', nombre: 'Plataforma Demo' },
  clinica: { id: '00000000-0000-4000-8000-000000000002', nombre: 'Clínica Horizonte' },
  estudio: { id: '00000000-0000-4000-8000-000000000003', nombre: 'Estudio Marea' },
};

export const CUENTA = {
  // La de la empresa (`esPorOmision`) y las de dos clientes que compraron (`esDeComprador`).
  clinica: { id: '00000000-0000-4000-8000-000000000101', nombre: 'Clínica Horizonte' },
  norte: { id: '00000000-0000-4000-8000-000000000102', nombre: 'Consultorio Norte' },
  lago: { id: '00000000-0000-4000-8000-000000000103', nombre: 'Academia del Lago' },
  cumbre: { id: '00000000-0000-4000-8000-000000000106', nombre: 'Taller Cumbre' },
  brisa: { id: '00000000-0000-4000-8000-000000000107', nombre: 'Escuela de Música y Artes Escénicas Brisa' },
  vega: { id: '00000000-0000-4000-8000-000000000108', nombre: 'Nutrición Vega' },
  principal: { id: '00000000-0000-4000-8000-000000000104', nombre: 'Plataforma Demo' },
  estudio: { id: '00000000-0000-4000-8000-000000000105', nombre: 'Estudio Marea' },
};

export const USUARIO = {
  aria: { id: '00000000-0000-4000-8000-000000000201', nombre: 'Valeria Prado', email: 'valeria@plataforma.example' },
  empresa: { id: '00000000-0000-4000-8000-000000000202', nombre: 'Tomás Rivas', email: 'tomas@horizonte.example' },
  comprador: { id: '00000000-0000-4000-8000-000000000203', nombre: 'Lucía Ferrer', email: 'lucia@norte.example' },
  nuevo: { id: '00000000-0000-4000-8000-000000000204', nombre: 'Óscar Leiva', email: 'oscar@cumbre.example' },
};

/** La cuenta de cada cliente de la clínica que entra. Las otras dos personas no están limitadas a una. */
export const CUENTA_DE = { comprador: CUENTA.norte, nuevo: CUENTA.cumbre };
export const esCliente = (p) => p.persona in CUENTA_DE;

/** Un identificador inventado y estable: `id(7)`. */
export const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** El identificador de un lead, por su cuenta y su nombre: así una corrida y su lead son la misma persona en toda la visita. */
const LEADS = new Map();
export const idDelLead = (cuentaId, nombre) => {
  const clave = `${cuentaId} ${nombre}`;
  if (!LEADS.has(clave)) LEADS.set(clave, id(20001 + LEADS.size));
  return LEADS.get(clave);
};

/** Una fecha relativa a hoy, en ISO: los datos no envejecen. `hace(3)` = hace 3 días; `hace(0, 2)` = hace 2 horas. */
export const hace = (dias, horas = 0) => new Date(Date.now() - (dias * 24 + horas) * 3600000).toISOString();

export const ok = (cuerpo) => ({ estado: 200, cuerpo });
export const rechazo = (estado, codigo, detalle) => ({ estado, cuerpo: { codigo, ...(detalle ? { detalle } : {}) } });
