// LAS INSTRUCCIONES Y SKILLS DE LOS AGENTES, EN EL ARIA MCP. Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (Paso 2, 2026-12-07)
//
// El agente del snapshot es un cascarón: pide sus instrucciones al ARIA MCP. El texto vive en la base (la 136) y ARIA
// lo cambia desde el panel, sin redesplegar.
//
//   · al cliente le llega el más específico: la cuenta, si no la organización, si no el base — mutación: ordenar al
//     revés;
//   · borrar el de un cliente vuelve al siguiente — mutación: no filtrar `borrado_el`;
//   · las versiones no se editan ni se borran; restaurar es una versión nueva — mutación: sin el disparador;
//   · dos subidas sobre la misma versión no se pisan — mutación: sin `versionEsperada`;
//   · `leer_instrucciones` entrega por partes y anota la entrega, y `abrir_corrida` sabe qué versión recibió el agente;
//   · el inquilino no lee el método de ARIA — mutación: un `grant select` a app_inquilino;
//   · el panel es sólo de ARIA — mutación: el panel con `mcp.usar`.
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { DOMINIO, leerRespuesta, pedirComo, sesionDe } from '../apoyo/closer.ts';
import { cerrarClientes, conIdentidad } from '../../lib/datos/capa.ts';
import { documentoVigente, partir, restaurar, subirVersion, borrarDocumento, versionEntregada } from '../../lib/mcp/documentos.ts';
import { conLaVersionDeLaCorrida, ejecutarDelServidor } from '../../lib/mcp/instrucciones.ts';
import type { InquilinoDelMcp } from '../../lib/mcp/inquilino.ts';
import { GET as listar, POST as subir } from '../../app/api/panel-mcp/aria/documentos/route.ts';

const SLUG = 'gamma-517';
const AGENTE = 'agente_517';

let admin: Client;
let org: string;
let cuenta: string;
let inquilino: InquilinoDelMcp;
let tokenAria: string;
let tokenAdminCliente: string;

async function limpiar(): Promise<void> {
  await admin.query(`delete from identidad.entregas_de_los_documentos where agente = $1`, [AGENTE]);
  // Las versiones no se borran por el disparador: se lo apaga sólo para limpiar la prueba.
  await admin.query(`alter table identidad.versiones_de_los_documentos disable trigger versiones_inmutables`);
  await admin.query(`delete from identidad.documentos_de_los_agentes where agente = $1`, [AGENTE]);
  await admin.query(`alter table identidad.versiones_de_los_documentos enable trigger versiones_inmutables`);
  await admin.query(`delete from identidad.clientes_de_oauth where nombre = 'GHL 517'`);
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  await admin.query(`delete from identidad.sesiones where usuario_id in (select id from identidad.usuarios where org_id = $1)`, [o.id]);
  await admin.query(`delete from identidad.usuarios where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

const subirA = (contenido: string, alcance: 'base' | 'org' | 'cuenta', versionEsperada: number | null, tipo: 'instrucciones' | 'skill' = 'instrucciones', nombre = 'instrucciones') =>
  conIdentidad((db) =>
    subirVersion(db, {
      agente: AGENTE,
      tipo,
      nombre,
      orgId: alcance === 'base' ? null : org,
      cuentaId: alcance === 'cuenta' ? cuenta : null,
      contenido,
      versionEsperada,
      autor: null,
    }),
  );

before(async () => {
  process.env.DOMINIO_ESPERADO = DOMINIO;
  admin = await conectar('admin');
  await limpiar();
  const o = await unaFila<{ id: string }>(admin, `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Gamma 517', $1, 'America/Lima') returning id`, [SLUG]);
  org = o!.id;
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.cuentas (org_id, nombre, slug, zona_horaria, crm, crm_cuenta_id) values ($1, 'C 517', 'c-517', 'America/Lima', 'ghl', 'loc-517') returning id`,
    [org],
  );
  cuenta = c!.id;
  const u = await unaFila<{ id: string }>(admin, `insert into identidad.usuarios (org_id, nombre) values ($1, 'Admin 517') returning id`, [org]);
  await admin.query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = 'administrador' and org_id is null`, [u!.id]);
  await admin.query(`insert into identidad.clientes_de_oauth (client_id, nombre, redirect_uris, origen) values ('aria_cli_517prueba', 'GHL 517', array['https://app.gohighlevel.com/cb'], 'dcr')`);
  const k = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.conexiones_del_mcp (org_id, cuenta_id, usuario_id, client_id) values ($1, $2, $3, 'aria_cli_517prueba') returning id`,
    [org, cuenta, u!.id],
  );
  inquilino = { conexionId: k!.id, usuarioId: u!.id, orgId: org, cuentaId: cuenta, locationId: 'loc-517', limitado: false, esDeLaPrincipal: false };
  const fundadora = await unaFila<{ id: string }>(admin, `select id from identidad.usuarios where email = 'fundadora@principal.ejemplo'`);
  tokenAria = await sesionDe(fundadora!.id);
  tokenAdminCliente = await sesionDe(u!.id);
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('al cliente le llega el más específico, y borrar el suyo vuelve al siguiente', async () => {
  assert.equal((await subirA('BASE v1', 'base', null)).tipo, 'listo');
  const vigente = () => conIdentidad((db) => documentoVigente(db, AGENTE, 'instrucciones', 'instrucciones', { orgId: org, cuentaId: cuenta }));
  assert.equal((await vigente())?.contenido, 'BASE v1');
  await subirA('EMPRESA v1', 'org', null);
  assert.equal((await vigente())?.contenido, 'EMPRESA v1');
  const deLaCuenta = await subirA('CUENTA v1', 'cuenta', null);
  assert.equal((await vigente())?.alcance, 'cuenta');
  assert.equal((await vigente())?.contenido, 'CUENTA v1');
  // Otra organización no ve el de ésta: ve el base.
  const otra = await conIdentidad((db) => documentoVigente(db, AGENTE, 'instrucciones', 'instrucciones', { orgId: '00000000-0000-4000-8000-000000000517', cuentaId: null }));
  assert.equal(otra?.contenido, 'BASE v1');
  assert.ok(deLaCuenta.tipo === 'listo');
  await conIdentidad((db) => borrarDocumento(db, deLaCuenta.documentoId));
  assert.equal((await vigente())?.contenido, 'EMPRESA v1', 'borrar el de la cuenta no volvió al de la empresa');
});

test('las versiones no se editan; restaurar es una versión nueva; dos subidas no se pisan', async () => {
  const v2 = await subirA('BASE v2', 'base', 1);
  assert.ok(v2.tipo === 'listo' && v2.version === 2);
  const pisada = await subirA('BASE otra', 'base', 1);
  assert.deepEqual(pisada, { tipo: 'conflicto', vigente: 2 });
  await assert.rejects(admin.query(`update identidad.versiones_de_los_documentos set contenido = 'x' where documento_id = $1`, [v2.tipo === 'listo' ? v2.documentoId : '']), /no se editan/);
  const v1 = await unaFila<{ id: string }>(admin, `select id from identidad.versiones_de_los_documentos where documento_id = $1 and numero = 1`, [v2.tipo === 'listo' ? v2.documentoId : '']);
  const r = await conIdentidad((db) => restaurar(db, v1!.id, null));
  assert.ok(r.tipo === 'listo' && r.version === 3);
  const base = await conIdentidad((db) => documentoVigente(db, AGENTE, 'instrucciones', 'instrucciones', { orgId: null, cuentaId: null }));
  assert.equal(base?.contenido, 'BASE v1');
  assert.equal(base?.numero, 3);
});

test('leer_instrucciones entrega por partes, dice las skills y anota la entrega; abrir_corrida sabe qué versión fue', async () => {
  const largo = Array.from({ length: 12 }, (_, i) => `## Sección ${i + 1}\n\n${'Texto de la sección. '.repeat(120)}\n`).join('\n');
  // El de la cuenta ya existe (v1, borrado en la primera prueba): subir la v2 lo vuelve a poner.
  assert.equal((await subirA(largo, 'cuenta', 1)).tipo, 'listo');
  await subirA('# La skill de la ficha', 'base', null, 'skill', 'ficha-517');
  const uno = await conIdentidad((db) => ejecutarDelServidor(db, 'leer_instrucciones', { agente: AGENTE }, inquilino));
  assert.ok(uno.ok, uno.ok ? '' : uno.error);
  const v = uno.valor as { parte: number; de: number; contenido: string; skills: string[]; version: number; version_id: string };
  assert.ok(v.de > 1, 'un documento largo no se partió');
  assert.match(v.contenido, /Parte 1 de \d+\. Antes de seguir, llama leer_instrucciones otra vez con parte = 2/);
  assert.deepEqual(v.skills, ['ficha-517']);
  assert.ok(v.contenido.includes(`parte = 2 y version_id = ${v.version_id}.`), 'el aviso no dice de qué versión es la parte 2');
  const dos = await conIdentidad((db) => ejecutarDelServidor(db, 'leer_instrucciones', { agente: AGENTE, parte: 2, version_id: v.version_id }, inquilino));
  assert.ok(dos.ok);
  assert.equal((dos.valor as { parte: number }).parte, 2);
  // Si ARIA publicó otra versión —o el documento vigente pasó a ser otro, con el MISMO número— mientras el agente
  // leía, no le da la parte 2 de otro texto: que empiece de nuevo.
  const otraVersion = await unaFila<{ id: string }>(
    admin,
    `select v.id from identidad.versiones_de_los_documentos v join identidad.documentos_de_los_agentes d on d.id = v.documento_id
      where d.agente = $1 and d.tipo = 'instrucciones' and d.org_id is null and v.numero = $2`,
    [AGENTE, v.version],
  );
  assert.ok(otraVersion, 'la prueba necesita una versión del base con el mismo número');
  const mezclada = await conIdentidad((db) => ejecutarDelServidor(db, 'leer_instrucciones', { agente: AGENTE, parte: 2, version_id: otraVersion.id }, inquilino));
  assert.equal(mezclada.ok, false);
  assert.match(mezclada.ok ? '' : mezclada.error, /cambiaron mientras las leías/);
  // Desde la parte 2, sin version_id no hay entrega.
  const sinVersion = await conIdentidad((db) => ejecutarDelServidor(db, 'leer_instrucciones', { agente: AGENTE, parte: 2 }, inquilino));
  assert.match(sinVersion.ok ? '' : sinVersion.error, /manda el version_id/);
  // Sin un tope fijo de partes: lo que no existe lo dice el documento.
  const lejos = await conIdentidad((db) => ejecutarDelServidor(db, 'leer_instrucciones', { agente: AGENTE, parte: 500, version_id: v.version_id }, inquilino));
  assert.match(lejos.ok ? '' : lejos.error, /parte\(s\)/);
  const skill = await conIdentidad((db) => ejecutarDelServidor(db, 'leer_skill', { agente: AGENTE, nombre: 'ficha-517' }, inquilino));
  assert.ok(skill.ok && (skill.valor as { contenido: string }).contenido.includes('La skill de la ficha'));
  const nada = await conIdentidad((db) => ejecutarDelServidor(db, 'leer_skill', { agente: AGENTE, nombre: 'no-existe' }, inquilino));
  assert.equal(nada.ok, false);
  const extra = await conIdentidad((db) => ejecutarDelServidor(db, 'leer_instrucciones', { agente: AGENTE, location_id: 'x' }, inquilino));
  assert.equal(extra.ok, false);
  const version = await conIdentidad((db) => versionEntregada(db, inquilino.conexionId, AGENTE));
  assert.equal(version, `instrucciones-cuenta@v${v.version}`);
  // Una conversación más nueva de la misma subcuenta (misma conexión) recibió otra versión: sin decir cuál, la corrida
  // anota la última; diciendo la suya (que ESTA conexión recibió), la suya.
  await admin.query(
    `insert into identidad.entregas_de_los_documentos (conexion_id, version_id, agente, parte, entregada_el) values ($1, $2, $3, 1, now() + interval '1 second')`,
    [inquilino.conexionId, otraVersion.id, AGENTE],
  );
  assert.equal(await conIdentidad((db) => versionEntregada(db, inquilino.conexionId, AGENTE)), `instrucciones@v${v.version}`);
  assert.equal(await conIdentidad((db) => versionEntregada(db, inquilino.conexionId, AGENTE, v.version_id)), `instrucciones-cuenta@v${v.version}`);
  // Una que la conexión nunca recibió no cuenta: queda la última.
  assert.equal(await conIdentidad((db) => versionEntregada(db, inquilino.conexionId, AGENTE, '00000000-0000-4000-8000-000000000517')), `instrucciones@v${v.version}`);
  // Ni una que recibió OTRA conexión (otra subcuenta que copie un version_id real): cada conexión ve lo suyo.
  const baseV1 = await unaFila<{ id: string }>(
    admin,
    `select v.id from identidad.versiones_de_los_documentos v join identidad.documentos_de_los_agentes d on d.id = v.documento_id
      where d.agente = $1 and d.tipo = 'instrucciones' and d.org_id is null and v.numero = 1`,
    [AGENTE],
  );
  await admin.query(`insert into identidad.clientes_de_oauth (client_id, nombre, redirect_uris, origen) values ('aria_cli_517otra', 'GHL 517', array['https://app.gohighlevel.com/cb'], 'dcr')`);
  const otra = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.conexiones_del_mcp (org_id, cuenta_id, usuario_id, client_id) values ($1, $2, $3, 'aria_cli_517otra') returning id`,
    [inquilino.orgId, inquilino.cuentaId, inquilino.usuarioId],
  );
  await admin.query(`insert into identidad.entregas_de_los_documentos (conexion_id, version_id, agente, parte) values ($1, $2, $3, 1)`, [otra!.id, baseV1!.id, AGENTE]);
  assert.equal(await conIdentidad((db) => versionEntregada(db, inquilino.conexionId, AGENTE, baseV1!.id)), `instrucciones@v${v.version}`);
  assert.equal(await conIdentidad((db) => versionEntregada(db, otra!.id, AGENTE)), 'instrucciones@v1');
  // Como la usa abrir_corrida: el version_id dicho (en cualquier caja) gana sobre la última entrega; un texto del agente,
  // no; y sin entregas queda lo suyo.
  const corrida = (version_del_agente: unknown) =>
    conIdentidad((db) => conLaVersionDeLaCorrida(db, inquilino.conexionId, { agente: AGENTE, ghl_contact_id: 'x', version_del_agente }));
  assert.equal((await corrida(v.version_id.toUpperCase())).version_del_agente, `instrucciones-cuenta@v${v.version}`);
  assert.equal((await corrida('instrucciones@v99')).version_del_agente, `instrucciones@v${v.version}`);
  assert.equal((await corrida(null)).version_del_agente, `instrucciones@v${v.version}`);
  const sinEntregas = await conIdentidad((db) => conLaVersionDeLaCorrida(db, inquilino.conexionId, { agente: 'otro_517', version_del_agente: 'lo-mio' }));
  assert.equal(sinEntregas.version_del_agente, 'lo-mio');
  // Un version_id en mayúsculas es el mismo.
  const mayus = await conIdentidad((db) => ejecutarDelServidor(db, 'leer_instrucciones', { agente: AGENTE, parte: 2, version_id: v.version_id.toUpperCase() }, inquilino));
  assert.ok(mayus.ok, mayus.ok ? '' : mayus.error);
});

test('partir no pierde texto ni pasa el tope', () => {
  const texto = Array.from({ length: 30 }, (_, i) => `## T${i}\n\n${'línea con «comillas» y "dobles" '.repeat(40)}\n`).join('\n');
  const partes = partir(texto, 5_000);
  assert.ok(partes.length > 1);
  assert.equal(partes.join(''), texto, 'al partir se perdió o se duplicó texto');
  for (const p of partes) assert.ok(JSON.stringify(p).length <= 5_000, `una parte mide ${JSON.stringify(p).length}`);
});

test('el inquilino no lee el método de ARIA', async () => {
  await admin.query('begin');
  try {
    await admin.query('set local role app_inquilino');
    await assert.rejects(admin.query('select count(*) from identidad.documentos_de_los_agentes'), /permission denied|permiso/);
  } finally {
    await admin.query('rollback');
  }
});

test('el panel de documentos es sólo de ARIA', async () => {
  const deAria = await leerRespuesta<{ agentes: unknown[]; documentos: unknown[] }>(await listar(pedirComo('/api/panel-mcp/aria/documentos', tokenAria)));
  assert.equal(deAria.estado, 200, JSON.stringify(deAria.cuerpo));
  assert.ok(Array.isArray(deAria.cuerpo.documentos));
  const delCliente = await listar(pedirComo('/api/panel-mcp/aria/documentos', tokenAdminCliente));
  assert.equal(delCliente.status, 403);
  const subida = await subir(
    pedirComo('/api/panel-mcp/aria/documentos', tokenAdminCliente, {
      metodo: 'POST',
      cuerpo: { agente: AGENTE, tipo: 'instrucciones', nombre: 'instrucciones', alcance: 'base', contenido: 'del cliente', versionEsperada: null },
    }),
  );
  assert.equal(subida.status, 403, 'un administrador de un cliente subió instrucciones');
});
