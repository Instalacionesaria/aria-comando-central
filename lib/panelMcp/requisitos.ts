// «¿Está todo listo?» para una cuenta: lo que el snapshot y la integración tienen que traer (tanda E del nivel 2,
// 2026-12-16; sacado de su ruta el 2026-12-23 para que también lo use la lista de empresas de ARIA).
//
// La usan `POST /api/panel-mcp/requisitos` (la cuenta que muestra el panel) y `POST /api/admin/organizaciones/[id]/revisar`
// (ARIA, una empresa o un cliente suyo sin entrar). Quién puede y qué cuenta lo decide cada ruta ANTES, y cada una lee lo
// de negocio con su ámbito. Acá, lo de identidad y la prueba del token contra GoHighLevel. No escribe nada, y nunca
// devuelve un token.

import { conIdentidad } from '../datos/capa.ts';
import { resolverAccesoAGhl } from '../credenciales/resolver.ts';
import { probarLaSubcuenta } from '../ghl/cliente.ts';
import { conexionesDe } from '../mcp/autorizacion.ts';
import { fathomDeLaEmpresa30, type LoDeLaCuenta } from './actividad.ts';
import { fathomDelPanel, fathomDeLosClientes } from './integracion.ts';

export interface Requisito {
  clave: string;
  nombre: string;
  ok: boolean;
  texto: string;
  /** Lo que no se puede comprobar desde aquí: se revisa a mano y no cuenta en «X de Y listos» (tanda F4). */
  aMano?: true;
}

/** @param deUnCliente si se mira a la cuenta como la de un cliente (el nivel 3): su Fathom es el suyo, no el de la empresa. */
export async function requisitosDeLaCuenta(
  orgId: string,
  cuenta: { id: string; nombre: string; esPorOmision: boolean },
  negocio: LoDeLaCuenta,
  deUnCliente: boolean,
): Promise<Requisito[]> {
  const { acceso, conexiones, fathom, fathomSuyo } = await conIdentidad(async (db) => ({
    acceso: await resolverAccesoAGhl(db, orgId, { id: cuenta.id, esPorOmision: cuenta.esPorOmision }),
    conexiones: await conexionesDe(db, orgId, [cuenta.id]),
    // El Fathom de la empresa (la 143). `null` para ARIA: el suyo está en Vercel.
    fathom: await fathomDelPanel(db, orgId, false),
    // El de un cliente (la 150), sólo en su panel: en el de la empresa, sus grabaciones van por el de la empresa.
    fathomSuyo: deUnCliente ? ((await fathomDeLosClientes(db, orgId, [cuenta], () => false))[0] ?? null) : null,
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
    requisitos.push({ clave: 'token', nombre: 'Token de GoHighLevel', ok: false, texto: 'Falta cargar el token o la subcuenta (paso 2 de Conexiones).' });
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
            ? 'GoHighLevel rechazó el token para esta subcuenta. Vuelve a cargarlo (paso 2 de Conexiones).'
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
        ? `Hay ${conexiones.length} conexión(es), ninguna viva: mira el paso 2 de Conexiones.`
        : 'Ninguna: conecta el ARIA MCP en tus agentes (paso 4 de Conexiones).',
  });

  /* ── LO DEL NIVEL 2 (tanda F4, 2026-12-17): sólo para las empresas. ARIA tiene su Fathom en Vercel. ── */
  if (fathom) {
    if (cuenta.esPorOmision) {
      // Con la organización entera a la vista (lo abre la función): el foco de la sesión en un cliente la recortaría a
      // ése. El cliente final no llega acá: `veLaActividad` exige que ninguna de sus cuentas sea la por omisión.
      const deLaEmpresa = await fathomDeLaEmpresa30(orgId);
      // El Fathom es de la empresa (uno solo); sus llamadas quedan en la cuenta de cada lead: se cuenta la empresa entera.
      const conectado = fathom.estado === 'activa';
      requisitos.push({
        clave: 'fathom',
        nombre: 'Fathom de la empresa',
        ok: conectado && deLaEmpresa.guardadas > 0,
        texto: !conectado
          ? 'Falta cargar el secreto de su webhook (Conexiones › Fathom y Apify).'
          : deLaEmpresa.llegaron === 0
            ? 'Conectado, pero no llegó ninguna grabación en 30 días.'
            : deLaEmpresa.guardadas === 0
              ? `Llegaron ${deLaEmpresa.llegaron} grabación(es) en 30 días y ninguna se guardó en un lead: revisa que el título sea «[nombre] - ${fathom.sufijo ?? 'ARIA'}».`
              : `${deLaEmpresa.guardadas} llamada(s) de venta guardadas en 30 días.`,
      });
    }
    if (fathomSuyo) {
      const conectado = fathomSuyo.estado === 'activa';
      requisitos.push({
        clave: 'fathom',
        nombre: 'Fathom',
        ok: conectado && negocio.fathomGuardadas30 > 0,
        texto: !conectado
          ? 'Falta cargar el secreto de su webhook (Conexiones › Fathom y Apify).'
          : negocio.fathom30 === 0
            ? 'Conectado, pero no llegó ninguna grabación en 30 días.'
            : negocio.fathomGuardadas30 === 0
              ? `Llegaron ${negocio.fathom30} grabación(es) en 30 días y ninguna se guardó en un lead: revisa que el título sea «[nombre] - ${fathomSuyo.sufijo ?? 'ARIA'}».`
              : `${negocio.fathomGuardadas30} llamada(s) de venta guardadas en 30 días.`,
      });
    }
  }
  // El Welcome de los compradores: el de cada empresa y, desde el 2026-12-26, el de ARIA. Un cliente no tiene uno para SUS
  // compradores: es la cuenta final (2026-12-23).
  if (cuenta.esPorOmision) {
    requisitos.push({
      clave: 'onboarding',
      nombre: 'Onboarding de los compradores',
      ok: negocio.onboardingsEnviados > 0 && negocio.onboardingsSinGhl === 0,
      texto:
        negocio.onboardingsEnviados === 0
          ? 'Ningún comprador lo llenó todavía. El enlace lo pone el Brief en la ficha de cliente.'
          : negocio.onboardingsSinGhl > 0
            ? `${negocio.onboardingsEnviados} enviado(s); ${negocio.onboardingsSinGhl} no quedaron escritos en GoHighLevel: mira «Ficha de cliente 2» en Actividad y reinténtalos.`
            : `${negocio.onboardingsEnviados} enviado(s), todos escritos en GoHighLevel.`,
    });
  }
  if (fathom) {
    if (!cuenta.esPorOmision) {
      // En la empresa la etiqueta la pone el Welcome al enviarse; un cliente no tiene Welcome para sus compradores.
      requisitos.push({
        clave: 'research',
        nombre: 'El arranque del Research',
        ok: false,
        aMano: true,
        texto: 'Se hace a mano: cuando esté la ficha del Brief, agrega la etiqueta research-iniciar al contacto en GoHighLevel. El Estratega arranca solo después.',
      });
    }
    requisitos.push({
      clave: 'apps',
      nombre: 'Las apps de cada agente en GoHighLevel',
      ok: false,
      aMano: true,
      texto: 'Se revisa a mano: en cada agente, el ARIA MCP conectado; en el Research, también la app de Apify con su token.',
    });
  }

  return requisitos;
}
