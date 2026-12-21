-- 147 · La página de captación de cada cuenta (nivel 2, 2026-12-21).
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ
--
-- El flujo principal empieza en una página pública: el formulario del lead y el calendario para agendar (la de ARIA es
-- accelerator.ariaia.com). Cada empresa de nivel 2 arma la suya en su subcuenta de GoHighLevel, y hasta hoy la
-- plataforma no sabía cuál era: nadie podía ver desde el panel a qué página llegan sus leads.
--
-- Una columna por CUENTA, no por empresa: cada cuenta es una subcuenta de GoHighLevel, y cada subcuenta tiene su
-- página. Sólo `https://`, sin espacios y hasta 500 caracteres: se muestra como enlace en el panel, y un `javascript:`
-- ahí sería un clic peligroso. Vacía = todavía no la cargó. Nadie la lee para decidir nada: es para que la empresa
-- (y ARIA) sepan cuál es.
--
-- La escribe la ruta del panel (`/api/panel-mcp/captacion`, con `cuentas.editar`) por identidad, con la organización
-- en el `where`, como el vínculo de la subcuenta: `app_identidad` ya puede actualizar la tabla entera, así que no hace
-- falta ningún permiso nuevo.
-- ═════════════════════════════════════════════════════════════════════════════

alter table identidad.cuentas
  add column if not exists pagina_de_captacion text;

alter table identidad.cuentas
  drop constraint if exists cuentas_pagina_de_captacion_https;

alter table identidad.cuentas
  add constraint cuentas_pagina_de_captacion_https check (
    pagina_de_captacion is null
    or (pagina_de_captacion ~ '^https://[^[:space:]]+$' and length(pagina_de_captacion) <= 500)
  );

comment on column identidad.cuentas.pagina_de_captacion is
  'La página pública donde llegan los leads de la cuenta (formulario y calendario). Sólo https. Vacía = sin cargar (147).';
