// La pestaña «Actividad» se repartió en la sección de cada agente (rediseño, V8, 2026-12-30). Tipo: Código.
//
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que un dato o un botón de los que había no esté en ninguna pieza: nadie lo nota hasta que lo necesita;
//   · que cada sección lea por su cuenta: siete lecturas de lo mismo, y un reloj que pisa al otro (`lib/reloj.ts`);
//   · que un agente con una corrida fallida se vea «rojo»: el rojo es sólo para uno desconectado (2026-12-28).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, archivosQueContienen, sinComentarios } from '../apoyo/fuente.ts';

const leer = (r: string): string => sinComentarios(readFileSync(join(RAIZ, r), 'utf8').replace(/\r\n/g, '\n'));
const trabajo = leer('components/mcp/TrabajoDelAgente.jsx');
const onboardings = leer('components/mcp/OnboardingsDeClientes.jsx');
const formulario = leer('components/mcp/FormDeOnboarding.jsx');
const ventana = leer('components/mcp/VentanaDeLaFicha.jsx');
const pedidos = `${leer('components/mcp/Pedidos.jsx')}\n${leer('components/mcp/LoQueSeCopia.jsx')}`;

test('la sección de un agente muestra todo lo que mostraba su estación', () => {
  for (const [que, forma] of [
    ['qué hace', /QUE_HACE\[agente\]/],
    ['si está conectado', /situacion\.texto/],
    ['qué hacer si no lo está', /href="#ajustes\/conexiones"/],
    ['qué hacer con errores', /Avisa a ARIA/],
    ['cuántas corridas', /MILES\.format\(cuenta\.total\)/],
    ['cuántas fallaron', /fallaron/],
    ['las últimas N', /Las últimas \$\{suyas\.length\}/],
    ['el lead', /c\.lead \?\? 'sin lead'/],
    ['la fecha', /fecha\(c\.abiertaEl\)/],
    ['la cuenta, si hay varias', /variasCuentas \?/],
    ['la versión', /c\.version/],
    ['el estado', /ESTADOS\[c\.estado\]/],
    ['el motivo del error', /\{c\.error\}/],
    ['la ficha', /Ver ficha/],
    ['los pedidos sin terminar', /<PedidosSinTerminar /],
    ['que no se pudo leer', /No se pudo leer/],
    ['que todavía no corrió', /Todavía no corrió/],
    ['el nombre del PDF del Brief', /Ficha de cliente · \$\{viendo\.lead\}/],
  ] as const) assert.match(trabajo, forma, `se perdió: ${que}`);
  const situacion = /const SITUACION = \{([^]*?)\n\};/.exec(trabajo)![1]!;
  assert.deepEqual([...situacion.matchAll(/(\w+): \{ clase: '(\w+)'/g)].filter((m) => m[2] === 'crit').map((m) => m[1]), ['falta_conectar']);
});

test('los Welcome enviados conservan su estado y todos sus botones', () => {
  for (const forma of [
    /Escrito en GHL/, /GHL falló/, /Sin acceso a GHL/, /Sin intentar/, /\{o\.motivo\}/, /Research disparado/, /Research sin disparar/, /Llamada agendada/, />Reabierto</, /Hecha con n8n/,
    /'\/api\/panel-mcp\/onboardings\/reintentar'/, /'\/api\/panel-mcp\/onboardings\/reabrir', \{ metodo: 'POST', cuerpo: \{ contactoId \} \}/, /agenda: true/,
    /'Reintentar'/, /'Reabrir'/, /Permitir otra cita/, /Ver ficha/, /onboardings\/ficha\?n8n=/, /onboardings\/ficha\?contactoId=/,
  ]) assert.match(onboardings, forma);
  assert.match(formulario, /TOPE_DE_LA_LISTA \? '\+' : ''/, 'no dice cuántas fichas hay');
  assert.match(formulario, /causa=\{causaDeLosOnboardings\}/, 'su fallo se mezcla con el de las corridas');
});

test('la ficha y lo que se le pide a un agente siguen completos', () => {
  for (const forma of [/Descargar PDF/, /Guardar como PDF/, /<Pedidos corrida=/, /Documento completo/, /documentoDe\(partido\.cabeza, \[pestana\.cuerpo\], tema\) : html/]) assert.match(ventana, forma);
  for (const forma of [/Pedir cambios/, /Pedir anuncios nuevos/, /Copiado: /, /Hay una versión más nueva/, /'Reintentar'/, /Descartar/, /sin_etiqueta:/, /esperando:/, /fallo:/]) assert.match(pedidos, forma);
});

test('se lee una sola vez para todos, y con un solo reloj', () => {
  const de = (forma: RegExp) => archivosQueContienen(forma, ['components/mcp']);
  assert.deepEqual(de(/pedir\('\/api\/panel-mcp\/corridas'/), ['components/mcp/usarActividad.js']);
  assert.deepEqual(de(/usarReloj\(/), ['components/mcp/usarActividad.js']);
  assert.deepEqual(de(/usarActividad\(\{/), ['components/mcp/PanelMcp.jsx', 'components/mcp/usarActividad.js']);
});

test('la salida de una cuenta ajena está en el armazón, con los dos selectores', () => {
  const armazon = leer('components/mcp/Armazon.jsx');
  for (const forma of [/<SelectorDeEmpresa sesion=\{sesion\} alEntrarAlCliente=\{entrarAlCliente\} \/>/, /<ClienteEnLaBarra sesion=\{sesion\} \/>/, /cliente \? volverALaEmpresa\(\) : volverALaPropia\(\)/, /<FranjaDeLaCuenta sesion=\{sesion\} \/>/]) assert.match(armazon, forma);
  // El menú es el mismo en las tres páginas del panel.
  for (const p of ['components/mcp/PanelMcp.jsx', 'components/welcome/Welcome.jsx', 'components/formCliente/FormCliente.jsx']) assert.match(leer(p), /<Armazon sesion=\{sesion\} destino=/, p);
  assert.ok(!readdirSync(join(RAIZ, 'components/mcp')).some((f) => ['BarraDelPanel.jsx', 'Actividad.jsx'].includes(f)));
});

test('quien compró llega a su formulario y a las corridas del Brief, en la misma sección', () => {
  const panel = leer('components/mcp/PanelMcp.jsx');
  assert.match(panel, /elemento\.agente === 'brief' && sesion\?\.tieneWelcome === true \? <SuBrief/);
  assert.match(panel, /href="\/welcome"/);
  assert.match(panel, /<TrabajoDelAgente agente=\{elemento\.agente\}/);
});
