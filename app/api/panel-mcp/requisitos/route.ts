// «¿Está todo listo?» para una cuenta (panel de ARIA MCP, tanda E del nivel 2, 2026-12-16): lo que el snapshot y la
// integración tienen que traer, comprobado con lo que ya llegó a la base. Decisión del usuario: los campos y el
// cuadrante, y el token y el MCP.
//
// Se corre a pedido (botón «Revisar»), no al cargar el panel: la prueba del token es una llamada a GoHighLevel por
// cuenta, y una agencia con muchas cuentas no tiene por qué pagarlas en cada carga. No escribe nada. No para el cliente
// final.

import { exigir } from '../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { resolverAccesoAGhl } from '../../../../lib/credenciales/resolver.ts';
import { probarLaSubcuenta } from '../../../../lib/ghl/cliente.ts';
import { conexionesDe } from '../../../../lib/mcp/autorizacion.ts';
import { conOrganizacion } from '../../../../lib/datos/contexto.ts';
import { ambitoDe } from '../../../../lib/autorizacion/ambito.ts';
import { loDeLaCuenta } from '../../../../lib/panelMcp/actividad.ts';

/** A qué pantalla pertenece esta operación. Es un `export`, no un comentario. */
export const PANTALLA = 'mcp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Requisito {
  clave: string;
  nombre: string;
  ok: boolean;
  texto: string;
}

export async function POST(peticion: Request): Promise<Response> {
  const contexto = await exigir(peticion, ['mcp.usar'], PANTALLA);
  if (contexto instanceof Response) return contexto;
  if (contexto.cuentas.limitado) return rechazo('sin_permiso', 'Esta revisión la hacen ARIA y la administración de la empresa.');

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return rechazo('peticion_invalida', 'El cuerpo de la petición no es JSON válido.');
  }
  const cuentaId = (cuerpo as { cuentaId?: unknown } | null)?.cuentaId;
  if (typeof cuentaId !== 'string' || !UUID.test(cuentaId)) return rechazo('peticion_invalida', 'Falta la cuenta.');
  const cuenta = contexto.cuentas.visibles.find((c) => c.id === cuentaId);
  if (!cuenta) return rechazo('no_encontrado');

  // `loDeLaCuenta` filtra por esa cuenta, que ya se comprobó entre las que la sesión ve.
  const negocio = await conOrganizacion(ambitoDe(contexto, PANTALLA), () => loDeLaCuenta(cuenta.id));
  const { acceso, conexiones } = await conIdentidad(async (db) => ({
    acceso: await resolverAccesoAGhl(db, contexto.orgEfectiva, { id: cuenta.id, esPorOmision: cuenta.esPorOmision }),
    conexiones: await conexionesDe(db, contexto.orgEfectiva, [cuenta.id]),
  }));

  const requisitos: Requisito[] = [];
  requisitos.push({
    clave: 'campos',
    nombre: 'Catálogo de campos de la subcuenta',
    ok: negocio.campos > 0,
    texto: negocio.campos > 0 ? `Leído: ${negocio.campos} campos.` : 'Todavía no se leyó. Llega con la primera sincronización, una vez cargado el token.',
  });
  requisitos.push({
    clave: 'formulario',
    nombre: 'Campos del formulario y del setter',
    ok: negocio.camposPresentes === negocio.camposEsperados,
    texto:
      negocio.camposPresentes === negocio.camposEsperados
        ? `Están los ${negocio.camposEsperados}.`
        : `Faltan ${negocio.camposEsperados - negocio.camposPresentes} de ${negocio.camposEsperados}: ${negocio.faltan.join(', ')}${negocio.camposEsperados - negocio.camposPresentes > negocio.faltan.length ? '…' : ''}. Sin ellos, el Sales Assistant no tiene qué leer del lead.`,
  });
  requisitos.push({
    clave: 'cuadrante',
    nombre: 'Leads con cuadrante',
    ok: negocio.conCuadrante > 0,
    texto:
      negocio.conCuadrante > 0
        ? `${negocio.conCuadrante} en los últimos 30 días.`
        : 'Ningún lead con cuadrante en 30 días: revisa el workflow que califica (el «calificador» del snapshot).',
  });

  if (acceso.tipo !== 'listo') {
    requisitos.push({ clave: 'token', nombre: 'Token de GoHighLevel', ok: false, texto: 'Falta cargar el token o la subcuenta (paso 1).' });
  } else {
    const r = await probarLaSubcuenta({ token: acceso.token, locationId: acceso.locationId });
    requisitos.push({
      clave: 'token',
      nombre: 'Token de GoHighLevel',
      ok: r.tipo === 'datos',
      texto:
        r.tipo === 'datos'
          ? `Abre la subcuenta${r.datos.nombre ? ` «${r.datos.nombre}»` : ''}.`
          : r.fallo.tipo === 'no_autorizado'
            ? 'GoHighLevel rechazó el token para esta subcuenta. Vuelve a cargarlo (paso 1).'
            : 'GoHighLevel no respondió ahora. Vuelve a revisar en un momento.',
    });
  }

  const viva = conexiones.find((c) => c.estado === 'viva');
  requisitos.push({
    clave: 'mcp',
    nombre: 'Conexión del ARIA MCP',
    ok: Boolean(viva),
    texto: viva
      ? `Viva${viva.agentes.length ? `, la usan ${viva.agentes.length} agente(s)` : ''}.`
      : conexiones.length > 0
        ? `Hay ${conexiones.length} conexión(es), ninguna viva: mira el paso 4 de Conexiones.`
        : 'Ninguna: conecta el ARIA MCP en tus agentes (paso 3 de Conexiones).',
  });

  return ok({ cuentaId: cuenta.id, requisitos });
}
