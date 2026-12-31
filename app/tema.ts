/* El tema de la aplicación: oscuro o claro, y lo elige cada persona.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA HISTORIA CORTA
 *
 * Existió desde la migración 019; el 2026-10-01 se quitó porque el brandbook v2 reserva el claro para documentos (`NE-23`),
 * y el 2026-12-29 el usuario lo pidió de vuelta, con su botón al lado del engranaje y que se guarde la última preferencia.
 * La paleta clara es ahora la de la marca (`app/temas.css`).
 *
 * ── LA BASE ES LA VERDAD, Y EL NAVEGADOR GUARDA UNA COPIA ───────────────────
 *
 * La preferencia vive en `identidad.usuarios.tema`: sobrevive a cerrar sesión y a cambiar de máquina. Pero la base está a
 * una petición de distancia, y sin nada más quien eligió claro vería un cuadro oscuro en CADA carga. Por eso
 * `localStorage` guarda una copia, que sirve para una sola cosa: pintar el primer cuadro (`GUION_DE_ARRANQUE`, en el
 * `<head>`). Cuando llega la sesión manda la base, aunque contradiga a la copia (`components/BotonDeTema.jsx`).
 *
 * Las pantallas sin sesión (`/entrar`) sólo tienen la copia: se ven como la última vez en ese navegador. La bienvenida del
 * Welcome (`/welcome/activar/…`) es la única que, sin nada elegido, abre en CLARO (2026-12-30). No guarda esa copia: el
 * panel de quien no tocó el botón sigue abriendo en el tema por omisión.
 *
 * ── TODO ACCESO A `localStorage` VA EN `try` ────────────────────────────────
 *
 * Con los datos del sitio bloqueados, LEER lanza. Sin el `try` eso pasaría antes de React y la aplicación no se dibujaría.
 */

export type Tema = 'oscuro' | 'claro';

/** La clave de la copia local. */
export const CLAVE_TEMA = 'aios:tema';

/** El de quien nunca eligió, y el que sirve el servidor: no sabe quién pide hasta que contesta la sesión. */
export const TEMA_POR_OMISION: Tema = 'oscuro';

/**
 * El mismo tema, con los nombres que usa el brandbook.
 *
 * El sistema de marca v2 (`brand/BRAND.md`) declara sus tokens bajo `[data-theme="dark"|"light"]`,
 * que son los nombres del brandbook y no los de esta aplicación. Los dos atributos se derivan del
 * mismo tema, así que no pueden quedar en desacuerdo.
 */
export function temaCss(tema: Tema): 'dark' | 'light' {
  return tema === 'claro' ? 'light' : 'dark';
}

/** Un valor cualquiera reducido a uno de los dos. */
export function temaValido(valor: unknown): Tema {
  return valor === 'claro' ? 'claro' : TEMA_POR_OMISION;
}

/** Pone el tema en el `<html>`. Con el guion de abajo, es el ÚNICO lugar que toca esos atributos. */
export function aplicar(tema: Tema): void {
  const raiz = document.documentElement;
  raiz.dataset.tema = tema;
  raiz.dataset.theme = temaCss(tema);
  /* El lienzo del navegador: las barras de desplazamiento y los campos nativos acompañan. */
  raiz.style.colorScheme = temaCss(tema);
}

/** Guarda la copia local. Si el navegador no deja, sólo vuelve el destello del primer cuadro. */
export function recordar(tema: Tema): void {
  try {
    window.localStorage.setItem(CLAVE_TEMA, tema);
  } catch {
    /* Ver el encabezado. */
  }
}

/** Lo que se eligió en ESTE navegador, o `null` si nadie eligió (o el navegador no deja leer). */
export function elegido(): Tema | null {
  try {
    const v = window.localStorage.getItem(CLAVE_TEMA);
    return v === 'claro' || v === 'oscuro' ? v : null;
  } catch {
    return null;
  }
}

/** Corre en el `<head>`, antes de que se pinte nada. Suelto y sin transpilar, por eso va con `var`. */
export const GUION_DE_ARRANQUE = `(function(){try{var g=null;try{g=window.localStorage.getItem('${CLAVE_TEMA}');}catch(e){}
if(g!=='claro'&&(g==='oscuro'||window.location.pathname.indexOf('/welcome/activar/')!==0))return;
var r=document.documentElement;r.dataset.tema='claro';r.dataset.theme='light';r.style.colorScheme='light';}catch(e){}})()`;
