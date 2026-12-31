// Arma el HTML del front para el equipo de diseño: las pantallas vivas, con su código de verdad y datos de ejemplo.
//
//   node scripts/paquete-front/exportar.mjs [--base origin/main] [--salida docs/paquete-front/front-aria.html]
//
// Lee el código del COMMIT `--base` y no de la carpeta: lo que se manda es lo que está en producción, y el importador
// vuelve a leer ese mismo commit para saber qué cambió. Ver LEEME.md.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import postcss from 'postcss';
import ts from 'typescript';

import { aLF, CARPETAS_EDITABLES, esEditable, RECORTES, sinComentarios } from './comun.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, '..', '..');
const opcion = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const SALIDA = resolve(RAIZ, opcion('--salida', 'docs/paquete-front/front-aria.html'));

const git = (...a) => execFileSync('git', a, { cwd: RAIZ, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const BASE = git('rev-parse', `${opcion('--base', 'origin/main')}^{commit}`).trim();
const EN_BASE = new Set(git('ls-tree', '-r', '--name-only', '-z', BASE).split('\0'));
const cache = new Map();
const leer = (ruta) => {
  if (!cache.has(ruta)) cache.set(ruta, git('show', `${BASE}:${ruta}`));
  return cache.get(ruta);
};
const local = (ruta) => readFileSync(join(AQUI, ruta), 'utf8');

// ── Las pantallas vivas ──────────────────────────────────────────────────────

/** Qué dibuja cada dirección. `guardia`: la que pide sesión, envuelta como en su `page.tsx`. */
const PAGINAS = [
  { camino: '/entrar', archivo: 'app/entrar/page.tsx' },
  { camino: '/mcp', archivo: 'components/mcp/PanelMcp.jsx', guardia: true },
  { camino: '/welcome', archivo: 'components/welcome/Welcome.jsx', guardia: true },
  { camino: '/welcome/activar/[token]', archivo: 'components/welcome/ActivarWelcome.jsx', parametro: 'token' },
  { camino: '/form-cliente', archivo: 'components/formCliente/FormCliente.jsx', guardia: true },
  { camino: '/conectar/no-valido', archivo: 'app/conectar/no-valido/page.tsx' },
  { camino: '/conectar/[pedido]', archivo: 'components/mcp/ConectarPedido.jsx', parametro: 'pedido', guardia: true },
];
const TODAS = ['aria', 'empresa', 'comprador'];
/** Lo que ofrece la barra. `desde`: los archivos que se copian para la IA son ésos y lo que importan. */
const PANTALLAS = [
  { clave: 'entrar', nombre: 'Entrar', camino: '/entrar', personas: TODAS, desde: ['app/entrar/page.tsx'], css: 'app/entrar/entrar.css' },
  { clave: 'conexiones', nombre: 'Panel · Conexiones', camino: '/mcp', hash: '#conexiones', personas: TODAS, desde: ['components/mcp/PasosDeConexion.jsx'] },
  { clave: 'actividad', nombre: 'Panel · Actividad', camino: '/mcp', hash: '#actividad', personas: TODAS, desde: ['components/mcp/Actividad.jsx'] },
  { clave: 'preguntas', nombre: 'Panel · Preguntas del Welcome', camino: '/mcp', hash: '#preguntas', personas: ['empresa'], desde: ['components/mcp/PreguntasDelWelcome.jsx'] },
  { clave: 'instrucciones', nombre: 'Panel · Instrucciones y skills', camino: '/mcp', hash: '#instrucciones', personas: ['aria'], desde: ['components/mcp/EditorDeInstrucciones.jsx'] },
  { clave: 'empresas', nombre: 'Panel · Empresas', camino: '/mcp', hash: '#empresas', personas: ['aria'], desde: ['components/mcp/EmpresasDelPanel.jsx'] },
  { clave: 'personas', nombre: 'Panel · Personas', camino: '/mcp', hash: '#personas', personas: ['aria', 'empresa'], desde: ['components/mcp/Personas.jsx', 'components/mcp/AltaDePersona.jsx'] },
  { clave: 'barra', nombre: 'Panel · Menú y barra lateral', camino: '/mcp', personas: ['empresa', 'aria', 'comprador'], desde: ['components/mcp/BarraDelPanel.jsx'] },
  { clave: 'welcome', nombre: 'Welcome', camino: '/welcome', personas: ['comprador', 'empresa'], desde: ['components/welcome/Welcome.jsx'] },
  { clave: 'activar', nombre: 'Welcome · Activar el acceso', camino: '/welcome/activar/demo', personas: ['comprador'], desde: ['components/welcome/ActivarWelcome.jsx'] },
  { clave: 'vencido', nombre: 'Welcome · Enlace vencido', camino: '/welcome/activar/vencido', personas: ['comprador'], desde: ['components/welcome/ActivarWelcome.jsx'] },
  { clave: 'form', nombre: 'Form cliente', camino: '/form-cliente', personas: ['aria', 'empresa'], desde: ['components/formCliente/FormCliente.jsx'] },
  { clave: 'conectar', nombre: 'Aprobar la conexión', camino: '/conectar/demo', personas: ['aria', 'empresa'], desde: ['components/mcp/ConectarPedido.jsx'] },
  { clave: 'no-valido', nombre: 'Conexión no válida', camino: '/conectar/no-valido', personas: TODAS, desde: ['app/conectar/no-valido/page.tsx'] },
];

// ── Qué archivos hacen falta ─────────────────────────────────────────────────

const EXTERNOS = {
  react: 'react/cjs/react.production.js',
  'react/jsx-runtime': 'react/cjs/react-jsx-runtime.production.js',
  'react-dom': 'react-dom/cjs/react-dom.production.js',
  'react-dom/client': 'react-dom/cjs/react-dom-client.production.js',
  scheduler: 'scheduler/cjs/scheduler.production.js',
};
function resolver(pedido, desde) {
  if (EXTERNOS[pedido]) return null;
  if (!/^(@\/|\.)/.test(pedido)) throw new Error(`${desde} importa «${pedido}» y el motor no lo trae: agrégalo a EXTERNOS`);
  const base = pedido.startsWith('@/') ? pedido.slice(2) : posix.join(posix.dirname(desde), pedido);
  const ruta = ['', '.jsx', '.js', '.tsx', '.ts'].map((e) => base + e).find((r) => EN_BASE.has(r));
  if (!ruta) throw new Error(`${desde} importa «${pedido}», que no existe en ${BASE.slice(0, 7)}`);
  return ruta;
}
const limpios = new Map();
const limpio = (ruta) => {
  if (!limpios.has(ruta)) limpios.set(ruta, sinComentarios(ruta, leer(ruta)).texto);
  return limpios.get(ruta);
};
function cierre(entradas) {
  const vistos = new Set();
  const ir = (ruta) => {
    if (vistos.has(ruta)) return;
    vistos.add(ruta);
    if (ruta.endsWith('.css')) return;
    // Los `import type` y los que sólo traen tipos se van al compilar.
    for (const m of limpio(ruta).matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
      const otro = resolver(m[1], ruta);
      if (otro) ir(otro);
    }
  };
  entradas.forEach(ir);
  return [...vistos];
}
const todos = cierre(['app/guardia.tsx', ...PAGINAS.map((p) => p.archivo)]);
const editables = ['app/mcp.css', ...todos.filter(esEditable).sort((a, b) => Number(b.endsWith('.css')) - Number(a.endsWith('.css')) || a.localeCompare(b))];

/**
 * Los archivos fijos, sólo con lo que las pantallas usan. Varios de `lib/` comparten archivo con funciones del servidor, que
 * el compilado de Next descarta y que no tienen por qué salir de aquí. Como no vuelven al repositorio, recortarlos es gratis.
 */
function recortados() {
  const arboles = new Map(todos.filter((r) => !r.endsWith('.css')).map((r) => [r, ts.createSourceFile(r, limpio(r), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)]));
  const quedan = new Map([...arboles.keys()].filter((r) => !esEditable(r)).map((r) => [r, new Set()]));
  const nombresDe = (n) => {
    if (ts.isVariableStatement(n)) return n.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) ? [d.name.text] : d.name.elements.map((e) => e.name?.getText()).filter(Boolean)));
    if (ts.isImportDeclaration(n)) {
      const c = n.importClause;
      const b = c?.namedBindings;
      return [c?.name?.text, ...(b ? (ts.isNamespaceImport(b) ? [b.name.text] : b.elements.map((e) => e.name.text)) : [])].filter(Boolean);
    }
    return n.name ? [n.name.text] : [];
  };
  const usadosEn = (n) => {
    const x = new Set();
    const ir = (h) => (ts.isIdentifier(h) ? void x.add(h.text) : ts.forEachChild(h, ir));
    ir(n);
    return x;
  };
  const pedirNombre = (ruta, nombre) => {
    if (!quedan.has(ruta)) return;
    const arbol = arboles.get(ruta);
    for (const n of arbol.statements) {
      const porOmision = nombre === 'default' && (ts.isExportAssignment(n) || n.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword));
      if (!porOmision && nombre !== '*' && !nombresDe(n).includes(nombre) && !(ts.isExportDeclaration(n) && n.exportClause?.elements?.some((e) => e.name.text === nombre))) continue;
      sumar(ruta, n);
    }
  };
  const seguirImport = (ruta, n, nombres) => {
    const otro = resolver(n.moduleSpecifier.text, ruta);
    const c = n.importClause;
    if (!otro || !quedan.has(otro) || c?.isTypeOnly) return;
    if (!c) return pedirNombre(otro, '*');
    if (c.name && nombres.has(c.name.text)) pedirNombre(otro, 'default');
    const b = c.namedBindings;
    if (b && ts.isNamespaceImport(b)) pedirNombre(otro, '*');
    else b?.elements.filter((e) => !e.isTypeOnly && nombres.has(e.name.text)).forEach((e) => pedirNombre(otro, (e.propertyName ?? e.name).text));
  };
  const sumar = (ruta, n) => {
    const s = quedan.get(ruta);
    if (s.has(n)) return;
    s.add(n);
    if (ts.isExportDeclaration(n) && n.moduleSpecifier) throw new Error(`${ruta} reexporta de otro archivo y el recorte no lo sigue: agrégalo`);
    const usados = usadosEn(n);
    for (const otra of arboles.get(ruta).statements) {
      if (ts.isImportDeclaration(otra)) {
        if (nombresDe(otra).some((x) => usados.has(x))) {
          s.add(otra);
          seguirImport(ruta, otra, usados);
        }
      } else if (nombresDe(otra).some((x) => usados.has(x))) sumar(ruta, otra);
    }
  };
  for (const [ruta, arbol] of arboles) {
    if (esEditable(ruta)) for (const n of arbol.statements) if (ts.isImportDeclaration(n)) seguirImport(ruta, n, new Set(nombresDe(n)));
    // Lo suelto (una directiva, una llamada) se ejecuta al cargar: se queda.
    if (quedan.has(ruta)) for (const n of arbol.statements) if (ts.isExpressionStatement(n)) sumar(ruta, n);
  }
  pedirNombre('app/guardia.tsx', '*');
  return Object.fromEntries([...quedan].map(([r, s]) => {
    const usados = new Set([...s].filter((n) => !ts.isImportDeclaration(n)).flatMap((n) => [...usadosEn(n)]));
    return [r, arboles.get(r).statements.filter((n) => s.has(n)).map((n) => {
      const b = ts.isImportDeclaration(n) && n.importClause?.namedBindings;
      if (!b || !ts.isNamedImports(b) || n.importClause.name) return n.getText();
      return `import ${n.importClause.isTypeOnly ? 'type ' : ''}{ ${b.elements.filter((e) => usados.has(e.name.text)).map((e) => e.getText()).join(', ')} } from ${n.moduleSpecifier.getText()};`;
    }).join('\n')];
  }).filter(([, t]) => t !== ''));
}
const fijos = recortados();

// ── El CSS de la base, en el orden de `app/globals.css` ──────────────────────

const globales = aLF(leer('app/globals.css'));
const hojas = [...globales.matchAll(/^@import "([^"]+)" layer\(([\w-]+)\)[^;]*;/gm)].map((m) => ({ ruta: m[1], capa: m[2] }));
const enCapa = ({ ruta, capa }) => {
  if (ruta.startsWith('tailwindcss/')) return ''; // Las pantallas vivas no usan ninguna utilidad `tw:` (se comprueba abajo).
  return `@layer ${capa} {\n${limpio(posix.join('app', ruta))}\n}\n`;
};
const corte = hojas.findIndex((h) => h.ruta === './mcp.css');
if (corte === -1) throw new Error('app/globals.css ya no importa ./mcp.css: revisa el orden de las hojas');
if ([...editables, ...Object.keys(fijos)].some((r) => /\btw:[a-z]/.test(limpio(r)))) throw new Error('una pantalla usa utilidades de Tailwind (`tw:`) y el paquete no las trae');
const propias = postcss.parse(globales);
propias.walkComments((c) => void c.remove());
propias.walkAtRules((a) => void (['import', 'theme'].includes(a.name) || (a.name === 'layer' && !a.nodes) ? a.remove() : null));
const ordenDeCapas = /^@layer [^;{]+;/m.exec(globales)[0];
const letra = (nombre, archivo) =>
  `@font-face{font-family:'${nombre}';font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,${readFileSync(join(AQUI, 'motor', archivo)).toString('base64')}) format('woff2')}\n`;
const css = {
  antes:
    `${ordenDeCapas}\n${letra('Geist', 'geist.woff2')}${letra('Geist Mono', 'geist-mono.woff2')}` +
    `:root{--font-geist-sans:'Geist';--font-geist-mono:'Geist Mono'}\n${hojas.slice(0, corte).map(enCapa).join('')}`,
  despues: `${hojas.slice(corte + 1).map(enCapa).join('')}${propias.toString()}`,
};

/** De la base, sólo las reglas que estas pantallas pueden tocar, para que la IA sepa qué estilos ya hay. */
function referencia() {
  const nombres = new Set([...editables, ...Object.keys(fijos)].filter((r) => !r.endsWith('.css')).flatMap((r) => (fijos[r] ?? limpio(r)).match(/[A-Za-z_][\w-]*/g)));
  const partes = hojas.filter((h) => !h.ruta.startsWith('tailwindcss/') && h.ruta !== './mcp.css').map((h) => {
    const raiz = postcss.parse(limpio(posix.join('app', h.ruta)));
    raiz.walkRules((r) => {
      if (r.parent.type === 'atrule' && /keyframes/.test(r.parent.name)) return;
      const quedan = r.selectors.filter((s) => (s.replace(/\[[^\]]*\]|:not\([^)]*\)/g, '').match(/[.#][A-Za-z_][\w-]*/g) ?? []).every((c) => nombres.has(c.slice(1))));
      if (quedan.length === 0) r.remove();
      else r.selectors = quedan;
    });
    raiz.walkAtRules((a) => void (a.nodes?.length === 0 ? a.remove() : null));
    const t = raiz.toString().trim();
    return t === '' ? '' : `/* ${posix.join('app', h.ruta)} */\n${t}\n`;
  });
  return partes.filter(Boolean).join('\n');
}
const laReferencia = referencia();
const variables = [...new Set([...limpio('app/temas.css').matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((m) => m[1]))].filter((v) =>
  editables.some((r) => limpio(r).includes(`var(${v}`)) || laReferencia.includes(`var(${v}`),
);

// ── Las imágenes de la marca ─────────────────────────────────────────────────

const imagenes = {};
for (const r of [...editables, ...Object.keys(fijos)]) {
  for (const [img] of limpio(r).matchAll(/\/brand\/[\w./-]+\.svg/g)) imagenes[img] ??= `data:image/svg+xml;base64,${Buffer.from(leer(`public${img}`).replace(/<!--[\s\S]*?-->/g, '')).toString('base64')}`;
}

// ── Armar ────────────────────────────────────────────────────────────────────

const DATOS = ['datos/comun.js', 'datos/personas.js', 'datos/sesion.js', 'datos/conexiones.js', 'datos/actividad.js'];
const { PERSONAS } = await import('./datos/comun.js');
const pantallas = PANTALLAS.map(({ desde, css: hoja = 'app/mcp.css', ...p }) => ({
  ...p,
  persona: p.personas[0],
  archivos: [hoja, ...(p.camino === '/mcp' && p.clave !== 'barra' ? ['components/mcp/PanelMcp.jsx'] : []), ...cierre(desde).filter((r) => esEditable(r) && !r.endsWith('.css'))]
    .filter((r, i, t) => t.indexOf(r) === i),
}));
const guia = local('guia.txt').trim();
const paquete = {
  nombre: 'front-aria.html', guia, pantallas, paginas: PAGINAS, personas: PERSONAS, carpetas: CARPETAS_EDITABLES, recortes: RECORTES,
  archivosDeDatos: DATOS, variables, imagenes, css, fijos,
  externos: Object.fromEntries(Object.entries(EXTERNOS).map(([k, r]) => [k, readFileSync(join(RAIZ, 'node_modules', r), 'utf8')])),
};

// ── Que no salga nada que no deba ────────────────────────────────────────────
//
// Se mira TODO lo que viaja, también lo que va comprimido: el CSS de la base, las imágenes ya decodificadas y el motor.
const PARA_BLOQUES = [...editables.map((r) => [r, limpio(r)]), ...DATOS.map((r) => [r, local(r)]), ['guia.txt', guia], ['los estilos de la base', laReferencia]];
const TODO_EL_TEXTO = [
  ...PARA_BLOQUES, ...Object.entries(fijos), ['motor.js', local('motor/motor.js')], ['las pantallas', JSON.stringify(pantallas)],
  ...['antes', 'despues'].map((k) => [`el CSS de ${k}`, css[k].replace(/url\(data:font[^)]*\)/g, '')]),
  ...Object.entries(imagenes).map(([r, d]) => [r, Buffer.from(d.split(',')[1], 'base64').toString('utf8')]),
];
const PROHIBIDO = [
  [/\b[\w.+-]+@(?![\w.-]*\.example\b)[\w-]+\.[a-z]{2,}\b/gi, 'un correo que no es de ejemplo'],
  [/\b(?:pit-|sk-|sb_|eyJ|ghp_|github_pat_|EAA|whsec_|AIza|AKIA|xox[abp]-)[\w-]{12,}|\bBearer\s+[\w.-]{16,}/g, 'algo con forma de clave'],
  [/\b(?!00000000-)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, 'un identificador real'],
  [/(?<![\w/+=-])(?=\w*\d)(?=\w*[a-z])(?=\w*[A-Z])[A-Za-z0-9]{20,}(?![\w/+=-])/g, 'algo con forma de identificador o clave'],
  [/\b[\w-]+\.(?:supabase\.co|vercel\.app)\b/g, 'un servidor interno'],
  [/\+\d{1,3}[ -]?\d{3}[ -]?\d{3}[ -]?\d{3,4}\b/g, 'un teléfono'],
];
/** Lo que la pantalla misma muestra como ejemplo dentro de un campo, y los teléfonos inventados de `datos/`. */
const PERMITIDO = /^(carlos@novagrowth\.com|\+51 987 654 321|\+51 912 345 678|\+51 ?900 ?000 ?\d{3})$/;
// Los nombres que no pueden salir, uno por línea, en un archivo que no se sube: nombrarlos aquí sería publicarlos.
const LISTA = join(RAIZ, 'docs/_privado/nombres-que-no-salen.txt');
if (existsSync(LISTA)) {
  for (const n of aLF(readFileSync(LISTA, 'utf8')).split('\n').map((x) => x.trim()).filter((x) => x.length > 2)) PROHIBIDO.push([new RegExp(`(?<![\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'giu'), 'un nombre de la lista privada']);
}
const hallazgos = TODO_EL_TEXTO.flatMap(([r, t]) => PROHIBIDO.flatMap(([re, q]) => [...t.matchAll(re)].filter((m) => !PERMITIDO.test(m[0])).map((m) => `${r}: ${q} — ${m[0]}`)));
if (hallazgos.length > 0) {
  console.error(`No se exporta: hay datos que no pueden salir.\n  ${hallazgos.join('\n  ')}`);
  process.exit(1);
}
for (const [r, t] of PARA_BLOQUES) if (/<\/script|<!--/i.test(t)) throw new Error(`${r} contiene «</script» o «<!--» y rompería el HTML`);

const corto = BASE.slice(0, 12);
const bloque = (r) => `<script type="text/plain" data-archivo="${r}" data-base="${corto}">\n${limpio(r).trimEnd()}\n</script>`;
const comprimido = gzipSync(JSON.stringify({ paquete, sucrase: local('motor/sucrase.min.js'), motor: local('motor/motor.js') }), { level: 9 }).toString('base64');
const html = `<!doctype html>
<html lang="es" data-tema="oscuro" data-theme="dark" style="color-scheme: dark">
<head>
<meta charset="utf-8">
<!--
${guia}
-->
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Front de ARIA</title>
</head>
<body>
<div id="app"></div>

<!-- LO EDITABLE: un bloque por archivo -->

${editables.map(bloque).join('\n\n')}

<!-- FIN DE LO EDITABLE -->

<!-- SÓLO PARA CONSULTAR: los estilos de la base que estas pantallas ya usan. Cambiarlos aquí no tiene efecto: escribe la regla nueva en app/mcp.css. -->
<script type="text/plain" id="estilos-de-la-base">
${laReferencia}</script>

<!-- DATOS DE EJEMPLO: puedes cambiarlos para probar (más filas, textos largos). No vuelven a la aplicación. -->
${DATOS.map((r) => `<script type="text/plain" data-ejemplo="${r}">\n${aLF(local(r)).trimEnd()}\n</script>`).join('\n')}

<!-- EL MOTOR: no tocar -->
<script type="text/plain" id="motor">${comprimido}</script>
<script>
(async () => {
  const pristino = document.documentElement.outerHTML;
  const bytes = Uint8Array.from(atob(document.getElementById('motor').textContent), (c) => c.charCodeAt(0));
  const texto = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const { paquete, sucrase, motor } = JSON.parse(texto);
  (0, eval)(sucrase + '\\n;globalThis.Sucrase = Sucrase;');
  (0, eval)(motor)({ ...paquete, pristino });
})().catch((e) => { document.getElementById('app').textContent = 'No se pudo abrir el paquete: ' + e.message + '. Prueba con una versión reciente de Chrome, Edge, Firefox o Safari.'; });
</script>
</body>
</html>
`;
mkdirSync(dirname(SALIDA), { recursive: true });
writeFileSync(SALIDA, html);
const kb = (n) => `${Math.round(n / 1024)} KB`;
console.log(`${SALIDA}\n  base ${corto} · ${editables.length} archivos editables (${kb(editables.reduce((n, r) => n + limpio(r).length, 0))}) · ${Object.keys(fijos).length} fijos · ${kb(html.length)} en total (motor ${kb(comprimido.length)})`);
for (const p of pantallas) console.log(`  ${p.nombre}: ${p.archivos.length} archivos, ${kb(p.archivos.reduce((n, r) => n + limpio(r).length, 0))}`);
