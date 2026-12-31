// Leadflow y Appflow: qué hacen, paso a paso (rediseño, 2026-12-30). Sólo texto.
//
// No son agentes de la plataforma: son flujos del snapshot de GoHighLevel, y acá no se sabe si una cuenta los instaló ni
// cómo le fue a nadie. Por eso la página cuenta el recorrido y nada más: sin fechas, sin «listo» y sin datos del negocio.
//
// Los pasos y su orden salen del documento de diseño. Los MINUTOS no están: nadie los confirmó contra el snapshot, y el
// propio diseño se contradice en uno. Con «{tu}» se habla del dueño del panel; dentro de la cuenta de otro, es «su».

export type ClaveDeFlujo = 'leadflow' | 'appflow';

export interface Flujo {
  bajada: string;
  pasos: { titulo: string; explica: string }[];
  mide: string;
}

const FLUJOS: Record<ClaveDeFlujo, Flujo> = {
  leadflow: {
    bajada: 'Que quien dejó sus datos termine agendando.',
    pasos: [
      { titulo: 'Primer WhatsApp', explica: 'Lo saluda por su nombre y le recuerda que sólo le falta elegir su horario.' },
      { titulo: 'Ofrece ayuda', explica: 'Si todavía no eligió, le propone agendar por el mismo chat.' },
      { titulo: 'Mensaje con {tu} video corto', explica: 'Le manda un video y le pregunta si pudo agendar.' },
      { titulo: 'Llama el agente de voz', explica: 'Lo llama para ayudarlo a agendar. Si no contesta, vuelve a llamar.' },
      { titulo: 'Propone dos días', explica: 'Le pregunta cuál de dos días le queda mejor.' },
      { titulo: 'Le deja una salida fácil', explica: 'Avisa que deja de escribirle, y con un botón puede decir que sí quiere agendar.' },
      { titulo: 'Video de su problema', explica: 'Días después, un video sobre el problema que marcó en el formulario.' },
      { titulo: 'Video de un caso parecido', explica: 'El caso de alguien que tenía el mismo problema y cómo lo resolvió.' },
      { titulo: 'Agendó, o pasa a Nutrición', explica: 'Si agenda en cualquier momento, el Leadflow se apaga y empieza el Appflow. Si no, sigue recibiendo contenido.' },
    ],
    mide: 'Cuántos de los que dejan sus datos terminan en una cita',
  },
  appflow: {
    bajada: 'Que quien agendó llegue a la llamada.',
    pasos: [
      { titulo: 'Se presenta admisiones', explica: 'Apenas agenda, lo saluda y le ofrece un video para prepararse.' },
      { titulo: 'Envía {tu} video previo a la llamada', explica: 'Cuando lo pide, se lo manda y le pregunta qué le está costando más.' },
      { titulo: 'Confirma con sus palabras', explica: 'Toma lo que respondió, se lo pasa a {tu} asesor y le pide confirmar que se conecta.' },
      { titulo: 'Un caso parecido', explica: 'Le comparte el caso de un cliente en una situación como la suya.' },
      { titulo: 'Recordatorio', explica: 'Antes de la cita le recuerda la hora y le deja moverla.' },
      { titulo: 'Llama el agente de voz', explica: 'Si no respondió el recordatorio, lo llama.' },
      { titulo: 'Libera el horario', explica: 'Sólo si nunca respondió: suelta el horario y le ofrece elegir otro.' },
      { titulo: 'Le manda el enlace', explica: 'Poco antes de empezar le llega el enlace para conectarse.' },
      { titulo: 'Rescata a quien no llegó', explica: 'Si la llamada empezó y no está, le escribe. Si no llega, le ofrece reagendar.' },
    ],
    mide: 'Cuántos de los que agendan se conectan a la llamada',
  },
};

export function flujoDe(clave: ClaveDeFlujo, deOtro: boolean): Flujo {
  const t = (texto: string): string => texto.replaceAll('{tu}', deOtro ? 'su' : 'tu');
  const f = FLUJOS[clave];
  return { bajada: f.bajada, mide: f.mide, pasos: f.pasos.map((p) => ({ titulo: t(p.titulo), explica: t(p.explica) })) };
}
