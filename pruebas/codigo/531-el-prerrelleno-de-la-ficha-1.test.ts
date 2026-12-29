// EL PRERRELLENO DEL WELCOME SALE DE LA FICHA DE CLIENTE 1. Tipo: Código (puro, sin base).
//
// ═══════════════════════════════════════════════════════════════════════════════
// QUÉ DEFIENDE ESTE ARCHIVO (tanda G del nivel 2, pieza G3, 2026-12-18)
//
// `prerellenoDeLaFicha1` (lib/onboarding/prerelleno.ts) lee la ficha 1 del Brief y devuelve las respuestas del
// formulario que ya se saben, para que el comprador sólo las confirme:
//   · formato nuevo (G5): `data-clave` + `data-valor` en cada fila; manda sobre la etiqueta;
//   · fichas viejas: la etiqueta del `<th>` por un mapa fijo (el de la skill y el del formulario);
//   · no prerrellena lo que falta, las 3 que la skill prohíbe, el correo ni el teléfono, un número ambiguo ni una opción
//     que no está en su lista (salvo la equivalencia de `meta_bm`);
//   · todo lo que devuelve lo acepta `limpiar()`: es lo mismo que aceptaría el envío.
// Las fichas de acá son INVENTADAS, armadas con la plantilla de la skill `ficha-de-cliente-aria`.
// ═══════════════════════════════════════════════════════════════════════════════

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLAVE_DE_LA_SKILL,
  ETIQUETAS_DE_LA_SKILL,
  SE_PUEDEN_DEDUCIR,
  claveDeLaEtiqueta,
  leerLaFicha1,
  prerellenoDeLaFicha1,
} from '../../lib/onboarding/prerelleno.ts';
import { todasLasPreguntas } from '../../lib/onboarding/formulario.ts';
import { SE_DEDUCEN, reglasDeLaEmpresa } from '../../lib/mcp/reglasDeLaEmpresa.ts';
import { limpiar, validar } from '../../lib/onboarding/respuestas.ts';

type Fila = string; // una <tr> entera

const de = (fuente: string) => `<span class="de">${fuente}</span>`;
const fila = (th: string, td: string, extra = ''): Fila => `<tr${extra}><th>${th}</th><td>${td}</td></tr>`;
const falta = (th: string, texto = 'Por responder', extra = ''): Fila => `<tr${extra}><th>${th}</th><td class="falta">${texto}</td></tr>`;

/** La ficha como la guarda la base (144): documento entero, con su estilo; las filas en las 5 secciones. */
function ficha(filas: Fila[], { documento = true } = {}): string {
  const contenido =
    `<div class="hoja" id="ficha-de-cliente">` +
    `<div class="top"><span class="marca">ARIA IA <small>· Accelerator</small></span><span class="fecha">18 dic 2026</span></div>` +
    `<h1>Martina Solís</h1><p class="sub">Tu ficha de cliente · Brillo Estudio</p>` +
    `<section class="caja destacada" id="para-que-sirve"><h2>Para qué sirve esta ficha</h2>` +
    `<p class="enlace">Formulario del Brief: <a href="https://app.ariaia.com/welcome/activar/abc">abrir el formulario</a></p></section>` +
    `<table class="cifras"><tr><td><b>USD 9.999</b><span>facturas al mes hoy</span></td>` +
    `<td><b>USD 99.999</b><span>tu meta a 6 meses</span></td><td><b>9 de 50</b><span>respuestas ya escritas</span></td></tr></table>` +
    `<!-- un comentario con <tr><th>Nombre completo</th><td>Nadie</td></tr> que no cuenta -->` +
    `<section class="seccion" id="seccion-contacto"><h2><span class="n">1</span>Datos de contacto</h2><table>\n` +
    filas.join('\n') +
    `\n</table></section><div class="pie">Preparado por ARIA IA.</div></div>`;
  if (!documento) return contenido;
  return (
    `<!DOCTYPE html>\n<html lang="es"><head>\n<title>Tu ficha de cliente</title>` +
    `<style>.hoja{color:var(--tinta)} th{font-weight:600} /* <tr><th>Email</th><td>x</td></tr> */</style></head><body>` +
    contenido +
    `</body></html>`
  );
}

// ─── Una ficha vieja (sin data-*), como las 3 de producción ─────────────────────────────────────────────────────────

const VIEJA = ficha([
  fila('Nombre completo', `Martina Solís${de('Tu formulario')}`),
  fila('Nombre de tu negocio o marca', `Brillo Estudio${de('Tu formulario')}`),
  fila('País y ciudad', `Cusco, Perú${de('Tu formulario')}`),
  falta('Email', 'Confírmalo en el formulario'),
  falta('WhatsApp (con código de país)', 'Confírmalo en el formulario'),
  fila('Web e Instagram del negocio', `brilloestudio.example · @brillo.estudio${de('Tu web y tu Instagram')}`),
  fila('¿En qué rubro está tu negocio?', `Agencia o servicios de marketing${de('Tu web')}`),
  fila('¿Qué vendes, a quién y qué resultados les das?', `Diseño y anuncios para hoteles boutique,<br>para que les lleguen reservas directas.${de('Lo contaste en la llamada')}`),
  falta('Tus servicios'),
  fila('¿Cómo te compran tus clientes?', `Después de una cita, llamada o visita${de('Lo contaste en la llamada')}`),
  fila('¿Hace cuánto opera tu negocio?', `1 a 3 años${de('Lo contaste en la llamada')}`),
  fila('¿Dónde están tus clientes?', `Mi ciudad · Mi país${de('Lo contaste en la llamada')}`),
  falta('¿En qué zona atiendes?'),
  fila('¿En qué moneda cobras?', `USD${de('Lo contaste en la llamada')}`),
  fila('Facturación mensual promedio de los últimos 3 meses', `USD 4.200 al mes${de('Lo contaste en la llamada (en el formulario pusiste USD 3.500: confírmalo)')}`),
  falta('¿Hace cuánto estás en ese nivel de facturación?'),
  fila('¿Cómo te pagan tus clientes?', `Pago mensual o suscripción${de('Lo contaste en la llamada')}`),
  fila('Ticket promedio de un cliente nuevo', `USD 450${de('Lo contaste en la llamada')}`),
  falta('Valor total de vida del cliente (LTV aproximado)'),
  fila('¿Cuántas horas a la semana trabajas tú?', `Unas 50 horas${de('Lo contaste en la llamada')}`),
  fila('Personas en tu equipo', `1 persona${de('Lo contaste en la llamada')}`),
  fila('¿Cómo consigues clientes hoy?', `Boca a boca o referidos · Contenido orgánico${de('Lo contaste en la llamada')}`),
  fila('Inversión mensual en publicidad', `USD 0${de('Lo contaste en la llamada')}`),
  falta('Presupuesto para invertir en publicidad desde ahora'),
  fila('¿Quién les responde cuando escriben?', `Yo${de('Lo contaste en la llamada')}`),
  fila('¿En cuánto tiempo reciben respuesta?', `El mismo día${de('Lo contaste en la llamada')}`),
  fila('Leads o interesados al mes (aprox.)', `Unos 25 al mes${de('Lo contaste en la llamada')}`),
  fila('Citas o llamadas agendadas al mes', `Unos 8 mil${de('Lo contaste en la llamada')}`),
  fila('¿A cuántas de esas citas sí asisten?', `70%${de('Lo contaste en la llamada')}`),
  fila('Clientes nuevos al mes (promedio)', `2 al mes${de('Lo contaste en la llamada')}`),
  // La skill prohíbe estas 3: aunque el agente las escriba, no se prerrellenan.
  fila('Clientes anteriores registrados', `300${de('Lo contaste en la llamada')}`),
  fila('Reseñas en Google y calificación', `18 reseñas · 4,9 estrellas${de('Tu perfil de Google')}`),
  fila('¿Dónde guardas a tus clientes y prospectos?', `Excel o Google Sheets${de('Lo contaste en la llamada')}`),
  fila('¿Ya usas agentes de IA (chat o voz)?', `No${de('Lo contaste en la llamada')}`),
  fila('¿Tienes Business Manager de Meta activo?', `Tengo Business Manager, pero sin cuenta publicitaria${de('Lo contaste en la llamada')}`),
  fila('Meta de facturación mensual a 6 meses', `USD 10.000 al mes${de('Lo contaste en la llamada')}`),
  fila('Meta de clientes nuevos al mes dentro de 6 meses', `Entre 6 y 8${de('Lo contaste en la llamada')}`),
  fila('¿Cuántos clientes nuevos al mes puedes atender hoy sin que se te caiga la operación?', `5${de('Lo contaste en la llamada')}`),
  falta('¿Qué tiene que pasar en los primeros 30 días para que sientas que vas por buen camino?'),
  fila('¿Cuál es el mayor obstáculo que hoy te impide crecer?', `Todo pasa por ti &amp; no te queda tiempo &lt;para vender&gt;.${de('Lo contaste en la llamada')}`),
  fila('¿Nos autorizas a usar tus resultados como caso de éxito?', `Sí, con mi nombre y mi marca${de('Lo contaste en la llamada')}`),
  fila('¿Ya sabes a qué nicho quieres venderle?', `Sí, tengo uno${de('Lo contaste en la llamada')}`),
  fila('¿Cuál es tu nicho?', `Hoteles boutique del sur${de('Lo contaste en la llamada')}`),
  falta('¿Hay algún rubro con el que no quieras trabajar?'),
  falta('¿En qué industrias tienes experiencia, contactos o resultados?'),
  falta('¿Cuál es tu trasfondo profesional?'),
  fila('¿En qué país quieres vender?', `Perú${de('Lo contaste en la llamada')}`),
  fila('¿En qué ciudades?', `Cusco, Arequipa${de('Lo contaste en la llamada')}`),
  fila('¿Qué les vas a ofrecer?', `Otra cosa que no está en la lista${de('Lo contaste en la llamada')}`),
  fila('¿Cuánto paga como mínimo un cliente del negocio al que quieres venderle?', `Más de USD 1.000${de('Lo contaste en la llamada')}`),
]);

const DE_LA_VIEJA = {
  // Dichos en la llamada: desde el 2026-12-22 se ofrecen.
  brief_base_clientes: '300',
  brief_capacidad: '5',
  nombre: 'Martina Solís',
  empresa: 'Brillo Estudio',
  pais_ciudad: 'Cusco, Perú',
  sitio_web: 'brilloestudio.example · @brillo.estudio',
  brief_rubro: 'Agencia o servicios de marketing',
  brief_que_vendes: 'Diseño y anuncios para hoteles boutique,\npara que les lleguen reservas directas.',
  brief_como_compra: 'Después de una cita, llamada o visita',
  brief_antiguedad: '1 a 3 años',
  brief_donde_clientes: ['Mi ciudad', 'Mi país'],
  brief_moneda: 'USD',
  brief_facturacion_actual: '4200',
  brief_modelo_cobro: 'Pago mensual o suscripción',
  brief_ticket_entrada: '450',
  brief_horas_semana: '50',
  brief_tamano_equipo: '1',
  brief_canales: ['Boca a boca o referidos', 'Contenido orgánico'],
  brief_quien_responde: 'Yo',
  brief_tiempo_respuesta: 'El mismo día',
  brief_inversion_ads: '0',
  brief_leads_mes: '25',
  brief_citas_mes: '8000',
  brief_clientes_nuevos_mes: '2',
  brief_resenas_google: '18 reseñas · 4,9 estrellas',
  brief_crm: 'Excel o Google Sheets',
  brief_agentes_ia: 'No',
  brief_meta_bm: 'Tengo Business Manager, pero no cuenta',
  brief_meta_facturacion: '10000',
  brief_obstaculo: 'Todo pasa por ti & no te queda tiempo <para vender>.',
  nicho_modo: 'Sí, tengo uno',
  nicho_detalle: 'Hoteles boutique del sur',
  mercado_pais: 'Perú',
  mercado_ciudad: 'Cusco, Arequipa',
};

test('una ficha vieja se lee por la etiqueta del th, sin el «de dónde salió»', () => {
  assert.deepEqual(prerellenoDeLaFicha1(VIEJA), DE_LA_VIEJA);
});

test('la ficha vieja sin la envoltura de la base (sólo el contenido) da lo mismo', () => {
  const contenido = VIEJA.slice(VIEJA.indexOf('<div class="hoja"'), VIEJA.lastIndexOf('</body>'));
  assert.deepEqual(prerellenoDeLaFicha1(contenido), DE_LA_VIEJA);
});

test('lo prerrellenado es lo que aceptaría el envío: limpiar() no le quita ni le cambia nada', () => {
  const r = prerellenoDeLaFicha1(VIEJA);
  assert.deepEqual(limpiar(r), r);
  const errores = validar(r, r);
  for (const [clave, error] of Object.entries(errores)) {
    assert.equal(error, 'Esta pregunta es obligatoria.', `${clave}: ${error}`);
  }
});

test('no se prerrellenan el permiso del caso de éxito, el correo, el teléfono ni las celdas que faltan', () => {
  const r = prerellenoDeLaFicha1(VIEJA);
  for (const clave of ['brief_autoriza_caso', 'email', 'telefono', 'brief_servicios', 'brief_zona_atencion']) {
    assert.equal(r[clave], undefined, `${clave} no debía prerrellenarse`);
  }
  // Aun con el formato nuevo y con data-valor.
  const nueva = ficha([
    fila('x', `Sí, con mi nombre y mi marca`, ' data-clave="brief_autoriza_caso" data-valor="Sí, con mi nombre y mi marca"'),
    fila('x', `ana@correo.example`, ' data-clave="email"'),
    fila('x', `+51 900 000 000`, ' data-clave="telefono"'),
    `<tr data-clave="brief_leads_mes" data-valor="60"><th>x</th><td class="falta">Por responder</td></tr>`,
    fila('Tus servicios', 'Por responder'), // sin la clase falta: igual es «sin respuesta»
    fila('¿En qué zona atiendes?', 'Solo tú puedes responderla'),
  ]);
  assert.deepEqual(prerellenoDeLaFicha1(nueva), {});
});

// ─── El formato nuevo (G5) ──────────────────────────────────────────────────────────────────────────────────────────

test('el formato nuevo usa data-clave y data-valor, con los atributos en cualquier orden y con cualquier comilla', () => {
  const nueva = ficha([
    fila('Nombre completo', `Martina Solís${de('Tu formulario')}`, ' data-clave="nombre"'),
    // La clave corta de la skill también vale.
    fila('Un título que no está en el mapa', `Brillo Estudio${de('Tu formulario')}`, ' data-clave="negocio"'),
    fila('¿En qué moneda cobras?', `Soles`, ` data-valor='PEN' class="x" data-clave=brief_moneda`),
    `<tr title="a > b" data-clave="brief_leads_mes" data-valor="60"><th>Leads</th><td>Unos 60 al mes${de('Lo contaste en la llamada')}</td></tr>`,
    fila('Facturación', `Unos S/ 12.000 al mes${de('Lo contaste en la llamada')}`, ' data-clave="brief_facturacion_actual" data-valor="12000"'),
    fila('Canales', `Publicidad pagada y alianzas`, ' data-clave="brief_canales" data-valor="Publicidad pagada|Alianzas o convenios"'),
    fila('Meta BM', `Tengo BM pero sin cuenta`, ' data-clave="brief_meta_bm" data-valor="Tengo Business Manager, pero sin cuenta publicitaria"'),
    fila('Rubro', `Salud`, ' data-valor="Salud y clínicas" data-clave="brief_rubro"'),
    fila('Categorías', `—`, ' data-clave="nicho_categorias_interes" data-valor="Educaci&oacute;n|Arquitectura, diseño e ingeniería"'),
  ]);
  assert.deepEqual(prerellenoDeLaFicha1(nueva), {
    nombre: 'Martina Solís',
    empresa: 'Brillo Estudio',
    brief_rubro: 'Salud y clínicas',
    brief_moneda: 'PEN',
    brief_facturacion_actual: '12000',
    brief_canales: ['Publicidad pagada', 'Alianzas o convenios'],
    brief_leads_mes: '60',
    brief_meta_bm: 'Tengo Business Manager, pero no cuenta',
    nicho_categorias_interes: ['Educación', 'Arquitectura, diseño e ingeniería'],
  });
});

test('un data-valor que no se puede leer cae al texto de la celda; una data-clave desconocida, a la etiqueta', () => {
  const r = prerellenoDeLaFicha1(
    ficha([
      fila('Ticket', `USD 450${de('Lo contaste en la llamada')}`, ' data-clave="brief_ticket_entrada" data-valor="cuatrocientos"'),
      fila('¿Cómo te pagan tus clientes?', `Pago único`, ' data-clave="no_existe"'),
      fila('Canales', `Boca a boca o referidos`, ' data-clave="brief_canales" data-valor="Boca a boca|Inventado"'),
    ]),
  );
  assert.deepEqual(r, { brief_ticket_entrada: '450', brief_modelo_cobro: 'Pago único', brief_canales: ['Boca a boca o referidos'] });
});

test('en un texto, data-valor (primera persona) manda sobre la celda; sin él, o si dice «Por responder», queda la celda', () => {
  const r = prerellenoDeLaFicha1(
    ficha([
      fila('x', `Administras casas de playa.${de('Lo contaste en la llamada')}`, ' data-clave="brief_que_vendes" data-valor="Administro casas de playa."'),
      fila('x', `Dependes de referidos.${de('Lo contaste en la llamada')}`, ' data-clave="brief_obstaculo"'),
      fila('x', `Punta Hermosa${de('Lo contaste en la llamada')}`, ' data-clave="brief_zona_atencion" data-valor="Por responder"'),
      falta('x', 'Por responder', ' data-clave="experiencia_previa" data-valor="Vengo de ventas."'),
    ]),
  );
  assert.deepEqual(r, {
    brief_que_vendes: 'Administro casas de playa.',
    brief_zona_atencion: 'Punta Hermosa',
    brief_obstaculo: 'Dependes de referidos.',
  });
});

test('la capacidad y los clientes anteriores se ofrecen si los dijo en la llamada', () => {
  const r = prerellenoDeLaFicha1(
    ficha([
      fila('x', `Unos 380${de('Lo contaste en la llamada')}`, ' data-clave="brief_base_clientes" data-valor="380"'),
      fila('x', `2 al mes${de('Lo contaste en la llamada')}`, ' data-clave="brief_capacidad" data-valor="2"'),
    ]),
  );
  assert.deepEqual(r, { brief_base_clientes: '380', brief_capacidad: '2' });
});

test('lo deducido se ofrece aparte, y sólo en las preguntas donde se puede: nunca una cifra de dinero ni un permiso', () => {
  const deducida = (clave: string, valor: string) => fila('x', `${valor}${de('Lo dedujimos de tu llamada: confírmalo')}`, ` data-clave="${clave}" data-valor="${valor}" data-origen="deducido"`);
  const { respuestas, deducidas } = leerLaFicha1(
    ficha([
      deducida('brief_rubro', 'Eventos y turismo'),
      deducida('brief_clientes_nuevos_mes', '1'),
      fila('x', `Excel${de('Lo contaste en la llamada')}`, ' data-clave="brief_crm" data-valor="Excel o Google Sheets"'),
      deducida('brief_facturacion_actual', '6800'),
      deducida('brief_meta_facturacion', '10000'),
      deducida('brief_base_clientes', '380'),
      deducida('brief_autoriza_caso', 'Sí, con mi nombre y mi marca'),
      // Deducida pero ilegible: no se ofrece, y tampoco se cuenta como deducida.
      deducida('oferta_tipo', 'Algo que no es una opción'),
    ]),
  );
  assert.deepEqual(respuestas, { brief_rubro: 'Eventos y turismo', brief_clientes_nuevos_mes: '1', brief_crm: 'Excel o Google Sheets' });
  assert.deepEqual(deducidas, ['brief_rubro', 'brief_clientes_nuevos_mes']);
});

test('lo que el Brief puede deducir es lo mismo que se ofrece, y sus reglas lo nombran', () => {
  assert.deepEqual(SE_DEDUCEN.map((c) => CLAVE_DE_LA_SKILL[c]), [...SE_PUEDEN_DEDUCIR].sort((a, b) => SE_DEDUCEN.findIndex((c) => CLAVE_DE_LA_SKILL[c] === a) - SE_DEDUCEN.findIndex((c) => CLAVE_DE_LA_SKILL[c] === b)));
  assert.equal(new Set(SE_PUEDEN_DEDUCIR).size, SE_DEDUCEN.length);
  for (const c of SE_PUEDEN_DEDUCIR) assert.ok(todasLasPreguntas().some((p) => p.clave === c), `${c} no es una pregunta`);
  // Las de ARIA. Las de una empresa, con su plantilla: la 540.
  const reglas = reglasDeLaEmpresa('brief', { esDeLaPrincipal: true });
  assert.ok(reglas.includes(SE_DEDUCEN.join(', ')));
  assert.match(reglas, /data-origen="deducido"/);
  assert.doesNotMatch(reglasDeLaEmpresa('research', { esDeLaPrincipal: false }), /deducido/);
});

test('mezcla: la fila con data-clave manda sobre la reconocida por la etiqueta, esté antes o después', () => {
  const porEtiqueta = fila('Facturación mensual promedio de los últimos 3 meses', `USD 4.200 al mes`);
  const porDato = fila('Facturación', `USD 5.000 al mes`, ' data-clave="brief_facturacion_actual" data-valor="5000"');
  const resto = [fila('¿Ya usas agentes de IA (chat o voz)?', 'Solo pruebas'), fila('x', 'Lima, Perú', ' data-clave="pais_ciudad"')];
  for (const filas of [[porEtiqueta, porDato, ...resto], [porDato, porEtiqueta, ...resto]]) {
    assert.deepEqual(prerellenoDeLaFicha1(ficha(filas)), {
      pais_ciudad: 'Lima, Perú',
      brief_facturacion_actual: '5000',
      brief_agentes_ia: 'Solo pruebas',
    });
  }
});

test('con pocas filas sale sólo lo que hay', () => {
  const r = prerellenoDeLaFicha1(ficha([fila('Nombre completo', 'Ana Ruiz'), falta('Nombre de tu negocio o marca')]));
  assert.deepEqual(r, { nombre: 'Ana Ruiz' });
});

// ─── Opciones ───────────────────────────────────────────────────────────────────────────────────────────────────────

test('opciones: sólo las de la lista (sin importar tildes ni mayúsculas); «Otro» sin su texto, no', () => {
  const una = (th: string, td: string) => prerellenoDeLaFicha1(ficha([fila(th, td)]));
  assert.deepEqual(una('¿En qué rubro está tu negocio?', 'Restaurantes'), {});
  assert.deepEqual(una('¿En qué rubro está tu negocio?', 'Otro'), {});
  assert.deepEqual(una('¿En qué rubro está tu negocio?', 'Otro: Restaurantes'), { brief_rubro: 'Otro: Restaurantes' });
  assert.deepEqual(una('¿Cómo te compran tus clientes?', 'despues de una cita, llamada o visita.'), {
    brief_como_compra: 'Después de una cita, llamada o visita',
  });
  assert.deepEqual(una('¿Qué les vas a ofrecer?', 'Algo parecido a un sistema'), {});
  assert.deepEqual(una('¿Tienes Business Manager de Meta activo?', 'Tengo Business Manager, pero no cuenta'), {
    brief_meta_bm: 'Tengo Business Manager, pero no cuenta',
  });
  // Moneda: una opción, un código de 3 letras, o la única que se nombra.
  assert.deepEqual(una('¿En qué moneda cobras?', 'ARS'), { brief_moneda: 'ARS' });
  assert.deepEqual(una('¿En qué moneda cobras?', 'Soles peruanos'), { brief_moneda: 'PEN' });
  assert.deepEqual(una('¿En qué moneda cobras?', 'Otra'), {});
  assert.deepEqual(una('¿En qué moneda cobras?', 'USD y EUR'), {});
});

test('varias opciones: con su separador, aunque una opción lleve coma; un trozo que no casa anula la fila', () => {
  const r = prerellenoDeLaFicha1(
    ficha([
      fila('¿Ya sabes a qué nicho quieres venderle?', 'No tengo nicho todavía'),
      fila('¿Qué categorías te interesan?', 'Arquitectura, diseño e ingeniería, Educación y Bienestar'),
      fila('¿Dónde están tus clientes?', 'Mi ciudad · Marte'),
      fila('¿Cómo consigues clientes hoy?', 'Publicidad pagada<br>Prospección activa (outreach)'),
    ]),
  );
  assert.deepEqual(r, {
    brief_canales: ['Publicidad pagada', 'Prospección activa (outreach)'],
    nicho_modo: 'No tengo nicho todavía',
    nicho_categorias_interes: ['Arquitectura, diseño e ingeniería', 'Educación', 'Bienestar'],
  });
});

test('una condicional que su condición prerrellenada oculta no se ofrece', () => {
  const r = prerellenoDeLaFicha1(
    ficha([
      fila('¿Cómo te compran tus clientes?', 'Directo, sin hablar con nadie (tienda o web)'),
      fila('Citas o llamadas agendadas al mes', '12'),
      fila('¿Quién les responde cuando escriben?', 'Nadie en particular'),
      fila('¿En cuánto tiempo reciben respuesta?', 'No lo sé'),
      fila('¿Ya sabes a qué nicho quieres venderle?', 'No tengo nicho todavía'),
      fila('¿Cuál es tu nicho?', 'Hoteles'),
    ]),
  );
  assert.deepEqual(r, {
    brief_como_compra: 'Directo, sin hablar con nadie (tienda o web)',
    brief_quien_responde: 'Nadie en particular',
    nicho_modo: 'No tengo nicho todavía',
  });
});

// ─── Números ────────────────────────────────────────────────────────────────────────────────────────────────────────

test('números: una sola cifra clara; un rango, una cota, un porcentaje o dos cifras no se prerrellenan', () => {
  const leads = (td: string) => prerellenoDeLaFicha1(ficha([fila('Leads o interesados al mes (aprox.)', td)])).brief_leads_mes;
  assert.equal(leads('60'), '60');
  assert.equal(leads('Unos 60 al mes'), '60');
  assert.equal(leads('USD 12.000'), '12000');
  assert.equal(leads('12,000'), '12000');
  assert.equal(leads('12 000'), '12000');
  assert.equal(leads('1,5 mil'), '1500');
  assert.equal(leads('8k'), '8000');
  assert.equal(leads('2 millones'), '2000000');
  assert.equal(leads('4.200,50'), '4200.50');
  for (const ambiguo of ['20 a 30', 'Entre 20 y 30', '12.000-15.000', 'Más de 50', 'Menos de 10', 'Hasta 40', '30+', '70%', 'muchos', 'en 2025 eran 40', '']) {
    assert.equal(leads(ambiguo), undefined, `«${ambiguo}» no debía dar un número`);
  }
  // El número crudo de data-valor también pasa por la misma lectura.
  const conDato = (valor: string, td: string) =>
    prerellenoDeLaFicha1(ficha([fila('x', td, ` data-clave="brief_leads_mes" data-valor="${valor}"`)])).brief_leads_mes;
  assert.equal(conDato('4200', 'Unos 4.200'), '4200');
  assert.equal(conDato('4.200', 'algo'), '4200');
  assert.equal(conDato('20|30', 'Entre 20 y 30'), undefined);
});

// ─── Entidades, el mapa y la basura ─────────────────────────────────────────────────────────────────────────────────

test('las entidades HTML se decodifican en la etiqueta, en la celda y en los atributos', () => {
  const r = prerellenoDeLaFicha1(
    ficha([
      fila('&iquest;En qu&eacute; rubro est&aacute; tu negocio?', 'Salud y cl&iacute;nicas'),
      fila('Nombre de tu negocio o marca', 'Caf&eacute; &amp; T&#233; &#x3C;Norte&#x3E;&nbsp;SAC'),
      fila('x', 'Contenido orgánico', ' data-clave="brief_canales" data-valor="Contenido org&aacute;nico|Boca a boca o referidos"'),
    ]),
  );
  assert.deepEqual(r, {
    empresa: 'Café & Té <Norte> SAC',
    brief_rubro: 'Salud y clínicas',
    brief_canales: ['Contenido orgánico', 'Boca a boca o referidos'],
  });
});

test('html vacío, basura o sin filas reconocibles: {}', () => {
  for (const basura of ['', '   ', 'hola', '<<<>>>', '<table><tr><td>sin cabecera</td></tr></table>', '<tr data-clave="nada"><td>x</td></tr>',
    '<tr><th>Una pregunta que no existe</th><td>algo</td></tr>', '<tr><th>Nombre completo</th></tr>', ficha([]),
    '<!-- <tr><th>Nombre completo</th><td>Oculta</td></tr> -->', '<style><tr><th>Nombre completo</th><td>x</td></tr></style>']) {
    assert.deepEqual(prerellenoDeLaFicha1(basura), {}, basura);
  }
  // Claves y entidades con nombre del prototipo: no traen nada de Object.prototype.
  assert.deepEqual(
    prerellenoDeLaFicha1(ficha([
      fila('constructor', 'x', ' data-clave="constructor"'),
      fila('x', 'x', ' data-clave="__proto__" data-valor="toString"'),
      fila('hasOwnProperty', '12'),
    ])),
    {},
  );
  assert.deepEqual(prerellenoDeLaFicha1(ficha([fila('Nombre completo', 'Ana &constructor; &toString;')])), { nombre: 'Ana &constructor; &toString;' });
  assert.deepEqual(prerellenoDeLaFicha1(null as unknown as string), {});
  assert.deepEqual(prerellenoDeLaFicha1(42 as unknown as string), {});
});

test('el mapa cubre las 51 preguntas: cada etiqueta de la skill y del formulario da su clave', () => {
  const claves = todasLasPreguntas().map((p) => p.clave);
  assert.equal(claves.length, 51);
  assert.deepEqual(Object.keys(ETIQUETAS_DE_LA_SKILL).sort(), [...claves].sort(), 'el mapa de etiquetas no cubre las mismas claves');
  assert.deepEqual(Object.values(CLAVE_DE_LA_SKILL).sort(), [...claves].sort(), 'las claves cortas de la skill no cubren las 51');
  for (const [clave, etiquetas] of Object.entries(ETIQUETAS_DE_LA_SKILL)) {
    for (const e of etiquetas) assert.equal(claveDeLaEtiqueta(e), clave, e);
  }
  for (const p of todasLasPreguntas()) assert.equal(claveDeLaEtiqueta(p.etiqueta), p.clave, p.etiqueta);
  assert.equal(claveDeLaEtiqueta('  ¿EN QUE RUBRO ESTA TU NEGOCIO  '), 'brief_rubro');
});
