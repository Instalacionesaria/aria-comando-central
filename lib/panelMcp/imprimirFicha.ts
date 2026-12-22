// Descargar una ficha como PDF desde el visor del panel (2026-12-22): abre la impresión del navegador con SÓLO la ficha,
// y ahí se elige «Guardar como PDF». Los enlaces quedan activos y su texto se puede copiar.
//
// Por qué así y no un PDF armado en el servidor: haría falta un Chrome entero en la función (unos 60 MB, varios segundos
// y memoria por cada descarga) para sacar el mismo resultado que el navegador ya sabe hacer, con el estilo A4 que la
// ficha trae (`@page`).
//
// ── LA FICHA SIGUE SIENDO CONTENIDO AJENO ─────────────────────────────────────
//
// La escribió un agente. El visor la muestra en un `iframe` sin `allow-same-origin`, y a ése no se lo puede imprimir
// desde afuera. El de acá es al revés: `allow-same-origin` para poder llamar a su `print()`, y SIN `allow-scripts`, así
// que nada de lo que traiga la ficha se ejecuta. Los dos permisos juntos no van nunca: con ambos, un script de la ficha
// tendría la sesión de quien la mira.

/** Los permisos del marco que se imprime. Nunca `allow-scripts` junto con `allow-same-origin`. */
export const PERMISOS_PARA_IMPRIMIR = 'allow-same-origin allow-modals';

/** Cuánto se esperan las letras de la ficha (vienen de Google Fonts) antes de imprimir con las del sistema. */
const ESPERA_DE_LAS_LETRAS_MS = 4_000;

/** El nombre que propone el navegador: sin los caracteres que un archivo no acepta. */
export function nombreDelPdf(titulo: string): string {
  return titulo.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Ficha';
}

/** Abre la impresión de la ficha. Resuelve cuando el diálogo se abrió; rechaza si el navegador no dejó. */
export async function imprimirFicha(html: string, titulo: string): Promise<void> {
  const marco = document.createElement('iframe');
  marco.setAttribute('sandbox', PERMISOS_PARA_IMPRIMIR);
  marco.setAttribute('aria-hidden', 'true');
  marco.tabIndex = -1;
  // Fuera de la vista pero con tamaño: con `display: none` algunos navegadores imprimen una hoja en blanco.
  marco.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;';
  const cargado = new Promise<void>((listo) => marco.addEventListener('load', () => listo(), { once: true }));
  marco.srcdoc = html;
  document.body.appendChild(marco);

  const antes = document.title;
  let quitado = false;
  const quitar = () => {
    if (quitado) return;
    quitado = true;
    document.title = antes;
    marco.remove();
  };
  try {
    await cargado;
    const ventana = marco.contentWindow;
    const documento = marco.contentDocument;
    if (!ventana || !documento) throw new Error('el navegador no abrió la ficha para imprimir');
    await Promise.race([documento.fonts?.ready, new Promise((r) => setTimeout(r, ESPERA_DE_LAS_LETRAS_MS))]);
    // El navegador propone como nombre del archivo el título de la página o el del marco, según cuál sea: van los dos.
    const nombre = nombreDelPdf(titulo);
    documento.title = nombre;
    document.title = nombre;
    ventana.addEventListener('afterprint', () => setTimeout(quitar, 0), { once: true });
    ventana.focus();
    ventana.print();
    // Por si el navegador no avisa que terminó.
    setTimeout(quitar, 60_000);
  } catch (e) {
    quitar();
    throw e;
  }
}
