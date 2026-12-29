// EL WELCOME DE LOS COMPRADORES DE ARIA (152). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-26)
//
// Pedido de la jefatura: que quien le compra a ARIA pase por el mismo Welcome que el comprador de una empresa, sin
// welcome.ariaia.com ni n8n. El enlace del Brief es el mismo; lo que nace no: una EMPRESA de nivel 2 con la persona como
// administradora, fuera de ARIA.
//
//   · el enlace del Brief de ARIA abre la activación de ESE lead — mutación: devolver welcome.ariaia.com;
//   · activar crea la empresa (con el nombre del negocio de la ficha 1 y la zona de ARIA), su administrador sin límite, el
//     vínculo y la auditoría, y NADA dentro de ARIA — mutación: crear la cuenta en la organización que vendió;
//   · un lead se activa una vez, también con dos activaciones a la vez; si la auditoría falla no queda ni la empresa;
//   · la empresa ve su Welcome y el panel, y nada de ARIA; lo que envía queda en la cuenta de ARIA, con la ficha 2, y el
//     Research lo lee con su herramienta de siempre; al terminar recibe el calendario de quien le vendió;
//   · desde que agenda, el calendario no vuelve: lo dice el calendario, el comprador, o su cita en GoHighLevel — mutación:
//     contar una cancelada, la de otro calendario o la de una compra anterior;
//   · dentro de un cliente, la empresa no toca su propio Welcome — mutación: no mirar el cliente enfocado;
//   · ARIA, al entrar a la empresa, lo mira sin poder guardar ni enviar, y otra empresa no lo ve — mutación: no comparar
//     `orgPropia` con `orgEfectiva`;
//   · quien ya administraba una empresa suma el Welcome a la suya sin crear otra; un cliente final, alguien de ARIA, otro
//     correo, no;
//   · una empresa que volvió a comprar suma el segundo, y /welcome abre el último; ARIA ve en su lista cómo va cada uno.
//   · los compradores de una empresa siguen siendo cuentas de nivel 3 dentro de ella.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes, conIdentidad } from '../../lib/datos/capa.ts';
import { REGLAS_SIN_FORMULARIO, reglasDeLasPreguntas } from '../../lib/mcp/preguntasDelBrief.ts';
import { GET as empresasRuta } from '../../app/api/admin/organizaciones/route.ts';
import { COOKIE_SESION } from '../../lib/autorizacion/cookie.ts';
import { tokenDelOnboarding } from '../../lib/onboarding/token.ts';
import { enlaceDelOnboardingDeLaCorrida } from '../../lib/onboarding/enlaceDelExpediente.ts';
import { enviarElOnboarding } from '../../lib/onboarding/enviar.ts';
import { agendo, calendarioDelEnlace } from '../../lib/onboarding/agenda.ts';
import { leerCita } from '../../lib/ghl/calendarios.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { POST as agendaRuta } from '../../app/api/welcome/agenda/route.ts';
import { todasLasPreguntas } from '../../lib/onboarding/formulario.ts';
import { GET as estadoRuta, POST as activarRuta } from '../../app/api/welcome/activar/[token]/route.ts';
import { GET as abrir, PATCH as vincular, POST as enviar, PUT as guardar } from '../../app/api/welcome/route.ts';
import { GET as sesionRuta } from '../../app/api/auth/sesion/route.ts';
import { GET as onboardingsRuta } from '../../app/api/panel-mcp/onboardings/route.ts';

const MARCA = randomUUID().slice(0, 6);
const CLAVE = 'una-clave-de-la-536';
const CALENDARIO = 'https://agenda.ejemplo.test/widget/bookings/inicio-536';
let calendarioDeAntes: string | null = null;
const NEGOCIO = `Agencia Ñandú 536 ${MARCA}`;
const FICHA = `<div class="hoja"><table><tr data-clave="empresa" data-valor="${NEGOCIO}"><td>Negocio</td><td>${NEGOCIO}</td></tr></table></div>`;

let admin: Client;
const aria = { org: '', cuenta: '', zona: '' };
const leads: string[] = [];
const orgs = new Set<string>();
const usuariosDeAria: string[] = [];
let lead = '';
const correo = `compradora-536-${MARCA}@ejemplo.test`;
let token = '';
/** La empresa que nació y la sesión de su administradora. */
let suya = { org: '', sesion: '' };

async function unLead(orgId: string, cuentaId: string, email: string | null, ficha: string | null = null): Promise<string> {
  const l = (await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, $3, 'Compradora de ARIA 536', $4) returning id`,
    [orgId, cuentaId, `ghl536${randomUUID().replace(/-/g, '').slice(0, 14)}`, email],
  ))!;
  leads.push(l.id);
  if (ficha) {
    await admin.query(
      `insert into negocio.respuestas_de_los_agentes (org_id, cuenta_id, contacto_id, brief_ficha_de_cliente_1) values ($1, $2, $3, $4)`,
      [orgId, cuentaId, l.id, ficha],
    );
  }
  return l.id;
}

async function empresa(nombre: string): Promise<{ org: string; cuenta: string }> {
  const o = (await unaFila<{ id: string }>(admin, `insert into identidad.organizaciones (nombre, slug) values ($1, $2) returning id`, [nombre, `xi-536-${randomUUID().slice(0, 8)}`]))!;
  orgs.add(o.id);
  return { org: o.id, cuenta: (await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [o.id]))!.id };
}

async function persona(orgId: string, rol: string, email: string | null, cuentas: string[] = [], secciones: string[] = []): Promise<string> {
  const u = (await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, email, limitado_a_cuentas, password_hash) values ($1, $2, $3, $4, $5) returning id`,
    // El correo y la contraseña van juntos o no van (`usuarios_credenciales_completas`). Con esta nadie entra.
    [orgId, `Persona 536 ${rol}`, email, cuentas.length > 0, email ? 'scrypt$1$1$1$AA==$AA==' : null],
  ))!;
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`, [u.id, rol]);
  for (const s of secciones) await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, $2)`, [u.id, s]);
  for (const c of cuentas) await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [orgId, u.id, c]);
  if (orgId === aria.org) usuariosDeAria.push(u.id);
  return u.id;
}

const tokenDe = (contactoId: string) => tokenDelOnboarding({ orgId: aria.org, cuentaId: aria.cuenta, contactoId });
const conToken = (t: string) => ({ params: Promise.resolve({ token: t }) });

function activar(t: string, extra: Record<string, unknown> = {}): Promise<Response> {
  return activarRuta(
    new Request(`https://${DOMINIO}/api/welcome/activar/x`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: `https://${DOMINIO}`, 'user-agent': 'prueba-536' },
      body: JSON.stringify({ contrasena: CLAVE, repetida: CLAVE, ...extra }),
    }),
    conToken(t),
  );
}

const sesionDeLaCookie = (r: Response) => (r.headers.get('set-cookie') ?? '').slice(COOKIE_SESION.length + 1).split(';')[0]!;
const empresaDe = async (contactoId: string) =>
  (await unaFila<{ org_id: string }>(admin, `select org_id from identidad.empresas_compradoras where contacto_id = $1`, [contactoId]))?.org_id;

/** Lo que hay en la plataforma y dentro de ARIA: para afirmar qué nació y qué no. */
async function cuantas(): Promise<Record<string, number>> {
  const f = (await unaFila<Record<string, string>>(
    admin,
    `select (select count(*) from identidad.organizaciones) as empresas, (select count(*) from identidad.usuarios) as usuarios,
            (select count(*) from identidad.cuentas where org_id = $1) as cuentas_de_aria, (select count(*) from identidad.usuarios where org_id = $1) as usuarios_de_aria,
            (select count(*) from identidad.compradores where org_id = $1) as compradores_de_aria, (select count(*) from identidad.empresas_compradoras) as vinculos`,
    [aria.org],
  ))!;
  return Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Number(v)]));
}

/** Respuestas válidas para las obligatorias. */
function respuestasValidas(): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  for (const p of todasLasPreguntas()) {
    if (!p.obligatoria) continue;
    r[p.clave] = p.opciones ? (p.tipo === 'multiple' ? [p.opciones[0]] : p.opciones[0]) : p.tipo === 'numero' ? '10' : p.tipo === 'email' ? correo : p.tipo === 'telefono' ? '+51999888777' : 'Texto de la 536';
  }
  return r;
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  const p = (await unaFila<{ org: string; cuenta: string; zona: string }>(
    admin,
    `select o.id as org, c.id as cuenta, c.zona_horaria as zona from identidad.organizaciones o join identidad.cuentas c on c.org_id = o.id and c.es_por_omision where o.es_principal`,
  ))!;
  Object.assign(aria, p);
  calendarioDeAntes = (await unaFila<{ c: string | null }>(admin, `select calendario_del_welcome as c from identidad.cuentas where id = $1`, [aria.cuenta]))!.c;
  await admin.query(`update identidad.cuentas set calendario_del_welcome = $2 where id = $1`, [aria.cuenta, CALENDARIO]);
  lead = await unLead(aria.org, aria.cuenta, correo, FICHA);
  token = tokenDe(lead);
});

after(async () => {
  try {
    await admin.query(`update identidad.cuentas set calendario_del_welcome = $2 where id = $1`, [aria.cuenta, calendarioDeAntes]);
    for (const l of leads) {
      const o = await empresaDe(l);
      if (o) orgs.add(o);
    }
    for (const t of ['corridas_de_agente', 'onboardings', 'respuestas_de_los_agentes', 'contactos']) {
      await admin.query(`delete from negocio.${t} where ${t === 'contactos' ? 'id' : 'contacto_id'} = any($1::uuid[])`, [leads]);
    }
    for (const u of usuariosDeAria) {
      for (const t of ['sesiones', 'usuarios_roles']) await admin.query(`delete from identidad.${t} where usuario_id = $1`, [u]);
      await admin.query(`delete from identidad.usuarios where id = $1`, [u]);
    }
    for (const o of orgs) {
      if (o === aria.org) throw new Error('la prueba 536 iba a borrar la principal');
      for (const t of ['sesiones', 'usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) {
        await admin.query(`delete from identidad.${t} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o]);
      }
      await admin.query(`delete from identidad.usuarios where org_id = $1`, [o]);
      await admin.query(`delete from identidad.organizaciones where id = $1 and not es_principal`, [o]);
    }
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('el Brief de ARIA recibe el enlace de activación de ESE lead, y el enlace abre', async () => {
  const c = (await unaFila<{ id: string }>(
    admin,
    `insert into negocio.corridas_de_agente (org_id, cuenta_id, agente, sujeto_clave, clave_de_idempotencia, entrada_huella, contacto_id)
     values ($1, $2, 'brief', $3, $3, 'h', $4) returning id`,
    [aria.org, aria.cuenta, `536:${randomUUID()}`, lead],
  ))!;
  const enlace = await enlaceDelOnboardingDeLaCorrida(
    { conexionId: randomUUID(), orgId: aria.org, cuentaId: aria.cuenta, usuarioId: null, esDeLaPrincipal: true } as never,
    c.id,
  );
  assert.match(String(enlace), /\/welcome\/activar\/[A-Za-z0-9_.-]+$/);
  const r = await leerRespuesta<Record<string, unknown>>(await estadoRuta(new Request(`https://${DOMINIO}/x`), conToken(enlace!.split('/').pop()!)));
  assert.equal(r.estado, 200);
  assert.deepEqual([r.cuerpo.estado, r.cuerpo.correo], ['nuevo', correo]);
});

test('si la auditoría falla, no queda ni la empresa ni el usuario ni el vínculo', async () => {
  const antes = await cuantas();
  await admin.query(`
    create or replace function identidad.prueba_536_rechazar() returns trigger language plpgsql as $$
    begin
      if new.accion = 'usuario_creado' and new.detalle->>'contacto' = '${lead}' then raise exception 'prueba 536: la auditoría falla'; end if;
      return new;
    end $$;
    create trigger prueba_536 before insert on identidad.auditoria_accesos for each row execute function identidad.prueba_536_rechazar();`);
  try {
    await assert.rejects(activar(token), /prueba 536/);
  } finally {
    await admin.query(`drop trigger prueba_536 on identidad.auditoria_accesos; drop function identidad.prueba_536_rechazar();`);
  }
  assert.deepEqual(await cuantas(), antes);
});

test('activar crea su empresa con ella de administradora, y nada dentro de ARIA; dos a la vez crean una sola', async () => {
  const antes = await cuantas();
  const dos = await Promise.all([activar(token), activar(token)]);
  assert.deepEqual(dos.map((r) => r.status), [200, 200]);
  const cuerpos = await Promise.all(dos.map((r) => r.clone().json()));
  assert.deepEqual(cuerpos.map((c) => c.activado).sort(), [false, true], JSON.stringify(cuerpos));
  assert.equal(cuerpos.find((c) => !c.activado).estado === 'ya_activado' || cuerpos.find((c) => !c.activado).estado === 'ya_tiene_usuario', true);
  suya = { org: (await empresaDe(lead))!, sesion: sesionDeLaCookie(dos[cuerpos.findIndex((c) => c.activado)]!) };
  orgs.add(suya.org);

  const despues = await cuantas();
  assert.deepEqual(despues, { ...antes, empresas: antes.empresas! + 1, usuarios: antes.usuarios! + 1, vinculos: antes.vinculos! + 1 });

  const e = await unaFila<Record<string, unknown>>(
    admin,
    `select o.nombre, o.slug, o.es_principal, o.activa, c.zona_horaria, u.email, u.limitado_a_cuentas, u.debe_cambiar_password, u.activo,
            (select array_agg(r.clave) from identidad.usuarios_roles ur join identidad.roles r on r.id = ur.rol_id where ur.usuario_id = u.id) as roles,
            (select array_agg(a.accion order by a.accion) from identidad.auditoria_accesos a where a.org_id = o.id and a.usuario_id = u.id) as auditoria
       from identidad.organizaciones o join identidad.cuentas c on c.org_id = o.id and c.es_por_omision join identidad.usuarios u on u.org_id = o.id where o.id = $1`,
    [suya.org],
  );
  assert.deepEqual(e, {
    nombre: NEGOCIO,
    slug: `agencia-nandu-536-${MARCA}`,
    es_principal: false,
    activa: true,
    zona_horaria: aria.zona,
    email: correo,
    limitado_a_cuentas: false,
    debe_cambiar_password: false,
    activo: true,
    roles: ['administrador'],
    auditoria: ['login', 'organizacion_creada', 'usuario_creado'],
  });

  const otra = await leerRespuesta<Record<string, unknown>>(await activar(token));
  assert.deepEqual([otra.cuerpo.activado, otra.cuerpo.estado], [false, 'ya_activado']);
  assert.deepEqual(await cuantas(), despues);
});

test('entra a su empresa: tiene el panel y su Welcome, y nada de ARIA', async () => {
  const s = await leerRespuesta<{ organizacion: { id: string; esPrincipal: boolean }; secciones: { clave: string }[]; tieneWelcome: boolean; puedeCambiarDeEmpresa: boolean }>(
    await sesionRuta(pedirComo('/api/auth/sesion', suya.sesion)),
  );
  assert.deepEqual([s.cuerpo.organizacion.id, s.cuerpo.organizacion.esPrincipal, s.cuerpo.puedeCambiarDeEmpresa], [suya.org, false, false]);
  assert.equal(s.cuerpo.tieneWelcome, true);
  const claves = s.cuerpo.secciones.map((x) => x.clave);
  assert.ok(claves.includes('mcp') && claves.includes('welcome'), claves.join());
  assert.ok(!claves.includes('empresas') && !claves.includes('negocios'), claves.join());

  const w = await leerRespuesta<{ nombreDelLead: string; prerelleno: Record<string, unknown>; agenda: string; mirando?: boolean }>(await abrir(pedirComo('/api/welcome', suya.sesion)));
  assert.equal(w.estado, 200);
  assert.equal(w.cuerpo.prerelleno.empresa, NEGOCIO);
  assert.equal(w.cuerpo.agenda, CALENDARIO);
  assert.equal(w.cuerpo.mirando, undefined);
});

test('dentro de un cliente suyo, la empresa no ve ni toca su propio Welcome', async () => {
  const k = (await unaFila<{ id: string }>(admin, `insert into identidad.cuentas (org_id, nombre, slug) values ($1, 'Cliente 536', 'cliente-536') returning id`, [suya.org]))!;
  await admin.query(`update identidad.sesiones set cuenta_activa = $1 where usuario_id in (select id from identidad.usuarios where org_id = $2)`, [k.id, suya.org]);
  try {
    assert.equal((await abrir(pedirComo('/api/welcome', suya.sesion))).status, 404);
    assert.equal((await guardar(pedirComo('/api/welcome', suya.sesion, { metodo: 'PUT', cuerpo: { respuestas: { empresa: 'X' } } }))).status, 404);
    const s = await leerRespuesta<{ tieneWelcome: boolean }>(await sesionRuta(pedirComo('/api/auth/sesion', suya.sesion)));
    assert.equal(s.cuerpo.tieneWelcome, false);
  } finally {
    await admin.query(`update identidad.sesiones set cuenta_activa = null where cuenta_activa = $1`, [k.id]);
    await admin.query(`delete from identidad.cuentas where id = $1`, [k.id]);
  }
});

test('ARIA, al entrar a la empresa, lo mira sin poder tocarlo; otra empresa no lo ve, ni una persona sin la pestaña', async () => {
  const deAria = await sesionDe(await persona(aria.org, 'superadministrador', null));
  // En su propia empresa, ARIA no tiene Welcome.
  assert.equal((await abrir(pedirComo('/api/welcome', deAria))).status, 404);
  await admin.query(`update identidad.sesiones set org_activa = $1 where usuario_id = $2`, [suya.org, usuariosDeAria.at(-1)]);
  const w = await leerRespuesta<{ mirando?: boolean }>(await abrir(pedirComo('/api/welcome', deAria)));
  assert.deepEqual([w.estado, w.cuerpo.mirando], [200, true]);
  assert.equal((await guardar(pedirComo('/api/welcome', deAria, { metodo: 'PUT', cuerpo: { respuestas: { empresa: 'Pisada' } } }))).status, 404);
  assert.equal((await enviar(pedirComo('/api/welcome', deAria, { metodo: 'POST', cuerpo: { respuestas: respuestasValidas() } }))).status, 404);

  const o = await empresa('Otra 536');
  assert.equal((await abrir(pedirComo('/api/welcome', await sesionDe(await persona(o.org, 'administrador', null))))).status, 404);
  const recortada = await sesionDe(await persona(suya.org, 'usuario', null, [], ['mcp']));
  assert.equal((await abrir(pedirComo('/api/welcome', recortada))).status, 403);
  assert.equal(await unaFila(admin, `select 1 as x from negocio.onboardings where contacto_id = $1`, [lead]), undefined);
});

test('lo que envía queda en la cuenta de ARIA con su ficha 2; ARIA lo lista, y el Research lo lee ahí', async () => {
  assert.equal((await guardar(pedirComo('/api/welcome', suya.sesion, { metodo: 'PUT', cuerpo: { respuestas: { empresa: 'Borrador 536' }, confirmados: [] } }))).status, 200);
  const etiquetas: unknown[] = [];
  const r = await enviarElOnboarding({ orgId: aria.org, cuentaId: aria.cuenta, contactoId: lead }, respuestasValidas(), {
    escribir: (async () => ({ tipo: 'datos', datos: {} })) as never,
    etiquetar: (async (...a: unknown[]) => (etiquetas.push(a), { tipo: 'datos', datos: {} })) as never,
  });
  assert.equal(r.tipo, 'enviado');
  const f = await unaFila<{ org_id: string; cuenta_id: string; ficha: boolean }>(admin, `select org_id, cuenta_id, ficha_html is not null as ficha from negocio.onboardings where contacto_id = $1`, [lead]);
  assert.deepEqual(f, { org_id: aria.org, cuenta_id: aria.cuenta, ficha: true });

  const w = await leerRespuesta<{ soloLectura: boolean; agenda: string }>(await abrir(pedirComo('/api/welcome', suya.sesion)));
  assert.deepEqual([w.cuerpo.soloLectura, w.cuerpo.agenda], [true, CALENDARIO]);
  assert.equal((await enviar(pedirComo('/api/welcome', suya.sesion, { metodo: 'POST', cuerpo: { respuestas: respuestasValidas() } }))).status, 409);

  const deAria = await sesionDe(await persona(aria.org, 'superadministrador', null));
  const l = await leerRespuesta<{ onboardings: Record<string, unknown>[] }>(await onboardingsRuta(pedirComo('/api/panel-mcp/onboardings', deAria)));
  assert.ok(JSON.stringify(l.cuerpo).includes(lead), 'ARIA no ve el Welcome de su comprador en Actividad');
  // La empresa no lo ve entre los de SUS compradores: es el suyo.
  const suyos = await leerRespuesta<{ onboardings: unknown[] }>(await onboardingsRuta(pedirComo('/api/panel-mcp/onboardings', suya.sesion)));
  assert.deepEqual(suyos.cuerpo.onboardings, []);

  const c = (await unaFila<{ id: string }>(
    admin,
    `insert into negocio.corridas_de_agente (org_id, cuenta_id, agente, sujeto_clave, clave_de_idempotencia, entrada_huella, contacto_id)
     values ($1, $2, 'research', $3, $3, 'h', $4) returning id`,
    [aria.org, aria.cuenta, `536:${randomUUID()}`, lead],
  ))!;
  await admin.query('begin');
  try {
    await admin.query(`select set_config('app.org_id', $1, true), set_config('app.cuentas', $2, true), set_config('app.toda_la_organizacion', 'si', true)`, [aria.org, aria.cuenta]);
    const h = await unaFila<{ r: { fuente?: string; valor?: string } }>(admin, `select agentes.leer_ficha_de_cliente_2($1) as r`, [c.id]);
    assert.equal(h?.r.fuente, 'onboarding');
    assert.ok((h?.r.valor ?? '').length > 500);
  } finally {
    await admin.query('rollback');
  }
});

test('quien ya administraba una empresa suma el Welcome a la suya; los demás, no', async () => {
  const mail = `ya-administra-536-${MARCA}@ejemplo.test`;
  const nuevo = await unLead(aria.org, aria.cuenta, mail);
  const t = tokenDe(nuevo);
  const e = await empresa('Ya existía 536');
  const administra = await persona(e.org, 'administrador', mail);
  const antes = await cuantas();
  // Sin sesión, su correo ya es usuario: no se crea otra empresa.
  assert.equal((await leerRespuesta<Record<string, unknown>>(await activar(t))).cuerpo.estado, 'ya_tiene_usuario');

  const sumar = async (sesion: string) => (await leerRespuesta<Record<string, unknown>>(await vincular(pedirComo('/api/welcome', sesion, { metodo: 'PATCH', cuerpo: { token: t } })))).cuerpo;
  const otra = await empresa('Otra más 536');
  assert.equal((await sumar(await sesionDe(await persona(otra.org, 'administrador', `otro-correo-536-${MARCA}@ejemplo.test`)))).estado, 'otro_correo');
  assert.equal((await sumar(await sesionDe(await persona(aria.org, 'superadministrador', null)))).estado, 'no_permitido');
  assert.equal((await sumar(await sesionDe(await persona(otra.org, 'usuario', null, [otra.cuenta], ['welcome', 'mcp'])))).estado, 'no_permitido');
  // La empresa del primer comprador volvió a comprar: suma el segundo, y /welcome abre ése.
  const otraCompra = await unLead(aria.org, aria.cuenta, `x-${mail}`);
  await admin.query(`update identidad.usuarios set email = $1 where org_id = $2 and email = $3`, [`x-${mail}`, suya.org, correo]);
  const segundo = await leerRespuesta<Record<string, unknown>>(await vincular(pedirComo('/api/welcome', suya.sesion, { metodo: 'PATCH', cuerpo: { token: tokenDe(otraCompra) } })));
  assert.equal(segundo.cuerpo.vinculado, true, JSON.stringify(segundo.cuerpo));
  assert.equal((await leerRespuesta<{ soloLectura: boolean }>(await abrir(pedirComo('/api/welcome', suya.sesion)))).cuerpo.soloLectura, false, '/welcome no abrió el de la última compra');
  await admin.query(`delete from identidad.empresas_compradoras where contacto_id = $1`, [otraCompra]);
  await admin.query(`update identidad.usuarios set email = $1 where org_id = $2 and email = $3`, [correo, suya.org, `x-${mail}`]);

  const sesion = await sesionDe(administra);
  assert.equal((await sumar(sesion)).vinculado, true);
  assert.equal(await empresaDe(nuevo), e.org);
  const despues = await cuantas();
  assert.deepEqual([despues.vinculos, despues.empresas], [antes.vinculos! + 1, antes.empresas! + 1], 'se creó una empresa (la única nueva es la de esta prueba)');
  assert.equal((await abrir(pedirComo('/api/welcome', sesion))).status, 200);
  assert.equal((await sumar(sesion)).estado, 'ya_activado');
});

test('ARIA ve en su lista de empresas cómo va cada Welcome; la que no nació de una compra no dice nada', async () => {
  const deAria = await sesionDe(await persona(aria.org, 'superadministrador', null));
  const l = await leerRespuesta<{ organizaciones: { id: string; welcome: string | null }[] }>(await empresasRuta(pedirComo('/api/admin/organizaciones', deAria)));
  const de = (id: string) => l.cuerpo.organizaciones.find((o) => o.id === id)?.welcome;
  assert.equal(de(suya.org), 'enviado');
  assert.equal(de((await empresaDe(leads[1]!))!), 'sin_empezar');
  assert.equal(de(aria.org), null);
});

test('una persona de la empresa sin la pestaña no ve el Welcome en el menú', async () => {
  const s = await leerRespuesta<{ tieneWelcome: boolean }>(await sesionRuta(pedirComo('/api/auth/sesion', await sesionDe(await persona(suya.org, 'usuario', null, [], ['mcp'])))));
  assert.equal(s.cuerpo.tieneWelcome, false);
});

test('el Brief de la cuenta de un cliente dentro de ARIA no promete un formulario; el de ARIA no cambia sus preguntas', async () => {
  const k = (await unaFila<{ id: string }>(admin, `insert into identidad.cuentas (org_id, nombre, slug) values ($1, 'Cliente de ARIA 536', $2) returning id`, [aria.org, `cliente-536-${MARCA}`]))!;
  try {
    const reglas = (cuentaId: string) => conIdentidad((db) => reglasDeLasPreguntas(db, 'brief', { orgId: aria.org, cuentaId, esDeLaPrincipal: true }));
    assert.equal(await reglas(k.id), REGLAS_SIN_FORMULARIO);
    assert.equal(await reglas(aria.cuenta), '');
  } finally {
    await admin.query(`delete from identidad.cuentas where id = $1`, [k.id]);
  }
});

test('sin el negocio en la ficha, la empresa lleva el nombre del lead; y el comprador de una empresa sigue siendo de nivel 3', async () => {
  const uno = await unLead(aria.org, aria.cuenta, null);
  const r = await leerRespuesta<Record<string, unknown>>(await activar(tokenDe(uno), { correo: `sin-correo-536-${MARCA}@ejemplo.test` }));
  assert.equal(r.cuerpo.activado, true);
  const o = await unaFila<{ nombre: string }>(admin, `select nombre from identidad.organizaciones where id = $1`, [await empresaDe(uno)]);
  assert.equal(o?.nombre, 'Compradora de ARIA 536');

  const e = await empresa('Vendedora 536');
  const dos = await unLead(e.org, e.cuenta, `nivel-3-536-${MARCA}@ejemplo.test`);
  const antes = await cuantas();
  assert.equal((await leerRespuesta<Record<string, unknown>>(await activar(tokenDelOnboarding({ orgId: e.org, cuentaId: e.cuenta, contactoId: dos })))).cuerpo.activado, true);
  assert.deepEqual(await cuantas(), { ...antes, usuarios: antes.usuarios! + 1 });
  assert.ok(await unaFila(admin, `select 1 as x from identidad.compradores where org_id = $1 and contacto_id = $2`, [e.org, dos]));
});

test('el calendario de un enlace: por su id o por su nombre corto, y sólo si es de esa subcuenta', () => {
  const cals = [{ id: 'cal1', slug: 'inicio' }, { id: 'cal2', slug: null }];
  assert.equal(calendarioDelEnlace('https://a.test/widget/booking/cal2', cals), 'cal2');
  assert.equal(calendarioDelEnlace('https://a.test/widget/bookings/inicio/?x=1', cals), 'cal1');
  // La copia de otra subcuenta lleva un sufijo: no es éste.
  assert.equal(calendarioDelEnlace('https://a.test/widget/bookings/inicio-0b707c66-528d', cals), null);
  assert.equal(calendarioDelEnlace('https://a.test/', cals), null);
});

test('al agendar, el calendario no vuelve, ni al reabrir; su empresa se lo puede devolver', async () => {
  const marcar = async (cuerpo: unknown, sesion = suya.sesion) => leerRespuesta<{ agendado: boolean }>(await agendaRuta(pedirComo('/api/welcome/agenda', sesion, { metodo: 'POST', cuerpo })));
  const welcome = async () => (await leerRespuesta<{ agenda: string | null; agendado: boolean; soloLectura: boolean }>(await abrir(pedirComo('/api/welcome', suya.sesion)))).cuerpo;
  const soltar = () => admin.query(`update negocio.onboardings set agendado_el = null, enviado_el = '2026-12-29T15:00:00Z', en_ghl = en_ghl - 'reabierto_el' where contacto_id = $1`, [lead]);
  await soltar();
  const destino = { orgId: aria.org, cuentaId: aria.cuenta, contactoId: lead };

  // Su cita, tal como la manda GoHighLevel. Con la credencial de la principal puesta sólo para esto.
  const habia = await unaFila<{ t: string | null; e: string; c: string | null }>(admin, `select crm_token_cifrado as t, crm_estado as e, crm_cuenta_id as c from identidad.organizaciones_credenciales where org_id = $1`, [aria.org]);
  const loc = await unaFila<{ crm: string | null; c: string | null }>(admin, `select crm, crm_cuenta_id as c from identidad.cuentas where id = $1`, [aria.cuenta]);
  await admin.query(`insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id) values ($1, $2, 'activa', 'loc536')
                     on conflict (org_id) do update set crm_token_cifrado = excluded.crm_token_cifrado, crm_estado = 'activa', crm_cuenta_id = 'loc536'`, [aria.org, cifrar('pit-536')]);
  await admin.query(`update identidad.cuentas set crm = 'ghl', crm_cuenta_id = 'loc536' where id = $1`, [aria.cuenta]);
  try {
    const cita = { id: 'e1', calendarId: 'calDelInicio', startTime: '2027-01-05 09:45:00', appointmentStatus: 'confirmed', deleted: false };
    const con = (...citas: object[]) =>
      agendo(destino, false, {
        calendarios: (async () => ({ tipo: 'datos', datos: [{ id: 'calDelInicio', nombre: 'Inicio', tipo: null, activo: true, slug: 'inicio-536' }] })) as never,
        citas: (async () => ({ tipo: 'datos', datos: citas.map(leerCita) })) as never,
      });
    assert.equal(await con(), false);
    assert.equal(await con({ ...cita, appointmentStatus: 'cancelled' }), false, 'contó una cancelada');
    assert.equal(await con({ ...cita, deleted: true }), false, 'contó una borrada');
    assert.equal(await con({ ...cita, calendarId: 'elDeVentas' }), false, 'contó la de otro calendario');
    assert.equal(await con({ ...cita, startTime: '2026-10-01 09:45:00' }), false, 'contó la de una compra anterior');
    assert.deepEqual([(await welcome()).agenda, (await welcome()).agendado], [CALENDARIO, false]);
    assert.equal(await con({ ...cita, appointmentStatus: 'cancelled' }, cita), true);
    assert.deepEqual([(await welcome()).agenda, (await welcome()).agendado], [null, true]);
    assert.equal(await con(), true, 'ya anotado, no se vuelve a preguntar');
  } finally {
    if (habia) await admin.query(`update identidad.organizaciones_credenciales set crm_token_cifrado = $2, crm_estado = $3, crm_cuenta_id = $4 where org_id = $1`, [aria.org, habia.t, habia.e, habia.c]);
    else await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [aria.org]);
    await admin.query(`update identidad.cuentas set crm = $2, crm_cuenta_id = $3 where id = $1`, [aria.cuenta, loc!.crm, loc!.c]);
  }

  // Lo dice el calendario (o el comprador). Quien mira no: ARIA adentro de la empresa, o la propia ARIA.
  await soltar();
  assert.equal((await marcar({ agendo: true }, await sesionDe(await persona(aria.org, 'superadministrador', null)))).estado, 404);
  assert.equal((await marcar({ agendo: 'true' })).cuerpo.agendado, false, 'sólo `true` lo marca');
  assert.equal((await marcar({ agendo: true })).cuerpo.agendado, true);
  assert.deepEqual([(await welcome()).agenda, (await welcome()).soloLectura], [null, true]);
  assert.equal((await enviar(pedirComo('/api/welcome', suya.sesion, { metodo: 'POST', cuerpo: { respuestas: respuestasValidas() } }))).status, 409, 'pudo cambiar sus respuestas');

  // Reabrir para corregir una respuesta no es volver a agendar.
  const { reabrirElOnboarding } = await import('../../lib/onboarding/enviar.ts');
  const { conOrganizacion } = await import('../../lib/datos/contexto.ts');
  const { ambitoDeUnCliente } = await import('../../lib/negocio/ambitoDelCliente.ts');
  assert.equal(await conOrganizacion(ambitoDeUnCliente(aria.org, aria.cuenta), () => reabrirElOnboarding(lead)), 'reabierto');
  assert.deepEqual([(await welcome()).agenda, (await welcome()).agendado], [null, true], 'reabrir le devolvió el calendario');
  // Se lo devuelve su empresa; el comprador no puede, ni otra empresa.
  const { POST: reabrirRuta } = await import('../../app/api/panel-mcp/onboardings/reabrir/route.ts');
  const permitir = async (sesion: string) => leerRespuesta<{ permitido?: boolean }>(await reabrirRuta(pedirComo('/api/panel-mcp/onboardings/reabrir', sesion, { metodo: 'POST', cuerpo: { contactoId: lead, agenda: true } })));
  assert.equal((await permitir(suya.sesion)).cuerpo.permitido, false, 'el comprador se lo devolvió solo');
  assert.equal((await permitir(await sesionDe(await persona(aria.org, 'superadministrador', null)))).cuerpo.permitido, true);
  assert.deepEqual([(await welcome()).agenda, (await welcome()).agendado], [CALENDARIO, false]);
  // Agendó justo cuando se lo reabrieron: la cita quedó.
  assert.equal((await marcar({ agendo: false })).cuerpo.agendado, false);
  assert.equal((await marcar({ agendo: true })).cuerpo.agendado, true);
});
