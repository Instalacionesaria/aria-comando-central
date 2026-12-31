// Modo claro y oscuro: el botón, la preferencia guardada y que la paleta clara se lea. Tipo: Código.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ PUEDE FALLAR EN SILENCIO
//
// Entre el 2026-10-01 y el 2026-12-29 la aplicación fue sólo oscura (`NE-23`) y esta prueba vigilaba que nada la devolviera
// al claro. Volvió a pedido del usuario, y lo que hay que vigilar es lo contrario:
//
//   · que la preferencia se GUARDE y se vuelva a leer: el botón llama a `PUT /api/auth/tema`, y al llegar la sesión manda
//     la base — mutación: que la guarda no copie `tema`, o que el botón no lo aplique;
//   · que no destelle: el guion del `<head>` corre antes del primer cuadro, y no tumba la página si el navegador no deja leer
//     — mutación: sacarle el `try`;
//   · que el claro se LEA: cada texto sobre cada superficie y cada color sobre su propio tinte, a 4,5:1 — mutación: poner en
//     `--warn` el #8a6a12 de la marca, que da 4,2:1 sobre su tinte.
//
// Quién escribe el atributo del `<html>` lo vigila la `104`.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { CLAVE_TEMA, GUION_DE_ARRANQUE, TEMA_POR_OMISION, temaCss, temaValido } from '../../app/tema.ts';

const leer = (ruta: string): string => readFileSync(join(RAIZ, ruta), 'utf8').replace(/\r\n/g, '\n');

test('sin elección es oscuro, y un valor raro también', () => {
  assert.equal(TEMA_POR_OMISION, 'oscuro');
  assert.deepEqual(['claro', 'oscuro', null, undefined, 'light', 1].map(temaValido), ['claro', 'oscuro', 'oscuro', 'oscuro', 'oscuro', 'oscuro']);
  assert.deepEqual([temaCss('claro'), temaCss('oscuro')], ['light', 'dark']);
});

test('el guion pone el claro antes del primer cuadro, y nunca lanza', () => {
  const correr = (getItem: (k: string) => string | null) => {
    const raiz = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
    vm.runInNewContext(GUION_DE_ARRANQUE, { window: { localStorage: { getItem } }, document: { documentElement: raiz } });
    return raiz;
  };
  const claro = correr((k) => (k === CLAVE_TEMA ? 'claro' : null));
  assert.deepEqual({ ...claro.dataset }, { tema: 'claro', theme: 'light' });
  assert.equal(claro.style.colorScheme, 'light');
  assert.deepEqual({ ...correr(() => 'oscuro').dataset }, {}, 'el oscuro ya lo sirve el servidor');
  assert.deepEqual({ ...correr(() => { throw new Error('bloqueado'); }).dataset }, {});
  // Y va en el `<head>`: en el `<body>` llegaría después del primer cuadro.
  assert.match(sinComentarios(leer('app/layout.js')), /<head>[\s\S]*GUION_DE_ARRANQUE[\s\S]*<\/head>/);
});

test('la bienvenida del Welcome abre en claro, salvo que en ese navegador se haya elegido oscuro', () => {
  const correr = (pathname: string, guardado: string | null | Error) => {
    const raiz = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
    const getItem = () => { if (guardado instanceof Error) throw guardado; return guardado; };
    vm.runInNewContext(GUION_DE_ARRANQUE, { window: { localStorage: { getItem }, location: { pathname } }, document: { documentElement: raiz } });
    return raiz.dataset.tema ?? 'oscuro';
  };
  assert.equal(correr('/welcome/activar/x', null), 'claro');
  assert.equal(correr('/welcome/activar/x', new Error('bloqueado')), 'claro');
  assert.equal(correr('/welcome/activar/x', 'oscuro'), 'oscuro');
  for (const otra of ['/mcp', '/welcome', '/entrar', '/otra/welcome/activar/x']) assert.equal(correr(otra, null), 'oscuro', otra);
});

test('la preferencia se guarda y vuelve con la sesión', () => {
  const boton = sinComentarios(leer('components/BotonDeTema.jsx'));
  assert.match(boton, /pedir\('\/api\/auth\/tema', \{ metodo: 'PUT', cuerpo: \{ tema: nuevo \} \}\)/);
  assert.match(boton, /aplicar\(suyo\);\s*recordar\(suyo\);/, 'al llegar la sesión no manda la base');
  assert.match(sinComentarios(leer('app/guardia.tsx')), /tema:\s*r\.datos\.tema === 'claro' \? 'claro' : 'oscuro'/);
  // En la barra de los departamentos y en la del panel: las dos usan el mismo pie.
  assert.match(sinComentarios(leer('components/MenuDeUsuario.jsx')), /<BotonDeTema guardado=\{sesion\?\.tema\} \/>/);
});

// ── La lectura del claro ─────────────────────────────────────────────────────

const TEMAS = leer('app/temas.css').replace(/\/\*[\s\S]*?\*\//g, '');
const CLARO = (() => {
  const abre = TEMAS.indexOf(":root[data-tema='claro'] {");
  const bloque = TEMAS.slice(TEMAS.indexOf('{', abre) + 1, TEMAS.indexOf('}', abre));
  return new Map([...bloque.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
})();
type RGB = readonly [number, number, number];
const color = (token: string): RGB => {
  const v = CLARO.get(token);
  assert.ok(v, `falta ${token}`);
  if (v.startsWith('#')) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)) as unknown as RGB;
  return v.split(/\s+/).map(Number) as unknown as RGB;
};
const encima = (c: RGB, alfa: number, fondo: RGB): RGB => c.map((x, i) => x * alfa + fondo[i]! * (1 - alfa)) as unknown as RGB;
const luz = (c: RGB): number => {
  const [r, g, b] = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: RGB, b: RGB): number => {
  const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

test('el claro se lee: los textos en cada superficie y cada color sobre su propio tinte', () => {
  const flojos: string[] = [];
  const mirar = (que: string, texto: RGB, fondo: RGB, piso = 4.5) => {
    const c = contraste(texto, fondo);
    if (c < piso) flojos.push(`${que}: ${c.toFixed(2)}`);
  };
  const superficies = ['--bg', '--bg-sunk', '--bg-panel', '--bg-float'];
  const senales = ['--accent', '--warn', '--crit', '--ok', '--dev'];
  for (const s of superficies) {
    for (const t of ['--txt', '--txt-dim', '--txt-faint', ...senales]) mirar(`${t} en ${s}`, color(t), color(s));
    // Las píldoras y los avisos: el tinte de uso común.
    for (const [t, canal] of [['--accent', '--c-acento'], ['--warn', '--c-warn'], ['--crit', '--c-crit'], ['--ok', '--c-ok'], ['--dev', '--c-dev']] as const) {
      mirar(`${t} sobre su tinte en ${s}`, color(t), encima(color(canal), 0.12, color(s)));
      assert.deepEqual(color(canal), color(t), `${canal} y ${t} no son el mismo color`);
    }
    // El texto más apagado sobre la capa tenue de los hover.
    mirar(`--txt-faint sobre --c-nube en ${s}`, color('--txt-faint'), encima(color('--c-nube'), 0.08, color(s)));
  }
  for (const s of senales) mirar(`--sobre-lleno en ${s}`, color('--sobre-lleno'), color(s));
  mirar('--line-control', color('--line-control'), color('--bg-panel'), 3);
  for (const [t] of CLARO) {
    if (t.startsWith('--etapa-') || t === '--cola-hecho') mirar(t, color(t), encima(color(t.replace('--', '--c-')), 0.12, color('--bg-panel')));
  }
  assert.deepEqual(flojos, []);
});
