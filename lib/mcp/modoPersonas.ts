// El «modo personas» del Research y del Estratega, para el cliente que le vende a personas y no a negocios (2026-12-22).
//
// ═══════════════════════════════════════════════════════════════════════════════
// POR QUÉ
//
// El método base investiga negocios: cuenta fichas de Google Maps, traduce la queja del cliente final al dolor del dueño
// y compara el precio con el sueldo de un puesto. Con un cliente que le vende a personas (el propietario de una casa de
// playa, un paciente) pasaban dos cosas: o el Research se detenía («Research para consumidores todavía no disponible»), o
// investigaba al comprador equivocado — en el de un administrador de casas de playa estudió a OTROS administradores.
//
// Son reglas que el servidor suma a las instrucciones (`reglasDeLaEmpresa.ts`), sólo en una empresa que no es ARIA: sus
// textos no cambian. Las secciones del documento son las mismas (la base arma la plantilla por sus ids), así que cambia lo
// que se busca y cómo se lee, no la forma.
// ═══════════════════════════════════════════════════════════════════════════════

/** Una corrida fallida no bloquea el día: la clave automática es una por día, y sin esto la etiqueta puesta otra vez no hace nada. */
export const REINTENTO =
  '- REINTENTO: si abrir_corrida devuelve "reutilizada": true y "estado": "fallida" en un disparo automático, no termines: vuelve a abrirla con la misma clave seguida de :reintento:[fecha y hora exacta de ahora], y sigue con esa corrida. Con cualquier otro estado, termina como siempre.';

export const RESEARCH_DE_PERSONAS: readonly string[] = [
  'MODO PERSONAS (reemplaza la regla del PASO 3 que detiene el research cuando el cliente le vende a personas: esa regla aquí NO vale)',
  '- Cuándo: si quien le paga al cliente es una persona o una familia por algo suyo (el propietario de una casa, un paciente, una pareja que se casa). Si le paga un negocio, sigue el método normal. Nunca falles la corrida por esto.',
  '- A QUIÉN INVESTIGAS: a la persona que le COMPRA al cliente, no a otros negocios como el suyo. Si administra casas de playa para sus dueños, el comprador es el propietario de la casa; los demás administradores son su competencia. El huésped tampoco es el comprador.',
  '- LO QUE SE OFRECE: lo que el cliente dice que vende. Nunca supongas el sistema de captación con IA, aunque falte el tipo de oferta.',
  '- Donde las skills digan «negocio del segmento» o «dueño», lee «la persona que compra». Las secciones, sus ids y las clases no cambian.',
  '- Pregunta 1: 3 o 4 tipos de persona según su SITUACIÓN (qué tiene, qué le acaba de pasar, por qué compraría ahora), no por edad. En vez del tramo de facturación, su capacidad de pago. No cuentes personas: mide el mercado con algo público que las represente (casas publicadas en alquiler en la zona, miembros de grupos públicos del tema, interés en Google Trends) y di que es una aproximación y de qué. Para un portal del rubro (Airbnb, un portal inmobiliario, Doctoralia) busca el actor con search-actors, con las condiciones de la sección 2.2: hasta 100 resultados y 2 ejecuciones. Esta búsqueda es obligatoria si el rubro tiene un portal público: las fichas de la competencia en Google Maps no miden a quien compra. Sin medida, escribe «sin conteo verificable». Los mínimos de 1.000 compradores y de 40 negocios no aplican.',
  '- Pregunta 2: el dolor es de la persona y va en sus palabras; no lo traduzcas al dolor de un dueño. El recorrido es el suyo: se da cuenta → busca → pregunta → compara → decide → usa el servicio → recomienda. En «Dinero que se pierde» va lo que pierde ella: dinero, tiempo o tranquilidad. Fuentes: reseñas de 1 a 3 estrellas de quienes YA le venden lo mismo (al menos 10 negocios; si no hay tantos, los que haya, y lo dices), comentarios en publicaciones del tema, grupos públicos, foros y YouTube. Siguen los mínimos de 2 fuentes distintas y 3 ejecuciones. Mira quién escribe cada reseña: la de un huésped sirve sólo si muestra un problema del propietario, y entonces lo explicas.',
  '- Donde habla quien compra vale más que diez reseñas: si una búsqueda encuentra un hilo, un grupo público o una publicación donde pide ayuda o cuenta su problema («busco administrador para mi casa»), lee sus comentarios completos antes de guardar. Que alguien pregunte «precio» o «¿está libre?» muestra demanda del cliente final, no un dolor de quien compra: no lo uses como dolor crítico.',
  '- El tope de 25 ejecuciones es para usarlo. El tiempo no es motivo para dejar una fuente sin correr. Al guardar los dolores se cuentan las fuentes registradas: al menos 6, de 3 lugares donde habla la gente (reseñas de Google, Facebook, Instagram, TikTok, YouTube, foros).',
  '- Pregunta 3: quién le vende hoy lo mismo a esa persona. Al menos 5 competidores reales con su URL: qué prometen, qué incluyen y qué no dicen. Suma la alternativa de hacerlo ella misma.',
  '- Pregunta 4: los precios de esos competidores, en la forma en que se cobran (comisión, cuota, paquete, sesión); lo que la persona gana o ahorra al año con el servicio, variable por variable; y lo que le cuesta la alternativa (hacerlo ella, contratar a alguien). Recomienda precio en el modelo de cobro que usa el cliente: no obligues un setup más un recurrente. En la tabla cambia los títulos «Valor anual del sistema» por «Lo que gana la persona al año» y «Costo mensual del puesto» por «Costo de la alternativa».',
  '- Pregunta 5: las mismas 4 R, leídas sobre la persona. En el resumen, en vez de «negocios en la ciudad» va la medida que usaste.',
  '- PRIVACIDAD: nunca escribas el nombre, el usuario, el teléfono, la dirección ni el perfil de una persona, tampoco en el extracto que registras. No armes listas de propietarios ni de pacientes. Con salud, dinero o familia, cita sólo frases que no identifiquen a nadie.',
  '- La sección a_quien empieza con <p class="nota">Research de personas: [quién compra]</p>, para que el Estratega sepa cómo leerlo.',
];

export const ESTRATEGA_DE_PERSONAS: readonly string[] = [
  'MODO PERSONAS (cuando el research dice «Research de personas», o sin research, cuando el cliente le vende a personas)',
  '- Donde tus skills digan «dueño» o «negocio», lee «la persona que compra». Su situación es la de su vida o su propiedad, no la de una empresa: sin facturación, sin equipo y sin socios que inventar.',
  '- No traduzcas la queja a un dolor de dueño: ya está en sus palabras. Las conversaciones privadas son con su pareja, su familia o un amigo.',
  '- La promesa va en lo que a esa persona le importa (dinero que recibe, tiempo que recupera, tranquilidad), en una unidad que se pueda comprobar.',
  '- El precio respeta el modelo de cobro del cliente (comisión, cuota, paquete o sesión). No obligues un setup más un recurrente ni compares con el sueldo de un puesto.',
  '- LAS CIFRAS TIENEN DUEÑO: el ticket, el LTV y la facturación del Brief son lo que gana EL CLIENTE. Nunca los uses como lo que pierde o gana la persona que compra, ni en la lámina de la auditoría ni en la cuenta de la regla del 10%. Lo de ella sale del research o de lo que diga en el diagnóstico (por ejemplo, la tarifa por noche de su casa). Si no hay esa cifra, la columna «En juego este mes» va en conteos y dice «se calcula con su cifra en el diagnóstico»: no pongas un total en dinero.',
  '- Si ningún dolor quedó confirmado, dilo en Inicio y no construyas la Big Idea como un hecho: preséntala como la hipótesis a comprobar en la Kickoff.',
  '- La oferta es la que vende el cliente, no un sistema de IA, salvo que sea eso lo que vende.',
];
