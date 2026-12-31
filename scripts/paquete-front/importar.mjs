// Mete en el repositorio los cambios que el equipo de diseño hizo en el HTML del front.
//
//   node scripts/paquete-front/importar.mjs <archivo.html | respuesta.txt>          sólo revisa y cuenta qué cambió
//   … --aplicar                 escribe los archivos LISTOS (y corre las pruebas de código que los miran)
//   … --aplicar --con-revisar   escribe también los que piden una mirada, después de haberla dado
//   … --base <commit>           de qué versión salió, si el archivo perdió el dato
//
// Nunca hace commit ni sube nada. Ver LEEME.md.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transform as leerCss } from 'lightningcss';
import postcss from 'postcss';
import ts from 'typescript';

import { aLF, CARPETAS_EDITABLES, esEditable, SUELTOS_EDITABLES, leerBloques, RECORTES, sinComentarios } from './comun.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const git = (...a) => execFileSync('git', a, { cwd: RAIZ, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const enCommit = (sha, ruta) => {
  try {
    return git('show', `${sha}:${ruta}`);
  } catch {
    return null;
  }
};

const conTemporal = (hacer) => {
  const dir = mkdtempSync(join(tmpdir(), 'paquete-front-'));
  try {
    return hacer((nombre, texto) => {
      writeFileSync(join(dir, nombre), texto);
      return join(dir, nombre);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

// ── Volver al archivo original ───────────────────────────────────────────────

/** Los tramos que cambian entre dos textos: `{ desde, quita, pone }`, con líneas desde 0. */
export function tramos(antes, despues, ...opciones) {
  return conTemporal((archivo) => {
    const r = spawnSync('git', ['diff', '--no-index', '--no-color', '-U0', '--minimal', ...opciones, archivo('a', antes), archivo('b', despues)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const salida = [];
    for (const linea of r.stdout.split('\n')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(linea);
      if (m) {
        const quita = m[2] === undefined ? 1 : Number(m[2]);
        // Con cero líneas quitadas, git cuenta la línea ANTERIOR al agregado.
        salida.push({ desde: Number(m[1]) - (quita === 0 ? 0 : 1), quita, pone: [] });
      } else if (linea.startsWith('+') && salida.length > 0) salida.at(-1).pone.push(linea.slice(1));
    }
    return salida;
  });
}

/**
 * El archivo original, con sus comentarios, más los cambios hechos sobre la copia sin comentarios.
 *
 * Una línea que sólo cambió de sangrado no cuenta como cambio: toma el sangrado nuevo, y con ella los comentarios que tiene
 * encima. Sin eso, envolver un bloque en un `<div>` se llevaba todos los comentarios de adentro.
 * @returns {{texto: string, perdidos: string[]}} `perdidos`: los comentarios que estaban dentro de lo que se reemplazó.
 */
export function volverAlOriginal(ruta, original, editado, abajo = false) {
  const { texto: limpio, mapa } = sinComentarios(ruta, original);
  const lineas = aLF(original).split('\n');
  const deLimpio = limpio.split('\n').slice(0, -1);
  const deEditado = editado.replace(/\n$/, '').split('\n');
  const sangrado = (l) => /^\s*/.exec(l)[0];
  const perdidos = [];
  const cambios = tramos(limpio, editado, '-w');

  // 1. Las líneas que siguen estando: su sangrado.
  let j = 0;
  let k = 0;
  for (let i = 0; i < deLimpio.length; i++) {
    while (k < cambios.length && cambios[k].quita === 0 && cambios[k].desde === i) j += cambios[k++].pone.length;
    if (k < cambios.length && cambios[k].quita > 0 && cambios[k].desde === i) {
      i += cambios[k].quita - 1;
      j += cambios[k++].pone.length;
      continue;
    }
    const [vieja, nueva, n] = [deLimpio[i], deEditado[j++] ?? '', mapa[i]];
    if (vieja === nueva) continue;
    if (lineas[n].trimEnd() === vieja) lineas[n] = nueva;
    else if (vieja.trim() === nueva.trim()) lineas[n] = sangrado(nueva) + lineas[n].trimStart();
    else {
      perdidos.push(lineas[n].trim());
      lineas[n] = nueva;
    }
    for (let c = n - 1; c > (i === 0 ? -1 : mapa[i - 1]) && lineas[c].trim() !== ''; c--) {
      if (lineas[c].startsWith(sangrado(vieja))) lineas[c] = sangrado(nueva) + lineas[c].slice(sangrado(vieja).length);
    }
  }

  // 2. Lo que se agregó, se quitó o se reemplazó, de abajo hacia arriba para no correr los números.
  for (const t of cambios.reverse()) {
    if (t.quita === 0) {
      // Un agregado va pegado a la línea de arriba, así no se mete entre un comentario y lo que comenta. Salvo después de
      // un «(»: ahí el comentario es del código que sigue, y quedaría dentro del dibujo, como texto.
      const debajo = t.desde > 0 && mapa[t.desde] !== undefined && (abajo || /[(]\s*$/.test(deLimpio[t.desde - 1]));
      lineas.splice(t.desde === 0 ? mapa[0] ?? 0 : debajo ? mapa[t.desde] : mapa[t.desde - 1] + 1, 0, ...t.pone);
      continue;
    }
    const a = mapa[t.desde];
    const b = mapa[t.desde + t.quita - 1];
    const vivas = new Map(mapa.slice(t.desde, t.desde + t.quita).map((n, i) => [n, deLimpio[t.desde + i]]));
    for (let n = a; n <= b; n++) {
      const queda = vivas.get(n);
      if (lineas[n].trim() !== '' && (queda === undefined || lineas[n].trimEnd() !== queda)) perdidos.push(lineas[n].trim());
    }
    lineas.splice(a, b - a + 1, ...t.pone);
  }
  return { texto: lineas.join('\n'), perdidos };
}

// ── Qué cambió de verdad ─────────────────────────────────────────────────────
//
// Se lista lo PERMITIDO y no lo peligroso. `esqueleto()` escribe el archivo sin lo que es puro diseño —textos, clases,
// estilos literales, envoltorios—, y un archivo sólo queda LISTO si su esqueleto es idéntico al de antes, en el mismo
// orden. Cualquier otra diferencia se muestra y pide una mirada. Lo de abajo (`PELIGROS`, las llamadas) sólo decide qué
// se rechaza sin más. La primera versión hacía lo contrario, y una revisión coló diez cambios dañinos como LISTOS.

/** Las etiquetas que sólo acomodan: se pueden agregar, quitar o cambiar una por otra. */
const DE_DISENO = new Set(
  ('div span p h1 h2 h3 h4 h5 h6 section article header footer main aside nav ul ol li dl dt dd b i em strong small hr br code pre ' +
    'figure figcaption table thead tbody tr th td svg g path circle rect line polyline polygon ellipse defs linearGradient radialGradient stop').split(' '),
);
const DE_SVG = new Set('svg g path circle rect line polyline polygon ellipse defs linearGradient radialGradient stop'.split(' '));
/** Las propiedades de los componentes propios que son un texto que se lee. */
const DE_TEXTO = /^(titulo|subtitulo|ayuda|bajada|etiqueta|nota|title|alt|placeholder|aria-(label|description))$/;
/** Las claves de un objeto que guardan un texto que se lee. */
const CLAVE_DE_TEXTO = /^(nombre|texto|titulo|subtitulo|ayuda|bajada|etiqueta|nota|descripcion)$/;
const ATRIBUTO_SVG = /^(xmlns|viewBox|d|fill|fillRule|fillOpacity|clipRule|stroke|stroke[A-Z]\w*|width|height|cx|cy|r|rx|ry|x|y|x1|x2|y1|y2|points|transform|offset|stopColor|stopOpacity|opacity|gradientUnits|gradientTransform|preserveAspectRatio|focusable|pathLength|vectorEffect)$/;
const W3 = /https?:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink)/g;
const DIRECCION = /(?:https?:|ftp:|wss?:)|\/\/|url\s*\(|image-set|@import|\\/i;

const leerArbol = (ruta, texto) => ts.createSourceFile(ruta, texto, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const nombreDe = (n, arbol) => n.getText(arbol);

/** Un estilo que no puede llevar datos: un objeto de literales, o nada. Un texto o un número en `style` tumba la pantalla. */
function estiloLiteral(n) {
  if (ts.isParenthesizedExpression(n)) return estiloLiteral(n.expression);
  if (ts.isIdentifier(n) && n.text === 'undefined') return true;
  const valor = (v) =>
    ts.isStringLiteralLike(v) ? !DIRECCION.test(v.text) : ts.isNumericLiteral(v) || (ts.isPrefixUnaryExpression(v) && ts.isNumericLiteral(v.operand));
  return ts.isObjectLiteralExpression(n) && n.properties.every((x) => ts.isPropertyAssignment(x) && (ts.isIdentifier(x.name) || ts.isStringLiteral(x.name)) && valor(x.initializer));
}
/** Lo que esconde o tapa algo, en un estilo o en una regla. */
const ESCONDE = /^(display:none|visibility:(hidden|collapse)|opacity:0?(\.0+)?%?|pointer-?events:none|position:fixed|z-?index:\d{4,}|content-?visibility:hidden|clip-?path:.*|(font-?size|width|height|max-?width|max-?height|scale):0(px|%)?)$/i;

/**
 * El archivo sin diseño: un renglón por pieza, en orden.
 * @returns {{texto: string, piezas: string, sinCadenas: string, cuantas: number, textos: string[], ramas: string[][], esconde: string[], clases: Set<string>}}
 */
export function esqueleto(ruta, texto) {
  const arbol = leerArbol(ruta, texto);
  const sale = [];
  const sinCadenas = [];
  const textos = [];
  const ramas = [];
  const esconde = [];
  const clases = new Set();
  const decir = (x, neutro = x) => {
    sale.push(x);
    sinCadenas.push(neutro);
  };
  const anotarClases = (t) => t.split(/\s+/).forEach((c) => c && clases.add(c));
  const anotarEstilo = (n) => {
    if (ts.isObjectLiteralExpression(n)) for (const x of n.properties) if (x.initializer) {
      const d = `${nombreDe(x.name, arbol).replace(/['"]/g, '')}:${ts.isStringLiteralLike(x.initializer) ? x.initializer.text : nombreDe(x.initializer, arbol)}`.replace(/\s/g, '');
      if (ESCONDE.test(d)) esconde.push(d);
    }
    ts.forEachChild(n, anotarEstilo);
  };

  const enPedir = (n) => {
    for (let p = n.parent; p; p = p.parent) if (ts.isCallExpression(p) && nombreDe(p.expression, arbol) === 'pedir') return true;
    return false;
  };
  /**
   * Una frase que se lee. Sólo donde se sabe que termina en la pantalla: `setAviso('…')` o `titulo: '…'`. Cualquier otra
   * cadena del código puede ser un dato, y se muestra.
   */
  const esFrase = (n) =>
    /\p{L}\s+\S/u.test(n.text) && !DIRECCION.test(n.text) && !/[<>{}]|\/api/.test(n.text) && !enPedir(n) &&
    ((ts.isPropertyAssignment(n.parent) && n.parent.initializer === n && CLAVE_DE_TEXTO.test(nombreDe(n.parent.name, arbol))) ||
      (ts.isCallExpression(n.parent) && /^set[A-Z]\w*$/.test(nombreDe(n.parent.expression, arbol))));

  const literal = (n) => {
    if (esFrase(n)) {
      textos.push(n.text);
      decir('«texto»');
    } else decir(JSON.stringify(n.text), ts.isImportDeclaration(n.parent) || ts.isExpressionStatement(n.parent) ? JSON.stringify(n.text) : '«cadena»');
  };
  const dosLiterales = (n) => n && ts.isConditionalExpression(n) && ts.isStringLiteralLike(n.whenTrue) && ts.isStringLiteralLike(n.whenFalse);

  const atributo = (a, etiqueta, deDiseno) => {
    if (ts.isJsxSpreadAttribute(a)) return [`...`, a.expression];
    const nombre = nombreDe(a.name, arbol);
    let valor = a.initializer;
    if (valor && ts.isJsxExpression(valor)) valor = valor.expression;
    if (valor && ts.isStringLiteralLike(valor)) {
      const v = valor.text;
      if (nombre === 'className') return void anotarClases(v) ?? null;
      if (nombre === 'style') return ['style TEXTO', JSON.stringify(v)];
      if (nombre === 'xmlns' && v.replace(W3, '') === '') return null;
      // Lo que sólo se lee puede nombrar una dirección: `placeholder="https://tuempresa.com"` no carga nada.
      if (DE_TEXTO.test(nombre)) return void textos.push(v) ?? null;
      if (/^(role|aria-hidden|aria-roledescription)$/.test(nombre)) return null;
      if (!DIRECCION.test(v)) {
        if (/^data-/.test(nombre) && deDiseno) return null;
        if (DE_SVG.has(etiqueta) && ATRIBUTO_SVG.test(nombre)) return null;
      }
      return [nombre, JSON.stringify(v)];
    }
    if (nombre === 'style' && valor) anotarEstilo(valor);
    if (nombre === 'style' && valor && estiloLiteral(valor)) return null;
    if (nombre === 'style' && valor && ts.isConditionalExpression(valor) && estiloLiteral(valor.whenTrue) && estiloLiteral(valor.whenFalse)) {
      ramas.push([nombreDe(valor.whenTrue, arbol), nombreDe(valor.whenFalse, arbol)].map((x) => x.replace(/\s+/g, '')));
      return ['style ?', valor.condition];
    }
    if (nombre === 'aria-hidden' && (!valor || /^(true|false)$/.test(nombreDe(valor, arbol)))) return null;
    if (DE_SVG.has(etiqueta) && ATRIBUTO_SVG.test(nombre) && valor && ts.isNumericLiteral(valor)) return null;
    // Una clase que elige entre literales: cambian los nombres, no la condición.
    if (nombre === 'className' && dosLiterales(valor)) {
      [valor.whenTrue, valor.whenFalse].forEach((x) => anotarClases(x.text));
      ramas.push([valor.whenTrue.text, valor.whenFalse.text]);
      return ['className ?', valor.condition];
    }
    return [nombre, valor ?? 'true'];
  };

  const abrir = (apertura) => {
    const etiqueta = nombreDe(apertura.tagName, arbol);
    const deDiseno = DE_DISENO.has(etiqueta);
    const quedan = apertura.attributes.properties.map((a) => atributo(a, etiqueta, deDiseno)).filter(Boolean);
    quedan.sort((a, b) => (a[0] === '...' || b[0] === '...' ? 0 : a[0].localeCompare(b[0])));
    if (deDiseno && quedan.length === 0) return null;
    // Una etiqueta que sólo acomoda pero lleva algo que hace: se anota lo que hace, no cuál es.
    const como = deDiseno ? 'caja' : etiqueta;
    decir(`<${como}>`);
    for (const [k, v] of quedan) {
      if (typeof v === 'string') decir(`${k}=${v}`);
      else {
        decir(`${k}=`);
        ir(v);
      }
    }
    return como;
  };

  const ir = (n) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) {
      const suelto = !(ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent));
      if (suelto) decir('⟦');
      if (ts.isJsxSelfClosingElement(n)) {
        const como = abrir(n);
        if (como) decir('/>');
      } else {
        const como = ts.isJsxElement(n) ? abrir(n.openingElement) : null;
        // Sin `value`, lo que se manda al elegirla es el texto.
        if (como === 'option' && !n.openingElement.attributes.properties.some((a) => a.name && nombreDe(a.name, arbol) === 'value')) decir(JSON.stringify(n.children.map((h) => nombreDe(h, arbol)).join('').trim()));
        n.children.forEach(ir);
        if (como) decir(`</${como}>`);
      }
      if (suelto) decir('⟧');
      return;
    }
    if (ts.isJsxText(n)) {
      if (n.text.trim() !== '') textos.push(n.text.replace(/\s+/g, ' ').trim());
      return;
    }
    if (ts.isJsxExpression(n)) {
      if (!n.expression) return;
      // `{' '}` y `{'un texto'}` son texto.
      if (ts.isStringLiteralLike(n.expression)) return void (n.expression.text.trim() !== '' && textos.push(n.expression.text));
      // `{ocupado ? 'Guardando…' : 'Guardar'}`: dos textos y una condición.
      if (dosLiterales(n.expression)) {
        decir('{');
        ir(n.expression.condition);
        decir('? «texto» : «texto» }');
        textos.push(n.expression.whenTrue.text, n.expression.whenFalse.text);
        return;
      }
      decir('{');
      ir(n.expression);
      decir('}');
      return;
    }
    if (ts.isStringLiteralLike(n)) return literal(n);
    if (ts.isParenthesizedExpression(n) && (ts.isJsxElement(n.expression) || ts.isJsxSelfClosingElement(n.expression) || ts.isJsxFragment(n.expression))) return ir(n.expression);
    const hijos = n.getChildren(arbol);
    if (hijos.length === 0) {
      const t = nombreDe(n, arbol);
      if (ts.isTemplateLiteralToken(n)) decir(t, '«cadena»');
      else if (t !== '' && t !== ';') decir(t);
      return;
    }
    // El «;» es formato, pero `if (x); return` no es `if (x) return`: se marca dónde empieza y termina cada sentencia.
    const sentencia = ts.isStatement(n) || ts.isForStatement(n);
    if (sentencia) decir(`⟨${ts.isForStatement(n) ? `for ${!!n.initializer} ${!!n.condition} ${!!n.incrementor}` : ''}`);
    hijos.forEach((h, i) => {
      // La coma del final y los paréntesis de `(x) =>` son formato.
      if (h.kind === ts.SyntaxKind.CommaToken && n.kind === ts.SyntaxKind.SyntaxList && i === hijos.length - 1) return;
      if (ts.isArrowFunction(n) && (h.kind === ts.SyntaxKind.OpenParenToken || h.kind === ts.SyntaxKind.CloseParenToken)) return;
      ir(h);
    });
    if (sentencia) decir('⟩');
  };
  ir(arbol);

  // Un renglón por pieza chica es ilegible: se corta en cada llave, etiqueta y sentencia, que es donde conviene mirar.
  const renglones = [];
  let r = '';
  const cerrarRenglon = () => { if (r !== '') renglones.push(r); r = ''; };
  for (const x of sale) {
    if (x === '⟩') continue;
    if (/^⟨/.test(x)) {
      cerrarRenglon();
      continue;
    }
    if (/^(<|⟦|⟧|\/>|const$|let$|return$|if$|throw$|function$|import$|export$|case$|await$|\}$)/.test(x)) cerrarRenglon();
    r = r === '' ? x : `${r} ${x}`;
    if (x === '{' || x === '}' || x === '⟧' || x === '/>') cerrarRenglon();
  }
  cerrarRenglon();
  return { texto: `${renglones.join('\n')}\n`, piezas: sale.join('\u0001'), sinCadenas: sinCadenas.join('\u0001'), cuantas: sale.length, textos, ramas, esconde, clases };
}

/** Lo que conecta con el servidor: cada llamada entera, cada camino de `/api/` y cada vez que se nombra `pedir`. */
function llamadas(ruta, texto) {
  const arbol = leerArbol(ruta, texto);
  const lista = [];
  const impresor = ts.createPrinter({ removeComments: true });
  const normal = (n) => impresor.printNode(ts.EmitHint.Unspecified, n, arbol).replace(/'((?:[^'\\]|\\.)*)'/g, '"$1"').replace(/\s+/g, ' ').replace(/,\s*([}\])])/g, ' $1');
  const ir = (n) => {
    if (ts.isCallExpression(n) && nombreDe(n.expression, arbol) === 'pedir') lista.push(normal(n));
    else if (ts.isIdentifier(n) && n.text === 'pedir' && !(ts.isCallExpression(n.parent) && n.parent.expression === n)) lista.push(`pedir en: ${normal(n.parent)}`);
    if ((ts.isStringLiteralLike(n) || ts.isTemplateHead(n)) && /\/api\b/.test(n.text)) lista.push(n.text);
    ts.forEachChild(n, ir);
  };
  ir(arbol);
  return lista;
}

const SOLAS = new Set(['br', 'hr', 'img', 'input', 'stop', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);
const BLOQUES = new Set('div p h1 h2 h3 h4 h5 h6 section article header footer main aside nav ul ol dl table form fieldset hr pre figure'.split(' '));
const PADRES = { td: ['tr'], th: ['tr'], tr: ['thead', 'tbody', 'tfoot'], option: ['select', 'optgroup', 'datalist'] };
const MANDAN = new Set(['formAction', 'srcSet', 'httpEquiv', 'ping', 'dangerouslySetInnerHTML', 'srcDoc']);
/** Las etiquetas puestas donde no pueden ir, y los atributos que mandan datos afuera. */
function malPuestas(ruta, texto) {
  const arbol = leerArbol(ruta, texto);
  const mal = [];
  const ir = (n, padres) => {
    let dentro = padres;
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const a = ts.isJsxElement(n) ? n.openingElement : n;
      const e = nombreDe(a.tagName, arbol);
      const padre = padres.at(-1);
      const enSvg = padres.includes('svg');
      if (SOLAS.has(e) && ts.isJsxElement(n) && n.children.some((h) => !ts.isJsxText(h) || h.text.trim() !== '')) mal.push(`<${e}> con algo adentro`);
      if (/^[a-z]/.test(e)) {
        if (DE_SVG.has(e) && e !== 'svg' && padres.length > 0 && !enSvg && padres.every((x) => /^[a-z]/.test(x))) mal.push(`<${e}> fuera de un <svg>`);
        if (enSvg && !DE_SVG.has(e) && !/^(title|desc|use|clipPath|mask|pattern|text|tspan|filter|symbol|animate\w*|fe[A-Z]\w*)$/.test(e)) mal.push(`<${e}> dentro de un <svg>`);
        if (padres.includes('p') && BLOQUES.has(e) && padres.slice(padres.lastIndexOf('p')).every((x) => /^[a-z]/.test(x))) mal.push(`<${e}> dentro de un <p>`);
        if (PADRES[e] && padre && /^[a-z]/.test(padre) && !PADRES[e].includes(padre)) mal.push(`<${e}> dentro de <${padre}>`);
      }
      for (const x of a.attributes.properties) if (x.name && MANDAN.has(nombreDe(x.name, arbol))) mal.push(`el atributo ${nombreDe(x.name, arbol)}, que manda datos o mete HTML`);
      dentro = [...padres, e];
    }
    ts.forEachChild(n, (h) => ir(h, dentro));
  };
  ir(arbol, []);
  return mal;
}

/** Lo que un cambio de diseño no necesita. Si aparece MÁS veces que antes, el archivo no se aplica. */
const PELIGROS = [
  [/\b(fetch|XMLHttp[A-Z]\w*|WebSocket|EventSource|sendBeacon|importScripts)\b/g, 'habla con un servidor por fuera de pedir()'],
  [/\beval\b|\bFunction\s*\(|\bimport\s*\(/g, 'ejecuta código armado en el momento'],
  [/dangerouslySetInnerHTML|\b(?:inner|outer)HTML\b|insertAdjacentHTML|srcDoc|document\.write/g, 'mete HTML sin filtrar'],
  [/\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/g, 'toca lo guardado en el navegador'],
  [/postMessage|window\.open|window\.parent|window\.top|(?:window|self|globalThis)\s*\[/g, 'habla con otras ventanas o esconde qué usa'],
  [/(?:https?:)?\/\/[\w-]+\.[\w.-]+|https?:/g, 'apunta a un sitio de internet'],
  [/\b(?:javascript|vbscript):/gi, 'usa una dirección que ejecuta código'],
  [/<\s*(?:script|iframe|object|embed|base|meta|link|style|video|audio|source)\b|\bnew\s+Image\b/gi, 'agrega algo que carga cosas de afuera'],
  [/process\.env/g, 'lee la configuración del servidor'],
];
const veces = (texto, re) => {
  const n = new Map();
  for (const [x] of texto.matchAll(re)) n.set(x, (n.get(x) ?? 0) + 1);
  return n;
};
const deMas = (antes, despues) => [...despues].filter(([k, n]) => n > (antes.get(k) ?? 0)).map(([k]) => k);
const contar = (lista) => lista.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());

/** El código más el valor ya resuelto de cada cadena: `https:&#47;&#47;` y `'\x2f\x2f'` se leen como lo que son. */
function conCadenasResueltas(ruta, texto) {
  const arbol = leerArbol(ruta, texto);
  const valores = [];
  const seLee = [];
  const ir = (n) => {
    if (ts.isJsxText(n) || (ts.isJsxAttribute(n) && DE_TEXTO.test(nombreDe(n.name, arbol)) && n.initializer && ts.isStringLiteral(n.initializer))) {
      seLee.push([n.getStart(arbol), n.end]);
      return;
    }
    // La concatenación de literales se junta: `'https:/' + '/x.com'`.
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const partes = [];
      const juntar = (x) => (ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.PlusToken ? (juntar(x.left), juntar(x.right)) : partes.push(ts.isStringLiteralLike(x) ? x.text : '\u0000'));
      if (!(ts.isBinaryExpression(n.parent) && n.parent.operatorToken.kind === ts.SyntaxKind.PlusToken)) {
        juntar(n);
        valores.push(partes.join(''));
      }
    } else if (ts.isStringLiteralLike(n) || ts.isTemplateLiteralToken(n)) {
      if (n.text !== n.getText(arbol).slice(1, -1)) valores.push(n.text);
    }
    ts.forEachChild(n, ir);
  };
  ir(arbol);
  let codigo = texto;
  for (const [a, b] of seLee.reverse()) codigo = `${codigo.slice(0, a)}${codigo.slice(b)}`;
  return `${codigo}\n${valores.join('\n')}`.replace(W3, '');
}

/** Los nombres que no existen o se declaran dos veces: la sintaxis está bien y la pantalla se cae igual. */
function nombresRotos(ruta, texto) {
  const nombre = '/x.tsx';
  const opciones = { allowJs: true, checkJs: true, noEmit: true, noResolve: true, strict: false, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, lib: ['lib.esnext.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], types: [] };
  const casa = (nombresRotos.casa ??= ts.createCompilerHost(opciones));
  const guardadas = (nombresRotos.guardadas ??= new Map());
  const host = {
    ...casa,
    fileExists: (f) => f === nombre || casa.fileExists(f),
    readFile: (f) => (f === nombre ? texto : casa.readFile(f)),
    getSourceFile: (f, v) => {
      if (f === nombre) return ts.createSourceFile(f, texto, v, true, ts.ScriptKind.TSX);
      if (!guardadas.has(f)) guardadas.set(f, casa.getSourceFile(f, v));
      return guardadas.get(f);
    },
  };
  const programa = ts.createProgram([nombre], opciones, host);
  return programa
    .getSemanticDiagnostics(programa.getSourceFile(nombre))
    .filter((d) => [2304, 2552, 2451, 2300, 2503].includes(d.code) && !/'(JSX|React|PageProps)'/.test(ts.flattenDiagnosticMessageText(d.messageText, ' ')))
    .map((d) => texto.slice(d.start, d.start + d.length));
}

// ── El CSS ───────────────────────────────────────────────────────────────────

const sinEscapesCss = (t) => t.replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff))).replace(/\\(.)/g, '$1');
const clasesDe = (t) => new Set([...t.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]));
/** Lo que definen las OTRAS hojas: una regla suelta sobre sus clases, o una animación con su nombre, cambia otras pantallas. */
function compartido(ruta) {
  const guardado = (compartido.guardado ??= new Map());
  if (!guardado.has(ruta)) {
    const otras = git('ls-files', '*.css').trim().split('\n').filter((r) => r !== ruta && r.startsWith('app/')).map((r) => aLF(readFileSync(join(RAIZ, r), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, ''));
    guardado.set(ruta, { clases: new Set(otras.flatMap((t) => [...clasesDe(t)])), animaciones: new Set(otras.flatMap((t) => [...t.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]))) });
  }
  return guardado.get(ruta);
}
/** ¿El selector cuelga de una clase propia? Lo de `:not()` no cuenta; `:is()` cuenta si todas sus opciones cuelgan. */
function cuelga(selector, propia) {
  const s = sinEscapesCss(selector).replace(/"[^"]*"|'[^']*'/g, '').replace(/\[[^\]]*\]/g, '');
  for (const m of s.matchAll(/:(?:is|where)\(((?:[^()]|\([^()]*\))*)\)/g)) if (m[1].split(',').every((x) => cuelga(x, propia))) return true;
  return [...clasesDe(s.replace(/:[\w-]+\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, ''))].some(propia);
}
const claveDe = (r) => {
  let k = r.selector?.replace(/\s+/g, ' ') ?? '';
  for (let x = r.parent; x && x.type !== 'root'; x = x.parent) k = `${x.selector ?? `@${x.name} ${x.params}`} ${k}`;
  return k;
};

function revisarCss(ruta, antes, despues, rechazos, avisos) {
  let raiz;
  try {
    raiz = postcss.parse(despues);
    leerCss({ filename: ruta, code: Buffer.from(despues) });
  } catch (e) {
    rechazos.push(`no se puede leer: ${e.reason ?? e.message}${e.line ?? e.loc?.line ? ` (línea ${e.line ?? e.loc.line})` : ''}`);
    return;
  }
  raiz.walkComments((c) => void c.remove());
  const vieja = postcss.parse(antes);
  vieja.walkComments((c) => void c.remove());
  const resuelto = (t) => sinEscapesCss(t).replace(W3, '');
  const de = (t) => veces(resuelto(t), /url\(\s*(?!['"]?(?:data:image\/|#|\/brand\/(?!\.)[\w-]+(?:\/[\w-]+)*\.\w+['"]?\s*\)))[^)]*\)|image-set|(?:https?:)?\/\/[\w-]+\.[\w.-]+|https?:|expression\s*\(|javascript:/gi);
  const nuevos = deMas(de(vieja.toString()), de(raiz.toString()));
  if (nuevos.length > 0) rechazos.push(`apunta a un sitio de internet o a un lugar que no es /brand/: ${nuevos.join(', ')}`);
  const { clases, animaciones } = compartido(ruta);
  const cuadros = new Map();
  vieja.walkAtRules(/keyframes$/i, (a) => void cuadros.set(a.params, a.toString().replace(/\s+/g, '')));
  raiz.walkAtRules((a) => {
    const n = sinEscapesCss(a.name).toLowerCase();
    if (/keyframes$/.test(n)) {
      if (animaciones.has(a.params) && cuadros.get(a.params) !== a.toString().replace(/\s+/g, '')) avisos.push(`la animación «${a.params}» ya existe en otra hoja y cambiaría toda la aplicación: ponle otro nombre`);
    } else if (n === 'property') avisos.push(`agrega @property ${a.params}, que vale para toda la aplicación`);
    else if (!['media', 'supports', 'container'].includes(n) && !antes.includes(`@${n}`)) rechazos.push(`agrega @${n}: las hojas, las capas y las letras se cargan desde la aplicación`);
  });
  const deAntes = new Set();
  const declaradas = new Set();
  const decl = (d) => `${d.prop}:${d.value}`.replace(/\s/g, '');
  vieja.walkRules((r) => {
    r.selectors.forEach((x) => deAntes.add(x.replace(/\s+/g, ' ')));
    r.each((d) => void (d.type === 'decl' && declaradas.add(`${claveDe(r)}|${decl(d)}`)));
  });
  const propia = (c) => !clases.has(c);
  const generales = new Set();
  const esconde = new Set();
  raiz.walkRules((r) => {
    let madre = false;
    for (let x = r.parent; x && x.type !== 'root'; x = x.parent) {
      if (x.type === 'atrule' && /keyframes/i.test(x.name)) return;
      if (x.type === 'rule' && x.selectors.every((y) => cuelga(y, propia))) madre = true;
    }
    for (const x of r.selectors) if (!madre && !deAntes.has(x.replace(/\s+/g, ' ')) && !cuelga(x, propia)) generales.add(x);
    r.each((d) => {
      if (d.type === 'decl' && ESCONDE.test(decl(d)) && !declaradas.has(`${claveDe(r)}|${decl(d)}`)) esconde.add(`${claveDe(r).slice(0, 100)} → ${decl(d)}`);
    });
  });
  const lista = (x) => [...x].slice(0, 12).map((y) => `\n        ${y.slice(0, 160)}`).join('');
  if (generales.size > 0) avisos.push(`reglas que pueden cambiar otras pantallas, porque no cuelgan de una clase de éstas:${lista(generales)}`);
  if (esconde.size > 0) avisos.push(`reglas que esconden o tapan algo:${lista(esconde)}`);
}

/** Las clases que el código busca para mover el foco: si se renombran, deja de encontrarlas. */
function clasesDelCodigo() {
  return (clasesDelCodigo.guardadas ??= new Set(
    rutasEditables().filter((r) => !r.endsWith('.css')).flatMap((r) =>
      [...sinComentarios(r, readFileSync(join(RAIZ, r), 'utf8')).texto.matchAll(/(?:querySelector(?:All)?|closest|matches)\(\s*(['"`])([^'"`]+)\1/g)].flatMap((m) => [...clasesDe(m[2])]),
    ),
  ));
}
const rutasEditables = () => git('ls-files', ...CARPETAS_EDITABLES, ...SUELTOS_EDITABLES).trim().split('\n').filter((r) => esEditable(r) && existsSync(join(RAIZ, r)));

/** Dos renglones parecidos, recortados alrededor de lo que cambia: el comienzo igual no dice nada. */
function diferencia(viejas, nuevas) {
  const corta = (x, a, b) => `${a > 60 ? '…' : ''}${x.slice(Math.max(0, a - 60), x.length - Math.max(0, b - 60))}${b > 60 ? '…' : ''}`;
  if (viejas.length === nuevas.length) {
    return viejas.flatMap((v, i) => {
      const n = nuevas[i];
      let a = 0;
      while (a < v.length && a < n.length && v[a] === n[a]) a++;
      let b = 0;
      while (b < v.length - a && b < n.length - a && v[v.length - 1 - b] === n[n.length - 1 - b]) b++;
      return [`- ${corta(v, a, b)}`, `+ ${corta(n, a, b)}`];
    });
  }
  return [...viejas.map((x) => `- ${x}`), ...nuevas.map((x) => `+ ${x}`)];
}

/** @returns {{rechazos: string[], avisos: string[], notas: string[]}} */
export function revisar(ruta, antes, despues) {
  const rechazos = [];
  const avisos = [];
  const notas = [];
  const recorte = RECORTES.map((r) => new RegExp(r, 'i')).find((r) => r.test(despues) && !r.test(antes));
  if (antes !== '' && despues.length < antes.length * 0.5) avisos.push(`quedó en menos de la mitad (${antes.length} → ${despues.length} letras): ¿llegó completo?`);
  if (ruta.endsWith('.css')) {
    const selectores = (t) => { try { let n = 0; postcss.parse(t).walkRules((x) => void (n += x.selectors.length)); return n; } catch { return 0; } };
    if (recorte && selectores(despues) < selectores(antes)) rechazos.push(`parece recortado: trae «${recorte.exec(despues)[0].trim()}» y tiene menos reglas que antes`);
    revisarCss(ruta, antes, despues, rechazos, avisos);
    return { rechazos, avisos, notas };
  }

  let limpio;
  try {
    limpio = sinComentarios(ruta, despues).texto;
  } catch (e) {
    return { rechazos: [...rechazos, e.message], avisos, notas };
  }
  const [ea, ed] = [esqueleto(ruta, antes), esqueleto(ruta, limpio)];
  const falta = ed.cuantas < ea.cuantas || ed.textos.length < ea.textos.length;
  if (antes !== '' && falta && (recorte || /(\/\/|\/\*)\s*(\.\.\.|…)/.test(despues))) rechazos.push('parece recortado: tiene un comentario de «el resto sigue igual» y le falta código');
  const [antesR, limpioR] = [conCadenasResueltas(ruta, antes), conCadenasResueltas(ruta, limpio)];
  for (const [re, que] of PELIGROS) {
    const nuevos = deMas(veces(antesR, re), veces(limpioR, re));
    if (nuevos.length > 0) rechazos.push(`${que}: ${nuevos.join(', ')}`);
  }
  const fuera = deMas(contar(malPuestas(ruta, antes)), contar(malPuestas(ruta, limpio)));
  if (fuera.length > 0) rechazos.push(`se cae o se dibuja mal: ${fuera.join(', ')}`);
  if (/style TEXTO/.test(ed.texto)) rechazos.push('style="…" como texto tumba la pantalla: en React es style={{ … }}');
  const usaCliente = (t) => /^\s*(['"])use client\1/.test(t);
  if (antes !== '' && usaCliente(antes) !== usaCliente(limpio)) rechazos.push("cambió la primera línea 'use client': sin ella la aplicación no compila");
  const importa = (t) => contar([...t.matchAll(/\bfrom\s+(['"])([^'"]+)\1|^import\s+(['"])([^'"]+)\3/gm)].map((m) => m[2] ?? m[4]));
  const importados = deMas(importa(antes), importa(limpio));
  const deAfuera = importados.filter((x) => !/^(\.|@\/)/.test(x) && x !== 'react' && x !== 'react-dom');
  if (deAfuera.length > 0) rechazos.push(`agrega una librería: ${deAfuera.join(', ')}`);
  if (antes === '' && importados.some((x) => /(^|\/)(lib|app)\//.test(x))) rechazos.push('un componente nuevo no puede usar lib/ ni app/: que reciba lo que necesita por sus propiedades');
  const [la, ld] = [contar(llamadas(ruta, antes)), contar(llamadas(ruta, limpio))];
  const [seFue, llego] = [deMas(ld, la), deMas(la, ld)];
  if (seFue.length + llego.length > 0) {
    rechazos.push(`cambió una llamada al servidor:${[...seFue.map((x) => `\n        antes: ${x.slice(0, 200)}`), ...llego.map((x) => `\n        ahora: ${x.slice(0, 200)}`)].join('')}`);
  }
  const rotos = deMas(contar(antes === '' ? [] : nombresRotos(ruta, antes)), contar(nombresRotos(ruta, limpio)));
  if (rotos.length > 0) rechazos.push(`usa algo que no existe o lo declara dos veces: ${rotos.join(', ')}`);
  if (antes === '') return { rechazos, avisos, notas };

  if (ea.piezas !== ed.piezas) {
    const viejas = ea.texto.split('\n');
    const muestra = tramos(ea.texto, ed.texto).flatMap((t) => diferencia(viejas.slice(t.desde, t.desde + t.quita), t.pone));
    const titulo = ea.sinCadenas === ed.sinCadenas ? 'cambió un texto o una clase dentro del código; confirma que sea sólo eso' : 'cambió lo que hace, además de cómo se ve';
    avisos.push(`${titulo}:${muestra.slice(0, 30).map((x) => `\n        ${x.length > 300 ? `${x.slice(0, 300)}…` : x}`).join('')}${muestra.length > 30 ? `\n        … y ${muestra.length - 30} renglones más` : ''}`);
  }
  // Un texto que ya estaba y ahora está en otro lugar: lo que dice y lo que hace pueden haber quedado cruzados.
  const enRenglones = (l) => `${l.map((x) => x.replace(/\s+/g, ' ').trim()).join('\n')}\n`;
  const [ta, td] = [enRenglones(ea.textos), enRenglones(ed.textos)];
  const movidos = ((dif) => {
    const seFueron = new Set(dif.flatMap((t) => ta.split('\n').slice(t.desde, t.desde + t.quita)));
    return [...new Set(dif.flatMap((t) => t.pone))].filter((x) => x.length > 1 && seFueron.has(x));
  })(tramos(ta, td));
  if (movidos.length > 0) avisos.push(`textos que cambiaron de lugar; confirma que cada uno siga diciendo lo que corresponde: ${movidos.slice(0, 8).map((x) => `«${x.slice(0, 80)}»`).join(', ')}`);
  const palabras = (t) => new Set(t.split(/\s+/));
  const alReves = ed.ramas.some(([si, no], i) => {
    const [siA, noA] = ea.ramas[i] ?? [si, no];
    if (si === siA && no === noA) return false;
    const solo = (a, b) => [...palabras(a)].filter((x) => x && !palabras(b).has(x));
    return solo(siA, noA).some((x) => solo(no, si).includes(x)) || solo(noA, siA).some((x) => solo(si, no).includes(x));
  });
  if (alReves) avisos.push('una clase o un estilo que depende de una condición quedó al revés');
  const tapa = deMas(contar(ea.esconde), contar(ed.esconde));
  if (tapa.length > 0) avisos.push(`un estilo esconde o tapa algo: ${tapa.join(', ')}`);
  const buscadas = [...clasesDelCodigo()].filter((c) => ea.clases.has(c) && !ed.clases.has(c));
  if (buscadas.length > 0) avisos.push(`el código busca esta clase para mover el foco y ya no está: ${buscadas.map((c) => `.${c}`).join(', ')}`);
  const nota = (que, a, b) => {
    const l = deMas(contar(a.split('\n')), contar(b.split('\n'))).filter((x) => /\p{L}/u.test(x));
    if (l.length > 0) notas.push(`${que}: ${l.slice(0, 8).map((x) => `«${x.slice(0, 80)}»`).join(', ')}${l.length > 8 ? ` y ${l.length - 8} más` : ''}`);
  };
  nota('textos nuevos', ta, td);
  nota('textos que se fueron', td, ta);
  return { rechazos, avisos, notas };
}

// ── La corrida ───────────────────────────────────────────────────────────────

/** Todo lo que trae un archivo, revisado contra el repositorio. No escribe nada. */
export function analizar(contenido, { base = null } = {}) {
  const { bloques, cortados } = leerBloques(contenido);
  const resultado = cortados.map((ruta) => ({ ruta, estado: 'RECHAZADO', rechazos: ['llegó cortado: falta el cierre del bloque'], avisos: [], notas: [] }));
  let iguales = 0;
  const vistos = new Set();
  for (const b of bloques) {
    const fila = { ruta: b.ruta, rechazos: [], avisos: [], notas: [] };
    const sumar = () => resultado.push({ ...fila, estado: fila.rechazos.length > 0 ? 'RECHAZADO' : fila.avisos.length > 0 ? 'REVISAR' : 'LISTO' });
    if (vistos.has(b.ruta)) {
      fila.rechazos.push('viene dos veces: no se sabe cuál vale');
      sumar();
      continue;
    }
    vistos.add(b.ruta);
    if (!esEditable(b.ruta)) {
      const nuevo = b.base !== null && enCommit(b.base, b.ruta) === null;
      fila.rechazos.push(nuevo ? 'archivo nuevo en un lugar que no se acepta: tiene que ser components/mcp/NombreNuevo.jsx, sin subcarpetas ni guiones; los estilos van en app/mcp.css' : 'este archivo no se cambia desde el paquete');
      sumar();
      continue;
    }
    const sha = base ?? b.base;
    if (!sha) {
      fila.rechazos.push('no dice de qué versión salió: repite con --base <commit>');
      sumar();
      continue;
    }
    try {
      git('cat-file', '-e', `${sha}^{commit}`);
    } catch {
      fila.rechazos.push(`la versión ${sha} no está en este repositorio: corre «git fetch»`);
      sumar();
      continue;
    }
    const original = enCommit(sha, b.ruta);
    // Los comentarios que agrega el editor no se escriben: uno como `@jsxImportSource` cambia cómo se compila el archivo.
    let editado;
    try {
      editado = sinComentarios(b.ruta, b.texto).texto;
    } catch (e) {
      fila.rechazos.push(e.message);
      sumar();
      continue;
    }
    if (original === null) {
      if (!b.ruta.endsWith('.jsx')) fila.rechazos.push('archivo nuevo: sólo se aceptan componentes .jsx');
      if (existsSync(join(RAIZ, b.ruta))) fila.rechazos.push('dice ser nuevo y ya existe en el repositorio');
      const r = revisar(b.ruta, '', b.texto);
      fila.rechazos.push(...r.rechazos);
      fila.avisos.push(`archivo nuevo: léelo entero antes de aceptarlo\n${editado.split('\n').slice(0, 80).map((l) => `        ${l}`).join('\n')}`, ...r.avisos);
      fila.texto = editado;
      sumar();
      continue;
    }
    const limpio = sinComentarios(b.ruta, original).texto;
    if (limpio.trimEnd() === editado.trimEnd()) {
      iguales++;
      continue;
    }
    const r = revisar(b.ruta, limpio, b.texto);
    fila.rechazos.push(...r.rechazos);
    fila.avisos.push(...r.avisos);
    fila.notas.push(...r.notas);
    if (fila.rechazos.length === 0) {
      const pelado = (t) => {
        try {
          return sinComentarios(b.ruta, t).texto.replace(/\s+/g, '');
        } catch {
          return null;
        }
      };
      const bien = (v) => pelado(v.texto) === pelado(editado);
      let vuelta = volverAlOriginal(b.ruta, original, editado);
      if (!bien(vuelta)) vuelta = volverAlOriginal(b.ruta, original, editado, true);
      if (!bien(vuelta)) {
        fila.rechazos.push('el cambio no se pudo pasar al archivo original sin alterarlo: hay que hacerlo a mano');
      }
      if (vuelta.perdidos.length > 0) fila.avisos.push(`se van ${vuelta.perdidos.length} línea(s) con comentarios que estaban dentro de lo cambiado:${[...vuelta.perdidos].sort((x, y) => Number(/eslint-|@ts-/.test(y)) - Number(/eslint-|@ts-/.test(x))).slice(0, 12).map((x) => `\n        ${x.slice(0, 140)}`).join('')}`);
      const enDisco = join(RAIZ, b.ruta);
      const actual = existsSync(enDisco) ? readFileSync(enDisco, 'utf8') : null;
      let final = vuelta.texto;
      if (actual === null) fila.rechazos.push('el archivo ya no existe en el repositorio');
      else if (aLF(actual) !== aLF(original)) {
        // El archivo siguió cambiando desde que se mandó el paquete: se juntan los dos cambios.
        const m = conTemporal((archivo) =>
          spawnSync('git', ['merge-file', '-p', '-L', 'repositorio', '-L', 'enviado', '-L', 'diseño', archivo('actual', aLF(actual)), archivo('base', aLF(original)), archivo('nuevo', vuelta.texto)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
        );
        if (m.status !== 0) fila.rechazos.push('choca con cambios que se hicieron aquí después de mandar el paquete: hay que juntarlos a mano');
        else {
          final = m.stdout;
          fila.avisos.push('el archivo cambió aquí después de mandar el paquete; los dos cambios se juntaron sin chocar');
        }
      }
      // Cada archivo conserva su final de línea: en este repositorio conviven los dos.
      fila.texto = actual?.includes('\r\n') ? final.replace(/\n/g, '\r\n') : final;
    }
    sumar();
  }
  clasesHuerfanas(resultado, bloques);
  return { resultado, iguales, hayBloques: bloques.length + cortados.length > 0 };
}

/** Una clase que dejó de tener regla y todavía se usa, quizás en un archivo que no vino en el paquete. */
function clasesHuerfanas(resultado, bloques) {
  const traidos = new Map(bloques.map((b) => [b.ruta, b.texto]));
  for (const f of resultado.filter((x) => x.ruta.endsWith('.css') && x.texto)) {
    const sinC = (t) => clasesDe(aLF(t).replace(/\/\*[\s\S]*?\*\//g, ''));
    const quedan = sinC(f.texto);
    const seFueron = [...sinC(readFileSync(join(RAIZ, f.ruta), 'utf8'))].filter((c) => !quedan.has(c));
    const usos = seFueron.flatMap((c) => {
      const re = new RegExp(`(?<![\\w-])${c}(?![\\w-])`);
      const donde = rutasEditables().filter((r) => !r.endsWith('.css') && re.test(sinComentarios(r, traidos.get(r) ?? readFileSync(join(RAIZ, r), 'utf8')).texto));
      return donde.length > 0 ? [`.${c} en ${donde.join(', ')}`] : [];
    });
    if (usos.length === 0) continue;
    f.avisos.push(`clases que se quedaron sin estilo y se siguen usando:${usos.slice(0, 12).map((x) => `\n        ${x}`).join('')}`);
    if (f.estado === 'LISTO') f.estado = 'REVISAR';
  }
}

function pruebasQueMiran() {
  const todas = git('ls-files', 'pruebas/codigo').trim().split('\n').filter((r) => r.endsWith('.test.ts'));
  return todas.filter((r) => /components|app\/|\.css/.test(readFileSync(join(RAIZ, r), 'utf8')));
}

function principal() {
  const args = process.argv.slice(2);
  const baseDada = args.includes('--base') ? args[args.indexOf('--base') + 1] : null;
  const archivo = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--base');
  if (!archivo) {
    console.error('Uso: node scripts/paquete-front/importar.mjs <archivo.html> [--aplicar] [--con-revisar] [--base <commit>]');
    process.exit(2);
  }
  const { resultado, iguales, hayBloques } = analizar(readFileSync(resolve(archivo), 'utf8'), { base: baseDada });
  if (!hayBloques) {
    console.error('Ese archivo no trae ningún bloque del paquete.');
    process.exit(1);
  }
  for (const f of resultado) {
    console.log(`\n${f.estado.padEnd(9)} ${f.ruta}`);
    for (const x of f.rechazos) console.log(`      ✗ ${x}`);
    for (const x of f.avisos) console.log(`      · ${x}`);
    for (const x of f.notas) console.log(`        ${x}`);
  }
  const de = (e) => resultado.filter((f) => f.estado === e);
  console.log(`\n${de('LISTO').length} listos, ${de('REVISAR').length} para revisar, ${de('RECHAZADO').length} rechazados, ${iguales} sin cambios.`);
  if (!args.includes('--aplicar')) {
    console.log('No se escribió nada. Con --aplicar se escriben los listos.');
    process.exit(de('RECHAZADO').length > 0 ? 1 : 0);
  }
  const escribir = [...de('LISTO'), ...(args.includes('--con-revisar') ? de('REVISAR') : [])];
  const sucios = escribir.filter((f) => git('status', '--porcelain', '--', f.ruta).trim() !== '');
  if (sucios.length > 0) {
    console.error(`No se escribió nada: hay cambios sin guardar en ${sucios.map((f) => f.ruta).join(', ')}.`);
    process.exit(1);
  }
  if (escribir.length === 0) {
    console.log('No hay nada para escribir.');
    process.exit(de('RECHAZADO').length > 0 ? 1 : 0);
  }
  const pruebas = pruebasQueMiran();
  console.log(`\nCorriendo ${pruebas.length} archivos de pruebas de código, antes y después del cambio…`);
  const antes = correrPruebas(pruebas);
  for (const f of escribir) writeFileSync(join(RAIZ, f.ruta), f.texto);
  console.log(`Escritos: ${escribir.map((f) => f.ruta).join(', ')}.`);
  const despues = correrPruebas(pruebas);
  const nuevas = [...despues.fallas].filter((x) => !antes.fallas.has(x));
  if (antes.fallas.size > 0) console.log(`(${antes.fallas.size} pruebas ya fallaban antes de este cambio.)`);
  if (nuevas.length > 0 || (!despues.bien && despues.fallas.size === 0)) {
    console.error(`\nEl cambio rompe ${nuevas.length} prueba(s): no lo subas.\n${nuevas.map((x) => `  ✖ ${x}`).join('\n') || despues.salida.slice(-2000)}`);
    console.error('\nLos archivos quedaron escritos; «git diff» muestra el cambio y «git checkout -- <archivo>» lo deshace.');
    process.exit(1);
  }
  console.log('El cambio no rompe ninguna prueba de código. Falta: npm run build, mirar las pantallas en local y recién ahí subir.');
}

function correrPruebas(pruebas) {
  const r = spawnSync(process.execPath, ['scripts/pruebas.mjs', ...pruebas], { cwd: RAIZ, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const salida = `${r.stdout}${r.stderr}`;
  return { bien: r.status === 0, salida, fallas: new Set([...salida.matchAll(/^\s*✖ (.+?) \([\d.]+ms\)$/gm)].map((m) => m[1])) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) principal();
