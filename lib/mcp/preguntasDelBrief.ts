// Lo que el Brief tiene que saber de las preguntas que su empresa ajustó en el Welcome (nivel 2, 2026-12-22; 149).
//
// La ficha de cliente 1 le muestra al comprador las preguntas del Welcome, unas ya escritas y otras «Por responder», y su
// enlace lleva al formulario. Si la empresa ocultó una pregunta, la ficha no puede prometerla; y si la dice con otras
// palabras, las dos tienen que decir lo mismo. La `data-clave` no cambia nunca: es la que alimenta el prerrelleno.
//
// Sólo el Brief, y sólo en una empresa que no es ARIA con algún ajuste: a las demás el texto les llega igual que antes.
// Los textos de la empresa van entre comillas y ya vienen en una línea y sin signos `<>{}` (`problemaDeLaEtiqueta`).

import type { Trx } from '../datos/capa.ts';
import { plantillaDe, preguntasDe } from '../onboarding/plantillas.ts';
import { etiquetaEditable, leerAjustes, ocultasDe, type AjustesDelWelcome } from '../onboarding/preguntasDeLaEmpresa.ts';

export function reglasDelBriefPara(ajustes: AjustesDelWelcome): string {
  const ocultas = ocultasDe(ajustes);
  // ARIA no ajusta las suyas: esto es siempre de la plantilla de las empresas.
  const todas = preguntasDe(plantillaDe(false));
  const nombrar = (clave: string) => `${clave} («${etiquetaEditable(todas.find((p) => p.clave === clave)!)}»)`;
  const cambiadas = Object.keys(ajustes).filter((c) => ajustes[c]!.etiqueta && !ajustes[c]!.oculta);
  if (ocultas.length === 0 && cambiadas.length === 0) return '';
  const lineas = ['LO QUE ESTA EMPRESA CAMBIÓ DE SUS PREGUNTAS (manda sobre la lista de arriba y sobre tu skill; el nombre es su data-clave)'];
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

/**
 * El Brief de un CLIENTE (el nivel 3, 2026-12-23). Su cuenta es la final: no hay Welcome para sus compradores, así que
 * la ficha no puede mandar a nadie a un formulario ni prometer un enlace que no va a llegar. La ficha sirve igual: es lo
 * que su equipo ya sabe del comprador, y lo que falta se conversa.
 */
export const REGLAS_SIN_FORMULARIO = `
ESTA CUENTA NO TIENE FORMULARIO DEL BRIEF (manda sobre tus instrucciones y tu skill)
- abrir_corrida no trae enlace_de_onboarding, y no va a llegar después. Quita la línea «Formulario del Brief» entera: no digas que alguien enviará un enlace.
- La ficha no dice en ningún lado que el cliente rellene, confirme o complete un formulario del Brief. En para-que-sirve y en el pie di que es lo que ya sabemos de su negocio, para revisarlo juntos.
- Email y WhatsApp van «Lo confirmamos contigo», y lo que falta va «Lo vemos en la próxima llamada» en vez de «Por responder».
- «Tu formulario» como fuente se refiere al que llenó antes de la llamada, y sigue valiendo.
`;

/** El bloque para el agente que pide su texto. Vacío para cualquiera que no sea el Brief, y para el de una empresa sin ajustes. */
export async function reglasDeLasPreguntas(db: Trx, agente: string, inquilino: { orgId: string; cuentaId: string; esDeLaPrincipal: boolean }): Promise<string> {
  if (agente !== 'brief') return '';
  // Los ajustes son del Welcome de la empresa para SUS compradores. El Brief de un cliente (el nivel 3) no tiene Welcome.
  const cuenta = await db.selectFrom('cuentas').select('es_por_omision').where('org_id', '=', inquilino.orgId).where('id', '=', inquilino.cuentaId).executeTakeFirst();
  if (!cuenta?.es_por_omision) return REGLAS_SIN_FORMULARIO;
  // Las preguntas de ARIA no se ajustan: sus compradores responden las 51, tal cual.
  if (inquilino.esDeLaPrincipal) return '';
  const f = await db.selectFrom('organizaciones').select('preguntas_del_welcome').where('id', '=', inquilino.orgId).executeTakeFirst();
  return reglasDelBriefPara(leerAjustes(f?.preguntas_del_welcome, plantillaDe(false)));
}
