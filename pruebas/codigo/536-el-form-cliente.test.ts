// EL FORMULARIO DE CLIENTE: qué acepta, a qué campo de GHL va, y dónde está enchufado. Tipo: Código.
//
// Lo que hace con GoHighLevel y con la base lo prueba la 537 de base. Mutaciones: aceptar una opción que no está en la
// lista, buscar el campo sólo por su clave, o sacar de la ruta del MCP los datos del test.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { camposDelPago, leerElFormulario, telefonoLimpio } from '../../lib/formCliente/formulario.ts';

const leer = (camino: string) => sinComentarios(readFileSync(join(RAIZ, camino), 'utf8'));

test('el teléfono queda con su código de país, y uno sin él sólo se completa si es un celular de Perú', () => {
  assert.equal(telefonoLimpio('+51 912 345 678'), '+51912345678');
  assert.equal(telefonoLimpio('912-345-678'), '+51912345678');
  assert.equal(telefonoLimpio('0034 612 345 678'), '+34612345678');
  for (const malo of ['12345', '612345678', '+0123456789', 'abc', '+51 9']) assert.equal(telefonoLimpio(malo), null, malo);
});

test('sólo guarda las claves de su modo, y la política de pagos no es obligatoria', () => {
  const base = { nombre: 'Ana  Pérez', correo: 'ANA@X.TEST', telefono: '912345678', metodo_de_pago: 'Stripe', negocio: 'no va acá', otra: 1 };
  const r = leerElFormulario('original', base);
  assert.deepEqual(r, { respuestas: { nombre: 'Ana Pérez', correo: 'ana@x.test', telefono: '+51912345678', metodo_de_pago: 'Stripe' }, errores: {} });
  assert.deepEqual(Object.keys(leerElFormulario('original', { ...base, metodo_de_pago: 'Efectivo' }).errores), ['metodo_de_pago']);
  assert.deepEqual(Object.keys(leerElFormulario('test', base).errores), ['instagram_o_web', 'pais_y_ciudad', 'que_vende', 'a_quien']);
  assert.deepEqual(Object.keys(leerElFormulario('test', null).errores).length, 8);
});

test('el campo de GHL se encuentra por su clave o por su nombre, y el que falta se dice', () => {
  const r = { metodo_de_pago: 'Otro', tiempo_del_programa: '03 meses', politica_de_pagos: 'x' };
  assert.deepEqual(camposDelPago(r, [{ campo_id: 'a', clave: 'contact.mtodo_de_pago', nombre: 'Otro nombre' }, { campo_id: 'b', clave: null, nombre: 'Política de Pagos ' }]), {
    campos: [{ id: 'a', valor: 'Otro' }, { id: 'b', valor: 'x' }],
    sinCampo: ['Tiempo del programa'],
  });
  assert.deepEqual(camposDelPago({ metodo_de_pago: 'Otro' }, []), { campos: [], sinCampo: ['Método de pago'] });
});

test('la ruta del MCP le da los datos del test al abrir la corrida y pasa al Research al guardar', () => {
  const ruta = leer('app/api/mcp/route.ts');
  assert.match(ruta, /nombre === 'abrir_corrida'[^]*?datosDelTest\(inquilino, corridaAbierta, args\.agente\)[^]*?datos_del_test: test/);
  assert.match(ruta, /nombre === 'guardar_respuesta' && r\.ok && .*\.ok === true && typeof args\.corrida_id === 'string'\) \{\s*try \{\s*if \(\(await pasarAlResearch\(inquilino, args\.corrida_id\)\)/);
});

test('la pestaña no se le muestra al cliente final ni a quien entró a mirarlo, y el Test es de la principal', () => {
  // Quién la ve se prueba ejecutando el menú (`541`); acá, que la página no se abra aunque se escriba la dirección.
  assert.match(leer('components/formCliente/FormCliente.jsx'), /if \(ajeno\) window\.location\.replace\('\/mcp'\);/);
  assert.match(leer('components/formCliente/FormCliente.jsx'), /esPrincipal === true \? \['original', 'test'\] : \['original'\]/);
});
