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
// propia, y ARIA (la organización principal) sigue recibiendo sus textos byte por byte. La base tiene el control de
// lo mismo: `agentes._nombra_a_aria` (148) rechaza una ficha que nombre a ARIA o su oferta.
// ═══════════════════════════════════════════════════════════════════════════════

const TITULO = 'REGLAS DE ESTA EMPRESA (mandan sobre todo lo anterior y sobre tus skills)';

const PARA_TODOS = [
  '- Trabajas para una empresa que NO es ARIA y que tiene su propia oferta. En lo que guardas nunca escribas «ARIA IA», «Comando Central», «Accelerator» ni «ARIA Accelerator», aunque la plantilla o los ejemplos los traigan: la base rechaza la ficha.',
  '- Tampoco hace falta el nombre de la empresa: escribe «la oferta», «el servicio» o «el equipo».',
  '- Si sabes qué vende la empresa por la llamada o por la ficha del lead, habla de eso con sus palabras. Si no lo sabes, no lo inventes.',
];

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
  brief: ['- La ficha la recibe el cliente de esta empresa. Arriba y al pie no va ningún nombre de empresa: el pie empieza con «Preparado para ti con…».'],
  research: ['- El documento habla del mercado del cliente. No lo firmes ni nombres quién lo hizo.'],
  estratega: ['- La estrategia es para el negocio del cliente. No la firmes ni pongas a ARIA de ejemplo.'],
};

/** El bloque de reglas de un agente en una empresa que no es ARIA. Para la principal, vacío: su texto no cambia. */
export function reglasDeLaEmpresa(agente: string, inquilino: { esDeLaPrincipal: boolean }): string {
  if (inquilino.esDeLaPrincipal) return '';
  const suyas = Object.hasOwn(POR_AGENTE, agente) ? POR_AGENTE[agente]! : [];
  return `\n\n${[TITULO, ...PARA_TODOS, ...suyas].join('\n')}\n`;
}
