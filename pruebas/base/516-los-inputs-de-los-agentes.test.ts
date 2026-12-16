// LOS INPUTS DE LOS AGENTES (la migración 132). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (reunión del 2026-12-03)
//
// Lo que el lead respondió queda en columnas, en negocio.inputs_de_los_agentes: una fila por lead con el formulario,
// el setter de DM, el cuadrante y la cita. La llena un disparador de negocio.contactos: el id del campo de GHL → su
// fieldKey (negocio.campos_del_crm de la cuenta) → la columna (catalogo.campos_de_los_inputs). El Triage se retira, la
// cita sale de respuestas_de_los_agentes (vive en los inputs) y el Sales Assistant corre con lo que haya, pero no sin
// nada.
//
//   1 · la forma: las columnas en el orden del catálogo, la clave, la RLS forzada, los permisos (el inquilino inserta y
//       actualiza sólo los inputs y no borra; el MCP sólo lee) y el catálogo uno a uno con la tabla;
//   2 · el alta de un contacto llena el formulario y el setter por el id del campo (con «contact.» o sin él), recorta,
//       y lo que no es input (fuera del catálogo, sin clave, un id que la cuenta no tiene) se ignora — mutación: el join
//       sin quitar «contact.»;
//   3 · la actualización pisa, el campo que desaparece o queda vacío pasa a null, lo que no es input no reescribe la
//       fila (actualizado_el igual) y un contacto sin nada no crea fila — mutación: el upsert sin su where;
//   4 · el cuadrante del contacto se copia, se cambia y se vacía (la fila queda);
//   5 · el recálculo: un campo sin clave no cuenta; con la clave puesta, recalcular_los_inputs() cambia 1 fila y la
//       segunda vez 0;
//   6 · negocio._fecha_de_la_cita lee el texto del workflow de GHL en hora de Lima (o con su zona), con o sin año, con
//       la hora suelta, y devuelve null con lo ilegible; cita_el queda en la fila — mutaciones: ignorar la zona escrita,
//       am/pm sin el caso de las 12, mm/dd en vez de dd/mm;
//   7 · aislamiento: otra organización y otra cuenta no ven la fila; el disparador corre como el inquilino;
//   8 · el expediente trae la sección inputs (sin org_id, cuenta_id ni contacto_id, con los nulos) y la empresa en la
//       identidad, también por agentes.expediente;
//   9 · el Sales Assistant: sin inputs, faltantes trae inputs_del_lead y guardar_respuesta falla la corrida (sin_inputs);
//       sólo cuadrante o sólo setter alcanzan, sólo la cita no; los inputs que llegan después de abrir sí cuentan; el
//       «siguiente» nombra el expediente con la sección inputs y ya no el agendamiento;
//  10 · el Triage retirado: abrir_corrida('triage') da 22023, su salida no es vigente y su columna queda; el agendamiento
//       de la 127 no deja columnas, salidas ni funciones;
//  11 · agentes.consultar_cuadrante lee contactos.cuadrante (no la columna del Triage), con app.org_id.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { cerrarTodo, conectar, filas, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';

type Lugar = { org: string; cuenta: string };

let admin: Client;
let aria: Lugar;
const LOC = 'loc-516';
const CARPETA = 'carpeta-516';
/** catalogo.campos_de_los_inputs: la columna → su fieldKey (sin «contact.»), en el orden del catálogo. */
let CATALOGO = new Map<string, string>();

before(async () => {
  admin = await conectar('admin');
  const a = await unaFila<Lugar>(admin,
    `select o.id as org, c.id as cuenta from identidad.organizaciones o
       join identidad.cuentas c on c.org_id = o.id and c.es_por_omision where o.es_principal`);
  assert.ok(a, 'falta el sembrado');
  aria = a;
  const cat = await filas<{ columna: string; clave_del_crm: string }>(admin,
    `select columna, clave_del_crm from catalogo.campos_de_los_inputs order by orden`);
  CATALOGO = new Map(cat.map((c) => [c.columna, c.clave_del_crm]));
  assert.equal(CATALOGO.size, 36, 'el catálogo de los inputs no tiene sus 36 campos (24 de la 132 y 12 de atribución de la 133)');
});

after(async () => {
  await cerrarTodo();
  await cerrarClientes();
});

/** Una transacción que siempre se deshace. Corre como superusuario; el MCP y el inquilino entran con comoElMcp y
 *  comoInquilino. */
async function enUnEnsayo(fn: () => Promise<void>): Promise<void> {
  await admin.query('begin');
  try {
    await admin.query(`do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'mcp_simulado') then
        create role mcp_simulado nologin nosuperuser bypassrls;
      end if; end $$`);
    await admin.query('grant agente_mcp, pg_read_all_data to mcp_simulado');
    await admin.query(`update identidad.cuentas set crm_cuenta_id = $2 where id = $1`, [aria.cuenta, LOC]);
    await fn();
  } finally {
    await admin.query('rollback');
  }
}

async function comoElMcp<T>(fn: () => Promise<T>): Promise<T> {
  await admin.query('set local role mcp_simulado');
  try {
    return await fn();
  } finally {
    await admin.query('reset role').catch(() => undefined);
  }
}

/** Como la aplicación: el inquilino con su organización y sus cuentas (todas, por omisión). */
async function comoInquilino<T>(org: string, fn: () => Promise<T>, cuentas = '*'): Promise<T> {
  await admin.query('set local role app_inquilino');
  await admin.query(`select set_config('app.org_id', $1, true), set_config('app.cuentas', $2, true),
                            set_config('app.toda_la_organizacion', $3, true)`, [org, cuentas, cuentas === '*' ? 'si' : '']);
  try {
    return await fn();
  } finally {
    await admin.query(`select set_config('app.org_id', '', true), set_config('app.cuentas', '', true),
                              set_config('app.toda_la_organizacion', '', true)`).catch(() => undefined);
    await admin.query('reset role').catch(() => undefined);
  }
}

async function j(sql: string, params: unknown[] = []): Promise<Record<string, any>> {
  const r = await admin.query<{ r: Record<string, any> }>(sql, params);
  return r.rows[0]!.r;
}

async function fallaCon(codigo: string, sql: string, params: unknown[] = []): Promise<string> {
  await admin.query('savepoint s');
  try {
    await admin.query(sql, params);
    assert.fail(`debió fallar con ${codigo}: ${sql}`);
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.message?.startsWith('debió fallar')) throw e;
    assert.equal(err.code, codigo, err.message);
    return err.message ?? '';
  } finally {
    await admin.query('rollback to savepoint s');
  }
}

const iso = (d: Date | string | null | undefined) => (d === null || d === undefined ? null : new Date(d).toISOString());

/** Otra organización con una cuenta de GHL, dentro del ensayo. */
async function unaOrganizacion(marca: string): Promise<Lugar> {
  const slug = `o516-${marca}-${randomUUID().slice(0, 6)}`;
  const o = await unaFila<{ id: string }>(admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`, [slug]);
  assert.ok(o);
  const c = await unaFila<{ id: string }>(admin,
    `insert into identidad.cuentas (org_id, nombre, slug, zona_horaria, crm, crm_cuenta_id)
     values ($1, 'Cliente', $2, 'America/Lima', 'ghl', $3) returning id`, [o.id, `${slug}-c`, `loc-${slug}`]);
  assert.ok(c);
  return { org: o.id, cuenta: c.id };
}

/** Un campo del CRM de la cuenta con un id de GHL al azar y la clave que se le pase (null = sin fieldKey todavía). */
async function unCampo(clave: string | null, donde: Lugar = aria): Promise<string> {
  const id = `campo-516-${randomUUID().slice(0, 8)}`;
  await admin.query(`insert into negocio.carpetas_del_crm (org_id, cuenta_id, carpeta_id, nombre)
                     values ($1, $2, $3, 'Prueba 516') on conflict do nothing`, [donde.org, donde.cuenta, CARPETA]);
  await admin.query(`insert into negocio.campos_del_crm (org_id, cuenta_id, campo_id, nombre, carpeta_id, tipo, posicion, clave)
                     values ($1, $2, $3, $4, $5, 'TEXT', 1, $6)`,
    [donde.org, donde.cuenta, id, `Campo ${clave ?? 'sin clave'}`, CARPETA, clave]);
  return id;
}

/** El campo de una columna de los inputs, con el fieldKey como lo trae GHL («contact.<fieldKey>») o sin el prefijo. */
async function campoDe(columna: string, { donde = aria, conPrefijo = true }: { donde?: Lugar; conPrefijo?: boolean } = {}): Promise<string> {
  const clave = CATALOGO.get(columna);
  assert.ok(clave, `${columna} no está en el catálogo`);
  return unCampo(conPrefijo ? `contact.${clave}` : clave, donde);
}

async function unLead(marca: string, campos: Record<string, string> = {},
  { cuadrante = null, empresa = null, donde = aria }: { cuadrante?: string | null; empresa?: string | null; donde?: Lugar } = {},
): Promise<{ ghl: string; id: string }> {
  const ghl = `ghl-516-${marca}-${randomUUID().slice(0, 8)}`;
  const c = await unaFila<{ id: string }>(admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, campos_del_crm, cuadrante, empresa)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7) returning id`,
    [donde.org, donde.cuenta, ghl, `Lead ${marca}`, JSON.stringify(campos), cuadrante, empresa]);
  return { ghl, id: c!.id };
}

const cambiar = (contacto: string, campos: Record<string, string>) =>
  admin.query(`update negocio.contactos set campos_del_crm = $2::jsonb where id = $1`, [contacto, JSON.stringify(campos)]);

const inputs = (contacto: string) => unaFila<Record<string, any>>(admin,
  `select * from negocio.inputs_de_los_agentes where contacto_id = $1`, [contacto]);

/** Las columnas de los inputs que no se nombran quedan en null. */
function soloEstas(fila: Record<string, any> | undefined, esperadas: Record<string, unknown>): void {
  assert.ok(fila, 'no hay fila de inputs');
  for (const columna of [...CATALOGO.keys(), 'cuadrante_de_clasificacion']) {
    assert.equal(fila[columna], esperadas[columna] ?? null, `${columna}`);
  }
}

const abrir = (agente: string, ghl: string) =>
  j(`select agentes.abrir_corrida($1, $2, $3, $4) as r`, [agente, LOC, ghl, `${agente}:${ghl}:${randomUUID()}`]);
const guardar = (corrida: string, html: string) => j(`select agentes.guardar_respuesta($1, $2) as r`, [corrida, html]);
const corrida = (id: string) => unaFila<{ estado: string; ultimo_error: string | null }>(admin,
  `select estado, ultimo_error from negocio.corridas_de_agente where id = $1`, [id]);
const respuestas = (contacto: string) => unaFila<Record<string, any>>(admin,
  `select * from negocio.respuestas_de_los_agentes where contacto_id = $1`, [contacto]);

test('1 · la forma: columnas, clave, RLS forzada, permisos y el catálogo uno a uno con la tabla', async () => {
  const delCatalogo = [...CATALOGO.keys()];
  const formulario = delCatalogo.filter((c) => c.startsWith('formulario_'));
  const setter = delCatalogo.filter((c) => c.startsWith('setter_'));
  const cita = delCatalogo.filter((c) => c.startsWith('cita_'));
  const atribucion = delCatalogo.filter((c) => c.startsWith('atribucion_'));
  assert.deepEqual([formulario.length, setter.length, cita.length, atribucion.length], [10, 5, 9, 12]);
  assert.deepEqual(delCatalogo, [...formulario, ...setter, ...cita, ...atribucion],
    'el catálogo no va formulario, setter, cita y atribución');

  const columnas = (await filas<{ c: string }>(admin, `select column_name as c from information_schema.columns
    where table_schema = 'negocio' and table_name = 'inputs_de_los_agentes' order by ordinal_position`)).map((x) => x.c);
  assert.deepEqual(columnas, ['org_id', 'cuenta_id', 'contacto_id', ...formulario, ...setter, 'cuadrante_de_clasificacion',
    ...cita, 'cita_el', 'creado_el', 'actualizado_el', ...atribucion, 'cita_zona', 'cita_zona_del_lead']);
  // Uno a uno: toda columna de input tiene su fila en el catálogo y viceversa. Las de la cita que calcula la base (cita_el;
  // 140: la zona de la cuenta y la del lead) no salen de un campo del CRM.
  const calculadas = new Set(['cita_el', 'cita_zona', 'cita_zona_del_lead']);
  assert.deepEqual(columnas.filter((c) => /^(formulario|setter|cita|atribucion)_/.test(c) && !calculadas.has(c)), delCatalogo);

  const cat = await filas<{ columna: string; clave_del_crm: string; grupo: string; vigente: boolean }>(admin,
    `select columna, clave_del_crm, grupo, vigente from catalogo.campos_de_los_inputs order by orden`);
  for (const m of cat) {
    assert.equal(m.columna.split('_')[0], m.grupo, `${m.columna} no es de su grupo`);
    assert.equal(m.vigente, true, `${m.columna} no está vigente`);
    assert.doesNotMatch(m.clave_del_crm, /^contact\./, `${m.columna}: la clave va sin «contact.»`);
  }
  assert.equal(new Set(cat.map((m) => m.clave_del_crm)).size, cat.length, 'dos columnas con el mismo fieldKey');
  // Unos fieldKeys de los raros, para que un catálogo corrido no pase.
  assert.equal(CATALOGO.get('formulario_tipo_de_negocio'), 'qu_tipo_de_negocio_tienes');
  assert.equal(CATALOGO.get('setter_nombre_completo'), 'nombre_completo_ia');
  assert.equal(CATALOGO.get('cita_link_del_meet'), 'link_del_meets');
  assert.equal(CATALOGO.get('cita_link_reagenda'), '_link_reagenda');
  assert.equal(CATALOGO.get('atribucion_utm_content_anuncio'), 'last_utm_content_anuncio');
  assert.equal(CATALOGO.get('atribucion_meta_lead_id'), 'meta_lead_id');

  const forma = await unaFila<{ pk: string[]; rls: boolean; forzada: boolean; cascada: string }>(admin,
    `select (select array_agg(a.attname::text order by k.n) from pg_constraint c
               cross join unnest(c.conkey) with ordinality k(attnum, n)
               join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
              where c.conrelid = 'negocio.inputs_de_los_agentes'::regclass and c.contype = 'p') as pk,
            t.relrowsecurity as rls, t.relforcerowsecurity as forzada,
            (select confdeltype::text from pg_constraint where conrelid = t.oid and conname = 'inputs_misma_cuenta_que_el_contacto') as cascada
       from pg_class t where t.oid = 'negocio.inputs_de_los_agentes'::regclass`);
  assert.deepEqual(forma!.pk, ['org_id', 'cuenta_id', 'contacto_id']);
  assert.equal(forma!.rls, true, 'sin RLS');
  assert.equal(forma!.forzada, true, 'la RLS no está forzada');
  assert.equal(forma!.cascada, 'c', 'la fila no se va con el contacto');

  const disparadores = await filas<{ t: string }>(admin, `select tgname::text as t from pg_trigger
    where tgrelid = 'negocio.contactos'::regclass and tgname::text like 'contactos_registra_los_inputs%' order by 1`);
  assert.deepEqual(disparadores.map((d) => d.t), ['contactos_registra_los_inputs', 'contactos_registra_los_inputs_del_alta']);

  // 140: la zona de la cuenta y la del lead, que la base calcula junto con cita_el.
  const inputsDeLaTabla = [...delCatalogo, 'cuadrante_de_clasificacion', 'cita_el', 'cita_zona', 'cita_zona_del_lead'];
  const permisos = (rol: string) => unaFila<{ sel: boolean; ins: boolean; upd: boolean; del: boolean; tru: boolean;
    insertables: string[] | null; actualizables: string[] | null; catalogo: boolean }>(admin,
    `select has_table_privilege($1, 'negocio.inputs_de_los_agentes', 'select') as sel,
            has_table_privilege($1, 'negocio.inputs_de_los_agentes', 'insert') as ins,
            has_table_privilege($1, 'negocio.inputs_de_los_agentes', 'update') as upd,
            has_table_privilege($1, 'negocio.inputs_de_los_agentes', 'delete') as del,
            has_table_privilege($1, 'negocio.inputs_de_los_agentes', 'truncate') as tru,
            (select array_agg(a.attname::text order by a.attname) from pg_attribute a
              where a.attrelid = 'negocio.inputs_de_los_agentes'::regclass and a.attnum > 0 and not a.attisdropped
                and has_column_privilege($1, a.attrelid, a.attname, 'INSERT')) as insertables,
            (select array_agg(a.attname::text order by a.attname) from pg_attribute a
              where a.attrelid = 'negocio.inputs_de_los_agentes'::regclass and a.attnum > 0 and not a.attisdropped
                and has_column_privilege($1, a.attrelid, a.attname, 'UPDATE')) as actualizables,
            has_table_privilege($1, 'catalogo.campos_de_los_inputs', 'select') as catalogo`, [rol]);
  const inq = await permisos('app_inquilino');
  assert.deepEqual([inq!.sel, inq!.ins, inq!.upd, inq!.del, inq!.tru, inq!.catalogo], [true, false, false, false, false, true],
    'el inquilino: lee, no inserta ni actualiza la tabla entera, no borra');
  assert.deepEqual(inq!.insertables, ['contacto_id', 'cuenta_id', 'org_id', ...inputsDeLaTabla].sort(),
    'el inquilino inserta las claves y los inputs, nada más');
  assert.deepEqual(inq!.actualizables, [...inputsDeLaTabla, 'actualizado_el'].sort(),
    'el inquilino actualiza los inputs y actualizado_el, nada más');
  // agente_mcp, lo mismo que el inquilino: en producción postgres (salta la RLS, no es superusuario) escribe con lo que
  // hereda de él, y es el camino del relleno después de migrar. Ninguna herramienta del ARIA MCP escribe acá.
  const mcp = await permisos('agente_mcp');
  assert.deepEqual([mcp!.sel, mcp!.ins, mcp!.upd, mcp!.del, mcp!.tru, mcp!.catalogo], [true, false, false, false, false, true]);
  assert.deepEqual(mcp!.insertables, inq!.insertables, 'el MCP inserta lo mismo que el inquilino (el relleno)');
  assert.deepEqual(mcp!.actualizables, inq!.actualizables, 'el MCP actualiza lo mismo que el inquilino (el relleno)');

  const funciones = await filas<{ f: string; publica: boolean; mcp: boolean; inquilino: boolean }>(admin,
    `select p.proname::text as f, has_function_privilege('public', p.oid, 'execute') as publica,
            has_function_privilege('agente_mcp', p.oid, 'execute') as mcp,
            has_function_privilege('app_inquilino', p.oid, 'execute') as inquilino
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (n.nspname = 'negocio' and p.proname in ('_mes_de_la_cita', '_fecha_de_la_cita', '_guardar_los_inputs',
                                                      'registrar_los_inputs_del_lead', 'recalcular_los_inputs'))
         or (n.nspname = 'agentes' and p.proname = '_tiene_inputs')
      order by 1`);
  assert.deepEqual(funciones.map((x) => x.f), ['_fecha_de_la_cita', '_guardar_los_inputs', '_mes_de_la_cita', '_tiene_inputs',
    'recalcular_los_inputs', 'registrar_los_inputs_del_lead'], 'falta una función (o tiene dos firmas)');
  assert.deepEqual(funciones.filter((x) => x.publica).map((x) => x.f), [], 'nada para PUBLIC');
  assert.deepEqual(funciones.filter((x) => !x.inquilino).map((x) => x.f), [], 'el inquilino las ejecuta todas');
  assert.deepEqual(funciones.filter((x) => x.mcp).map((x) => x.f).sort(),
    ['_fecha_de_la_cita', '_guardar_los_inputs', '_mes_de_la_cita', '_tiene_inputs', 'recalcular_los_inputs'],
    'el MCP (postgres en producción) recalcula para el relleno; el disparador no es una función a llamar');
});

test('2 · el alta llena el formulario y el setter por el id del campo; lo que no es input se ignora', async () => {
  await enUnEnsayo(async () => {
    const tipo = await campoDe('formulario_tipo_de_negocio');
    const ig = await campoDe('formulario_instagram_o_web', { conPrefijo: false });
    const ejemplo = await campoDe('formulario_ejemplo_real');
    const clientes = await campoDe('setter_clientes_activos');
    const fuera = await unCampo('contact.otra_cosa_516');
    const sinClave = await unCampo(null);
    const a = await unLead('a', {
      [tipo]: 'Agencia de performance',
      [ig]: '   @agencia516  ',
      [ejemplo]: 'x'.repeat(5000),
      [clientes]: '12',
      [fuera]: 'NO-ES-INPUT-1',
      [sinClave]: 'NO-ES-INPUT-2',
      'campo-que-la-cuenta-no-tiene': 'NO-ES-INPUT-3',
    });
    const f = await inputs(a.id);
    soloEstas(f, {
      formulario_tipo_de_negocio: 'Agencia de performance',
      formulario_instagram_o_web: '@agencia516',
      formulario_ejemplo_real: 'x'.repeat(4000),
      setter_clientes_activos: '12',
    });
    assert.equal(f!.cita_el, null);
    assert.deepEqual([f!.org_id, f!.cuenta_id], [aria.org, aria.cuenta]);
    assert.doesNotMatch(JSON.stringify(f), /NO-ES-INPUT/, 'un campo que no es input llegó a la fila');

    // El mismo id de campo en OTRA cuenta no cuenta: el catálogo de campos es el de la cuenta del contacto.
    const otra = await unaOrganizacion('alta');
    const b = await unLead('b', { [tipo]: 'Agencia de otra cuenta' }, { donde: otra });
    assert.equal(await inputs(b.id), undefined, 'el campo de ARIA contó en otra cuenta');
  });
});

test('3 · la actualización pisa, lo que desaparece queda null y lo que no es input no reescribe', async () => {
  await enUnEnsayo(async () => {
    const tipo = await campoDe('formulario_tipo_de_negocio');
    const sondeo = await campoDe('setter_sondeo_de_inversion');
    const fuera = await unCampo('contact.otra_cosa_516');
    const a = await unLead('a', { [tipo]: 'Agencia A', [sondeo]: 'Sí, 3 mil' });
    soloEstas(await inputs(a.id), { formulario_tipo_de_negocio: 'Agencia A', setter_sondeo_de_inversion: 'Sí, 3 mil' });

    // Una marca vieja: si algo reescribe la fila, actualizado_el pasa a now().
    await admin.query(`update negocio.inputs_de_los_agentes set actualizado_el = '2000-01-01T00:00:00Z' where contacto_id = $1`, [a.id]);
    await cambiar(a.id, { [tipo]: 'Agencia A', [sondeo]: 'Sí, 3 mil', [fuera]: 'cambió algo que no es input' });
    assert.equal(iso((await inputs(a.id))!.actualizado_el), '2000-01-01T00:00:00.000Z', 'un campo que no es input reescribió la fila');
    await admin.query(`update negocio.contactos set nombre = 'Otro nombre 516' where id = $1`, [a.id]);
    assert.equal(iso((await inputs(a.id))!.actualizado_el), '2000-01-01T00:00:00.000Z', 'cambiar el nombre reescribió la fila');

    // Pisa, y el campo que desaparece queda null.
    await cambiar(a.id, { [tipo]: 'Agencia B' });
    let f = await inputs(a.id);
    soloEstas(f, { formulario_tipo_de_negocio: 'Agencia B' });
    assert.notEqual(iso(f!.actualizado_el), '2000-01-01T00:00:00.000Z', 'el cambio no movió actualizado_el');

    // Vacío es null; la fila queda (siempre vale el último valor).
    await cambiar(a.id, { [tipo]: '   ' });
    f = await inputs(a.id);
    assert.ok(f, 'se borró la fila al vaciarse');
    soloEstas(f, {});

    // Sin nada, o con sólo lo que no es input, no se crea fila.
    const vacio = await unLead('vacio');
    assert.equal(await inputs(vacio.id), undefined, 'un contacto sin nada creó una fila');
    const soloFuera = await unLead('fuera', { [fuera]: 'x' });
    assert.equal(await inputs(soloFuera.id), undefined, 'un contacto sin inputs creó una fila');
    await cambiar(soloFuera.id, { [fuera]: 'y' });
    assert.equal(await inputs(soloFuera.id), undefined, 'cambiar lo que no es input creó una fila');
  });
});

test('4 · el cuadrante del contacto se copia, se cambia y se vacía', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('a');
    assert.equal(await inputs(a.id), undefined);
    await admin.query(`update negocio.contactos set cuadrante = 'prioriza' where id = $1`, [a.id]);
    soloEstas(await inputs(a.id), { cuadrante_de_clasificacion: 'prioriza' });
    await admin.query(`update negocio.contactos set cuadrante = 'descarta' where id = $1`, [a.id]);
    soloEstas(await inputs(a.id), { cuadrante_de_clasificacion: 'descarta' });
    await admin.query(`update negocio.contactos set cuadrante = null where id = $1`, [a.id]);
    const f = await inputs(a.id);
    assert.ok(f, 'vaciar el cuadrante borró la fila');
    assert.equal(f.cuadrante_de_clasificacion, null, 'el cuadrante vaciado quedó en los inputs');

    // En el alta, con un campo: los dos.
    const clientes = await campoDe('setter_clientes_activos');
    const b = await unLead('b', { [clientes]: '8' }, { cuadrante: 'valida' });
    soloEstas(await inputs(b.id), { cuadrante_de_clasificacion: 'valida', setter_clientes_activos: '8' });
  });
});

test('5 · el recálculo: con la clave puesta, recalcular_los_inputs() cambia una fila y la segunda vez ninguna', async () => {
  await enUnEnsayo(async () => {
    // Una organización aparte: recalcular_los_inputs() recorre todo lo que ve quien llama.
    const otra = await unaOrganizacion('recalculo');
    const campo = await unCampo(null, otra);
    const a = await unLead('a', { [campo]: 'Consultora de marca' }, { donde: otra });
    assert.equal(await inputs(a.id), undefined, 'un campo sin clave contó');

    await admin.query(`update negocio.campos_del_crm set clave = $3 where org_id = $1 and campo_id = $2`,
      [otra.org, campo, `contact.${CATALOGO.get('setter_tipo_de_negocio')}`]);
    const recalcular = () => comoInquilino(otra.org, async () =>
      (await unaFila<{ n: number }>(admin, `select negocio.recalcular_los_inputs() as n`))!.n);
    assert.equal(await recalcular(), 1);
    soloEstas(await inputs(a.id), { setter_tipo_de_negocio: 'Consultora de marca' });
    assert.equal(await recalcular(), 0, 'la segunda vez reescribió');
    // Por cuenta, también nada que cambiar.
    assert.equal((await unaFila<{ n: number }>(admin, `select negocio.recalcular_los_inputs($1) as n`, [otra.cuenta]))!.n, 0);
  });
});

test('6 · la fecha de la cita, del texto del workflow, y cita_el en la fila', async () => {
  const REF = '2026-12-03T12:00:00-05:00';
  const A_LAS_3 = '2026-09-09T20:00:00.000Z';
  const casos: Array<[string, [string | null, string | null, string | null, string | null], string | null]> = [
    ['el texto del workflow', ['miércoles, 9 de septiembre de 2026 15:00', null, null, null], A_LAS_3],
    ['sin tildes, «Setiembre», «del» y PM', ['Miercoles 9 de Setiembre del 2026 3:00 PM', null, null, null], A_LAS_3],
    ['el mes abreviado con punto, la coma y «hrs»', ['9 de sept. de 2026, 15:00 hrs', null, null, null], A_LAS_3],
    ['el mes antes del día, sin año, con su zona', ['miércoles, sep. 2, 9:00 AM  (-05)', null, null, REF], '2026-09-02T14:00:00.000Z'],
    ['otra zona escrita', ['miércoles, sep. 2, 9:00 AM (-03)', null, null, REF], '2026-09-02T12:00:00.000Z'],
    ['las 12:30 a. m.', ['9 de septiembre de 2026 12:30 a. m.', null, null, null], '2026-09-09T05:30:00.000Z'],
    ['las 12:30 p. m.', ['9 de septiembre de 2026 12:30 p. m.', null, null, null], '2026-09-09T17:30:00.000Z'],
    ['ISO', ['2026-09-09 15:00', null, null, null], A_LAS_3],
    ['ISO con Z', ['2026-09-09T20:00:00.000Z', null, null, null], A_LAS_3],
    ['ISO con otra zona', ['2026-09-09T15:00:00-03:00', null, null, null], '2026-09-09T18:00:00.000Z'],
    ['el «am» de «America» no es AM', ['9 de septiembre de 2026 12:30 America/Lima', null, null, null], '2026-09-09T17:30:00.000Z'],
    ['dd/mm/aaaa (el 2 de septiembre, no el 9 de febrero)', ['02/09/2026 09:00', null, null, null], '2026-09-02T14:00:00.000Z'],
    ['la fecha sin hora y la hora suelta', ['9 de septiembre de 2026', null, '15:00', null], A_LAS_3],
    ['sólo el día y la hora sueltos, sin año', [null, 'miércoles 9 de septiembre', '3:00 PM', REF], A_LAS_3],
    ['la fecha ilegible y el día suelto', ['por confirmar', '9 de septiembre de 2026', '15:00', null], A_LAS_3],
    ['un día que el mes no tiene', ['31 de febrero de 2026 10:00', null, null, null], null],
    ['sin hora no se inventa la medianoche', ['9 de septiembre de 2026', null, null, null], null],
    ['basura', ['mañana a las 3', null, null, null], null],
    ['vacío', ['   ', null, null, null], null],
    ['nada', [null, null, null, null], null],
  ];
  for (const [que, args, esperada] of casos) {
    const r = await unaFila<{ f: Date | null }>(admin,
      `select negocio._fecha_de_la_cita($1::text, $2::text, $3::text, $4::timestamptz) as f`, args);
    assert.equal(iso(r!.f), esperada, que);
  }

  await enUnEnsayo(async () => {
    const fecha = await campoDe('cita_fecha_de_reunion');
    const meet = await campoDe('cita_link_del_meet');
    const dia = await campoDe('cita_dia_de_reunion');
    const hora = await campoDe('cita_hora_de_reunion');
    const a = await unLead('a', { [fecha]: 'miércoles, 9 de septiembre de 2026 15:00', [meet]: 'https://meet.google.com/abc-516' });
    let f = await inputs(a.id);
    soloEstas(f, { cita_fecha_de_reunion: 'miércoles, 9 de septiembre de 2026 15:00', cita_link_del_meet: 'https://meet.google.com/abc-516' });
    assert.equal(iso(f!.cita_el), A_LAS_3);
    // Reagendada: cita_el sigue al texto; ilegible, null (el texto queda).
    await cambiar(a.id, { [fecha]: 'jueves, 10 de septiembre de 2026 10:00', [meet]: 'https://meet.google.com/abc-516' });
    assert.equal(iso((await inputs(a.id))!.cita_el), '2026-09-10T15:00:00.000Z');
    await cambiar(a.id, { [fecha]: 'por confirmar' });
    f = await inputs(a.id);
    assert.equal(f!.cita_fecha_de_reunion, 'por confirmar');
    assert.equal(f!.cita_el, null);
    // El día y la hora sueltos.
    const b = await unLead('b', { [dia]: '9 de septiembre de 2026', [hora]: '3:00 PM' });
    assert.equal(iso((await inputs(b.id))!.cita_el), A_LAS_3);
    // La fecha se lee una vez: si el texto de la cita no cambia, otro cambio del contacto no la vuelve a leer (una cita
    // escrita sin año no salta de año meses después). Se marca a mano para ver que nadie la recalcula.
    await admin.query(`update negocio.inputs_de_los_agentes set cita_el = '2030-01-01T00:00:00Z' where contacto_id = $1`, [b.id]);
    await cambiar(b.id, { [dia]: '9 de septiembre de 2026', [hora]: '3:00 PM', [meet]: 'https://meet.google.com/otro-516' });
    f = await inputs(b.id);
    assert.equal(f!.cita_link_del_meet, 'https://meet.google.com/otro-516', 'control: el cambio llegó');
    assert.equal(iso(f!.cita_el), '2030-01-01T00:00:00.000Z', 'el texto de la cita no cambió y la fecha se volvió a leer');
    // Cambia la hora: ahora sí se lee de nuevo.
    await cambiar(b.id, { [dia]: '9 de septiembre de 2026', [hora]: '4:00 PM', [meet]: 'https://meet.google.com/otro-516' });
    assert.equal(iso((await inputs(b.id))!.cita_el), '2026-09-09T21:00:00.000Z');
  });
});

test('7 · aislamiento: otra organización y otra cuenta no ven la fila, y el disparador corre como el inquilino', async () => {
  await enUnEnsayo(async () => {
    const tipo = await campoDe('formulario_tipo_de_negocio');
    const a = await unLead('a', { [tipo]: 'Agencia de ARIA' });
    const cuantas = (ids: string[]) => filas<{ n: number }>(admin,
      `select count(*)::int as n from negocio.inputs_de_los_agentes where contacto_id = any($1::uuid[])`, [ids]);
    assert.equal((await comoInquilino(aria.org, () => cuantas([a.id])))[0]!.n, 1, 'el inquilino de ARIA no ve su fila');
    assert.equal((await comoInquilino(randomUUID(), () => cuantas([a.id])))[0]!.n, 0, 'otra organización ve los inputs de ARIA');
    assert.equal((await comoInquilino(aria.org, () => cuantas([a.id]), randomUUID()))[0]!.n, 0,
      'otra cuenta de la organización ve los inputs de esta cuenta');

    // La sincronización escribe el contacto como el inquilino: el disparador también.
    const otra = await unaOrganizacion('inquilino');
    const clientes = await campoDe('setter_clientes_activos', { donde: otra });
    const ghl = `ghl-516-inq-${randomUUID().slice(0, 8)}`;
    const b = await comoInquilino(otra.org, () => unaFila<{ id: string }>(admin,
      `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, campos_del_crm)
       values ($1, $2, $3, 'Lead del inquilino', $4::jsonb) returning id`,
      [otra.org, otra.cuenta, ghl, JSON.stringify({ [clientes]: '20' })]));
    soloEstas(await inputs(b!.id), { setter_clientes_activos: '20' });
    assert.equal((await comoInquilino(otra.org, () => cuantas([b!.id])))[0]!.n, 1);
    assert.equal((await comoInquilino(aria.org, () => cuantas([b!.id])))[0]!.n, 0, 'ARIA ve los inputs de otra organización');
  });
});

test('8 · el expediente trae la sección inputs y la empresa en la identidad', async () => {
  const vista = (await filas<{ c: string }>(admin, `select column_name as c from information_schema.columns
    where table_schema = 'negocio' and table_name = 'expediente_del_lead' order by ordinal_position`)).map((x) => x.c);
  assert.equal(vista.at(-1), 'inputs', 'la sección inputs no está al final del expediente');

  await enUnEnsayo(async () => {
    const tipo = await campoDe('setter_tipo_de_negocio');
    const a = await unLead('a', { [tipo]: 'Agencia de contenidos' }, { cuadrante: 'financia', empresa: 'Agencia Norte 516' });
    const sinNada = await unLead('nada');
    const ex = await comoInquilino(aria.org, () => filas<{ contacto_id: string; identidad: any; inputs: any }>(admin,
      `select contacto_id, identidad, inputs from negocio.expediente_del_lead where contacto_id = any($1::uuid[])`, [[a.id, sinNada.id]]));
    const deA = ex.find((x) => x.contacto_id === a.id);
    assert.ok(deA, 'el inquilino no ve el expediente');
    assert.equal(deA.identidad.empresa, 'Agencia Norte 516');
    assert.deepEqual(Object.keys(deA.inputs).sort(),
      [...CATALOGO.keys(), 'cuadrante_de_clasificacion', 'cita_el', 'cita_zona', 'cita_zona_del_lead', 'creado_el', 'actualizado_el'].sort(),
      'la sección inputs no trae las columnas (con los nulos) o trae las claves del lead');
    assert.equal(deA.inputs.setter_tipo_de_negocio, 'Agencia de contenidos');
    assert.equal(deA.inputs.cuadrante_de_clasificacion, 'financia');
    assert.equal(deA.inputs.formulario_tipo_de_negocio, null);
    const deNada = ex.find((x) => x.contacto_id === sinNada.id);
    assert.ok(deNada);
    assert.equal(deNada.inputs, null, 'un lead sin inputs trae una sección');
    assert.equal(deNada.identidad.empresa, undefined);

    // Por agentes.expediente, como lo pide el Sales Assistant.
    const ex2 = await comoElMcp(async () => {
      const c = await abrir('sales_assistant', a.ghl);
      return j(`select agentes.expediente($1, '{identidad,inputs}') as r`, [c.corrida_id]);
    });
    assert.deepEqual(Object.keys(ex2).sort(), ['contacto_id', 'ghl_contact_id', 'identidad', 'inputs']);
    assert.equal(ex2.inputs.setter_tipo_de_negocio, 'Agencia de contenidos');
    assert.equal(ex2.identidad.empresa, 'Agencia Norte 516');
    assert.equal(ex2.inputs.org_id, undefined);
  });
});

test('9 · el Sales Assistant corre con lo que haya, y no sin nada', async () => {
  await enUnEnsayo(async () => {
    const setter = await campoDe('setter_cuanto_paga_el_cliente');
    const fechaDeLaCita = await campoDe('cita_fecha_de_reunion');

    // Sin nada: faltantes lo dice y la ficha falla la corrida.
    const nada = await unLead('nada');
    const s0 = await comoElMcp(() => abrir('sales_assistant', nada.ghl));
    assert.ok(s0.faltantes.includes('inputs_del_lead'), JSON.stringify(s0.faltantes));
    assert.match(s0.siguiente, new RegExp(`agentes\\.expediente\\('${s0.corrida_id}'`));
    assert.match(s0.siguiente, /inputs/);
    assert.doesNotMatch(s0.siguiente, /agendamiento|registrar_/, 'el «siguiente» todavía nombra el agendamiento o un registro');
    const r0 = await comoElMcp(() => guardar(s0.corrida_id, '<p>sin nada</p>'));
    assert.deepEqual([r0.ok, r0.estado], [false, 'fallida'], JSON.stringify(r0));
    assert.match(JSON.stringify(r0.errores), /sin_inputs/);
    const c0 = await corrida(s0.corrida_id);
    assert.equal(c0!.estado, 'fallida');
    assert.match(c0!.ultimo_error ?? '', /^sin_inputs/);
    assert.equal(await respuestas(nada.id), undefined, 'sin inputs quedó una ficha');

    // Sólo el cuadrante: alcanza.
    const cuadrante = await unLead('cuadrante', {}, { cuadrante: 'valida' });
    const s1 = await comoElMcp(() => abrir('sales_assistant', cuadrante.ghl));
    assert.ok(!s1.faltantes.includes('inputs_del_lead'), 'con el cuadrante, faltan inputs');
    const r1 = await comoElMcp(() => guardar(s1.corrida_id, '<p>con el cuadrante</p>'));
    assert.equal(r1.ok, true, JSON.stringify(r1));
    assert.match((await respuestas(cuadrante.id))!.sales_assistant_ficha_de_lead_1, /con el cuadrante/);

    // Sólo el setter: alcanza.
    const soloSetter = await unLead('setter', { [setter]: '1.500 al mes' });
    const s2 = await comoElMcp(() => abrir('sales_assistant', soloSetter.ghl));
    assert.deepEqual(s2.faltantes, []);
    assert.equal((await comoElMcp(() => guardar(s2.corrida_id, '<p>con el setter</p>'))).ok, true);

    // Sólo la cita: no cuenta.
    const soloCita = await unLead('cita', { [fechaDeLaCita]: 'miércoles, 9 de septiembre de 2026 15:00' });
    assert.ok(await inputs(soloCita.id), 'la cita no creó la fila');
    const s3 = await comoElMcp(() => abrir('sales_assistant', soloCita.ghl));
    assert.ok(s3.faltantes.includes('inputs_del_lead'), 'la cita sola cuenta como input');
    const r3 = await comoElMcp(() => guardar(s3.corrida_id, '<p>sólo la cita</p>'));
    assert.deepEqual([r3.ok, r3.estado], [false, 'fallida']);
    assert.equal((await corrida(s3.corrida_id))!.estado, 'fallida');

    // Sólo la atribución (133): se guarda, pero tampoco cuenta.
    const anuncio = await campoDe('atribucion_utm_content_anuncio');
    const fuente = await campoDe('atribucion_utm_source');
    const soloAnuncio = await unLead('anuncio', { [anuncio]: 'agendamiento - yaping', [fuente]: 'fb_ad' });
    soloEstas(await inputs(soloAnuncio.id), { atribucion_utm_content_anuncio: 'agendamiento - yaping', atribucion_utm_source: 'fb_ad' });
    const s3b = await comoElMcp(() => abrir('sales_assistant', soloAnuncio.ghl));
    assert.ok(s3b.faltantes.includes('inputs_del_lead'), 'la atribución sola cuenta como input');
    // Y con el setter, el anuncio viaja en el expediente.
    await cambiar(soloAnuncio.id, { [anuncio]: 'agendamiento - yaping', [setter]: '1.500 al mes' });
    const exp = await comoElMcp(() => unaFila<{ e: any }>(admin, `select agentes.expediente($1, '{inputs}') as e`, [s3b.corrida_id]));
    assert.equal(exp!.e.inputs.atribucion_utm_content_anuncio, 'agendamiento - yaping');
    assert.equal(exp!.e.inputs.atribucion_utm_source, null, 'la fuente que se borró del contacto quedó');

    // Los inputs que llegan después de abrir sí cuentan: guardar vuelve a mirar.
    const tarde = await unLead('tarde');
    const s4 = await comoElMcp(() => abrir('sales_assistant', tarde.ghl));
    assert.ok(s4.faltantes.includes('inputs_del_lead'));
    await cambiar(tarde.id, { [setter]: '2 mil al mes' });
    assert.equal((await comoElMcp(() => guardar(s4.corrida_id, '<p>llegó después</p>'))).ok, true);

    // Sin el lead en la base, falta el lead (no los inputs, que no se pueden mirar).
    const s5 = await comoElMcp(() => abrir('sales_assistant', `ghl-516-nuevo-${randomUUID().slice(0, 8)}`));
    assert.deepEqual(s5.faltantes, ['contacto_en_la_base']);
  });
});

test('10 · el Triage retirado y el agendamiento de la 127 fuera', async () => {
  const agentes = await filas<{ clave: string; vigente: boolean; disparadores: string[] }>(admin,
    `select clave, vigente, disparadores from catalogo.agentes where clave in ('triage', 'sales_assistant') order by clave`);
  assert.deepEqual(agentes.map((a) => [a.clave, a.vigente]), [['sales_assistant', true], ['triage', false]]);
  assert.deepEqual(agentes[0]!.disparadores, ['cita_agendada'], 'el Sales Assistant tiene otro disparador que la cita');
  // 134: la salida del Triage, su columna y registrar_cuadrante ya no existen; el cuadrante vive en los inputs.
  const salida = await unaFila<{ n: number }>(admin,
    `select count(*)::int as n from catalogo.salidas_de_los_agentes where clave = 'triage_cuadrante_de_clasificacion'`);
  assert.equal(salida!.n, 0, 'quedó la salida del Triage');
  const restos = await unaFila<{ columnas: number; salidas: number; funciones: number; triage: number }>(admin,
    `select (select count(*)::int from information_schema.columns where table_schema = 'negocio'
               and table_name in ('respuestas_de_los_agentes', 'respuestas_por_lead') and column_name like '%agendamiento%') as columnas,
            (select count(*)::int from catalogo.salidas_de_los_agentes where clave like '%agendamiento%') as salidas,
            (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'agentes' and p.proname like '%agendamiento%') as funciones,
            (select count(*)::int from information_schema.columns where table_schema = 'negocio'
               and table_name in ('respuestas_de_los_agentes', 'respuestas_por_lead')
               and column_name = 'triage_cuadrante_de_clasificacion') as triage`);
  assert.deepEqual([restos!.columnas, restos!.salidas, restos!.funciones], [0, 0, 0], 'quedó algo del agendamiento');
  assert.equal(restos!.triage, 0, 'quedó la columna del Triage (en la tabla o en la vista)');

  await enUnEnsayo(async () => {
    const a = await unLead('a', {}, { cuadrante: 'prioriza' });
    await comoElMcp(async () => {
      assert.match(await fallaCon('22023', `select agentes.abrir_corrida('triage', $1, $2, $3)`, [LOC, a.ghl, `triage:${randomUUID()}`]),
        /no es un agente/);
    });
  });
});

test('11 · consultar_cuadrante lee contactos.cuadrante, con la organización de la sesión', async () => {
  await enUnEnsayo(async () => {
    const a = await unLead('a', {}, { cuadrante: 'prioriza' });
    const b = await unLead('b');
    const consultar = (org: string, ghl: string) => comoInquilino(org, () => j(`select agentes.consultar_cuadrante($1) as r`, [ghl]));

    const ra = await consultar(aria.org, a.ghl);
    assert.deepEqual(Object.keys(ra).sort(), ['clasificado_el', 'cuadrante', 'ghl_contact_id', 'ok', 'origen']);
    assert.deepEqual([ra.ok, ra.ghl_contact_id, ra.cuadrante, ra.origen], [true, a.ghl, 'prioriza', 'crm']);
    assert.ok(ra.clasificado_el, 'sin la fecha de la clasificación');
    // Lee el vigente: el cambio del CRM se ve enseguida.
    await admin.query(`update negocio.contactos set cuadrante = 'valida' where id = $1`, [a.id]);
    assert.equal((await consultar(aria.org, a.ghl)).cuadrante, 'valida');

    const rb = await consultar(aria.org, b.ghl);
    assert.deepEqual([rb.ok, rb.cuadrante, rb.origen, rb.clasificado_el], [true, null, 'crm', null]);

    const nadie = await consultar(aria.org, `ghl-516-nadie-${randomUUID().slice(0, 8)}`);
    assert.deepEqual([nadie.ok, nadie.cuadrante, nadie.origen], [true, null, undefined]);
    assert.match(nadie.motivo, /no está en la base de esta subcuenta/);
    // Otra organización no ve el lead de ARIA.
    const deOtra = await consultar(randomUUID(), a.ghl);
    assert.equal(deOtra.cuadrante, null, 'otra organización ve el cuadrante de ARIA');
    assert.match(deOtra.motivo, /no está en la base/);

    // Sin la organización de la sesión, no.
    assert.match(await fallaCon('42501', `select agentes.consultar_cuadrante($1)`, [a.ghl]), /ARIA MCP/);
  });
});
