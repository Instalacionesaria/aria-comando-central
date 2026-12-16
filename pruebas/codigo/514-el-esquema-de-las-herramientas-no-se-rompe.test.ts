// EL ESQUEMA DE LAS HERRAMIENTAS DEL ARIA MCP NO SE ROMPE. Tipo: Código.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (tanda D, 2026-12-16)
//
// GoHighLevel guarda el esquema de las herramientas (nombres, argumentos y cuáles son obligatorios) cuando se conecta el
// MCP, y no se entera de los cambios: refrescar en GHL no lo actualizó (medido el 2026-12-15). Con la 137 la clave de la
// corrida pasó de obligatoria a opcional, GHL siguió exigiéndola y el agente tuvo que mandarla vacía. Con muchos
// clientes conectados, cada cambio que rompa el esquema obliga a reconectar subcuenta por subcuenta.
//
// LA REGLA. Comparado con la foto de abajo (el esquema del 2026-12-16):
//   1. ninguna herramienta desaparece ni cambia de nombre;
//   2. ningún argumento desaparece ni cambia de nombre;
//   3. ningún argumento pasa a obligatorio, y uno nuevo nace opcional;
//   4. un opcional que llega como texto vacío cuenta como «no vino» (`validarArgumentos`).
// Sumar herramientas y argumentos opcionales SÍ se puede: después, se agregan a la foto.
// Si un cambio necesita romper la regla, es un cambio de versión: hay que reconectar a todos los clientes.
//
// Mutaciones que caen: quitar una herramienta o un argumento, volver obligatorio uno opcional, sumar uno obligatorio,
// o quitar el «texto vacío es no vino».
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import { HERRAMIENTAS, validarArgumentos } from '../../lib/mcp/herramientas.ts';
import { HERRAMIENTAS_DEL_SERVIDOR } from '../../lib/mcp/instrucciones.ts';

/** La foto: herramienta → [obligatorios, todos]. Sólo crece. */
const FOTO: Record<string, [string[], string[]]> = {
  leer_instrucciones: [['agente'], ['agente', 'parte', 'version_id']],
  leer_skill: [['agente', 'nombre'], ['agente', 'nombre', 'parte', 'version_id']],
  buscar_contacto: [['correo'], ['correo']],
  abrir_corrida: [
    ['agente', 'ghl_contact_id'],
    ['agente', 'ghl_contact_id', 'clave_de_idempotencia', 'entrada', 'disparador', 'sujeto', 'sesion_externa_id', 'version_del_agente', 'modo', 'version_de_la_skill', 'modelo', 'identificado_por'],
  ],
  expediente: [['corrida_id'], ['corrida_id', 'secciones']],
  leer_respuesta: [['corrida_id', 'columna'], ['corrida_id', 'columna']],
  leer_secciones: [['corrida_id', 'columna'], ['corrida_id', 'columna']],
  leer_llamada: [['corrida_id'], ['corrida_id', 'llamada_id']],
  leer_brief: [['corrida_id'], ['corrida_id']],
  leer_ficha_de_cliente_2: [['corrida_id'], ['corrida_id']],
  consultar_cuadrante: [['ghl_contact_id'], ['ghl_contact_id']],
  guardar_respuesta: [['corrida_id', 'html'], ['corrida_id', 'html', 'columna']],
  guardar_secciones: [['corrida_id', 'secciones'], ['corrida_id', 'secciones', 'columna', 'terminar']],
  registrar_fuente_publica: [
    ['corrida_id', 'tipo', 'extracto'],
    ['corrida_id', 'tipo', 'extracto', 'url', 'titulo', 'datos', 'obtenida_por', 'vigente_dias'],
  ],
  registrar_accion_externa: [['corrida_id', 'tipo', 'destino'], ['corrida_id', 'tipo', 'destino', 'contenido', 'id_externo']],
  fallar_corrida: [['corrida_id', 'error'], ['corrida_id', 'error']],
};

/** El esquema de hoy, con la misma forma que la foto. */
function esquemaDeHoy(): Map<string, { requeridos: string[]; todos: string[] }> {
  const hoy = new Map<string, { requeridos: string[]; todos: string[] }>();
  for (const h of HERRAMIENTAS) {
    hoy.set(h.nombre, { requeridos: h.argumentos.filter((a) => a.requerido).map((a) => a.nombre), todos: h.argumentos.map((a) => a.nombre) });
  }
  for (const h of HERRAMIENTAS_DEL_SERVIDOR) {
    const esquema = h.esquema as { properties: Record<string, unknown>; required?: string[] };
    hoy.set(h.nombre, { requeridos: esquema.required ?? [], todos: Object.keys(esquema.properties) });
  }
  return hoy;
}

test('1 · ninguna herramienta de la foto desapareció ni cambió de nombre', () => {
  const hoy = esquemaDeHoy();
  for (const nombre of Object.keys(FOTO)) assert.ok(hoy.has(nombre), `desapareció ${nombre}: los agentes conectados la siguen llamando`);
});

test('2 · ningún argumento de la foto desapareció ni cambió de nombre', () => {
  const hoy = esquemaDeHoy();
  for (const [nombre, [, todos]] of Object.entries(FOTO)) {
    const ahora = hoy.get(nombre)?.todos ?? [];
    for (const arg of todos) assert.ok(ahora.includes(arg), `${nombre} ya no acepta ${arg}: un agente con el esquema guardado lo manda y recibe un error`);
  }
});

test('3 · ningún argumento pasó a obligatorio, y los nuevos nacen opcionales', () => {
  const hoy = esquemaDeHoy();
  for (const [nombre, { requeridos }] of hoy) {
    const foto = FOTO[nombre];
    if (!foto) {
      // Una herramienta nueva puede tener obligatorios: nadie la tiene guardada todavía. Al subirla, va a la foto.
      continue;
    }
    for (const arg of requeridos) {
      assert.ok(foto[0].includes(arg), `${nombre}.${arg} es obligatorio y en la foto no lo era: un agente con el esquema guardado no lo manda`);
    }
  }
});

test('4 · un opcional vacío cuenta como «no vino», y un obligatorio vacío no se inventa', () => {
  const abrir = HERRAMIENTAS.find((h) => h.nombre === 'abrir_corrida');
  const llamada = HERRAMIENTAS.find((h) => h.nombre === 'leer_llamada');
  assert.ok(abrir && llamada);
  const conClaveVacia = validarArgumentos(abrir, { agente: 'sales_assistant', ghl_contact_id: 'abc123', clave_de_idempotencia: '' });
  assert.ok(Array.isArray(conClaveVacia), `la clave vacía se rechazó: ${String(conClaveVacia)}`);
  assert.ok(!conClaveVacia.some((v) => v.parametro === 'p_clave_de_idempotencia'), 'la clave vacía viajó a la base en vez de contar como «no vino»');
  const conLlamadaVacia = validarArgumentos(llamada, { corrida_id: '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0', llamada_id: '  ' });
  assert.ok(Array.isArray(conLlamadaVacia), `un uuid opcional vacío se rechazó: ${String(conLlamadaVacia)}`);
  const sinAgente = validarArgumentos(abrir, { agente: undefined, ghl_contact_id: 'abc123' });
  assert.equal(typeof sinAgente, 'string', 'faltó un obligatorio y no se rechazó');
});
