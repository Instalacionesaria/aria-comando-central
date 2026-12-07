// Adaptar con IA las instrucciones o una skill de un agente a un cliente (ARIA MCP, Paso 3). Sólo ARIA.
//
// Dos pasos, en la misma llamada con el cliente:
//   · `preguntas`: la IA lee la guía de la entrevista, el documento BASE y lo que se sabe del cliente (su empresa, su
//     cuenta, los campos de su GoHighLevel) y devuelve lo que dedujo y lo que falta preguntar;
//   · `generar`: con las respuestas, reescribe sólo los bloques adaptables. Lo revisa `validarGeneracion` y se guarda
//     como BORRADOR del cliente (la empresa o una cuenta): el agente no lo recibe hasta que ARIA lo publica.
//
// Gasta la llave de ARIA (`orgPropia`), no la del cliente: la adaptación es un servicio de ARIA. Ninguna transacción
// queda abierta mientras se espera al modelo ni a GoHighLevel.

import { exigir } from '../../../../../lib/autorizacion/portero.ts';
import { ok, rechazo } from '../../../../../lib/autorizacion/respuesta.ts';
import { SIN_SECCION, esDeLaPrincipal } from '../../../../../lib/autorizacion/secciones.ts';
import { auditar } from '../../../../../lib/autenticacion/auditoria.ts';
import { conIdentidad } from '../../../../../lib/datos/capa.ts';
import { resolverAccesoAGhl, resolverLlaveDeIa } from '../../../../../lib/credenciales/resolver.ts';
import { camposPersonalizados } from '../../../../../lib/ghl/cliente.ts';
import { leerJson, llamarAlModelo } from '../../../../../lib/agentes/llamada.ts';
import { MODELO_DEL_ADAPTADOR } from '../../../../../lib/agentes/modelos.ts';
import {
  bloquesAdaptables,
  documentoVigente,
  problemaDeLosBloques,
  subirVersion,
  ultimaVersionDe,
  type TipoDeDocumento,
} from '../../../../../lib/mcp/documentos.ts';
import {
  FORMATO_DE_LA_GENERACION,
  FORMATO_DE_LAS_PREGUNTAS,
  INSTRUCCIONES_DE_LA_GENERACION,
  INSTRUCCIONES_DE_LAS_PREGUNTAS,
  pedidoDeGeneracion,
  pedidoDePreguntas,
  textosDe,
  validarGeneracion,
  type InsumosDelCliente,
  type Respondida,
} from '../../../../../lib/mcp/adaptador.ts';

/** Una llamada al modelo larga (un documento entero de entrada), más lo de antes y lo de después. */
export const maxDuration = 300;
/** Lo que se le da a GoHighLevel para los campos: si no contesta, se sigue sin ellos (la IA pregunta más). */
const ESPERA_DE_GHL_MS = 20_000;
/** Lo que queda para el modelo: lo que reste de `maxDuration` menos este margen para guardar y responder. */
const MARGEN_MS = 30_000;
const BASE = { orgId: null, cuentaId: null };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const texto = (v: unknown, tope: number): string | null => (typeof v === 'string' && v.length <= tope ? v : null);

/**
 * Las preguntas de la llamada con sus respuestas: `[{ id, bloque, pregunta, respuesta }]`. Van las preguntas y no sólo
 * los ids: la generación es otra llamada al modelo, que no vio las preguntas. Con topes para que nadie mande un libro.
 */
function leerRespuestas(crudo: unknown): Respondida[] | null {
  if (!Array.isArray(crudo) || crudo.length > 80) return null;
  const r: Respondida[] = [];
  for (const f of crudo as Record<string, unknown>[]) {
    const id = texto(f?.id, 80);
    const bloque = texto(f?.bloque, 80);
    const pregunta = texto(f?.pregunta, 1_000);
    const respuesta = texto(f?.respuesta, 4_000);
    if (id === null || bloque === null || pregunta === null || respuesta === null) return null;
    r.push({ id, bloque, pregunta, respuesta });
  }
  return r;
}

/** Un texto recortado a su tope (lo que devuelve el modelo en las preguntas, para que generar no lo rechace). */
const recortar = (v: unknown, tope: number): string => (typeof v === 'string' ? v.slice(0, tope) : '');

/** Lo que dedujo la IA en el paso de las preguntas, de vuelta del navegador: sólo su forma, con topes. */
function leerDeducido(crudo: unknown): { bloque: string; dato: string; valor: string; fuente: string }[] | null {
  if (crudo === undefined || crudo === null) return [];
  if (!Array.isArray(crudo) || crudo.length > 100) return null;
  const r = [];
  for (const f of crudo as Record<string, unknown>[]) {
    const [bloque, dato, valor, fuente] = [texto(f?.bloque, 80), texto(f?.dato, 500), texto(f?.valor, 2_000), texto(f?.fuente, 500)];
    if (bloque === null || dato === null || valor === null || fuente === null) return null;
    r.push({ bloque, dato, valor, fuente });
  }
  return r;
}

export async function POST(peticion: Request): Promise<Response> {
  const inicio = Date.now();
  const contexto = await exigir(peticion, ['mcp.administrar'], SIN_SECCION);
  if (contexto instanceof Response) return contexto;
  if (!esDeLaPrincipal(contexto)) return rechazo('no_encontrado');
  let c: Record<string, unknown>;
  try {
    c = (await peticion.json()) as Record<string, unknown>;
  } catch {
    return rechazo('peticion_invalida');
  }
  const paso = c.paso;
  if (paso !== 'preguntas' && paso !== 'generar') return rechazo('peticion_invalida', 'Falta el paso.');
  if (typeof c.agente !== 'string' || typeof c.tipo !== 'string' || typeof c.nombre !== 'string') {
    return rechazo('peticion_invalida', 'Faltan el agente, el tipo o el nombre.');
  }
  const agente = c.agente;
  const tipo = c.tipo as TipoDeDocumento;
  if (tipo !== 'instrucciones' && tipo !== 'skill') return rechazo('peticion_invalida', 'Sólo se adaptan instrucciones y skills.');
  const nombre = c.nombre.trim().toLowerCase();
  const alcance = c.alcance;
  if (alcance !== 'organizacion' && alcance !== 'cuenta') return rechazo('peticion_invalida', 'Se adapta para la empresa o para una cuenta.');
  // La empresa de la pantalla tiene que ser la de la sesión: una pestaña vieja no adapta para otra empresa (ni mezcla
  // las respuestas de un cliente con los datos de otro en el paso de generar).
  if (c.orgId !== contexto.orgEfectiva) return rechazo('version_desactualizada', 'La empresa que estás mirando cambió en otra pestaña: vuelve a cargar esta antes de seguir.');
  const cuenta = alcance === 'cuenta' ? contexto.cuentas.visibles.find((x) => x.id === c.cuentaId) : undefined;
  if (alcance === 'cuenta' && !cuenta) return rechazo('no_encontrado', 'Esa cuenta no es de la empresa que estás mirando.');
  const respuestas = paso === 'generar' ? leerRespuestas(c.respuestas ?? []) : [];
  if (respuestas === null) return rechazo('peticion_invalida', 'Las respuestas no vinieron bien.');
  const deducido = paso === 'generar' ? leerDeducido(c.deducido) : [];
  if (deducido === null) return rechazo('peticion_invalida', 'Lo deducido no vino bien.');
  // La generación va atada a la base sobre la que se prepararon las preguntas.
  const baseVersionId = paso === 'generar' ? c.baseVersionId : null;
  if (paso === 'generar' && (typeof baseVersionId !== 'string' || !UUID.test(baseVersionId))) {
    return rechazo('peticion_invalida', 'Falta la versión del base sobre la que se prepararon las preguntas.');
  }

  // Lo que hace falta de la base, en una transacción corta.
  const leido = await conIdentidad(async (db) => {
    const base = await documentoVigente(db, agente, tipo, nombre, BASE);
    if (!base) return null;
    const guia = await documentoVigente(db, 'adaptador', 'guia_de_entrevista', 'guia', BASE);
    const empresa = await db
      .selectFrom('organizaciones')
      .select(['nombre', 'nicho_principal', 'pais'])
      .where('id', '=', contexto.orgEfectiva)
      .executeTakeFirstOrThrow();
    // La cuenta de la que se leen los campos de GoHighLevel: la elegida, o la por omisión de la empresa.
    const filaCuenta = await db
      .selectFrom('cuentas')
      .select(['id', 'nombre', 'nicho', 'modelo_de_negocio', 'pais', 'es_por_omision'])
      .where('org_id', '=', contexto.orgEfectiva)
      .where('estado', '<>', 'baja')
      .$if(cuenta !== undefined, (q) => q.where('id', '=', cuenta!.id))
      .$if(cuenta === undefined, (q) => q.where('es_por_omision', '=', true))
      .executeTakeFirst();
    return {
      base,
      guia: guia?.contenido ?? null,
      empresa,
      filaCuenta: filaCuenta ?? null,
      llave: await resolverLlaveDeIa(db, contexto.orgPropia),
      ghl: filaCuenta ? await resolverAccesoAGhl(db, contexto.orgEfectiva, { id: filaCuenta.id, esPorOmision: filaCuenta.es_por_omision }) : null,
    };
  });
  if (!leido) return rechazo('no_encontrado', 'No hay un documento base de ARIA con ese agente, tipo y nombre.');
  // Un base guardado antes de que la subida revisara los marcadores: mal marcado, no se adapta (sin gastar).
  const marcas = problemaDeLosBloques(leido.base.contenido);
  if (marcas) return rechazo('peticion_invalida', `El documento base tiene mal marcados sus bloques: ${marcas}`);
  if (bloquesAdaptables(leido.base.contenido).length === 0) {
    return rechazo('peticion_invalida', 'El documento base no tiene bloques adaptables: márcalos con «adaptable» antes de adaptar.');
  }
  if (leido.llave.tipo === 'falta') return rechazo(leido.llave.que);
  if (paso === 'generar' && baseVersionId !== leido.base.versionId) {
    return rechazo('version_desactualizada', `El base cambió desde que preparaste las preguntas (ahora es la v${leido.base.numero}): vuelve a prepararlas.`);
  }

  // Los campos del GoHighLevel del cliente, si hay integración. Si no se pueden leer a tiempo, la IA pregunta más.
  const campos = leido.ghl?.tipo === 'listo' ? await camposPersonalizados(leido.ghl, ESPERA_DE_GHL_MS) : null;
  const insumos: InsumosDelCliente = {
    empresa: { nombre: leido.empresa.nombre, nicho: leido.empresa.nicho_principal, pais: leido.empresa.pais },
    cuenta: leido.filaCuenta
      ? { nombre: leido.filaCuenta.nombre, nicho: leido.filaCuenta.nicho, modeloDeNegocio: leido.filaCuenta.modelo_de_negocio, pais: leido.filaCuenta.pais }
      : null,
    camposDeGhl: campos ? campos.map((f) => ({ nombre: f.nombre, tipo: f.tipo, clave: f.clave })) : null,
  };

  const comun = {
    agente: 'adaptador' as const,
    modelo: MODELO_DEL_ADAPTADOR,
    llave: leido.llave.claveIa,
    orgId: contexto.orgPropia,
    usuarioId: contexto.usuarioId,
    ref: leido.base.versionId,
    // Lo que queda de `maxDuration`, menos el margen: si no, la función se corta con la llamada ya pagada.
    espera: Math.max(30_000, maxDuration * 1_000 - MARGEN_MS - (Date.now() - inicio)),
    leer: leerJson,
  };

  if (paso === 'preguntas') {
    const r = await llamarAlModelo({
      ...comun,
      donde: 'las preguntas del adaptador',
      // Hasta 80 preguntas y 100 deducciones en JSON, más el pensamiento: con esfuerzo medio, como el cerebro.
      techo: 16_000,
      esfuerzo: 'medium',
      instrucciones: INSTRUCCIONES_DE_LAS_PREGUNTAS,
      mensajes: [{ role: 'user', content: pedidoDePreguntas({ guia: leido.guia, base: leido.base.contenido, insumos }) }],
      formato: FORMATO_DE_LAS_PREGUNTAS,
    });
    if (r.tipo === 'fallo') return rechazo('modelo_no_disponible', `${r.situacion} · ref ${r.ref}`);
    const d = r.datos as { preguntas?: Record<string, unknown>[]; deducido?: Record<string, unknown>[] };
    // Con los mismos topes que `generar` exige a la vuelta: si no, una respuesta larga del modelo dejaría la
    // generación sin salida. Los ids se rehacen únicos.
    const preguntas = (Array.isArray(d?.preguntas) ? d.preguntas : []).slice(0, 80).map((q, i) => ({
      id: `p${i + 1}`,
      bloque: recortar(q?.bloque, 80),
      pregunta: recortar(q?.pregunta, 1_000),
      por_que: recortar(q?.por_que, 1_000),
    }));
    const deducidoDelModelo = (Array.isArray(d?.deducido) ? d.deducido : []).slice(0, 100).map((x) => ({
      bloque: recortar(x?.bloque, 80),
      dato: recortar(x?.dato, 500),
      valor: recortar(x?.valor, 2_000),
      fuente: recortar(x?.fuente, 500),
    }));
    return ok({
      base: { versionId: leido.base.versionId, numero: leido.base.numero },
      bloques: bloquesAdaptables(leido.base.contenido).map((b) => b.nombre),
      preguntas,
      deducido: deducidoDelModelo,
      conGhl: campos !== null,
      // Sin la guía la IA adapta sin el método de ARIA: la pantalla lo dice.
      conGuia: leido.guia !== null,
    });
  }

  const r = await llamarAlModelo({
    ...comun,
    donde: 'la generación del adaptador',
    techo: 32_000,
    esfuerzo: 'medium',
    instrucciones: INSTRUCCIONES_DE_LA_GENERACION,
    mensajes: [
      {
        role: 'user',
        content: pedidoDeGeneracion({ guia: leido.guia, base: leido.base.contenido, tipo, insumos, deducido, respuestas }),
      },
    ],
    formato: FORMATO_DE_LA_GENERACION,
  });
  if (r.tipo === 'fallo') return rechazo('modelo_no_disponible', `${r.situacion} · ref ${r.ref}`);
  // Lo que vino del CLIENTE vale como fuente: sus datos y sus respuestas (su sitio web, el nombre de uno de sus campos).
  // Lo deducido y el texto de las preguntas los escribió el modelo: van en el pedido, pero no avalan nada.
  const v = validarGeneracion(leido.base.contenido, r.datos, textosDe({ insumos, respuestas: respuestas.map((x) => x.respuesta) }), tipo);
  if (v.tipo === 'rechazo') return rechazo('modelo_no_disponible', `La adaptación no pasó la revisión: ${v.motivo} Vuelve a generarla.`);

  return conIdentidad(async (db) => {
    const donde = { agente, tipo, nombre, orgId: contexto.orgEfectiva, cuentaId: cuenta?.id ?? null };
    const s = await subirVersion(db, {
      ...donde,
      contenido: v.contenido,
      versionEsperada: await ultimaVersionDe(db, donde),
      autor: contexto.usuarioId,
      origen: 'ia',
      basadaEn: leido.base.versionId,
      estado: 'borrador',
      nota: `Adaptado con IA desde la base v${leido.base.numero}. ${v.resumen}`,
    });
    if (s.tipo === 'invalido') return rechazo('peticion_invalida', s.motivo);
    if (s.tipo === 'conflicto') return rechazo('version_desactualizada');
    await auditar(db, { accion: 'mcp_documento_cambiado', usuarioId: contexto.usuarioId, orgId: contexto.orgPropia, detalle: { documento: s.documentoId } });
    return ok({ documentoId: s.documentoId, version: s.version, resumen: v.resumen }, 201);
  });
}
