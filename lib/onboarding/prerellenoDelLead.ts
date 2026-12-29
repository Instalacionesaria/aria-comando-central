// Lo que ya se sabe del comprador, para ofrecérselo en su Welcome (tanda G del nivel 2, pieza G3, 2026-12-18).
//
// Dos fuentes, las dos del lead en la cuenta que le vendió:
//   · la ficha de cliente 1 del Brief (`respuestas_de_los_agentes.brief_ficha_de_cliente_1`), leída por
//     `prerellenoDeLaFicha1` (`prerelleno.ts`, pura): las filas con `data-clave`/`data-valor` y, en las fichas viejas, el
//     mapa por etiqueta;
//   · el contacto (`contactos`): el correo y el teléfono —la skill del Brief no los escribe— y el nombre, si la ficha no
//     lo trae.
//
// Lo que sale de acá NO es una respuesta: el Welcome lo muestra marcado («de tu llamada, confírmalo», o «lo dedujimos,
// confírmalo» si el comprador no lo dijo con esas palabras) y el comprador lo confirma paso por paso. El borrador del comprador siempre manda sobre esto (`enviar.ts`).
//
// Se llama DENTRO del ámbito de la cuenta vendedora (`conOrganizacion(ambitoDeUnCliente(...))`): `db` es `datos()` de
// ese contexto, y la RLS sólo deja ver el lead de esa cuenta.

import type { Trx } from '../datos/capa.ts';
import { preguntasDe, type Plantilla } from './plantillas.ts';
import { leerLaFicha1 } from './prerelleno.ts';
import { limpiar, type Respuestas } from './respuestas.ts';
import type { DestinoDelOnboarding } from './token.ts';

/**
 * Cada valor limpio POR SEPARADO, con su condición dada por cumplida (como `loQueAceptaElEnvio` de `prerelleno.ts`).
 *
 * No `limpiar()` sobre el conjunto: ése borra toda pregunta que su condición deja oculta, y una condición que no consta
 * cuenta como vacía. Así se perdía, por ejemplo, el nicho que la ficha 1 sí traía cuando «¿Ya sabes a qué nicho quieres
 * venderle?» venía «Por responder». Lo que la condición prerrellenada oculta ya lo descartó `prerellenoDeLaFicha1`; lo
 * demás se ofrece, y el formulario lo muestra u oculta según lo que elija el comprador (el envío vuelve a limpiar).
 */
function limpioPorSeparado(juntas: Record<string, unknown>, plantilla: Plantilla): Respuestas {
  const fuera: Respuestas = {};
  for (const p of preguntasDe(plantilla)) {
    if (juntas[p.clave] === undefined) continue;
    const entrada: Record<string, unknown> = { [p.clave]: juntas[p.clave] };
    if (p.visibleSi?.es) entrada[p.visibleSi.clave] = p.visibleSi.valor;
    const v = limpiar(entrada, [], plantilla)[p.clave];
    if (v !== undefined) fuera[p.clave] = v;
  }
  return fuera;
}

/** El prerrelleno del lead: las claves de `formulario.ts`, cada una limpia (lo mismo que aceptaría el envío), y cuáles
 *  dedujo el Brief. */
export async function leerPrerrelleno(db: Trx, d: DestinoDelOnboarding, plantilla: Plantilla): Promise<{ respuestas: Respuestas; deducidas: string[] }> {
  const lead = await db
    .selectFrom('contactos')
    .select(['nombre', 'email', 'telefono'])
    .where('id', '=', d.contactoId)
    .executeTakeFirst();
  if (!lead) return { respuestas: {}, deducidas: [] };
  const fila = await db
    .selectFrom('respuestas_de_los_agentes')
    .select('brief_ficha_de_cliente_1')
    .where('contacto_id', '=', d.contactoId)
    .executeTakeFirst();
  const html = fila?.brief_ficha_de_cliente_1 ?? '';
  const { respuestas: deLaFicha, deducidas } = leerLaFicha1(html, plantilla);
  // El contacto completa lo que la ficha no trae, y la ficha manda en lo demás (el nombre que se confirmó en la llamada).
  // El correo y el teléfono son sólo del contacto: la ficha nunca los trae (`prerelleno.ts` los descarta).
  const delContacto: Record<string, string> = {};
  if (lead.nombre) delContacto.nombre = lead.nombre;
  const { email: _e, telefono: _t, ...ficha } = deLaFicha;
  const juntas: Record<string, unknown> = { ...delContacto, ...ficha };
  if (lead.email) juntas.email = lead.email;
  if (lead.telefono) juntas.telefono = lead.telefono;
  const respuestas = limpioPorSeparado(juntas, plantilla);
  return { respuestas, deducidas: deducidas.filter((c) => respuestas[c] !== undefined) };
}
