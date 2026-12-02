// LA LISTA CERRADA DE HERRAMIENTAS DEL ARIA MCP. Tipo: Código.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (Paso 1, 2026-12-02)
//
// `app_inquilino` puede ejecutar todo el esquema `agentes`; lo único que separa a un managed agent de las funciones
// internas (`_escribir_respuesta`, `registrar_llamada`, `cancelar_corrida`…) es la lista de `lib/mcp/herramientas.ts`.
//
//   · la lista es EXACTAMENTE ésta — mutación: sumar una herramienta sin decidirlo;
//   · ningún argumento es la location: la pone el servidor — mutación: un argumento `location_id`;
//   · cada herramienta llama a una función de `agentes` que existe, y a ninguna interna — mutación: un nombre mal;
//   · el servidor no acepta SQL: la llamada se arma con nombres de la lista — mutación: interpolar un nombre del agente;
//   · el MCP no pasa por el portero pero valida su token, y las rutas del OAuth están en su lista.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, sinComentarios } from '../apoyo/fuente.ts';
import { HERRAMIENTAS, esquemaDe, herramientasDe, validarArgumentos } from '../../lib/mcp/herramientas.ts';
import { RUTAS_DEL_ARIA_MCP } from '../apoyo/autorizados.ts';

const ESPERADAS = [
  'abrir_corrida',
  'buscar_contacto',
  'consultar_cuadrante',
  'expediente',
  'fallar_corrida',
  'guardar_respuesta',
  'guardar_secciones',
  'leer_brief',
  'leer_ficha_de_cliente_2',
  'leer_llamada',
  'leer_respuesta',
  'leer_secciones',
  'registrar_accion_externa',
  'registrar_agendamiento',
  'registrar_cuadrante',
  'registrar_fuente_publica',
];

test('la lista de herramientas es exactamente ésta', () => {
  assert.deepEqual(HERRAMIENTAS.map((h) => h.nombre).sort(), ESPERADAS);
  assert.equal(new Set(HERRAMIENTAS.map((h) => h.nombre)).size, HERRAMIENTAS.length);
});

test('ninguna herramienta recibe la location ni llama a una función interna', () => {
  for (const h of HERRAMIENTAS) {
    for (const a of h.argumentos) {
      assert.doesNotMatch(a.nombre, /location/i, `${h.nombre} recibe ${a.nombre}`);
      assert.notEqual(a.parametro, 'p_location_id', `${h.nombre} deja que el agente mande la location`);
      assert.match(a.parametro, /^p_[a-z_]+$/);
    }
    assert.doesNotMatch(h.funcion, /^_/, `${h.nombre} llama a una función interna`);
    assert.ok(!['registrar_llamada', 'ver_corrida', 'cancelar_corrida'].includes(h.funcion), `${h.nombre} expone ${h.funcion}`);
    assert.ok(!('location_id' in (esquemaDe(h).properties as Record<string, unknown>)));
  }
});

test('cada herramienta llama a una función de agentes que existe en las migraciones, con esos parámetros', () => {
  const dir = join(RAIZ, 'db/migraciones');
  const sqlTodo = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  for (const h of HERRAMIENTAS) {
    const definiciones = [...sqlTodo.matchAll(new RegExp(`create or replace function agentes\\.${h.funcion}\\(([\\s\\S]*?)\\)\\s*returns`, 'g'))];
    assert.ok(definiciones.length > 0, `no existe agentes.${h.funcion}`);
    const ultima = definiciones[definiciones.length - 1]![1]!;
    for (const p of [...h.argumentos.map((a) => a.parametro), ...(h.delInquilino ?? [])]) {
      assert.ok(new RegExp(`\\b${p}\\b`).test(ultima), `agentes.${h.funcion} no tiene el parámetro ${p}`);
    }
  }
});

test('los argumentos que no están en la herramienta se rechazan, y la de la principal se esconde', () => {
  const abrir = HERRAMIENTAS.find((h) => h.nombre === 'abrir_corrida')!;
  assert.equal(typeof validarArgumentos(abrir, { agente: 'triage', ghl_contact_id: 'x', clave_de_idempotencia: 'k', location_id: 'y' }), 'string');
  assert.equal(typeof validarArgumentos(abrir, { agente: 'triage', ghl_contact_id: 'x' }), 'string');
  assert.ok(Array.isArray(validarArgumentos(abrir, { agente: 'triage', ghl_contact_id: 'x', clave_de_idempotencia: 'k' })));
  assert.ok(!herramientasDe({ esDeLaPrincipal: false }).some((h) => h.soloPrincipal));
});

test('la llamada se arma con nombres de la lista, nunca con texto del agente', () => {
  const fuente = sinComentarios(readFileSync(join(RAIZ, 'lib/mcp/herramientas.ts'), 'utf8'));
  const crudos = [...fuente.matchAll(/sql\.raw\(([^)]*)\)/g)].map((m) => m[1]!.trim());
  assert.deepEqual(crudos.sort(), ['h.funcion', 'v.parametro'], 'un sql.raw nuevo: ¿viene del agente?');
});

test('el MCP valida su token y las rutas del OAuth están todas en su lista', () => {
  const mcp = sinComentarios(readFileSync(join(RAIZ, 'app/api/mcp/route.ts'), 'utf8'));
  assert.match(mcp, /validarTokenDelMcp\(/);
  assert.doesNotMatch(mcp, /\bexigir\(/, 'el MCP pasa por el portero: el chequeo de Origin rechazaría a GoHighLevel');
  for (const ruta of ['app/api/oauth/registrar/route.ts', 'app/api/oauth/autorizar/route.ts', 'app/api/oauth/token/route.ts', 'app/api/oauth/revocar/route.ts']) {
    assert.ok(ruta in RUTAS_DEL_ARIA_MCP, `${ruta} no está en RUTAS_DEL_ARIA_MCP`);
  }
  // La aprobación SÍ pasa por el portero (con su chequeo de Origin): la hace una persona con sesión.
  assert.match(sinComentarios(readFileSync(join(RAIZ, 'app/api/oauth/aprobar/route.ts'), 'utf8')), /exigir\(peticion, \['mcp\.usar'\], PANTALLA\)/);
});
