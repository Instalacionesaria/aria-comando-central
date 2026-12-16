// EL ESTADO REAL DE LAS CONEXIONES DEL ARIA MCP, EN EL PANEL. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (tanda D, 2026-12-16)
//
// El panel decía «en uso» si una conexión se usó alguna vez, aunque la persona que la aprobó estuviera desactivada: el
// agente recibía 401 en cada llamada y el panel no lo explicaba. Ahora `conexionesDe` dice el estado con la misma regla
// que el MCP aplica en cada llamada, más los tokens:
//
//   · viva: todo en regla y con tokens sin vencer — mutación: no mirar los tokens;
//   · cortada, con el motivo, si la persona que la aprobó está desactivada — mutación: no mirar `u.activo`;
//   · vencida si no le queda ningún token vivo;
//   · los agentes que la usaron en 30 días (una conexión sirve a todos los de la subcuenta), sin los de hace más;
//   · el último error, sólo si la ÚLTIMA llamada falló — mutación: tomar la primera;
//   · reemplazada si hay una más nueva en la misma cuenta y ésta no se usó desde entonces — mutación: no mirar el uso.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { GET as conexiones } from '../../app/api/panel-mcp/conexiones/route.ts';

const SLUG = 'theta-522';
const CLIENTE_OAUTH = 'cliente-522-panel';

let admin: Client;
let org: string;
let cuenta: string;
let aprobo: string;
let tokenAdmin: string;

interface Conexion {
  id: string;
  estado: string;
  motivo: string | null;
  agentes: string[];
  ultimoError: { herramienta: string } | null;
  reemplazada: boolean;
  subcuenta: string | null;
}

async function limpiar(): Promise<void> {
  await admin.query(`delete from identidad.clientes_de_oauth where client_id = $1`, [CLIENTE_OAUTH]);
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  await admin.query(`delete from identidad.usuarios_roles where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

async function persona(nombre: string): Promise<string> {
  const u = await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre) values ($1, $2) returning id`, [org, nombre]);
  assert.ok(u);
  await admin.query(
    `insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = 'administrador' and org_id is null`,
    [u.id],
  );
  return u.id;
}

async function conexion(usuario: string, opciones: { haceHoras: number; tokens: boolean; ultimoUsoHaceHoras?: number }): Promise<string> {
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.conexiones_del_mcp (org_id, cuenta_id, usuario_id, client_id, creada_el, ultimo_uso_el)
     values ($1, $2, $3, $4, now() - make_interval(hours => $5), case when $6::int is null then null else now() - make_interval(hours => $6::int) end)
     returning id`,
    [org, cuenta, usuario, CLIENTE_OAUTH, opciones.haceHoras, opciones.ultimoUsoHaceHoras ?? null],
  );
  assert.ok(c);
  if (opciones.tokens) {
    const hash = createHash('sha256').update(randomBytes(32)).digest('hex');
    await admin.query(
      `insert into identidad.tokens_del_mcp (hash, conexion_id, tipo, familia, vence_el) values ($1, $2, 'refresco', gen_random_uuid(), now() + interval '20 days')`,
      [hash, c.id],
    );
  }
  return c.id;
}

const llamada = (con: string, agente: string | null, ok: boolean, herramienta: string, haceMinutos: number) =>
  admin.query(
    `insert into identidad.llamadas_del_mcp (conexion_id, herramienta, agente, ok, ms, bytes, ocurrio_el)
     values ($1, $2, $3, $4, 5, 10, now() - make_interval(mins => $5))`,
    [con, herramienta, agente, ok, haceMinutos],
  );

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Theta 522', $1, 'America/Lima') returning id`,
    [SLUG],
  );
  assert.ok(o);
  org = o.id;
  const c = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]);
  assert.ok(c);
  cuenta = c.id;
  await admin.query(`update identidad.cuentas set crm_cuenta_id = 'loc522AbCdEfGhIjKlMn' where id = $1`, [cuenta]);
  await admin.query(
    `insert into identidad.clientes_de_oauth (client_id, nombre, redirect_uris, origen) values ($1, 'GHL 522', array['https://app.gohighlevel.com/x'], 'manual')`,
    [CLIENTE_OAUTH],
  );
  const lectora = await persona('Lectora 522');
  aprobo = await persona('Aprobó 522');
  tokenAdmin = await sesionDe(lectora);
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

async function leer(): Promise<Map<string, Conexion>> {
  const r = await leerRespuesta<{ conexiones: Conexion[] }>(await conexiones(pedirComo('/api/panel-mcp/conexiones', tokenAdmin)));
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return new Map(r.cuerpo.conexiones.map((c) => [c.id, c]));
}

test('viva, vencida, sus agentes y el último error', async () => {
  const viva = await conexion(aprobo, { haceHoras: 48, tokens: true, ultimoUsoHaceHoras: 1 });
  const vencida = await conexion(aprobo, { haceHoras: 72, tokens: false, ultimoUsoHaceHoras: 1 });
  await llamada(viva, 'sales_assistant', true, 'leer_instrucciones', 90);
  await llamada(viva, 'brief', true, 'leer_instrucciones', 60);
  await llamada(viva, 'research', true, 'leer_instrucciones', 60 * 24 * 40); // hace 40 días: no cuenta
  await llamada(viva, null, false, 'guardar_respuesta', 120); // falló, pero no fue la última
  await llamada(viva, null, true, 'guardar_respuesta', 5);
  await llamada(vencida, 'sales_coach', true, 'leer_instrucciones', 30);
  await llamada(vencida, null, false, 'leer_llamada', 10); // la última falló

  const todas = await leer();
  const v = todas.get(viva);
  assert.ok(v);
  assert.equal(v.estado, 'viva', JSON.stringify(v));
  assert.equal(v.motivo, null);
  assert.deepEqual(v.agentes, ['brief', 'sales_assistant']);
  assert.equal(v.ultimoError, null, 'mostró como último error uno que no fue la última llamada');
  assert.equal(v.subcuenta, 'loc522AbCdEfGhIjKlMn');

  const x = todas.get(vencida);
  assert.ok(x);
  assert.equal(x.estado, 'vencida');
  assert.ok(x.motivo);
  assert.equal(x.ultimoError?.herramienta, 'leer_llamada');
});

test('cortada, con el motivo, si la persona que la aprobó está desactivada', async () => {
  await admin.query(`update identidad.usuarios set activo = false where id = $1`, [aprobo]);
  try {
    const todas = await leer();
    for (const c of todas.values()) {
      assert.equal(c.estado, 'cortada', JSON.stringify(c));
      assert.match(c.motivo ?? '', /desactivada/);
    }
  } finally {
    await admin.query(`update identidad.usuarios set activo = true where id = $1`, [aprobo]);
  }
});

test('reemplazada: hay una más nueva en la cuenta y ésta no se usó desde entonces', async () => {
  const vieja = await conexion(aprobo, { haceHoras: 200, tokens: true, ultimoUsoHaceHoras: 150 });
  const usadaDespues = await conexion(aprobo, { haceHoras: 199, tokens: true, ultimoUsoHaceHoras: 1 });
  await conexion(aprobo, { haceHoras: 100, tokens: true, ultimoUsoHaceHoras: 1 }); // la más nueva
  const todas = await leer();
  assert.equal(todas.get(vieja)?.reemplazada, true, 'la vieja sin uso desde la nueva no quedó marcada');
  assert.equal(todas.get(usadaDespues)?.reemplazada, false, 'una que se siguió usando quedó marcada como reemplazada');
});
