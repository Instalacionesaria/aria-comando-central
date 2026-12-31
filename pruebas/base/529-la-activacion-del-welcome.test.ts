// LA ACTIVACIÓN DEL WELCOME DE UN COMPRADOR (145, tanda G del nivel 2, G1). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-18)
//
// Decisión del usuario: el Brief pone en la ficha 1 un enlace de activación (`/welcome/activar/[token]`, el token de
// F1). La primera vez, el comprador elige su contraseña y la plataforma le crea, en UNA transacción, su cuenta de nivel
// 3 dentro de la empresa que le vendió, su usuario limitado a esa cuenta y el vínculo con el lead, y le abre la sesión.
//
//   · se activa UNA vez: crea cuenta, usuario y vínculo, y el segundo intento dice «ya activado» sin crear nada —
//     mutación: no mirar el vínculo antes (choca la unicidad y se mapea igual: se quita también el mapeo);
//   · un token alterado o vencido no entra (404 sin tocar la base) — mutación: no comparar la firma;
//   · una empresa inactiva o una cuenta pausada son «inválido» (el de ARIA abre: 536) — mutación: no llamar a `vigente()`;
//   · un correo que ya es de otra persona no crea nada, y queda anotado; los rechazos repetidos frenan (429);
//   · el freno va con un candado por lead: con el candado tomado, la activación ESPERA (cien POST en paralelo no leen
//     todos el mismo conteo) — mutación: quitar el candado;
//   · el correo que ya es usuario tiene salida: con su sesión, `PATCH /api/welcome` le suma el Welcome a su usuario
//     (cuenta de nivel 3, su cuenta y el vínculo, con auditoría, y la sesión enfocada ahí), sólo si es un cliente final
//     de la MISMA empresa y su correo es el del lead — mutaciones: no mirar la empresa; no mirar el correo;
//   · la auditoría va en la MISMA transacción: si falla, no queda nada — mutación: auditar en otra transacción. Y la
//     fila `usuario_creado` lleva a la persona en `usuario_id` (el disparador de n8n de producción la busca ahí);
//   · el usuario nace limitado a SU cuenta: la sesión sólo la ve a ella, con el rol restringido y sus pestañas;
//   · el POST verifica el origen y abre la sesión con la cookie del login; la contraseña pasa la regla de siempre;
//   · si el lead se borra, el vínculo se va con él (la cuenta y el usuario quedan).
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila, filas } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { verificar } from '../../lib/datos/hash.ts';
import { COOKIE_SESION } from '../../lib/autorizacion/cookie.ts';
import { resolverSesion } from '../../lib/autorizacion/sesion.ts';
import { tokenDelOnboarding } from '../../lib/onboarding/token.ts';
import { SECCIONES_DEL_COMPRADOR, TOPE_DE_RECHAZOS } from '../../lib/welcome/activar.ts';
import { GET as estadoRuta, POST as activarRuta } from '../../app/api/welcome/activar/[token]/route.ts';
import { GET as abrirWelcome, PATCH as vincularRuta } from '../../app/api/welcome/route.ts';
import { POST as login } from '../../app/api/auth/login/route.ts';

const SLUG = 'xi-529';
/** Otra empresa de nivel 2, para el vínculo que no se cruza de empresa. */
const SLUG_OTRA = 'xi-529-otra';
const CLAVE = 'una-clave-del-comprador-529';
const PASADO = randomUUID().slice(0, 8);

let admin: Client;
let org: string;
let cuenta: string;
const leads: Record<string, string> = {};
/** La sesión que abrió la activación del primer comprador. */
let sesionUno = '';

async function limpiar(): Promise<void> {
  for (const slug of [SLUG, SLUG_OTRA]) await limpiarUna(slug);
}

async function limpiarUna(slug: string): Promise<void> {
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
  if (!o) return;
  await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  for (const tabla of ['usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) {
    await admin.query(`delete from identidad.${tabla} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  }
  await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
  // El vínculo se va con el contacto (y con la cuenta).
  await admin.query(`delete from negocio.contactos where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

async function unLead(clave: string, email: string | null): Promise<string> {
  const l = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, $3, $4, $5) returning id`,
    [org, cuenta, `ghl529${clave}${PASADO}`, `Comprador ${clave} 529`, email],
  );
  assert.ok(l);
  leads[clave] = l.id;
  return l.id;
}

function tokenDe(contactoId: string, ahora?: Date): string {
  return tokenDelOnboarding({ orgId: org, cuentaId: cuenta, contactoId }, ahora);
}

function pedirEstado(token: string): Promise<Response> {
  return estadoRuta(new Request(`https://${DOMINIO}/api/welcome/activar/x`), { params: Promise.resolve({ token }) });
}

function pedirActivar(token: string, cuerpo: Record<string, unknown>, origen = `https://${DOMINIO}`): Promise<Response> {
  return activarRuta(
    new Request(`https://${DOMINIO}/api/welcome/activar/x`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: origen, 'user-agent': 'prueba-529' },
      body: JSON.stringify(cuerpo),
    }),
    { params: Promise.resolve({ token }) },
  );
}

async function cuerpoDe(r: Response): Promise<Record<string, unknown>> {
  return (await r.clone().json()) as Record<string, unknown>;
}

async function cuantas(): Promise<{ cuentas: number; usuarios: number; vinculos: number }> {
  const f = await unaFila<{ cuentas: string; usuarios: string; vinculos: string }>(
    admin,
    `select (select count(*) from identidad.cuentas where org_id = $1) as cuentas,
            (select count(*) from identidad.usuarios where org_id = $1) as usuarios,
            (select count(*) from identidad.compradores where org_id = $1) as vinculos`,
    [org],
  );
  return { cuentas: Number(f?.cuentas), usuarios: Number(f?.usuarios), vinculos: Number(f?.vinculos) };
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Xi 529', $1, 'America/Lima') returning id`,
    [SLUG],
  );
  assert.ok(o);
  org = o.id;
  const c = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]);
  assert.ok(c);
  cuenta = c.id;
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('la primera vez crea la cuenta de nivel 3, el usuario limitado y el vínculo, y abre la sesión; la segunda no', async () => {
  const correo = `comprador-uno-${PASADO}@ejemplo.test`;
  const lead = await unLead('uno', correo);
  const token = tokenDe(lead);

  const estado = await pedirEstado(token);
  assert.equal(estado.status, 200);
  assert.deepEqual(await cuerpoDe(estado), { estado: 'nuevo', nombre: 'Comprador uno 529', correo, empresa: 'Xi 529' });

  // Sin el origen de la aplicación, no se activa (crea una sesión, como el login).
  assert.equal((await pedirActivar(token, { contrasena: CLAVE, repetida: CLAVE }, 'https://otro.test')).status, 403);
  // La contraseña con la regla del cambio de contraseña: corta, o las dos copias distintas, no.
  const corta = await cuerpoDe(await pedirActivar(token, { contrasena: 'corta', repetida: 'corta' }));
  assert.equal(corta.estado, 'contrasena_invalida');
  const distintas = await cuerpoDe(await pedirActivar(token, { contrasena: CLAVE, repetida: `${CLAVE}x` }));
  assert.equal(distintas.estado, 'contrasena_invalida');

  const antes = await cuantas();
  // El correo que llegue del navegador NO cuenta si el lead ya tiene uno: nace con el del lead.
  const r = await pedirActivar(token, { correo: 'otro-529@ejemplo.test', contrasena: CLAVE, repetida: CLAVE });
  assert.equal(r.status, 200, await r.clone().text());
  const cuerpo = await cuerpoDe(r);
  assert.equal(cuerpo.activado, true);
  assert.equal(cuerpo.destino, '/welcome');
  const despues = await cuantas();
  assert.deepEqual(despues, { cuentas: antes.cuentas + 1, usuarios: antes.usuarios + 1, vinculos: antes.vinculos + 1 });

  // La cookie del login, con su token: la sesión es de la persona nueva y sólo ve SU cuenta.
  const cookie = r.headers.get('set-cookie') ?? '';
  assert.ok(cookie.startsWith(`${COOKIE_SESION}=`), cookie);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /Secure/i);
  const tokenDeSesion = cookie.slice(COOKIE_SESION.length + 1).split(';')[0]!;
  sesionUno = tokenDeSesion;
  const sesion = await resolverSesion(tokenDeSesion);
  assert.ok(sesion, 'la sesión no abrió');
  assert.equal(sesion.estado, 'activa');
  assert.equal(sesion.orgEfectiva, org);
  assert.equal(sesion.cuentas.limitado, true);

  const vinculo = await unaFila<{ cuenta_id: string; cuenta_vendedora_id: string; contacto_id: string }>(
    admin,
    `select cuenta_id, cuenta_vendedora_id, contacto_id from identidad.compradores where org_id = $1 and contacto_id = $2`,
    [org, lead],
  );
  assert.ok(vinculo);
  assert.equal(vinculo.cuenta_vendedora_id, cuenta);
  assert.notEqual(vinculo.cuenta_id, cuenta, 'el comprador quedó en la cuenta del vendedor');
  assert.deepEqual(sesion.cuentas.visibles.map((c) => c.id), [vinculo.cuenta_id], 'el comprador ve más que su cuenta');

  const u = await unaFila<{ id: string; email: string; password_hash: string; limitado_a_cuentas: boolean; debe_cambiar_password: boolean }>(
    admin,
    `select id, email, password_hash, limitado_a_cuentas, debe_cambiar_password from identidad.usuarios where org_id = $1 and lower(email) = lower($2)`,
    [org, correo],
  );
  assert.ok(u);
  assert.equal(u.email, correo);
  assert.equal(u.limitado_a_cuentas, true);
  assert.equal(u.debe_cambiar_password, false, 'la contraseña la eligió la persona: no es temporal');
  assert.ok(verificar(CLAVE, u.password_hash), 'la contraseña no quedó con el hash de la plataforma');
  assert.ok(!u.password_hash.includes(CLAVE));
  const roles = await filas<{ clave: string }>(admin, `select r.clave from identidad.usuarios_roles ur join identidad.roles r on r.id = ur.rol_id where ur.usuario_id = $1`, [u.id]);
  assert.deepEqual(roles.map((x) => x.clave), ['usuario']);
  const secciones = await filas<{ seccion: string }>(admin, `select seccion from identidad.usuarios_secciones where usuario_id = $1 order by 1`, [u.id]);
  assert.deepEqual(secciones.map((x) => x.seccion), [...SECCIONES_DEL_COMPRADOR].sort());
  const suyas = await filas<{ cuenta_id: string }>(admin, `select cuenta_id from identidad.usuarios_cuentas where usuario_id = $1`, [u.id]);
  assert.deepEqual(suyas.map((x) => x.cuenta_id), [vinculo.cuenta_id]);

  // La auditoría: `usuario_creado` con la persona en `usuario_id` (lo que busca el disparador de n8n de producción para
  // no promoverla a administradora), `cuenta_creada` de su cuenta, y el `login` de la sesión.
  const auditoria = await filas<{ accion: string; usuario_id: string; objetivo: string | null }>(
    admin,
    `select accion, usuario_id, detalle->>'objetivo' as objetivo from identidad.auditoria_accesos where usuario_id = $1 order by id`,
    [u.id],
  );
  assert.deepEqual(
    auditoria.map((a) => [a.accion, a.objetivo]),
    [['cuenta_creada', vinculo.cuenta_id], ['usuario_creado', u.id], ['login', null]],
  );

  // Puede entrar después con su correo y su contraseña.
  const entrada = await login(
    new Request(`https://${DOMINIO}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: `https://${DOMINIO}` },
      body: JSON.stringify({ email: correo, password: CLAVE }),
    }),
  );
  assert.equal(entrada.status, 200, await entrada.clone().text());

  // La segunda vez: «ya activado», sin crear nada (el GET y el POST).
  assert.deepEqual(await cuerpoDe(await pedirEstado(token)), { estado: 'ya_activado', destino: '/welcome' });
  const otra = await cuerpoDe(await pedirActivar(token, { contrasena: CLAVE, repetida: CLAVE }));
  assert.equal(otra.estado, 'ya_activado');
  assert.deepEqual(await cuantas(), despues);
});

test('un lead sin correo lo escribe; un correo que ya es de otra persona no crea nada y queda anotado', async () => {
  const lead = await unLead('dos', null);
  const token = tokenDe(lead);
  const estado = await cuerpoDe(await pedirEstado(token));
  assert.equal(estado.correo, null);

  assert.equal((await cuerpoDe(await pedirActivar(token, { contrasena: CLAVE, repetida: CLAVE }))).estado, 'correo_invalido');
  assert.equal((await cuerpoDe(await pedirActivar(token, { correo: 'no-es-un-correo', contrasena: CLAVE, repetida: CLAVE }))).estado, 'correo_invalido');

  // El correo del comprador de la prueba anterior, con otras mayúsculas: la misma expresión que el índice único.
  const antes = await cuantas();
  const ajeno = `COMPRADOR-UNO-${PASADO}@ejemplo.test`;
  const r = await cuerpoDe(await pedirActivar(token, { correo: ajeno, contrasena: CLAVE, repetida: CLAVE }));
  assert.equal(r.estado, 'ya_tiene_usuario');
  assert.deepEqual(await cuantas(), antes, 'un correo ya usado creó algo');
  const anotada = await unaFila<{ n: string }>(
    admin,
    `select count(*) as n from identidad.auditoria_accesos where accion = 'activacion_rechazada' and detalle->>'contacto' = $1`,
    [lead],
  );
  assert.equal(Number(anotada?.n), 1);

  // Con un correo libre, sí.
  const libre = `comprador-dos-${PASADO}@ejemplo.test`;
  const ok = await cuerpoDe(await pedirActivar(token, { correo: `  ${libre} `, contrasena: CLAVE, repetida: CLAVE }));
  assert.equal(ok.activado, true, JSON.stringify(ok));
  const u = await unaFila<{ email: string; nombre: string }>(admin, `select email, nombre from identidad.usuarios where email = $1`, [libre]);
  assert.equal(u?.nombre, 'Comprador dos 529');
});

test('el tema que eligió en la bienvenida nace con su usuario; sin elegir, o con un valor raro, queda el de siempre', async () => {
  const temaDe = async (clave: string, extra: Record<string, unknown>): Promise<string | undefined> => {
    const correo = `tema-${clave}-${PASADO}@ejemplo.test`;
    const r = await pedirActivar(tokenDe(await unLead(`tema${clave}`, correo)), { contrasena: CLAVE, repetida: CLAVE, ...extra });
    assert.equal((await cuerpoDe(r)).activado, true, await r.clone().text());
    return (await unaFila<{ tema: string }>(admin, `select tema from identidad.usuarios where org_id = $1 and email = $2`, [org, correo]))?.tema;
  };
  assert.equal(await temaDe('claro', { tema: 'claro' }), 'claro');
  assert.equal(await temaDe('nada', {}), 'oscuro');
  assert.equal(await temaDe('raro', { tema: "claro'; --" }), 'oscuro');
});

test('los rechazos repetidos de un mismo lead frenan el siguiente intento (429), sin crear nada', async () => {
  const lead = await unLead('tres', null);
  const token = tokenDe(lead);
  for (let i = 0; i < TOPE_DE_RECHAZOS; i += 1) {
    await admin.query(
      `insert into identidad.auditoria_accesos (accion, org_id, detalle) values ('activacion_rechazada', $1, $2)`,
      [org, JSON.stringify({ email: 'x@ejemplo.test', contacto: lead })],
    );
  }
  const antes = await cuantas();
  const r = await pedirActivar(token, { correo: `comprador-tres-${PASADO}@ejemplo.test`, contrasena: CLAVE, repetida: CLAVE });
  assert.equal(r.status, 429);
  assert.deepEqual(await cuantas(), antes);
});

test('un token alterado o vencido no entra, y una empresa inactiva o una cuenta pausada tampoco', async () => {
  const lead = await unLead('cuatro', `comprador-cuatro-${PASADO}@ejemplo.test`);
  const token = tokenDe(lead);
  const antes = await cuantas();
  const cuerpo = { contrasena: CLAVE, repetida: CLAVE };

  const partes = token.split('.');
  const alterado = `${partes.slice(0, 4).join('.')}.AAAAAAAAAAAAAAAAAAAAAAAA`;
  const otroLead = tokenDe(randomUUID()).split('.');
  const conOtroContacto = [partes[0], partes[1], otroLead[2], partes[3], partes[4]].join('.');
  const vencido = tokenDe(lead, new Date(Date.now() - 130 * 86_400_000));
  for (const malo of [alterado, conOtroContacto, vencido, 'basura', `${token}x`]) {
    assert.equal((await pedirEstado(malo)).status, 404, `el estado abrió con ${malo}`);
    assert.equal((await pedirActivar(malo, cuerpo)).status, 404, `se activó con ${malo}`);
  }

  await admin.query(`update identidad.organizaciones set activa = false where id = $1`, [org]);
  try {
    assert.equal((await pedirEstado(token)).status, 404, 'una empresa inactiva abrió la activación');
    assert.equal((await pedirActivar(token, cuerpo)).status, 404);
  } finally {
    await admin.query(`update identidad.organizaciones set activa = true where id = $1`, [org]);
  }

  // Una cuenta pausada (no la por omisión, que la base no deja pausar): un lead suyo no se activa.
  const pausada = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug, estado) values ($1, 'Pausada 529', 'pausada-529', 'pausada') returning id`,
    [org],
  );
  assert.ok(pausada);
  const tokenPausada = tokenDelOnboarding({ orgId: org, cuentaId: pausada.id, contactoId: lead });
  assert.equal((await pedirEstado(tokenPausada)).status, 404);
  assert.equal((await pedirActivar(tokenPausada, cuerpo)).status, 404);

  // El de ARIA abre sólo para un lead que existe (536): con uno inventado es inválido.
  const principal = await unaFila<{ org: string; cuenta: string }>(
    admin,
    `select o.id as org, c.id as cuenta from identidad.organizaciones o join identidad.cuentas c on c.org_id = o.id and c.es_por_omision where o.es_principal`,
  );
  assert.ok(principal, 'la base local no tiene organización principal');
  const tokenPrincipal = tokenDelOnboarding({ orgId: principal.org, cuentaId: principal.cuenta, contactoId: randomUUID() });
  assert.equal((await pedirEstado(tokenPrincipal)).status, 404);
  assert.equal((await pedirActivar(tokenPrincipal, cuerpo)).status, 404);

  assert.deepEqual(await cuantas(), { ...antes, cuentas: antes.cuentas + 1 }, 'algo se creó (fuera de la cuenta pausada de la prueba)');
  await admin.query(`delete from identidad.cuentas where id = $1`, [pausada.id]);
});

test('si la auditoría falla, no queda nada: ni la cuenta, ni el usuario, ni el vínculo', async () => {
  const lead = await unLead('cinco', `comprador-cinco-${PASADO}@ejemplo.test`);
  const token = tokenDe(lead);
  const antes = await cuantas();
  // Un disparador que rechaza la fila `usuario_creado` de ESTE lead: la última escritura antes de la sesión.
  await admin.query(`
    create or replace function identidad.prueba_529_rechazar() returns trigger language plpgsql as $$
    begin
      if new.accion = 'usuario_creado' and new.detalle->>'contacto' = '${lead}' then
        raise exception 'prueba 529: la auditoría falla';
      end if;
      return new;
    end $$`);
  await admin.query(
    `create trigger prueba_529_rechazar before insert on identidad.auditoria_accesos for each row execute function identidad.prueba_529_rechazar()`,
  );
  try {
    await assert.rejects(pedirActivar(token, { contrasena: CLAVE, repetida: CLAVE }), /la auditoría falla/);
  } finally {
    await admin.query(`drop trigger if exists prueba_529_rechazar on identidad.auditoria_accesos`);
    await admin.query(`drop function if exists identidad.prueba_529_rechazar()`);
  }
  assert.deepEqual(await cuantas(), antes, 'la activación dejó algo a medias sin su auditoría');
  const sesiones = await unaFila<{ n: string }>(
    admin,
    `select count(*) as n from identidad.usuarios where lower(email) = lower($1)`,
    [`comprador-cinco-${PASADO}@ejemplo.test`],
  );
  assert.equal(Number(sesiones?.n), 0);

  // Sin el disparador, la misma activación sale entera.
  const r = await cuerpoDe(await pedirActivar(token, { contrasena: CLAVE, repetida: CLAVE }));
  assert.equal(r.activado, true);
});

test('si el lead se borra, el vínculo se va con él; la cuenta y el usuario del comprador quedan', async () => {
  const lead = leads['cinco']!;
  const v = await unaFila<{ cuenta_id: string }>(admin, `select cuenta_id from identidad.compradores where contacto_id = $1`, [lead]);
  assert.ok(v);
  await admin.query(`delete from negocio.contactos where id = $1`, [lead]);
  assert.equal(await unaFila(admin, `select 1 from identidad.compradores where contacto_id = $1`, [lead]), undefined);
  assert.ok(await unaFila(admin, `select 1 from identidad.cuentas where id = $1`, [v.cuenta_id]), 'la cuenta del comprador se fue con el lead');
  // Y el enlace de ese lead ya no abre.
  assert.equal((await pedirEstado(tokenDe(lead))).status, 404);
});

/** Espera a que una petición esté esperando el candado del lead (`pg_advisory_xact_lock`), o falla. */
async function esperarElCandado(): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    const f = await unaFila<{ n: number }>(
      admin,
      `select count(*)::int as n from pg_stat_activity
        where wait_event_type = 'Lock' and wait_event = 'advisory' and query like '%pg_advisory_xact_lock%'`,
    );
    if ((f?.n ?? 0) > 0) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail('la activación no esperó el candado del lead: el freno se puede saltear con peticiones en paralelo');
}

test('el freno va con un candado por lead: con el candado tomado, la activación espera', async () => {
  const lead = await unLead('seis', null);
  const token = tokenDe(lead);
  const candado = await conectar('admin');
  await candado.query(`select pg_advisory_lock(hashtext($1))`, [`activacion:${lead}`]);
  let termino = false;
  const pendiente = pedirActivar(token, { correo: `COMPRADOR-UNO-${PASADO}@ejemplo.test`, contrasena: CLAVE, repetida: CLAVE }).then((r) => {
    termino = true;
    return r;
  });
  try {
    await esperarElCandado();
    assert.equal(termino, false, 'la activación no esperó el candado');
  } finally {
    await candado.query(`select pg_advisory_unlock(hashtext($1))`, [`activacion:${lead}`]);
  }
  assert.equal((await cuerpoDe(await pendiente)).estado, 'ya_tiene_usuario');
});

test('el correo que ya es usuario: con su sesión, el Welcome se suma a su usuario, una vez y con auditoría', async () => {
  assert.ok(sesionUno, 'falta la sesión del primer comprador');
  const correo = `comprador-uno-${PASADO}@ejemplo.test`;
  // Le compró otra vez a la misma empresa, con otro contacto y el mismo correo.
  const lead = await unLead('siete', correo.toUpperCase());
  const token = tokenDe(lead);
  assert.equal((await cuerpoDe(await pedirActivar(token, { contrasena: CLAVE, repetida: CLAVE }))).estado, 'ya_tiene_usuario');

  const u = await unaFila<{ id: string }>(admin, `select id from identidad.usuarios where email = $1`, [correo]);
  assert.ok(u);
  const antes = await cuantas();
  // Un token cambiado no abre nada.
  const alterado = `${token.split('.').slice(0, 4).join('.')}.AAAAAAAAAAAAAAAAAAAAAAAA`;
  assert.equal((await vincularRuta(pedirComo('/api/welcome', sesionUno, { metodo: 'PATCH', cuerpo: { token: alterado } }))).status, 404);

  const r = await leerRespuesta(await vincularRuta(pedirComo('/api/welcome', sesionUno, { metodo: 'PATCH', cuerpo: { token } })));
  assert.deepEqual(r, { estado: 200, cuerpo: { vinculado: true, destino: '/welcome' } });
  assert.deepEqual(await cuantas(), { cuentas: antes.cuentas + 1, usuarios: antes.usuarios, vinculos: antes.vinculos + 1 });
  const v = await unaFila<{ cuenta_id: string; cuenta_vendedora_id: string }>(
    admin,
    `select cuenta_id, cuenta_vendedora_id from identidad.compradores where contacto_id = $1`,
    [lead],
  );
  assert.ok(v);
  assert.equal(v.cuenta_vendedora_id, cuenta);
  assert.ok(await unaFila(admin, `select 1 from identidad.usuarios_cuentas where usuario_id = $1 and cuenta_id = $2`, [u.id, v.cuenta_id]));
  const auditoria = await filas<{ accion: string; objetivo: string }>(
    admin,
    `select accion, detalle->>'objetivo' as objetivo from identidad.auditoria_accesos
      where usuario_id = $1 and accion in ('cuenta_creada', 'cuentas_asignadas') and detalle->>'contacto' = $2 order by id`,
    [u.id, lead],
  );
  assert.deepEqual(auditoria.map((a) => [a.accion, a.objetivo]), [['cuenta_creada', v.cuenta_id], ['cuentas_asignadas', u.id]]);
  // La sesión quedó en el Welcome nuevo.
  const abierto = await leerRespuesta<Record<string, unknown>>(await abrirWelcome(pedirComo('/api/welcome', sesionUno)));
  assert.equal(abierto.cuerpo.nombreDelLead, 'Comprador siete 529');
  // Y en una sesión nueva (sin cuenta enfocada) también: la última compra es la que está por responder.
  const otraSesion = await sesionDe(u.id);
  assert.equal((await leerRespuesta<Record<string, unknown>>(await abrirWelcome(pedirComo('/api/welcome', otraSesion)))).cuerpo.nombreDelLead, 'Comprador siete 529');

  // Una segunda vez: ya activado, sin crear nada.
  const otra = await leerRespuesta(await vincularRuta(pedirComo('/api/welcome', sesionUno, { metodo: 'PATCH', cuerpo: { token } })));
  assert.deepEqual(otra.cuerpo, { vinculado: false, estado: 'ya_activado' });
  assert.deepEqual(await cuantas(), { cuentas: antes.cuentas + 1, usuarios: antes.usuarios, vinculos: antes.vinculos + 1 });
});

test('no se suma si el correo no es el del lead, ni a la administración, ni desde otra empresa', async () => {
  const antes = await cuantas();
  const pedirVincular = async (sesion: string, token: string) =>
    leerRespuesta(await vincularRuta(pedirComo('/api/welcome', sesion, { metodo: 'PATCH', cuerpo: { token } })));

  // Otro correo: el lead es de otra persona.
  const ajeno = await unLead('ocho', `otra-persona-${PASADO}@ejemplo.test`);
  assert.deepEqual((await pedirVincular(sesionUno, tokenDe(ajeno))).cuerpo, { vinculado: false, estado: 'otro_correo' });

  // Alguien de la empresa que NO es cliente final (ve todas las cuentas), aunque tenga la pestaña del Welcome: no es un
  // comprador. El lead no tiene correo, así que el correo no lo frena: lo frena no ser cliente final.
  const delEquipo = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, 'Equipo 529', false) returning id`,
    [org],
  );
  assert.ok(delEquipo);
  await admin.query(
    `insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = 'usuario' and org_id is null`,
    [delEquipo.id],
  );
  await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, 'welcome')`, [delEquipo.id]);
  const sinCorreo = await unLead('nueve', null);
  assert.deepEqual((await pedirVincular(await sesionDe(delEquipo.id), tokenDe(sinCorreo))).cuerpo, { vinculado: false, estado: 'no_permitido' });

  // Otra empresa con un lead del MISMO correo que el comprador: su enlace no se suma a un usuario de Xi.
  const otra = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Xi 529 otra', $1, 'America/Lima') returning id`,
    [SLUG_OTRA],
  );
  assert.ok(otra);
  const cuentaOtra = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [otra.id]);
  assert.ok(cuentaOtra);
  const deOtra = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, $3, 'Comprador otra 529', $4) returning id`,
    [otra.id, cuentaOtra.id, `ghl529otra${PASADO}`, `comprador-uno-${PASADO}@ejemplo.test`],
  );
  assert.ok(deOtra);
  const tokenOtra = tokenDelOnboarding({ orgId: otra.id, cuentaId: cuentaOtra.id, contactoId: deOtra.id });
  assert.deepEqual((await pedirVincular(sesionUno, tokenOtra)).cuerpo, { vinculado: false, estado: 'no_permitido' });
  assert.equal(await unaFila(admin, `select 1 from identidad.compradores where org_id = $1`, [otra.id]), undefined);

  // Lo único nuevo en Xi es la persona del equipo que creó esta prueba.
  assert.deepEqual(await cuantas(), { ...antes, usuarios: antes.usuarios + 1 }, 'una vinculación rechazada creó algo');
});
