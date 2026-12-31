// El menú por áreas del panel (rediseño, V1 y V8, 2026-12-30). Tipo: Código.
//
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que un nivel vea una sección que no le toca, o pierda una que hoy usa — mutación: quitar la condición de una;
//   · que un enlace guardado o un correo viejo (`/mcp#actividad`) deje a la persona en ningún lado;
//   · que un agente nuevo del cascarón no tenga sección: su actividad no se vería en ninguna parte;
//   · que aparezca algo que el dueño dejó para después (Lead Scoring, Prospector, Mi Playbook, aprobaciones).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, archivosQueContienen, sinComentarios } from '../apoyo/fuente.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';
import { ajustesDelPanel, destinoDelHash, destinoInicial, direccionDe, menuDelPanel, soloTieneElWelcome, veActividad, type SesionDelMenu } from '../../lib/panelMcp/menu.ts';

const EMPRESA = { id: 'e', nombre: 'La empresa', esPorOmision: true };
const JUAN = { id: 'j', nombre: 'Juan', esPorOmision: false, esDeComprador: true };
const mcp = [{ clave: 'mcp' }];
const sesion = (o: Partial<SesionDelMenu>): SesionDelMenu => ({
  secciones: mcp,
  organizacion: { nombre: 'Agencia', esPrincipal: false },
  cuentas: { limitado: false, activa: null, visibles: [EMPRESA, JUAN] },
  ...o,
});
const plataforma = { puedeAdministrarElMcp: true, puedeCambiarDeEmpresa: true, puedeCrearEmpresas: true, puedeCrearPersonas: true, puedeVerPersonas: true };
const aria = sesion({ ...plataforma, organizacion: { nombre: 'ARIA IA', esPrincipal: true } });
const ariaEnUna = sesion({ ...plataforma, mirandoOtraOrganizacion: true });
const agencia = sesion({ puedeCrearPersonas: true, puedeVerPersonas: true });
const agenciaQueCompro = sesion({ puedeCrearPersonas: true, puedeVerPersonas: true, tieneWelcome: true });
const cliente = sesion({ tieneWelcome: true, cuentas: { limitado: true, activa: null, visibles: [JUAN] } });
const enUnCliente = sesion({ puedeCrearPersonas: true, puedeVerPersonas: true, cuentas: { limitado: false, activa: 'j', visibles: [EMPRESA, JUAN] } });
const recortada = sesion({ cuentas: { limitado: true, activa: null, visibles: [EMPRESA] } });
const soloWelcome = sesion({ secciones: [{ clave: 'welcome' }], tieneWelcome: true, cuentas: { limitado: true, activa: null, visibles: [JUAN] } });

const claves = (s: SesionDelMenu) => menuDelPanel(s).map((a) => `${a.clave}: ${a.elementos.map((e) => e.clave).join(' ')}`);
const ajustes = (s: SesionDelMenu) => ajustesDelPanel(s).map((e) => e.clave);
const TODAS = ['estrategia: brief research estratega', 'sistemas: leadflow appflow', 'marketing: funnel_builder copywriter', 'ventas: leads sales_assistant sales_coach form-cliente', 'escala: clientes onboarding'];
const SIN_ESCALA = ['estrategia: brief research estratega', 'sistemas: leadflow appflow', 'marketing: funnel_builder copywriter', 'ventas: leads sales_assistant sales_coach'];

test('cada nivel ve sus áreas y sus ajustes', () => {
  for (const s of [aria, ariaEnUna, agencia, agenciaQueCompro]) assert.deepEqual(claves(s), TODAS);
  for (const s of [cliente, enUnCliente]) assert.deepEqual(claves(s), SIN_ESCALA);
  assert.deepEqual(claves(recortada), []);
  assert.deepEqual(ajustes(aria), ['conexiones', 'instrucciones', 'empresas', 'personas']);
  assert.deepEqual(ajustes(ariaEnUna), ['conexiones', 'instrucciones', 'empresas', 'personas']);
  assert.deepEqual(ajustes(agencia), ['conexiones', 'personas']);
  assert.deepEqual(ajustes(sesion({})), ['conexiones']);
  for (const s of [cliente, enUnCliente, recortada]) assert.deepEqual(ajustes(s), ['conexiones']);
});

test('las preguntas del Welcome son de cada empresa, nunca de ARIA', () => {
  const pestanas = (s: SesionDelMenu) => menuDelPanel(s).flatMap((a) => a.elementos).find((e) => e.clave === 'onboarding')?.pestanas?.map((p) => p.clave);
  assert.deepEqual(pestanas(aria), ['clientes']);
  assert.deepEqual(pestanas(ariaEnUna), ['clientes', 'preguntas']);
  assert.deepEqual(pestanas(agencia), ['clientes', 'preguntas']);
});

test('quien sólo tiene su Welcome no recibe menú ni ajustes', () => {
  assert.equal(soloTieneElWelcome(soloWelcome), true);
  assert.equal(soloTieneElWelcome(cliente), false);
  assert.deepEqual([claves(soloWelcome), ajustes(soloWelcome)], [[], []]);
});

test('quien compró y no envió su Welcome no ve nada del panel hasta enviarlo', () => {
  for (const s of [cliente, agenciaQueCompro]) assert.deepEqual([claves({ ...s, welcomePendiente: true }), ajustes({ ...s, welcomePendiente: true })], [[], []]);
});

test('cada agente del cascarón tiene su sección, con su nombre, y la ve quien ve la actividad', () => {
  const agentes = menuDelPanel(aria).flatMap((a) => a.elementos).filter((e) => e.agente);
  assert.deepEqual(agentes.map((e) => e.agente).sort(), AGENTES_DEL_CASCARON.map((a) => a.clave).sort());
  for (const a of AGENTES_DEL_CASCARON) assert.ok(a.nombreEnGhl.includes(agentes.find((e) => e.agente === a.clave)!.nombre), a.clave);
  assert.deepEqual([aria, agencia, cliente, enUnCliente, recortada].map(veActividad), [true, true, true, true, false]);
});

const ir = (s: SesionDelMenu, hash: string) => {
  const d = destinoDelHash(hash, menuDelPanel(s), ajustesDelPanel(s));
  return d && direccionDe(d);
};

test('las direcciones van y vuelven, y las viejas siguen llevando', () => {
  for (const [vieja, nueva] of [
    ['#conexiones', '#ajustes/conexiones'],
    ['#instrucciones', '#ajustes/instrucciones'],
    ['#empresas', '#ajustes/empresas'],
    ['#personas', '#ajustes/personas'],
    ['#actividad', '#estrategia/brief'],
  ]) assert.equal(ir(aria, vieja!), nueva);
  assert.equal(ir(agencia, '#preguntas'), '#escala/onboarding/preguntas');
  assert.equal(ir(agencia, '#escala/onboarding'), '#escala/onboarding/clientes', 'sin pestaña abre la primera');
  for (const s of [aria, agencia, cliente]) {
    for (const a of [...menuDelPanel(s), { clave: 'ajustes' as const, elementos: ajustesDelPanel(s) }]) {
      for (const e of a.elementos.filter((x) => !x.pagina)) {
        const d = direccionDe({ area: a.clave, elemento: e.clave, pestana: e.pestanas?.[0]?.clave ?? null });
        assert.equal(ir(s, d), d);
      }
    }
  }
});

test('lo que no existe o no le toca no abre nada, y el inicio nunca sale del panel', () => {
  for (const malo of ['', '#', '#nada', '#estrategia', '#ventas/form-cliente', '#escala/onboarding/otra', '#__proto__/x', '#%E0%A4%A']) assert.equal(ir(agencia, malo), null, malo);
  assert.equal(ir(cliente, '#personas'), null);
  assert.equal(ir(cliente, '#escala/onboarding'), null);
  assert.equal(ir(recortada, '#actividad'), null);
  const inicio = (s: SesionDelMenu) => direccionDe(destinoInicial(menuDelPanel(s), ajustesDelPanel(s)));
  assert.deepEqual([aria, agencia, agenciaQueCompro, cliente, enUnCliente, recortada].map(inicio), [...Array(3).fill('#ventas/leads'), ...Array(2).fill('#estrategia/brief'), '#ajustes/conexiones']);
});

test('dentro de la cuenta de otro se dice «su» y no «tu»', () => {
  const textos = (s: SesionDelMenu) => menuDelPanel(s).flatMap((a) => [a.bajada, ...a.elementos.map((e) => e.bajada)]).join(' ');
  assert.match(textos(cliente), /\btu\b/i);
  assert.doesNotMatch(textos(enUnCliente), /\b(tu|tus|te|vendes|ofreces|eres|vas)\b/i);
});

test('lo que quedó para después no aparece, ni nada que hable de aprobar', () => {
  const todo = JSON.stringify([aria, ariaEnUna, agencia, cliente].map((s) => [menuDelPanel(s), ajustesDelPanel(s)]));
  assert.doesNotMatch(todo, /lead scoring|prospector|playbook|videos|aprob|seguimiento/i);
});

test('ningún texto en pantalla manda a la pestaña «Actividad», que ya no existe', () => {
  assert.deepEqual(archivosQueContienen(/\bActividad\b/, ['components/mcp', 'components/formCliente', 'components/onboarding', 'components/welcome', 'lib/panelMcp']), []);
});

test('la sección se recuerda sin saltar de página, y /mcp se queda abierto', () => {
  const panel = sinComentarios(readFileSync(join(RAIZ, 'components/mcp/PanelMcp.jsx'), 'utf8'));
  assert.match(panel, /addEventListener\('hashchange'/);
  assert.match(panel, /hidden=\{/, 'las secciones visitadas se desmontan: se perdería un formulario a medias');
});
