// Cargar la integración de la cuenta de un CLIENTE desde el panel de ARIA MCP (el nivel 3, 2026-12-23): su token y su
// subcuenta de GoHighLevel, y el secreto y el sufijo de su Fathom.
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUIÉN, Y LA SUBCUENTA
//
// El cliente final carga lo suyo, igual que una empresa carga lo de ella (decisión del usuario del 2026-12-23); también
// ARIA y la empresa, cuando entran a ese cliente. Quién puede lo dice `lib/panelMcp/alcance.ts`, en la ruta.
//
// La subcuenta (la location) la vinculaba sólo ARIA, porque es única en toda la plataforma y por ella se reparten los
// avisos de GoHighLevel: quien escribiera la de otro recibiría sus leads. Acá se puede sin ARIA con una PRUEBA: el token
// que se guarda tiene que abrir esa subcuenta en GoHighLevel, ahora. Un token de integración privada sólo abre la suya,
// así que nadie puede reclamar una que no maneja. Sin respuesta de GoHighLevel no se guarda nada. Quien tiene
// `cuentas.vincular` (ARIA) no necesita la prueba, como en `/api/admin/cuentas/[id]/vinculo`.
//
// La cuenta por omisión no pasa por acá: la integración de la empresa se carga en `/api/admin/credenciales`.
// ═══════════════════════════════════════════════════════════════════════════════

import { auditarAdministracion } from '../autenticacion/auditoria.ts';
import { vincularCuenta } from '../administracion/cuentas.ts';
import { cifrar, descifrar } from '../credenciales/cifrado.ts';
import { conIdentidad } from '../datos/capa.ts';
import { secretosDelTexto } from '../fathom/deLaEmpresa.ts';
import { probarLaSubcuenta } from '../ghl/cliente.ts';

const TOPE = 4096;
/** Una location de GoHighLevel, la misma forma que piden las demás rutas. */
const LOCATION = /^[A-Za-z0-9_-]{1,100}$/;

/** Lo que llegó y se entendió. Un campo ausente no se toca; `null` lo borra. */
export interface CambiosDeLaIntegracion {
  crmToken?: string | null;
  crmCuentaId?: string | null;
  fathomSecreto?: string | null;
  fathomSufijo?: string | null;
}

const CAMPOS = ['crmToken', 'crmCuentaId', 'fathomSecreto', 'fathomSufijo'] as const;

/** Lee el cuerpo de la petición. Las mismas reglas que las credenciales de la empresa. */
export function leerLosCambios(cuerpo: Record<string, unknown>): { cambios: CambiosDeLaIntegracion } | { error: string } {
  const cambios: CambiosDeLaIntegracion = {};
  for (const campo of CAMPOS) {
    if (!Object.hasOwn(cuerpo, campo)) continue;
    const valor = cuerpo[campo];
    if (valor === null) {
      cambios[campo] = null;
      continue;
    }
    if (typeof valor !== 'string') return { error: `El campo ${campo} va como texto o null.` };
    const limpio = valor.trim();
    // La cadena vacía NO es un borrado: quien quiera borrar manda `null`.
    if (limpio.length === 0) return { error: `El campo ${campo} llegó vacío. Para quitarlo, null.` };
    if (limpio.length > TOPE) return { error: `El campo ${campo} supera los ${TOPE} caracteres.` };
    cambios[campo] = limpio;
  }
  if (Object.keys(cambios).length === 0) return { error: 'No vino ningún campo conocido. Nada se guardó.' };
  if (typeof cambios.crmCuentaId === 'string' && !LOCATION.test(cambios.crmCuentaId)) {
    return { error: 'Esa subcuenta no tiene forma de location ID de GoHighLevel.' };
  }
  if (typeof cambios.fathomSecreto === 'string' && secretosDelTexto(cambios.fathomSecreto).length === 0) {
    return { error: 'El secreto de Fathom empieza con whsec_: cópialo entero desde Fathom.' };
  }
  if (typeof cambios.fathomSufijo === 'string' && (cambios.fathomSufijo.length > 40 || !/\p{L}/u.test(cambios.fathomSufijo))) {
    return { error: 'El sufijo es lo que va después del guion en el título (por ejemplo ARIA): hasta 40 caracteres, con letras.' };
  }
  return { cambios };
}

export type ResultadoDeGuardar =
  | { tipo: 'guardado' }
  | { tipo: 'no_encontrado' }
  | { tipo: 'cliente_principal' }
  | { tipo: 'subcuenta_en_uso' }
  /** No se probó que la subcuenta sea suya: el texto dice qué hacer. No se guardó nada. */
  | { tipo: 'sin_probar'; texto: string };

interface Quien {
  orgId: string;
  usuarioId: string;
  /** Quién firma la fila, o `null` si es ARIA mirando otra empresa (`autorDelCambio`). */
  autor: string | null;
  /** Con `cuentas.vincular`, la subcuenta se vincula sin probar el token. */
  puedeVincular: boolean;
}

export async function guardarLaIntegracionDelCliente(quien: Quien, cuentaId: string, cambios: CambiosDeLaIntegracion): Promise<ResultadoDeGuardar> {
  const actual = await conIdentidad((db) =>
    db
      .selectFrom('cuentas as c')
      .leftJoin('cuentas_credenciales as cc', (j) => j.onRef('cc.cuenta_id', '=', 'c.id').onRef('cc.org_id', '=', 'c.org_id'))
      .select(['c.es_por_omision', 'c.crm_cuenta_id', 'cc.crm_token_cifrado'])
      .where('c.org_id', '=', quien.orgId)
      .where('c.id', '=', cuentaId)
      .where('c.estado', '<>', 'baja')
      .executeTakeFirst(),
  );
  if (!actual) return { tipo: 'no_encontrado' };
  if (actual.es_por_omision) return { tipo: 'cliente_principal' };

  const cambiaLaSubcuenta = cambios.crmCuentaId !== undefined && cambios.crmCuentaId !== actual.crm_cuenta_id;
  if (cambiaLaSubcuenta && typeof cambios.crmCuentaId === 'string' && !quien.puedeVincular) {
    let token: string | null = cambios.crmToken ?? null;
    if (cambios.crmToken === undefined && actual.crm_token_cifrado) {
      try {
        token = descifrar(actual.crm_token_cifrado);
      } catch {
        token = null;
      }
    }
    if (!token) return { tipo: 'sin_probar', texto: 'Para vincular la subcuenta, pega también su token: con él se comprueba que es tuya.' };
    // Fuera de toda transacción: es una llamada a la red.
    const r = await probarLaSubcuenta({ token, locationId: cambios.crmCuentaId });
    if (r.tipo !== 'datos') {
      const f = r.fallo;
      return {
        tipo: 'sin_probar',
        texto:
          f.tipo === 'no_autorizado'
            ? 'GoHighLevel rechazó ese token para esa subcuenta: es de otra subcuenta, o está mal copiado. No se guardó nada.'
            : f.tipo === 'rechazado' && (f.estado === 400 || f.estado === 404 || f.estado === 422)
              ? 'GoHighLevel no encontró esa subcuenta: revisa el location ID. No se guardó nada.'
              : 'GoHighLevel no respondió ahora, y sin su respuesta no se puede comprobar la subcuenta. No se guardó nada: vuelve a intentarlo en un momento.',
      };
    }
  }

  const columnas: Record<string, string | null> = {};
  if (cambios.crmToken !== undefined) {
    // Un token nuevo deja la conexión activa; uno borrado, ausente. El vencimiento era del anterior.
    columnas.crm_token_cifrado = cambios.crmToken === null ? null : cifrar(cambios.crmToken);
    columnas.crm_estado = cambios.crmToken === null ? 'ausente' : 'activa';
    columnas.crm_expira_el = null;
  }
  if (cambios.fathomSecreto !== undefined) columnas.fathom_secreto_cifrado = cambios.fathomSecreto === null ? null : cifrar(cambios.fathomSecreto);
  if (cambios.fathomSufijo !== undefined) columnas.fathom_sufijo = cambios.fathomSufijo;

  try {
    return await conIdentidad(async (db): Promise<ResultadoDeGuardar> => {
      // La subcuenta primero: si ya es de otro, no se escribe nada.
      if (cambiaLaSubcuenta) {
        const r = await vincularCuenta(db, quien.orgId, cuentaId, { crmCuentaId: cambios.crmCuentaId });
        if (r !== 'listo') return { tipo: r };
        await auditarAdministracion(db, { accion: 'cuenta_vinculada', actor: quien.usuarioId, objetivo: cuentaId, orgId: quien.orgId });
      }
      if (Object.keys(columnas).length > 0) {
        const firma = { actualizado_por: quien.autor, actualizado_el: new Date() };
        await db
          .insertInto('cuentas_credenciales')
          .values({ org_id: quien.orgId, cuenta_id: cuentaId, ...firma, ...columnas } as never)
          .onConflict((oc) => oc.column('cuenta_id').doUpdateSet({ ...firma, ...columnas } as never))
          .execute();
        await auditarAdministracion(db, { accion: 'credenciales_cargadas', actor: quien.usuarioId, objetivo: cuentaId, orgId: quien.orgId });
      }
      return { tipo: 'guardado' };
    });
  } catch (e) {
    // La location es única en toda la plataforma (`cuentas`): si es de otro cliente, lo frena el índice.
    if ((e as { code?: string }).code === '23505') return { tipo: 'subcuenta_en_uso' };
    throw e;
  }
}
