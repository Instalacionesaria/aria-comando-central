// El panel del comprador se abre al ENVIAR su Welcome, no al activar su acceso (rediseño, V3, 159, 2026-12-31). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ PUEDE FALLAR EN SILENCIO
//   · que sólo se esconda el menú y las rutas sigan abiertas — mutación: sacar el paso 3c del portero;
//   · que alguien quede ENCERRADO: con dos compras y una enviada, con la cuenta que le vendió en pausa (su Welcome da 404) o si el
//     envío se cortó antes de abrir — mutación: mirar «alguna cerrada» en vez de «ninguna abierta»;
//   · que se le cierre a quien ya lo usaba, a una empresa creada a mano, o a ARIA y la agencia que entran a mirar;
//   · que reabrir un Welcome lo vuelva a cerrar.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo } from '../apoyo/closer.ts';
import { sembrador, type EmpresaDePrueba } from '../apoyo/panelNuevo.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { COOKIE_SESION } from '../../lib/autorizacion/cookie.ts';
import { resolverSesion } from '../../lib/autorizacion/sesion.ts';
import { preguntasDe } from '../../lib/onboarding/plantillas.ts';
import { tokenDelOnboarding } from '../../lib/onboarding/token.ts';
import { POST as activarRuta } from '../../app/api/welcome/activar/[token]/route.ts';
import { GET as abrir, PATCH as sumar, POST as enviar, PUT as guardar } from '../../app/api/welcome/route.ts';
import { POST as agenda } from '../../app/api/welcome/agenda/route.ts';
import { GET as laSesion, PATCH as cambiarDeEmpresa } from '../../app/api/auth/sesion/route.ts';
import { PUT as tema } from '../../app/api/auth/tema/route.ts';
import { PATCH as entrarAUno } from '../../app/api/auth/cliente/route.ts';
import { GET as agentes } from '../../app/api/panel-mcp/agentes/route.ts';
import { GET as integracion } from '../../app/api/panel-mcp/integracion/route.ts';
import { GET as corridas } from '../../app/api/panel-mcp/corridas/route.ts';
import { GET as documentos } from '../../app/api/panel-mcp/documentos/route.ts';
import { POST as leads } from '../../app/api/panel-mcp/leads/route.ts';
import { POST as reabrir } from '../../app/api/panel-mcp/onboardings/reabrir/route.ts';

let admin: Client;
const M = randomUUID().slice(0, 8);
const s = sembrador(() => admin, M);
let aria: EmpresaDePrueba;
let agencia: EmpresaDePrueba;
const t = { agencia: '', aria: '' };
const nacidas: string[] = [];
const fetchOriginal = globalThis.fetch;

async function activar(e: EmpresaDePrueba, contacto: string): Promise<string> {
  const r = await activarRuta(
    new Request(`https://${DOMINIO}/api/welcome/activar/x`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: `https://${DOMINIO}`, 'user-agent': 'prueba-544' },
      body: JSON.stringify({ contrasena: 'una-clave-de-la-544', repetida: 'una-clave-de-la-544' }),
    }),
    { params: Promise.resolve({ token: tokenDelOnboarding({ orgId: e.org, cuentaId: e.cuenta, contactoId: contacto }) }) },
  );
  assert.equal(((await r.clone().json()) as { activado?: boolean }).activado, true, await r.clone().text());
  const token = (r.headers.get('set-cookie') ?? '').slice(COOKIE_SESION.length + 1).split(';')[0]!;
  if (e.org === aria.org) nacidas.push((await resolverSesion(token))!.orgPropia);
  return token;
}
const comprador = async (e: EmpresaDePrueba, nombre: string) => {
  const contacto = await s.lead(e, `${nombre} 544`, `${nombre}-${randomUUID().slice(0, 8)}@ejemplo.test`);
  return { contacto, token: await activar(e, contacto) };
};
const cerrado = async (contacto: string) =>
  (await unaFila<{ p: boolean }>(admin, `select panel_cerrado as p from identidad.compradores where contacto_id = $1 union all select panel_cerrado from identidad.empresas_compradoras where contacto_id = $1`, [contacto]))?.p;

function respuestas(plantilla: 'original' | 'negocios'): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  for (const p of preguntasDe(plantilla)) {
    if (!p.obligatoria) continue;
    r[p.clave] = p.opciones ? (p.tipo === 'multiple' ? [p.opciones[0]] : p.opciones[0]) : p.tipo === 'numero' ? '10' : p.tipo === 'email' ? 'x@ejemplo.test' : p.tipo === 'telefono' ? '+51999888777' : 'Una respuesta de prueba';
  }
  return r;
}
const enviarlo = async (token: string, plantilla: 'original' | 'negocios') => {
  const r = await leerRespuesta<{ enviado: boolean; errores?: unknown }>(await enviar(pedirComo('/api/welcome', token, { metodo: 'POST', cuerpo: { respuestas: respuestas(plantilla) } })));
  assert.deepEqual([r.estado, r.cuerpo.enviado], [200, true], JSON.stringify(r.cuerpo));
};

/** Qué le responde cada ruta del panel. */
const panel = async (token: string): Promise<string[]> => {
  const rs = [
    await agentes(pedirComo('/api/panel-mcp/agentes', token)),
    await integracion(pedirComo('/api/panel-mcp/integracion', token)),
    await corridas(pedirComo('/api/panel-mcp/corridas', token)),
    await documentos(pedirComo('/api/panel-mcp/documentos', token)),
    await leads(pedirComo('/api/panel-mcp/leads', token, { metodo: 'POST', cuerpo: {} })),
  ];
  return Promise.all(rs.map(async (r) => (r.status === 200 ? '200' : `${r.status} ${((await r.json()) as { codigo?: string }).codigo}`)));
};
const CERRADO = Array(5).fill('403 welcome_pendiente');
const ABIERTO = Array(5).fill('200');
const enfocar = (token: string, cuentaId: string | null) => entrarAUno(pedirComo('/api/auth/cliente', token, { metodo: 'PATCH', cuerpo: { cuentaId } }));

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  globalThis.fetch = (async () => new Response(JSON.stringify({ contacts: [], tags: [] }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
  aria = await s.principal();
  agencia = await s.empresa('alef-544');
  t.agencia = await s.persona(agencia.org, 'administrador');
  t.aria = await s.persona(aria.org, 'superadministrador');
});

after(async () => {
  try {
    globalThis.fetch = fetchOriginal;
    for (const org of nacidas) {
      for (const x of ['sesiones', 'usuarios_roles']) await admin.query(`delete from identidad.${x} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [org]);
      await admin.query(`delete from identidad.empresas_compradoras where org_id = $1`, [org]);
      await admin.query(`delete from identidad.usuarios where org_id = $1`, [org]);
      await admin.query(`delete from identidad.organizaciones where id = $1`, [org]);
    }
    await s.limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('quien activó antes sigue con su panel abierto', async () => {
  const contacto = await s.lead(agencia, 'De antes 544');
  const cuenta = await s.cliente(agencia, 'De antes 544', contacto);
  assert.equal(await cerrado(contacto), false, 'la fila de antes nació cerrada');
  assert.deepEqual(await panel(await s.persona(agencia.org, 'usuario', [cuenta])), ABIERTO);
});

test('al activar, el panel está cerrado en el servidor; su Welcome y su sesión, no. Al enviarlo se abre', async () => {
  for (const [e, plantilla] of [[agencia, 'negocios'], [aria, 'original']] as const) {
    const { contacto, token } = await comprador(e, 'nuevo');
    assert.equal(await cerrado(contacto), true);
    assert.deepEqual(await panel(token), CERRADO, plantilla);
    const ses = await leerRespuesta<{ welcomePendiente: boolean; tieneWelcome: boolean }>(await laSesion(pedirComo('/api/auth/sesion', token)));
    assert.deepEqual([ses.cuerpo.welcomePendiente, ses.cuerpo.tieneWelcome], [true, true]);

    assert.equal((await abrir(pedirComo('/api/welcome', token))).status, 200);
    assert.equal((await guardar(pedirComo('/api/welcome', token, { metodo: 'PUT', cuerpo: { respuestas: {}, confirmados: [] } }))).status, 200);
    assert.notEqual((await agenda(pedirComo('/api/welcome/agenda', token, { metodo: 'POST', cuerpo: {} }))).status, 403);
    assert.equal((await tema(pedirComo('/api/auth/tema', token, { metodo: 'PUT', cuerpo: { tema: 'claro' } }))).status, 200);

    await enviarlo(token, plantilla);
    assert.equal(await cerrado(contacto), false);
    assert.deepEqual(await panel(token), ABIERTO, plantilla);
  }
});

test('reabrir el Welcome no vuelve a cerrar el panel', async () => {
  const { contacto, token } = await comprador(agencia, 'reabierto');
  await enviarlo(token, 'negocios');
  const r = await leerRespuesta<{ reabierto: boolean }>(await reabrir(pedirComo('/api/panel-mcp/onboardings/reabrir', t.agencia, { metodo: 'POST', cuerpo: { contactoId: contacto } })));
  assert.equal(r.cuerpo.reabierto, true);
  assert.deepEqual(await panel(token), ABIERTO);
});

test('si el envío se cortó antes de abrirlo, se abre solo al volver a mirar su Welcome', async () => {
  const { contacto, token } = await comprador(agencia, 'cortado');
  await enviarlo(token, 'negocios');
  await admin.query(`update identidad.compradores set panel_cerrado = true where contacto_id = $1`, [contacto]);
  assert.deepEqual(await panel(token), CERRADO);
  await abrir(pedirComo('/api/welcome', token));
  assert.equal(await cerrado(contacto), false);
});

test('con dos compras, una enviada alcanza: nadie queda encerrado', async () => {
  const una = await comprador(agencia, 'doble');
  const email = (await unaFila<{ email: string }>(admin, `select email from negocio.contactos where id = $1`, [una.contacto]))!.email;
  const dos = await s.lead(agencia, 'doble 544', email);
  const r = await leerRespuesta<{ vinculado: boolean }>(await sumar(pedirComo('/api/welcome', una.token, { metodo: 'PATCH', cuerpo: { token: tokenDelOnboarding({ orgId: agencia.org, cuentaId: agencia.cuenta, contactoId: dos }) } })));
  assert.equal(r.cuerpo.vinculado, true);
  assert.equal(await cerrado(dos), true, 'comprar otra vez le abrió el panel sin enviar nada');
  assert.deepEqual(await panel(una.token), CERRADO);
  await enviarlo(una.token, 'negocios');
  assert.deepEqual([await cerrado(una.contacto), await cerrado(dos)], [true, false], 'se envió la última');
  assert.deepEqual(await panel(una.token), ABIERTO);
});

test('la empresa que ya usaba el panel lo conserva al comprar, y con dos compras alcanza una', async () => {
  const contacto = await s.lead(aria, `Vieja 544 ${M}`);
  const dela = (id: string) => sumar(pedirComo('/api/welcome', t.agencia, { metodo: 'PATCH', cuerpo: { token: tokenDelOnboarding({ orgId: aria.org, cuentaId: aria.cuenta, contactoId: id }) } }));
  assert.equal((await leerRespuesta<{ vinculado: boolean }>(await dela(contacto))).cuerpo.vinculado, true);
  assert.equal(await cerrado(contacto), false);
  assert.deepEqual(await panel(t.agencia), ABIERTO);
  // Y al revés: una cerrada y otra abierta.
  const otra = await s.lead(aria, `Otra 544 ${M}`);
  await admin.query(`insert into identidad.empresas_compradoras (org_id, org_vendedora_id, cuenta_vendedora_id, contacto_id, panel_cerrado) values ($1, $2, $3, $4, true)`, [agencia.org, aria.org, aria.cuenta, otra]);
  assert.deepEqual(await panel(t.agencia), ABIERTO);
});

test('otra persona de la misma cuenta espera el mismo envío', async () => {
  const { contacto, token } = await comprador(agencia, 'socio');
  const cuenta = (await unaFila<{ id: string }>(admin, `select cuenta_id as id from identidad.compradores where contacto_id = $1`, [contacto]))!.id;
  const socio = await s.persona(agencia.org, 'usuario', [cuenta]);
  assert.deepEqual(await panel(socio), CERRADO);
  await enviarlo(token, 'negocios');
  assert.deepEqual(await panel(socio), ABIERTO);
});

test('ARIA y la agencia entran a su cuenta aunque no haya terminado', async () => {
  const { contacto } = await comprador(agencia, 'mirado');
  const cuenta = (await unaFila<{ id: string }>(admin, `select cuenta_id as id from identidad.compradores where contacto_id = $1`, [contacto]))!.id;
  assert.equal((await enfocar(t.agencia, cuenta)).status, 200);
  assert.deepEqual(await panel(t.agencia), ABIERTO);
  await enfocar(t.agencia, null);
  const nueva = await comprador(aria, 'mirada');
  assert.deepEqual(await panel(nueva.token), CERRADO);
  assert.equal((await cambiarDeEmpresa(pedirComo('/api/auth/sesion', t.aria, { metodo: 'PATCH', cuerpo: { orgId: nacidas.at(-1) } }))).status, 200);
  assert.deepEqual(await panel(t.aria), ABIERTO);
});

test('si su Welcome ya no se puede abrir, el panel no queda cerrado para siempre', async () => {
  const { contacto, token } = await comprador(agencia, 'pausado');
  assert.deepEqual(await panel(token), CERRADO);
  await admin.query(`update identidad.organizaciones set activa = true where id = $1`, [agencia.org]);
  await admin.query(`delete from negocio.contactos where id = $1`, [contacto]);
  assert.deepEqual(await panel(token), ABIERTO, 'el lead se borró y con él su Welcome');
  const empresa = await comprador(aria, 'pausada');
  assert.deepEqual(await panel(empresa.token), CERRADO);
  // La empresa que vendió se da de baja: `vigente()` responde 404 al Welcome.
  await admin.query(`update identidad.empresas_compradoras e set org_vendedora_id = $2, cuenta_vendedora_id = $3, contacto_id = $4 where e.contacto_id = $1`, [empresa.contacto, agencia.org, agencia.cuenta, await s.lead(agencia, 'puente 544')]);
  await admin.query(`update identidad.organizaciones set activa = false where id = $1`, [agencia.org]);
  try {
    assert.equal((await abrir(pedirComo('/api/welcome', empresa.token))).status, 404);
    assert.deepEqual(await panel(empresa.token), ABIERTO);
  } finally {
    await admin.query(`update identidad.organizaciones set activa = true where id = $1`, [agencia.org]);
  }
});
