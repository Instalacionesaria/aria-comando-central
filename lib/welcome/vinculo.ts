// El Welcome de la sesión: de quién es (tanda G del nivel 2, pieza G2, 2026-12-18).
//
// La única fuente es el VÍNCULO que dejó la activación (`identidad.compradores`, 145): la cuenta de nivel 3 del
// comprador → la cuenta vendedora y el lead. Se lee desde la sesión (la persona → sus cuentas → el vínculo), nunca de algo
// que mande el navegador: ni un id de contacto en el cuerpo, ni uno en la dirección. Por eso un comprador no puede abrir
// el Welcome de otro lead, y una persona sin vínculo no tiene Welcome (404).
//
// Sólo el cliente final (`limitado_a_cuentas`) tiene vínculo: la administración de la empresa ve todas las cuentas,
// también las de sus compradores, y ESO no la vuelve compradora. Y sólo en su propia empresa: una sesión mirando otra
// organización no tiene Welcome.
//
// Con una excepción de LECTURA (2026-12-23): ARIA y la empresa, cuando ENTRAN a un cliente, ven el Welcome de ese cliente
// sin poder tocarlo (`welcomeDelClienteQueSeMira`). Sólo lo usa el `GET`; guardar y enviar siguen pidiendo el vínculo propio.
//
// Sólo lee identidad. Que la empresa y la cuenta vendedora sigan activas lo vuelve a mirar `lib/onboarding/enviar.ts`
// (`vigente`) cada vez que abre, guarda o envía.

import { conIdentidad } from '../datos/capa.ts';
import { clienteQueSeMira } from '../foco.ts';
import type { Contexto } from '../autorizacion/sesion.ts';
import type { DestinoDelOnboarding } from '../onboarding/token.ts';

/** Lo que hace falta de la sesión: quién es y qué cuentas ve. */
export type SesionDelComprador = Pick<Contexto, 'orgPropia' | 'orgEfectiva' | 'cuentas'>;

/**
 * El destino del Welcome de la sesión (la empresa, la cuenta vendedora y el lead), o `null` si no tiene vínculo. Si la
 * persona tiene más de una cuenta con vínculo (le compró dos veces a la misma empresa: `vincularConSesion`), la que
 * tiene enfocada; si no, la ÚLTIMA que se activó, que es la compra que está por responder.
 */
export async function vinculoDeLaSesion(sesion: SesionDelComprador): Promise<DestinoDelOnboarding | null> {
  if (!sesion.cuentas.limitado || sesion.orgPropia !== sesion.orgEfectiva) return null;
  const suyas = sesion.cuentas.visibles.map((c) => c.id);
  if (suyas.length === 0) return null;
  const filas = await conIdentidad((db) =>
    db
      .selectFrom('compradores')
      .select(['cuenta_id', 'cuenta_vendedora_id', 'contacto_id'])
      .where('org_id', '=', sesion.orgEfectiva)
      .where('cuenta_id', 'in', suyas)
      .orderBy('activado_el', 'desc')
      .orderBy('cuenta_id', 'desc')
      .execute(),
  );
  const f = filas.find((x) => x.cuenta_id === sesion.cuentas.activa) ?? filas[0];
  return f ? { orgId: sesion.orgEfectiva, cuentaId: f.cuenta_vendedora_id, contactoId: f.contacto_id } : null;
}

/**
 * El Welcome del cliente al que ARIA o la empresa entraron (la cuenta enfocada), o `null` si no entraron a ninguno o esa
 * cuenta no nació de una compra. Sólo para mirar: quien llama tiene que responderlo sin dejar editar. La cuenta sale de
 * las que la sesión ve, en la empresa que está mirando; nunca de algo que mande el navegador.
 */
export async function welcomeDelClienteQueSeMira(sesion: SesionDelComprador): Promise<DestinoDelOnboarding | null> {
  const cliente = clienteQueSeMira(sesion.cuentas);
  if (!cliente) return null;
  const f = await conIdentidad((db) =>
    db
      .selectFrom('compradores')
      .select(['cuenta_vendedora_id', 'contacto_id'])
      .where('org_id', '=', sesion.orgEfectiva)
      .where('cuenta_id', '=', cliente.id)
      .executeTakeFirst(),
  );
  return f ? { orgId: sesion.orgEfectiva, cuentaId: f.cuenta_vendedora_id, contactoId: f.contacto_id } : null;
}

/** ¿La sesión tiene un Welcome? Lo que decide si el menú lo muestra (`GET /api/auth/sesion`). */
export async function tieneWelcome(sesion: SesionDelComprador): Promise<boolean> {
  return (await vinculoDeLaSesion(sesion)) !== null;
}
