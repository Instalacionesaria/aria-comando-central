// ACTIVIDAD: LOS TOTALES DE CADA AGENTE Y LAS FICHAS DE CLIENTE 2 QUE HIZO N8N (154). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-28)
//
//   · cada agente trae sus últimas 50 corridas, no 50 entre todos, y su total cuenta todas: el que más corre no tapa a los
//     demás — mutación: un tope global;
//   · un agente retirado no aparece;
//   · ARIA ve las fichas que hizo n8n y abre su HTML; otra empresa no, tampoco pidiéndola por su id — mutación: no mirar que
//     la organización sea la principal;
//   · no salen las incompletas, ni la de quien ya tiene la de la plataforma; ni el correo ni el teléfono viajan;
//   · sin la tabla de n8n, Actividad sigue funcionando.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { TOPE_DE_CORRIDAS } from '../../lib/panelMcp/actividad.ts';
import { GET as corridas } from '../../app/api/panel-mcp/corridas/route.ts';
import { GET as onboardings } from '../../app/api/panel-mcp/onboardings/route.ts';
import { GET as ficha } from '../../app/api/panel-mcp/onboardings/ficha/route.ts';

const MARCA = randomUUID().slice(0, 6);
const FUNCIONES = ['_fichas_de_cliente_2_de_n8n(uuid)', '_ficha_de_cliente_2_de_n8n(uuid, uuid)'];
let admin: Client;
let empresa = { org: '', cuenta: '', usuario: '', sesion: '' };
let aria = { org: '', cuenta: '', usuario: '', sesion: '' };
let leadDeAria = '';
let creeLaTabla = false;
let duenos: string[] = [];

async function persona(org: string, rol: string): Promise<string> {
  const u = (await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre) values ($1, $2) returning id`, [org, `Persona 538 ${MARCA}`]))!;
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`, [u.id, rol]);
  return u.id;
}
const correr = (agente: string, estado: string, cuantas: number) =>
  admin.query(
    `insert into negocio.corridas_de_agente (org_id, cuenta_id, agente, sujeto_clave, clave_de_idempotencia, entrada_huella, estado, abierta_el, terminada_el, ultimo_error)
     select $1, $2, $3, 'lead', gen_random_uuid()::text, 'h', $4, now() - make_interval(mins => n), now(), case when $4 = 'fallida' then 'x' end from generate_series(1, $5) n`,
    [empresa.org, empresa.cuenta, agente, estado, cuantas],
  );
const fila = async (nombre: string, correo: string, completo: string, html: string | null) =>
  (await unaFila<{ id: string }>(admin, `insert into public.aria_cc_icp_oferta (name, company_name, email, telefono, html, form_completo) values ($1, 'Negocio 538', $2, '+51999538538', $3, $4) returning id`, [nombre, correo, html, completo]))!.id;
const ver = async (sesion: string) => (await leerRespuesta<any>(await onboardings(pedirComo('/api/panel-mcp/onboardings', sesion)))).cuerpo;
const abrir = async (sesion: string, id: string) => leerRespuesta<any>(await ficha(pedirComo(`/api/panel-mcp/onboardings/ficha?n8n=${id}`, sesion)));

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  const org = (await unaFila<{ id: string }>(admin, `insert into identidad.organizaciones (nombre, slug) values ('Rho 538', $1) returning id`, [`rho-538-${MARCA}`]))!.id;
  const usuario = await persona(org, 'administrador');
  empresa = { org, cuenta: (await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]))!.id, usuario, sesion: await sesionDe(usuario) };
  const p = (await unaFila<{ org: string; cuenta: string }>(admin, `select o.id as org, c.id as cuenta from identidad.organizaciones o join identidad.cuentas c on c.org_id = o.id and c.es_por_omision where o.es_principal`))!;
  const deAria = await persona(p.org, 'superadministrador');
  aria = { ...p, usuario: deAria, sesion: await sesionDe(deAria) };

  // La tabla de n8n como está en producción: con RLS y sin políticas. En local puede no existir.
  creeLaTabla = !(await unaFila<{ hay: boolean }>(admin, `select to_regclass('public.aria_cc_icp_oferta') is not null as hay`))!.hay;
  if (creeLaTabla) {
    await admin.query(`create table public.aria_cc_icp_oferta (id uuid default gen_random_uuid(), name text, email text, company_name text, telefono text, pais_ciudad text,
      website text, chat_history jsonb, html text, creado_el timestamptz not null default now(), org_id uuid, created_at timestamptz, form_completo text);
      alter table public.aria_cc_icp_oferta enable row level security`);
  }
  // El paso a mano de la 154: el dueño de las funciones es el de la tabla.
  duenos = [];
  for (const f of FUNCIONES) {
    duenos.push((await unaFila<{ d: string }>(admin, `select pg_get_userbyid(proowner) as d from pg_proc where oid = $1::regprocedure`, [`agentes.${f}`]))!.d);
    await admin.query(`do $$ begin execute format('alter function agentes.${f} owner to %I', (select tableowner from pg_tables where schemaname = 'public' and tablename = 'aria_cc_icp_oferta')); end $$`);
  }
});

after(async () => {
  try {
    for (const [i, f] of FUNCIONES.entries()) await admin.query(`alter function agentes.${f} owner to "${duenos[i]}"`);
    if (creeLaTabla) await admin.query(`drop table if exists public.aria_cc_icp_oferta`);
    else await admin.query(`delete from public.aria_cc_icp_oferta where email like $1`, [`%538-${MARCA}%`]);
    if (leadDeAria) {
      await admin.query(`delete from negocio.onboardings where contacto_id = $1`, [leadDeAria]);
      await admin.query(`delete from negocio.contactos where id = $1`, [leadDeAria]);
    }
    await admin.query(`delete from negocio.corridas_de_agente where org_id = $1`, [empresa.org]);
    for (const u of [empresa.usuario, aria.usuario]) {
      for (const t of ['sesiones', 'usuarios_roles']) await admin.query(`delete from identidad.${t} where usuario_id = $1`, [u]);
      await admin.query(`delete from identidad.usuarios where id = $1`, [u]);
    }
    await admin.query(`delete from identidad.organizaciones where id = $1 and not es_principal`, [empresa.org]);
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('cada agente trae sus últimas 50 y su total real; el retirado no sale', async () => {
  await correr('sales_assistant', 'fallida', 60);
  await correr('sales_assistant', 'lista', 5);
  await correr('estratega', 'lista', 3);
  await admin.query(`update negocio.corridas_de_agente set abierta_el = abierta_el - interval '20 days' where org_id = $1 and agente = 'estratega'`, [empresa.org]);
  await correr('triage', 'lista', 2);
  const r = await leerRespuesta<any>(await corridas(pedirComo('/api/panel-mcp/corridas', empresa.sesion)));
  assert.equal(r.estado, 200);
  const de = (a: string) => r.cuerpo.corridas.filter((c: any) => c.agente === a).length;
  assert.deepEqual([de('sales_assistant'), de('estratega'), de('triage')], [TOPE_DE_CORRIDAS, 3, 0]);
  assert.deepEqual([...r.cuerpo.totales].sort((a: any, b: any) => a.agente.localeCompare(b.agente)), [
    { agente: 'estratega', total: 3, fallidas: 0 },
    { agente: 'sales_assistant', total: 65, fallidas: 60 },
  ]);
  const fechas = r.cuerpo.corridas.map((c: any) => c.abiertaEl);
  assert.deepEqual(fechas, [...fechas].sort().reverse(), 'la más reciente no va primero');
});

test('ARIA ve y abre las que hizo n8n; otra empresa no, ni por su id', async () => {
  const buena = await fila('Ana 538', `ana538-${MARCA}@x.test`, 'SI', '<p>FICHA N8N 538</p>');
  const aMedias = await fila('Beto 538', `beto538-${MARCA}@x.test`, 'NO', '<p>a medias</p>');
  const conNueva = await fila('Caro 538', `caro538-${MARCA}@x.test`, 'SI', '<p>vieja</p>');
  leadDeAria = (await unaFila<{ id: string }>(admin, `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, $3, 'Caro 538', $4) returning id`, [aria.org, aria.cuenta, `g538${MARCA}`, ` CARO538-${MARCA}@x.test`]))!.id;
  await admin.query(`insert into negocio.onboardings (org_id, cuenta_id, contacto_id, respuestas, ficha_html, enviado_el) values ($1, $2, $3, '{}', '<p>nueva</p>', now())`, [aria.org, aria.cuenta, leadDeAria]);

  const c = await ver(aria.sesion);
  const ids = c.deN8n.map((f: any) => f.id);
  assert.ok(ids.includes(buena) && !ids.includes(aMedias) && !ids.includes(conNueva), JSON.stringify(c.deN8n));
  const una = c.deN8n.find((f: any) => f.id === buena);
  assert.deepEqual(Object.keys(una).sort(), ['hechaEl', 'id', 'lead', 'negocio']);
  assert.ok(c.onboardings.some((o: any) => o.contactoId === leadDeAria));
  assert.deepEqual(await abrir(aria.sesion, buena), { estado: 200, cuerpo: { html: '<p>FICHA N8N 538</p>' } });
  assert.equal((await abrir(aria.sesion, aMedias)).estado, 404);
  assert.equal((await abrir(aria.sesion, 'no-es-un-id')).estado, 404);

  assert.deepEqual((await ver(empresa.sesion)).deN8n, []);
  assert.equal((await abrir(empresa.sesion, buena)).estado, 404);
  // Y la función misma: con la sesión de otra organización, aunque se le pida la de ARIA.
  await admin.query('begin');
  try {
    await admin.query(`select set_config('app.org_id', $1, true)`, [empresa.org]);
    assert.equal((await admin.query(`select * from agentes._fichas_de_cliente_2_de_n8n($1)`, [aria.org])).rows.length, 0);
    assert.equal((await admin.query(`select * from agentes._fichas_de_cliente_2_de_n8n($1)`, [empresa.org])).rows.length, 0);
  } finally {
    await admin.query('rollback');
  }
});

test('sin la tabla de n8n, Actividad muestra lo de la plataforma', async () => {
  await admin.query(`alter table public.aria_cc_icp_oferta rename to aria_cc_icp_oferta_fuera_538`);
  try {
    const c = await ver(aria.sesion);
    assert.deepEqual(c.deN8n, []);
    assert.ok(c.onboardings.length > 0);
  } finally {
    await admin.query(`alter table public.aria_cc_icp_oferta_fuera_538 rename to aria_cc_icp_oferta`);
  }
});
