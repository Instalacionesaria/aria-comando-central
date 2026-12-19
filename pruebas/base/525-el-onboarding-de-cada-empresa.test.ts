// EL ONBOARDING DE CADA EMPRESA (142, tanda F del nivel 2). Tipo: Base.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (2026-12-17)
//
// Decisión del usuario: cada empresa tiene su propia página de onboarding en la plataforma, en lugar de welcome.ariaia.com
// y el n8n de Walter. Al enviarla, la plataforma guarda las respuestas y la ficha de cliente 2, escribe los campos del
// contacto en la subcuenta de ESA empresa (por fieldKey, que viene en el snapshot) y SUMA `research-iniciar`.
//
//   · el token del enlace: lleva empresa, cuenta y contacto, vence, y un token cambiado no vale — mutación: no comparar
//     la firma, o no mirar el vencimiento (desde la tanda G es el de la activación del Welcome; la ruta, en la 529);
//   · sólo empresas y cuentas activas (la condición del MCP) — mutación: no mirarlo;
//   · desde la tanda G, el destino (empresa, cuenta, lead) llega del vínculo de la sesión (la 530 prueba la ruta), y
//     enviado queda en solo lectura: ni un borrador ni un reenvío lo cambian hasta que la empresa lo reabre;
//   · enviar valida las obligatorias de TODOS los pasos (welcome sólo el último) — mutación: validar un paso; y dice lo
//     que no pudo leer («Otra» sin código, un número con letras) en lugar de descartarlo;
//   · enviar guarda ANTES de escribir en GHL, escribe los campos por fieldKey y en la forma de su tipo (número con
//     separador de miles, lista, texto), y la etiqueta va DESPUÉS de los campos — mutación: la etiqueta primero, o los
//     campos por nombre;
//   · una pregunta oculta por su condición no se envía — mutación: no filtrar las ocultas;
//   · un borrador no pisa un envío;
//   · reabierto, un reenvío seguido no toca GHL; uno después vacía en GHL lo borrado, NO vuelve a poner la etiqueta y
//     vuelve a solo lectura — mutación: sin la toma atómica, o etiquetar siempre;
//   · un campo rechazado o un corte pasajero no dejan al cliente sin su Research (la etiqueta va igual, con un reintento);
//   · `leer_ficha_de_cliente_2` lee el onboarding de la empresa (y ya no es sólo de ARIA);
//   · `abrir_corrida` del Brief lleva el enlace de onboarding del lead (ARIA: welcome.ariaia.com).
// ═══════════════════════════════════════════════════════════════════════════════

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { conectar, cerrarTodo, unaFila } from '../apoyo/conexiones.ts';
import { cerrarClientes } from '../../lib/datos/capa.ts';
import { cifrar } from '../../lib/credenciales/cifrado.ts';
import { conOrganizacion } from '../../lib/datos/contexto.ts';
import { ambitoDeUnCliente } from '../../lib/negocio/ambitoDelCliente.ts';
import { DIAS_DE_VIGENCIA, leerElToken, tokenDelOnboarding } from '../../lib/onboarding/token.ts';
import {
  abrirElOnboarding,
  enviarElOnboarding,
  guardarElBorrador,
  reabrirElOnboarding,
  ETIQUETA_DEL_RESEARCH,
} from '../../lib/onboarding/enviar.ts';
import { ONBOARDING_DE_ARIA, enlaceDelOnboardingDeLaCorrida } from '../../lib/onboarding/enlaceDelExpediente.ts';

const SLUG = 'mu-525';
const LOCATION = 'loc525AbCdEfGhIjKlMn';
let admin: Client;
let org: string;
let cuenta: string;
let lead: string;
let lead2: string;
let ids = { rubro: '', facturacion: '', canales: '', obstaculo: '', tiempoRespuesta: '', fuente: '' };
const GHL_LEAD = 'ghl525LeadAbCdEf';

/** El destino de un lead de esta empresa: lo que `/api/welcome` saca del vínculo de la sesión. */
const destino = (contactoId: string) => ({ orgId: org, cuentaId: cuenta, contactoId });

async function limpiar(): Promise<void> {
  const o = await unaFila<{ id: string }>(admin, `select id from identidad.organizaciones where slug = $1`, [SLUG]);
  if (!o) return;
  for (const tabla of ['onboardings', 'corridas_de_agente', 'contactos', 'campos_del_crm', 'carpetas_del_crm']) {
    await admin.query(`delete from negocio.${tabla} where org_id = $1`, [o.id]);
  }
  await admin.query(`delete from identidad.organizaciones_credenciales where org_id = $1`, [o.id]);
  await admin.query(`delete from identidad.organizaciones where id = $1`, [o.id]);
}

/** Un campo personalizado de la cuenta con su fieldKey y su tipo, como lo trae el snapshot. */
async function campo(clave: string, tipo: string): Promise<string> {
  const id = `c525${clave.replace(/_/g, '').slice(0, 14)}${randomUUID().slice(0, 4)}`;
  await admin.query(
    `insert into negocio.campos_del_crm (org_id, cuenta_id, campo_id, nombre, carpeta_id, tipo, posicion, clave)
     values ($1, $2, $3, $4, 'carpeta-525', $5, 1, $6)`,
    [org, cuenta, id, clave, tipo, `contact.${clave}`],
  );
  return id;
}

/** Las respuestas mínimas para pasar las obligatorias de los 5 pasos. */
function completas(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    nombre: 'Comprador 525',
    empresa: 'Negocio 525',
    email: 'comprador525@ejemplo.test',
    telefono: '+51 999 000 525',
    pais_ciudad: 'Lima, Perú',
    brief_rubro: 'Salud y clínicas',
    brief_que_vendes: 'Implantes dentales en Lima.',
    brief_como_compra: 'Después de una cita, llamada o visita',
    brief_moneda: 'USD',
    brief_facturacion_actual: '4000',
    brief_leads_mes: '10',
    brief_clientes_nuevos_mes: '1',
    brief_meta_facturacion: '10000',
    nicho_modo: 'Sí, tengo uno',
    nicho_detalle: 'Clínicas dentales de implantes',
    mercado_pais: 'Perú',
    mercado_ciudad: 'Lima',
    oferta_tipo: 'Un sistema de captación, respuesta y agendamiento con IA con tu marca',
    ...extra,
  };
}

before(async () => {
  admin = await conectar('admin');
  await limpiar();
  const o = await unaFila<{ id: string }>(
    admin,
    `insert into identidad.organizaciones (nombre, slug, zona_horaria) values ('Mu 525', $1, 'America/Lima') returning id`,
    [SLUG],
  );
  assert.ok(o);
  org = o.id;
  const c = await unaFila<{ id: string }>(admin, `select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org]);
  assert.ok(c);
  cuenta = c.id;
  await admin.query(`update identidad.cuentas set crm = 'ghl', crm_cuenta_id = $2 where id = $1`, [cuenta, LOCATION]);
  await admin.query(
    `insert into identidad.organizaciones_credenciales (org_id, crm_token_cifrado, crm_estado, crm_cuenta_id) values ($1, $2, 'activa', $3)`,
    [org, cifrar('pit-525'), LOCATION],
  );
  await admin.query(
    `insert into negocio.carpetas_del_crm (org_id, cuenta_id, carpeta_id, nombre) values ($1, $2, 'carpeta-525', 'Prueba 525')`,
    [org, cuenta],
  );
  const l = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email) values ($1, $2, $3, 'Comprador 525', 'comprador525@ejemplo.test') returning id`,
    [org, cuenta, GHL_LEAD],
  );
  assert.ok(l);
  lead = l.id;
  const l2 = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre) values ($1, $2, 'ghl525LeadDos', 'Comprador Dos') returning id`,
    [org, cuenta],
  );
  assert.ok(l2);
  lead2 = l2.id;
});

after(async () => {
  try {
    await limpiar();
  } finally {
    await cerrarTodo();
    await cerrarClientes();
  }
});

test('el token lleva empresa, cuenta y contacto, vence, y uno cambiado no vale', async () => {
  const token = tokenDelOnboarding({ orgId: org, cuentaId: cuenta, contactoId: lead });
  assert.deepEqual(leerElToken(token), { orgId: org, cuentaId: cuenta, contactoId: lead });
  const partes = token.split('.');
  assert.equal(partes.length, 5);
  const otro = tokenDelOnboarding({ orgId: org, cuentaId: cuenta, contactoId: randomUUID() }).split('.');
  // El contacto de otro con la firma de éste: no vale.
  assert.equal(leerElToken([partes[0], partes[1], otro[2], partes[3], partes[4]].join('.')), null);
  assert.equal(leerElToken(`${token}x`), null);
  assert.equal(leerElToken('basura'), null);
  // Vence a los DIAS_DE_VIGENCIA; y uno «emitido» en el futuro tampoco abre.
  const dia = 86_400_000;
  assert.ok(leerElToken(token, new Date(Date.now() + (DIAS_DE_VIGENCIA - 1) * dia)), 'venció antes de tiempo');
  assert.equal(leerElToken(token, new Date(Date.now() + (DIAS_DE_VIGENCIA + 2) * dia)), null, 'un enlace vencido abrió');
  const delFuturo = tokenDelOnboarding({ orgId: org, cuentaId: cuenta, contactoId: lead }, new Date(Date.now() + 10 * dia));
  assert.equal(leerElToken(delFuturo), null);
});

test('abrir trae el nombre del lead, un borrador se retoma, y una empresa inactiva no abre (ni guarda ni envía)', async () => {
  const d = destino(lead);
  const abierto = await abrirElOnboarding(d);
  assert.equal(abierto?.nombreDelLead, 'Comprador 525');
  // Lo que ya se sabe se ofrece para confirmar, no como respuesta (tanda G).
  assert.equal(abierto?.prerelleno.email, 'comprador525@ejemplo.test', 'no se ofreció el correo que ya se sabe');
  assert.equal(abierto?.respuestas.email, undefined, 'el correo del contacto pasó por respuesta sin que el comprador lo confirmara');
  assert.equal(abierto?.soloLectura, false);
  assert.equal(await guardarElBorrador(d, { brief_rubro: 'Educación' }), 'guardado');
  assert.equal((await abrirElOnboarding(d))?.respuestas.brief_rubro, 'Educación');

  // La misma condición que el MCP: empresa activa y cuenta activa.
  await admin.query(`update identidad.organizaciones set activa = false where id = $1`, [org]);
  try {
    assert.equal(await abrirElOnboarding(d), null, 'una empresa dada de baja abrió su onboarding');
    assert.equal(await guardarElBorrador(d, { brief_rubro: 'Bienestar' }), 'no_existe');
    const r = await enviarElOnboarding(d, completas(), { escribir: async () => assert.fail('escribió'), etiquetar: async () => assert.fail('etiquetó') });
    assert.equal(r.tipo, 'no_existe');
  } finally {
    await admin.query(`update identidad.organizaciones set activa = true where id = $1`, [org]);
  }
});

test('enviar valida TODOS los pasos, y dice qué no pudo leer', async () => {
  const token = destino(lead);
  const nunca = { escribir: async () => assert.fail('escribió en GHL'), etiquetar: async () => assert.fail('etiquetó') };
  const sinLeads = completas();
  delete sinLeads.brief_leads_mes; // obligatoria del paso 3
  const r = await enviarElOnboarding(token, sinLeads, nunca);
  assert.ok(r.tipo === 'invalido' && r.errores.brief_leads_mes, 'una obligatoria del paso 3 no se exigió');

  // «Otra» sin su código no es una moneda; un número con letras no se descarta en silencio.
  const r2 = await enviarElOnboarding(token, completas({ brief_moneda: 'Otra', brief_ticket_entrada: 'unos mil' }), nunca);
  assert.ok(r2.tipo === 'invalido');
  assert.match(r2.tipo === 'invalido' ? (r2.errores.brief_moneda ?? '') : '', /código de 3 letras/);
  assert.match(r2.tipo === 'invalido' ? (r2.errores.brief_ticket_entrada ?? '') : '', /sólo el número/);
});

test('enviar guarda primero, escribe los campos por fieldKey y en su tipo, y la etiqueta después', async () => {
  const token = destino(lead);
  ids = {
    rubro: await campo('brief_rubro', 'SINGLE_OPTIONS'),
    facturacion: await campo('brief_facturacion_actual', 'NUMERICAL'),
    canales: await campo('brief_canales', 'MULTIPLE_OPTIONS'),
    obstaculo: await campo('brief_obstaculo', 'LARGE_TEXT'),
    tiempoRespuesta: await campo('brief_tiempo_respuesta', 'SINGLE_OPTIONS'),
    fuente: await campo('brief_fuente', 'TEXT'),
  };
  const orden: string[] = [];
  let campos: { id: string; valor: unknown }[] = [];
  const r = await enviarElOnboarding(
    token,
    completas({
      brief_canales: ['Publicidad pagada', 'Boca a boca o referidos', 'no es una opción'],
      brief_obstaculo: 'Dependo de referidos.',
      // Con separador de miles, como lo escribe una persona.
      brief_facturacion_actual: '12.000',
      // La 24 se oculta con «Nadie en particular»: aunque venga respondida, no viaja.
      brief_quien_responde: 'Nadie en particular',
      brief_tiempo_respuesta: 'El mismo día',
    }),
    {
      escribir: async (acceso, contacto, cs) => {
        // Cuando se escribe en GHL, la ficha ya está en la base: el Research la encuentra.
        const f = await unaFila<{ enviado_el: Date | null }>(admin, `select enviado_el from negocio.onboardings where contacto_id = $1`, [lead]);
        assert.ok(f?.enviado_el, 'se escribió en GHL antes de guardar en la base');
        assert.equal(acceso.token, 'pit-525');
        assert.equal(contacto, GHL_LEAD);
        orden.push('campos');
        campos = cs.map((c) => ({ id: c.id, valor: c.valor }));
        return { tipo: 'datos', datos: { escritos: cs.length } };
      },
      etiquetar: async (_acceso, contacto, etiquetas) => {
        orden.push(`etiqueta:${etiquetas.join(',')}:${contacto}`);
        return { tipo: 'datos', datos: { puestas: etiquetas.length } };
      },
    },
  );
  assert.deepEqual(r, { tipo: 'enviado', ghl: 'escrito', sinCampo: r.tipo === 'enviado' ? r.sinCampo : [] });
  assert.deepEqual(orden, ['campos', `etiqueta:${ETIQUETA_DEL_RESEARCH}:${GHL_LEAD}`], 'la etiqueta no fue después de los campos');
  const porId = new Map(campos.map((c) => [c.id, c.valor]));
  assert.equal(porId.get(ids.rubro), 'Salud y clínicas');
  assert.equal(porId.get(ids.facturacion), 12000, 'un campo numérico no fue como número, o se leyó mal el separador de miles');
  assert.deepEqual(porId.get(ids.canales), ['Publicidad pagada', 'Boca a boca o referidos'], 'la lista no fue lista, o pasó una opción inventada');
  assert.equal(porId.get(ids.obstaculo), 'Dependo de referidos.');
  assert.equal(porId.has(ids.tiempoRespuesta), false, 'viajó una pregunta oculta por su condición');
  assert.equal(porId.get(ids.fuente), 'onboarding de la plataforma');

  const fila = await unaFila<{ ficha_html: string; en_ghl: { resultado: string; etiqueta: string } }>(
    admin,
    `select ficha_html, en_ghl from negocio.onboardings where contacto_id = $1`,
    [lead],
  );
  assert.match(fila?.ficha_html ?? '', /Negocio 525/);
  // La ficha 2 sale por reglas (G4), con la marca de la empresa que le vendió (`Mu 525`), no la de ARIA.
  assert.match(fila?.ficha_html ?? '', /<title>Ficha de cliente 2 · Comprador 525 · Mu 525<\/title>/);
  assert.match(fila?.ficha_html ?? '', /armada por reglas/);
  assert.match(fila?.ficha_html ?? '', /Arranca en (Foundations|Grow|Sales|Scale)/);
  assert.match(fila?.ficha_html ?? '', /Dependo de referidos/);
  assert.match(fila?.ficha_html ?? '', /\(en USD\)/, 'la ficha no dice en qué moneda están los montos');
  assert.doesNotMatch(fila?.ficha_html ?? '', /\{moneda\}/);
  assert.equal(fila?.en_ghl.resultado, 'escrito');
  assert.equal(fila?.en_ghl.etiqueta, 'puesta');

  // Enviado, queda en solo lectura: un borrador no lo pisa, y abrirlo lo dice (sin prerrelleno: ya es lo suyo).
  assert.equal(await guardarElBorrador(token, { brief_rubro: 'Educación' }), 'solo_lectura');
  const despues = await unaFila<{ r: string }>(admin, `select respuestas->>'brief_rubro' as r from negocio.onboardings where contacto_id = $1`, [lead]);
  assert.equal(despues?.r, 'Salud y clínicas', 'un borrador pisó lo enviado');
  const abierto = await abrirElOnboarding(token);
  assert.equal(abierto?.soloLectura, true);
  assert.equal(abierto?.enviado, true);
  assert.deepEqual(abierto?.prerelleno, {});
});

test('reabierto, un reenvío seguido no toca GHL; uno después corrige, vacía lo borrado y no vuelve a disparar el Research', async () => {
  const token = destino(lead);
  const nunca = { escribir: async () => assert.fail('un reenvío sin reabrir escribió en GHL'), etiquetar: async () => assert.fail('etiquetó') };
  // Sin reabrir, no se reenvía: solo lectura.
  assert.deepEqual(await enviarElOnboarding(token, completas({ brief_obstaculo: 'Otra cosa.' }), nunca, new Date(Date.now() + 120_000)), { tipo: 'solo_lectura' });
  // La empresa lo reabre (una vez: la segunda no hace nada).
  const ambito = ambitoDeUnCliente(org, cuenta);
  assert.equal(await conOrganizacion(ambito, () => reabrirElOnboarding(lead)), 'reabierto');
  assert.equal(await conOrganizacion(ambito, () => reabrirElOnboarding(lead)), 'nada_que_reabrir');
  assert.equal((await abrirElOnboarding(token))?.soloLectura, false, 'reabierto, sigue en solo lectura');
  const seguido = await enviarElOnboarding(
    token,
    completas({ brief_obstaculo: 'Otra cosa.' }),
    { escribir: async () => assert.fail('un reenvío seguido escribió en GHL'), etiquetar: async () => assert.fail('un reenvío seguido etiquetó') },
    new Date(Date.now() + 10_000),
  );
  assert.equal(seguido.tipo, 'muy_seguido');
  const sinCambio = await unaFila<{ o: string }>(admin, `select respuestas->>'brief_obstaculo' as o from negocio.onboardings where contacto_id = $1`, [lead]);
  assert.equal(sinCambio?.o, 'Dependo de referidos.', 'un reenvío seguido pisó las respuestas');

  const orden: string[] = [];
  let campos: { id: string; valor: unknown }[] = [];
  const r = await enviarElOnboarding(
    token,
    completas(), // sin obstáculo ni canales: se borraron
    {
      escribir: async (_a, _c, cs) => {
        orden.push('campos');
        campos = cs.map((c) => ({ id: c.id, valor: c.valor }));
        return { tipo: 'datos', datos: { escritos: cs.length } };
      },
      etiquetar: async () => {
        orden.push('etiqueta');
        return { tipo: 'datos', datos: { puestas: 1 } };
      },
    },
    new Date(Date.now() + 120_000),
  );
  assert.equal(r.tipo === 'enviado' ? r.ghl : r.tipo, 'escrito');
  assert.deepEqual(orden, ['campos'], 'un reenvío volvió a disparar el Research');
  const porId = new Map(campos.map((c) => [c.id, c.valor]));
  assert.equal(porId.get(ids.obstaculo), '', 'lo que se borró quedó en GHL con el valor viejo');
  assert.deepEqual(porId.get(ids.canales), []);
  const fila = await unaFila<{ en_ghl: { etiqueta: string }; o: string | null }>(
    admin,
    `select en_ghl, respuestas->>'brief_obstaculo' as o from negocio.onboardings where contacto_id = $1`,
    [lead],
  );
  assert.equal(fila?.o, null, 'el reenvío no guardó la última versión');
  assert.equal(fila?.en_ghl.etiqueta, 'puesta', 'se perdió que el Research ya se disparó');
  assert.equal((fila?.en_ghl as Record<string, unknown>).reabierto_el, undefined, 'el reenvío no volvió a solo lectura');
  assert.equal((await abrirElOnboarding(token))?.soloLectura, true);
});

test('si GHL rechaza los campos, la etiqueta va igual (con un reintento) y el fallo queda anotado', async () => {
  const token = destino(lead2);
  const orden: string[] = [];
  const r = await enviarElOnboarding(token, completas({ brief_obstaculo: 'Segundo lead.' }), {
    escribir: async () => {
      orden.push('campos');
      return { tipo: 'fallo', fallo: { motivo: 'rechazo', estado: 422 } } as never;
    },
    etiquetar: async () => {
      orden.push('etiqueta');
      // La primera vez, un corte pasajero.
      return orden.filter((x) => x === 'etiqueta').length === 1
        ? ({ tipo: 'fallo', fallo: { motivo: 'saturado', estado: 429 } } as never)
        : { tipo: 'datos', datos: { puestas: 1 } };
    },
  });
  assert.equal(r.tipo === 'enviado' ? r.ghl : r.tipo, 'fallo');
  assert.deepEqual(orden, ['campos', 'etiqueta', 'etiqueta'], 'un campo rechazado o un corte dejó al cliente sin su Research');
  const fila = await unaFila<{ en_ghl: { resultado: string; campos_fallo: unknown; etiqueta: string } }>(
    admin,
    `select en_ghl from negocio.onboardings where contacto_id = $1`,
    [lead2],
  );
  assert.equal(fila?.en_ghl.resultado, 'fallo');
  assert.ok(fila?.en_ghl.campos_fallo, 'no quedó anotado qué falló');
  assert.equal(fila?.en_ghl.etiqueta, 'puesta');
});

test('leer_ficha_de_cliente_2 lee el onboarding de la empresa', async () => {
  const c = await unaFila<{ id: string }>(
    admin,
    `insert into negocio.corridas_de_agente (org_id, cuenta_id, agente, sujeto_clave, clave_de_idempotencia, entrada_huella, contacto_id, estado)
     values ($1, $2, 'research', 'lead', $3, 'h', $4, 'abierta') returning id`,
    [org, cuenta, `research:525:${randomUUID()}`, lead],
  );
  assert.ok(c);
  await admin.query('begin');
  try {
    await admin.query(`select set_config('app.org_id', $1, true), set_config('app.cuentas', $2, true), set_config('app.toda_la_organizacion', 'si', true)`, [org, cuenta]);
    const r = await unaFila<{ r: { ok: boolean; valor: string | null; fuente?: string } }>(admin, `select agentes.leer_ficha_de_cliente_2($1) as r`, [c.id]);
    assert.equal(r?.r.ok, true);
    assert.equal(r?.r.fuente, 'onboarding');
    assert.match(r?.r.valor ?? '', /Ficha de cliente 2 · Comprador 525 · Mu 525/);
  } finally {
    await admin.query('rollback');
  }

  // La corrida del Brief lleva el enlace de onboarding del lead (las demás empresas: desde la tanda G, la activación del
  // Welcome en la plataforma, con el mismo token; ARIA: welcome).
  const inquilino = { conexionId: randomUUID(), usuarioId: randomUUID(), orgId: org, cuentaId: cuenta, locationId: LOCATION, limitado: false, esDeLaPrincipal: false };
  const enlace = await enlaceDelOnboardingDeLaCorrida(inquilino, c.id);
  assert.ok(enlace?.endsWith(`/welcome/activar/${tokenDelOnboarding({ orgId: org, cuentaId: cuenta, contactoId: lead })}`), String(enlace));
  assert.equal(await enlaceDelOnboardingDeLaCorrida({ ...inquilino, esDeLaPrincipal: true }, c.id), ONBOARDING_DE_ARIA);
});
