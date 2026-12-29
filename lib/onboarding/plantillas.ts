// Las dos plantillas del Welcome (2026-12-29; migración 157). Puro: lo usan el servidor y las pantallas.
//
//   · `original`: las 51 de `formulario.ts`. Es de ARIA: la responde quien le compra a ella (una agencia, casi siempre);
//   · `negocios`: la del comprador de una empresa de nivel 2. Es el flujo «si el cliente es un negocio» del rediseño que
//     pasó el equipo: las mismas preguntas dichas más simple, en 6 pasos, y «Tu mercado» cambia: a quién le vende, contra
//     quién compite y qué servicio quiere impulsar, en vez de nicho, trasfondo y qué sistema de IA va a ofrecer.
//
// UNA PREGUNTA QUE PIDE LO MISMO CONSERVA SU CLAVE, su tipo y sus opciones (`como`): así la leen igual la ficha de cliente 2,
// el prerrelleno, GoHighLevel y los agentes. «Describe a tu cliente ideal» es `nicho_detalle`: es a quién le quiere vender.
// Sólo las que no existían llevan clave nueva (`nueva`).
//
// Con cuál se llenó un Welcome queda en su fila (`onboardings.plantilla`): lo ya enviado se lee siempre con la suya.

import { PASOS_DEL_ONBOARDING, type Paso, type Pregunta } from './formulario.ts';

export type Plantilla = 'original' | 'negocios';

type Cambios = { etiqueta: string } & Partial<Omit<Pregunta, 'clave' | 'numero' | 'etiqueta'>>;

const SIN_NADA = { ayuda: null, placeholder: null, obligatoria: false } as const;

/** Una pregunta de la original, dicha de otra forma. */
function como(clave: string, cambios: Cambios): Pregunta {
  const p = PASOS_DEL_ONBOARDING.flatMap((x) => x.preguntas).find((q) => q.clave === clave);
  if (!p) throw new Error(`«${clave}» no es una pregunta del Welcome original.`);
  return { ...p, ...SIN_NADA, ...cambios };
}

function nueva(clave: string, tipo: Pregunta['tipo'], cambios: Cambios): Pregunta {
  return { numero: '', clave, tipo, opciones: null, visibleSi: null, ...SIN_NADA, ...cambios };
}

const MODELOS_DE_COBRO = ['Pago único', 'Pago mensual o suscripción', 'Pago inicial + mensualidad', 'Por sesión o por consulta', 'Por resultado o comisión', 'Otro'];

const DE_NEGOCIOS: readonly Paso[] = [
  {
    titulo: 'Contacto',
    subtitulo: 'Confirma tus datos y los de tu negocio.',
    preguntas: [
      como('nombre', { etiqueta: 'Nombre', placeholder: 'Tu nombre y apellido', obligatoria: true }),
      como('empresa', { etiqueta: 'Negocio o marca', placeholder: 'Como lo conocen tus clientes', obligatoria: true }),
      como('email', { etiqueta: 'Correo', placeholder: 'tu@correo.com', obligatoria: true }),
      como('telefono', { etiqueta: 'WhatsApp', ayuda: 'Con código de país.', placeholder: '+51 987 654 321', obligatoria: true }),
      como('pais_ciudad', { etiqueta: 'Ciudad y país', placeholder: 'Ej. Lima, Perú', obligatoria: true }),
      como('sitio_web', { etiqueta: 'Web o Instagram', ayuda: 'Con esto investigamos tu negocio antes de tu llamada de inicio.', placeholder: 'tuweb.com o @usuario', obligatoria: true }),
    ],
  },
  {
    titulo: 'Tu negocio',
    subtitulo: 'Si no entendemos qué vendes, no podemos venderlo por ti.',
    preguntas: [
      como('brief_rubro', { etiqueta: '¿En qué rubro está tu negocio?', obligatoria: true }),
      como('brief_que_vendes', {
        etiqueta: '¿Qué vendes, a quién y qué resultado les das?',
        ayuda: 'Fórmula: ayudo a [quién] a lograr [resultado] con [qué].',
        obligatoria: true,
      }),
      como('brief_como_compra', { etiqueta: '¿Cómo te compran tus clientes?', obligatoria: true }),
      como('brief_servicios', {
        etiqueta: 'Tus servicios, uno por línea',
        ayuda: 'Servicio · precio · clientes al mes (aproximado). Con esto vemos cuál empujar primero.',
        placeholder: 'Limpieza dental · $40 · 30 clientes\nOrtodoncia invisible · $2,500 · 4 clientes',
      }),
      como('brief_antiguedad', { etiqueta: '¿Hace cuánto opera tu negocio?' }),
      como('brief_donde_clientes', { etiqueta: '¿Dónde están tus clientes?', ayuda: 'Puedes marcar varias.' }),
      como('brief_zona_atencion', { etiqueta: '¿En qué zona atiendes?', ayuda: 'Distritos, ciudades o radio de atención.', placeholder: 'Ej. Toda Lima, o un radio de 15 km' }),
    ],
  },
  {
    titulo: 'Tus números',
    subtitulo: 'Tu «antes»: sin tu facturación de hoy no podemos demostrar cuánto creciste. En lo demás, aproximado sirve.',
    preguntas: [
      como('brief_moneda', { etiqueta: '¿En qué moneda cobras?', ayuda: 'Todos los montos de este formulario van en esa moneda.', obligatoria: true }),
      como('brief_facturacion_actual', {
        etiqueta: '¿Cuánto facturas al mes? (en {moneda})',
        ayuda: 'Promedio de los últimos 3 meses. El número real, no el que te gustaría.',
        placeholder: 'Ej. 12000',
        obligatoria: true,
      }),
      como('brief_tiempo_nivel', { etiqueta: '¿Hace cuánto facturas más o menos lo mismo?' }),
      como('brief_modelo_cobro', { etiqueta: '¿Cómo te pagan tus clientes?', opciones: MODELOS_DE_COBRO, otroAbreTexto: true }),
      como('brief_ticket_entrada', { etiqueta: '¿Cuánto paga un cliente nuevo, en promedio? (en {moneda})', placeholder: 'Ej. 450' }),
      como('brief_valor_cliente', {
        etiqueta: '¿Cuánto te deja un cliente en total? (en {moneda})',
        ayuda: 'Más o menos: lo que paga por los meses que se queda.',
        placeholder: 'Ej. 2700',
      }),
      como('brief_horas_semana', { etiqueta: '¿Cuántas horas a la semana le dedicas a tu negocio?', placeholder: 'Ej. 50' }),
      como('brief_tamano_equipo', { etiqueta: '¿Cuántas personas trabajan contigo?', ayuda: '0 si trabajas solo.', placeholder: 'Ej. 0' }),
      como('brief_capacidad', { etiqueta: '¿Cuántos clientes nuevos al mes puedes atender sin bajar la calidad?', placeholder: 'Ej. 4' }),
    ],
  },
  {
    titulo: 'Cómo vendes hoy',
    subtitulo: 'Un interesado que espera horas una respuesta suele comprarle a otro. Cuéntanos qué pasa en un mes normal: aproximado sirve.',
    preguntas: [
      como('brief_canales', { etiqueta: '¿Cómo consigues clientes hoy?', ayuda: 'Puedes marcar varias.' }),
      como('brief_quien_responde', { etiqueta: '¿Quién responde cuando un interesado escribe?' }),
      como('brief_tiempo_respuesta', { etiqueta: '¿Cuánto tarda en recibir respuesta?' }),
      como('brief_inversion_ads', { etiqueta: '¿Cuánto inviertes al mes en publicidad? (en {moneda})', ayuda: '0 si no inviertes.', placeholder: 'Ej. 0' }),
      como('brief_leads_mes', { etiqueta: 'En un mes normal, ¿cuántos interesados te escriben?', placeholder: 'Ej. 80', obligatoria: true }),
      como('brief_citas_mes', { etiqueta: '¿Cuántos agendan una cita?', placeholder: 'Ej. 30' }),
      como('brief_asisten_mes', { etiqueta: '¿Cuántos asisten a su cita?', placeholder: 'Ej. 20' }),
      como('brief_clientes_nuevos_mes', { etiqueta: '¿Cuántos te compran?', placeholder: 'Ej. 6', obligatoria: true }),
      como('brief_base_clientes', { etiqueta: '¿Cuántos clientes anteriores tienes registrados con teléfono o correo?', placeholder: 'Ej. 120' }),
      como('brief_resenas_google', { etiqueta: '¿Cuántas reseñas tienes en Google y con qué nota?', placeholder: 'Ej. 48 reseñas, 4,8 de nota' }),
      como('brief_crm', { etiqueta: '¿Dónde guardas a tus clientes y prospectos?' }),
      como('brief_agentes_ia', { etiqueta: '¿Ya usas agentes de IA, de chat o de voz?' }),
      como('brief_meta_bm', { etiqueta: '¿Tienes Business Manager de Meta?' }),
    ],
  },
  {
    titulo: 'Tu meta',
    subtitulo: 'Sin meta no hay plan. Pon un número, y lo demás escríbelo como lo dirías en voz alta.',
    preguntas: [
      como('brief_meta_facturacion', { etiqueta: '¿Cuánto quieres facturar al mes dentro de 6 meses? (en {moneda})', placeholder: 'Ej. 30000', obligatoria: true }),
      como('brief_meta_clientes', { etiqueta: '¿Cuántos clientes nuevos al mes quieres cerrar?', placeholder: 'Ej. 10' }),
      como('brief_presupuesto_ads', { etiqueta: '¿Cuánto puedes invertir al mes en publicidad desde ahora? (en {moneda})', placeholder: 'Ej. 1000' }),
      como('brief_obstaculo', { etiqueta: '¿Qué te frena hoy para crecer?', placeholder: 'Ej. dependo de referidos y no sé cuántos clientes entrarán el próximo mes' }),
      como('brief_resultado_30_dias', {
        etiqueta: '¿Qué tiene que pasar en 30 días para que digas «valió la pena»?',
        placeholder: 'Ej. tener mi página lista y mis anuncios corriendo',
      }),
    ],
  },
  {
    titulo: 'Tu mercado',
    subtitulo: 'Mientras mejor conozcamos a tu cliente, mejor le hablan tus anuncios.',
    preguntas: [
      como('nicho_detalle', {
        etiqueta: 'Describe a tu cliente ideal',
        ayuda: 'Quién es, dónde vive o trabaja, y qué problema viene a resolver contigo.',
        placeholder: 'Ej. mujeres de 30 a 50 años de Miraflores y San Isidro que quieren alinear su sonrisa sin brackets visibles',
        tipo: 'texto_largo',
        visibleSi: null,
        obligatoria: true,
      }),
      nueva('brief_tipo_cliente', 'opcion', { etiqueta: '¿Le vendes a personas o a empresas?', opciones: ['A personas', 'A empresas', 'A los dos'], obligatoria: true }),
      como('nicho_descartes', { etiqueta: '¿Hay algún tipo de cliente que no quieras atraer?', placeholder: 'Ej. quienes solo buscan el precio más bajo' }),
      nueva('brief_diferencia', 'texto_largo', {
        etiqueta: '¿Por qué te eligen a ti y no a otro?',
        ayuda: 'Lo que dicen tus clientes cuando te recomiendan.',
        placeholder: 'Ej. atendemos el mismo día y damos garantía escrita',
      }),
      nueva('brief_competidores', 'texto_largo', {
        etiqueta: '¿Quiénes son tus competidores?',
        ayuda: 'Nombres, webs o Instagram de los que conozcas.',
        placeholder: 'Ej. Clínica Sonríe (@clinicasonrie), Dental Art',
      }),
      como('mercado_pais', { etiqueta: '¿En qué país atiendes?', placeholder: 'Ej. Perú', obligatoria: true }),
      como('mercado_ciudad', { etiqueta: '¿En qué ciudades o distritos quieres anunciarte?', ayuda: 'Hasta 3.', placeholder: 'Ej. Miraflores, San Isidro, Surco', obligatoria: true }),
      nueva('brief_servicio_estrella', 'texto', {
        etiqueta: '¿Qué servicio quieres vender más?',
        ayuda: 'Uno solo. Los demás se venden después, cuando el cliente ya te conoce.',
        placeholder: 'Ej. ortodoncia invisible',
        obligatoria: true,
      }),
      nueva('brief_precio_estrella', 'numero', { etiqueta: '¿Cuánto cuesta ese servicio? (en {moneda})', placeholder: 'Ej. 2500' }),
      nueva('brief_promocion', 'texto', { etiqueta: '¿Tienes una primera consulta o promoción para clientes nuevos?', placeholder: 'Ej. evaluación gratis con radiografía' }),
    ],
  },
];

/** Numeradas corrido de punta a punta, como la original. */
function numerar(pasos: readonly Paso[]): readonly Paso[] {
  let n = 0;
  return pasos.map((paso) => ({ ...paso, preguntas: paso.preguntas.map((p) => ({ ...p, numero: String((n += 1)) })) }));
}

const PASOS: Readonly<Record<Plantilla, readonly Paso[]>> = Object.freeze({
  original: PASOS_DEL_ONBOARDING,
  negocios: Object.freeze(numerar(DE_NEGOCIOS)),
});

/** La que le toca a quien le compra a esta organización: ARIA la original, las demás la de negocios. */
export function plantillaDe(esPrincipal: boolean): Plantilla {
  return esPrincipal ? 'original' : 'negocios';
}

/** La guardada en una fila, o la que le toca si no la tiene. */
export function plantillaGuardada(crudo: unknown, siNo: Plantilla): Plantilla {
  return crudo === 'original' || crudo === 'negocios' ? crudo : siNo;
}

export function pasosDe(plantilla: Plantilla): readonly Paso[] {
  return PASOS[plantilla];
}

/** Todas las preguntas de una plantilla, en orden. */
export function preguntasDe(plantilla: Plantilla): Pregunta[] {
  return PASOS[plantilla].flatMap((p) => p.preguntas);
}
