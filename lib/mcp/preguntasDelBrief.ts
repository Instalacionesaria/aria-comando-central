// Lo que el Brief tiene que saber de las preguntas que su empresa ajustó en el Welcome (nivel 2, 2026-12-22; 149).
//
// La ficha de cliente 1 le muestra al comprador las preguntas del Welcome, unas ya escritas y otras «Por responder», y su
// enlace lleva al formulario. Si la empresa ocultó una pregunta, la ficha no puede prometerla; y si la dice con otras
// palabras, las dos tienen que decir lo mismo. La `data-clave` no cambia nunca: es la que alimenta el prerrelleno.
//
// Sólo el Brief, y sólo en una empresa que no es ARIA con algún ajuste: a las demás el texto les llega igual que antes.
// Los textos de la empresa van entre comillas y ya vienen en una línea y sin signos `<>{}` (`problemaDeLaEtiqueta`).

import type { Trx } from '../datos/capa.ts';
import { todasLasPreguntas } from '../onboarding/formulario.ts';
import { etiquetaEditable, leerAjustes, ocultasDe, type AjustesDelWelcome } from '../onboarding/preguntasDeLaEmpresa.ts';

export function reglasDelBriefPara(ajustes: AjustesDelWelcome): string {
  const ocultas = ocultasDe(ajustes);
  const todas = todasLasPreguntas();
  const nombrar = (clave: string) => `${clave} («${etiquetaEditable(todas.find((p) => p.clave === clave)!)}»)`;
  const cambiadas = Object.keys(ajustes).filter((c) => ajustes[c]!.etiqueta && !ajustes[c]!.oculta);
  if (ocultas.length === 0 && cambiadas.length === 0) return '';
  const lineas = ['LAS PREGUNTAS DE ESTA EMPRESA (cambian la tabla de preguntas de tu skill; el nombre es su data-clave)'];
  if (ocultas.length > 0) {
    lineas.push(
      `- Esta empresa NO hace estas preguntas. No pongas su fila en la ficha, ni como «Por responder», ni en «Lo que solo tú puedes responder»: ${ocultas.map(nombrar).join('; ')}.`,
      `- Quedan ${todas.length - ocultas.length} preguntas: ése es el total de «N de M respuestas», y N no cuenta las que sacaste. Si una tabla se queda sin filas, no pongas la tabla.`,
    );
  }
  if (cambiadas.length > 0) {
    lineas.push(
      '- Estas preguntas se escriben con las palabras de la empresa. Preguntan lo mismo: la data-clave y lo que va en data-valor no cambian.',
      ...cambiadas.map((c) => `  ${nombrar(c)} → «${ajustes[c]!.etiqueta}»`),
    );
  }
  return `\n${lineas.join('\n')}\n`;
}

/** El bloque para el agente que pide su texto. Vacío para cualquiera que no sea el Brief de una empresa con ajustes. */
export async function reglasDeLasPreguntas(db: Trx, agente: string, inquilino: { orgId: string; esDeLaPrincipal: boolean }): Promise<string> {
  if (agente !== 'brief' || inquilino.esDeLaPrincipal) return '';
  const f = await db.selectFrom('organizaciones').select('preguntas_del_welcome').where('id', '=', inquilino.orgId).executeTakeFirst();
  return reglasDelBriefPara(leerAjustes(f?.preguntas_del_welcome));
}
