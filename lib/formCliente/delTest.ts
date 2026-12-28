// El modo `test` del formulario de cliente, del lado de los agentes (2026-12-28).
//
// ═══════════════════════════════════════════════════════════════════════════════
// POR QUÉ
//
// El test sirve para mostrar los agentes en vivo empezando por el Brief: el lead no llenó el formulario de captación, no
// tuvo llamada ni pasó por los dos primeros agentes. Sin nada de eso el Brief sale casi vacío y el Research se detiene.
//
//   · Lo respondido en el test viaja en la respuesta de `abrir_corrida`, como el enlace del Welcome
//     (`lib/onboarding/enlaceDelExpediente.ts`) y por lo mismo: es la herramienta que el agente llama siempre, y GHL no
//     se entera de una nueva. Las instrucciones publicadas no cambian: lo que hay que hacer va junto con los datos.
//   · Al guardar su ficha el Brief, la plataforma pone `research-iniciar`, que normalmente sale al enviar el Welcome: la
//     demostración no espera a que alguien lo llene. Una vez por envío. El Estratega ya lo dispara el Research.
//   · El Research y el Estratega abren UNA corrida por contacto y por día, y con una repetida terminan. Una segunda
//     demostración del mismo contacto ese día se quedaría en el Brief: se les dice que abran otra (`OTRA_VEZ`).
//
// Vale mientras el test sea lo último que se envió de ese contacto: si después paga de verdad, sus agentes trabajan normal.
// ═══════════════════════════════════════════════════════════════════════════════

import { sql } from 'kysely';
import { conOrganizacion, datos } from '../datos/contexto.ts';
import { dispararConEtiqueta, LAS_DE_GHL, PAUSAS_MS, type EtiquetasDeGhl } from '../ghl/dispararConEtiqueta.ts';
import { ambitoDelInquilino, type InquilinoDelMcp } from '../mcp/inquilino.ts';
import { ESTRATEGA_DE_PERSONAS, RESEARCH_DE_PERSONAS } from '../mcp/modoPersonas.ts';
import { ETIQUETA_DEL_RESEARCH } from '../onboarding/enviar.ts';
import { conPedidos } from '../panelMcp/embudo.ts';
import { CAMPOS, type Respuestas } from './formulario.ts';

/** Lo que se le dice a cada agente junto con los datos. */
const QUE_HACER: Readonly<Record<string, readonly string[]>> = {
  brief: [
    'DEMOSTRACIÓN: este cliente llenó un formulario corto y no tiene ficha del lead ni llamada de venta. Es normal: no falles la corrida.',
    '- Lo de «respuestas» lo dijo él: trátalo como DICHO, en lugar de la ficha y de la llamada del PASO 2.',
    '- En el PASO 3 empieza por su Instagram o su web, y busca su negocio por el nombre y la ciudad.',
    '- Escribe siempre rubro, nicho, nicho_cual, pais_venta y ciudades: los necesita el agente que sigue. Lo demás que no conste va «Por responder».',
  ],
  research: [
    'DEMOSTRACIÓN: este cliente todavía no llena su onboarding y no tiene ficha del lead. Es normal: no falles la corrida por eso.',
    '- Saca lo que vende, el nicho, el país y la ciudad de «respuestas» y de la ficha de cliente 1. Si el nicho es amplio, elige tú el segmento más claro que calce con lo que vende, y dilo. Esto reemplaza la regla del PASO 3 y la de tu skill que mandan fallar la corrida por «nicho genérico»: aquí NO valen.',
    ...RESEARCH_DE_PERSONAS,
  ],
  estratega: [
    'DEMOSTRACIÓN: este cliente todavía no llena su onboarding. Es normal: no falles la corrida por eso.',
    '- Lo que falte sácalo de «respuestas», de la ficha de cliente 1 y del research, y marca como supuesto lo demás.',
    ...ESTRATEGA_DE_PERSONAS,
  ],
  funnel_builder: [
    'DEMOSTRACIÓN: este cliente todavía no llena su onboarding. Es normal: no falles la corrida por eso.',
    '- Lo que falte sácalo de «respuestas», de la estrategia y del research, y marca como supuesto lo demás.',
  ],
  copywriter: [
    'DEMOSTRACIÓN: este cliente todavía no llena su onboarding. Es normal: no falles la corrida por eso.',
    '- Lo que falte sácalo de «respuestas», de la estrategia y del embudo, y marca como supuesto lo demás.',
  ],
};

/** Para la corrida repetida que es de una demostración anterior, o que falló. Un disparo doble de la misma no lo recibe. */
const OTRA_VEZ =
  '- ESTA CORRIDA ES DE ANTES: aunque diga "reutilizada": true, no termines. Vuelve a llamar abrir_corrida con la misma clave seguida de :demo:[fecha y hora exacta de ahora], y sigue con esa corrida.';

export interface DatosDelTest {
  respuestas: Record<string, string>;
  que_hacer: string;
}

/** El último envío del contacto de una corrida, si es un test. */
async function elTestDeLaCorrida(corridaId: string) {
  const { rows } = await sql<{ id: string; respuestas: Respuestas; ghl_contact_id: string; cuenta_id: string; de_antes: boolean }>`
    select f.id, f.respuestas, k.ghl_contact_id, f.cuenta_id,
           (c.estado <> 'abierta' and (c.abierta_el < f.enviado_el or c.estado = 'fallida')) as de_antes
      from negocio.corridas_de_agente c
      join negocio.contactos k on k.org_id = c.org_id and k.id = c.contacto_id
      join lateral (select * from negocio.formularios_de_cliente x
                     where x.org_id = c.org_id and x.cuenta_id = c.cuenta_id and x.contacto_id = c.contacto_id
                     order by x.enviado_el desc, x.id limit 1) f on true
     where c.id = ${corridaId}::uuid and f.modo = 'test'`.execute(datos());
  return rows[0] ?? null;
}

/** Lo que se suma a `abrir_corrida`, o `null` si el lead no es de un test. */
export async function datosDelTest(inquilino: InquilinoDelMcp, corridaId: string, agente: string): Promise<DatosDelTest | null> {
  if (!Object.hasOwn(QUE_HACER, agente)) return null;
  const f = await conOrganizacion(ambitoDelInquilino(inquilino), () => elTestDeLaCorrida(corridaId));
  if (!f) return null;
  // Con la pregunta y no con la clave. Sin el correo ni el teléfono: los agentes no los escriben ni los necesitan.
  const respuestas = Object.fromEntries(
    CAMPOS.test.filter((c) => c.tipo !== 'correo' && c.tipo !== 'telefono' && f.respuestas[c.clave] !== undefined).map((c) => [c.etiqueta, f.respuestas[c.clave]!]),
  );
  // El Brief no lo necesita: su clave lleva la hora. Los dos últimos tampoco: la suya sale de su pedido (`mcp/pedidos.ts`).
  const pasos = f.de_antes && agente !== 'brief' && conPedidos(agente) === null ? [...QUE_HACER[agente]!, OTRA_VEZ] : QUE_HACER[agente]!;
  return { respuestas, que_hacer: pasos.join('\n') };
}

export type PasoAlResearch = 'no_toca' | 'disparado' | 'fallo';

/**
 * El Brief de un test guardó su ficha: dispara al Research. La toma (`research_el`) es atómica, así que dos guardados del
 * mismo Brief no lo disparan dos veces. El Brief guarda una sola vez, así que acá se insiste; si GHL no la acepta nunca, la
 * marca se suelta (`research_el` nulo) y el Research se arranca poniendo la etiqueta a mano o repitiendo el test.
 */
export async function pasarAlResearch(
  inquilino: InquilinoDelMcp,
  corridaId: string,
  ghl: EtiquetasDeGhl = LAS_DE_GHL,
  pausas: readonly number[] = PAUSAS_MS,
): Promise<PasoAlResearch> {
  const ambito = ambitoDelInquilino(inquilino);
  const tomado = await conOrganizacion(ambito, async () => {
    const f = await elTestDeLaCorrida(corridaId);
    if (!f) return null;
    const { rows } = await sql<{ id: string }>`
      update negocio.formularios_de_cliente f set research_el = now()
        from negocio.corridas_de_agente c
       where f.id = ${f.id}::uuid and f.research_el is null
         and c.id = ${corridaId}::uuid and c.agente = 'brief' and c.estado = 'lista' and c.abierta_el >= f.enviado_el
      returning f.id`.execute(datos());
    return rows[0] ? f : null;
  });
  if (!tomado) return 'no_toca';

  const puesta = await dispararConEtiqueta({ orgId: inquilino.orgId, cuentaId: tomado.cuenta_id, ghlContactId: tomado.ghl_contact_id }, ETIQUETA_DEL_RESEARCH, ghl, pausas);
  if (!puesta) {
    await conOrganizacion(ambito, () =>
      datos().updateTable('formularios_de_cliente').set({ research_el: null } as never).where('id', '=', tomado.id).execute(),
    );
    return 'fallo';
  }
  return 'disparado';
}
