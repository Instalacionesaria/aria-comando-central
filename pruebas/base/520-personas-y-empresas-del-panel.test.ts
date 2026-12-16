// PERSONAS Y EMPRESAS EN EL PANEL DE ARIA MCP, POR SUS RUTAS. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (tanda B, 2026-12-15)
//
// Desde la tanda B la administración de una empresa (nivel 2) administra a su gente desde /mcp, sin pedírselo a
// ARIA. La pantalla ofrece cada control según una bandera de `/api/auth/sesion`; esta prueba comprueba, con la sesión
// de verdad de una administradora de nivel 2, que cada bandera dice lo mismo que la ruta que el control llama:
//
//   · las banderas: puede ver, crear, editar y desactivar personas, y crear cuentas; NO puede crear ni editar empresas
//     — mutación: una bandera con otra capacidad;
//   · la lista trae a la gente de SU empresa y de ninguna otra — mutación: listar todas las empresas;
//   · crea un cliente final con sus cuentas y recibe la temporal; NO puede crear a otra administradora (403, y por
//     eso la pantalla le esconde ese tipo) — mutación: abrir la delegación;
//   · restablece la contraseña (temporal nueva), cambia las cuentas del cliente final, lo desactiva y lo reactiva;
//   · no se desactiva a sí misma — mutación: quitar `sobre_si_mismo`;
//   · crea una cuenta en su empresa; no crea empresas (403).
//   · el cliente final no tiene ninguna de esas banderas;
//   · restablecer la contraseña cierra sus sesiones — mutación: no borrarlas.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { hashear } from '../../lib/datos/hash.ts';
import { GET as sesionGET } from '../../app/api/auth/sesion/route.ts';
import { GET as listarUsuarios } from '../../app/api/usuarios/route.ts';
import { POST as crearUsuario } from '../../app/api/admin/usuarios/route.ts';
import { POST as restablecer } from '../../app/api/admin/usuarios/[id]/restablecer-password/route.ts';
import { POST as desactivar } from '../../app/api/admin/usuarios/[id]/desactivar/route.ts';
import { POST as activar } from '../../app/api/admin/usuarios/[id]/activar/route.ts';
import { PUT as ponerCuentas } from '../../app/api/admin/usuarios/[id]/cuentas/route.ts';
import { POST as crearCuenta } from '../../app/api/admin/cuentas/route.ts';
import { POST as crearEmpresa } from '../../app/api/admin/organizaciones/route.ts';

const SLUG = 'delta-520';
const SLUG_OTRA = 'epsilon-520';

let admin: Client;
let org: string;
let otra: string;
let cuentaA: string;
let cuentaB: string;
let administradora: string;
let tokenAdmin: string;
let clienteFinal: string;

const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

async function limpiar(): Promise<void> {
  for (const slug of [SLUG, SLUG_OTRA]) {
    const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
    if (!o) continue;
    await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    // Lo que apunta a las personas primero: `asignado_por` y `concedida_por` son de la administradora que dio de alta
    // al cliente final.
    for (const tabla of ['usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) {
      await admin.query(`delete from identidad.${tabla} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    }
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}

async function empresa(nombre: string, slug: string): Promise<string> {
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $2, 'America/Lima') returning id`,
    [nombre, slug],
  );
  assert.ok(o);
  return o.id;
}

async function persona(orgId: string, nombre: string, email: string, rol: string): Promise<string> {
  const u = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, email, password_hash) values ($1, $2, $3, $4) returning id`,
    [orgId, nombre, email, hashear('una-clave-de-prueba-520')],
  );
  assert.ok(u);
  await admin.query(
    `insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`,
    [u.id, rol],
  );
  return u.id;
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  org = await empresa('Delta 520', SLUG);
  otra = await empresa('Epsilon 520', SLUG_OTRA);
  const a = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]);
  const b = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug, zona_horaria) values ($1, 'B 520', 'b-520', 'America/Lima') returning id`,
    [org],
  );
  assert.ok(a && b);
  cuentaA = a.id;
  cuentaB = b.id;
  administradora = await persona(org, 'Administradora 520', 'admin-520@delta.ejemplo', 'administrador');
  await persona(org, 'Colega 520', 'colega-520@delta.ejemplo', 'administrador');
  await persona(otra, 'De otra 520', 'otra-520@epsilon.ejemplo', 'administrador');
  tokenAdmin = await sesionDe(administradora);
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

type Banderas = Record<string, boolean>;

test('las banderas de la administración de la empresa dicen lo que sus rutas dejan hacer', async () => {
  const r = await leerRespuesta<Banderas>(await sesionGET(pedirComo('/api/auth/sesion', tokenAdmin)));
  assert.equal(r.estado, 200);
  assert.deepEqual(
    {
      puedeVerPersonas: r.cuerpo.puedeVerPersonas,
      puedeCrearPersonas: r.cuerpo.puedeCrearPersonas,
      puedeEditarPersonas: r.cuerpo.puedeEditarPersonas,
      puedeDesactivarPersonas: r.cuerpo.puedeDesactivarPersonas,
      puedeCrearClientes: r.cuerpo.puedeCrearClientes,
      puedeCrearEmpresas: r.cuerpo.puedeCrearEmpresas,
      puedeEditarEmpresas: r.cuerpo.puedeEditarEmpresas,
      puedeCambiarDeEmpresa: r.cuerpo.puedeCambiarDeEmpresa,
    },
    {
      puedeVerPersonas: true,
      puedeCrearPersonas: true,
      puedeEditarPersonas: true,
      puedeDesactivarPersonas: true,
      puedeCrearClientes: true,
      puedeCrearEmpresas: false,
      puedeEditarEmpresas: false,
      puedeCambiarDeEmpresa: false,
    },
  );
});

test('la lista trae a la gente de su empresa y de ninguna otra', async () => {
  const r = await leerRespuesta<{ usuarios: { email: string; organizacion: { id: string } }[] }>(
    await listarUsuarios(pedirComo('/api/usuarios', tokenAdmin)),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.ok(r.cuerpo.usuarios.every((u) => u.organizacion.id === org), 'vio personas de otra empresa');
  assert.ok(r.cuerpo.usuarios.some((u) => u.email === 'colega-520@delta.ejemplo'));
  assert.ok(!r.cuerpo.usuarios.some((u) => u.email === 'otra-520@epsilon.ejemplo'));
});

test('crea un cliente final con sus cuentas, pero no a otra administradora', async () => {
  const cliente = await leerRespuesta<{ id: string; temporal: string }>(
    await crearUsuario(
      pedirComo('/api/admin/usuarios', tokenAdmin, {
        metodo: 'POST',
        cuerpo: { nombre: 'Cliente 520', email: 'cliente-520@delta.ejemplo', orgId: org, rol: 'usuario', cuentas: [cuentaB], secciones: ['mcp'] },
      }),
    ),
  );
  assert.equal(cliente.estado, 201, JSON.stringify(cliente.cuerpo));
  assert.ok(cliente.cuerpo.temporal, 'no devolvió la contraseña temporal');
  const fila = await unaFila<{ id: string; limitado_a_cuentas: boolean }>(
    admin,
    `select id, limitado_a_cuentas from identidad.usuarios where email = 'cliente-520@delta.ejemplo'`,
  );
  assert.ok(fila?.limitado_a_cuentas, 'el cliente final no quedó limitado a sus cuentas');
  clienteFinal = fila.id;

  const otraAdmin = await crearUsuario(
    pedirComo('/api/admin/usuarios', tokenAdmin, {
      metodo: 'POST',
      cuerpo: { nombre: 'Otra admin 520', email: 'otra-admin-520@delta.ejemplo', orgId: org, rol: 'administrador' },
    }),
  );
  assert.equal(otraAdmin.status, 403, 'la administración de la empresa pudo crear otra administradora: la pantalla le esconde ese tipo por esto');
});

test('restablece la contraseña, cambia las cuentas, desactiva y reactiva al cliente final', async () => {
  await sesionDe(clienteFinal); // una sesión abierta, para ver que restablecer la cierra
  const r = await leerRespuesta<{ temporal: string }>(
    await restablecer(pedirComo(`/api/admin/usuarios/${clienteFinal}/restablecer-password`, tokenAdmin, { metodo: 'POST' }), ctx(clienteFinal)),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.ok(r.cuerpo.temporal);
  const vivas = await unaFila<{ n: string }>(admin, `select count(*)::text n from identidad.sesiones where usuario_id = $1`, [clienteFinal]);
  assert.equal(vivas?.n, '0', 'restablecer la contraseña no cerró sus sesiones');

  const c = await ponerCuentas(
    pedirComo(`/api/admin/usuarios/${clienteFinal}/cuentas`, tokenAdmin, { metodo: 'PUT', cuerpo: { cuentas: [cuentaA, cuentaB] } }),
    ctx(clienteFinal),
  );
  assert.equal(c.status, 200, await c.clone().text());
  const n = await unaFila<{ n: string }>(admin, `select count(*)::text n from identidad.usuarios_cuentas where usuario_id = $1`, [clienteFinal]);
  assert.equal(n?.n, '2');

  const d = await desactivar(pedirComo(`/api/admin/usuarios/${clienteFinal}/desactivar`, tokenAdmin, { metodo: 'POST' }), ctx(clienteFinal));
  assert.equal(d.status, 200, await d.clone().text());
  assert.equal((await unaFila<{ activo: boolean }>(admin, `select activo from identidad.usuarios where id = $1`, [clienteFinal]))?.activo, false);

  const a = await activar(pedirComo(`/api/admin/usuarios/${clienteFinal}/activar`, tokenAdmin, { metodo: 'POST' }), ctx(clienteFinal));
  assert.equal(a.status, 200, await a.clone().text());
  assert.equal((await unaFila<{ activo: boolean }>(admin, `select activo from identidad.usuarios where id = $1`, [clienteFinal]))?.activo, true);
});

test('no se desactiva a sí misma', async () => {
  const r = await leerRespuesta<{ codigo: string }>(
    await desactivar(pedirComo(`/api/admin/usuarios/${administradora}/desactivar`, tokenAdmin, { metodo: 'POST' }), ctx(administradora)),
  );
  assert.equal(r.cuerpo.codigo, 'sobre_si_mismo');
});

test('crea una cuenta en su empresa, y no crea empresas', async () => {
  const r = await leerRespuesta<{ id: string }>(
    await crearCuenta(pedirComo('/api/admin/cuentas', tokenAdmin, { metodo: 'POST', cuerpo: { nombre: 'C 520', zonaHoraria: 'America/Lima' } })),
  );
  assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
  const cuenta = await unaFila<{ org_id: string }>(admin, `select org_id from identidad.cuentas where id = $1`, [r.cuerpo.id]);
  assert.equal(cuenta?.org_id, org, 'la cuenta quedó en otra empresa');

  const e = await crearEmpresa(
    pedirComo('/api/admin/organizaciones', tokenAdmin, { metodo: 'POST', cuerpo: { nombre: 'Intrusa 520', slug: 'intrusa-520', zonaHoraria: 'America/Lima' } }),
  );
  assert.equal(e.status, 403, 'la administración de la empresa pudo crear una empresa');
});

test('el cliente final no tiene ninguna bandera de administración', async () => {
  // Restablecer su contraseña le cerró las sesiones y le pidió cambiarla: se lee como si ya la hubiera cambiado.
  await admin.query(`update identidad.usuarios set debe_cambiar_password = false where id = $1`, [clienteFinal]);
  const tokenCliente = await sesionDe(clienteFinal);
  const r = await leerRespuesta<Banderas>(await sesionGET(pedirComo('/api/auth/sesion', tokenCliente)));
  assert.equal(r.estado, 200);
  for (const k of ['puedeVerPersonas', 'puedeCrearPersonas', 'puedeEditarPersonas', 'puedeDesactivarPersonas', 'puedeCrearEmpresas', 'puedeEditarEmpresas']) {
    assert.equal(r.cuerpo[k], false, `${k}: ${JSON.stringify(r.cuerpo).slice(0, 300)}`);
  }
});
