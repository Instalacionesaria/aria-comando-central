// La bienvenida del Welcome (rediseño del panel, V2, 2026-12-30). Tipo: Código.
//
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que un texto se aparte del documento de diseño, o que el saludo salga con el nombre completo o con «null»;
//   · que la caja del video se dibuje vacía mientras no haya video — mutación: dibujarla siempre;
//   · que la bienvenida salga donde «crea tu cuenta» es mentira: con una sesión abierta, un enlace vencido o ya activado
//     — mutación: ponerla antes de esos casos en `ActivarWelcome`;
//   · que el botón de tema llame al servidor sin sesión, o que el primer clic no haga nada porque arrancó creyendo otro tema.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { ENTREGABLES, TEXTOS_DE_LA_BIENVENIDA as T, VIDEO_DE_LA_BIENVENIDA, primerNombre, saludoDe } from '../../lib/welcome/bienvenida.ts';

const leer = (ruta: string): string => sinComentarios(readFileSync(join(RAIZ, ruta), 'utf8').replace(/\r\n/g, '\n'));

test('los textos son los del documento, tal cual', () => {
  assert.deepEqual([...T.titular], ['Responde esto una vez.', 'Nosotros instalamos tu motor de adquisición de clientes.']);
  assert.equal(T.bajada, 'Respuestas con detalle, anuncios que venden. Respuestas vagas, resultados vagos.');
  assert.equal(T.boton, 'Empezar ahora');
  assert.equal(T.tiempo, 'Te toma 20 min.');
  assert.equal(T.entregables, 'Con tus respuestas construimos todo esto');
  assert.equal(T.pie, 'Tu panel se abre al terminar.');
  assert.deepEqual(ENTREGABLES.map((e) => `${e.nombre}: ${e.explica}`), [
    'Tu research de mercado: Cuántos negocios hay, qué les duele y qué hace tu competencia.',
    'Tu estrategia: Cliente ideal, oferta y precio, con datos de tu mercado.',
    'Tu landing: La página donde tus prospectos se califican y agendan.',
    'Tus videos de venta: El guion de tu VSL y de cada video que vende antes de la llamada.',
    'Tus guiones de anuncios: Listos para grabar y publicar.',
    'Tus Agentes de IA: Leadflow y Appflow: responden, califican y agendan por ti.',
  ]);
});

test('el saludo lleva sólo el primer nombre, y sin nombre no se rompe', () => {
  assert.deepEqual(['María José Pérez', '  Carlos  ', '', '   ', null, undefined].map(primerNombre), ['María', 'Carlos', null, null, null, null]);
  assert.equal(saludoDe('Carlos Mendoza'), 'Hola, Carlos · crea tu cuenta');
  assert.equal(saludoDe(null), 'Hola · crea tu cuenta');
});

test('sin video la caja no se dibuja', () => {
  assert.equal(VIDEO_DE_LA_BIENVENIDA, null, 'hay video: quitar esta línea y mirar la caja en pantalla');
  const pantalla = leer('components/welcome/Bienvenida.jsx');
  assert.match(pantalla, /video = null/);
  assert.match(pantalla, /\{video \? \(\s*<figure className="bv-video">/);
  assert.equal(pantalla.match(/<figure/g)?.length, 1);
});

test('sólo sale para quien todavía va a crear su cuenta', () => {
  const activar = leer('components/welcome/ActivarWelcome.jsx');
  const lugar = activar.indexOf('<Bienvenida');
  assert.ok(lugar > 0, 'ActivarWelcome no dibuja la bienvenida');
  assert.equal(activar.match(/<Bienvenida/g)?.length, 1);
  assert.match(activar, /if \(!empezo\) \{?\s*return <Bienvenida/);
  for (const antes of ["cargado === null", "cargado.estado === 'invalido'", "cargado.estado === 'ya_activado'", 'if (conSesion &&', "if (cargado.estado === 'ya_tiene_usuario')"]) {
    const i = activar.lastIndexOf(antes);
    assert.ok(i > 0 && i < lugar, `la bienvenida sale antes de descartar: ${antes}`);
  }
});

test('el botón de tema sin sesión parte de lo que se ve y no llama al servidor', () => {
  const boton = leer('components/BotonDeTema.jsx');
  assert.match(boton, /if \(sinSesion\) setTema\(temaValido\(document\.documentElement\.dataset\.tema\)\)/);
  const cambiar = boton.slice(boton.indexOf('const cambiar'));
  assert.ok(cambiar.indexOf('if (sinSesion) return;') > cambiar.indexOf('recordar(nuevo)'), 'sin sesión no recuerda lo elegido');
  assert.ok(cambiar.indexOf('if (sinSesion) return;') < cambiar.indexOf("pedir('/api/auth/tema'"), 'sin sesión llama al servidor');
  assert.match(leer('components/welcome/Bienvenida.jsx'), /<BotonDeTema sinSesion \/>/);
});
