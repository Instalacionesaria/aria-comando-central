// La activación del Welcome de un comprador (tanda G del nivel 2, 2026-12-18): el enlace que el Brief pone en la ficha
// de cliente 1, `app.ariaia.com/welcome/activar/[token]`.
//
// El token es el de F1 (`lib/onboarding/token.ts`, sin cambios): firmado, vence a los 30 días y dice de qué empresa,
// cuenta y lead es. Sólo abre para empresas y cuentas ACTIVAS que no sean la principal (`vigente()` de F1, la misma
// condición que el MCP): ARIA sigue con welcome.ariaia.com.
//
//   · `estadoDeLaActivacion`: lo que la página muestra antes de activar — inválido, nuevo (con el nombre y el correo del
//     lead, y el nombre de la empresa que le vendió) o ya activado;
//   · `activar`: la primera vez, en UNA transacción de identidad, crea la cuenta de nivel 3 del comprador dentro de la
//     empresa, su usuario limitado a esa cuenta (el cliente final de la 087, con el rol `usuario`), el vínculo
//     (`identidad.compradores`, 145), la auditoría y la sesión. Devuelve el token de la sesión para la cookie.
//
// ── LA AUDITORÍA VA EN LA MISMA TRANSACCIÓN, Y CON LA PERSONA COMO AUTORA ─────
//
// En producción hay un disparador DIFERIDO de n8n (`usuarios_alta_externa_se_completa`) que corre al confirmar cada
// alta de usuario, también las nuestras: si la persona no tiene una fila `usuario_creado` con su id en
// `auditoria_accesos.usuario_id`, y no tiene rol o sólo `usuario` sin pestañas, la PROMUEVE A ADMINISTRADOR de la
// empresa. Acá no hay otro autor que la propia persona (se da de alta ella, con el enlace), así que la fila
// `usuario_creado` la lleva como actor y como objetivo, y va antes del `commit`: el disparador la ve y no toca nada. Si la
// auditoría falla, no queda nada (ni la cuenta, ni el usuario, ni el vínculo).
//
// ── LO QUE FRENA EL ABUSO DE UN ENLACE ────────────────────────────────────────
//
//   · un lead se activa UNA vez: el vínculo es único por contacto (dos activaciones a la vez chocan en la base y la
//     segunda no deja nada);
//   · un correo que ya es de otra persona no crea nada («ya tienes usuario») y queda anotado (`activacion_rechazada`);
//     esas filas y los fallos de login de la dirección frenan el siguiente intento (`demasiados_intentos`), para que
//     el enlace no sirva para preguntar en bucle qué correos tienen usuario. El conteo y la fila nueva van en UNA
//     transacción con un candado por lead (`pg_advisory_xact_lock`): sin él, cien POST en paralelo leían todos un
//     conteo menor al tope antes de que ninguno confirmara, y el freno no frenaba nada;
//   · la contraseña se valida con la misma regla que el cambio de contraseña (`problemaDeLaNueva`), se guarda con el
//     mismo hash (`hashear`) y no se escribe en ningún otro lado. El token tampoco se guarda: la sesión, por su huella.
//
// ── EL CORREO QUE YA ES USUARIO: `vincularConSesion` ─────────────────────────
//
// Si el correo del lead ya es usuario (le compró antes a la misma empresa con otro contacto, por ejemplo), la activación
// no crea nada: la página le dice que entre con ese usuario y vuelva a abrir el enlace. Con la sesión abierta,
// `vincularConSesion` le SUMA este Welcome: crea la cuenta de nivel 3 de este lead, se la da a su usuario y deja el
// vínculo, en una transacción con su auditoría. Sólo para un cliente final (`limitado_a_cuentas`) de la MISMA empresa
// que vendió, que ya tiene la pestaña del Welcome (la ruta pasa por el portero con `welcome`: en la práctica, un
// comprador anterior), y sólo si el correo de su usuario es el del lead (si el lead no tiene correo, manda el token,
// igual que en la activación). Cualquier otro caso —la administración de una empresa, alguien de otra, un correo que
// no coincide— no se vincula: lo resuelve la empresa.
//
// ── LOS DOS DOMINIOS (ADR-0209) ──────────────────────────────────────────────
//
// De negocio sólo se LEE (el nombre y el correo del lead, en el ámbito de la cuenta del token). Todas las escrituras son
// de identidad y van en una sola transacción. Si la lectura de negocio falla, no se escribió nada.

import { randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import { conIdentidad, type Trx } from '../datos/capa.ts';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { hashear } from '../datos/hash.ts';
import { ambitoDeUnCliente } from '../negocio/ambitoDelCliente.ts';
import { slugDe } from '../administracion/cuentas.ts';
import { auditar, auditarAdministracion } from '../autenticacion/auditoria.ts';
import { estadoQueCorresponde } from '../autenticacion/estado.ts';
import { frenadoPorOrigen, limpiarFallosDeCuenta } from '../autenticacion/freno.ts';
import { problemaDeLaNueva } from '../autenticacion/politica.ts';
import { hashDeToken, type EstadoSesion } from '../autorizacion/sesion.ts';
import { leerElToken, type DestinoDelOnboarding } from '../onboarding/token.ts';
import { vigente } from '../onboarding/enviar.ts';

/**
 * Las pestañas del comprador: su Welcome (G2) y, desde el 2026-12-23, el panel de ARIA MCP de su cuenta, igual al de una
 * empresa (`lib/panelMcp/alcance.ts`). Con el rol `usuario` (restringido por
 * pestañas) una persona sin ninguna no ve nada, y el disparador de n8n trata el «`usuario` sin pestañas» como un alta a
 * completar: por eso va al menos ésta. La base la acepta desde la 146 (`usuarios_secciones_seccion_check`).
 */
export const SECCIONES_DEL_COMPRADOR: readonly string[] = ['mcp', 'welcome'];

/** El rol del comprador: el restringido por pestañas, sin nada de la plataforma (lo exige la base, 087). */
export const ROL_DEL_COMPRADOR = 'usuario';

/** El freno: cuántas activaciones rechazadas por correo ya usado, por dirección o por lead, en la ventana. */
export const TOPE_DE_RECHAZOS = 10;
export const VENTANA_DE_RECHAZOS_MIN = 15;

/** Adónde va el comprador después de activar (y desde «ya activado», por la entrada). */
export const DESTINO_DEL_WELCOME = '/welcome';

/** Un correo con forma de correo, como el alta de personas (`app/api/admin/usuarios/route.ts`). */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAXIMO_DEL_CORREO = 254;
const MAXIMO_DEL_NOMBRE = 120;
/** Una contraseña más larga que esto no es una contraseña: es un cuerpo para gastar `scrypt`. */
const MAXIMO_DE_LA_CONTRASENA = 200;

export type EstadoDeLaActivacion =
  | { tipo: 'invalido' }
  | { tipo: 'nuevo'; nombre: string | null; correo: string | null; empresa: string }
  | { tipo: 'ya_activado' };

export type ResultadoDeLaActivacion =
  | { tipo: 'invalido' }
  | { tipo: 'ya_activado' }
  | { tipo: 'ya_tiene_usuario' }
  | { tipo: 'demasiados_intentos' }
  | { tipo: 'correo_invalido' }
  | { tipo: 'contrasena_invalida'; motivo: string }
  | { tipo: 'activado'; tokenDeSesion: string; estado: EstadoSesion; usuarioId: string; cuentaId: string };

interface Lead {
  d: DestinoDelOnboarding;
  nombre: string | null;
  correo: string | null;
}

function limpio(texto: string | null | undefined): string | null {
  const t = typeof texto === 'string' ? texto.trim() : '';
  return t.length > 0 ? t : null;
}

/** El lead del token, si el token vale, su empresa y su cuenta siguen activas (y no es la principal) y el lead existe. */
async function leadDelToken(token: string): Promise<Lead | null> {
  const d = leerElToken(token);
  if (!d) return null;
  if (!(await vigente(d))) return null;
  const lead = await conOrganizacion(ambitoDeUnCliente(d.orgId, d.cuentaId), () =>
    datos().selectFrom('contactos').select(['nombre', 'email']).where('id', '=', d.contactoId).executeTakeFirst(),
  );
  if (!lead) return null;
  const correo = limpio(lead.email);
  return {
    d,
    nombre: limpio(lead.nombre)?.slice(0, MAXIMO_DEL_NOMBRE) ?? null,
    correo: correo && correo.length <= MAXIMO_DEL_CORREO && EMAIL.test(correo) ? correo : null,
  };
}

async function yaActivado(db: Trx, d: DestinoDelOnboarding): Promise<boolean> {
  const f = await db
    .selectFrom('compradores')
    .select('cuenta_id')
    .where('org_id', '=', d.orgId)
    .where('contacto_id', '=', d.contactoId)
    .executeTakeFirst();
  return Boolean(f);
}

/** Lo que muestra la página del enlace, antes de activar. */
export async function estadoDeLaActivacion(token: string): Promise<EstadoDeLaActivacion> {
  const lead = await leadDelToken(token);
  if (!lead) return { tipo: 'invalido' };
  return conIdentidad(async (db) => {
    if (await yaActivado(db, lead.d)) return { tipo: 'ya_activado' } as const;
    const org = await db.selectFrom('organizaciones').select('nombre').where('id', '=', lead.d.orgId).executeTakeFirst();
    return { tipo: 'nuevo', nombre: lead.nombre, correo: lead.correo, empresa: org?.nombre ?? '' } as const;
  });
}

/**
 * El candado del lead, hasta el fin de la transacción: serializa el freno (contar los rechazos y anotar el nuevo) y la
 * vinculación con sesión. Sin él, N peticiones en paralelo leían el conteo antes de que ninguna confirmara.
 */
async function candadoDelLead(db: Trx, contactoId: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtext(${`activacion:${contactoId}`}))`.execute(db);
}

/** ¿Esta dirección o este lead ya acumularon rechazos (o fallos de login) en la ventana? Va DESPUÉS del candado. */
async function frenado(db: Trx, ip: string | null, contactoId: string): Promise<boolean> {
  if (await frenadoPorOrigen(db, ip)) return true;
  const f = await db
    .selectFrom('auditoria_accesos')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('accion', '=', 'activacion_rechazada')
    .where('creado_el', '>', sql<Date>`now() - interval '${sql.lit(VENTANA_DE_RECHAZOS_MIN)} minutes'`)
    // Entre paréntesis: un `or` crudo dentro de `.where()` va sin ellos y se comería las otras dos condiciones.
    .where(sql<boolean>`(${ip === null ? sql`false` : sql`ip = ${ip}`} or detalle->>'contacto' = ${contactoId})`)
    .executeTakeFirst();
  return Number(f?.n ?? 0) >= TOPE_DE_RECHAZOS;
}

/**
 * La zona horaria con la que nace la cuenta del comprador: la de la cuenta que le vendió. Sin ella quedaría en UTC, y las
 * citas de la tarde de sus leads se correrían un día sin ningún error (`lib/negocio/zonas.ts`).
 */
async function zonaDeLaVendedora(db: Trx, d: DestinoDelOnboarding): Promise<string> {
  const f = await db
    .selectFrom('cuentas')
    .select('zona_horaria')
    .where('org_id', '=', d.orgId)
    .where('id', '=', d.cuentaId)
    .executeTakeFirstOrThrow();
  return f.zona_horaria;
}

/** El slug libre de la empresa para la cuenta nueva, como el alta de clientes (`crearCuenta`). */
async function slugLibre(db: Trx, orgId: string, nombre: string): Promise<string> {
  const base = slugDe(nombre);
  const usados = new Set(
    (
      await db.selectFrom('cuentas').select('slug').where('org_id', '=', orgId).where('slug', 'like', `${base}%`).execute()
    ).map((f) => f.slug),
  );
  let slug = base;
  for (let n = 2; usados.has(slug); n += 1) slug = `${base}-${n}`;
  return slug;
}

/** El nombre de la restricción de un error de la base, si es una violación de unicidad. */
function unicidadRota(e: unknown): string | null {
  const err = e as { code?: string; constraint?: string } | null;
  return err?.code === '23505' ? (err.constraint ?? '') : null;
}

/**
 * Activa el Welcome de un comprador: crea su cuenta de nivel 3, su usuario y el vínculo, y abre su sesión.
 *
 * @param correoPedido el correo que escribió el comprador. Sólo cuenta si el lead no tiene uno: si lo tiene, el usuario
 *   nace con el del lead (el Brief lo confirmó en la llamada) y lo que llegue del navegador se ignora.
 */
export async function activar(
  token: string,
  entrada: { correo: unknown; contrasena: unknown; repetida: unknown },
  origen: { ip: string | null; userAgent: string | null },
): Promise<ResultadoDeLaActivacion> {
  const { contrasena, repetida } = entrada;
  if (typeof contrasena !== 'string' || typeof repetida !== 'string') {
    return { tipo: 'contrasena_invalida', motivo: 'Escribe tu contraseña dos veces.' };
  }
  const problema = problemaDeLaNueva(contrasena, repetida);
  if (problema) return { tipo: 'contrasena_invalida', motivo: problema };
  if (contrasena.length > MAXIMO_DE_LA_CONTRASENA) {
    return { tipo: 'contrasena_invalida', motivo: `La contraseña puede tener hasta ${MAXIMO_DE_LA_CONTRASENA} caracteres.` };
  }

  const lead = await leadDelToken(token);
  if (!lead) return { tipo: 'invalido' };
  const correo = lead.correo ?? limpio(typeof entrada.correo === 'string' ? entrada.correo : null);
  if (!correo || correo.length > MAXIMO_DEL_CORREO || !EMAIL.test(correo)) return { tipo: 'correo_invalido' };

  // Dos intentos: el segundo sólo si el primero chocó con otra activación de la MISMA empresa que tomó el mismo slug
  // entre la lectura y la escritura (la transacción entera se deshizo, así que se vuelve a elegir).
  for (let intento = 0; ; intento += 1) {
    try {
      return await unaActivacion(lead, correo, contrasena, origen);
    } catch (e) {
      const restriccion = unicidadRota(e);
      if (restriccion === 'compradores_un_vinculo_por_contacto') return { tipo: 'ya_activado' };
      if (restriccion === 'usuarios_email_unico') return { tipo: 'ya_tiene_usuario' };
      if (restriccion === 'cuentas_org_id_slug_key' && intento === 0) continue;
      throw e;
    }
  }
}

async function unaActivacion(
  lead: Lead,
  correo: string,
  contrasena: string,
  origen: { ip: string | null; userAgent: string | null },
): Promise<ResultadoDeLaActivacion> {
  const { d } = lead;
  // El hash ANTES de abrir la transacción: son ~100 ms de `scrypt` que no tienen por qué tener una conexión tomada.
  const hash = hashear(contrasena);
  const tokenDeSesion = randomBytes(32).toString('base64url');

  const rechazado = await conIdentidad(async (db): Promise<ResultadoDeLaActivacion | null> => {
    // El candado ANTES de contar: el conteo y la fila del rechazo, de a una petición por lead.
    await candadoDelLead(db, d.contactoId);
    if (await frenado(db, origen.ip, d.contactoId)) return { tipo: 'demasiados_intentos' };
    if (await yaActivado(db, d)) return { tipo: 'ya_activado' };
    // La misma expresión que el índice único (`lower(email)`), y la ejecuta Postgres: ver el login.
    const otro = await db
      .selectFrom('usuarios')
      .select('id')
      .where(sql<string>`lower(email)`, '=', sql<string>`lower(${correo})`)
      .where('email', 'is not', null)
      .executeTakeFirst();
    if (!otro) return null;
    await auditar(db, {
      accion: 'activacion_rechazada',
      orgId: d.orgId,
      ip: origen.ip,
      detalle: { email: correo, contacto: d.contactoId },
    });
    return { tipo: 'ya_tiene_usuario' };
  });
  if (rechazado) return rechazado;

  return conIdentidad(async (db) => {
    const rol = await db
      .selectFrom('roles')
      .select(['id', 'secciones_restringidas', 'solo_principal'])
      .where('clave', '=', ROL_DEL_COMPRADOR)
      .where('org_id', 'is', null)
      .executeTakeFirst();
    // Sin el rol, la persona no vería nada (o el disparador de n8n la haría administradora): no se crea nada.
    if (!rol || !rol.secciones_restringidas || rol.solo_principal) {
      throw new Error(`activar: el rol «${ROL_DEL_COMPRADOR}» no existe o dejó de ser restringido por pestañas`);
    }

    const nombre = lead.nombre ?? correo.slice(0, MAXIMO_DEL_NOMBRE);

    // 1 · La cuenta de nivel 3, dentro de la empresa que le vendió. Sin subcuenta del CRM: la conecta después, en su
    //     panel, y lo que la sincronización recorre son las cuentas con `crm_cuenta_id`.
    const cuenta = await db
      .insertInto('cuentas')
      .values({ org_id: d.orgId, nombre, slug: await slugLibre(db, d.orgId, nombre), zona_horaria: await zonaDeLaVendedora(db, d) })
      .returning('id')
      .executeTakeFirstOrThrow();

    // 2 · El usuario, con la contraseña que eligió (no es temporal) y limitado a sus cuentas. Sin `creado_por`: no lo
    //     dio de alta nadie de la empresa; quién fue lo dice la auditoría de abajo.
    const usuario = await db
      .insertInto('usuarios')
      .values({
        org_id: d.orgId,
        nombre,
        email: correo,
        password_hash: hash,
        debe_cambiar_password: false,
        limitado_a_cuentas: true,
        creado_por: null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    // 3 · Su rol, sus pestañas y su cuenta. Sin quién los asignó (la clave foránea exige una persona de la empresa): lo
    //     dice la auditoría.
    await db.insertInto('usuarios_roles').values({ usuario_id: usuario.id, rol_id: rol.id, asignado_por: null }).execute();
    await db
      .insertInto('usuarios_secciones')
      .values(SECCIONES_DEL_COMPRADOR.map((seccion) => ({ usuario_id: usuario.id, seccion, concedida_por: null })))
      .execute();
    await db
      .insertInto('usuarios_cuentas')
      .values({ org_id: d.orgId, usuario_id: usuario.id, cuenta_id: cuenta.id, concedida_por: null })
      .execute();

    // 4 · El vínculo: la cuenta del comprador → la cuenta vendedora y el lead. Único por contacto.
    await db
      .insertInto('compradores')
      .values({ org_id: d.orgId, cuenta_id: cuenta.id, cuenta_vendedora_id: d.cuentaId, contacto_id: d.contactoId })
      .execute();

    // 5 · La auditoría, en esta misma transacción y con la persona como autora (ver el encabezado: el disparador de n8n).
    await auditarAdministracion(db, {
      accion: 'cuenta_creada',
      actor: usuario.id,
      objetivo: cuenta.id,
      orgId: d.orgId,
      detalle: { contacto: d.contactoId },
    });
    await auditarAdministracion(db, {
      accion: 'usuario_creado',
      actor: usuario.id,
      objetivo: usuario.id,
      orgId: d.orgId,
      detalle: { email: correo, cuenta: cuenta.id, contacto: d.contactoId },
    });

    // 6 · La sesión, como el login: el estado lo calcula `estadoQueCorresponde` (si su rol exigiera segundo factor, la
    //     sesión nacería en `debe_configurar_2fo` y la entrada lo llevaría a configurarlo), con el vencimiento normal.
    const estado = await estadoQueCorresponde(db, usuario.id);
    await db
      .insertInto('sesiones')
      .values({
        usuario_id: usuario.id,
        token_hash: hashDeToken(tokenDeSesion),
        estado,
        expira_el: sql<Date>`now() + interval '7 days'`,
        ip: origen.ip,
        user_agent: origen.userAgent,
      })
      .execute();
    await limpiarFallosDeCuenta(db, usuario.id);
    await auditar(db, { accion: 'login', usuarioId: usuario.id, orgId: d.orgId, ip: origen.ip, detalle: { estado } });

    return { tipo: 'activado', tokenDeSesion, estado, usuarioId: usuario.id, cuentaId: cuenta.id } as const;
  });
}

export type ResultadoDeVincular =
  | { tipo: 'invalido' }
  | { tipo: 'ya_activado' }
  /** No es un cliente final de la empresa que vendió (o está mirando otra): lo resuelve la empresa. */
  | { tipo: 'no_permitido' }
  /** El correo de su usuario no es el del lead. */
  | { tipo: 'otro_correo' }
  | { tipo: 'vinculado'; cuentaId: string };

/** Lo que hace falta de la sesión para vincular: quién es, de qué empresa, qué cuentas ve y cuál es la sesión. */
export interface SesionQueVincula {
  sesionId: string;
  usuarioId: string;
  orgPropia: string;
  orgEfectiva: string;
  cuentas: { limitado: boolean };
}

/**
 * Suma el Welcome del enlace al usuario de la sesión (ver «EL CORREO QUE YA ES USUARIO» en el encabezado): crea la cuenta
 * de nivel 3 de este lead, se la da y deja el vínculo, con su auditoría, en una transacción. Enfoca la sesión en esa
 * cuenta, para que `/welcome` abra este Welcome y no uno anterior.
 */
export async function vincularConSesion(token: string, sesion: SesionQueVincula): Promise<ResultadoDeVincular> {
  const lead = await leadDelToken(token);
  if (!lead) return { tipo: 'invalido' };
  const { d } = lead;
  if (!sesion.cuentas.limitado || sesion.orgPropia !== d.orgId || sesion.orgEfectiva !== d.orgId) return { tipo: 'no_permitido' };

  for (let intento = 0; ; intento += 1) {
    try {
      return await conIdentidad(async (db): Promise<ResultadoDeVincular> => {
        await candadoDelLead(db, d.contactoId);
        if (await yaActivado(db, d)) return { tipo: 'ya_activado' };
        // De la base y no de la sesión: que siga siendo un cliente final activo de esta empresa, y su correo.
        const u = await db
          .selectFrom('usuarios')
          .select(['email'])
          .where('id', '=', sesion.usuarioId)
          .where('org_id', '=', d.orgId)
          .where('limitado_a_cuentas', '=', true)
          .where('activo', '=', true)
          .executeTakeFirst();
        if (!u) return { tipo: 'no_permitido' };
        const suyo = limpio(u.email);
        if (lead.correo && (!suyo || suyo.toLowerCase() !== lead.correo.toLowerCase())) return { tipo: 'otro_correo' };

        const nombre = lead.nombre ?? (suyo ?? 'Comprador').slice(0, MAXIMO_DEL_NOMBRE);
        const cuenta = await db
          .insertInto('cuentas')
          .values({ org_id: d.orgId, nombre, slug: await slugLibre(db, d.orgId, nombre), zona_horaria: await zonaDeLaVendedora(db, d) })
          .returning('id')
          .executeTakeFirstOrThrow();
        await db
          .insertInto('usuarios_cuentas')
          .values({ org_id: d.orgId, usuario_id: sesion.usuarioId, cuenta_id: cuenta.id, concedida_por: null })
          .execute();
        await db
          .insertInto('compradores')
          .values({ org_id: d.orgId, cuenta_id: cuenta.id, cuenta_vendedora_id: d.cuentaId, contacto_id: d.contactoId })
          .execute();
        // Las pestañas de un comprador, por si activó el primero cuando sólo se daba el Welcome, o lo dieron de alta a mano.
        await db
          .insertInto('usuarios_secciones')
          .values(SECCIONES_DEL_COMPRADOR.map((seccion) => ({ usuario_id: sesion.usuarioId, seccion, concedida_por: null })))
          .onConflict((oc) => oc.columns(['usuario_id', 'seccion']).doNothing())
          .execute();
        await db.updateTable('sesiones').set({ cuenta_activa: cuenta.id }).where('id', '=', sesion.sesionId).execute();
        // La auditoría, en esta misma transacción y con la persona como autora: no la dio de alta nadie de la empresa.
        await auditarAdministracion(db, {
          accion: 'cuenta_creada',
          actor: sesion.usuarioId,
          objetivo: cuenta.id,
          orgId: d.orgId,
          detalle: { contacto: d.contactoId },
        });
        await auditarAdministracion(db, {
          accion: 'cuentas_asignadas',
          actor: sesion.usuarioId,
          objetivo: sesion.usuarioId,
          orgId: d.orgId,
          detalle: { cuenta: cuenta.id, contacto: d.contactoId },
        });
        return { tipo: 'vinculado', cuentaId: cuenta.id };
      });
    } catch (e) {
      const restriccion = unicidadRota(e);
      if (restriccion === 'compradores_un_vinculo_por_contacto') return { tipo: 'ya_activado' };
      if (restriccion === 'cuentas_org_id_slug_key' && intento === 0) continue;
      throw e;
    }
  }
}
