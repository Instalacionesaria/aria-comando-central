// Cuánto falta para que una cuenta quede conectada, en los 7 pasos de «Conexiones e integraciones» (2026-12-23).
//
// Sólo mira lo que las tarjetas ya leyeron (cada una lo pasa al leer): no pregunta nada por su cuenta y no cambia nada. Es
// para que la pantalla cierre lo que está listo y diga qué sigue. Pura y sin React.
//
// Un paso que no se puede comprobar no cuenta (`listo: null`): ARIA tiene su Fathom en Vercel, y si el cascarón está
// pegado sólo se sabe cuando el agente corre y se identifica con su clave.

export interface LoLeido {
  captacion?: { paginas: readonly { enlace: string | null }[] };
  integracion?: {
    integraciones: readonly { estado: string; subcuenta: string | null }[];
    fathom: { estado: string } | null;
    fathomDeClientes: readonly { estado: string }[];
  };
  conexiones?: readonly { estado: string }[];
  agentes?: readonly { estado: string }[];
}

export interface PasoDelAvance {
  clave: 'pagina' | 'integracion' | 'cascaron' | 'mcp' | 'herramientas' | 'conexiones' | 'agentes';
  /** `null` = no se puede comprobar desde acá: no cuenta. */
  listo: boolean | null;
  texto: string;
}

/** Los 7 pasos en su orden, o `null` si todavía falta leer algo. */
export function avanceDeConexiones(l: LoLeido): PasoDelAvance[] | null {
  if (!l.captacion || !l.integracion || !l.conexiones || !l.agentes) return null;
  const pagina = l.captacion.paginas.length > 0 && l.captacion.paginas.every((p) => p.enlace !== null);
  const integradas = l.integracion.integraciones;
  const integracion = integradas.length > 0 && integradas.every((i) => i.estado === 'activa' && i.subcuenta !== null);
  const total = l.agentes.length;
  const identificados = l.agentes.filter((a) => a.estado === 'activo' || a.estado === 'con_errores').length;
  const activos = l.agentes.filter((a) => a.estado === 'activo').length;
  const vivas = l.conexiones.filter((c) => c.estado === 'viva').length;
  const fathoms = l.integracion.fathom ? [l.integracion.fathom, ...l.integracion.fathomDeClientes] : l.integracion.fathomDeClientes;
  const fathom = fathoms.length === 0 ? null : fathoms.every((f) => f.estado === 'activa');
  return [
    { clave: 'pagina', listo: pagina, texto: pagina ? 'Cargada' : 'Falta cargarla' },
    { clave: 'integracion', listo: integracion, texto: integracion ? 'Conectada' : 'Falta conectar' },
    { clave: 'cascaron', listo: total > 0 && identificados === total, texto: `${identificados} de ${total} agentes` },
    { clave: 'mcp', listo: vivas > 0, texto: vivas > 0 ? 'Conectado' : 'Falta conectar' },
    { clave: 'herramientas', listo: fathom, texto: fathom === null ? 'Se revisa a mano' : fathom ? 'Fathom conectado' : 'Falta Fathom' },
    { clave: 'conexiones', listo: vivas > 0, texto: vivas === 1 ? '1 viva' : `${vivas} vivas` },
    { clave: 'agentes', listo: total > 0 && activos === total, texto: `${activos} de ${total} activos` },
  ];
}
