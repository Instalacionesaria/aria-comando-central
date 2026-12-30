import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { GUION_DE_ARRANQUE, TEMA_POR_OMISION, temaCss } from './tema.ts';

/* Las letras del brandbook v2, para toda la aplicación (`NE-24`). Reemplazan a Inter e IBM Plex Mono.

   Por el cargador de Next y NO por el paquete `geist` que trajo el PR #2: el paquete declara sus
   variables por su cuenta, y `pruebas/codigo/121-tokens-de-css.test.ts` sólo puede saber que un
   `var(--font-…)` existe si lo lee de un `variable:` de este archivo. Los nombres son los mismos que
   usaba el paquete, así que `/brand` (`app/brand/pagina.css`) no cambió.

   Sin `weight`: las dos son fuentes variables, y un solo archivo trae del 100 al 900. */
const geist = Geist({
  subsets: ['latin'],
  variable: '--font-geist-sans',
  display: 'swap',
});

const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-geist-mono',
  display: 'swap',
});

export const metadata = {
  title: 'ARIA',
  description: 'Centro de mando de ARIA IA',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    /* El servidor sirve el tema por omisión —la preferencia vive en la base, y todavía no sabe quién
       pide—, y el guion del `<head>` lo corrige con la copia del navegador antes del primer pintado
       (`app/tema.ts`). `suppressHydrationWarning` es por eso: el guion toca este elemento antes de que
       React hidrate. Vale sólo para él, que no lleva datos de nadie. */
    <html
      lang="es"
      data-tema={TEMA_POR_OMISION}
      /* El mismo tema con el nombre del brandbook. Ver `temaCss`. */
      data-theme={temaCss(TEMA_POR_OMISION)}
      /* Y el lienzo del navegador, para que los controles nativos —barras de desplazamiento,
         campos, el fondo del sobredesplazamiento— acompañen. */
      style={{ colorScheme: temaCss(TEMA_POR_OMISION) }}
      className={`${geist.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Síncrono y en el `<head>`: es el único momento en que se le gana al primer cuadro. Es una constante. */}
        <script dangerouslySetInnerHTML={{ __html: GUION_DE_ARRANQUE }} />
      </head>
      <body>
        {children}
        {/* `<aria-mascot>` del brandbook: se registra UNA sola vez en toda la aplicación. El guion
            se auto-protege con `customElements.get('aria-mascot')`, que es lo que evita que el
            doble montaje de React en desarrollo intente definir el elemento dos veces y lance. */}
        <script defer src="/brand/mascota/aria-mascot.js" />
      </body>
    </html>
  );
}
