-- ═════════════════════════════════════════════════════════════════════════════
-- 144 · LA FICHA DE CLIENTE DEL BRIEF CON EL ESTILO DE LA FICHA DEL LEAD (2026-12-18)
--
-- Decisión del usuario del 2026-12-18: la ficha de cliente del Brief deja el estilo simple de la 122 (una columna,
-- tablas, Arial) y toma el de la ficha del lead (120): la marca con la esfera, la portada punteada, tarjetas grises
-- redondeadas con su etiqueta, las cifras en tres fichas, Geist y Geist Mono. Sale de la ficha de Sebastián Morales
-- que se armó a mano ese día y que el usuario aprobó.
--
-- Cambia SÓLO el estilo. El Brief sigue mandando el mismo contenido (la plantilla de su skill ficha-de-cliente-aria:
-- las mismas clases, los mismos ids, el mismo orden) y guardar_respuesta lo envuelve como siempre. Lo nuevo lo pone el
-- CSS sobre ese contenido:
--   · las etiquetas de arriba de cada caja y la de «Tu ficha de cliente · Brief de arranque» salen de content:;
--   · «Sección N» sale del span.n; el «N de M» de cada sección, de dos contadores (filas y filas con respuesta);
--   · el estado de cada fila («Escrita» o «Por responder») sale de :has(td.falta). Un convertidor sin :has la muestra
--     sin el estado, pero entera.
-- El PDF lo sigue haciendo n8n con el documento tal cual, como el de la ficha del lead, que ya sale con este estilo
-- (fuentes por @import y degradados). Las fichas ya guardadas no cambian; vale para las que se guarden desde ahora.
-- ═════════════════════════════════════════════════════════════════════════════

update catalogo.salidas_de_los_agentes
   set envoltura = $env$<!DOCTYPE html>
<html lang="es"><head>
<title>Tu ficha de cliente · ARIA IA Accelerator</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Geist:wght@200;300;400;500&family=Geist+Mono:wght@400;500&display=swap');
/* La ficha de cliente del Brief (144): el mismo lenguaje que la ficha del lead (120), sobre el contenido que manda el
   Brief, que no cambia (las clases y el orden de su plantilla). Lo lee el cliente y n8n lo pasa a PDF (A4). */
:root {
  --bg: #FFFFFF; --bg-alt: #F6F7F9; --active: #E9EDF2;
  --line: #E3E7ED; --line-strong: #CDD3DC;
  --ink: #04060A; --ink-2: #3D4654; --ink-3: #5B6576; --ink-4: #7F8A9B;
  --accent: #0B6F93; --accent-bg: #EEF6F9; --accent-line: #BFDCE7; --signal: #8A6A12; --signal-line: #E8DDBF;
  --dots: #CDD3DC;
  --sans: "Geist", "Inter", system-ui, sans-serif;
  --mono: "Geist Mono", ui-monospace, "SFMono-Regular", monospace;
  color-scheme: light;
}
@page { size: A4; margin: 12mm 11mm; }
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0; background: var(--bg); color: var(--ink); padding: 0 16px;
  font-family: var(--sans); font-weight: 300; font-size: 13px; line-height: 1.55;
  -webkit-font-smoothing: antialiased; -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
a { color: var(--accent); text-decoration: none; }
.hoja { max-width: 860px; margin: 0 auto; padding: 0 0 24px; }

/* Arriba: la marca con la esfera, la etiqueta y la fecha. */
.top { min-height: 52px; border-bottom: 1px solid var(--line); display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; margin-bottom: 18px; padding-block: 8px; }
.marca { display: flex; align-items: center; gap: 10px; font-size: 13.5px; font-weight: 500; color: var(--ink); }
.marca::before { content: ""; width: 20px; height: 20px; border-radius: 50%; flex: none; background: radial-gradient(circle at 32% 28%, #FFF 0, #4A78FF 38%, #4B3FD9 78%, #07061A 100%); }
.marca small { font-weight: 300; color: var(--ink-4); font-size: 13px; margin-left: -6px; }
.fecha { margin-left: auto; display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 8px 12px; font-family: var(--mono); font-size: 11px; color: var(--ink-4); white-space: nowrap; }
.fecha::before { content: "Tu ficha de cliente · Brief de arranque"; color: var(--accent); border: 1px solid var(--accent-line); border-radius: 999px; padding: 3px 11px; }

/* La cabecera: la portada punteada con la esfera, el nombre y el negocio. */
h1 { position: relative; margin: 0; padding: 124px 24px 0; background: var(--bg-alt); border: 1px solid var(--line); border-bottom: 0; border-radius: 18px 18px 0 0; font-size: 26px; line-height: 1.1; font-weight: 500; letter-spacing: -.03em; break-after: avoid; break-inside: avoid; }
h1::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 100px; border-radius: 18px 18px 0 0; border-bottom: 1px solid var(--line); background-image: radial-gradient(var(--dots) 1px, transparent 1.2px); background-size: 16px 16px; }
h1::after { content: ""; position: absolute; right: 44px; top: 16px; width: 68px; height: 68px; border-radius: 50%; opacity: .9; background: radial-gradient(circle at 32% 28%, #FFF 0, #4A78FF 38%, #4B3FD9 78%, #07061A 100%); }
.sub { margin: 0; padding: 6px 24px 22px; background: var(--bg-alt); border: 1px solid var(--line); border-top: 0; border-radius: 0 0 18px 18px; color: var(--ink-2); font-size: 14px; break-inside: avoid; }

/* Las cajas: tarjetas grises, con su etiqueta arriba del título. */
.caja { margin: 16px 0 0; padding: 18px; background: var(--bg-alt); border: 1px solid var(--line); border-radius: 18px; break-inside: avoid; }
.caja h2, .seccion h2 { margin: 0 0 12px; font-size: 15px; font-weight: 500; letter-spacing: -.01em; color: var(--ink); break-after: avoid; }
.caja h2::before, .seccion .n { display: block; margin: 0 0 4px; font-family: var(--mono); font-size: 10.5px; font-weight: 500; letter-spacing: .12em; text-transform: uppercase; color: var(--accent); }
#para-que-sirve h2::before { content: "Antes de empezar"; }
#lo-que-sabemos h2::before { content: "Resumen"; }
#solo-tu h2::before { content: "Solo tú"; }
.caja p { margin: 0 0 10px; color: var(--ink-2); }
.caja p:last-child { margin-bottom: 0; }

.destacada { background: var(--accent-bg); border-color: var(--accent); }
.enlace { color: var(--ink-2); }
.enlace a { display: inline-flex; align-items: center; min-height: 34px; margin-left: 6px; padding: 0 16px; border-radius: 999px; background: var(--accent); color: #FFFFFF; font-weight: 500; }

#lo-que-sabemos p { padding: 12px 14px; background: var(--bg); border: 1px solid var(--line); border-radius: 12px; font-size: 13.5px; }

#para-revisar { border-color: var(--signal-line); }
#para-revisar h2 { color: var(--signal); }
.caja ul, .caja ol { list-style: none; margin: 0; padding: 0; }
.caja li { position: relative; margin: 0 0 11px; font-size: 12.5px; color: var(--ink-2); }
.caja li:last-child { margin-bottom: 0; }
.caja ul li { padding-left: 22px; }
.caja ul li::before { content: ""; position: absolute; left: 0; top: 6px; width: 7px; height: 7px; border-radius: 50%; background: var(--signal); }
.caja ol { counter-reset: n; }
.caja ol li { counter-increment: n; min-height: 22px; padding: 2px 0 0 32px; }
.caja ol li::before { content: counter(n); position: absolute; left: 0; top: 0; width: 22px; height: 22px; border-radius: 50%; border: 1px solid var(--line-strong); background: var(--bg); display: grid; place-items: center; font-family: var(--mono); font-size: 10.5px; color: var(--accent); }

/* Las cifras: tres fichas en fila. */
table.cifras { display: block; margin: 16px 0 0; }
.cifras tbody { display: block; }
.cifras tr { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.cifras td { padding: 14px 16px; background: var(--bg-alt); border: 1px solid var(--line); border-radius: 14px; }
.cifras b { display: block; font-family: var(--mono); font-weight: 400; font-size: 16px; color: var(--ink); }
.cifras span { font-size: 11.5px; color: var(--ink-3); }

/* Las 5 secciones del Brief: «Sección N», cuántas ya están escritas y una fila por pregunta con su estado. */
.seccion { position: relative; margin: 16px 0 0; padding: 18px; background: var(--bg-alt); border: 1px solid var(--line); border-radius: 18px; counter-reset: filas llenas; }
.seccion .n::before { content: "Sección "; }
.seccion::after { content: counter(llenas) " de " counter(filas); position: absolute; top: 40px; right: 18px; font-family: var(--mono); font-size: 11.5px; color: var(--ink-3); }
.seccion table, .seccion tbody { display: block; width: 100%; }
.seccion tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 12px; padding: 11px 4px; border-top: 1px solid var(--line); counter-increment: filas; break-inside: avoid; }
.seccion tr:first-child { border-top: 0; }
.seccion th { grid-column: 1; grid-row: 1; padding: 0; text-align: left; font-size: 13.5px; font-weight: 400; color: var(--ink); }
.seccion td { grid-column: 1; grid-row: 2; padding: 0; margin-top: 1px; font-size: 12.5px; color: var(--ink-2); counter-increment: llenas; }
.seccion td.falta { color: var(--ink-4); font-style: italic; counter-increment: none; }
.de { display: block; margin-top: 3px; font-size: 11.5px; font-style: normal; color: var(--ink-3); }
.seccion tr::after { grid-column: 2; grid-row: 1 / span 2; align-self: start; justify-self: end; height: 24px; line-height: 22px; padding: 0 10px 0 22px; border: 1px solid var(--line-strong); border-radius: 999px; background-color: var(--bg-alt); font-size: 11.5px; color: var(--ink-2); white-space: nowrap; }
.seccion tr:has(td:not(.falta))::after { content: "Escrita"; background-image: radial-gradient(circle at 12px 50%, var(--accent) 3.5px, transparent 4px); }
.seccion tr:has(td.falta)::after { content: "Por responder"; background-image: radial-gradient(circle at 12px 50%, transparent 2.3px, var(--ink-4) 2.6px, var(--ink-4) 3.7px, transparent 4.1px); }

.pie { margin-top: 18px; padding-top: 12px; border-top: 1px solid var(--line); font-family: var(--mono); font-size: 10px; letter-spacing: .06em; line-height: 1.7; text-transform: uppercase; color: var(--ink-4); }

@media print { body { padding: 0; } .hoja { max-width: none; } }
@media (max-width: 620px) {
  .fecha { margin-left: 0; justify-content: flex-start; }
  h1 { padding: 116px 18px 0; }
  h1::after { right: 20px; }
  .sub { padding: 6px 18px 20px; }
  .cifras tr { grid-template-columns: minmax(0, 1fr); }
  .seccion::after { position: static; display: block; margin: -6px 0 6px; }
  .seccion tr { grid-template-columns: minmax(0, 1fr); }
  .seccion tr::after { grid-column: 1; grid-row: 3; justify-self: start; margin-top: 6px; }
}
</style></head><body>$env$,
       descripcion = 'La ficha de cliente: lo que ARIA ya sabe del negocio, ordenado por las 5 secciones del Brief, para que el cliente rellene el formulario del Brief (con su enlace). La lee el cliente y se pasa a PDF. HTML entero; el agente manda sólo el contenido y la base le pone el estilo, el de la ficha del lead (144).'
 where clave = 'brief_ficha_de_cliente_1';
