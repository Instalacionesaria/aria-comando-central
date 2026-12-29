// Las reglas que el servidor le suma a las instrucciones y a las skills de una empresa que no es ARIA (2026-12-22).
//
// ═══════════════════════════════════════════════════════════════════════════════
// POR QUÉ
//
// Las instrucciones y las skills base están escritas para ARIA: su oferta (el Accelerator), a quién le vende (agencias
// de marketing) y sus nombres. En la prueba real de nivel 2, el Sales Assistant de otra empresa le sugirió al closer
// «proponer Accelerator» y marcó como alerta que el lead no fuera una agencia. Una empresa puede tener sus propias
// instrucciones, pero casi ninguna las va a cargar el primer día, y con las de base la ficha no puede nombrar a ARIA.
//
// Va acá y no en los documentos: no depende de lo que ARIA o la empresa hayan subido, vale también para una versión
// propia, y ARIA (la organización principal) sigue recibiendo los suyos (sólo se le suma cuánto prellena el Brief). La base tiene el control de
// lo mismo: `agentes._nombra_a_aria` (148) rechaza una ficha que nombre a ARIA o su oferta.
// ═══════════════════════════════════════════════════════════════════════════════

import type { Pregunta } from '../onboarding/formulario.ts';
import { pasosDe, preguntasDe, type Plantilla } from '../onboarding/plantillas.ts';
import { etiquetaEditable } from '../onboarding/preguntasDeLaEmpresa.ts';
import { ESTRATEGA_DE_PERSONAS, REINTENTO, RESEARCH_DE_PERSONAS } from './modoPersonas.ts';

const TITULO = 'REGLAS DE ESTA EMPRESA (mandan sobre todo lo anterior y sobre tus skills)';

/** Lo que hacen estos dos lo ve el público del cliente: su marca SÍ se escribe, y la línea que la evita les estorba (155). */
const LLEVAN_LA_MARCA_DEL_CLIENTE: readonly string[] = ['funnel_builder', 'copywriter'];
const SIN_EL_NOMBRE = '- Tampoco hace falta el nombre de la empresa: escribe «la oferta», «el servicio» o «el equipo».';

const PARA_TODOS = [
  '- Trabajas para una empresa que NO es ARIA y que tiene su propia oferta. En lo que guardas nunca escribas «ARIA IA», «Comando Central», «Accelerator» ni «ARIA Accelerator», aunque la plantilla o los ejemplos los traigan: la base rechaza la ficha.',
  SIN_EL_NOMBRE,
  '- Si sabes qué vende la empresa por la llamada o por la ficha del lead, habla de eso con sus palabras. Si no lo sabes, no lo inventes.',
];

/** Los agentes cuya ficha firma quien vende: en la empresa de nivel 2 de ARIA pueden nombrar a ARIA IA (158). Los demás
 *  escriben sobre el negocio del cliente, y ahí la base la sigue rechazando. */
const PUEDEN_NOMBRAR_A_ARIA: readonly string[] = ['sales_assistant', 'sales_coach', 'brief'];

const PARA_LA_QUE_VENDE_COMO_ARIA = [
  '- Trabajas para la empresa de ARIA que atiende a negocios finales. Vende con la marca ARIA IA: puedes nombrarla. NO vende el Accelerator, que es el programa para agencias: en lo que guardas nunca escribas «Accelerator», «ARIA Accelerator» ni «Comando Central», aunque la plantilla o los ejemplos los traigan: la base rechaza la ficha.',
  '- A lo que se vende llámalo «la oferta» o «el servicio», o con el nombre que se le dio en la llamada.',
  PARA_TODOS[2]!,
];

/** Las preguntas que el Brief puede deducir, con el nombre que les da su skill. Las mismas de `SE_PUEDEN_DEDUCIR`
 *  (`lib/onboarding/prerelleno.ts`), que es la que decide qué se ofrece: la prueba 531 las cruza. */
export const SE_DEDUCEN: readonly string[] = [
  'rubro',
  'servicios',
  'como_compran',
  'mercados',
  'zona',
  'modelo_pago',
  'canales',
  'clientes_nuevos',
  'crm',
  'nicho',
  'nicho_cual',
  'pais_venta',
  'ciudades',
  'oferta',
];

/** Lo mismo en la plantilla de negocios: `SE_PUEDEN_DEDUCIR_DE_NEGOCIOS`. */
export const SE_DEDUCEN_DE_NEGOCIOS: readonly string[] = [...SE_DEDUCEN.filter((c) => c !== 'nicho' && c !== 'oferta'), 'tipo_cliente'];

/** Cuánto prellena el Brief para el Welcome de la plataforma. También va en ARIA, que desde el 2026-12-26 manda a sus
 *  compradores a ese mismo Welcome, con sus preguntas. */
function cuantoPrellena(plantilla: Plantilla): readonly string[] {
  const total = preguntasDe(plantilla).length;
  const deNegocios = plantilla === 'negocios';
  return [
    'CUÁNTO PRELLENAS (manda sobre el PASO 4 de tus instrucciones y sobre las secciones 3, 4 y 5 de la skill)',
    `- YA NO SE PREGUNTA caso_exito («¿Nos autorizas a usar tus resultados como caso de éxito?»): no pongas su fila en la ficha ni la nombres en «Lo que solo tú puedes responder», aunque tus instrucciones o tu skill la traigan. Las preguntas son ${total}, y ése es el total de «N de M respuestas» salvo que otra regla diga otro.`,
    `- REPASO: antes de armar la ficha recorre las ${total} preguntas UNA POR UNA contra la transcripción y la ficha del lead. Cada una termina en dicho, deducido o por responder. Cuenta también lo dicho de pasada: «sí, en un Excel» responde crm.`,
    '- DICHO: el cliente lo dijo. Se escribe como siempre. capacidad y base_clientes también se escriben si dijo la cifra en la llamada, y entonces salen de «Lo que solo tú puedes responder».',
    `- DEDUCIDO: no lo dijo con esas palabras, pero se desprende de un hecho concreto que sí dijo. Sólo en estas preguntas: ${(deNegocios ? SE_DEDUCEN_DE_NEGOCIOS : SE_DEDUCEN).join(', ')}. La celda lleva la respuesta; debajo, en .de, «Lo dedujimos de tu llamada: confírmalo»; y la fila lleva, además de data-clave y data-valor, el atributo data-origen="deducido" (este atributo sí se permite).`,
    deNegocios
      ? '- Ejemplos: administra casas de playa para alquilar → rubro «Eventos y turismo»; todos sus clientes son del sur de Lima → pais_venta «Perú», ciudades «Lima»; vende a propietarios de casas de playa → tipo_cliente «A personas» y nicho_cual «Propietarios de casas de playa al sur de Lima»; «uno cada uno o dos meses» → clientes_nuevos con data-valor="1".'
      : '- Ejemplos: administra casas de playa para alquilar → rubro «Eventos y turismo»; todos sus clientes son del sur de Lima → pais_venta «Perú», ciudades «Lima»; vende a propietarios de casas de playa → nicho «Sí, tengo uno» y nicho_cual «Propietarios de casas de playa al sur de Lima»; «uno cada uno o dos meses» → clientes_nuevos con data-valor="1".',
    '- Nunca deduzcas una cifra de dinero, metas, leads, citas, horas, antigüedad, experiencia ni trasfondo: si no lo dijo, «Por responder». Que no mencione algo no es una respuesta: si no habló de agentes de IA, no es «No».',
    '- En «N de M respuestas ya escritas», N cuenta las dichas y las deducidas.',
  ];
}

/** Las preguntas del Welcome que responde el comprador de una empresa, para su Brief: la skill trae las de ARIA. Salen de la
 *  plantilla, así la ficha y el formulario dicen siempre lo mismo. */
function lasPreguntasDeNegocios(): readonly string[] {
  const pasos = pasosDe('negocios');
  const mercado = pasos.at(-1)!;
  const TIPOS: Readonly<Record<string, string>> = { opcion: 'una opción', multiple: 'varias opciones', numero: 'número' };
  const fila = (p: Pregunta) => `  ${p.clave} → «${etiquetaEditable(p)}»`;
  const conSuTipo = (p: Pregunta) => `${fila(p)} (${TIPOS[p.tipo] ?? 'texto'}${p.opciones ? `: ${p.opciones.join(' | ')}` : ''})`;
  return [
    'LAS PREGUNTAS DE ESTE FORMULARIO (reemplazan la lista y la plantilla de tu skill)',
    '- El cliente de esta empresa no responde el formulario de las agencias. La sección 5 de la ficha, «Tu mercado», lleva SÓLO estas filas, en este orden, con su data-clave (y su data-valor, como dice tu skill para cada tipo):',
    ...mercado.preguntas.map(conSuTipo),
    '- NO pongas estas filas, ni como «Por responder» ni en «Lo que solo tú puedes responder»: nicho_modo, nicho_candidatos, nicho_categorias_interes, experiencia_industrias, experiencia_previa, oferta_tipo, ltv_minimo.',
    '- nicho_detalle es a quién le QUIERE vender, en una frase concreta: quién es, dónde está y qué viene a resolver. brief_competidores y brief_diferencia, sólo si él lo dijo: un competidor que encontraste tú no va en su ficha.',
    '- Las secciones 1 a 4 llevan las mismas filas y claves de tu skill, con estas palabras:',
    ...pasos.slice(0, -1).flatMap((p) => p.preguntas).map(fila),
  ];
}

const LA_LISTA_VA_EN_LA_SKILL = '- Las preguntas de este formulario NO son las de tu skill: su lista viene al final de ella, en LAS PREGUNTAS DE ESTE FORMULARIO, y es la que vale.';

/** Cómo se lee la ficha de cliente 2 de un comprador de una empresa: no trae las respuestas que las skills buscan. */
const DE_DONDE_SALE_EL_NICHO =
  '- LAS PREGUNTAS DE LA FICHA DE CLIENTE 2 SON OTRAS: no trae «nicho» ni «¿Qué les vas a ofrecer?». «Describe a tu cliente ideal» ES el nicho definido; «¿Le vendes a personas o a empresas?», el tipo de comprador («A los dos»: el que describa su cliente ideal); «¿Qué servicio quieres vender más?», con su precio y su promoción, es la oferta con la que se trabaja. Si la ficha trae las preguntas de antes, léelas como siempre.';

const POR_AGENTE: Readonly<Record<string, readonly string[]>> = {
  sales_assistant: [
    '- Ruta sugerida: prioriza y valida → «Propuesta en la llamada»; financia → «Propuesta con opción de pago»; descarta → «No aplica»; sin cuadrante → «Por definir en la llamada».',
    '- Viene de: si la fuente dice «VSL», escribe «Video».',
    '- Que el negocio del lead no sea una agencia de marketing NO es una alerta: esta empresa puede venderle a otro rubro. No midas al lead contra el cliente ideal de ARIA.',
    '- En el objetivo, el cierre y las objeciones habla de «la oferta», sin nombre ni precio.',
  ],
  sales_coach: [
    '- En los próximos pasos y en el borrador de seguimiento usa el nombre de lo que se vendió como se dijo en la llamada; si no se dijo, «la propuesta».',
    '- Si la ficha del lead nombra el Accelerator o «el programa», no lo repitas: escribe «la oferta».',
  ],
  brief: [
    '- La ficha la recibe el cliente de esta empresa. Arriba y al pie no va ningún nombre de empresa: el pie empieza con «Preparado para ti con…».',
  ],
  research: [
    DE_DONDE_SALE_EL_NICHO,
    '- Un cliente ideal amplio («adultos de Lima») no detiene la corrida: bájalo tú con su servicio y su zona, y márcalo supuesto. El tipo de oferta, el LTV mínimo y la experiencia previa no se le preguntaron: no los pongas en «Datos que faltan del Brief».',
    '- Los competidores que nombra son los primeros de la pregunta 3: búscalos por su web o su Instagram y completa con otros. «¿Por qué te eligen a ti?» es lo que dice él, no evidencia: compruébalo en sus reseñas antes de usarlo.',
    '- El documento habla del mercado del cliente. No lo firmes ni nombres quién lo hizo.',
    '- Una cita cuenta para un dolor sólo si su texto describe ESE dolor. Antes de escribir «N reseñas», relee cada una y cuenta sólo las que lo dicen.',
    '- UNA CIFRA POR DATO: cada número sale una vez, con su cuenta, y se repite IGUAL en el resumen, las tablas y las conclusiones. Antes de la última tanda, compáralos; si dos no coinciden, corrige la sección y vuelve a mandarla.',
  ],
  estratega: [
    DE_DONDE_SALE_EL_NICHO,
    '- Construye la oferta sobre ese servicio, uno solo; los demás van después, para quien ya es cliente. Su promoción o primera consulta es la entrada natural: úsala si la tiene.',
    '- La estrategia es para el negocio del cliente. No la firmes ni pongas a ARIA de ejemplo.',
  ],
  funnel_builder: [
    DE_DONDE_SALE_EL_NICHO,
    '- El modo sin «¿Qué les vas a ofrecer?» es EMPRESA, salvo que lo que vende sea un sistema de IA con su marca. Si pidió no atraer a cierto tipo de cliente, el formulario lo filtra.',
    '- Los agentes y la landing son del cliente: llevan SU marca y hablan en nombre de SU negocio, nunca de la empresa que le vendió ni de ARIA. Vale también dentro de los prompts que se copian.',
  ],
  copywriter: [
    DE_DONDE_SALE_EL_NICHO,
    '- «¿Por qué te eligen a ti y no a otro?» es la ventaja en sus palabras: úsala sin convertirla en una cifra. Su primera consulta o promoción se puede nombrar sin montos ni porcentajes; si no tiene, no la inventes. El precio, los descuentos y la garantía siguen las reglas de siempre.',
    '- El guion y los anuncios llevan la marca del cliente y los firma su negocio. No nombres a la empresa que le vendió ni a ARIA.',
  ],
};

/** Lo que va sólo en las instrucciones: es largo, y repetirlo en cada skill (el Estratega lee seis) sería gastar contexto. */
const SOLO_EN_LAS_INSTRUCCIONES: Readonly<Record<string, readonly string[]>> = {
  research: [REINTENTO, ...RESEARCH_DE_PERSONAS],
  estratega: [REINTENTO, ...ESTRATEGA_DE_PERSONAS],
};
const RECORDATORIO = '- Si el cliente le vende a personas, vale el MODO PERSONAS de tus instrucciones por encima de esta skill.';

/** El bloque de reglas de un agente en una empresa que no es ARIA. Para la principal, vacío (su texto no cambia), salvo el
 *  Brief: cuánto prellena para el Welcome. */
export function reglasDeLaEmpresa(agente: string, inquilino: { esDeLaPrincipal: boolean; vendeComoAria?: boolean }, tipo: 'instrucciones' | 'skill' = 'instrucciones'): string {
  if (inquilino.esDeLaPrincipal) return agente === 'brief' ? `\n\n${cuantoPrellena('original').join('\n')}\n` : '';
  const suyas = Object.hasOwn(POR_AGENTE, agente) ? [...POR_AGENTE[agente]!] : [];
  // La lista de preguntas va una vez, al final de la skill que reemplaza.
  if (agente === 'brief') suyas.push(...cuantoPrellena('negocios'), ...(tipo === 'skill' ? lasPreguntasDeNegocios() : [LA_LISTA_VA_EN_LA_SKILL]));
  if (Object.hasOwn(SOLO_EN_LAS_INSTRUCCIONES, agente)) suyas.push(...(tipo === 'skill' ? [RECORDATORIO] : SOLO_EN_LAS_INSTRUCCIONES[agente]!));
  const deTodos =
    inquilino.vendeComoAria && PUEDEN_NOMBRAR_A_ARIA.includes(agente)
      ? PARA_LA_QUE_VENDE_COMO_ARIA
      : LLEVAN_LA_MARCA_DEL_CLIENTE.includes(agente)
        ? PARA_TODOS.filter((l) => l !== SIN_EL_NOMBRE)
        : PARA_TODOS;
  return `\n\n${[TITULO, ...deTodos, ...suyas].join('\n')}\n`;
}
