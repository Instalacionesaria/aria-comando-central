// Qué pantallas viajan en el paquete del front, y de qué archivos están hechas. Lo usan el exportador y la prueba 537, que
// avisa cuando una deja de existir: es lo que se rompe al rediseñar, y hasta exportar de nuevo no se nota.

import { posix } from 'node:path';

const MCP_CSS = 'app/mcp.css';
const DE_LA_ENTRADA = 'app/entrar/entrar.css';
const DE_LA_BIENVENIDA = 'app/welcome/activar/bienvenida.css';

/** Qué dibuja cada dirección. `guardia`: la que pide sesión, envuelta como en su `page.tsx`. `hoja`: el estilo que importa
 *  su página y ninguna otra. */
export const PAGINAS = [
  { camino: '/entrar', archivo: 'app/entrar/page.tsx', hoja: DE_LA_ENTRADA },
  { camino: '/mcp', archivo: 'components/mcp/PanelMcp.jsx', guardia: true },
  { camino: '/welcome', archivo: 'components/welcome/Welcome.jsx', guardia: true },
  { camino: '/welcome/activar/[token]', archivo: 'components/welcome/ActivarWelcome.jsx', parametro: 'token', hoja: DE_LA_BIENVENIDA },
  { camino: '/form-cliente', archivo: 'components/formCliente/FormCliente.jsx', guardia: true },
  { camino: '/conectar/no-valido', archivo: 'app/conectar/no-valido/page.tsx' },
  { camino: '/conectar/[pedido]', archivo: 'components/mcp/ConectarPedido.jsx', parametro: 'pedido', guardia: true },
];

const DEL_PANEL = ['aria', 'empresa', 'comprador'];
const TODAS = [...DEL_PANEL, 'nuevo'];
const DE_QUIEN_VENDE = ['empresa', 'aria'];

/** Una sección del panel. Su dirección es la de `lib/panelMcp/menu.ts`: si ahí cambia, la 537 lo dice. */
const seccion = (clave, nombre, hash, personas, ...desde) => ({
  clave, nombre, camino: '/mcp', hash, personas, desde: desde.map((x) => `components/mcp/${x}`), css: [MCP_CSS], con: ['components/mcp/PanelMcp.jsx'],
});
const DOCUMENTO = ['DocumentoDelAgente.jsx', 'TrabajoDelAgente.jsx'];

/**
 * Lo que ofrece la barra. `desde`: los archivos que se copian para la IA son ésos y lo que importan; `con`, además, sin lo que
 * importan. `personas`: quiénes la ven; se abre con la primera.
 */
export const PANTALLAS = [
  { clave: 'entrar', nombre: 'Entrar', camino: '/entrar', personas: TODAS, desde: ['app/entrar/page.tsx'], css: [DE_LA_ENTRADA] },
  { clave: 'menu', nombre: 'Panel · Menú y barra', camino: '/mcp', hash: '#ventas/leads', personas: ['empresa', 'aria', 'comprador'], desde: ['components/mcp/Armazon.jsx'], css: [MCP_CSS] },
  seccion('brief', 'Estrategia · Brief', '#estrategia/brief', ['empresa', 'aria', 'comprador'], 'TrabajoDelAgente.jsx'),
  seccion('research', 'Estrategia · Research', '#estrategia/research', ['comprador', 'empresa', 'aria'], ...DOCUMENTO),
  seccion('estratega', 'Estrategia · Estratega', '#estrategia/estratega', ['comprador', 'empresa', 'aria'], ...DOCUMENTO),
  seccion('leadflow', 'Sistemas · Leadflow', '#sistemas/leadflow', DEL_PANEL, 'ComoFunciona.jsx'),
  seccion('appflow', 'Sistemas · Appflow', '#sistemas/appflow', DEL_PANEL, 'ComoFunciona.jsx'),
  seccion('funnel', 'Marketing · Funnel Builder', '#marketing/funnel_builder', ['comprador', 'empresa', 'aria'], ...DOCUMENTO),
  seccion('copywriter', 'Marketing · Copywriter', '#marketing/copywriter', ['comprador', 'empresa', 'aria'], ...DOCUMENTO),
  seccion('leads', 'Ventas · Leads', '#ventas/leads', ['aria', 'empresa', 'comprador'], 'Leads.jsx'),
  seccion('sales-assistant', 'Ventas · Sales Assistant', '#ventas/sales_assistant', DEL_PANEL, 'TrabajoDelAgente.jsx'),
  seccion('sales-coach', 'Ventas · Sales Coach', '#ventas/sales_coach', DEL_PANEL, 'TrabajoDelAgente.jsx'),
  { clave: 'form', nombre: 'Ventas · Form cliente', camino: '/form-cliente', personas: ['aria', 'empresa'], desde: ['components/formCliente/FormCliente.jsx'], css: [MCP_CSS] },
  seccion('clientes', 'Escala · Clientes', '#escala/clientes', DE_QUIEN_VENDE, 'Clientes.jsx'),
  seccion('onboarding', 'Escala · Form de onboarding', '#escala/onboarding/clientes', DE_QUIEN_VENDE, 'PendientesDelWelcome.jsx', 'OnboardingsDeClientes.jsx', 'FormDeOnboarding.jsx'),
  seccion('preguntas', 'Escala · Preguntas del onboarding', '#escala/onboarding/preguntas', ['empresa'], 'PreguntasDelWelcome.jsx'),
  seccion('conexiones', 'Ajustes · Conexiones', '#ajustes/conexiones', DEL_PANEL, 'PasosDeConexion.jsx'),
  seccion('instrucciones', 'Ajustes · Instrucciones y skills', '#ajustes/instrucciones', ['aria'], 'EditorDeInstrucciones.jsx'),
  seccion('empresas', 'Ajustes · Empresas', '#ajustes/empresas', ['aria'], 'EmpresasDelPanel.jsx'),
  seccion('personas', 'Ajustes · Personas', '#ajustes/personas', ['aria', 'empresa'], 'Personas.jsx', 'AltaDePersona.jsx'),
  { clave: 'bienvenida', nombre: 'Welcome · Bienvenida', camino: '/welcome/activar/demo', personas: ['nuevo'], desde: ['components/welcome/ActivarWelcome.jsx'], css: [DE_LA_BIENVENIDA, MCP_CSS] },
  { clave: 'vencido', nombre: 'Welcome · Enlace vencido', camino: '/welcome/activar/vencido', personas: ['nuevo'], desde: ['components/welcome/ActivarWelcome.jsx'], css: [MCP_CSS] },
  { clave: 'welcome-pendiente', nombre: 'Welcome · Por llenar (sin menú)', camino: '/welcome', personas: ['nuevo'], desde: ['components/welcome/Welcome.jsx'], css: [MCP_CSS] },
  { clave: 'welcome', nombre: 'Welcome · Ya enviado', camino: '/welcome', personas: ['comprador', 'empresa'], desde: ['components/welcome/Welcome.jsx'], css: [MCP_CSS] },
  { clave: 'conectar', nombre: 'Aprobar la conexión', camino: '/conectar/demo', personas: ['aria', 'empresa'], desde: ['components/mcp/ConectarPedido.jsx'], css: [MCP_CSS] },
  { clave: 'no-valido', nombre: 'Conexión no válida', camino: '/conectar/no-valido', personas: DEL_PANEL, desde: ['app/conectar/no-valido/page.tsx'], css: [MCP_CSS] },
];

/** Las respuestas inventadas. `comun.js` no trae rutas: es lo que comparten las demás. */
export const DATOS = ['datos/comun.js', 'datos/personas.js', 'datos/sesion.js', 'datos/conexiones.js', 'datos/actividad.js', 'datos/leads.js', 'datos/documentos.js'];

/** Todo lo que se dibuja, con la guarda que envuelve a las páginas con sesión. */
export const ENTRADAS = ['app/guardia.tsx', ...PAGINAS.map((p) => p.archivo)];

// ── Qué archivos hacen falta ─────────────────────────────────────────────────

export const EXTERNOS = {
  react: 'react/cjs/react.production.js',
  'react/jsx-runtime': 'react/cjs/react-jsx-runtime.production.js',
  'react-dom': 'react-dom/cjs/react-dom.production.js',
  'react-dom/client': 'react-dom/cjs/react-dom-client.production.js',
  scheduler: 'scheduler/cjs/scheduler.production.js',
};

/** El archivo al que lleva un `import`, o `null` si es de los que trae el motor. */
export function resolver(pedido, desde, existe) {
  if (EXTERNOS[pedido]) return null;
  if (!/^(@\/|\.)/.test(pedido)) throw new Error(`${desde} importa «${pedido}» y el motor no lo trae: agrégalo a EXTERNOS`);
  const base = pedido.startsWith('@/') ? pedido.slice(2) : posix.join(posix.dirname(desde), pedido);
  const ruta = ['', '.jsx', '.js', '.tsx', '.ts'].map((e) => base + e).find(existe);
  if (!ruta) throw new Error(`${desde} importa «${pedido}», que no existe`);
  return ruta;
}

/** Los archivos de `entradas` y todo lo que importan. `leer` devuelve el texto sin comentarios. */
export function cierre(entradas, { leer, existe }) {
  const vistos = new Set();
  const ir = (ruta) => {
    if (vistos.has(ruta)) return;
    vistos.add(ruta);
    if (ruta.endsWith('.css')) return;
    // Los `import type` y los que sólo traen tipos se van al compilar.
    for (const m of leer(ruta).matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
      const otro = resolver(m[1], ruta, existe);
      if (otro) ir(otro);
    }
  };
  entradas.forEach(ir);
  return [...vistos];
}
