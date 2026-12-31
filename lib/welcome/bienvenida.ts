// Lo que dice la bienvenida del Welcome (rediseño del panel, V2, 2026-12-30): la primera pantalla del enlace de activación,
// antes de que el comprador elija su contraseña. La dibuja `components/welcome/Bienvenida.jsx`.
//
// Los textos son los del documento de diseño, tal cual, y viven una sola vez. La marca es ARIA para todos por ahora, también
// para quien le compró a una agencia; quién le vendió lo dice el paso siguiente («[empresa] te dio acceso»).

/** Provisional: es una estimación. Hay que cronometrar a una persona llenando el Welcome antes de publicar. */
export const MINUTOS_DEL_WELCOME = 20;

/** El video de bienvenida. `null` mientras no exista: la caja no se dibuja vacía. Al tenerlo, su dirección va acá. */
export const VIDEO_DE_LA_BIENVENIDA: string | null = null;

export const TEXTOS_DE_LA_BIENVENIDA = {
  titular: ['Responde esto una vez.', 'Nosotros instalamos tu motor de adquisición de clientes.'],
  bajada: 'Respuestas con detalle, anuncios que venden. Respuestas vagas, resultados vagos.',
  boton: 'Empezar ahora',
  tiempo: `Te toma ${MINUTOS_DEL_WELCOME} min.`,
  video: 'Qué pasará en los próximos días y para qué usamos cada respuesta.',
  entregables: 'Con tus respuestas construimos todo esto',
  pie: 'Tu panel se abre al terminar.',
} as const;

export const ENTREGABLES: readonly { nombre: string; explica: string }[] = [
  { nombre: 'Tu research de mercado', explica: 'Cuántos negocios hay, qué les duele y qué hace tu competencia.' },
  { nombre: 'Tu estrategia', explica: 'Cliente ideal, oferta y precio, con datos de tu mercado.' },
  { nombre: 'Tu landing', explica: 'La página donde tus prospectos se califican y agendan.' },
  { nombre: 'Tus videos de venta', explica: 'El guion de tu VSL y de cada video que vende antes de la llamada.' },
  { nombre: 'Tus guiones de anuncios', explica: 'Listos para grabar y publicar.' },
  { nombre: 'Tus Agentes de IA', explica: 'Leadflow y Appflow: responden, califican y agendan por ti.' },
];

/** El primer nombre, para el saludo. El del lead llega completo y puede faltar. */
export function primerNombre(nombre: string | null | undefined): string | null {
  return nombre?.trim().split(/\s+/)[0] || null;
}

export function saludoDe(nombre: string | null | undefined): string {
  const primero = primerNombre(nombre);
  return `${primero ? `Hola, ${primero}` : 'Hola'} · crea tu cuenta`;
}
