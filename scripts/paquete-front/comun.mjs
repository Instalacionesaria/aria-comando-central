// Lo que comparten el exportador y el importador del paquete del front (ver LEEME.md): qué archivos viajan, cómo se les
// quitan los comentarios y cómo se leen los bloques del HTML.

import ts from 'typescript';

/** Lo que el equipo de diseño puede cambiar. Lo demás viaja sólo para que la pantalla ande, y al volver se ignora. */
export const CARPETAS_EDITABLES = ['components/mcp', 'components/welcome', 'components/onboarding', 'components/formCliente'];
export const SUELTOS_EDITABLES = [
  'components/MenuDeUsuario.jsx',
  'components/SelectorDeEmpresa.jsx',
  'components/Ventana.jsx',
  'components/ajustes/AvisoDelCrm.jsx',
  'app/entrar/page.tsx',
  'app/entrar/entrar.css',
  'app/welcome/activar/bienvenida.css',
  'app/conectar/no-valido/page.tsx',
  'app/mcp.css',
];

export const esEditable = (ruta) =>
  SUELTOS_EDITABLES.includes(ruta) || CARPETAS_EDITABLES.some((c) => new RegExp(`^${c}/[A-Za-z0-9]+\\.(jsx|js)$`).test(ruta));

export const aLF = (t) => t.replace(/\r\n/g, '\n');

// ── Quitar los comentarios ───────────────────────────────────────────────────
//
// Los comentarios del código cuentan historia interna —nombres, incidentes, decisiones de seguridad—, y este paquete sale
// de la empresa. Se van todos, y al volver el importador aplica el cambio sobre el archivo original, que los conserva.

/** Los tramos `[desde, hasta)` que son comentario en un `.js/.jsx/.ts/.tsx`, con el analizador de TypeScript. */
function comentariosDeCodigo(ruta, texto) {
  const tipo = ruta.endsWith('x') ? ts.ScriptKind.TSX : ruta.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const arbol = ts.createSourceFile(ruta, texto, ts.ScriptTarget.Latest, true, tipo);
  if (arbol.parseDiagnostics.length > 0) {
    const d = arbol.parseDiagnostics[0];
    const { line } = arbol.getLineAndCharacterOfPosition(d.start);
    throw new Error(`${ruta}:${line + 1} no se puede leer: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
  }
  const tramos = new Map();
  const textoJsx = [];
  const sumar = (rangos) => {
    for (const r of rangos ?? []) tramos.set(r.pos, r.end);
  };
  const recorrer = (nodo) => {
    if (nodo.kind === ts.SyntaxKind.JsxText) {
      textoJsx.push([nodo.pos, nodo.end]);
      return;
    }
    // `{/* … */}`: se va la llave entera, o queda un `{}` suelto.
    if (ts.isJsxExpression(nodo) && !nodo.expression) {
      tramos.set(nodo.getStart(arbol), nodo.end);
      return;
    }
    const hijos = nodo.getChildren(arbol);
    if (hijos.length === 0) {
      sumar(ts.getLeadingCommentRanges(texto, nodo.pos));
      sumar(ts.getTrailingCommentRanges(texto, nodo.end));
      return;
    }
    hijos.forEach(recorrer);
  };
  recorrer(arbol);
  // Lo que parece comentario dentro del texto de una etiqueta («https://…») es texto.
  return [...tramos].filter(([a, b]) => !textoJsx.some(([x, y]) => a < y && b > x));
}

function comentariosDeCss(texto) {
  const tramos = [];
  for (const m of texto.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\//g)) {
    if (m[0].startsWith('/*')) tramos.push([m.index, m.index + m[0].length]);
  }
  return tramos;
}

/**
 * El archivo sin comentarios, y de qué línea del original (desde 0) viene cada línea que quedó.
 * @returns {{texto: string, mapa: number[]}}
 */
export function sinComentarios(ruta, original) {
  const texto = aLF(original);
  const tramos = ruta.endsWith('.css') ? comentariosDeCss(texto) : comentariosDeCodigo(ruta, texto);
  const fuera = new Uint8Array(texto.length);
  for (const [a, b] of tramos) fuera.fill(1, a, b);

  const lineas = [];
  const mapa = [];
  let pos = 0;
  let anteriorVacia = true;
  texto.split('\n').forEach((linea, n) => {
    let queda = '';
    let toco = false;
    for (let i = 0; i < linea.length; i++) {
      if (fuera[pos + i]) toco = true;
      else queda += linea[i];
    }
    // Una línea vacía en medio de un comentario de varias también es comentario.
    if (linea.length === 0 && fuera[pos]) toco = true;
    pos += linea.length + 1;
    if (toco) queda = queda.trimEnd();
    if (toco && queda === '') return;
    // Al irse un comentario pueden quedar dos líneas vacías seguidas: se deja una.
    if (queda === '' && anteriorVacia) return;
    anteriorVacia = queda === '';
    lineas.push(queda);
    mapa.push(n);
  });
  while (lineas.length > 0 && lineas.at(-1) === '') {
    lineas.pop();
    mapa.pop();
  }
  return { texto: `${lineas.join('\n')}\n`, mapa };
}

// ── Los bloques del HTML ─────────────────────────────────────────────────────

/** El código de un bloque, sin las marcas ``` que a veces deja un chat. */
const sinMarcas = (t) => `${t.trim().replace(/^```[\w-]*\n/, '').replace(/\n```$/, '').trimEnd()}\n`;

/** @returns {{bloques: {ruta: string, base: string|null, texto: string}[], cortados: string[]}} */
export function leerBloques(html) {
  const texto = aLF(html);
  const bloques = [];
  const cortados = [];
  const abre = /<script\b([^>]*\bdata-archivo=["']([^"']+)["'][^>]*)>/g;
  for (let m; (m = abre.exec(texto)); ) {
    const desde = m.index + m[0].length;
    const cierre = texto.indexOf('</script>', desde);
    const otro = texto.slice(desde).search(/<script\b[^>]*\bdata-archivo=/);
    if (cierre === -1 || (otro !== -1 && desde + otro < cierre)) {
      cortados.push(m[2]);
      continue;
    }
    bloques.push({
      ruta: m[2],
      base: /\bdata-base=["']([0-9a-f]{7,40})["']/.exec(m[1])?.[1] ?? null,
      texto: sinMarcas(texto.slice(desde, cierre)),
    });
    abre.lastIndex = cierre;
  }
  return { bloques, cortados };
}

// ── Señales de una respuesta recortada ───────────────────────────────────────
//
// Una IA de chat a veces devuelve «// ... resto igual» en vez del archivo. Aplicarlo borraría medio componente.
// Sólo se busca dentro de comentarios: en la pantalla, «… el resto» es un texto como cualquier otro.
export const RECORTES = [
  '(//|/\\*)[^\\n]*\\b(resto|rest)\\s+(del|de la|of the|igual|sin)\\b',
  '(//|/\\*)\\s*(\\.\\.\\.|…)\\s*(el\\s+)?(resto|rest|existing|c[oó]digo|same|igual)\\b',
  '(//|/\\*)[^\\n]*\\bexisting\\s+code\\b',
  '(//|/\\*)[^\\n]*\\b(igual que antes|sin cambios|unchanged)\\b',
];
