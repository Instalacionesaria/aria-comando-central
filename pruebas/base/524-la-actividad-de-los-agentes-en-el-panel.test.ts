// LA ACTIVIDAD DE LOS AGENTES EN EL PANEL (tanda E del nivel 2). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-16)
//
// Decisión del usuario: las corridas y las fichas las ven ARIA y la administración de la empresa, no el cliente final;
// la lista «¿está todo listo?» revisa los campos y el cuadrante, y el token y el MCP.
//
//   · la empresa ve las corridas de sus cuentas, con el motivo de la que falló — mutación: sin el ámbito;
//   · la ficha de una corrida es su HTML, y la de otra empresa no existe (404) — mutación: buscar sin el ámbito;
//   · una persona limitada a la cuenta DE LA EMPRESA recibe 403 en las tres rutas — mutación: quitar la barrera. El
//     cliente final, en su propia cuenta, sí las ve desde el 2026-12-23 (535);
//   · «¿está todo listo?» dice qué falta: sin campos, sin cuadrante, sin token y sin MCP, cada uno en falta.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { GET as corridas } from '../../app/api/panel-mcp/corridas/route.ts';
import { GET as ficha } from '../../app/api/panel-mcp/corridas/[id]/ficha/route.ts';
import { POST as requisitos } from '../../app/api/panel-mcp/requisitos/route.ts';

const SLUGS = ['kappa-524', 'lambda-524'];
let admin: Client;
let org: string;
let cuenta: string;
let otraOrg: string;
let tokenEmpresa: string;
let tokenCliente: string;
let deLaEmpresa: string;
let fallida: string;
let deOtraEmpresa: string;

const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

async function limpiar(): Promise<void> {
  for (const slug of SLUGS) {
    const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [slug]);
    if (!o) continue;
    await admin.query(`delete from negocio.corridas_de_agente where org_id = $1`, [o.id]);
    await admin.query(`delete from negocio.contactos where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    for (const tabla of ['usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) {
      await admin.query(`delete from identidad.${tabla} where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
    }
    await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
    await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
  }
}

async function empresa(slug: string): Promise<{ org: string; cuenta: string }> {
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`,
    [slug],
  );
  assert.ok(o);
  const c = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [o.id]);
  assert.ok(c);
  return { org: o.id, cuenta: c.id };
}

async function persona(orgId: string, rol: string, cuentas: string[]): Promise<string> {
  const u = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, $2, $3) returning id`,
    [orgId, `Persona 524 ${rol}`, cuentas.length > 0],
  );
  assert.ok(u);
  await admin.query(
    `insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`,
    [u.id, rol],
  );
  if (cuentas.length > 0) await admin.query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, 'mcp')`, [u.id]);
  for (const c of cuentas) {
    await admin.query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [orgId, u.id, c]);
  }
  return u.id;
}

async function unaCorrida(orgId: string, cuentaId: string, agente: string, estado: string, html: string | null, error: string | null): Promise<string> {
  const lead = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre) values ($1, $2, $3, 'Lead 524') returning id`,
    [orgId, cuentaId, `ghl524${randomUUID().replace(/-/g, '').slice(0, 12)}`],
  );
  assert.ok(lead);
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.corridas_de_agente (org_id, cuenta_id, agente, sujeto_clave, clave_de_idempotencia, entrada_huella, contacto_id, estado,
                                            terminada_el, salida, ultimo_error)
     values ($1, $2, $3, 'lead', $4, 'h', $5, $6, case when $6 = 'abierta' then null else now() end,
             case when $7::text is null then null else jsonb_build_object('html', $7::text) end, $8)
     returning id`,
    [orgId, cuentaId, agente, `${agente}:524:${randomUUID()}`, lead.id, estado, html, error],
  );
  assert.ok(c);
  return c.id;
}

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  const a = await empresa(SLUGS[0]!);
  org = a.org;
  cuenta = a.cuenta;
  const b = await empresa(SLUGS[1]!);
  otraOrg = b.org;
  tokenEmpresa = await sesionDe(await persona(org, 'administrador', []));
  tokenCliente = await sesionDe(await persona(org, 'usuario', [cuenta]));
  deLaEmpresa = await unaCorrida(org, cuenta, 'brief', 'lista', '<p>La ficha 524</p>', null);
  fallida = await unaCorrida(org, cuenta, 'sales_assistant', 'fallida', null, 'sin_inputs: el lead no tiene nada');
  deOtraEmpresa = await unaCorrida(otraOrg, b.cuenta, 'brief', 'lista', '<p>De otra empresa</p>', null);
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('la empresa ve las corridas de sus cuentas, con el motivo de la que falló', async () => {
  const r = await leerRespuesta<{ corridas: { id: string; error: string | null; conFicha: boolean }[] }>(
    await corridas(pedirComo('/api/panel-mcp/corridas', tokenEmpresa)),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  const ids = r.cuerpo.corridas.map((c) => c.id);
  assert.ok(ids.includes(deLaEmpresa) && ids.includes(fallida));
  assert.ok(!ids.includes(deOtraEmpresa), 'vio la corrida de otra empresa');
  const f = r.cuerpo.corridas.find((c) => c.id === fallida);
  assert.match(f?.error ?? '', /sin_inputs/);
  assert.equal(r.cuerpo.corridas.find((c) => c.id === deLaEmpresa)?.conFicha, true);
});

test('la ficha es el HTML de la corrida, y la de otra empresa no existe', async () => {
  const r = await leerRespuesta<{ html: string }>(await ficha(pedirComo(`/api/panel-mcp/corridas/${deLaEmpresa}/ficha`, tokenEmpresa), ctx(deLaEmpresa)));
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.html, '<p>La ficha 524</p>');
  const otra = await ficha(pedirComo(`/api/panel-mcp/corridas/${deOtraEmpresa}/ficha`, tokenEmpresa), ctx(deOtraEmpresa));
  assert.equal(otra.status, 404, 'leyó la ficha de otra empresa');
});

test('una persona limitada a la cuenta de la empresa no ve corridas, fichas ni la revisión', async () => {
  assert.equal((await corridas(pedirComo('/api/panel-mcp/corridas', tokenCliente))).status, 403);
  assert.equal((await ficha(pedirComo(`/api/panel-mcp/corridas/${deLaEmpresa}/ficha`, tokenCliente), ctx(deLaEmpresa))).status, 403);
  const req = await requisitos(pedirComo('/api/panel-mcp/requisitos', tokenCliente, { metodo: 'POST', cuerpo: { cuentaId: cuenta } }));
  assert.equal(req.status, 403);
});

test('«¿está todo listo?» dice qué falta en una cuenta sin nada', async () => {
  const r = await leerRespuesta<{ requisitos: { clave: string; ok: boolean; texto: string }[] }>(
    await requisitos(pedirComo('/api/panel-mcp/requisitos', tokenEmpresa, { metodo: 'POST', cuerpo: { cuentaId: cuenta } })),
  );
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  const porClave = Object.fromEntries(r.cuerpo.requisitos.map((x) => [x.clave, x.ok]));
  // Tanda F4: una empresa (no la principal) suma el onboarding y las apps de GHL (a mano). Fathom, no: esta empresa no
  // cargó el secreto de su webhook, y sólo se mira en su cuenta por omisión cuando lo tiene… o cuando es la por omisión.
  const { onboarding, apps, fathom, ...deSiempre } = porClave;
  assert.deepEqual(deSiempre, { campos: false, formulario: false, cuadrante: false, token: false, mcp: false });
  assert.equal(onboarding, false);
  assert.equal(apps, false);
  assert.ok(fathom === undefined || fathom === false);
  assert.ok(r.cuerpo.requisitos.every((x) => x.texto.length > 0));
});
